import { SheetError } from '../model/types'

export interface ZipLimits {
  /** Entries in the archive. */
  maxEntries: number
  /** Bytes one entry may unpack to. */
  maxEntryBytes: number
  /** Bytes all entries may unpack to together. */
  maxTotalBytes: number
}

export const DEFAULT_ZIP_LIMITS: ZipLimits = { maxEntries: 10_000, maxEntryBytes: 256 * 1024 * 1024, maxTotalBytes: 512 * 1024 * 1024 }

let table: Uint32Array | undefined

export function crc32(data: Uint8Array): number {
  if (!table) {
    table = new Uint32Array(256)
    for (let n = 0; n < 256; n++) {
      let c = n
      for (let k = 0; k < 8; k++) c = c & 1 ? 0xedb88320 ^ (c >>> 1) : c >>> 1
      table[n] = c >>> 0
    }
  }
  let crc = 0xffffffff
  for (let i = 0; i < data.length; i++) crc = table[(crc ^ data[i]!) & 0xff]! ^ (crc >>> 8)
  return (crc ^ 0xffffffff) >>> 0
}

interface Entry {
  name: string
  method: number
  crc: number
  compressed: number
  size: number
  offset: number
}

export class ZipArchive {
  private readonly byName = new Map<string, Entry>()
  private total = 0

  constructor(
    private readonly data: Uint8Array,
    entries: Entry[],
    private readonly limits: ZipLimits,
  ) {
    for (const e of entries) this.byName.set(e.name.toLowerCase(), e)
  }

  get names(): string[] {
    return [...this.byName.values()].map((e) => e.name)
  }

  has(name: string): boolean {
    return this.byName.has(normalise(name).toLowerCase())
  }

  async bytes(name: string): Promise<Uint8Array | undefined> {
    const e = this.byName.get(normalise(name).toLowerCase())
    if (!e) return undefined
    if (e.size > this.limits.maxEntryBytes) throw new SheetError(`"${e.name}" is too large`)
    this.total += e.size
    if (this.total > this.limits.maxTotalBytes) throw new SheetError('The file unpacks to too much data')
    const dv = new DataView(this.data.buffer, this.data.byteOffset, this.data.byteLength)
    if (e.offset + 30 > this.data.length || dv.getUint32(e.offset, true) !== 0x04034b50) throw new SheetError('The zip file is damaged')
    const start = e.offset + 30 + dv.getUint16(e.offset + 26, true) + dv.getUint16(e.offset + 28, true)
    if (start + e.compressed > this.data.length) throw new SheetError('The zip file is damaged')
    const raw = this.data.subarray(start, start + e.compressed)
    const out = e.method === 0 ? raw : await inflate(raw, e.size, e.name)
    if (out.length !== e.size || crc32(out) !== e.crc) throw new SheetError(`"${e.name}" is damaged`)
    return out
  }

  async text(name: string): Promise<string | undefined> {
    const b = await this.bytes(name)
    return b === undefined ? undefined : new TextDecoder('utf-8').decode(b)
  }
}

function normalise(name: string): string {
  return name.replace(/\\/g, '/').replace(/^\/+/, '')
}

async function inflate(raw: Uint8Array, expected: number, name: string): Promise<Uint8Array> {
  if (typeof DecompressionStream === 'undefined') throw new SheetError('This environment cannot unpack zip files')
  const reader = new Blob([raw as BlobPart]).stream().pipeThrough(new DecompressionStream('deflate-raw')).getReader()
  const chunks: Uint8Array[] = []
  let size = 0
  for (;;) {
    const { done, value } = await reader.read()
    if (done) break
    size += value.length
    if (size > expected) {
      await reader.cancel()
      throw new SheetError(`"${name}" unpacks to more than it says`)
    }
    chunks.push(value)
  }
  const out = new Uint8Array(size)
  let at = 0
  for (const c of chunks) {
    out.set(c, at)
    at += c.length
  }
  return out
}

