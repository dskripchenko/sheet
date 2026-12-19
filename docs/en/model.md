# The model

Everything the editor does goes through the model, and the model has no DOM. You can read it, change it and persist it from any JavaScript environment.

## Workbook JSON

A workbook is plain JSON. Cells are sparse and addressed by A1 name; formulas are stored without the leading `=`, next to the value they last produced.

```json
{
  "version": 1,
  "sheets": [
    {
      "name": "Sales",
      "cells": {
        "A1": { "v": "Region", "s": 1 },
        "B1": { "v": 120 },
        "B2": { "v": 80 },
        "B3": { "f": "SUM(B1:B2)", "v": 200 }
      },
      "cols": { "A": { "w": 18 } },
      "merges": ["A5:C5"],
      "freeze": { "rows": 1 },
      "charts": [{ "id": "chart1", "type": "column", "series": [{ "values": "Sales!$B$1:$B$2" }], "at": { "row": 4, "col": 0 }, "w": 480, "h": 288 }]
    }
  ],
  "styles": [{}, { "bold": true, "background": "DDEBF7" }]
}
```

- `styles` is a list of distinct styles; a cell's `s` is an index into it (`0`, the default, may be left out).
- A cell has `v` (number, text or boolean), or `f` (formula) with its last value, or `e` (an error such as `#DIV/0!`).
- Sheets can also hold `rows`, `cols` (sizes, hidden), `merges`, `cf` (conditional formats), `validations`, `links`, `charts`, `freeze`, `filter`, `hidden`, `gridlines` and `tabColor`.
- The workbook has `names` (defined names), `date1904` and `props`.

`parseWorkbook(json)` checks a document that may come from anywhere and returns a `Workbook`; it throws `SheetError` for anything it cannot accept (unknown version, too many cells or sheets, bad references or colours). `workbook.toJSON()` writes it back.

## The session

`Session` is a workbook being edited: the model, its formula engine and the history. Every method that changes the workbook is one transaction and one step of undo. Rows and columns are zero-based.

```ts
import { Session } from '@dskripchenko/sheet'

const s = Session.fromJSON(json)          // or Session.empty(), or new Session(workbook)
const sheet = s.workbook.sheets[0]!

s.setInput(sheet, 0, 1, '=SUM(A1:A9)')    // text as a person would type it: numbers, dates, formulas
s.setValues(sheet, 1, 0, [['a', '1'], ['b', '2']])
s.styleRange(sheet, { r1: 0, c1: 0, r2: 0, c2: 3 }, { bold: true, background: 'DDEBF7' })
s.insert(sheet, 'row', 3)                 // references move with the cells
s.sort(sheet, { r1: 1, c1: 0, r2: 9, c2: 2 }, [{ col: 1, ascending: false }])
s.batch(() => { /* several edits, one undo step */ })
s.undo(); s.redo()

s.engine.valueAt(sheet, 0, 1)             // the calculated value
s.subscribe((e) => e.cells)               // which cells changed
```

Editing methods: `setInput`, `setValues`, `clear`, `styleRange`, `setBorders`, `merge`, `unmerge`, `setColWidth`, `setRowHeight`, `setHidden`, `setFreeze`, `setFilter`, `insert`, `remove`, `sort`, `fill`, `copy`, `paste`, `setConditionalFormats`, `setValidations`, `setLink`, `addChart`, `updateChart`, `removeChart`, `addSheet`, `removeSheet`, `renameSheet`, `moveSheet`, `setSheetProp`, `setNames`. Inserting or removing rows and columns, renaming and removing sheets rewrite formulas, defined names, validations, conditional formats and chart references.

`SessionOptions`: `historyLimit` (default 200 steps), `trustCached` (keep the values a file already has instead of recalculating) and `engine` options.

## Formulas

The engine knows about 160 functions:

