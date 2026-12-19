import { describe, expect, it } from 'vitest'
import { CHART_TYPES, Session, readXlsx, writeXlsx, type ChartJSON, type ChartType, type Sheet } from '../src'
import { readZip } from '../src/codec/zip'

function sample(): { s: Session; sheet: Sheet } {
  const s = Session.empty()
  const sheet = s.workbook.sheets[0]!
  const rows = [
    ['Region', 'Q1', 'Q2'],
    ['North', '10', '12'],
    ['South', '25', '18'],
    ['East', '=B2+B3', '7'],
  ]
  rows.forEach((r, i) => r.forEach((v, j) => s.setInput(sheet, i, j, v)))
  return { s, sheet }
}

const chartOf = (type: ChartType, over: Partial<ChartJSON> = {}): ChartJSON => ({
  id: 'c-' + type,
  type,
  title: 'Sales & <costs>',
  series: [
    { nameRef: 'Sheet1!$B$1', values: 'Sheet1!$B$2:$B$4', categories: 'Sheet1!$A$2:$A$4' },
    { name: 'Second', values: 'Sheet1!$C$2:$C$4', categories: 'Sheet1!$A$2:$A$4', color: 'AA3377' },
  ],
  at: { row: 6, col: 1, dx: 5, dy: 3 },
  w: 420,
  h: 260,
  legend: 'bottom',
  xTitle: 'Region',
  yTitle: 'Amount',
  ...over,
})

async function roundTrip(s: Session): Promise<{ sheet: Sheet; warnings: string[]; bytes: Uint8Array }> {
  const bytes = await writeXlsx(s.workbook, { timestamp: 1_700_000_000_000 })
  const r = await readXlsx(bytes)
  return { sheet: r.workbook.sheets[0]!, warnings: r.warnings, bytes }
}

describe('charts in xlsx', () => {
  it.each(CHART_TYPES)('keeps a %s chart through a write and a read', async (type) => {
    const { s, sheet } = sample()
    const chart = chartOf(type)
    s.addChart(sheet, chart)
    const out = await roundTrip(s)
    expect(out.warnings).toEqual([])
    expect(out.sheet.charts).toHaveLength(1)
    const back = out.sheet.charts[0]!
    expect(back.type).toBe(type)
    expect(back.id).toBe(chart.id)
    expect(back.title).toBe(chart.title)
    const second = type === 'pie' || type === 'doughnut' ? { name: 'Second', values: chart.series[1]!.values, categories: chart.series[1]!.categories } : chart.series[1]
    expect(back.series).toEqual([{ ...chart.series[0]!, name: 'Q1' }, second])
    expect(back.at).toEqual(chart.at)
    expect(back.w).toBe(chart.w)
    expect(back.h).toBe(chart.h)
    expect(back.legend).toBe('bottom')
    if (type !== 'pie' && type !== 'doughnut') {
      expect(back.xTitle).toBe('Region')
      expect(back.yTitle).toBe('Amount')
    }
  })

  it('keeps stacked and smooth flags and the legend off', async () => {
    const { s, sheet } = sample()
    s.addChart(sheet, chartOf('bar', { stacked: true, legend: 'none' }))
    s.addChart(sheet, chartOf('line', { id: 'l', smooth: true, at: { row: 20, col: 0 } }))
    const { sheet: back } = await roundTrip(s)
    const [bar, line] = back.charts
    expect(bar!.stacked).toBe(true)
    expect(bar!.legend).toBe('none')
    expect(bar!.yTitle).toBe('Amount')
    expect(bar!.xTitle).toBe('Region')
    expect(line!.smooth).toBe(true)
  })

  it('writes values the chart shows into the caches', async () => {
    const { s, sheet } = sample()
    s.addChart(sheet, chartOf('column'))
    const { bytes } = await roundTrip(s)
    const xml = (await readZip(bytes).text('xl/charts/chart1.xml'))!
    expect(xml).toContain("<c:f>'Sheet1'!$B$2:$B$4</c:f>")
    expect(xml).toContain('<c:v>35</c:v>')
    expect(xml).toContain('Sales &amp; &lt;costs&gt;')
    expect(await readZip(bytes).text('[Content_Types].xml')).toContain('drawingml.chart+xml')
  })

  it('reads the size of a chart from the columns and rows it spans', async () => {
    const { s, sheet } = sample()
    s.setColWidth(sheet, [2], 30)
    s.addChart(sheet, chartOf('column', { at: { row: 1, col: 1 }, w: 500, h: 200 }))
    const { sheet: back } = await roundTrip(s)
    expect(back.charts[0]!.w).toBe(500)
    expect(back.charts[0]!.h).toBe(200)
  })

  it('numbers drawings and charts across sheets', async () => {
    const { s, sheet } = sample()
    const second = s.addSheet('Data')
    s.addChart(sheet, chartOf('column'))
    s.addChart(second, chartOf('pie', { series: [{ values: 'Sheet1!$B$2:$B$4', categories: 'Sheet1!$A$2:$A$4' }] }))
    const bytes = await writeXlsx(s.workbook)
    const names = readZip(bytes).names
    expect(names).toContain('xl/drawings/drawing2.xml')
    expect(names).toContain('xl/charts/chart2.xml')
    const back = (await readXlsx(bytes)).workbook
    expect(back.sheets[1]!.charts[0]!.series[0]!.values).toBe('Sheet1!$B$2:$B$4')
  })

  it('warns about chart types it cannot hold, and about data from outside', async () => {
    const { s, sheet } = sample()
    s.addChart(sheet, chartOf('column'))
    s.addChart(sheet, chartOf('line', { id: 'l2' }))
    const bytes = await writeXlsx(s.workbook)
    const zip = readZip(bytes)
    const entries = await Promise.all(zip.names.map(async (n) => ({ name: n, data: await zip.bytes(n) })))
    const { writeZip } = await import('../src/codec/zip')
    const dec = new TextDecoder()
    const enc = new TextEncoder()
    const patched = entries.map((e) => {
      if (e.name === 'xl/charts/chart1.xml') return { name: e.name, data: enc.encode(dec.decode(e.data!).replace(/barChart/g, 'radarChart')) }
      if (e.name === 'xl/charts/chart2.xml') return { name: e.name, data: enc.encode(dec.decode(e.data!).replace(/<c:f>[^<]*<\/c:f>/g, '<c:f>[1]Other!$A$1:$A$3</c:f>')) }
      return { name: e.name, data: e.data! }
    })
    const r = await readXlsx(await writeZip(patched))
    expect(r.workbook.sheets[0]!.charts).toHaveLength(0)
    expect(r.warnings.join('\n')).toMatch(/radarChart/)
    expect(r.warnings.join('\n')).toMatch(/not a range of this workbook/)
  })
})
