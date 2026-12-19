import { readFileSync } from 'node:fs'
import { describe, expect, it } from 'vitest'
import { Session, readXlsx, parseRange } from '../src'

const bytes = (name: string): Uint8Array => new Uint8Array(readFileSync(new URL('./fixtures/' + name, import.meta.url)))

describe('reading the php-excel reference workbook', () => {
  it('reads sheets, values, formulas and widths', async () => {
    const { workbook: wb, warnings } = await readXlsx(bytes('reference.xlsx'))
    expect(warnings).toEqual([])
    expect(wb.sheets.map((s) => s.name)).toEqual(['Sales & Co', 'Second', 'Empty'])
    expect(wb.sheets[1]!.hidden).toBe(true)
    const s = wb.sheets[0]!
    expect(s.get(0, 0)!.v).toBe('Region')
    expect(s.get(5, 0)!.v).toBe('Центр')
    expect(s.get(6, 0)!.v).toBe('東')
    expect(s.get(2, 0)!.v).toBe('South & <b>')
    expect(s.get(1, 1)!.v).toBe(1000.5)
    expect(s.get(1, 5)!.f).toBe('B2*Rate')
    expect(s.get(7, 1)!.f).toBe('SUM(B2:B7)')
    expect(wb.names).toEqual([{ name: 'Rate', ref: "'Sales & Co'!$B$2" }])
    expect(s.colWidth(0)).toBe(22)
    expect(s.freeze).toEqual({ rows: 1, cols: 1 })
    expect(s.tabColor).toBe('1F4E78')
    expect(s.merges).toEqual([parseRange('A9:C9')])
    expect(s.filter).toEqual(parseRange('A1:F8'))
    expect(wb.sheets[1]!.gridlines).toBe(false)
  })

  it('reads styles', async () => {
    const { workbook: wb } = await readXlsx(bytes('reference.xlsx'))
    const s = wb.sheets[0]!
    const head = wb.styles.get(s.get(0, 0)!.s)
    expect(head).toMatchObject({ bold: true, color: 'FFFFFF', background: '1F4E78', align: 'center', valign: 'middle', wrap: true })
    expect(head.border?.top?.style).toBe('thin')
    expect(s.rowHeight(0)).toBe(28)
    expect(wb.styles.get(s.get(1, 1)!.s).format).toBe('#,##0.00')
    expect(wb.styles.get(s.get(7, 5)!.s)).toMatchObject({ italic: true, indent: 1 })
  })

  it('reads dates as serial numbers with a date format', async () => {
    const { workbook: wb } = await readXlsx(bytes('reference.xlsx'))
    const c = wb.sheets[0]!.get(1, 2)!
    expect(typeof c.v).toBe('number')
    expect(wb.styles.get(c.s).format).toMatch(/y/)
  })

  it('reads conditional formats, validations and links', async () => {
    const { workbook: wb } = await readXlsx(bytes('reference.xlsx'))
    const s = wb.sheets[0]!
    const types = s.cf.map((r) => r.type)
    expect(types).toEqual(expect.arrayContaining(['cell', 'dataBar', 'colorScale', 'text', 'duplicates', 'iconSet']))
    const cell = s.cf.find((r) => r.type === 'cell')!
    expect(cell).toMatchObject({ operator: 'greaterThan', a: '3000', range: 'B2:B7' })
    expect(cell.style).toMatchObject({ color: '9C0006', background: 'FFC7CE', bold: true })
    expect(s.validations.find((v) => v.type === 'list')).toMatchObject({ range: 'D2:D7', items: ['Open', 'Closed'], error: { title: 'Status', message: 'Pick from the list.' } })
    expect(s.validations.find((v) => v.type === 'decimal')).toMatchObject({ operator: 'greaterThanOrEqual', a: '0' })
    expect(s.links.get(1 * 16384 + 4)).toMatchObject({ url: 'https://example.com/r/0?a=1&b=2' })
    expect(s.links.get(7 * 16384 + 4)).toMatchObject({ ref: "'Second'!A1" })
  })

  it('opens in a session with the cached values kept', async () => {
    const { workbook } = await readXlsx(bytes('reference.xlsx'))
    const sess = new Session(workbook)
    expect(sess.workbook.sheets[0]!.get(7, 1)!.v).toBe(21010.5)
  })
})

describe('reading a LibreOffice file', () => {
  it('reads what LibreOffice saved, with its own conventions', async () => {
    const { workbook: wb, warnings } = await readXlsx(bytes('libreoffice.xlsx'))
    expect(warnings).toEqual([])
    const s = wb.sheets[0]!
    expect(s.get(1, 0)!.v).toBe('  padded\nlines  ')
    expect(s.get(2, 2)).toMatchObject({ v: 'big', f: 'IFS(B2>1,"big",TRUE(),"small")' })
    expect(s.get(3, 1)).toMatchObject({ e: '#N/A' })
    expect(wb.styles.get(s.get(3, 3)!.s).format).toBe('0.0%')
    expect(wb.styles.get(s.get(1, 1)!.s).format).toBe('#,##0.00')
    expect(s.cf.map((r) => r.type)).toContain('iconSet')
    expect(s.freeze).toEqual({ rows: 1, cols: 1 })
    expect(s.rowHeight(0)).toBe(28)
    expect(wb.sheets[1]!.hidden).toBe(true)
    expect(wb.names).toHaveLength(2)
  })

  it('computes the formulas it did not trust', async () => {
    const { workbook } = await readXlsx(bytes('libreoffice.xlsx'))
    const sess = new Session(workbook)
    expect(sess.workbook.sheets[0]!.get(2, 2)!.v).toBe('big')
    expect(sess.workbook.sheets[0]!.get(2, 3)!.v).toBe(1234.5)
  })
})

describe('refusing bad files', () => {
  it('rejects text that is not a zip file', async () => {
    await expect(readXlsx(new TextEncoder().encode('hello'))).rejects.toThrow('not a zip')
  })
})
