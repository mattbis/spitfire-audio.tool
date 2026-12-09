// SPDX-License-Identifier: GPL-3.0-or-later

// 1p
import fs from 'node:fs'

export function conf_normalize_settings_file_name(name) {
    const trimmed= name.trim()
    if (trimmed === '*') return '*'
    return trimmed.toLowerCase().endsWith('.settings') ? trimmed : `${trimmed}.settings`
}

export function conf_read_tag(file_path) {
    const map= new Map()
    if (!fs.existsSync(file_path)) return map

    const content= fs.readFileSync(file_path, 'utf8')
    for (const raw_line of content.split(/\r?\n/)) {
        const line= raw_line.trim()
        if (!line || line.startsWith('#')) continue

        const parts= line.split(',').map((s) => s.trim())
        if (parts.length < 3) continue

        const file_key= conf_normalize_settings_file_name(parts[0])
        map.set(file_key, { preload: parts[1], buffer: parts[2] })
    }
    return map
}

export function conf_write_tag(file_path, entries_map) {
    const rows= []
    for (const [plugin, { preload, buffer }] of entries_map.entries()) {
        rows.push({
            plugin: String(plugin),
            preload: String(preload),
            buffer: String(buffer),
        })
    }

    rows.sort((a, b) => {
        if (a.plugin === '*') return -1
        if (b.plugin === '*') return 1
        return a.plugin.localeCompare(b.plugin)
    })

    const col1_width= Math.max('# plugin'.length, ...rows.map((r) => r.plugin.length))
    const col2_width= Math.max('preload'.length, ...rows.map((r) => r.preload.length))

    const lines= [`${'# plugin'.padEnd(col1_width)} , ${'preload'.padEnd(col2_width)} , buffer`]
    for (const r of rows) {
        lines.push(`${r.plugin.padEnd(col1_width)} , ${r.preload.padEnd(col2_width)} , ${r.buffer}`)
    }

    fs.writeFileSync(file_path, lines.join('\r\n') + '\r\n', 'utf8')
}

export function conf_read_aliases(file_path) {
    const map= new Map()
    if (!fs.existsSync(file_path)) return map

    const content= fs.readFileSync(file_path, 'utf8')
    for (const raw_line of content.split(/\r?\n/)) {
        const line= raw_line.trim()
        if (!line || line.startsWith('#')) continue

        const comma_idx= line.indexOf(',')
        if (comma_idx === -1) continue

        const alias= line.slice(0, comma_idx).trim().toLowerCase()
        const settings_file= conf_normalize_settings_file_name(line.slice(comma_idx + 1))
        if (alias && settings_file) {
            map.set(alias, settings_file)
        }
    }
    return map
}

export function conf_write_aliases(file_path, aliases_map) {
    const rows= []
    for (const [alias, settings_file] of aliases_map.entries()) {
        rows.push({ alias: alias.toLowerCase(), settingsFile: settings_file })
    }

    rows.sort((a, b) => a.settingsFile.localeCompare(b.settingsFile))

    const col1_width= Math.max('# alias'.length, ...rows.map((r) => r.alias.length))
    const lines= [`${'# alias'.padEnd(col1_width)} , settings_file`]
    for (const r of rows) {
        lines.push(`${r.alias.padEnd(col1_width)} , ${r.settingsFile}`)
    }

    fs.writeFileSync(file_path, lines.join('\r\n') + '\r\n', 'utf8')
}

const KNOWN_PRESETS= Object.freeze({
    'Abbey Road One': 'aro',
    'BBC Symphony Orchestra': 'bbcso',
    'Darkstar - Haunted House': 'darkstar',
    'Eric Whitacre Choir Evo Grid': 'ewc-grid',
    'Eric Whitacre Choir': 'ewc',
    'Labs': 'labs',
    'Lea Bertucci - Acoustic Shadows': 'shadows',
    'Lea Bertucci - Xtended Vox': 'xvox',
    'Mabe Fratti and Concepcion Huerta - Estatica': 'estatica',
    'Nok Cultural Ensemble - Tape Percussion': 'nok',
    'Originals - Abe Laboriel Jr Drums': 'drums',
    'Originals - Epic Brass and Woodwinds': 'ebw',
    'Originals - Epic Choir': 'echoir',
    'Originals - Intimate Strings': 'istrings',
    'Originals - Wurli': 'wurli',
    'Solar': 'solar',
})

export function conf_suggest_default_alias(file_name, existing_aliases= new Set()) {
    const base= file_name.replace(/\.settings$/i, '').trim()

    if (Object.hasOwn(KNOWN_PRESETS, base) && !existing_aliases.has(KNOWN_PRESETS[base])) {
        return KNOWN_PRESETS[base]
    }

    const slug= base
        .toLowerCase()
        .replace(/^originals\s*-\s*/, '')
        .replace(/[^a-z0-9]+/g, '-')
        .replace(/^-|-$/g, '')

    let candidate= slug || 'plugin'
    let counter= 2
    while (existing_aliases.has(candidate)) {
        candidate= `${slug}-${counter++}`
    }
    return candidate
}
