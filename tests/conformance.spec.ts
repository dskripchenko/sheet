import { mkdirSync, readFileSync, writeFileSync } from 'node:fs'
import { join } from 'node:path'
import { describe, it } from 'vitest'
import { CHART_TYPES, Session, parseWorkbook, readXlsx, writeXlsx } from '../src'
import { rich } from './fixtures/rich'

// Writes workbooks for the schema and consumer checks in scripts/conformance.
// It does nothing unless SHEET_CONFORMANCE_DIR is set.
const dir = process.env.SHEET_CONFORMANCE_DIR

describe.skipIf(!dir)('conformance output', () => {
  it('writes the rich workbook and a re-save of the php-excel reference workbook', async () => {
    mkdirSync(dir!, { recursive: true })
    writeFileSync(join(dir!, 'rich.xlsx'), await writeXlsx(parseWorkbook(rich), { timestamp: 1_700_000_000_000 }))
    const ref = await readXlsx(new Uint8Array(readFileSync(new URL('./fixtures/reference.xlsx', import.meta.url))))
    writeFileSync(join(dir!, 'reference-resaved.xlsx'), await writeXlsx(ref.workbook, { timestamp: 1_700_000_000_000 }))
  })
  it('writes a workbook with every kind of chart', async () => {
    mkdirSync(dir!, { recursive: true })
    const s = Session.empty()
    const sheet = s.workbook.sheets[0]!
    ;[['Region', 'Q1', 'Q2'], ['North', '10', '12'], ['South', '25', '18'], ['East', '30', '7']].forEach((r, i) => r.forEach((v, j) => s.setInput(sheet, i, j, v)))
    CHART_TYPES.forEach((type, i) => {
      s.addChart(sheet, {
        id: 'chart' + (i + 1),
        type,
        title: type,
        series: [
          { nameRef: 'Sheet1!$B$1', values: 'Sheet1!$B$2:$B$4', categories: 'Sheet1!$A$2:$A$4' },
          { nameRef: 'Sheet1!$C$1', values: 'Sheet1!$C$2:$C$4', categories: 'Sheet1!$A$2:$A$4' },
        ],
        at: { row: 6 + i * 16, col: 0 },
        w: 480,
        h: 288,
        xTitle: 'Region',
        yTitle: 'Amount',
        stacked: i % 2 === 0,
        smooth: i % 2 === 1,
      })
    })
    writeFileSync(join(dir!, 'charts.xlsx'), await writeXlsx(s.workbook, { timestamp: 1_700_000_000_000 }))
  })
})
