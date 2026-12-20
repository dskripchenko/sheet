import { MAX_COLS, MAX_ROWS } from '../model/ref'
import { DEFAULT_COLUMN_WIDTH, DEFAULT_ROW_HEIGHT, type Sheet } from '../model/workbook'

/** Pixels to a character of column width, the unit files use. */
export const PX_PER_CHAR = 7
/** Pixels to a point of row height, at 96 dpi. */
export const PX_PER_POINT = 96 / 72

export interface LayoutOptions {
  /** Rows and columns to show beyond the last one with content. */
  padRows?: number
  padCols?: number
  /** At least this many rows and columns exist on screen. */
  minRows?: number
  minCols?: number
  /** Heights in pixels that rows without a set height need for their content. */
  fit?: (sheet: Sheet) => ReadonlyMap<number, number>
}

export interface Span {
  /** The first and last index, inclusive. */
  from: number
  to: number
}

function widthPx(sheet: Sheet, col: number): number {
  const info = sheet.cols.get(col)
  if (info?.hidden) return 0
  return Math.max(0, Math.round((info?.w ?? DEFAULT_COLUMN_WIDTH) * PX_PER_CHAR))
}

function heightPx(sheet: Sheet, row: number, fit: ReadonlyMap<number, number> | undefined): number {
  const info = sheet.rows.get(row)
  if (info?.hidden) return 0
  if (info?.h !== undefined) return Math.max(0, Math.round(info.h * PX_PER_POINT))
  return Math.max(Math.round(DEFAULT_ROW_HEIGHT * PX_PER_POINT), fit?.get(row) ?? 0)
}

/**
 * Where the rows and columns of a sheet sit on screen: offsets, hit testing
 * and which of them a scroll position shows. Hidden rows and columns take no
 * room. It is rebuilt by calling {@link refresh} after sizes or content change.
 */
export class GridLayout {
  rows = 0
  cols = 0
  private colStart = new Float64Array(1)
  private rowStart = new Float64Array(1)
  /** Extra rows and columns the person scrolled into beyond the content. */
  growRows = 0
  growCols = 0
  /** Rows whose height follows their content, and how tall that is. */
  fitted: ReadonlyMap<number, number> | undefined

  constructor(
    readonly sheet: Sheet,
    private readonly options: LayoutOptions = {},
  ) {
    this.refresh()
  }

  refresh(): void {
    const used = this.sheet.extent()
    const o = this.options
    let lastRow = Math.max(used ? used.r2 + 1 : 0, this.sheet.freeze.rows)
    let lastCol = Math.max(used ? used.c2 + 1 : 0, this.sheet.freeze.cols)
    for (const r of this.sheet.rows.keys()) lastRow = Math.max(lastRow, r + 1)
    for (const c of this.sheet.cols.keys()) lastCol = Math.max(lastCol, c + 1)
    for (const m of this.sheet.merges) {
      lastRow = Math.max(lastRow, m.r2 + 1)
      lastCol = Math.max(lastCol, m.c2 + 1)
    }
    this.rows = Math.min(MAX_ROWS, Math.max(o.minRows ?? 100, lastRow + (o.padRows ?? 30)) + this.growRows)
    this.cols = Math.min(MAX_COLS, Math.max(o.minCols ?? 26, lastCol + (o.padCols ?? 5)) + this.growCols)
    this.colStart = new Float64Array(this.cols + 1)
    this.rowStart = new Float64Array(this.rows + 1)
    for (let c = 0; c < this.cols; c++) this.colStart[c + 1] = this.colStart[c]! + widthPx(this.sheet, c)
    this.fitted = this.options.fit?.(this.sheet)
    for (let r = 0; r < this.rows; r++) this.rowStart[r + 1] = this.rowStart[r]! + heightPx(this.sheet, r, this.fitted)
  }

  /** Adds room past the end after the person scrolled there. Returns whether anything was added. */
  grow(rows: number, cols: number): boolean {
    const before = this.rows + this.cols
    this.growRows += rows
    this.growCols += cols
    this.refresh()
    return this.rows + this.cols !== before
  }

  get width(): number {
    return this.colStart[this.cols]!
  }

  get height(): number {
    return this.rowStart[this.rows]!
  }

  colX(c: number): number {
    return this.colStart[Math.min(Math.max(c, 0), this.cols)]!
  }

  rowY(r: number): number {
    return this.rowStart[Math.min(Math.max(r, 0), this.rows)]!
  }

  colWidth(c: number): number {
    return c < 0 || c >= this.cols ? 0 : this.colStart[c + 1]! - this.colStart[c]!
  }

  rowHeight(r: number): number {
    return r < 0 || r >= this.rows ? 0 : this.rowStart[r + 1]! - this.rowStart[r]!
  }

  /** The column at pixel `x` from the left of the sheet; the nearest visible one at the ends. */
  colAt(x: number): number {
    return GridLayout.search(this.colStart, this.cols, x)
  }

  rowAt(y: number): number {
    return GridLayout.search(this.rowStart, this.rows, y)
  }

  private static search(starts: Float64Array, n: number, v: number): number {
    if (v <= 0) return 0
    if (v >= starts[n]!) return n - 1
    let lo = 0
    let hi = n - 1
    while (lo < hi) {
      const mid = (lo + hi + 1) >> 1
      if (starts[mid]! <= v) lo = mid
      else hi = mid - 1
    }
    return lo
  }

  /** The columns that show between two pixel offsets, hidden ones left out. */
  colSpan(x1: number, x2: number): Span {
    return { from: this.colAt(x1), to: this.colAt(x2) }
  }

  rowSpan(y1: number, y2: number): Span {
    return { from: this.rowAt(y1), to: this.rowAt(y2) }
  }

  /** The nearest column that is not hidden, searching toward `dir` first. */
  visibleCol(c: number, dir: 1 | -1 = 1): number {
    let i = Math.min(Math.max(c, 0), this.cols - 1)
    while (i >= 0 && i < this.cols && this.colWidth(i) === 0) i += dir
    if (i < 0 || i >= this.cols) {
      i = Math.min(Math.max(c, 0), this.cols - 1)
      while (i >= 0 && i < this.cols && this.colWidth(i) === 0) i -= dir
    }
    return Math.min(Math.max(i, 0), this.cols - 1)
  }

  visibleRow(r: number, dir: 1 | -1 = 1): number {
    let i = Math.min(Math.max(r, 0), this.rows - 1)
    while (i >= 0 && i < this.rows && this.rowHeight(i) === 0) i += dir
    if (i < 0 || i >= this.rows) {
      i = Math.min(Math.max(r, 0), this.rows - 1)
      while (i >= 0 && i < this.rows && this.rowHeight(i) === 0) i -= dir
    }
    return Math.min(Math.max(i, 0), this.rows - 1)
  }
}
