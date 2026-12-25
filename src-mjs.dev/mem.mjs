// SPDX-License-Identifier: GPL-3.0-or-later

// 1p
import fs from 'node:fs'
import os from 'node:os'
import path from 'node:path'
import readline from 'node:readline'
import { execFileSync, spawn } from 'node:child_process'
// 2p
import {
    juce_get_preload_and_buffer,
    juce_set_preload_and_buffer,
} from "./juce-xml.mjs"
import {
    conf_normalize_settings_file_name,
    conf_read_tag,
    conf_write_tag,
    conf_read_aliases,
    conf_write_aliases,
    conf_suggest_default_alias,
} from "./conf.mjs"
import { rc_load_runtime_config } from "./rc.mjs"
import { backup_ensure_snapshot } from "./backup.mjs"

const RUNTIME_CFG= rc_load_runtime_config()
const APPDATA_SETTINGS_DIR= RUNTIME_CFG.appDataDir
const ETC_SETTINGS_DIR= RUNTIME_CFG.etcDir
const RC_FILE_USED= RUNTIME_CFG.rcFile

const ACTIVE_TAG_FILE= path.join(ETC_SETTINGS_DIR, 'active_tag')
const ALIASES_FILE= path.join(ETC_SETTINGS_DIR, 'aliases.conf')
const DEFAULT_TAG= RUNTIME_CFG.defaultTag || 'default'

function mem_ensure_etc_dir() {
    if (!fs.existsSync(ETC_SETTINGS_DIR)) {
        fs.mkdirSync(ETC_SETTINGS_DIR, { recursive: true })
    }
}

function mem_get_tag_conf_path(tag) {
    return path.join(ETC_SETTINGS_DIR, `${tag}.conf`)
}

function mem_get_active_tag() {
    if (!fs.existsSync(ACTIVE_TAG_FILE)) return DEFAULT_TAG
    const tag= fs.readFileSync(ACTIVE_TAG_FILE, 'utf8').trim()
    return tag || DEFAULT_TAG
}

function mem_set_active_tag(tag) {
    mem_ensure_etc_dir()
    fs.writeFileSync(ACTIVE_TAG_FILE, `${tag}\r\n`, 'utf8')
}

function mem_list_live_settings_files() {
    if (!fs.existsSync(APPDATA_SETTINGS_DIR)) {
        throw new Error(`Spitfire Settings directory not found: ${APPDATA_SETTINGS_DIR}`)
    }
    return fs
        .readdirSync(APPDATA_SETTINGS_DIR)
        .filter((f) => f.toLowerCase().endsWith('.settings'))
        .sort((a, b) => a.localeCompare(b))
}

function mem_list_available_tags() {
    mem_ensure_etc_dir()
    return fs
        .readdirSync(ETC_SETTINGS_DIR)
        .filter((f) => f.toLowerCase().endsWith('.conf') && f.toLowerCase() !== 'aliases.conf')
        .map((f) => f.replace(/\.conf$/i, ''))
        .sort((a, b) => {
            if (a === DEFAULT_TAG) return -1
            if (b === DEFAULT_TAG) return 1
            return a.localeCompare(b)
        })
}

function mem_ask_yes_no(question) {
    return new Promise((resolve) => {
        const rl= readline.createInterface({
            input: process.stdin,
            output: process.stdout,
        })
        rl.question(`${question} (y/n): `, (answer) => {
            rl.close()
            const normalized= answer.trim().toLowerCase()
            resolve(normalized === 'y' || normalized === 'yes')
        })
    })
}

/**
  * Resolves a user query (alias, filename with or without .settings) to the canonical .settings filename.
  */
function mem_resolve_target_file(query, aliasesMap, liveFiles) {
    if (query === '*') return '*'

    const qLower= query.trim().toLowerCase()

    // 1. Exact alias match
    if (aliasesMap.has(qLower)) {
        return aliasesMap.get(qLower)
    }

    // 2. Exact filename match (case-insensitive, with or without .settings)
    const normQuery= conf_normalize_settings_file_name(query).toLowerCase()
    for (const file of liveFiles) {
        if (file.toLowerCase() === normQuery) {
            return file
        }
    }

    // 3. Unique substring match on filename or alias
    const substringMatches= liveFiles.filter((f) =>
        f.toLowerCase().replace(/\.settings$/i, '').includes(qLower)
    )
    if (substringMatches.length === 1) {
        return substringMatches[0]
    }

    throw new Error(
        `Could not resolve plugin "${query}". Run "spau.tool mem alias list" to see available aliases and files.`
    )
}

