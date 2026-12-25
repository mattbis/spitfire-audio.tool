// SPDX-License-Identifier: GPL-3.0-or-later

// 1p
import fs from 'node:fs'
import path from 'node:path'

// 2p
import { backup_ensure_snapshot } from './backup.mjs'
import { conf_normalize_settings_file_name, conf_read_aliases } from './conf.mjs'
import { juce_get_prop, juce_set_prop } from './juce-xml.mjs'
import { rc_load_runtime_config } from './rc.mjs'

const PROP_PITCH_VOICE_LIMIT= 'defaultPitchStretchVoiceLimit'

function pitch_voices_print_help() {
    console.log(`spau.tool pitch-voices — Manage JUCE defaultPitchStretchVoiceLimit in .settings files

Usage:
  spau.tool pitch-voices status                Show defaultPitchStretchVoiceLimit for all plugins that have it
  spau.tool pitch-voices set <limit> [target...]
                                               Set defaultPitchStretchVoiceLimit on matching plugins (or all
                                               plugins that have the property if no target is given)

Notes:
  Targets can be aliases (from aliases.conf) or .settings filenames.
  Only .settings files that already contain defaultPitchStretchVoiceLimit are modified.
`)
}

function pitch_voices_parse_limit(raw) {
    const trimmed= String(raw).trim()
    if (!/^\d+$/.test(trimmed) || Number(trimmed) <= 0) {
        throw new Error(`Invalid pitch-stretch voice limit "${raw}". Expected a positive integer.`)
    }
    return trimmed
}

function pitch_voices_resolve_targets(targets, aliases_map, appdata_dir) {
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

function pitch_voices_status(appdata_dir) {
    if (!fs.existsSync(appdata_dir)) {
        throw new Error(`AppData settings directory not found: ${appdata_dir}`)
    }

    const files= fs.readdirSync(appdata_dir)
        .filter((f) => f.toLowerCase().endsWith('.settings'))
        .sort((a, b) => a.localeCompare(b))

    let found= 0
    for (const file of files) {
        const xml= fs.readFileSync(path.join(appdata_dir, file), 'utf8')
        const val= juce_get_prop(xml, PROP_PITCH_VOICE_LIMIT)
        if (val === null) continue
        found++
        console.log(`${file.padEnd(50)} ${val}`)
    }

    console.log('')
    console.log(`Found ${found} plugin(s) with ${PROP_PITCH_VOICE_LIMIT} (out of ${files.length} .settings files).`)
}

function pitch_voices_set(rc, raw_limit, targets) {
    const appdata_dir= rc.appDataDir
    const etc_dir= rc.etcDir
    if (!fs.existsSync(appdata_dir)) {
        throw new Error(`AppData settings directory not found: ${appdata_dir}`)
    }

    const new_val= pitch_voices_parse_limit(raw_limit)
    const aliases_map= conf_read_aliases(path.join(etc_dir, 'aliases.conf'))
    const files= pitch_voices_resolve_targets(targets, aliases_map, appdata_dir)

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
        const old_val= juce_get_prop(xml, PROP_PITCH_VOICE_LIMIT)
        if (old_val === null) {
            if (targets.length > 0) {
                console.log(`[SKIP]    ${file} (no ${PROP_PITCH_VOICE_LIMIT} property)`)
            }
            skipped_count++
            continue
        }

        const res= juce_set_prop(xml, PROP_PITCH_VOICE_LIMIT, new_val)
        if (res.changed) {
            if (!backed_up) {
                backup_ensure_snapshot(rc, 'pitch-voices-set')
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

export function pitch_voices_cmd(args) {
    const sub= (args[0] || 'status').toLowerCase()
    if (sub === '--help' || sub === '-h' || sub === 'help') {
        pitch_voices_print_help()
        return
    }

    const rc= rc_load_runtime_config()
    if (sub === 'status') {
        pitch_voices_status(rc.appDataDir)
        return
    }

    if (sub === 'set') {
        const raw_limit= args[1]
        if (!raw_limit) {
            throw new Error('Missing value for "pitch-voices set". Usage: spau.tool pitch-voices set <limit> [target...]')
        }
        pitch_voices_set(rc, raw_limit, args.slice(2))
        return
    }

    throw new Error(`Unknown pitch-voices subcommand "${sub}". Run "spau.tool pitch-voices --help" for usage.`)
}
