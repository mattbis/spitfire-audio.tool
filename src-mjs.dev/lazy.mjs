// SPDX-License-Identifier: GPL-3.0-or-later

// 1p
import fs from 'node:fs'
import path from 'node:path'

// 2p
import { backup_ensure_snapshot } from './backup.mjs'
import { conf_normalize_settings_file_name, conf_read_aliases } from './conf.mjs'
import { juce_get_prop, juce_set_prop } from './juce-xml.mjs'
import { rc_load_runtime_config } from './rc.mjs'

const PROP_LAZY_PRELOAD= 'defaultLazyTechniquePreload'

function lazy_print_help() {
    console.log(`spau.tool lazy — Manage JUCE defaultLazyTechniquePreload in .settings files

Usage:
  spau.tool lazy status                  Show defaultLazyTechniquePreload for all plugins that have it
  spau.tool lazy set <0|1|off|on> [target...]
                                         Set defaultLazyTechniquePreload on matching plugins (or all
                                         plugins that have the property if no target is given)

Notes:
  Targets can be aliases (from aliases.conf) or .settings filenames.
  Only .settings files that already contain defaultLazyTechniquePreload are modified.
`)
}

function lazy_parse_val(raw) {
    const lower= String(raw).trim().toLowerCase()
    if (lower === '0' || lower === 'off' || lower === 'false') return '0'
    if (lower === '1' || lower === 'on' || lower === 'true') return '1'
    throw new Error(`Invalid lazy preload value "${raw}". Use 0, 1, off, or on.`)
}

function lazy_resolve_targets(targets, aliases_map, appdata_dir) {
    if (targets.length === 0) {
        return fs.readdirSync(appdata_dir)
            .filter((f) => f.toLowerCase().endsWith('.settings'))
            .sort((a, b) => a.localeCompare(b))
    }

    const resolved= []
    for (const target of targets) {
        const lower= target.trim().toLowerCase()
        const aliased= aliases_map.get(lower)
        resolved.push(aliased || conf_normalize_settings_file_name(target))
    }
    return resolved
}

function lazy_status(appdata_dir) {
    if (!fs.existsSync(appdata_dir)) {
        throw new Error(`AppData settings directory not found: ${appdata_dir}`)
    }

    const files= fs.readdirSync(appdata_dir)
        .filter((f) => f.toLowerCase().endsWith('.settings'))
        .sort((a, b) => a.localeCompare(b))

    let found= 0
    for (const file of files) {
        const xml= fs.readFileSync(path.join(appdata_dir, file), 'utf8')
        const val= juce_get_prop(xml, PROP_LAZY_PRELOAD)
        if (val === null) continue
        found++
        const label= val === '1' ? 'on (1)' : val === '0' ? 'off (0)' : val
        console.log(`${file.padEnd(50)} ${label}`)
    }

    console.log('')
    console.log(`Found ${found} plugin(s) with ${PROP_LAZY_PRELOAD} (out of ${files.length} .settings files).`)
}

function lazy_set(rc, raw_val, targets) {
    const appdata_dir= rc.appDataDir
    const etc_dir= rc.etcDir
    if (!fs.existsSync(appdata_dir)) {
        throw new Error(`AppData settings directory not found: ${appdata_dir}`)
    }

    const new_val= lazy_parse_val(raw_val)
    const aliases_map= conf_read_aliases(path.join(etc_dir, 'aliases.conf'))
    const files= lazy_resolve_targets(targets, aliases_map, appdata_dir)

    let changed_count= 0
    let skipped_count= 0
    let backed_up= false

    for (const file of files) {
        const full_path= path.join(appdata_dir, file)
        if (!fs.existsSync(full_path)) {
            console.log(`[MISSING] ${file}`)
            skipped_count++
            continue
        }

        const xml= fs.readFileSync(full_path, 'utf8')
        const old_val= juce_get_prop(xml, PROP_LAZY_PRELOAD)
        if (old_val === null) {
            if (targets.length > 0) {
                console.log(`[SKIP]    ${file} (no ${PROP_LAZY_PRELOAD} property)`)
            }
            skipped_count++
            continue
        }

        const res= juce_set_prop(xml, PROP_LAZY_PRELOAD, new_val)
        if (res.changed) {
            if (!backed_up) {
                backup_ensure_snapshot(rc, 'lazy-set')
                backed_up= true
            }
            fs.writeFileSync(full_path, res.xml, 'utf8')
            console.log(`[UPDATED] ${file}: ${old_val} -> ${new_val}`)
            changed_count++
        } else {
            console.log(`[OK]      ${file}: already ${new_val}`)
        }
    }

    console.log('')
    console.log(`Updated ${changed_count} file(s), skipped ${skipped_count}.`)
}

export function lazy_cmd(args) {
    const sub= (args[0] || 'status').toLowerCase()
    if (sub === '--help' || sub === '-h' || sub === 'help') {
        lazy_print_help()
        return
    }

    const rc= rc_load_runtime_config()
    if (sub === 'status') {
        lazy_status(rc.appDataDir)
        return
    }

    if (sub === 'set') {
        const raw_val= args[1]
        if (!raw_val) {
            throw new Error('Missing value for "lazy set". Usage: spau.tool lazy set <0|1|off|on> [target...]')
        }
        lazy_set(rc, raw_val, args.slice(2))
        return
    }

    throw new Error(`Unknown lazy subcommand "${sub}". Run "spau.tool lazy --help" for usage.`)
}