/**
  * Resolves the target { preload, buffer, source } for a given plugin under a given tag.
  * Fallback order:
  *  1. Specific file entry in <tag>.conf
  *  2. Wildcard '*' entry in <tag>.conf
  *  3. Specific file entry in default.conf
  *  4. Wildcard '*' entry in default.conf
  */
function mem_resolve_tag_target(fileName, tag, tagMap, defaultMap) {
    if (tagMap.has(fileName)) {
        return { ...tagMap.get(fileName), source: tag }
    }
    if (tagMap.has('*')) {
        return { ...tagMap.get('*'), source: `${tag}(*)` }
    }
    if (defaultMap.has(fileName)) {
        return { ...defaultMap.get(fileName), source: DEFAULT_TAG }
    }
    if (defaultMap.has('*')) {
        return { ...defaultMap.get('*'), source: `${DEFAULT_TAG}(*)` }
    }
    return null
}

function mem_get_reverse_alias_map(aliasesMap) {
    const rev= new Map()
    for (const [alias, file] of aliasesMap.entries()) {
        rev.set(file, alias)
    }
    return rev
}

/**
  * COMMAND: init
  * Reads current live .settings files to create default.conf and aliases.conf
  */
async function mem_cmd_init(args) {
    mem_ensure_etc_dir()
    const force= args.includes('--force') || args.includes('-f')
    const defaultConfPath= mem_get_tag_conf_path(DEFAULT_TAG)
    const liveFiles= mem_list_live_settings_files()

    if (fs.existsSync(defaultConfPath) && !force) {
        const ok= await mem_ask_yes_no(
            `default.conf already exists at ${defaultConfPath}. Overwrite with current live values?`
        )
        if (!ok) {
            console.log('Aborted init.')
            return
        }
    }

    const defaultMap= new Map()
    for (const file of liveFiles) {
        const xml= fs.readFileSync(path.join(APPDATA_SETTINGS_DIR, file), 'utf8')
        const { preload, buffer }= juce_get_preload_and_buffer(xml)
        defaultMap.set(file, {
            preload: preload ?? '18880',
            buffer: buffer ?? '198500',
        })
    }

    conf_write_tag(defaultConfPath, defaultMap)
    console.log(`Saved ${defaultMap.size} plugins to ${defaultConfPath}`)

    // Seed aliases.conf (preserving any existing aliases)
    const aliasesMap= conf_read_aliases(ALIASES_FILE)
    const reverseAliases= mem_get_reverse_alias_map(aliasesMap)
    const usedAliases= new Set(aliasesMap.keys())
    let addedAliases= 0

    for (const file of liveFiles) {
        if (!reverseAliases.has(file)) {
            const alias= conf_suggest_default_alias(file, usedAliases)
            aliasesMap.set(alias, file)
            usedAliases.add(alias)
            addedAliases++
        }
    }
    conf_write_aliases(ALIASES_FILE, aliasesMap)
    if (addedAliases > 0) {
        console.log(`Generated ${addedAliases} aliases in ${ALIASES_FILE}`)
    }

    if (!fs.existsSync(ACTIVE_TAG_FILE)) {
        mem_set_active_tag(DEFAULT_TAG)
        console.log(`Active tag initialized to "${DEFAULT_TAG}"`)
    }
}

/**
  * COMMAND: status
  * Prints column-aligned table of all plugins, live values, active tag target, and status.
  */
