import { mkdirSync, readFileSync, writeFileSync } from 'node:fs'
import { join } from 'node:path'
import { describe, it } from 'vitest'
import { parseWorkbook, readXlsx, writeXlsx } from '../src'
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
})
