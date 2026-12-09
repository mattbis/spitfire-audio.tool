// SPDX-License-Identifier: GPL-3.0-or-later

/**
 * Surgical JUCE <PROPERTIES> XML reader & writer.
 * Preserves exact whitespace, XML header, attribute spacing, and line endings.
 */

const PROP_PRELOAD= 'defaultPreloadSize'
const PROP_BUFFER= 'defaultBufferSize'

function juce_escape_regex(str) {
    return str.replace(/[.*+?^${}()|[\]\\]/g, '\\$&')
}

export function juce_get_prop(xml, name) {
    const re= new RegExp(`<VALUE\\s+name="${juce_escape_regex(name)}"\\s+val="([^"]*)"\\s*/>`)
    const match= xml.match(re)
    return match ? match[1] : null
}

export function juce_set_prop(xml, name, new_val) {
    const str_val= String(new_val)
    const re= new RegExp(`(<VALUE\\s+name="${juce_escape_regex(name)}"\\s+val=")([^"]*)("\\s*/>)`)
    const match= xml.match(re)

    if (match) {
        if (match[2] === str_val) {
            return { xml, changed: false }
        }
        const updated= xml.replace(re, `$1${str_val}$3`)
        return { xml: updated, changed: true }
    }

    const eol= xml.includes('\r\n') ? '\r\n' : '\n'
    const close_idx= xml.lastIndexOf('</PROPERTIES>')
    if (close_idx !== -1) {
        const line= `  <VALUE name="${name}" val="${str_val}"/>${eol}`
        const updated= xml.slice(0, close_idx) + line + xml.slice(close_idx)
        return { xml: updated, changed: true }
    }

    throw new Error(`Invalid JUCE XML: missing </PROPERTIES> tag while setting ${name}`)
}

export function juce_get_preload_and_buffer(xml) {
    return {
        preload: juce_get_prop(xml, PROP_PRELOAD),
        buffer: juce_get_prop(xml, PROP_BUFFER),
    }
}

export function juce_set_preload_and_buffer(xml, preload, buffer) {
    const old_preload= juce_get_prop(xml, PROP_PRELOAD)
    const old_buffer= juce_get_prop(xml, PROP_BUFFER)

    const r1= juce_set_prop(xml, PROP_PRELOAD, preload)
    const r2= juce_set_prop(r1.xml, PROP_BUFFER, buffer)

    return {
        xml: r2.xml,
        changed: r1.changed || r2.changed,
        oldPreload: old_preload,
        oldBuffer: old_buffer,
    }
}