function mem_cmd_status() {
    mem_ensure_etc_dir()
    const activeTag= mem_get_active_tag()
    const liveFiles= mem_list_live_settings_files()
    const aliasesMap= conf_read_aliases(ALIASES_FILE)
    const revAliases= mem_get_reverse_alias_map(aliasesMap)
    const defaultMap= conf_read_tag(mem_get_tag_conf_path(DEFAULT_TAG))
    const tagMap= activeTag === DEFAULT_TAG ? defaultMap : conf_read_tag(mem_get_tag_conf_path(activeTag))

    console.log(`Active Tag : ${activeTag}`)
    console.log(`RC File    : ${RC_FILE_USED || '(none - using defaults)'}`)
    console.log(`Config Dir : ${ETC_SETTINGS_DIR}`)
    console.log(`AppData Dir: ${APPDATA_SETTINGS_DIR}\n`)

    const rows= liveFiles.map((file) => {
        const alias= revAliases.get(file) || '-'
        const xml= fs.readFileSync(path.join(APPDATA_SETTINGS_DIR, file), 'utf8')
        const live= juce_get_preload_and_buffer(xml)
        const target= mem_resolve_tag_target(file, activeTag, tagMap, defaultMap)

        let state= 'UNTRACKED'
        if (target) {
            const matches= String(live.preload) === String(target.preload) &&
                String(live.buffer) === String(target.buffer)
            if (matches) {
                state = target.source === DEFAULT_TAG && activeTag !== DEFAULT_TAG ? 'OK (default)' : 'OK'
            } else {
                state = `DRIFT (expected ${target.preload}, ${target.buffer})`
            }
        }

        return {
            alias,
            file,
            preload: String(live.preload ?? '-'),
            buffer: String(live.buffer ?? '-'),
            source: target ? target.source : '-',
            state,
        }
    })

    const wAlias= Math.max('alias'.length, ...rows.map((r) => r.alias.length))
    const wFile= Math.max('# plugin'.length, ...rows.map((r) => r.file.length))
    const wPreload= Math.max('preload'.length, ...rows.map((r) => r.preload.length))
    const wBuffer= Math.max('buffer'.length, ...rows.map((r) => r.buffer.length))
    const wSource= Math.max('source'.length, ...rows.map((r) => r.source.length))

    const header= [
        'alias'.padEnd(wAlias),
        '# plugin'.padEnd(wFile),
        'preload'.padEnd(wPreload),
        'buffer'.padEnd(wBuffer),
        'source'.padEnd(wSource),
        'status',
    ].join(' , ')

    console.log(header)
    console.log('-'.repeat(header.length))

    for (const r of rows) {
        console.log(
            [
                r.alias.padEnd(wAlias),
                r.file.padEnd(wFile),
                r.preload.padEnd(wPreload),
                r.buffer.padEnd(wBuffer),
                r.source.padEnd(wSource),
                r.state,
            ].join(' , ')
        )
    }
}

/**
  * Applies a tag's configuration across all live .settings files, only writing files that changed.
  */
function mem_apply_tag_to_live_files(tag) {
    const defaultConfPath= mem_get_tag_conf_path(DEFAULT_TAG)
    if (!fs.existsSync(defaultConfPath)) {
        throw new Error(`default.conf not found. Run "spau.tool mem init" first.`)
    }

    const tagConfPath= mem_get_tag_conf_path(tag)
    if (tag !== DEFAULT_TAG && !fs.existsSync(tagConfPath)) {
        throw new Error(
            `Tag "${tag}" does not exist (${tagConfPath}). Create it with "spau.tool mem tag create ${tag}" or "spau.tool mem set ... --tag ${tag}".`
        )
    }

    const defaultMap= conf_read_tag(defaultConfPath)
    const tagMap= tag === DEFAULT_TAG ? defaultMap : conf_read_tag(tagConfPath)
    const liveFiles= mem_list_live_settings_files()

    let updatedCount= 0
    let unchangedCount= 0
    let backedUp= false

    for (const file of liveFiles) {
        const target= mem_resolve_tag_target(file, tag, tagMap, defaultMap)
        if (!target) continue

        const fullPath= path.join(APPDATA_SETTINGS_DIR, file)
        const xml= fs.readFileSync(fullPath, 'utf8')
        const result= juce_set_preload_and_buffer(xml, target.preload, target.buffer)

        if (result.changed) {
            if (!backedUp) {
                backup_ensure_snapshot(RUNTIME_CFG, 'mem-use')
                backedUp= true
            }
            fs.writeFileSync(fullPath, result.xml, 'utf8')
            updatedCount++
            console.log(
                `  [UPDATED] ${file.padEnd(52)} : (${result.oldPreload}, ${result.oldBuffer}) -> (${target.preload}, ${target.buffer}) [${target.source}]`
            )
        } else {
            unchangedCount++
        }
    }

    mem_set_active_tag(tag)
    console.log(
        `\nSwitched active tag to "${tag}". Updated ${updatedCount} file(s), ${unchangedCount} unchanged.`
    )
}

/**
  * COMMAND: set <alias|file|*> <preload>, <buffer> [--tag <tag>] [-y]
  */
