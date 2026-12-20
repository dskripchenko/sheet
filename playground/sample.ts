import { Session } from '../src'
import type { WorkbookJSON } from '../src'

const regions = ['North', 'South', 'East', 'West']
const products = ['Widget', 'Gadget', 'Doohickey', 'Gizmo', 'Sprocket']

/** A small sales workbook that shows formulas, formats, conditional formats, a list and frozen headers. */
export function sampleWorkbook(): WorkbookJSON {
  const s = Session.empty()
  const sheet = s.workbook.sheets[0]!
  s.renameSheet(sheet, 'Sales')
  const header = ['Region', 'Product', 'Q1', 'Q2', 'Q3', 'Q4', 'Total', 'Status']
  const rows: string[][] = [header]
  let seed = 7
  const rnd = (): number => (seed = (seed * 1103515245 + 12345) & 0x7fffffff) / 0x7fffffff
  for (const r of regions) {
    for (const p of products) {
      const n = rows.length + 1
      rows.push([r, p, ...[0, 1, 2, 3].map(() => String(Math.round(800 + rnd() * 9200))), `=SUM(C${n}:F${n})`, rnd() > 0.5 ? 'Open' : 'Closed'])
    }
  }
  const last = rows.length
  rows.push(['Total', '', ...['C', 'D', 'E', 'F', 'G'].map((c) => `=SUM(${c}2:${c}${last})`)])
  s.setValues(sheet, 0, 0, rows)
  s.batch(() => {
    s.styleRange(sheet, { r1: 0, c1: 0, r2: 0, c2: 7 }, { bold: true, color: 'FFFFFF', background: '1F4E78', align: 'center' })
    s.styleRange(sheet, { r1: 1, c1: 2, r2: last, c2: 6 }, { format: '#,##0' })
    s.styleRange(sheet, { r1: last, c1: 0, r2: last, c2: 7 }, { bold: true, background: 'DDEBF7' })
    s.setBorders(sheet, { r1: last, c1: 0, r2: last, c2: 7 }, 'top')
    s.setFreeze(sheet, 1, 2)
    s.setColWidth(sheet, [0, 1], 14)
    s.setColWidth(sheet, [2, 3, 4, 5, 6], 11)
    s.setConditionalFormats(sheet, [
      { range: `G2:G${last}`, type: 'dataBar', color: '638EC6' },
      { range: `C2:F${last}`, type: 'colorScale', colors: ['F8696B', 'FFEB84', '63BE7B'] },
      { range: `H2:H${last}`, type: 'cell', operator: 'equal', a: '"Closed"', style: { color: '9C0006', background: 'FFC7CE' } },
    ])
    s.setValidations(sheet, [{ range: `H2:H${last}`, type: 'list', items: ['Open', 'Closed'], error: { message: 'Pick Open or Closed', style: 'stop' } }])
    s.setFilter(sheet, { r1: 0, c1: 0, r2: last - 1, c2: 7 })
  })
  const summary = s.addSheet('Summary')
  s.setValues(summary, 0, 0, [
    ['Region', 'Total'],
    ...regions.map((r) => [r, `=SUMIF(Sales!A2:A${last},A${regions.indexOf(r) + 2},Sales!G2:G${last})`]),
    ['All', '=SUM(B2:B5)'],
  ])
  s.styleRange(summary, { r1: 0, c1: 0, r2: 0, c2: 1 }, { bold: true })
  s.styleRange(summary, { r1: 1, c1: 1, r2: 5, c2: 1 }, { format: '#,##0' })
  s.setLink(summary, 6, 0, { url: 'https://github.com/dskripchenko/sheet' })
  s.setInput(summary, 6, 0, 'Project page')
  s.addChart(summary, {
    id: 'by-region',
    type: 'column',
    title: 'Total by region',
    series: [{ nameRef: 'Summary!$B$1', values: 'Summary!$B$2:$B$5', categories: 'Summary!$A$2:$A$5' }],
    at: { row: 8, col: 0 },
    w: 420,
    h: 240,
  })
  return s.toJSON()
}

/** A tall sheet, to try scrolling and virtualization. */
export function bigWorkbook(rows: number): WorkbookJSON {
  const s = Session.empty()
  const sheet = s.workbook.sheets[0]!
  const data: string[][] = [['Id', 'Name', 'Qty', 'Price', 'Total']]
  for (let i = 1; i <= rows; i++) data.push([String(i), 'Item ' + i, String((i * 7) % 100), String(((i * 13) % 500) / 10), `=C${i + 1}*D${i + 1}`])
  s.setValues(sheet, 0, 0, data)
  s.styleRange(sheet, { r1: 0, c1: 0, r2: 0, c2: 4 }, { bold: true, background: 'DDEBF7' })
  s.setFreeze(sheet, 1, 0)
  return s.toJSON()
}
