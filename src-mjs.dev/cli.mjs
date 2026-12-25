#!/usr/bin/env node
// SPDX-License-Identifier: GPL-3.0-or-later

// 2p
import { backup_cmd } from './backup.mjs'
import { lazy_cmd } from './lazy.mjs'
import { logging_cmd } from './logging.mjs'
import { mem_cmd } from './mem.mjs'
import { mmap_cmd } from './mmap.mjs'
import { paths_cmd } from './paths.mjs'
import { pitch_voices_cmd } from './pitch-voices.mjs'
import { voices_cmd } from './voices.mjs'

function cli_print_help() {
    console.log(`spau.tool (spitfire-audio-tool) — Spitfire Audio Settings & Logging Manager

Usage:
  spau.tool mem <subcommand>       Manage JUCE preload & buffer tags and aliases
  spau.tool mmap <subcommand>      Manage JUCE defaultToggleMemoryMap in .settings files
  spau.tool lazy <subcommand>      Manage JUCE defaultLazyTechniquePreload in .settings files
  spau.tool voices <subcommand>    Manage JUCE defaultVoiceLimit in .settings files
  spau.tool pitch-voices <subcmd>  Manage JUCE defaultPitchStretchVoiceLimit in .settings files
  spau.tool backup <subcommand>    Backup, diff & restore .settings XML files (.zip)
  spau.tool logging <subcommand>   Manage Spitfire Audio plugin logging directory access
  spau.tool paths <config.json>    Verify Spitfire Audio library config paths exist

Run "spau.tool mem --help", "spau.tool logging --help", or "spau.tool paths --help" for details.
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
            case 'paths':
                paths_cmd(rest)
                break
            case 'mmap':
            case 'memory-map':
                mmap_cmd(rest)
                break
            case 'voices':
            case 'voice-limit':
                voices_cmd(rest)
                break
            case 'pitch-voices':
            case 'psvoices':
                pitch_voices_cmd(rest)
                break
            case 'lazy':
            case 'lazy-preload':
                lazy_cmd(rest)
                break
            case 'backup':
            case 'bak':
                backup_cmd(rest)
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