async function mem_cmd_set(args) {
    mem_ensure_etc_dir()

    // Extract optional --tag <tag> and -y / --yes flags
    let explicitTag= null
    let autoYes= false
    const positional= []

    for (let i = 0; i < args.length; i++) {
        const arg= args[i]
        if (arg === '--tag' || arg === '-t') {
            explicitTag = args[++i]
            if (!explicitTag) throw new Error('Missing tag name after --tag')
        } else if (arg === '-y' || arg === '--yes') {
            autoYes = true
        } else {
            positional.push(arg)
        }
    }

    if (positional.length < 2) {
        throw new Error(
            'Usage: spau.tool mem set <alias|file|*> <preload>, <buffer> [--tag <tag>]'
        )
    }

    const targetQuery= positional[0]
    // Support "2000, 198500", "2000,198500", or "2000 198500"
    const numTokens= positional
        .slice(1)
        .join(' ')
        .split(/[\s,]+/)
        .map((s) => s.trim())
        .filter(Boolean)

    if (numTokens.length < 2) {
        throw new Error(
            'Please provide both preload and buffer values, e.g.: spau.tool mem set bbcso 2000, 198500'
        )
    }

    const [preload, buffer]= numTokens
    if (!/^\d+$/.test(preload) || !/^\d+$/.test(buffer)) {
        throw new Error(
            `Invalid preload/buffer numbers: preload="${preload}", buffer="${buffer}". Both must be positive integers.`
        )
    }

    const activeTag= mem_get_active_tag()
    const targetTag= explicitTag || activeTag

    // Prompt if modifying 'default' tag
    if (targetTag === DEFAULT_TAG && !autoYes) {
        const confirmed= await mem_ask_yes_no(
            `Active tag is "${DEFAULT_TAG}". Are you sure you want to modify default.conf baseline values?`
        )
        if (!confirmed) {
            console.log(
                'Aborted. Tip: switch to or create a project tag first (e.g., "spau.tool mem tag use cwd") or pass "--tag cwd".'
            )
            return
        }
    }

    const aliasesMap= conf_read_aliases(ALIASES_FILE)
    const liveFiles= mem_list_live_settings_files()
    const targetFile= mem_resolve_target_file(targetQuery, aliasesMap, liveFiles)

    const tagConfPath= mem_get_tag_conf_path(targetTag)
    const tagMap= conf_read_tag(tagConfPath)
    tagMap.set(targetFile, { preload, buffer })
    conf_write_tag(tagConfPath, tagMap)

    console.log(
        `Saved to ${targetTag}.conf: ${targetFile} -> preload=${preload}, buffer=${buffer}`
    )

    // If the edited tag is currently active, immediately patch the live .settings file(s)
    if (targetTag === activeTag) {
        const filesToPatch= targetFile === '*' ? liveFiles : [targetFile]
        const defaultMap= conf_read_tag(mem_get_tag_conf_path(DEFAULT_TAG))
        let backedUp= false

        for (const file of filesToPatch) {
            const resolved= mem_resolve_tag_target(file, activeTag, tagMap, defaultMap)
            if (!resolved) continue

            const fullPath= path.join(APPDATA_SETTINGS_DIR, file)
            if (!fs.existsSync(fullPath)) continue

            const xml= fs.readFileSync(fullPath, 'utf8')
            const res= juce_set_preload_and_buffer(xml, resolved.preload, resolved.buffer)
            if (res.changed && !backedUp) {
                backup_ensure_snapshot(RUNTIME_CFG, 'mem-set')
                backedUp= true
            }
            if (res.changed) {
                fs.writeFileSync(fullPath, res.xml, 'utf8')
                console.log(
                    `Patched live ${file}: (${res.oldPreload}, ${res.oldBuffer}) -> (${resolved.preload}, ${resolved.buffer})`
                )
            } else {
                console.log(`Live ${file} already at (${resolved.preload}, ${resolved.buffer})`)
            }
        }
    }
}

/**
  * COMMAND: unset <alias|file> [--tag <tag>]
  */
