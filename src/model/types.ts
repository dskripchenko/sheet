/**
 * The workbook as JSON. This is the one interchange shape of the project: the
 * widget keeps it, saves it, and exchanges it with the server; `php-excel`
 * reads and writes the same fields.
 *
 * Cells are sparse and addressed by A1 name. Formulas are stored without the
 * leading "=", next to the value they last produced.
 */

export type ErrorCode = '#DIV/0!' | '#N/A' | '#NAME?' | '#NULL!' | '#NUM!' | '#REF!' | '#VALUE!'

export const ERROR_CODES: readonly ErrorCode[] = ['#DIV/0!', '#N/A', '#NAME?', '#NULL!', '#NUM!', '#REF!', '#VALUE!']

export function isErrorCode(x: unknown): x is ErrorCode {
  return typeof x === 'string' && (ERROR_CODES as readonly string[]).includes(x)
}

export type BorderLine = 'thin' | 'medium' | 'thick' | 'dashed' | 'dotted' | 'double' | 'hair'

export const BORDER_LINES: readonly BorderLine[] = ['thin', 'medium', 'thick', 'dashed', 'dotted', 'double', 'hair']

export interface BorderJSON {
  style: BorderLine
  /** "RRGGBB". */
  color?: string
}

export type HAlign = 'left' | 'center' | 'right' | 'justify'
export type VAlign = 'top' | 'middle' | 'bottom'

export interface StyleJSON {
  bold?: boolean
  italic?: boolean
  underline?: boolean
  strike?: boolean
  font?: string
  /** Points. */
  size?: number
  /** "RRGGBB". */
  color?: string
  /** "RRGGBB". */
  background?: string
  border?: { top?: BorderJSON; right?: BorderJSON; bottom?: BorderJSON; left?: BorderJSON }
  align?: HAlign
  valign?: VAlign
  wrap?: boolean
  indent?: number
  /** Degrees, -90 to 90. */
  rotate?: number
  /** An Excel number format code. */
  format?: string
}

export interface CellJSON {
  /** The value; for a formula, the value it last produced. */
  v?: number | string | boolean
  /** A formula, without the leading "=". */
  f?: string
  /** An error value; then there is no `v`. */
  e?: ErrorCode
  /** An index into `WorkbookJSON.styles`. */
  s?: number
}

export interface ColumnJSON {
  /** Width in characters of the default font. */
  w?: number
  hidden?: boolean
  /** Style index for cells without a style of their own. */
  s?: number
}

export interface RowJSON {
  /** Height in points. */
  h?: number
  hidden?: boolean
}

export type RuleOperator = 'between' | 'notBetween' | 'equal' | 'notEqual' | 'lessThan' | 'lessThanOrEqual' | 'greaterThan' | 'greaterThanOrEqual'

export const RULE_OPERATORS: readonly RuleOperator[] = ['between', 'notBetween', 'equal', 'notEqual', 'lessThan', 'lessThanOrEqual', 'greaterThan', 'greaterThanOrEqual']

export type IconSetName = '3Arrows' | '3ArrowsGray' | '3Flags' | '3TrafficLights1' | '3Signs' | '3Symbols' | '4Arrows' | '4Rating' | '5Arrows' | '5Rating' | '5Quarters'

export const ICON_SETS: readonly IconSetName[] = ['3Arrows', '3ArrowsGray', '3Flags', '3TrafficLights1', '3Signs', '3Symbols', '4Arrows', '4Rating', '5Arrows', '5Rating', '5Quarters']

export type CfType = 'cell' | 'expression' | 'duplicates' | 'unique' | 'top' | 'bottom' | 'aboveAverage' | 'belowAverage' | 'text' | 'blanks' | 'errors' | 'colorScale' | 'dataBar' | 'iconSet'

/**
 * A conditional format. Operands are formula text without the "=": a number,
 * a quoted string, or a reference. Rules earlier in the list win.
 */
export interface CfRuleJSON {
  /** One or more ranges, separated by spaces. */
  range: string
  type: CfType
  /** For `cell`. */
  operator?: RuleOperator
  a?: string
  b?: string
  /** For `expression`: written for the top left cell of the range. */
  formula?: string
  /** For `text`: cells that contain it. */
  text?: string
  /** For `top` and `bottom`. */
  rank?: number
  percent?: boolean
  /** What matching cells look like: font, fill and border fields of a style. */
  style?: StyleJSON
  /** For `colorScale`: two or three colours, low to high. */
  colors?: string[]
  /** For `dataBar`. */
  color?: string
  /** For `iconSet`. */
  icons?: IconSetName
  reverse?: boolean
  /** Stop checking later rules when this one matches. */
  stop?: boolean
}

