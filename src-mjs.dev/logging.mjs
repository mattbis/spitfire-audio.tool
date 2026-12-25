// SPDX-License-Identifier: GPL-3.0-or-later

// 1p
import fs from 'node:fs'
import os from 'node:os'
import path from 'node:path'
import { execFileSync, spawn } from 'node:child_process'

export function logging_print_help() {
    console.log(`spau.tool logging — Spitfire Audio Plugin Logging Directory Manager

Usage:
  spau.tool logging block-windows [--dir <path>]     Deny write/delete access to %APPDATA%\\com.spitfireaudio (read still allowed)
  spau.tool logging unblock-windows [--dir <path>]   Restore access to %APPDATA%\\com.spitfireaudio
  spau.tool logging status [--dir <path>]            Show current ACLs and list %APPDATA%\\com.spitfireaudio
  spau.tool logging check [--dir <path>]             List directory and verify writes are blocked
  spau.tool logging explorer [--dir <path>]          Open %APPDATA%\\com.spitfireaudio in Windows Explorer
`)
}

export function logging_resolve_dir(args) {
    const dir_flag_idx= args.indexOf('--dir')
    if (dir_flag_idx !== -1 && args[dir_flag_idx + 1]) {
        return path.resolve(args[dir_flag_idx + 1])
    }
    const app_data= process.env.APPDATA || path.join(os.homedir(), 'AppData', 'Roaming')
    return path.join(app_data, 'com.spitfireaudio')
}

function logging_block_windows(target_dir) {
    if (!fs.existsSync(target_dir)) {
        fs.mkdirSync(target_dir, { recursive: true })
    }
    execFileSync('icacls', [target_dir, '/deny', '*S-1-1-0:(OI)(CI)(WD,AD,WEA,WA,D,DC)'], { stdio: 'inherit' })
    console.log(`Blocked write/delete access to ${target_dir} (read/list still allowed)`)
}

function logging_unblock_windows(target_dir) {
    if (!fs.existsSync(target_dir)) {
        console.log(`Directory does not exist: ${target_dir}`)
        return
    }
    execFileSync('icacls', [target_dir, '/remove:d', '*S-1-1-0'], { stdio: 'inherit' })
    console.log(`Restored access to ${target_dir}`)
}

function logging_status(target_dir) {
    if (!fs.existsSync(target_dir)) {
        console.log(`Directory does not exist: ${target_dir}`)
        return
    }
    execFileSync('icacls', [target_dir], { stdio: 'inherit' })
    try {
        const entries= fs.readdirSync(target_dir)
        console.log(`\nContents (${entries.length} item${entries.length === 1 ? '' : 's'}):`)
        for (const entry of entries) {
            console.log(`  ${entry}`)
        }
    } catch (err) {
        console.log(`\nContents: unreadable (${err.code || err.message})`)
    }
}

function logging_check(target_dir) {
    if (!fs.existsSync(target_dir)) {
        console.log(`Directory does not exist: ${target_dir}`)
        return
    }
    try {
        const entries= fs.readdirSync(target_dir)
        console.log(`Readable: yes (${entries.length} item${entries.length === 1 ? '' : 's'} in ${target_dir})`)
        for (const entry of entries) {
            console.log(`  ${entry}`)
        }
    } catch (err) {
        console.log(`Readable: no (${err.code || err.message})`)
    }
    const probe_file= path.join(target_dir, `.spau-write-test-${Date.now()}`)
    try {
        fs.writeFileSync(probe_file, 'test')
        fs.unlinkSync(probe_file)
        console.log('Write check: ALLOWED (logs can still be written)')
    } catch (err) {
        console.log(`Write check: BLOCKED (${err.code || err.message})`)
    }
}

function logging_explorer(target_dir) {
    if (!fs.existsSync(target_dir)) {
        console.log(`Directory does not exist: ${target_dir}`)
        return
    }
    spawn('explorer.exe', [target_dir], { detached: true, stdio: 'ignore' }).unref()
    console.log(`Opened ${target_dir} in Explorer`)
}

export function logging_cmd(args) {
    const sub= (args[0] || 'status').toLowerCase()
    if (sub === 'help' || sub === '--help' || sub === '-h') {
        logging_print_help()
        return
    }

    if (process.platform !== 'win32') {
        throw new Error('spau.tool logging Windows ACL commands are only supported on Windows.')
    }

    const target_dir= logging_resolve_dir(args.slice(1))

    switch (sub) {
        case 'block-windows':
            logging_block_windows(target_dir)
            break
        case 'unblock-windows':
            logging_unblock_windows(target_dir)
            break
        case 'status':
            logging_status(target_dir)
            break
        case 'check':
            logging_check(target_dir)
            break
        case 'explorer':
            logging_explorer(target_dir)
            break
        default:
            throw new Error(`Unknown logging subcommand "${sub}". Run "spau.tool logging --help" for usage.`)
    }
}