function mem_cmd_unset(args) {
    mem_ensure_etc_dir()
    let explicitTag= null
    const positional= []

    for (let i = 0; i < args.length; i++) {
        if (args[i] === '--tag' || args[i] === '-t') {
            explicitTag = args[++i]
        } else {
            positional.push(args[i])
        }
    }

    if (positional.length < 1) {
        throw new Error('Usage: spau.tool mem unset <alias|file> [--tag <tag>]')
    }

    const activeTag= mem_get_active_tag()
    const targetTag= explicitTag || activeTag
    if (targetTag === DEFAULT_TAG) {
        throw new Error('Cannot unset entries from default.conf.')
    }

    const aliasesMap= conf_read_aliases(ALIASES_FILE)
    const liveFiles= mem_list_live_settings_files()
    const targetFile= mem_resolve_target_file(positional[0], aliasesMap, liveFiles)

    const tagConfPath= mem_get_tag_conf_path(targetTag)
    const tagMap= conf_read_tag(tagConfPath)

    if (!tagMap.has(targetFile)) {
        console.log(`${targetFile} is not overridden in ${targetTag}.conf`)
        return
    }

    tagMap.delete(targetFile)
    conf_write_tag(tagConfPath, tagMap)
    console.log(`Removed ${targetFile} override from ${targetTag}.conf`)

    if (targetTag === activeTag && targetFile !== '*') {
        const defaultMap= conf_read_tag(mem_get_tag_conf_path(DEFAULT_TAG))
        const fallback= mem_resolve_tag_target(targetFile, activeTag, tagMap, defaultMap)
        if (fallback) {
            const fullPath= path.join(APPDATA_SETTINGS_DIR, targetFile)
            const xml= fs.readFileSync(fullPath, 'utf8')
            const res= juce_set_preload_and_buffer(xml, fallback.preload, fallback.buffer)
            if (res.changed) {
                backup_ensure_snapshot(RUNTIME_CFG, 'mem-unset')
            }
            if (res.changed) {
                fs.writeFileSync(fullPath, res.xml, 'utf8')
                console.log(
                    `Reverted live ${targetFile} to ${fallback.source}: (${res.oldPreload}, ${res.oldBuffer}) -> (${fallback.preload}, ${fallback.buffer})`
                )
            }
        }
    }
}

/**
  * COMMAND: get [alias|file]
  */
function mem_cmd_get(args) {
    if (args.length === 0) {
        mem_cmd_status()
        return
    }

    const aliasesMap= conf_read_aliases(ALIASES_FILE)
    const revAliases= mem_get_reverse_alias_map(aliasesMap)
    const liveFiles= mem_list_live_settings_files()
    const targetFile= mem_resolve_target_file(args[0], aliasesMap, liveFiles)

    const fullPath= path.join(APPDATA_SETTINGS_DIR, targetFile)
    const xml= fs.readFileSync(fullPath, 'utf8')
    const live= juce_get_preload_and_buffer(xml)
    const activeTag= mem_get_active_tag()
    const tags= mem_list_available_tags()

    console.log(`Plugin     : ${targetFile}`)
    console.log(`Alias      : ${revAliases.get(targetFile) || '-'}`)
    console.log(`Live XML   : preload = ${live.preload} , buffer = ${live.buffer}`)
    console.log(`Active Tag : ${activeTag}\n`)

    const defaultMap= conf_read_tag(mem_get_tag_conf_path(DEFAULT_TAG))
    const rows= tags.map((tag) => {
        const tagMap= tag === DEFAULT_TAG ? defaultMap : conf_read_tag(mem_get_tag_conf_path(tag))
        const resolved= mem_resolve_tag_target(targetFile, tag, tagMap, defaultMap)
        return {
            tag: tag === activeTag ? `* ${tag}` : `  ${tag}`,
            preload: resolved ? resolved.preload : '-',
            buffer: resolved ? resolved.buffer : '-',
            source: resolved ? resolved.source : '-',
        }
    })

    const wTag= Math.max('# tag'.length, ...rows.map((r) => r.tag.length))
    const wPre= Math.max('preload'.length, ...rows.map((r) => r.preload.length))
    const wBuf= Math.max('buffer'.length, ...rows.map((r) => r.buffer.length))

    console.log(`${'# tag'.padEnd(wTag)} , ${'preload'.padEnd(wPre)} , ${'buffer'.padEnd(wBuf)} , source`)
    for (const r of rows) {
        console.log(
            `${r.tag.padEnd(wTag)} , ${r.preload.padEnd(wPre)} , ${r.buffer.padEnd(wBuf)} , ${r.source}`
        )
    }
}

/**
  * COMMAND: alias [list | set <settings_file> <alias> | rm <alias>]
  */
