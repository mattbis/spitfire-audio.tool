// SPDX-License-Identifier: GPL-3.0-or-later

// 1p
import zlib from 'node:zlib'

const ZIP_CONSTANTS= Object.freeze({
    SIG_LOCAL: 0x04034b50,
    SIG_CENTRAL: 0x02014b50,
    SIG_EOCD: 0x06054b50,
    METHOD_STORE: 0,
    METHOD_DEFLATE: 8,
    FLAG_ENCRYPTED: 0x0001,
    FLAG_UTF8: 0x0800,
    VERSION_20: 20,
    MAX_UINT16: 0xffff,
    MAX_UINT32: 0xffffffff,
})

/**
  * Normalizes and validates an archive entry name against path traversal.
  */
export function zip_sanitize_entry_name(raw_name) {
    if (typeof raw_name !== 'string') {
        throw new Error('Zip entry name must be a string.')
    }
    if (raw_name.includes('\0')) {
        throw new Error(`Invalid zip entry name containing NUL byte: ${raw_name}`)
    }
    const normalized= raw_name.replace(/\\/g, '/').replace(/^\.\//, '')
    if (!normalized || normalized.startsWith('/') || /^[A-Za-z]:/.test(normalized)) {
        throw new Error(`Unsafe absolute zip entry path: ${raw_name}`)
    }
    const parts= normalized.split('/')
    for (const part of parts) {
        if (!part || part === '.' || part === '..') {
            throw new Error(`Unsafe zip entry path segment in: ${raw_name}`)
        }
    }
    return normalized
}

function zip_to_dos_datetime(date_val) {
    const d= date_val instanceof Date && !Number.isNaN(date_val.getTime()) ? date_val : new Date()
    const year= Math.min(2107, Math.max(1980, d.getFullYear()))
    const dos_time= ((d.getHours() & 0x1f) << 11) | ((d.getMinutes() & 0x3f) << 5) | ((d.getSeconds() >> 1) & 0x1f)
    const dos_date= (((year - 1980) & 0x7f) << 9) | (((d.getMonth() + 1) & 0x0f) << 5) | (d.getDate() & 0x1f)
    return { dos_time, dos_date }
}

function zip_from_dos_datetime(dos_time, dos_date) {
    const year= ((dos_date >> 9) & 0x7f) + 1980
    const month= ((dos_date >> 5) & 0x0f) - 1
    const day= dos_date & 0x1f
    const hours= (dos_time >> 11) & 0x1f
    const minutes= (dos_time >> 5) & 0x3f
    const seconds= (dos_time & 0x1f) * 2
    return new Date(year, month, day, hours, minutes, seconds)
}

function zip_encode_entry(entry) {
    const name= zip_sanitize_entry_name(entry.name)
    const name_buf= Buffer.from(name, 'utf8')
    if (name_buf.length > ZIP_CONSTANTS.MAX_UINT16) {
        throw new Error(`Zip entry name exceeds 64 KiB limit: ${name}`)
    }

    const raw= Buffer.isBuffer(entry.data) ? entry.data : Buffer.from(entry.data)
    if (raw.length > ZIP_CONSTANTS.MAX_UINT32) {
        throw new Error(`Zip entry exceeds 4 GiB ZIP32 limit: ${name}`)
    }

    const crc= zlib.crc32(raw) >>> 0
    const deflated= entry.store ? raw : zlib.deflateRawSync(raw)
    const use_deflate= !entry.store && deflated.length < raw.length
    const method= use_deflate ? ZIP_CONSTANTS.METHOD_DEFLATE : ZIP_CONSTANTS.METHOD_STORE
    const payload= use_deflate ? deflated : raw
    const { dos_time, dos_date }= zip_to_dos_datetime(entry.mtime)

    return { name_buf, raw_len: raw.length, payload, method, crc, dos_time, dos_date }
}

function zip_build_local_header(item) {
    const hdr= Buffer.allocUnsafe(30 + item.name_buf.length)
    hdr.writeUInt32LE(ZIP_CONSTANTS.SIG_LOCAL, 0)
    hdr.writeUInt16LE(ZIP_CONSTANTS.VERSION_20, 4)
    hdr.writeUInt16LE(ZIP_CONSTANTS.FLAG_UTF8, 6)
    hdr.writeUInt16LE(item.method, 8)
    hdr.writeUInt16LE(item.dos_time, 10)
    hdr.writeUInt16LE(item.dos_date, 12)
    hdr.writeUInt32LE(item.crc, 14)
    hdr.writeUInt32LE(item.payload.length, 18)
    hdr.writeUInt32LE(item.raw_len, 22)
    hdr.writeUInt16LE(item.name_buf.length, 26)
    hdr.writeUInt16LE(0, 28)
    item.name_buf.copy(hdr, 30)
    return hdr
}

function zip_build_central_header(item, local_offset) {
    const hdr= Buffer.allocUnsafe(46 + item.name_buf.length)
    hdr.writeUInt32LE(ZIP_CONSTANTS.SIG_CENTRAL, 0)
    hdr.writeUInt16LE(ZIP_CONSTANTS.VERSION_20, 4)
    hdr.writeUInt16LE(ZIP_CONSTANTS.VERSION_20, 6)
    hdr.writeUInt16LE(ZIP_CONSTANTS.FLAG_UTF8, 8)
    hdr.writeUInt16LE(item.method, 10)
    hdr.writeUInt16LE(item.dos_time, 12)
    hdr.writeUInt16LE(item.dos_date, 14)
    hdr.writeUInt32LE(item.crc, 16)
    hdr.writeUInt32LE(item.payload.length, 20)
    hdr.writeUInt32LE(item.raw_len, 24)
    hdr.writeUInt16LE(item.name_buf.length, 28)
    hdr.writeUInt16LE(0, 30)
    hdr.writeUInt16LE(0, 32)
    hdr.writeUInt16LE(0, 34)
    hdr.writeUInt16LE(0, 36)
    hdr.writeUInt32LE(0, 38)
    hdr.writeUInt32LE(local_offset, 42)
    item.name_buf.copy(hdr, 46)
    return hdr
}

function zip_build_eocd(entry_count, cd_size, cd_offset) {
    const eocd= Buffer.allocUnsafe(22)
    eocd.writeUInt32LE(ZIP_CONSTANTS.SIG_EOCD, 0)
    eocd.writeUInt16LE(0, 4)
    eocd.writeUInt16LE(0, 6)
    eocd.writeUInt16LE(entry_count, 8)
    eocd.writeUInt16LE(entry_count, 10)
    eocd.writeUInt32LE(cd_size, 12)
    eocd.writeUInt32LE(cd_offset, 16)
    eocd.writeUInt16LE(0, 20)
    return eocd
}

/**
  * Builds a PKZIP archive Buffer in memory from { name, data, mtime?, store? } entries.
  */
export function zip_create(entries) {
    if (!Array.isArray(entries)) {
        throw new Error('zip_create expects an array of entries.')
    }
    if (entries.length > ZIP_CONSTANTS.MAX_UINT16) {
        throw new Error(`Zip entry count ${entries.length} exceeds 65535 ZIP32 limit.`)
    }

    const local_chunks= []
    const central_chunks= []
    let offset= 0
    let cd_size= 0

    for (const entry of entries) {
        const item= zip_encode_entry(entry)
        const local_hdr= zip_build_local_header(item)
        const central_hdr= zip_build_central_header(item, offset)

        local_chunks.push(local_hdr, item.payload)
        offset+= local_hdr.length + item.payload.length
        if (offset > ZIP_CONSTANTS.MAX_UINT32) {
            throw new Error('Zip archive exceeds 4 GiB ZIP32 limit.')
        }

        central_chunks.push(central_hdr)
        cd_size+= central_hdr.length
    }

    const eocd= zip_build_eocd(entries.length, cd_size, offset)
    return Buffer.concat([...local_chunks, ...central_chunks, eocd])
}

function zip_find_eocd(buf) {
    if (!Buffer.isBuffer(buf) || buf.length < 22) {
        throw new Error('Invalid zip archive: buffer is too small.')
    }
    const min_offset= Math.max(0, buf.length - 22 - ZIP_CONSTANTS.MAX_UINT16)
    for (let pos= buf.length - 22; pos >= min_offset; pos--) {
        if (buf.readUInt32LE(pos) !== ZIP_CONSTANTS.SIG_EOCD) continue
        const comment_len= buf.readUInt16LE(pos + 20)
        if (pos + 22 + comment_len === buf.length) {
            return pos
        }
    }
    throw new Error('Invalid zip archive: End of Central Directory not found.')
}

function zip_parse_central_entry(buf, cursor) {
    if (cursor + 46 > buf.length || buf.readUInt32LE(cursor) !== ZIP_CONSTANTS.SIG_CENTRAL) {
        throw new Error('Invalid zip archive: corrupt central directory entry.')
    }

    const flags= buf.readUInt16LE(cursor + 8)
    const method= buf.readUInt16LE(cursor + 10)
    const dos_time= buf.readUInt16LE(cursor + 12)
    const dos_date= buf.readUInt16LE(cursor + 14)
    const crc= buf.readUInt32LE(cursor + 16)
    const comp_size= buf.readUInt32LE(cursor + 20)
    const uncomp_size= buf.readUInt32LE(cursor + 24)
    const name_len= buf.readUInt16LE(cursor + 28)
    const extra_len= buf.readUInt16LE(cursor + 30)
    const comment_len= buf.readUInt16LE(cursor + 32)
    const local_offset= buf.readUInt32LE(cursor + 42)

    const record_end= cursor + 46 + name_len + extra_len + comment_len
    if (record_end > buf.length) {
        throw new Error('Invalid zip archive: truncated central directory entry.')
    }

    const encoding= (flags & ZIP_CONSTANTS.FLAG_UTF8) !== 0 ? 'utf8' : 'latin1'
    const name= zip_sanitize_entry_name(buf.subarray(cursor + 46, cursor + 46 + name_len).toString(encoding))

    return {
        next_cursor: record_end,
        flags,
        method,
        mtime: zip_from_dos_datetime(dos_time, dos_date),
        crc,
        comp_size,
        uncomp_size,
        local_offset,
        name,
    }
}

function zip_extract_entry(buf, cd) {
    if ((cd.flags & ZIP_CONSTANTS.FLAG_ENCRYPTED) !== 0) {
        throw new Error(`Unsupported encrypted zip entry: ${cd.name}`)
    }
    if (cd.local_offset + 30 > buf.length || buf.readUInt32LE(cd.local_offset) !== ZIP_CONSTANTS.SIG_LOCAL) {
        throw new Error(`Invalid zip archive: missing local header for ${cd.name}`)
    }

    const local_name_len= buf.readUInt16LE(cd.local_offset + 26)
    const local_extra_len= buf.readUInt16LE(cd.local_offset + 28)
    const data_start= cd.local_offset + 30 + local_name_len + local_extra_len
    const data_end= data_start + cd.comp_size
    if (data_end > buf.length) {
        throw new Error(`Invalid zip archive: truncated entry payload for ${cd.name}`)
    }

    const payload= buf.subarray(data_start, data_end)
    let data
    if (cd.method === ZIP_CONSTANTS.METHOD_STORE) {
        data= Buffer.from(payload)
    } else if (cd.method === ZIP_CONSTANTS.METHOD_DEFLATE) {
        data= zlib.inflateRawSync(payload)
    } else {
        throw new Error(`Unsupported zip compression method ${cd.method} for ${cd.name}`)
    }

    if (data.length !== cd.uncomp_size) {
        throw new Error(`Zip size mismatch for ${cd.name}: expected ${cd.uncomp_size}, got ${data.length}`)
    }
    const actual_crc= zlib.crc32(data) >>> 0
    if (actual_crc !== cd.crc) {
        throw new Error(`Zip CRC-32 mismatch for ${cd.name}: expected ${cd.crc}, got ${actual_crc}`)
    }

    return {
        name: cd.name,
        data,
        crc: cd.crc,
        method: cd.method,
        compressedSize: cd.comp_size,
        uncompressedSize: cd.uncomp_size,
        mtime: cd.mtime,
    }
}

/**
  * Reads and CRC-verifies all entries from a PKZIP archive Buffer.
  */
export function zip_read(buf) {
    const eocd_pos= zip_find_eocd(buf)
    const entry_count= buf.readUInt16LE(eocd_pos + 10)
    const cd_size= buf.readUInt32LE(eocd_pos + 12)
    const cd_offset= buf.readUInt32LE(eocd_pos + 16)

    if (cd_offset + cd_size > eocd_pos) {
        throw new Error('Invalid zip archive: central directory out of bounds.')
    }

    const entries= []
    let cursor= cd_offset
    for (let i= 0; i < entry_count; i++) {
        const cd= zip_parse_central_entry(buf, cursor)
        entries.push(zip_extract_entry(buf, cd))
        cursor= cd.next_cursor
    }
    return entries
}