- **Math.** `ABS`, `ACOS`, `ASIN`, `ATAN`, `ATAN2`, `CEILING`, `COS`, `DEGREES`, `EVEN`, `EXP`, `FACT`, `FLOOR`, `GCD`, `INT`, `LCM`, `LN`, `LOG`, `LOG10`, `MOD`, `MROUND`, `ODD`, `PI`, `POWER`, `PRODUCT`, `QUOTIENT`, `RADIANS`, `RAND`, `RANDBETWEEN`, `ROUND`, `ROUNDDOWN`, `ROUNDUP`, `SIGN`, `SIN`, `SQRT`, `SUBTOTAL`, `SUM`, `SUMIF`, `SUMIFS`, `SUMPRODUCT`, `SUMSQ`, `TAN`, `TRUNC`
- **Statistics.** `AVERAGE`, `AVERAGEIF`, `AVERAGEIFS`, `CORREL`, `COUNT`, `COUNTA`, `COUNTBLANK`, `COUNTIF`, `COUNTIFS`, `LARGE`, `MAX`, `MAXIFS`, `MEDIAN`, `MIN`, `MINIFS`, `MODE`, `PERCENTILE`, `QUARTILE`, `RANK`, `SMALL`, `STDEV`, `STDEV.P`, `STDEV.S`, `VAR`, `VAR.P`, `VAR.S`
- **Text.** `CHAR`, `CLEAN`, `CODE`, `CONCAT`, `CONCATENATE`, `EXACT`, `FIND`, `LEFT`, `LEN`, `LOWER`, `MID`, `NUMBERVALUE`, `PROPER`, `REPLACE`, `REPT`, `RIGHT`, `SEARCH`, `SUBSTITUTE`, `T`, `TEXT`, `TEXTJOIN`, `TRIM`, `UNICHAR`, `UNICODE`, `UPPER`, `VALUE`
- **Logic and information.** `AND`, `FALSE`, `IF`, `IFERROR`, `IFNA`, `IFS`, `ISBLANK`, `ISERR`, `ISERROR`, `ISEVEN`, `ISLOGICAL`, `ISNA`, `ISNONTEXT`, `ISNUMBER`, `ISODD`, `ISREF`, `ISTEXT`, `N`, `NA`, `NOT`, `OR`, `SWITCH`, `TRUE`, `XOR`
- **Lookup and reference.** `ADDRESS`, `CHOOSE`, `COLUMN`, `COLUMNS`, `HLOOKUP`, `INDEX`, `INDIRECT`, `LOOKUP`, `MATCH`, `OFFSET`, `ROW`, `ROWS`, `TRANSPOSE`, `VLOOKUP`, `XLOOKUP`, `XMATCH`
- **Date and time.** `DATE`, `DATEDIF`, `DATEVALUE`, `DAY`, `DAYS`, `EDATE`, `EOMONTH`, `HOUR`, `MINUTE`, `MONTH`, `NETWORKDAYS`, `NOW`, `SECOND`, `TIME`, `TIMEVALUE`, `TODAY`, `WEEKDAY`, `WEEKNUM`, `WORKDAY`, `YEAR`
- **Finance.** `FV`, `IRR`, `NPER`, `NPV`, `PMT`, `PV`

`FUNCTION_NAMES` lists them. References can be relative or absolute, point to other sheets (`'My Sheet'!A1`), and use defined names. A formula that refers to itself, directly or through others, gives `#REF!`. Dynamic arrays (spilling a result over several cells) are not supported.

`parseFormula`, `printFormula`, `mapNodes` and `walk` expose the syntax tree; `shiftFormula` and `adjustFormula` rewrite references the way copy and paste and row insertion do.

## Number formats

`formatValue(value, code, options)` renders a number with an Excel number format code: `0.00`, `#,##0`, `0%`, `0.00E+00`, `# ?/?`, dates and times (`yyyy-mm-dd`, `h:mm AM/PM`, `[h]:mm`), text sections, conditions (`[>100]`), colours (`[Red]`) and currency. `isDateFormat` tells a date code from a number code. `FormatLocale` carries decimal and group separators and month and day names; `EN` is the default.

## Validation and conditional formats

Rules are data in the sheet (`validations`, `cf`) and are evaluated by `checkInput`, `listItems`, `validationAt` and `CfEvaluator`. Validation: list (items or a range), whole number, decimal, date, time, text length, custom formula, with error and input messages. Conditional formats: cell value rules, expressions, duplicates and uniques, top and bottom, above and below average, text, blanks, errors, colour scales, data bars and icon sets.

## Charts

A chart holds references, not numbers; it redraws when the cells change.

```ts
s.addChart(sheet, {
  id: 'sales',
  type: 'column',                     // column, bar, line, area, pie, doughnut, scatter
  title: 'Sales by region',
  series: [{ nameRef: 'Sales!$B$1', values: 'Sales!$B$2:$B$9', categories: 'Sales!$A$2:$A$9' }],
  at: { row: 11, col: 0 },            // top left cell, with optional dx and dy in pixels
  w: 480,
  h: 288,
  legend: 'bottom',
})
s.updateChart(sheet, 'sales', { title: '' })   // an empty title removes it
```

`chartData(workbook, engine, sheet, chart)` returns what a chart shows (labels and numbers; hidden rows and columns are left out) and `renderChart(chart, data, { width, height })` draws it as an SVG string that follows the page's text colour. `seriesFromRange` and `detectOptions` build series from a block of cells the way the dialog does.

Limits: 50 charts per sheet, 40 series per chart, 5 000 points per series.

## Deltas

Every edit is a list of `Delta` values: small records of what changed, with the old and new value. Undo applies them backwards; collaboration sends the calls that produced them. `session.onDeltas` observes them and `session.applyRemote(deltas)` applies someone else's.
