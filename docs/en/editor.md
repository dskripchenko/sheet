# The editor

`SheetEditor` is the full spreadsheet: toolbar, formula bar, grid, sheet tabs and status bar.

## Props

| Prop | Type | |
|---|---|---|
| `modelValue` | `WorkbookJSON` | The workbook. Edits are sent back with `update:modelValue`. |
| `session` | `Session` | Or a session you hold, to work on it directly. |
| `readOnly` | `boolean` | Lock editing. Cells can still be selected and copied. |
| `locale` | `string` | Interface language: `en` or `ru`. |
| `labels` | `Partial<SheetLabels>` | Override interface strings. |
| `formatLocale` | `FormatLocale` | Decimal and group separators, month and day names. |
| `toolbar` | `boolean \| string[]` | `false` hides it; a list picks groups: `history`, `file`, `number`, `text`, `align`, `data`. |
| `formulaBar` | `boolean` | Show the formula bar (default `true`). |
| `tabs` | `boolean` | Show the sheet tabs (default `true`). |
| `statusBar` | `boolean` | Show sum, average and count of the selection (default `true`). |
| `headers` | `boolean` | Show column letters and row numbers (default `true`). |
| `currency` | `string` | The symbol the currency button applies. |
| `fileName` | `string` | The name used for downloads. |
| `trustCached` | `boolean` | Use cached formula values from a file instead of recalculating on load. |
| `height` | `string \| number` | The height of the editor. |
| `provider` | `SheetProvider` | Collaboration; see [Collaboration](collaboration.md). |
| `user` | `{ id, name, color }` | Who you are, for presence. |

## Events

| Event | Payload |
|---|---|
| `update:modelValue` | The workbook as JSON, debounced. |
| `change` | A `ChangeEvent`: which cells changed, whether the structure did. |
| `ready` | The `Session`, once the editor holds one. |
| `error` | An error from opening or saving a file. |
| `status` | The connection state when a `provider` is set. |

## Exposed

`controller`, `session`, `toJSON()`, `exportXlsx()`, `exportCsv()` and `openFile(file)`. The controller is the object the components draw: the open sheet, the selection, the cell being edited, the dialogs. Its methods are what the toolbar calls (`ctl.toggle('bold')`, `ctl.insert('row', false)`, `ctl.openChart(null)`).

## What the user can do

- **Edit.** Type in a cell or the formula bar, `F2` to edit, `Alt+Enter` for a line break. Clicking a cell while typing a formula inserts its reference. A drop-down list appears in cells with a list validation.
- **Select.** Click, drag, `Shift`-click, `Ctrl`-click for several ranges; click a header for a column or row; the corner selects all.
- **Move around.** Arrows, `Tab`, `Enter`, `PageUp`/`PageDown`, `Home`, `Ctrl+Home`, `Ctrl+End`, `Ctrl`+arrows jump to the edge of data.
- **Format.** `Ctrl+B`, `Ctrl+I`, `Ctrl+U`, `Ctrl+5` (strike), number formats, colours, borders, alignment, wrap, merge. A row whose height was not set by hand grows to fit wrapped text and large fonts.
- **Data.** Fill handle and `Ctrl+D` / `Ctrl+R`, sort, filter, find and replace (`Ctrl+F`, `Ctrl+H`), links (`Ctrl+K`), conditional formats, validation.
- **Charts.** The chart button opens a dialog; with a block of cells selected it proposes the series. Click a chart to select it, drag to move, use the handles to resize, double-click to edit, `Delete` to remove.
- **Files.** Open `.xlsx` and `.csv`; save as `.xlsx` or CSV. Warnings about what a file had that the editor cannot hold are shown after opening.
- **History.** `Ctrl+Z`, `Ctrl+Y`. One user action is one step.

## Read-only

`readOnly` locks the model, not the view: a locked editor still scrolls, selects, copies, follows links and switches sheets. Edits attempted through the controller show a notice instead of failing silently.

## Sizing and performance

Only the visible cells are in the DOM, plus a margin, so the size of a sheet does not change the cost of drawing it. The formula engine recalculates only the cells that depend on a change.