function mem_cmd_alias(args) {
    mem_ensure_etc_dir()
    const sub= (args[0] || 'list').toLowerCase()
    const aliasesMap= conf_read_aliases(ALIASES_FILE)

    if (sub === 'list' || sub === 'ls') {
        const rows= []
        for (const [alias, settingsFile] of aliasesMap.entries()) {
            rows.push({ alias, settingsFile })
        }
        rows.sort((a, b) => a.settingsFile.localeCompare(b.settingsFile))

        const wAlias= Math.max('# alias'.length, ...rows.map((r) => r.alias.length))
        console.log(`${'# alias'.padEnd(wAlias)} , settings_file`)
        for (const r of rows) {
            console.log(`${r.alias.padEnd(wAlias)} , ${r.settingsFile}`)
        }
        return
    }

    if (sub === 'set') {
        if (args.length < 3) {
            throw new Error('Usage: spau.tool mem alias set "<settings file or existing alias>" <new_alias>')
        }
        const newAlias= args[args.length - 1].trim().toLowerCase()
        const fileQuery= args.slice(1, -1).join(' ').trim()
        const liveFiles= mem_list_live_settings_files()
        const targetFile= mem_resolve_target_file(fileQuery, aliasesMap, liveFiles)

        // Remove any existing alias pointing to this file so each file has one canonical alias
        for (const [existingAlias, mappedFile] of aliasesMap.entries()) {
            if (mappedFile.toLowerCase() === targetFile.toLowerCase()) {
                aliasesMap.delete(existingAlias)
            }
        }

        aliasesMap.set(newAlias, targetFile)
        conf_write_aliases(ALIASES_FILE, aliasesMap)
        console.log(`Alias set: ${newAlias} -> ${targetFile}`)
        return
    }

    if (sub === 'rm' || sub === 'remove' || sub === 'delete') {
        const targetAlias= (args[1] || '').trim().toLowerCase()
        if (!targetAlias) {
            throw new Error('Usage: spau.tool mem alias rm <alias>')
        }
        if (!aliasesMap.has(targetAlias)) {
            throw new Error(`Alias "${targetAlias}" not found.`)
        }
        const file= aliasesMap.get(targetAlias)
        aliasesMap.delete(targetAlias)
        conf_write_aliases(ALIASES_FILE, aliasesMap)
        console.log(`Removed alias "${targetAlias}" (${file})`)
        return
    }

    throw new Error(`Unknown alias subcommand "${sub}". Use: list, set, rm`)
}

/**
  * COMMAND: tag [list | use <tag> | create <tag> [--from <tag|live>] | sync]
  */
function mem_cmd_tag(args) {
    mem_ensure_etc_dir()
    const sub= (args[0] || 'list').toLowerCase()
    const activeTag= mem_get_active_tag()

    if (sub === 'list' || sub === 'ls') {
        const tags= mem_list_available_tags()
        console.log('# Available Tags (* = active):')
        for (const t of tags) {
            const marker= t === activeTag ? '*' : ' '
            const map= conf_read_tag(mem_get_tag_conf_path(t))
            console.log(` ${marker} ${t.padEnd(15)} (${map.size} configured entries)`)
        }
        return
    }

    if (sub === 'use' || sub === 'switch') {
        const targetTag= args[1]
        if (!targetTag) {
            throw new Error('Usage: spau.tool mem tag use <tag>')
        }
        mem_apply_tag_to_live_files(targetTag)
        return
    }

    if (sub === 'create' || sub === 'new') {
        const newTag= args[1]
        if (!newTag) {
            throw new Error('Usage: spau.tool mem tag create <tag> [--from <other_tag|live>]')
        }
        const confPath= mem_get_tag_conf_path(newTag)
        if (fs.existsSync(confPath)) {
            throw new Error(`Tag "${newTag}" already exists at ${confPath}`)
        }

        let fromSource= null
        const fromIdx= args.indexOf('--from')
        if (fromIdx !== -1 && args[fromIdx + 1]) {
            fromSource = args[fromIdx + 1]
        }

        const map= new Map()
        if (fromSource === 'live') {
            for (const file of mem_list_live_settings_files()) {
                const xml= fs.readFileSync(path.join(APPDATA_SETTINGS_DIR, file), 'utf8')
                const { preload, buffer }= juce_get_preload_and_buffer(xml)
                map.set(file, { preload: preload ?? '18880', buffer: buffer ?? '198500' })
            }
        } else if (fromSource) {
            const srcPath= mem_get_tag_conf_path(fromSource)
            if (!fs.existsSync(srcPath)) {
                throw new Error(`Source tag "${fromSource}" does not exist.`)
            }
            for (const [k, v] of conf_read_tag(srcPath).entries()) {
                map.set(k, v)
            }
        }

        conf_write_tag(confPath, map)
        console.log(
            `Created tag "${newTag}" (${confPath}) with ${map.size} entries${
                fromSource ? ` cloned from "${fromSource}"` : ' (inherits from default.conf until overridden)'
            }.`
        )
        return
    }

    if (sub === 'sync' || sub === 'pull') {
        const targetTag= args[1] || activeTag
        const confPath= mem_get_tag_conf_path(targetTag)
        const defaultMap= conf_read_tag(mem_get_tag_conf_path(DEFAULT_TAG))
        const tagMap= conf_read_tag(confPath)
        let synced= 0

        for (const file of mem_list_live_settings_files()) {
            const xml= fs.readFileSync(path.join(APPDATA_SETTINGS_DIR, file), 'utf8')
            const live= juce_get_preload_and_buffer(xml)
            const currentTarget= mem_resolve_tag_target(file, targetTag, tagMap, defaultMap)

            if (
                !currentTarget ||
                String(currentTarget.preload) !== String(live.preload) ||
                String(currentTarget.buffer) !== String(live.buffer)
            ) {
                tagMap.set(file, { preload: String(live.preload), buffer: String(live.buffer) })
                synced++
                console.log(`  [SYNCED] ${file} -> (${live.preload}, ${live.buffer}) into ${targetTag}.conf`)
            }
        }

        conf_write_tag(confPath, tagMap)
        console.log(`Synced ${synced} modified plugin(s) from live XML into ${targetTag}.conf.`)
        return
    }

    // Allow shorthand: `spau.tool mem tag <tagname>` to switch directly if <tagname>.conf exists
    if (fs.existsSync(mem_get_tag_conf_path(sub))) {
        mem_apply_tag_to_live_files(sub)
        return
    }

    throw new Error(`Unknown tag subcommand "${sub}". Use: list, use, create, sync`)
}

