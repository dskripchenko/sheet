import { describe, expect, it } from 'vitest'
import { SheetError, parseWorkbook, type WorkbookJSON } from '../src'

const sample: WorkbookJSON = {
  version: 1,
  styles: [{}, { bold: true, background: '1f4e78' }],
  sheets: [
    {
      name: 'Data',
      cells: { A1: { v: 'Name', s: 1 }, B2: { v: 2, f: '1+1' }, C3: { e: '#DIV/0!' } },
      cols: { A: { w: 20 } },
      rows: { '1': { h: 30 } },
      merges: ['A5:B6'],
      freeze: { rows: 1 },
      filter: 'A1:C3',
    },
    { name: 'Other' },
  ],
}

describe('parseWorkbook', () => {
  it('round-trips a workbook through JSON', () => {
    const wb = parseWorkbook(sample)
    const json = wb.toJSON()
    expect(json.sheets[0]!.cells!.A1).toEqual({ v: 'Name', s: 1 })
    expect(json.styles![1]).toEqual({ bold: true, background: '1F4E78' })
    expect(parseWorkbook(json).toJSON()).toEqual(json)
    expect(json.sheets[0]!.merges).toEqual(['A5:B6'])
    expect(json.sheets[0]!.filter).toBe('A1:C3')
  })

  it('does not share memory with its input', () => {
    const input = JSON.parse(JSON.stringify(sample)) as WorkbookJSON
    const wb = parseWorkbook(input)
    input.sheets[0]!.cells!.A1!.v = 'changed'
    expect(wb.sheets[0]!.get(0, 0)!.v).toBe('Name')
  })

  it('refuses what it does not understand', () => {
    const bad = (mutate: (j: WorkbookJSON) => void, message: RegExp) => {
      const j = JSON.parse(JSON.stringify(sample)) as WorkbookJSON
      mutate(j)
      expect(() => parseWorkbook(j)).toThrow(SheetError)
      expect(() => parseWorkbook(j)).toThrow(message)
    }
    bad((j) => ((j as unknown as Record<string, unknown>).version = 2), /version/)
    bad((j) => (j.sheets = []), /at least one sheet/)
    bad((j) => (j.sheets[1]!.name = 'data'), /already a sheet/)
    bad((j) => (j.sheets[1]!.name = 'a/b'), /cannot contain/)
    bad((j) => (j.sheets[0]!.cells!.ZZZZ1 = { v: 1 }), /not a cell name/)
    bad((j) => (j.sheets[0]!.cells!.A1 = { v: 1, s: 9 }), /known style/)
    bad((j) => (j.sheets[0]!.cells!.A1 = { v: Infinity }), /finite/)
    bad((j) => (j.sheets[0]!.cells!.A1 = { e: '#BOOM' as never }), /error value/)
    bad((j) => (j.sheets[0]!.merges = ['A1:B2', 'B2:C3']), /overlaps/)
    bad((j) => (j.sheets[0]!.merges = ['A1']), /not a range to merge/)
    bad((j) => (j.styles![0] = { bold: true }), /empty style/)
    bad((j) => (j.styles![1] = { background: 'red' }), /colour/)
    bad((j) => (j.sheets[0]!.cols = { '1': { w: 3 } }), /not a column/)
    expect(() => parseWorkbook(null)).toThrow(SheetError)
    expect(() => parseWorkbook([])).toThrow(SheetError)
  })

  it('keeps only known style fields', () => {
    const j = JSON.parse(JSON.stringify(sample)) as WorkbookJSON
    ;(j.styles![1] as Record<string, unknown>).onclick = 'alert(1)'
    expect(parseWorkbook(j).styles.get(1)).toEqual({ bold: true, background: '1F4E78' })
  })
})
