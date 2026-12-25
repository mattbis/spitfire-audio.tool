// SPDX-License-Identifier: GPL-3.0-or-later

// 1p
import assert from 'node:assert/strict'
import { execFileSync } from 'node:child_process'
import fs from 'node:fs'
import os from 'node:os'
import path from 'node:path'
import test from 'node:test'
import { fileURLToPath } from 'node:url'

// 2p
import { zip_create, zip_read } from '../src-mjs.dev/zip.mjs'

const __dirname= path.dirname(fileURLToPath(import.meta.url))
const CLI_PATH= path.resolve(__dirname, '../src-mjs.dev/cli.mjs')

function test_make_temp_env() {
    const root= fs.mkdtempSync(path.join(os.tmpdir(), 'spau-backup-test-'))
    const app_dir= path.join(root, 'appdata')
    const etc_dir= path.join(root, 'spitfire', 'settings')
    const backup_dir= path.join(root, 'spitfire', 'backups')
    fs.mkdirSync(app_dir, { recursive: true })
    fs.mkdirSync(etc_dir, { recursive: true })
    return { root, app_dir, etc_dir, backup_dir }
}

function test_run_cli(args, env_dirs) {
    return execFileSync(process.execPath, [CLI_PATH, ...args], {
        encoding: 'utf8',
        env: {
            ...process.env,
            SPITFIRE_APPDATA_DIR: env_dirs.app_dir,
            SPITFIRE_ETC_DIR: env_dirs.etc_dir,
            SPITFIRE_BACKUP_DIR: env_dirs.backup_dir,
            SPITFIRE_AUTO_BACKUP: '1',
        },
    })
}

test('zip_create and zip_read round-trip deflate and store entries', () => {
    const xml_body= '<PROPERTIES>\r\n' + '  <VALUE name="defaultPreloadSize" val="4000"/>\r\n'.repeat(12) + '</PROPERTIES>\r\n'
    const entries= [
        { name: 'BBC Symphony Orchestra.settings', data: Buffer.from(xml_body, 'utf8'), mtime: new Date(2026, 5, 10, 14, 30, 12) },
        { name: 'tiny — café.settings', data: Buffer.from('abc', 'utf8'), store: true, mtime: new Date(2026, 5, 10, 14, 30, 14) },
    ]

    const archive= zip_create(entries)
    const parsed= zip_read(archive)

    assert.equal(parsed.length, 2)
    assert.equal(parsed[0].name, 'BBC Symphony Orchestra.settings')
    assert.equal(parsed[0].method, 8)
    assert.equal(parsed[0].data.toString('utf8'), xml_body)
    assert.equal(parsed[1].name, 'tiny — café.settings')
    assert.equal(parsed[1].method, 0)
    assert.equal(parsed[1].data.toString('utf8'), 'abc')
})

test('zip_create output is readable by system tar/unzip', () => {
    const tmp= fs.mkdtempSync(path.join(os.tmpdir(), 'spau-zip-interop-'))
    try {
        const zip_path= path.join(tmp, 'sample.zip')
        const buf= zip_create([
            { name: 'Labs.settings', data: Buffer.from('<PROPERTIES><VALUE name="defaultVoiceLimit" val="128"/></PROPERTIES>\n', 'utf8') },
        ])
        fs.writeFileSync(zip_path, buf)
        const listing= execFileSync('tar', ['-tf', zip_path], { encoding: 'utf8' })
        assert.match(listing, /Labs\.settings/)
    } finally {
        fs.rmSync(tmp, { recursive: true, force: true })
    }
})

test('backup create, dedup, diff, restore, and prune workflow', () => {
    const dirs= test_make_temp_env()
    try {
        const bbc_path= path.join(dirs.app_dir, 'BBC Symphony Orchestra.settings')
        const labs_path= path.join(dirs.app_dir, 'Labs.settings')
        const bbc_v1= '<?xml version="1.0" encoding="UTF-8"?>\r\n<PROPERTIES>\r\n  <VALUE name="defaultPreloadSize" val="18880"/>\r\n  <VALUE name="defaultVoiceLimit" val="384"/>\r\n</PROPERTIES>\r\n'
        const labs_v1= '<?xml version="1.0" encoding="UTF-8"?>\r\n<PROPERTIES>\r\n  <VALUE name="defaultPreloadSize" val="4000"/>\r\n</PROPERTIES>\r\n'
        fs.writeFileSync(bbc_path, bbc_v1, 'utf8')
        fs.writeFileSync(labs_path, labs_v1, 'utf8')
        fs.writeFileSync(path.join(dirs.app_dir, 'Spitfire.properties'), '{"ok":true}', 'utf8')
        fs.writeFileSync(path.join(dirs.etc_dir, 'aliases.conf'), '# alias , settings_file\r\nbbcso , BBC Symphony Orchestra.settings\r\n', 'utf8')

        const out_create1= test_run_cli(['backup', 'create', '--note', 'baseline'], dirs)
        assert.match(out_create1, /\[BACKUP\] Created/)

        const out_dedup= test_run_cli(['backup'], dirs)
        assert.match(out_dedup, /\[SKIP\] Live settings match latest backup/)

        // Mutate via voices set -> triggers auto-backup? Latest already matches v1 so no duplicate needed;
        // mutate BBC manually first, then run voices set to verify pre-mutation auto-backup captures v2.
        const bbc_v2= bbc_v1.replace('val="18880"', 'val="3000"')
        fs.writeFileSync(bbc_path, bbc_v2, 'utf8')

        const out_diff= test_run_cli(['backup', 'diff', '1'], dirs)
        assert.match(out_diff, /\[MODIFIED\]\s+BBC Symphony Orchestra\.settings/)
        assert.match(out_diff, /defaultPreloadSize: backup=18880 -> live=3000/)

        const out_voices= test_run_cli(['voices', 'set', '256', 'bbcso'], dirs)
        assert.match(out_voices, /\[BACKUP\] Saved snapshot/)
        assert.match(out_voices, /\[UPDATED\] BBC Symphony Orchestra\.settings: 384 -> 256/)

        // Idempotent second call does not create another backup
        const out_voices_repeat= test_run_cli(['voices', 'set', '256', 'bbcso'], dirs)
        assert.doesNotMatch(out_voices_repeat, /\[BACKUP\]/)

        const archives_before_restore= fs.readdirSync(dirs.backup_dir).filter((f) => f.endsWith('.zip'))
        assert.equal(archives_before_restore.length, 2)

        const out_list= test_run_cli(['backup', 'list'], dirs)
        assert.match(out_list, /1\.\s+.*2 file\(s\)/)

        // Restore oldest archive (index 2: baseline with 18880 / 384)
        const out_restore= test_run_cli(['backup', 'restore', '2', 'bbcso'], dirs)
        assert.match(out_restore, /\[BACKUP\] Pre-restore snapshot/)
        assert.match(out_restore, /\[RESTORED\] BBC Symphony Orchestra\.settings/)
        assert.equal(fs.readFileSync(bbc_path, 'utf8'), bbc_v1)

        const out_prune= test_run_cli(['backup', 'prune', '--keep', '1'], dirs)
        assert.match(out_prune, /Kept 1 backup\(s\), removed 2\./)
        const archives_after_prune= fs.readdirSync(dirs.backup_dir).filter((f) => f.endsWith('.zip'))
        assert.equal(archives_after_prune.length, 1)
    } finally {
        fs.rmSync(dirs.root, { recursive: true, force: true })
    }
})
