import { readFileSync } from 'node:fs'
import { describe, expect, it } from 'vitest'
import { Session, parseWorkbook, readXlsx, writeXlsx } from '../src'
import { rich } from './fixtures/rich'

describe('writing xlsx', () => {
  it('reads back what it wrote', async () => {
    const wb = parseWorkbook(rich)
    const bytes = await writeXlsx(wb, { timestamp: 1_700_000_000_000 })
    const back = await readXlsx(bytes)
    expect(back.warnings).toEqual([])
    expect(back.workbook.toJSON()).toEqual(wb.toJSON())
  })

  it('reads back a 1904 workbook', async () => {
    const wb = parseWorkbook({ version: 1, date1904: true, sheets: [{ name: 'A', cells: { A1: { v: 1 } } }] })
    const back = await readXlsx(await writeXlsx(wb))
    expect(back.workbook.date1904).toBe(true)
  })

  it('writes the same bytes for the same workbook', async () => {
    const wb = parseWorkbook(rich)
    const a = await writeXlsx(wb, { timestamp: 1 })
    const b = await writeXlsx(wb, { timestamp: 1 })
    expect(Buffer.from(a).equals(Buffer.from(b))).toBe(true)
  })

  it('round trips the php-excel reference workbook', async () => {
    const first = (await readXlsx(new Uint8Array(readFileSync(new URL('./fixtures/reference.xlsx', import.meta.url))))).workbook
    const second = (await readXlsx(await writeXlsx(first))).workbook
    expect(second.toJSON()).toEqual(first.toJSON())
  })

  it('keeps edits made in a session', async () => {
    const s = Session.fromJSON(rich)
    const sh = s.workbook.sheets[0]!
    s.setInput(sh, 9, 0, '=B2+1')
    const back = (await readXlsx(await writeXlsx(s.workbook))).workbook
    expect(back.sheets[0]!.get(9, 0)).toMatchObject({ f: 'B2+1', v: 1235.5 })
  })

  it('refuses list items that cannot be written inline', () => {
    expect(() => parseWorkbook({ version: 1, sheets: [{ name: 'A', validations: [{ range: 'A1', type: 'list', items: ['a,b'] }] }] })).toThrow()
  })
})
