// SPDX-License-Identifier: GPL-3.0-or-later

// 1p
import fs from 'node:fs'
import path from 'node:path'

// 2p
import {
    backup_collect_live_entries,
    backup_create_snapshot,
    backup_ensure_snapshot,
    backup_list_archives,
    backup_resolve_archive,
    backup_write_atomic,
} from './backup-store.mjs'
import { conf_normalize_settings_file_name, conf_read_aliases } from './conf.mjs'
import { rc_load_runtime_config } from './rc.mjs'
import { zip_read, zip_sanitize_entry_name } from './zip.mjs'

export { backup_ensure_snapshot }

function backup_print_help() {
    console.log(`spau.tool backup — Backup & restore Spitfire Audio .settings XML files (.zip)

Usage:
  spau.tool backup [create] [--note <label>] [--out <zip>] [--all] [--force]
  spau.tool backup list
  spau.tool backup diff [zip|index]
  spau.tool backup restore [zip|index] [target...] [--dry-run] [--no-snapshot]
  spau.tool backup prune [--keep <count>] [--dry-run]

Options:
  --note, -n <label>   Append a label to the backup filename
  --out, -o <path>     Write backup zip to a custom path
  --all                Also include *.properties files (e.g. Spitfire.properties)
  --force, -f          Create a new backup even if identical to the latest backup
  --dry-run            Preview restore or prune without modifying files
  --no-snapshot        Skip automatic pre-restore backup snapshot
  --keep <count>       Number of newest backups to keep when pruning (default: 20)

Notes:
  Default backup directory is <etc_dir>/../backups (override via backup_dir in
  .spitfireaudiorc or SPITFIRE_BACKUP_DIR). [zip|index] accepts a path, filename,
  or 1-based index from "spau.tool backup list" (1 = latest).
`)
}

