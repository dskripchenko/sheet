import { describe, expect, it } from 'vitest'
import { Session, chartRef, detectOptions, parseChart, seriesFromRange, type ChartJSON } from '../src'
import { currentRegion } from '../src/grid/region'

function sample(): { s: Session; valueAt: (r: number, c: number) => string | number | boolean | null } {
  const s = Session.empty()
  const sheet = s.workbook.sheets[0]!
  const rows = [
    ['Region', 'Q1', 'Q2', 'Note'],
    ['North', '10', '12', 'a'],
    ['South', '25', '18', 'b'],
    ['East', '=B2+B3', '7', 'c'],
  ]
  rows.forEach((r, i) => r.forEach((v, j) => s.setInput(sheet, i, j, v)))
  return { s, valueAt: (r, c) => s.engine.valueAt(sheet, r, c) as string | number | boolean | null }
}

describe('charts from a block of cells', () => {
  it('writes references that are fixed and name the sheet', () => {
    const { s } = sample()
    expect(chartRef(s.workbook.sheets[0]!, { r1: 1, c1: 1, r2: 3, c2: 1 })).toBe('Sheet1!$B$2:$B$4')
  })

  it('finds a header row and a label column', () => {
    const { valueAt } = sample()
    expect(detectOptions({ r1: 0, c1: 0, r2: 3, c2: 2 }, valueAt)).toEqual({ header: true, categories: true })
    expect(detectOptions({ r1: 1, c1: 1, r2: 3, c2: 2 }, valueAt)).toEqual({ header: false, categories: false })
  })

  it('builds one series per column and leaves out columns without numbers', () => {
    const { s, valueAt } = sample()
    const sheet = s.workbook.sheets[0]!
    const region = currentRegion(sheet, { row: 0, col: 0 })
    expect(region).toEqual({ r1: 0, c1: 0, r2: 3, c2: 3 })
    const series = seriesFromRange(sheet, region, { header: true, categories: true }, valueAt)
    expect(series.map((x) => x.values)).toEqual(['Sheet1!$B$2:$B$4', 'Sheet1!$C$2:$C$4'])
    expect(series[0]).toMatchObject({ nameRef: 'Sheet1!$B$1', categories: 'Sheet1!$A$2:$A$4' })
  })

  it('builds series in rows', () => {
    const { s } = sample()
    const sheet = s.workbook.sheets[0]!
    const series = seriesFromRange(sheet, { r1: 0, c1: 0, r2: 2, c2: 2 }, { header: true, categories: true, byRows: true })
    expect(series.map((x) => x.values)).toEqual(['Sheet1!$B$2:$C$2', 'Sheet1!$B$3:$C$3'])
    expect(series[0]).toMatchObject({ nameRef: 'Sheet1!$A$2', categories: 'Sheet1!$B$1:$C$1' })
  })

  it('treats an empty title as none, so an edit can clear one', () => {
    const base: ChartJSON = { id: 'c', type: 'column', title: 'T', xTitle: 'X', series: [], at: { row: 0, col: 0 }, w: 300, h: 200 }
    const c = parseChart({ ...base, title: '', xTitle: '' })
    expect(c.title).toBeUndefined()
    expect(c.xTitle).toBeUndefined()
  })

  it('clears a title through updateChart', () => {
    const { s } = sample()
    const sheet = s.workbook.sheets[0]!
    s.addChart(sheet, { id: 'c', type: 'line', title: 'T', series: [{ values: 'Sheet1!$B$2:$B$4' }], at: { row: 0, col: 5 }, w: 300, h: 200 })
    s.updateChart(sheet, 'c', { title: '' })
    expect(sheet.charts[0]!.title).toBeUndefined()
  })
})
