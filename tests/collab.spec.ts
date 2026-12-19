import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { MemoryHub, Session, SheetSync } from '../src'

// Fake timers make every interleaving a function of the seed alone.
const sleep = async (ms: number): Promise<void> => {
  await vi.advanceTimersByTimeAsync(ms)
}

function rng(seed: number): () => number {
  let s = seed >>> 0
  return () => {
    s = (s * 1664525 + 1013904223) >>> 0
    return s / 2 ** 32
  }
}

async function settle(hub: MemoryHub, syncs: SheetSync[]): Promise<void> {
  for (let i = 0; i < 400; i++) {
    await sleep(5)
    const seq = hub.server.snapshot().seq
    if (syncs.every((s) => s.pendingCount === 0 && s.lastSeq === seq)) return
  }
  throw new Error('did not settle')
}

// The style table is numbered in the order styles were first met, which differs between copies.
function normal(wb: ReturnType<Session['toJSON']>): string {
  const styles = wb.styles ?? []
  const sheets = wb.sheets.map((sh) => ({
    ...sh,
    cells: Object.fromEntries(Object.entries(sh.cells ?? {}).map(([k, c]) => [k, { ...c, s: c.s === undefined ? undefined : styles[c.s] }])),
    cols: sh.cols,
  }))
  return JSON.stringify({ ...wb, styles: undefined, sheets }, (_k, v: unknown) =>
    v && typeof v === 'object' && !Array.isArray(v) ? Object.fromEntries(Object.entries(v).sort(([a], [b]) => (a < b ? -1 : 1))) : v,
  )
}
const json = (s: Session): string => normal(s.toJSON())