function mem_print_help() {
    console.log(`spau.tool mem — Spitfire Audio JUCE Preload & Buffer Tag Manager

Usage:
    spau.tool mem init                                         Import live .settings into default.conf & seed aliases
    spau.tool mem status                                       Show active tag, live XML values, and drift status
    spau.tool mem set <alias|file|*> <preload>, <buffer>       Update active tag (prompts y/n if on default) & live XML
                                    [--tag <tag>] [-y]
    spau.tool mem unset <alias|file> [--tag <tag>]             Remove plugin override from tag & revert to default.conf
    spau.tool mem get [alias|file]                             Show plugin's live values and values across all tags

Tag Commands:
    spau.tool mem tag list                                     List all tags and show which is active
    spau.tool mem tag use <tag>   (or: spau.tool mem use <tag>)  Switch active tag and patch changed live .settings files
    spau.tool mem tag create <tag> [--from <tag|live>]         Create a new tag .conf
    spau.tool mem tag sync [tag]                               Pull any live UI changes from AppData into <tag>.conf

Alias Commands:
    spau.tool mem alias list                                   List all short aliases -> .settings files
    spau.tool mem alias set "<settings file>" <alias>          Assign or rename an alias for a .settings file
    spau.tool mem alias rm <alias>                             Remove an alias
`)
}

function mem_print_logging_help() {
    console.log(`spau.tool logging — Spitfire Audio Plugin Logging Directory Manager

Usage:
    spau.tool logging block-windows [--dir <path>]     Deny write/delete access to %APPDATA%\\com.spitfireaudio (read still allowed)
    spau.tool logging unblock-windows [--dir <path>]   Restore access to %APPDATA%\\com.spitfireaudio
    spau.tool logging status [--dir <path>]            Show current ACLs and list %APPDATA%\\com.spitfireaudio
    spau.tool logging check [--dir <path>]             List directory and verify writes are blocked
    spau.tool logging explorer [--dir <path>]          Open %APPDATA%\\com.spitfireaudio in Windows Explorer
`)
}

function mem_resolve_logging_dir(args) {
    const dirFlagIdx= args.indexOf('--dir')
    if (dirFlagIdx !== -1 && args[dirFlagIdx + 1]) {
        return path.resolve(args[dirFlagIdx + 1])
    }
    const appData= process.env.APPDATA || path.join(os.homedir(), 'AppData', 'Roaming')
    return path.join(appData, 'com.spitfireaudio')
}