export type ValidationType = 'list' | 'whole' | 'decimal' | 'date' | 'time' | 'length' | 'custom'

export const VALIDATION_TYPES: readonly ValidationType[] = ['list', 'whole', 'decimal', 'date', 'time', 'length', 'custom']

export interface ValidationJSON {
  range: string
  type: ValidationType
  operator?: RuleOperator
  a?: string
  b?: string
  /** For `list`: the items, when written out. */
  items?: string[]
  /** For `list`: a range the items are taken from, such as "Sheet2!A1:A9". */
  source?: string
  /** Blank cells pass. Defaults to true. */
  allowBlank?: boolean
  /** Show the list as a drop-down. Defaults to true. */
  dropdown?: boolean
  error?: { title?: string; message: string; style?: 'stop' | 'warning' | 'information' }
  prompt?: { title?: string; message: string }
}

export interface LinkJSON {
  /** An address outside the workbook. */
  url?: string
  /** A place in the workbook, such as "Sheet2!A1". */
  ref?: string
  tip?: string
}

export type ChartType = 'column' | 'bar' | 'line' | 'area' | 'pie' | 'doughnut' | 'scatter'

export const CHART_TYPES: readonly ChartType[] = ['column', 'bar', 'line', 'area', 'pie', 'doughnut', 'scatter']

export interface ChartSeriesJSON {
  /** The name, as text. */
  name?: string
  /** Or a cell the name is read from, such as "Sheet1!$B$1". It wins over `name`. */
  nameRef?: string
  /** The numbers to plot, such as "Sheet1!$B$2:$B$10". */
  values: string
  /** The labels along the axis (for a scatter chart, the X values). */
  categories?: string
  /** "RRGGBB"; a palette colour is used when absent. */
  color?: string
}

/**
 * A chart on a sheet. It holds references, not numbers: it redraws when the
 * cells change.
 */
export interface ChartJSON {
  /** Identifies the chart on its sheet. */
  id: string
  type: ChartType
  title?: string
  series: ChartSeriesJSON[]
  /** The cell its top left corner is in, and the offset from that cell's corner in pixels. */
  at: { row: number; col: number; dx?: number; dy?: number }
  /** Size in pixels. */
  w: number
  h: number
  /** Columns, bars and areas pile up instead of standing side by side. */
  stacked?: boolean
  /** Where the legend goes; `right` when absent. */
  legend?: 'right' | 'bottom' | 'top' | 'none'
  /** Lines curve between points. */
  smooth?: boolean
  xTitle?: string
  yTitle?: string
}
export interface SheetJSON {
  name: string
  cells?: Record<string, CellJSON>
  /** Keyed by column letters. */
  cols?: Record<string, ColumnJSON>
  /** Keyed by one-based row number. */
  rows?: Record<string, RowJSON>
  merges?: string[]
  cf?: CfRuleJSON[]
  validations?: ValidationJSON[]
  /** Hyperlinks, keyed by cell. */
  links?: Record<string, LinkJSON>
  charts?: ChartJSON[]
  freeze?: { rows?: number; cols?: number }
  /** The range an auto filter covers, header row included. */
  filter?: string
  hidden?: boolean
  gridlines?: boolean
  tabColor?: string
}

export interface DefinedNameJSON {
  name: string
  /** A reference such as "Sheet1!$A$1:$B$2", or a constant. */
  ref: string
  /** The name of the sheet it is local to. */
  sheet?: string
}

export interface WorkbookJSON {
  version: 1
  sheets: SheetJSON[]
  /** Distinct styles; `CellJSON.s` indexes here. Index 0 is the default style. */
  styles?: StyleJSON[]
  names?: DefinedNameJSON[]
  /** Dates are counted from 1904 instead of 1900. */
  date1904?: boolean
  props?: { title?: string; creator?: string }
}

/** The error the model raises for a document it cannot accept. */
export class SheetError extends Error {
  constructor(message: string) {
    super(message)
    this.name = 'SheetError'
  }
}