/** Opens a zip archive held in memory. Encrypted archives and Zip64 are not supported. */
export function readZip(input: Uint8Array | ArrayBuffer, limits: ZipLimits = DEFAULT_ZIP_LIMITS): ZipArchive {
  const data = input instanceof Uint8Array ? input : new Uint8Array(input)
  const dv = new DataView(data.buffer, data.byteOffset, data.byteLength)
  let eocd = -1
  for (let i = data.length - 22; i >= Math.max(0, data.length - 22 - 65535); i--) {
    if (dv.getUint32(i, true) === 0x06054b50) {
      eocd = i
      break
    }
  }
  if (eocd < 0) throw new SheetError('This is not a zip file')
  const count = dv.getUint16(eocd + 10, true)
  const cdSize = dv.getUint32(eocd + 12, true)
  const cdOffset = dv.getUint32(eocd + 16, true)
  if (count === 0xffff || cdOffset === 0xffffffff) throw new SheetError('Zip64 files are not supported')
  if (count > limits.maxEntries) throw new SheetError('The zip file has too many entries')
  if (cdOffset + cdSize > data.length) throw new SheetError('The zip file is damaged')
  const entries: Entry[] = []
  let p = cdOffset
  const decoder = new TextDecoder('utf-8')
  for (let k = 0; k < count; k++) {
    if (p + 46 > data.length || dv.getUint32(p, true) !== 0x02014b50) throw new SheetError('The zip file is damaged')
    const flags = dv.getUint16(p + 8, true)
    const method = dv.getUint16(p + 10, true)
    const nameLen = dv.getUint16(p + 28, true)
    const extraLen = dv.getUint16(p + 30, true)
    const commentLen = dv.getUint16(p + 32, true)
    const compressed = dv.getUint32(p + 20, true)
    const size = dv.getUint32(p + 24, true)
    const offset = dv.getUint32(p + 42, true)
    if (flags & 1) throw new SheetError('Encrypted zip files are not supported')
    if (compressed === 0xffffffff || size === 0xffffffff || offset === 0xffffffff) throw new SheetError('Zip64 files are not supported')
    if (method !== 0 && method !== 8) throw new SheetError('The zip file uses a compression method that is not supported')
    const name = normalise(decoder.decode(data.subarray(p + 46, p + 46 + nameLen)))
    if (!name.endsWith('/')) entries.push({ name, method, crc: dv.getUint32(p + 16, true), compressed, size, offset })
    p += 46 + nameLen + extraLen + commentLen
  }
  return new ZipArchive(data, entries, limits)
}

export interface ZipEntry {
  name: string
  data: Uint8Array
}

async function deflate(data: Uint8Array): Promise<Uint8Array> {
  const stream = new Blob([data as BlobPart]).stream().pipeThrough(new CompressionStream('deflate-raw'))
  return new Uint8Array(await new Response(stream).arrayBuffer())
}

/** Packs entries into a zip archive. The time stamps are fixed, so the same input gives the same bytes. */
export async function writeZip(entries: readonly ZipEntry[]): Promise<Uint8Array> {
  if (typeof CompressionStream === 'undefined') throw new SheetError('This environment cannot pack zip files')
  const encoder = new TextEncoder()
  const parts: Uint8Array[] = []
  const central: Uint8Array[] = []
  let offset = 0
  for (const e of entries) {
    const name = encoder.encode(e.name)
    const crc = crc32(e.data)
    const packed = e.data.length > 64 ? await deflate(e.data) : e.data
    const method = packed === e.data ? 0 : 8
    if (e.data.length >= 0xffffffff || offset >= 0xffffffff) throw new SheetError('The workbook is too large for a zip file')
    const local = new Uint8Array(30 + name.length)
    const lv = new DataView(local.buffer)
    lv.setUint32(0, 0x04034b50, true)
    lv.setUint16(4, 20, true)
    lv.setUint16(6, 0x0800, true)
    lv.setUint16(8, method, true)
    lv.setUint16(12, 0x21, true)
    lv.setUint32(14, crc, true)
    lv.setUint32(18, packed.length, true)
    lv.setUint32(22, e.data.length, true)
    lv.setUint16(26, name.length, true)
    local.set(name, 30)
    const head = new Uint8Array(46 + name.length)
    const hv = new DataView(head.buffer)
    hv.setUint32(0, 0x02014b50, true)
    hv.setUint16(4, 20, true)
    hv.setUint16(6, 20, true)
    hv.setUint16(8, 0x0800, true)
    hv.setUint16(10, method, true)
    hv.setUint16(14, 0x21, true)
    hv.setUint32(16, crc, true)
    hv.setUint32(20, packed.length, true)
    hv.setUint32(24, e.data.length, true)
    hv.setUint16(28, name.length, true)
    hv.setUint32(42, offset, true)
    head.set(name, 46)
    parts.push(local, packed)
    central.push(head)
    offset += local.length + packed.length
  }
  const cdSize = central.reduce((n, c) => n + c.length, 0)
  const end = new Uint8Array(22)
  const ev = new DataView(end.buffer)
  ev.setUint32(0, 0x06054b50, true)
  ev.setUint16(8, entries.length, true)
  ev.setUint16(10, entries.length, true)
  ev.setUint32(12, cdSize, true)
  ev.setUint32(16, offset, true)
  const all = [...parts, ...central, end]
  const out = new Uint8Array(all.reduce((n, c) => n + c.length, 0))
  let at = 0
  for (const c of all) {
    out.set(c, at)
    at += c.length
  }
  return out
}
