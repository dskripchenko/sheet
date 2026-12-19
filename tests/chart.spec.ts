import { describe, expect, it } from 'vitest'
import { Session, chartData, parseChart, renderChart, type ChartJSON, type Sheet } from '../src'

const base = (over: Partial<ChartJSON> = {}): ChartJSON => ({
  id: 'c1',
  type: 'column',
  title: 'Sales',
  series: [{ nameRef: 'Sheet1!$B$1', values: 'Sheet1!$B$2:$B$4', categories: 'Sheet1!$A$2:$A$4' }],
  at: { row: 5, col: 4 },
  w: 400,
  h: 240,
  ...over,
})

function sample(): { s: Session; sheet: Sheet } {
  const s = Session.empty()
  const sheet = s.workbook.sheets[0]!
  const rows = [
    ['Region', 'Q1'],
    ['North', '10'],
    ['South', '25'],
    ['East', '=B2+B3'],
  ]
  rows.forEach((r, i) => r.forEach((v, j) => s.setInput(sheet, i, j, v)))
  return { s, sheet }
}

describe('chart model', () => {
  it('adds, updates, removes and undoes', () => {
    const { s, sheet } = sample()
    s.addChart(sheet, base())
    expect(sheet.charts).toHaveLength(1)
    s.updateChart(sheet, 'c1', { title: 'Renamed', type: 'line' })
    expect(sheet.charts[0]).toMatchObject({ title: 'Renamed', type: 'line' })
    s.undo()
    expect(sheet.charts[0]!.title).toBe('Sales')
    s.undo()
    expect(sheet.charts).toHaveLength(0)
    s.redo()
    s.removeChart(sheet, 'c1')
    expect(sheet.charts).toHaveLength(0)
  })

  it('refuses charts that are not well formed', () => {
    const { s, sheet } = sample()
    expect(() => s.addChart(sheet, base({ id: 'bad id!' }))).toThrow()
    expect(() => s.addChart(sheet, base({ series: [{ values: 'not a range' }] }))).toThrow()
    expect(() => s.addChart(sheet, base({ series: [{ values: 'B2:B3', color: 'url(x)' }] }))).toThrow()
    expect(() => parseChart({ ...base(), type: 'radar' })).toThrow()
    s.addChart(sheet, base())
    expect(() => s.addChart(sheet, base())).toThrow(/already/)
  })

  it('follows inserted rows and renamed sheets', () => {
    const { s, sheet } = sample()
    s.addChart(sheet, base())
    s.insert(sheet, 'row', 0, 2)
    expect(sheet.charts[0]!.series[0]).toMatchObject({ values: 'Sheet1!$B$4:$B$6', categories: 'Sheet1!$A$4:$A$6', nameRef: 'Sheet1!$B$3' })
    expect(sheet.charts[0]!.at.row).toBe(7)
    s.renameSheet(sheet, 'Data')
    expect(sheet.charts[0]!.series[0]!.values).toBe('Data!$B$4:$B$6')
    s.undo()
    expect(sheet.charts[0]!.series[0]!.values).toBe('Sheet1!$B$4:$B$6')
  })

  it('keeps charts through removing and restoring a sheet', () => {
    const { s, sheet } = sample()
    const other = s.addSheet('Other')
    s.addChart(other, base({ series: [{ values: 'Sheet1!B2:B4' }] }))
    s.removeSheet(other)
    s.undo()
    expect(s.workbook.sheet('Other')!.charts).toHaveLength(1)
    void sheet
  })

  it('survives a JSON round trip', () => {
    const { s, sheet } = sample()
    s.addChart(sheet, base())
    const again = Session.fromJSON(JSON.parse(JSON.stringify(s.toJSON())))
    expect(again.workbook.sheets[0]!.charts).toEqual(sheet.charts)
  })

  it('reads what a chart plots, leaving out hidden rows', () => {
    const { s, sheet } = sample()
    const c = parseChart(base())
    let d = chartData(s.workbook, s.engine, sheet, c)
    expect(d.categories).toEqual(['North', 'South', 'East'])
    expect(d.series[0]).toMatchObject({ name: 'Q1', values: [10, 25, 35] })
    s.setHidden(sheet, 'row', [2], true)
    d = chartData(s.workbook, s.engine, sheet, c)
    expect(d.categories).toEqual(['North', 'East'])
    expect(d.series[0]!.values).toEqual([10, 35])
  })
})

describe('chart drawing', () => {
  const { s, sheet } = sample()
  const types = ['column', 'bar', 'line', 'area', 'pie', 'doughnut', 'scatter'] as const
  for (const type of types) {
    it(`draws a ${type} chart`, () => {
      const c = parseChart(base({ type }))
      const svg = renderChart(c, chartData(s.workbook, s.engine, sheet, c))
      expect(svg.startsWith('<svg')).toBe(true)
      expect(svg.endsWith('</svg>')).toBe(true)
      expect(svg).toContain('Sales')
      expect(svg).not.toContain('NaN')
      expect(svg).not.toContain('undefined')
    })
  }

  it('escapes text that comes from cells', () => {
    const t = Session.empty()
    const sh = t.workbook.sheets[0]!
    t.setInput(sh, 0, 0, '<img src=x onerror=alert(1)>')
    t.setInput(sh, 0, 1, '5')
    const c = parseChart(base({ title: '"><script>x</script>', series: [{ values: 'A1:B1', categories: 'A1:B1' }] }))
    const svg = renderChart(c, chartData(t.workbook, t.engine, sh, c))
    expect(svg).not.toContain('<script>')
    expect(svg).not.toContain('<img')
    expect(svg).toContain('&lt;img')
  })

  it('says so when there is nothing to plot', () => {
    const t = Session.empty()
    const c = parseChart(base({ series: [{ values: 'A1:A3' }] }))
    expect(renderChart(c, chartData(t.workbook, t.engine, t.workbook.sheets[0]!, c))).toContain('No data')
  })

  it('stacks columns', () => {
    const c = parseChart(base({ stacked: true, series: [{ values: 'B2:B4' }, { values: 'B2:B4' }] }))
    const svg = renderChart(c, chartData(s.workbook, s.engine, sheet, c))
    expect((svg.match(/<rect /g) ?? []).length).toBeGreaterThanOrEqual(6)
  })
})
