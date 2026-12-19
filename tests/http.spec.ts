import { createServer, type Server } from 'node:http'
import type { AddressInfo } from 'node:net'
import { afterEach, describe, expect, it } from 'vitest'
import { SheetServer, SheetSync, cleanPresence, httpProvider, sheetHandler } from '../src'

let http: Server | undefined
afterEach(() => new Promise<void>((r) => (http ? http.close(() => r()) : r())))

async function host(server: SheetServer): Promise<string> {
  const handle = sheetHandler(server, { maxWait: 1 })
  http = createServer((req, res) => {
    const url = new URL(req.url!, 'http://x')
    const chunks: Buffer[] = []
    req.on('data', (c: Buffer) => chunks.push(c))
    req.on('end', () => {
      const raw = Buffer.concat(chunks).toString()
      void handle({ method: req.method!, path: url.pathname.replace(/^\/w\//, ''), query: Object.fromEntries(url.searchParams), body: raw ? JSON.parse(raw) : undefined }).then((r) => {
        res.writeHead(r.status, { 'Content-Type': 'application/json' })
        res.end(JSON.stringify(r.body))
      })
    })
  })
  await new Promise<void>((r) => http!.listen(0, '127.0.0.1', r))
  return 'http://127.0.0.1:' + (http!.address() as AddressInfo).port + '/w'
}

const until = async (ok: () => boolean): Promise<void> => {
  for (let i = 0; i < 200 && !ok(); i++) await new Promise((r) => setTimeout(r, 25))
  expect(ok()).toBe(true)
}

describe('http transport', () => {
  it('two clients meet through the HTTP contract', async () => {
    const server = new SheetServer()
    const base = await host(server)
    const a = await SheetSync.connect(httpProvider({ base, wait: 1 }), { client: 'a' })
    const b = await SheetSync.connect(httpProvider({ base, wait: 1 }), { client: 'b' })
    a.session.setInput(a.session.workbook.sheets[0]!, 0, 0, '41')
    b.session.setInput(b.session.workbook.sheets[0]!, 1, 0, '=A1+1')
    await until(() => a.pendingCount === 0 && b.pendingCount === 0 && a.lastSeq === 2 && b.lastSeq === 2)
    expect(b.raw.workbook.sheets[0]!.get(0, 0)?.v).toBe(41)
    expect(JSON.stringify(a.raw.toJSON())).toBe(JSON.stringify(b.raw.toJSON()))
    expect(JSON.stringify(a.raw.toJSON())).toBe(JSON.stringify(server.snapshot().workbook))
    a.close()
    b.close()
  })

  it('answers 410 when the log no longer reaches back', async () => {
    const server = new SheetServer(undefined, undefined, 1)
    const base = await host(server)
    for (let i = 1; i <= 3; i++) server.receive({ client: 'x', cseq: i, calls: [{ m: 'setInput', a: [{ $sheet: 'Sheet1' }, i, 0, 'v'] }] })
    const r = await fetch(base + '/batches?after=0')
    expect(r.status).toBe(410)
  })

  it('rejects what is not an editing call', async () => {
    const server = new SheetServer()
    const base = await host(server)
    const r = await fetch(base + '/batches', { method: 'POST', body: JSON.stringify({ client: 'x', cseq: 1, calls: [{ m: 'toJSON', a: [] }] }) })
    expect(r.status).toBe(400)
  })
})

describe('presence', () => {
  it('keeps only well formed values', () => {
    expect(cleanPresence({ client: 'c', color: 'url(//evil)', name: 'x'.repeat(200), active: { row: -1, col: 0 } })).toEqual({ client: 'c', name: 'x'.repeat(60) })
    expect(cleanPresence({ client: 'c', color: '#12ab9f', active: { row: 3, col: 4 }, ranges: [{ r1: 0, c1: 0, r2: 1, c2: 1 }, { r1: 'x' }] })).toEqual({ client: 'c', color: '#12ab9f', active: { row: 3, col: 4 }, ranges: [{ r1: 0, c1: 0, r2: 1, c2: 1 }] })
    expect(cleanPresence(null)).toBeNull()
  })
})