function mem_cmd_logging(args) {
    const sub= (args[0] || 'status').toLowerCase()
    if (sub === 'help' || sub === '--help' || sub === '-h') {
        mem_print_logging_help()
        return
    }

    if (process.platform !== 'win32') {
        throw new Error('spau.tool logging Windows ACL commands are only supported on Windows.')
    }

    const targetDir= mem_resolve_logging_dir(args.slice(1))

    if (sub === 'block-windows') {
        if (!fs.existsSync(targetDir)) {
            fs.mkdirSync(targetDir, { recursive: true })
        }
        execFileSync('icacls', [targetDir, '/deny', '*S-1-1-0:(OI)(CI)(WD,AD,WEA,WA,D,DC)'], { stdio: 'inherit' })
        console.log(`Blocked write/delete access to ${targetDir} (read/list still allowed)`)
        return
    }

    if (sub === 'unblock-windows') {
        if (!fs.existsSync(targetDir)) {
            console.log(`Directory does not exist: ${targetDir}`)
            return
        }
        execFileSync('icacls', [targetDir, '/remove:d', '*S-1-1-0'], { stdio: 'inherit' })
        console.log(`Restored access to ${targetDir}`)
        return
    }

    if (sub === 'status') {
        if (!fs.existsSync(targetDir)) {
            console.log(`Directory does not exist: ${targetDir}`)
            return
        }
        execFileSync('icacls', [targetDir], { stdio: 'inherit' })
        try {
            const entries= fs.readdirSync(targetDir)
            console.log(`\nContents (${entries.length} item${entries.length === 1 ? '' : 's'}):`)
            for (const entry of entries) {
                console.log(`  ${entry}`)
            }
        } catch (err) {
            console.log(`\nContents: unreadable (${err.code || err.message})`)
        }
        return
    }

    if (sub === 'check') {
        if (!fs.existsSync(targetDir)) {
            console.log(`Directory does not exist: ${targetDir}`)
            return
        }
        try {
            const entries= fs.readdirSync(targetDir)
            console.log(`Readable: yes (${entries.length} item${entries.length === 1 ? '' : 's'} in ${targetDir})`)
            for (const entry of entries) {
                console.log(`  ${entry}`)
            }
        } catch (err) {
            console.log(`Readable: no (${err.code || err.message})`)
        }
        const probeFile= path.join(targetDir, `.spau-write-test-${Date.now()}`)
        try {
            fs.writeFileSync(probeFile, 'test')
            fs.unlinkSync(probeFile)
            console.log('Write check: ALLOWED (logs can still be written)')
        } catch (err) {
            console.log(`Write check: BLOCKED (${err.code || err.message})`)
        }
        return
    }

    if (sub === 'explorer') {
        if (!fs.existsSync(targetDir)) {
            console.log(`Directory does not exist: ${targetDir}`)
            return
        }
        spawn('explorer.exe', [targetDir], { detached: true, stdio: 'ignore' }).unref()
        console.log(`Opened ${targetDir} in Explorer`)
        return
    }

    throw new Error(`Unknown logging subcommand "${sub}". Run "spau.tool logging --help" for usage.`)
}

async function mem_cmd_dispatch(args) {
    const cmd= (args[0] || 'status').toLowerCase()
    const rest= args.slice(1)

    switch (cmd) {
        case 'init':
            await mem_cmd_init(rest)
            break
        case 'status':
        case 'st':
            mem_cmd_status()
            break
        case 'set':
            await mem_cmd_set(rest)
            break
        case 'unset':
        case 'reset':
            mem_cmd_unset(rest)
            break
        case 'get':
            mem_cmd_get(rest)
            break
        case 'alias':
        case 'aliases':
            mem_cmd_alias(rest)
            break
        case 'tag':
        case 'tags':
            mem_cmd_tag(rest)
            break
        case 'use':
        case 'switch':
            if (!rest[0]) throw new Error('Usage: spau.tool mem use <tag>')
            mem_apply_tag_to_live_files(rest[0])
            break
        case 'help':
        case '--help':
        case '-h':
            mem_print_help()
            break
        default:
            throw new Error(`Unknown mem command "${cmd}". Run "spau.tool mem --help" for usage.`)
    }
}

export async function mem_cmd(args) {
    const cmd= (args[0] || "status").toLowerCase()
    const rest= args.slice(1)
    switch (cmd) {
        case "init": await mem_cmd_init(rest); break
        case "status": case "st": mem_cmd_status(); break
        case "set": await mem_cmd_set(rest); break
        case "unset": case "reset": mem_cmd_unset(rest); break
        case "get": mem_cmd_get(rest); break
        case "alias": case "aliases": mem_cmd_alias(rest); break
        case "tag": case "tags": mem_cmd_tag(rest); break
        case "use": case "switch":
            if (!rest[0]) throw new Error("Usage: spau.tool mem use <tag>")
            mem_apply_tag_to_live_files(rest[0])
            break
        case "help": case "--help": case "-h":
            console.log("Usage: spau.tool mem <init|status|set|unset|get|tag|alias|use>")
            break
        default:
            throw new Error(`Unknown mem command "${cmd}". Run "spau.tool mem --help" for usage.`)
    }
}