describe('collaboration', () => {
  beforeEach(() => {
    vi.useFakeTimers()
  })
  afterEach(() => {
    vi.useRealTimers()
  })

  it('two editors see each other', async () => {
    const hub = new MemoryHub()
    const a = await SheetSync.connect(hub.provider(), { client: 'a' })
    const b = await SheetSync.connect(hub.provider(), { client: 'b' })
    a.session.setInput(a.session.workbook.sheets[0]!, 0, 0, '=1+2')
    b.session.setInput(b.session.workbook.sheets[0]!, 1, 0, 'hello')
    await settle(hub, [a, b])
    expect(json(a.raw)).toBe(json(b.raw))
    expect(a.raw.workbook.sheets[0]!.get(1, 0)?.v).toBe('hello')
    expect(b.raw.workbook.sheets[0]!.get(0, 0)?.v).toBe(3)
  })

  it('a row inserted by one meets an edit of another', async () => {
    const hub = new MemoryHub(undefined, 8)
    const a = await SheetSync.connect(hub.provider(), { client: 'a' })
    const b = await SheetSync.connect(hub.provider(), { client: 'b' })
    const sa = a.session.workbook.sheets[0]!
    a.session.setInput(sa, 3, 0, 'x')
    await settle(hub, [a, b])
    a.session.insert(sa, 'row', 0, 2)
    b.session.setInput(b.session.workbook.sheets[0]!, 3, 1, 'y')
    await settle(hub, [a, b])
    expect(json(a.raw)).toBe(json(b.raw))
    expect(json(a.raw)).toBe(normal(hub.server.snapshot().workbook))
  })

  it('undo sends the inverse and others see it', async () => {
    const hub = new MemoryHub()
    const a = await SheetSync.connect(hub.provider(), { client: 'a' })
    const b = await SheetSync.connect(hub.provider(), { client: 'b' })
    a.session.setInput(a.session.workbook.sheets[0]!, 0, 0, '5')
    await settle(hub, [a, b])
    expect(b.raw.workbook.sheets[0]!.get(0, 0)?.v).toBe(5)
    a.session.undo()
    await settle(hub, [a, b])
    expect(b.raw.workbook.sheets[0]!.get(0, 0)).toBeUndefined()
    a.session.redo()
    await settle(hub, [a, b])
    expect(b.raw.workbook.sheets[0]!.get(0, 0)?.v).toBe(5)
  })

  it('refuses calls that are not editing methods', () => {
    const hub = new MemoryHub()
    expect(() => hub.server.receive({ client: 'x', cseq: 1, calls: [{ m: 'toJSON', a: [] }] })).toThrow()
    expect(() => hub.server.receive({ client: 'x', cseq: 1, calls: [{ m: 'setInput', a: [] }], deltas: [] })).toThrow()
  })

  it('ignores a resend', () => {
    const hub = new MemoryHub()
    const batch = { client: 'x', cseq: 1, calls: [{ m: 'addSheet', a: ['Two'] }] }
    const first = hub.server.receive(batch)
    const again = hub.server.receive(batch)
    expect(first.fresh).toBe(true)
    expect(again.fresh).toBe(false)
    expect(again.batch.seq).toBe(first.batch.seq)
    expect(hub.server.snapshot().workbook.sheets).toHaveLength(2)
  })

  for (const seed of Array.from({ length: Number(process.env.FUZZ ?? 60) }, (_, i) => i + 1)) {
    it(`converges under random edits (seed ${seed})`, async () => {
      const rand = rng(seed)
      const pick = <T>(list: readonly T[]): T => list[Math.floor(rand() * list.length)]!
      const hub = new MemoryHub(undefined, () => Math.floor(rand() * 6))
      const syncs: SheetSync[] = []
      for (let i = 0; i < 4; i++) {
        const p = hub.provider()
        const sy = await SheetSync.connect(p, { client: 'c' + i })
        syncs.push(sy)
      }
      for (let step = 0; step < 90; step++) {
        const s = pick(syncs)
        const ses = s.session
        const sheets = ses.workbook.sheets
        const sheet = pick(sheets)
        const row = Math.floor(rand() * 8)
        const col = Math.floor(rand() * 5)
        try {
          const kind = Math.floor(rand() * 17)
          switch (kind) {
            case 0:
            case 1:
            case 2:
              ses.setInput(sheet, row, col, pick(['7', 'text', '=A1+1', '=SUM(A1:B3)', '', '2024-01-05', '=Other!A1']))
              break
            case 3:
              ses.insert(sheet, pick(['row', 'col'] as const), Math.floor(rand() * 6), 1 + Math.floor(rand() * 2))
              break
            case 4:
              ses.remove(sheet, pick(['row', 'col'] as const), Math.floor(rand() * 6), 1)
              break
            case 5:
              ses.styleRange(sheet, { r1: row, c1: col, r2: row + 1, c2: col + 1 }, { bold: rand() > 0.5, background: pick(['FF0000', '00FF00']) })
              break
            case 6:
              ses.merge(sheet, { r1: row, c1: col, r2: row + 1, c2: col + 1 })
              break
            case 7:
              ses.sort(sheet, { r1: 0, c1: 0, r2: 6, c2: 3 }, [{ col: Math.floor(rand() * 3), ascending: rand() > 0.5 }])
              break
            case 8:
              if (sheets.length < 4) ses.addSheet(rand() > 0.5 ? undefined : 'Other')
              break
            case 9:
              if (sheets.length > 1) ses.removeSheet(sheet)
              break
            case 10:
              ses.undo()
              break
            case 11:
              ses.redo()
              break
            case 12:
              ses.batch(() => {
                ses.setInput(sheet, row, col, '1')
                ses.setInput(sheet, row + 1, col, '=A1')
                ses.styleRange(sheet, { r1: row, c1: col, r2: row, c2: col }, { italic: true })
              })
              break
            case 14:
              ses.addChart(sheet, { id: pick(['a', 'b', 'c']), type: 'column', series: [{ values: 'Sheet1!B2:B4' }], at: { row, col }, w: 300, h: 200 })
              break
            case 15:
              ses.updateChart(sheet, pick(['a', 'b', 'c']), { title: pick(['x', 'y']) })
              break
            case 16:
              ses.removeChart(sheet, pick(['a', 'b', 'c']))
              break
            default:
              ses.setColWidth(sheet, [col], 10 + Math.floor(rand() * 10))
          }
        } catch {
          // a refused edit (a name taken, a merge over a merge) changes nothing
        }
        if (rand() < 0.3) await sleep(Math.floor(rand() * 8))
      }
      await settle(hub, syncs)
      const expected = normal(hub.server.snapshot().workbook)
      for (const s of syncs) expect(json(s.raw)).toBe(expected)
    }, 30_000)
  }
})
