#!/usr/bin/env node
// SPDX-License-Identifier: GPL-3.0-or-later

// 2p
import { logging_cmd } from './logging.mjs'
import { mem_cmd } from './mem.mjs'

function cli_print_help() {
    console.log(`spau.tool (spitfire-audio-tool) — Spitfire Audio Settings & Logging Manager

Usage:
  spau.tool mem <subcommand>       Manage JUCE preload & buffer tags and aliases
  spau.tool logging <subcommand>   Manage Spitfire Audio plugin logging directory access

Run "spau.tool mem --help" or "spau.tool logging --help" for subcommand details.
`)
}

async function cli_main() {
    const args= process.argv.slice(2)
    const cmd= (args[0] || 'help').toLowerCase()
    const rest= args.slice(1)

    try {
        switch (cmd) {
            case 'mem':
                await mem_cmd(rest)
                break
            case 'logging':
            case 'log':
                logging_cmd(rest)
                break
            case 'help':
            case '--help':
            case '-h':
                cli_print_help()
                break
            default:
                throw new Error(`Unknown command "${cmd}". Run "spau.tool --help" for usage.`)
        }
    } catch (err) {
        console.error(`Error: ${err.message}`)
        process.exitCode= 1
    }
}

cli_main()
