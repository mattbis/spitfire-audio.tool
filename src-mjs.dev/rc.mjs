// SPDX-License-Identifier: GPL-3.0-or-later

// 1p
import fs from 'node:fs'
import os from 'node:os'
import path from 'node:path'
import { fileURLToPath } from 'node:url'

const __dirname= path.dirname(fileURLToPath(import.meta.url))
const PROJECT_ROOT= path.resolve(__dirname, '..')

const RC_FILENAMES= Object.freeze(['.spitfireaudiorc', '.spaurc', '.spitfirememrc', '.spfmrc'])

function rc_expand_path(raw_path) {
    if (!raw_path) return raw_path
    let result= raw_path.trim()

    if (result.startsWith('~/') || result.startsWith('~\\') || result === '~') {
        result= path.join(os.homedir(), result.slice(1))
    }

    result= result.replace(/%([^%]+)%/g, (_, name) => process.env[name] ?? `%${name}%`)
    result= result.replace(/\$\{?([A-Za-z_][A-Za-z0-9_]*)\}?/g, (_, name) => process.env[name] ?? '')

    return path.resolve(result)
}

export function rc_parse_file(rc_path) {
    const cfg= Object.create(null)
    if (!fs.existsSync(rc_path)) return cfg

    const content= fs.readFileSync(rc_path, 'utf8')
    for (const raw_line of content.split(/\r?\n/)) {
        const line= raw_line.trim()
        if (!line || line.startsWith('#') || line.startsWith(';')) continue

        const match= line.match(/^([A-Za-z0-9_.-]+)\s*(?:=|,|:)\s*(.+)$/)
        if (!match) continue

        const key= match[1].trim().toLowerCase()
        const val= match[2].trim().replace(/^["']|["']$/g, '')
        cfg[key]= val
    }
    return cfg
}

export function rc_find_file() {
    if (process.env.SPITFIRE_RC && fs.existsSync(process.env.SPITFIRE_RC)) {
        return path.resolve(process.env.SPITFIRE_RC)
    }

    const search_dirs= [process.cwd(), PROJECT_ROOT, os.homedir()]
    for (const dir of search_dirs) {
        for (const name of RC_FILENAMES) {
            const candidate= path.join(dir, name)
            if (fs.existsSync(candidate)) {
                return candidate
            }
        }
    }
    return null
}

function rc_parse_bool(raw, fallback) {
    if (raw === undefined || raw === null || raw === '') return fallback
    const lower= String(raw).trim().toLowerCase()
    if (lower === '1' || lower === 'true' || lower === 'yes' || lower === 'on') return true
    if (lower === '0' || lower === 'false' || lower === 'no' || lower === 'off') return false
    return fallback
}

export function rc_load_runtime_config() {
    const rc_file= rc_find_file()
    const rc= rc_file ? rc_parse_file(rc_file) : Object.create(null)

    const default_app_data=
        process.platform === 'win32'
            ? path.join(process.env.APPDATA || path.join(os.homedir(), 'AppData', 'Roaming'), 'Spitfire Audio', 'Settings')
            : path.join(os.homedir(), 'Library', 'Application Support', 'Spitfire Audio', 'Settings')

    const default_etc_dir= path.join(os.homedir(), '.spitfiremem', 'settings')

    const etc_dir_raw=
        process.env.SPITFIRE_ETC_DIR ||
        rc.etc_dir ||
        rc.settings_dir ||
        rc.config_dir ||
        default_etc_dir

    const etc_dir= rc_expand_path(etc_dir_raw)

    const app_data_dir_raw=
        process.env.SPITFIRE_APPDATA_DIR ||
        rc.appdata_dir ||
        rc.spitfire_settings_dir ||
        rc.live_dir ||
        default_app_data

    const default_backup_dir= path.join(path.dirname(etc_dir), 'backups')
    const backup_dir_raw=
        process.env.SPITFIRE_BACKUP_DIR ||
        rc.backup_dir ||
        default_backup_dir

    const auto_backup_raw=
        process.env.SPITFIRE_AUTO_BACKUP !== undefined
            ? process.env.SPITFIRE_AUTO_BACKUP
            : rc.auto_backup

    return {
        rcFile: rc_file,
        etcDir: etc_dir,
        appDataDir: rc_expand_path(app_data_dir_raw),
        backupDir: rc_expand_path(backup_dir_raw),
        autoBackup: rc_parse_bool(auto_backup_raw, true),
        defaultTag: rc.default_tag || 'default',
    }
}