function backup_parse_juce_props(xml_text) {
    const props= new Map()
    const re= /<VALUE\s+name="([^"]+)"\s+val="([^"]*)"\s*\/>/g
    let match= re.exec(xml_text)
    while (match !== null) {
        props.set(match[1], match[2])
        match= re.exec(xml_text)
    }
    return props
}

function backup_diff_xml_props(backup_buf, live_buf) {
    const b_props= backup_parse_juce_props(backup_buf.toString('utf8'))
    const l_props= backup_parse_juce_props(live_buf.toString('utf8'))
    const keys= new Set([...b_props.keys(), ...l_props.keys()])
    const diffs= []
    for (const key of [...keys].sort((a, b) => a.localeCompare(b))) {
        const bv= b_props.has(key) ? b_props.get(key) : '<unset>'
        const lv= l_props.has(key) ? l_props.get(key) : '<unset>'
        if (bv !== lv) {
            diffs.push(`${key}: backup=${bv} -> live=${lv}`)
        }
    }
    return diffs
}

function backup_cmd_create(rc, args) {
    let out_path= null
    let note= ''
    let include_props= false
    let force= false

    for (let i= 0; i < args.length; i++) {
        const arg= args[i]
        if (arg === '--out' || arg === '-o') {
            out_path= args[++i]
            if (!out_path) throw new Error('Missing path after --out')
        } else if (arg === '--note' || arg === '-n') {
            note= args[++i] || ''
        } else if (arg === '--all') {
            include_props= true
        } else if (arg === '--force' || arg === '-f') {
            force= true
        } else {
            throw new Error(`Unknown option "${arg}". Run "spau.tool backup --help" for usage.`)
        }
    }

    const res= backup_create_snapshot(rc, { outPath: out_path, note, includeProperties: include_props, force })
    if (res.reason === 'empty') {
        throw new Error(`No .settings files found in ${rc.appDataDir}`)
    }
    if (res.skipped) {
        console.log(`[SKIP] Live settings match latest backup: ${res.path} (use --force to create anyway)`)
        return
    }
    console.log(`[BACKUP] Created ${res.path} (${res.count} file(s), ${res.bytes} bytes)`)
}

function backup_cmd_list(rc) {
    const archives= backup_list_archives(rc.backupDir)
    console.log(`Backup dir : ${rc.backupDir}`)
    if (archives.length === 0) {
        console.log('No backup archives found.')
        return
    }

    console.log('')
    for (let i= 0; i < archives.length; i++) {
        const item= archives[i]
        let summary= 'unreadable'
        try {
            const entries= zip_read(fs.readFileSync(item.path))
            const raw_bytes= entries.reduce((acc, e) => acc + e.uncompressedSize, 0)
            summary= `${entries.length} file(s), ${item.size} B zip (${raw_bytes} B raw)`
        } catch (err) {
            summary= `corrupt (${err.message})`
        }
        console.log(`${String(i + 1).padStart(2)}. ${item.name.padEnd(46)} ${summary}`)
    }
}

function backup_cmd_diff(rc, args) {
    const archive_path= backup_resolve_archive(rc.backupDir, args[0])
    const entries= zip_read(fs.readFileSync(archive_path))
    const backup_map= new Map(entries.map((e) => [path.basename(e.name), e.data]))
    const live_entries= backup_collect_live_entries(rc.appDataDir, true)
    const live_map= new Map(live_entries.map((e) => [e.name, e.data]))

    const all_names= [...new Set([...backup_map.keys(), ...live_map.keys()])].sort((a, b) => a.localeCompare(b))
    let changed= 0

    console.log(`Comparing archive: ${archive_path}\n`)
    for (const name of all_names) {
        const in_backup= backup_map.get(name)
        const in_live= live_map.get(name)
        if (!in_backup && !name.toLowerCase().endsWith('.settings')) continue

        if (!in_backup) {
            changed++
            console.log(`[LIVE ONLY]   ${name}`)
        } else if (!in_live) {
            changed++
            console.log(`[BACKUP ONLY] ${name}`)
        } else if (!in_backup.equals(in_live)) {
            changed++
            const diffs= backup_diff_xml_props(in_backup, in_live)
            const detail= diffs.length > 0 ? diffs.join('; ') : 'XML/whitespace differs'
            console.log(`[MODIFIED]    ${name} (${detail})`)
        }
    }

    console.log(changed === 0 ? 'Live files match the backup archive.' : `\n${changed} file(s) differ from ${path.basename(archive_path)}.`)
}

function backup_parse_restore_args(args) {
    let dry_run= false
    let no_snapshot= false
    const positional= []

    for (const arg of args) {
        if (arg === '--dry-run') {
            dry_run= true
        } else if (arg === '--no-snapshot') {
            no_snapshot= true
        } else if (arg.startsWith('-')) {
            throw new Error(`Unknown option "${arg}". Run "spau.tool backup --help" for usage.`)
        } else {
            positional.push(arg)
        }
    }
    return { dry_run, no_snapshot, archive_query: positional[0] || null, targets: positional.slice(1) }
}

function backup_resolve_target_set(targets, aliases_map) {
    if (targets.length === 0) return null
    const allowed= new Set()
    for (const raw of targets) {
        const lower= raw.trim().toLowerCase()
        const resolved= aliases_map.get(lower) || conf_normalize_settings_file_name(raw)
        allowed.add(resolved.toLowerCase())
    }
    return allowed
}

function backup_plan_restore(rc, entries, targets) {
    const aliases_map= conf_read_aliases(path.join(rc.etcDir, 'aliases.conf'))
    const target_set= backup_resolve_target_set(targets, aliases_map)
    const plan= []

    for (const entry of entries) {
        const safe_rel= zip_sanitize_entry_name(entry.name)
        const base_name= path.basename(safe_rel)
        if (base_name !== safe_rel) {
            throw new Error(`Refusing nested archive entry path during restore: ${entry.name}`)
        }
        if (target_set && !target_set.has(base_name.toLowerCase())) continue

        const dest_path= path.join(rc.appDataDir, base_name)
        const live_buf= fs.existsSync(dest_path) ? fs.readFileSync(dest_path) : null
        plan.push({ name: base_name, dest_path, data: entry.data, changed: !live_buf || !live_buf.equals(entry.data) })
    }
    return plan
}

function backup_cmd_restore(rc, args) {
    const opts= backup_parse_restore_args(args)
    const archive_path= backup_resolve_archive(rc.backupDir, opts.archive_query)
    const entries= zip_read(fs.readFileSync(archive_path))
    const plan= backup_plan_restore(rc, entries, opts.targets)
    if (plan.length === 0) {
        throw new Error('No matching entries found in backup archive.')
    }

    const pending= plan.filter((item) => item.changed)
    if (pending.length > 0 && !opts.dry_run && !opts.no_snapshot && fs.existsSync(rc.appDataDir)) {
        const snap= backup_create_snapshot(rc, { note: 'pre-restore', force: false })
        if (snap.created) console.log(`[BACKUP] Pre-restore snapshot: ${snap.path}`)
    }

    if (!opts.dry_run) fs.mkdirSync(rc.appDataDir, { recursive: true })
    for (const item of plan) {
        if (!item.changed) {
            console.log(`[OK]       ${item.name} (already matches)`)
            continue
        }
        if (opts.dry_run) {
            console.log(`[DRY-RUN]  Would restore ${item.name} (${item.data.length} bytes)`)
        } else {
            backup_write_atomic(item.dest_path, item.data)
            console.log(`[RESTORED] ${item.name} (${item.data.length} bytes)`)
        }
    }
    console.log(`\n${opts.dry_run ? 'Would restore' : 'Restored'} ${pending.length} file(s) from ${path.basename(archive_path)}.`)
}

function backup_cmd_prune(rc, args) {
    let keep= 20
    let dry_run= false

    for (let i= 0; i < args.length; i++) {
        const arg= args[i]
        if (arg === '--keep' || arg === '-k') {
            const raw= args[++i]
            if (!raw || !/^\d+$/.test(raw) || Number(raw) < 1) {
                throw new Error(`Invalid --keep value "${raw}". Expected a positive integer.`)
            }
            keep= Number(raw)
        } else if (arg === '--dry-run') {
            dry_run= true
        } else {
            throw new Error(`Unknown option "${arg}". Run "spau.tool backup --help" for usage.`)
        }
    }

    const archives= backup_list_archives(rc.backupDir)
    const to_delete= archives.slice(keep)
    for (const item of to_delete) {
        if (dry_run) {
            console.log(`[DRY-RUN] Would remove ${item.name}`)
        } else {
            fs.unlinkSync(item.path)
            console.log(`[REMOVED] ${item.name}`)
        }
    }
    console.log(`\nKept ${Math.min(keep, archives.length)} backup(s), ${dry_run ? 'would remove' : 'removed'} ${to_delete.length}.`)
}

export function backup_cmd(args) {
    if (args.includes('--help') || args.includes('-h')) {
        backup_print_help()
        return
    }

    const first= args[0]
    const sub= !first || first.startsWith('-') ? 'create' : first.toLowerCase()
    const rest= !first || first.startsWith('-') ? args : args.slice(1)

    if (sub === 'help') {
        backup_print_help()
        return
    }

    const rc= rc_load_runtime_config()
    switch (sub) {
        case 'create': backup_cmd_create(rc, rest); break
        case 'list':
        case 'ls': backup_cmd_list(rc); break
        case 'diff': backup_cmd_diff(rc, rest); break
        case 'restore': backup_cmd_restore(rc, rest); break
        case 'prune': backup_cmd_prune(rc, rest); break
        default:
            throw new Error(`Unknown backup subcommand "${sub}". Run "spau.tool backup --help" for usage.`)
    }
}
