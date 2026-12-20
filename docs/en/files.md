# Files

Files are read and written in the browser or in Node; no server is needed.

## .xlsx

```ts
import { readXlsx, writeXlsx } from '@dskripchenko/sheet'

const { workbook, warnings } = await readXlsx(arrayBuffer)
const bytes = await writeXlsx(workbook, { timestamp: Date.now() })   // a Uint8Array
```

`readXlsx` returns the workbook and a list of `warnings`: what the file had that the model cannot hold and was left out. The editor shows them after opening a file. Pass `timestamp` to `writeXlsx` to get the same bytes for the same workbook.

### What is read and written

| | |
|---|---|
| Values and formulas | Numbers, text, booleans, errors; formulas with their last value |
| Styles | Fonts, colours (including theme and tinted colours), fills, borders, alignment, wrap, indent, number formats |
| Layout | Column widths and row heights, hidden rows and columns, merged cells, frozen panes, auto filter range, tab colour, grid lines |
| Rules | Conditional formats (cell rules, expressions, top and bottom, average, duplicates, text, colour scales, data bars, icon sets) and data validation (lists, numbers, dates, length, custom) |
| Links | External and internal hyperlinks |
| Names | Defined names, including those local to a sheet |
| Charts | Column, bar, line, area, pie, doughnut and scatter charts with their series references, title, legend, axis titles, stacked and smooth flags and position |

### What is left out

Reading skips, with a warning: images, comments and threaded comments, pivot tables, macros, charts of other types (radar, bubble, stock, 3-D, combinations keep only their first type), charts whose data is not a range of the workbook, and filter criteria (the rows a filter hid stay hidden, and the filter menu works out what was unticked from those rows). Writing does not produce these either. A cell's rotation is stored but not drawn in the editor.

Functions Excel stores with the `_xlfn.` prefix (`XLOOKUP`, `TEXTJOIN`, `IFS` and others) are written and read with it.

### Limits

A file is checked before it is trusted: at most 10 000 archive entries, 256 MiB for one part and 512 MiB in total after unpacking, 5 million cells, 255 sheets, XML nested at most to a fixed depth. Encrypted files and Zip64 archives are refused. Change the zip limits through `readXlsx(bytes, { limits: { maxTotalBytes: … } })`.

### Checked against the standard

The package's own output is validated against the ECMA-376 schemas in CI, and the workbooks, including charts, are opened and converted by LibreOffice. See `.github/workflows/conformance.yml`.

## CSV and TSV

```ts
import { csvToWorkbook, sheetToDelimited, detectDelimiter } from '@dskripchenko/sheet'

const wb = csvToWorkbook(text, { delimiter: detectDelimiter(text), infer: true })
const csv = sheetToDelimited(wb.sheets[0]!, { delimiter: ';', formatted: true })
```

Import infers numbers, dates and booleans (`infer: false` keeps everything as text). Text that starts with `=` is **not** run as a formula unless you pass `formulas: true`. Export writes what the cells show (`formatted: true`, the default) and puts an apostrophe before text a spreadsheet would run as a formula (`guard: true`), so a downloaded file cannot execute anything when opened in Excel.

In the editor, the file buttons of the toolbar open `.xlsx` and `.csv` (and `.tsv`) and save as `.xlsx` or `.csv`; `exportXlsx()` and `exportCsv()` are available on the component.
