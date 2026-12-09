// SPDX-License-Identifier: GPL-3.0-or-later

// 1p
import fs from 'node:fs'
import path from 'node:path'

function paths_default_config() {
    const appdata= process.env.APPDATA || ''
    return path.join(appdata, 'Spitfire Audio', 'Settings', 'Spitfire.properties')
}

function paths_print_help() {
    console.log(`spau.tool paths — Verify Spitfire Audio library config paths

Usage:
  spau.tool paths [config] [--missing] [--json]
  spau.tool paths check [config] [--missing] [--json]

Defaults:
  config          %APPDATA%\\Spitfire Audio\\Settings\\Spitfire.properties

Options:
  --missing, -m   Only print libraries/paths that do not exist
  --json          Output results as JSON
  --help, -h      Show this help message
`)
}

function paths_parse_args(args) {
    let config_path= null
    let only_missing= false
    let as_json= false

    for (const arg of args) {
        if (arg === 'check' && !config_path) continue
        if (arg === '--missing' || arg === '-m') {
            only_missing= true
        } else if (arg === '--json') {
            as_json= true
        } else if (arg === '--help' || arg === '-h') {
            return { help: true }
        } else if (!arg.startsWith('-') && !config_path) {
            config_path= arg
        } else {
            throw new Error(`Unknown argument "${arg}". Run "spau.tool paths --help" for usage.`)
        }
    }

    if (!config_path) {
        config_path= paths_default_config()
    }

    return { help: false, config_path, only_missing, as_json }
}

function paths_scan_config(config_obj) {
    const results= []
    let total_paths= 0
    let missing_paths= 0

    for (const [library, categories] of Object.entries(config_obj)) {
        if (!categories || typeof categories !== 'object' || Array.isArray(categories)) continue

        const lib_missing= []
        let lib_total= 0

        for (const [category, entries] of Object.entries(categories)) {
            if (!Array.isArray(entries)) continue

            for (const target_path of entries) {
                if (typeof target_path !== 'string') continue
                lib_total++
                total_paths++
                if (!fs.existsSync(target_path)) {
                    missing_paths++
                    lib_missing.push({ category, path: target_path })
                }
            }
        }

        results.push({
            library,
            total: lib_total,
            missing: lib_missing,
        })
    }

    return { results, total_paths, missing_paths }
}

function paths_print_report(scan, only_missing) {
    for (const item of scan.results) {
        const has_missing= item.missing.length > 0
        if (only_missing && !has_missing) continue

        if (has_missing) {
            console.log(`[MISSING] ${item.library} (${item.missing.length}/${item.total} missing)`)
            for (const m of item.missing) {
                console.log(`  - [${m.category}] ${m.path}`)
            }
        } else {
            console.log(`[OK]      ${item.library} (${item.total}/${item.total} exist)`)
        }
    }

    const ok_paths= scan.total_paths - scan.missing_paths
    console.log('')
    console.log(`Checked ${scan.results.length} libraries, ${scan.total_paths} paths: ${ok_paths} exist, ${scan.missing_paths} missing.`)
    if (scan.missing_paths > 0) {
        console.log('Note: Do not change your paths unless the plugins fail to load — Spitfire Audio may leave legacy or intentionally unused paths in Spitfire.properties.')
    }
}

export function paths_cmd(args) {
    const opts= paths_parse_args(args)
    if (opts.help) {
        paths_print_help()
        return
    }

    const resolved= path.resolve(opts.config_path)
    if (!fs.existsSync(resolved)) {
        throw new Error(`Config file not found: ${resolved}`)
    }

    const raw= fs.readFileSync(resolved, 'utf8')
    const config_obj= JSON.parse(raw)
    if (!config_obj || typeof config_obj !== 'object' || Array.isArray(config_obj)) {
        throw new Error(`Invalid config JSON: expected top-level object in ${resolved}`)
    }

    const scan= paths_scan_config(config_obj)
    if (opts.as_json) {
        console.log(JSON.stringify(scan, null, 2))
    } else {
        paths_print_report(scan, opts.only_missing)
    }

    if (scan.missing_paths > 0) {
        process.exitCode= 1
    }
}
