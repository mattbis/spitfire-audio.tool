// SPDX-License-Identifier: GPL-3.0-or-later

// 1p
import crypto from 'node:crypto'
import fs from 'node:fs'
import path from 'node:path'

// 2p
import { zip_create, zip_read } from './zip.mjs'

const BACKUP_PREFIX= 'spitfire-settings-'

function backup_format_timestamp(date_val= new Date()) {
    const pad= (n) => String(n).padStart(2, '0')
    const y= date_val.getFullYear()
    const mo= pad(date_val.getMonth() + 1)
    const d= pad(date_val.getDate())
    const h= pad(date_val.getHours())
    const mi= pad(date_val.getMinutes())
    const s= pad(date_val.getSeconds())
    return `${y}${mo}${d}-${h}${mi}${s}`
}

function backup_sanitize_note(note) {
    if (!note) return ''
    return String(note).trim().toLowerCase().replace(/[^a-z0-9_-]+/g, '-').replace(/^-|-$/g, '')
}

export function backup_collect_live_entries(app_data_dir, include_properties= false) {
    if (!fs.existsSync(app_data_dir)) {
        throw new Error(`AppData settings directory not found: ${app_data_dir}`)
    }

    const files= fs.readdirSync(app_data_dir, { withFileTypes: true })
        .filter((d) => {
            if (!d.isFile()) return false
            const lower= d.name.toLowerCase()
            if (lower.endsWith('.settings')) return true
            return include_properties && lower.endsWith('.properties')
        })
        .map((d) => d.name)
        .sort((a, b) => a.localeCompare(b))

    return files.map((name) => {
        const full_path= path.join(app_data_dir, name)
        const stat= fs.statSync(full_path)
        return { name, data: fs.readFileSync(full_path), mtime: stat.mtime }
    })
}

export function backup_compute_digest(entries) {
    const hash= crypto.createHash('sha256')
    const sorted= [...entries].sort((a, b) => a.name.localeCompare(b.name))
    for (const entry of sorted) {
        hash.update(entry.name, 'utf8')
        hash.update('\0')
        hash.update(String(entry.data.length))
        hash.update('\0')
        hash.update(entry.data)
        hash.update('\0')
    }
    return hash.digest('hex')
}

export function backup_list_archives(backup_dir) {
    if (!fs.existsSync(backup_dir)) return []

    const archives= fs.readdirSync(backup_dir, { withFileTypes: true })
        .filter((d) => d.isFile() && d.name.toLowerCase().endsWith('.zip'))
        .map((d) => {
            const full_path= path.join(backup_dir, d.name)
            const stat= fs.statSync(full_path)
            return { name: d.name, path: full_path, size: stat.size, mtimeMs: stat.mtimeMs, mtime: stat.mtime }
        })

    archives.sort((a, b) => {
        if (b.mtimeMs !== a.mtimeMs) return b.mtimeMs - a.mtimeMs
        return b.name.localeCompare(a.name)
    })
    return archives
}

function backup_next_archive_path(backup_dir, note) {
    const stamp= backup_format_timestamp(new Date())
    const clean_note= backup_sanitize_note(note)
    const stem= clean_note ? `${BACKUP_PREFIX}${stamp}-${clean_note}` : `${BACKUP_PREFIX}${stamp}`

    let candidate= path.join(backup_dir, `${stem}.zip`)
    let counter= 2
    while (fs.existsSync(candidate)) {
        candidate= path.join(backup_dir, `${stem}-${counter++}.zip`)
    }
    return candidate
}

export function backup_write_atomic(dest_path, buf) {
    fs.mkdirSync(path.dirname(dest_path), { recursive: true })
    const tmp_path= `${dest_path}.tmp-${process.pid}-${Date.now()}`
    try {
        fs.writeFileSync(tmp_path, buf)
        fs.renameSync(tmp_path, dest_path)
    } catch (err) {
        if (fs.existsSync(tmp_path)) fs.unlinkSync(tmp_path)
        throw err
    }
}

export function backup_create_snapshot(rc, options= Object.create(null)) {
    const out_path= Object.hasOwn(options, 'outPath') ? options.outPath : null
    const note= Object.hasOwn(options, 'note') ? options.note : ''
    const include_props= Object.hasOwn(options, 'includeProperties') ? options.includeProperties : false
    const force= Object.hasOwn(options, 'force') ? options.force : false

    const entries= backup_collect_live_entries(rc.appDataDir, include_props)
    if (entries.length === 0) {
        return { created: false, skipped: true, reason: 'empty', count: 0, path: null }
    }

    const live_digest= backup_compute_digest(entries)
    if (!out_path && !force) {
        const existing= backup_list_archives(rc.backupDir)
        if (existing.length > 0) {
            try {
                const latest_entries= zip_read(fs.readFileSync(existing[0].path))
                if (backup_compute_digest(latest_entries) === live_digest) {
                    return { created: false, skipped: true, reason: 'unchanged', count: entries.length, path: existing[0].path }
                }
            } catch {
                // Unreadable latest archive: proceed to create a fresh backup.
            }
        }
    }

    const target_path= out_path ? path.resolve(out_path) : backup_next_archive_path(rc.backupDir, note)
    const zip_buf= zip_create(entries)
    backup_write_atomic(target_path, zip_buf)

    return {
        created: true,
        skipped: false,
        count: entries.length,
        bytes: zip_buf.length,
        path: target_path,
        digest: live_digest,
    }
}

/**
  * Ensures a deduplicated snapshot exists before mutating live .settings files.
  */
export function backup_ensure_snapshot(rc, note= 'auto') {
    if (!rc.autoBackup || !fs.existsSync(rc.appDataDir)) return null
    const res= backup_create_snapshot(rc, { note, force: false })
    if (res.created) {
        console.log(`[BACKUP] Saved snapshot (${res.count} files): ${res.path}`)
    }
    return res
}

export function backup_resolve_archive(backup_dir, query) {
    const archives= backup_list_archives(backup_dir)
    if (!query) {
        if (archives.length === 0) {
            throw new Error(`No backups found in ${backup_dir}`)
        }
        return archives[0].path
    }

    if (/^\d+$/.test(query)) {
        const idx= Number(query) - 1
        if (idx < 0 || idx >= archives.length) {
            throw new Error(`Backup index ${query} out of range (1..${archives.length}).`)
        }
        return archives[idx].path
    }

    const direct= path.resolve(query)
    if (fs.existsSync(direct)) return direct

    const in_dir= path.join(backup_dir, query)
    if (fs.existsSync(in_dir)) return in_dir

    const with_ext= path.join(backup_dir, `${query}.zip`)
    if (fs.existsSync(with_ext)) return with_ext

    throw new Error(`Backup archive not found: ${query}`)
}
