import { BUILTIN_FORMATS } from '../format/numfmt'
import { partsToSerial } from '../format/serial'
import { shiftFormula } from '../formula/refs'
import { MAX_COLS, MAX_ROWS, keyOf, normalise, parseCell, parseRange, rangeName } from '../model/ref'
import { parseLink, sqrefName, parseSqref } from '../model/rules'
import { mergeStyle } from '../model/style'
import {
  BORDER_LINES,
  ICON_SETS,
  SheetError,
  isErrorCode,
  type BorderJSON,
  type BorderLine,
  type CfRuleJSON,
  type IconSetName,
  type LinkJSON,
  type RuleOperator,
  type StyleJSON,
  type ValidationJSON,
} from '../model/types'
import { DEFAULT_COLUMN_WIDTH, DEFAULT_ROW_HEIGHT, Workbook, checkSheetName, type Cell, type Sheet } from '../model/workbook'
import { DEFAULT_THEME, indexedColor, tint } from './colors'
import { DEFAULT_ZIP_LIMITS, readZip, type ZipArchive, type ZipLimits } from './zip'
import { MAX_CHARTS } from '../model/chart'
import { chartId, checked, readAnchors, readChartXml } from './xlsx-chart'
import { attr, child, children, parseXml, parseXmlStream, type XmlNode } from './xml'

const MAX_CELLS = 5_000_000

export interface XlsxReadOptions {
  limits?: Partial<ZipLimits>
}

export interface XlsxReadResult {
  workbook: Workbook
  /** What the file had that the workbook cannot hold, and was left out. */
  warnings: string[]
}

interface Rel {
  id: string
  type: string
  target: string
  external: boolean
}

function resolvePath(base: string, target: string): string {
  if (target.startsWith('/')) return target.slice(1)
  const parts = base.split('/').slice(0, -1)
  for (const seg of target.split('/')) {
    if (seg === '..') parts.pop()
    else if (seg !== '.' && seg !== '') parts.push(seg)
  }
  return parts.join('/')
}

async function readRels(zip: ZipArchive, partPath: string): Promise<Rel[]> {
  const dir = partPath.split('/').slice(0, -1).join('/')
  const file = partPath.split('/').pop()!
  return parseRels(await zip.text((dir ? dir + '/' : '') + '_rels/' + file + '.rels'))
}

function parseRels(text: string | undefined): Rel[] {
  if (text === undefined) return []
  return children(parseXml(text), 'Relationship').map((r) => ({
    id: r.attrs.Id ?? '',
    type: r.attrs.Type ?? '',
    target: r.attrs.Target ?? '',
    external: r.attrs.TargetMode === 'External',
  }))
}

// ------------------------------------------------------------------ styles

interface Theme {
  colors: string[]
}

async function readTheme(zip: ZipArchive, rels: Rel[], workbookPath: string): Promise<Theme> {
  const rel = rels.find((r) => r.type.endsWith('/theme'))
  const colors = [...DEFAULT_THEME]
  if (!rel) return { colors }
  const text = await zip.text(resolvePath(workbookPath, rel.target))
  if (text === undefined) return { colors }
  const scheme = child(child(parseXml(text), 'themeElements'), 'clrScheme')
  if (!scheme) return { colors }
  const order = ['lt1', 'dk1', 'lt2', 'dk2', 'accent1', 'accent2', 'accent3', 'accent4', 'accent5', 'accent6', 'hlink', 'folHlink']
  order.forEach((name, i) => {
    const el = child(scheme, name)
    const c = el?.children[0]
    const hex = c?.name === 'sysClr' ? (c.attrs.lastClr ?? c.attrs.val) : c?.attrs.val
    if (hex && /^[0-9A-Fa-f]{6}$/.test(hex)) colors[i] = hex.toUpperCase()
  })
  return { colors }
}

class StyleReader {
  readonly xfs: StyleJSON[] = []
  readonly dxfs: StyleJSON[] = []
  private custom: string[] = []
  private formats = new Map<number, string>()
  private fonts: XmlNode[] = []

  constructor(
    xml: XmlNode | undefined,
    private readonly theme: Theme,
  ) {
    if (!xml) {
      this.xfs.push({})
      return
    }
    const indexed = child(child(xml, 'colors'), 'indexedColors')
    if (indexed) this.custom = children(indexed, 'rgbColor').map((c) => (c.attrs.rgb ?? '').slice(-6).toUpperCase())
    for (const f of children(child(xml, 'numFmts'), 'numFmt')) this.formats.set(Number(f.attrs.numFmtId), f.attrs.formatCode ?? '')
    this.fonts = children(child(xml, 'fonts'), 'font')
    const fills = children(child(xml, 'fills'), 'fill')
    const borders = children(child(xml, 'borders'), 'border')
    const base = this.font(this.fonts[0])
    for (const xf of children(child(xml, 'cellXfs'), 'xf')) {
      let st: StyleJSON = {}
      const font = this.font(this.fonts[Number(xf.attrs.fontId ?? 0)])
      st = mergeStyle(st, diffFont(font, base))
      st = mergeStyle(st, this.fill(fills[Number(xf.attrs.fillId ?? 0)], false))
      const b = this.border(borders[Number(xf.attrs.borderId ?? 0)])
      if (b) st = mergeStyle(st, { border: b })
      const fmt = this.format(Number(xf.attrs.numFmtId ?? 0))
      if (fmt) st.format = fmt
      const al = child(xf, 'alignment')
      if (al) st = mergeStyle(st, this.alignment(al))
      this.xfs.push(st)
    }
    if (this.xfs.length === 0) this.xfs.push({})
    for (const dxf of children(child(xml, 'dxfs'), 'dxf')) {
      let st: StyleJSON = {}
      const f = child(dxf, 'font')
      if (f) st = mergeStyle(st, this.font(f))
      const fill = child(dxf, 'fill')
      if (fill) st = mergeStyle(st, this.fill(fill, true))
      const b = this.border(child(dxf, 'border'))
      if (b) st = mergeStyle(st, { border: b })
      const nf = child(dxf, 'numFmt')
      if (nf && nf.attrs.formatCode) st.format = nf.attrs.formatCode
      this.dxfs.push(st)
    }
  }

  color(el: XmlNode | undefined): string | undefined {
    if (!el) return undefined
    const a = el.attrs
    let hex: string | undefined
    if (a.rgb) hex = a.rgb.slice(-6).toUpperCase()
    else if (a.theme !== undefined) hex = this.theme.colors[Number(a.theme)]
    else if (a.indexed !== undefined) hex = indexedColor(Number(a.indexed), this.custom)
    if (!hex || !/^[0-9A-F]{6}$/.test(hex)) return undefined
    return a.tint ? tint(hex, Number(a.tint)) : hex
  }

  private format(id: number): string | undefined {
    const code = this.formats.get(id) ?? BUILTIN_FORMATS[id]
    return code && code !== 'General' ? code : undefined
  }

  private font(f: XmlNode | undefined): StyleJSON {
    const st: StyleJSON = {}
    if (!f) return st
    const on = (n: string): boolean => {
      const e = child(f, n)
      return !!e && e.attrs.val !== '0' && e.attrs.val !== 'false'
    }
    if (on('b')) st.bold = true
    if (on('i')) st.italic = true
    if (on('strike')) st.strike = true
    const u = child(f, 'u')
    if (u && u.attrs.val !== 'none') st.underline = true
    const name = child(f, 'name')?.attrs.val
    if (name) st.font = name
    const sz = Number(child(f, 'sz')?.attrs.val)
    if (sz >= 1 && sz <= 409) st.size = sz
    const color = this.color(child(f, 'color'))
    if (color) st.color = color
    return st
  }

  private fill(f: XmlNode | undefined, dxf: boolean): StyleJSON {
    const p = child(f, 'patternFill')
    if (!p) return {}
    const type = p.attrs.patternType
    if (type === 'none' || type === 'gray125' || type === undefined) {
      if (!dxf || type !== undefined) return {}
    }
    const c = dxf && type === 'solid' ? (this.color(child(p, 'bgColor')) ?? this.color(child(p, 'fgColor'))) : (this.color(child(p, 'fgColor')) ?? (dxf ? this.color(child(p, 'bgColor')) : undefined))
    return c ? { background: c } : {}
  }

  private border(b: XmlNode | undefined): StyleJSON['border'] | undefined {
    if (!b) return undefined
    const out: NonNullable<StyleJSON['border']> = {}
    for (const side of ['top', 'right', 'bottom', 'left'] as const) {
      const e = child(b, side) ?? (side === 'left' ? child(b, 'start') : side === 'right' ? child(b, 'end') : undefined)
      const style = e?.attrs.style
      if (!e || !style) continue
      const line: BorderJSON = { style: toLine(style) }
      const c = this.color(child(e, 'color'))
      if (c && c !== '000000') line.color = c
      out[side] = line
    }
    return Object.keys(out).length ? out : undefined
  }

  private alignment(al: XmlNode): Partial<StyleJSON> {
    const out: Partial<StyleJSON> = {}
    const h = al.attrs.horizontal
    if (h === 'left' || h === 'right' || h === 'center' || h === 'justify') out.align = h
    else if (h === 'centerContinuous') out.align = 'center'
    else if (h === 'distributed') out.align = 'justify'
    const v = al.attrs.vertical
    if (v === 'top' || v === 'bottom') out.valign = v
    else if (v === 'center') out.valign = 'middle'
    if (al.attrs.wrapText === '1' || al.attrs.wrapText === 'true') out.wrap = true
    const indent = Number(al.attrs.indent)
    if (Number.isInteger(indent) && indent > 0 && indent <= 250) out.indent = indent
    const rot = Number(al.attrs.textRotation)
    if (Number.isInteger(rot) && rot > 0) {
      if (rot <= 90) out.rotate = rot
      else if (rot <= 180) out.rotate = 90 - rot
    }
    return out
  }
}

function toLine(style: string): BorderLine {
  if ((BORDER_LINES as readonly string[]).includes(style)) return style as BorderLine
  if (style === 'mediumDashed' || style === 'dashDot' || style === 'dashDotDot' || style === 'slantDashDot' || style === 'mediumDashDot' || style === 'mediumDashDotDot') return 'dashed'
  return 'thin'
}

function diffFont(font: StyleJSON, base: StyleJSON): StyleJSON {
  const out: StyleJSON = { ...font }
  if (out.font === base.font) delete out.font
  if (out.size === base.size) delete out.size
  if (out.color === base.color || out.color === '000000') delete out.color
  return out
}

// ------------------------------------------------------------------ sheets

const NEW_FUNCTION_PREFIX = /_xl(?:fn|ws|pm)\./g

function formulaText(t: string): string {
  return t.replace(NEW_FUNCTION_PREFIX, '')
}

function isoToSerial(text: string): number | undefined {
  const m = /^(\d{4})-(\d{2})-(\d{2})(?:T(\d{2}):(\d{2})(?::(\d{2}))?)?/.exec(text.trim())
  if (!m) return undefined
  return partsToSerial(Number(m[1]), Number(m[2]), Number(m[3]), Number(m[4] ?? 0), Number(m[5] ?? 0), Number(m[6] ?? 0), false)
}

function operatorOf(x: string | undefined): RuleOperator {
  const ops: RuleOperator[] = ['between', 'notBetween', 'equal', 'notEqual', 'lessThan', 'lessThanOrEqual', 'greaterThan', 'greaterThanOrEqual']
  return ops.find((o) => o === x) ?? 'between'
}

interface Context {
  wb: Workbook
  styles: StyleReader
  xfMap: Map<number, number>
  shared: string[]
  warnings: string[]
  budget: { cells: number }
}

function styleIndex(ctx: Context, xf: number): number {
  let i = ctx.xfMap.get(xf)
  if (i === undefined) {
    i = ctx.wb.styles.intern(ctx.styles.xfs[xf] ?? {})
    ctx.xfMap.set(xf, i)
  }
  return i
}

function readConditional(ctx: Context, node: XmlNode, out: CfRuleJSON[], prio: number[], sheetName: string): void {
  const sq = parseSqref(node.attrs.sqref ?? '')
  if (!sq) return
  const range = sqrefName(sq.map(normalise))
  for (const rule of children(node, 'cfRule')) {
    const type = rule.attrs.type
    const formulas = children(rule, 'formula').map((f) => formulaText(f.text))
    const dxf = rule.attrs.dxfId !== undefined ? ctx.styles.dxfs[Number(rule.attrs.dxfId)] : undefined
    let r: CfRuleJSON | undefined
    if (type === 'cellIs' && formulas[0] !== undefined) {
      const operator = operatorOf(rule.attrs.operator)
      r = { range, type: 'cell', operator, a: formulas[0] }
      if ((operator === 'between' || operator === 'notBetween') && formulas[1] !== undefined) r.b = formulas[1]
      else if (operator === 'between' || operator === 'notBetween') r = undefined
    } else if (type === 'expression' && formulas[0] !== undefined) r = { range, type: 'expression', formula: formulas[0] }
    else if (type === 'duplicateValues') r = { range, type: 'duplicates' }
    else if (type === 'uniqueValues') r = { range, type: 'unique' }
    else if (type === 'top10') {
      const rank = Number(rule.attrs.rank)
      if (Number.isInteger(rank) && rank >= 1 && rank <= 1000) {
        r = { range, type: rule.attrs.bottom === '1' ? 'bottom' : 'top', rank }
        if (rule.attrs.percent === '1') r.percent = true
      }
    } else if (type === 'aboveAverage') r = { range, type: rule.attrs.aboveAverage === '0' ? 'belowAverage' : 'aboveAverage' }
    else if (type === 'containsText' && rule.attrs.text) r = { range, type: 'text', text: rule.attrs.text }
    else if (type === 'containsBlanks') r = { range, type: 'blanks' }
    else if (type === 'containsErrors') r = { range, type: 'errors' }
    else if (type === 'colorScale') {
      const colors = children(child(rule, 'colorScale'), 'color').map((c) => ctx.styles.color(c))
      if ((colors.length === 2 || colors.length === 3) && colors.every((c) => c !== undefined)) r = { range, type: 'colorScale', colors: colors as string[] }
    } else if (type === 'dataBar') {
      const c = ctx.styles.color(child(child(rule, 'dataBar'), 'color'))
      r = { range, type: 'dataBar' }
      if (c) r.color = c
    } else if (type === 'iconSet') {
      const set = child(rule, 'iconSet')
      const name = set?.attrs.iconSet ?? '3TrafficLights1'
      if ((ICON_SETS as readonly string[]).includes(name)) {
        r = { range, type: 'iconSet', icons: name as IconSetName }
        if (set?.attrs.reverse === '1') r.reverse = true
      }
    }
    if (!r) {
      ctx.warnings.push(`${sheetName}: a conditional format of type "${type ?? '?'}" was left out`)
      continue
    }
    if (dxf && Object.keys(dxf).length) r.style = dxf
    if (rule.attrs.stopIfTrue === '1') r.stop = true
    out.push(r)
    prio.push(Number(rule.attrs.priority ?? 0))
  }
}

function readValidation(node: XmlNode, ctx: Context, sheetName: string): ValidationJSON | undefined {
  const sq = parseSqref(node.attrs.sqref ?? '')
  const typeMap: Record<string, ValidationJSON['type']> = { list: 'list', whole: 'whole', decimal: 'decimal', date: 'date', time: 'time', textLength: 'length', custom: 'custom' }
  const type = typeMap[node.attrs.type ?? '']
  if (!sq || !type) {
    if (node.attrs.type && node.attrs.type !== 'none') ctx.warnings.push(`${sheetName}: a validation of type "${node.attrs.type}" was left out`)
    return undefined
  }
  const f1 = child(node, 'formula1')?.text
  const f2 = child(node, 'formula2')?.text
  const out: ValidationJSON = { range: sqrefName(sq.map(normalise)), type }
  if (type === 'list') {
    if (f1 === undefined) return undefined
    const m = /^"(.*)"$/s.exec(f1.trim())
    if (m) out.items = m[1]!.replace(/""/g, '"').split(',')
    else out.source = formulaText(f1)
  } else if (type === 'custom') {
    if (f1 === undefined) return undefined
    out.a = formulaText(f1)
  } else {
    if (f1 === undefined) return undefined
    out.operator = operatorOf(node.attrs.operator)
    out.a = formulaText(f1)
    if (out.operator === 'between' || out.operator === 'notBetween') {
      if (f2 === undefined) return undefined
      out.b = formulaText(f2)
    }
  }
  if (node.attrs.allowBlank !== '1' && node.attrs.allowBlank !== 'true') out.allowBlank = false
  if (node.attrs.showDropDown === '1' || node.attrs.showDropDown === 'true') out.dropdown = false
  if (node.attrs.error || node.attrs.errorTitle) {
    out.error = { message: (node.attrs.error ?? '').slice(0, 255) }
    if (node.attrs.errorTitle) out.error.title = node.attrs.errorTitle.slice(0, 32)
    const s = node.attrs.errorStyle
    if (s === 'warning' || s === 'information') out.error.style = s
  }
  if (node.attrs.prompt || node.attrs.promptTitle) {
    out.prompt = { message: (node.attrs.prompt ?? '').slice(0, 255) }
    if (node.attrs.promptTitle) out.prompt.title = node.attrs.promptTitle.slice(0, 32)
  }
  return out
}

function readSheet(ctx: Context, sheet: Sheet, xml: string, rels: Rel[]): void {
  const stack: string[] = []
  let rowIndex = -1
  let colIndexNow = -1
  let cell: { ref: string | undefined; t: string; s: number; v: string; f: string | undefined; fAttrs: Record<string, string>; inline: string; hasF: boolean } | undefined
  const sharedMasters = new Map<string, { f: string; row: number; col: number }>()
  const tree: XmlNode[] = []
  const treeStack: XmlNode[] = []
  const capture = new Set(['cols', 'mergeCells', 'autoFilter', 'conditionalFormatting', 'dataValidations', 'hyperlinks', 'sheetViews', 'sheetPr'])
  const cfPriority: number[] = []
  const cf: CfRuleJSON[] = []

  parseXmlStream(xml, {
    open(name, attrs) {
      stack.push(name)
      if (treeStack.length === 0 && stack.length === 2 && capture.has(name)) {
        const n: XmlNode = { name, attrs, children: [], text: '' }
        tree.push(n)
        treeStack.push(n)
        return
      }
      if (treeStack.length > 0) {
        const n: XmlNode = { name, attrs, children: [], text: '' }
        treeStack[treeStack.length - 1]!.children.push(n)
        treeStack.push(n)
        return
      }
      if (name === 'row') {
        const r = attrs.r !== undefined ? Number(attrs.r) - 1 : rowIndex + 1
        rowIndex = r
        colIndexNow = -1
        if (!Number.isInteger(r) || r < 0 || r >= MAX_ROWS) throw new SheetError('A row number is out of range')
        const info: { h?: number; hidden?: boolean } = {}
        const ht = Number(attrs.ht)
        const custom = attrs.customHeight === '1' || attrs.customHeight === 'true'
        if (attrs.ht !== undefined && Number.isFinite(ht) && ht >= 0 && ht <= 409 && (custom || Math.abs(ht - DEFAULT_ROW_HEIGHT) > 0.01)) info.h = ht
        if (attrs.hidden === '1' || attrs.hidden === 'true') info.hidden = true
        if (Object.keys(info).length) sheet.rows.set(r, info)
      } else if (name === 'c' && stack[stack.length - 2] === 'row') {
        let col = colIndexNow + 1
        if (attrs.r) {
          const p = parseCell(attrs.r)
          if (!p) throw new SheetError(`"${attrs.r}" is not a cell address`)
          col = p.col
          rowIndex = p.row
        }
        colIndexNow = col
        cell = { ref: attrs.r, t: attrs.t ?? 'n', s: Number(attrs.s ?? 0), v: '', f: undefined, fAttrs: {}, inline: '', hasF: false }
      } else if (name === 'f' && cell) {
        cell.hasF = true
        cell.fAttrs = attrs
        cell.f = ''
      }
    },
    close(name) {
      if (treeStack.length > 0) {
        treeStack.pop()
        stack.pop()
        return
      }
      stack.pop()
      if (name !== 'c' || !cell) return
      const c = cell
      cell = undefined
      const col = colIndexNow
      const row = rowIndex
      if (++ctx.budget.cells > MAX_CELLS) throw new SheetError(`A workbook holds at most ${MAX_CELLS} cells`)
      const out: Cell = { s: styleIndex(ctx, c.s) }
      let formula: string | undefined
      if (c.hasF) {
        const shared = c.fAttrs.t === 'shared' ? c.fAttrs.si : undefined
        if (c.f) {
          formula = formulaText(c.f)
          if (shared !== undefined) sharedMasters.set(shared, { f: formula, row, col })
        } else if (shared !== undefined) {
          const m = sharedMasters.get(shared)
          if (m) formula = shiftFormula(m.f, row - m.row, col - m.col)
        }
        if (formula !== undefined) out.f = formula
      }
      const v = c.v
      switch (c.t) {
        case 's': {
          const s = ctx.shared[Number(v)]
          if (s !== undefined && v !== '') out.v = s
          break
        }
        case 'str':
          if (v !== '' || c.hasF) out.v = v
          break
        case 'inlineStr':
          out.v = c.inline
          break
        case 'b':
          if (v !== '') out.v = v === '1' || v === 'true'
          break
        case 'e':
          if (v !== '') {
            if (isErrorCode(v)) out.e = v
            else out.e = '#VALUE!'
          }
          break
        case 'd': {
          const n = isoToSerial(v)
          if (n !== undefined) out.v = n
          break
        }
        default: {
          if (v !== '') {
            const n = Number(v)
            if (Number.isFinite(n)) out.v = n
          }
        }
      }
      if (out.v === '' && out.f === undefined) delete out.v
      sheet.cells.set(keyOf(row, col), out)
    },
    text(t) {
      if (treeStack.length > 0) {
        treeStack[treeStack.length - 1]!.text += t
        return
      }
      if (!cell) return
      const top = stack[stack.length - 1]
      if (top === 'v') cell.v += t
      else if (top === 'f') cell.f = (cell.f ?? '') + t
      else if (top === 't' && stack.includes('is') && !stack.includes('rPh')) cell.inline += t
    },
  })

  for (const n of tree) {
    if (n.name === 'sheetPr') {
      const c = ctx.styles.color(child(n, 'tabColor'))
      if (c) sheet.tabColor = c
    } else if (n.name === 'sheetViews') {
      const view = child(n, 'sheetView')
      if (view?.attrs.showGridLines === '0' || view?.attrs.showGridLines === 'false') sheet.gridlines = false
      const pane = child(view, 'pane')
      if (pane && (pane.attrs.state === 'frozen' || pane.attrs.state === 'frozenSplit')) {
        const cols = Math.floor(Number(pane.attrs.xSplit ?? 0))
        const rows = Math.floor(Number(pane.attrs.ySplit ?? 0))
        sheet.freeze = { rows: rows > 0 && rows < MAX_ROWS ? rows : 0, cols: cols > 0 && cols < MAX_COLS ? cols : 0 }
      }
    } else if (n.name === 'cols') {
      for (const c of children(n, 'col')) {
        const min = Number(c.attrs.min)
        const max = Math.min(Number(c.attrs.max), MAX_COLS)
        if (!Number.isInteger(min) || !Number.isInteger(max) || min < 1 || max < min) continue
        const info: { w?: number; hidden?: boolean; s?: number } = {}
        const w = Number(c.attrs.width)
        const custom = c.attrs.customWidth === '1' || c.attrs.customWidth === 'true' || Math.abs(w - DEFAULT_COLUMN_WIDTH) > 0.01
        if (c.attrs.width !== undefined && Number.isFinite(w) && w >= 0 && w <= 255 && custom) info.w = w
        if (c.attrs.hidden === '1' || c.attrs.hidden === 'true') info.hidden = true
        if (c.attrs.style !== undefined) {
          const s = styleIndex(ctx, Number(c.attrs.style))
          if (s) info.s = s
        }
        if (Object.keys(info).length === 0) continue
        // A span such as 1 to 16384 is a way to say "every column"; the sparse model keeps only the columns that matter.
        const last = max - 1
        const limit = Math.min(last, min - 1 + 2000)
        for (let i = min - 1; i <= limit; i++) sheet.cols.set(i, { ...info })
      }
    } else if (n.name === 'mergeCells') {
      for (const m of children(n, 'mergeCell')) {
        const r = parseRange(m.attrs.ref ?? '')
        if (!r || (r.r1 === r.r2 && r.c1 === r.c2)) continue
        if (sheet.merges.some((e) => e.r1 <= r.r2 && r.r1 <= e.r2 && e.c1 <= r.c2 && r.c1 <= e.c2)) continue
        sheet.merges.push(r)
      }
    } else if (n.name === 'autoFilter') {
      const r = parseRange(n.attrs.ref ?? '')
      if (r) sheet.filter = r
    } else if (n.name === 'conditionalFormatting') readConditional(ctx, n, cf, cfPriority, sheet.name)
    else if (n.name === 'dataValidations') {
      for (const dv of children(n, 'dataValidation')) {
        const v = readValidation(dv, ctx, sheet.name)
        if (v) sheet.validations.push(v)
      }
    } else if (n.name === 'hyperlinks') {
      for (const h of children(n, 'hyperlink')) {
        const r = parseRange(h.attrs.ref ?? '')
        if (!r) continue
        const link: Record<string, string> = {}
        const id = attr(h.attrs, 'id')
        if (id) {
          const rel = rels.find((x) => x.id === id)
          if (rel?.external) link.url = rel.target
        }
        if (h.attrs.location) link.ref = h.attrs.location
        if (h.attrs.tooltip) link.tip = h.attrs.tooltip
        try {
          sheet.links.set(keyOf(r.r1, r.c1), parseLink(link, 'link') as LinkJSON)
        } catch {
          ctx.warnings.push(`${sheet.name}: the link in ${rangeName(r)} was left out`)
        }
      }
    }
  }
  const order = cf.map((_, i) => i).sort((a, b) => cfPriority[a]! - cfPriority[b]! || a - b)
  sheet.cf = order.map((i) => cf[i]!)
}

async function readDrawing(zip: ZipArchive, ctx: Context, sheet: Sheet, path: string): Promise<void> {
  const text = await zip.text(path)
  if (text === undefined) return
  const rels = await readRels(zip, path)
  for (const a of readAnchors(parseXml(text), sheet)) {
    const label = `${sheet.name}: a chart`
    const rel = rels.find((r) => r.id === a.rid && r.type.endsWith('/chart') && !r.external)
    const part = rel ? await zip.text(resolvePath(path, rel.target)) : undefined
    if (part === undefined) {
      ctx.warnings.push(`${label} points at a part that is not in the file and was left out`)
      continue
    }
    if (sheet.charts.length >= MAX_CHARTS) {
      ctx.warnings.push(`${sheet.name}: charts beyond the first ${MAX_CHARTS} were left out`)
      return
    }
    const { chart, why } = readChartXml(parseXml(part), chartId(a.name, sheet.charts), a.at, a.w, a.h)
    if (why) ctx.warnings.push(`${label} was ${chart ? 'changed' : 'left out'}: ${why}`)
    const ok = chart && checked(chart)
    if (ok) sheet.charts.push(ok)
    else if (chart) ctx.warnings.push(`${label} was left out: it did not pass the checks`)
  }
}

/**
 * Reads an .xlsx file into a workbook: values, formulas, styles, number
 * formats, merged cells, sizes, frozen panes, filters, conditional formats,
 * validations, links and charts (column, bar, line, area, pie, doughnut and
 * scatter). Images, comments and pivot tables are not read; the result names them in `warnings`.
 */
export async function readXlsx(input: Uint8Array | ArrayBuffer, options: XlsxReadOptions = {}): Promise<XlsxReadResult> {
  const zip = readZip(input, { ...DEFAULT_ZIP_LIMITS, ...options.limits })
  const warnings: string[] = []
  const rootRels = parseRels(await zip.text('_rels/.rels'))
  const officeRel = rootRels.find((r) => r.type.endsWith('/officeDocument'))
  const workbookPath = officeRel ? resolvePath('', officeRel.target) : 'xl/workbook.xml'
  const wbText = await zip.text(workbookPath)
  if (wbText === undefined) throw new SheetError('This is not an Excel workbook')
  const wbXml = parseXml(wbText)
  if (wbXml.name !== 'workbook') throw new SheetError('This is not an Excel workbook')
  const rels = await readRels(zip, workbookPath)

  const theme = await readTheme(zip, rels, workbookPath)
  const stylesRel = rels.find((r) => r.type.endsWith('/styles'))
  const stylesText = stylesRel ? await zip.text(resolvePath(workbookPath, stylesRel.target)) : undefined
  const styles = new StyleReader(stylesText === undefined ? undefined : parseXml(stylesText), theme)

  const shared: string[] = []
  const sstRel = rels.find((r) => r.type.endsWith('/sharedStrings'))
  const sstText = sstRel ? await zip.text(resolvePath(workbookPath, sstRel.target)) : undefined
  if (sstText !== undefined) {
    let cur = ''
    let inSi = false
    const st: string[] = []
    parseXmlStream(sstText, {
      open(name) {
        st.push(name)
        if (name === 'si') {
          inSi = true
          cur = ''
        }
      },
      close(name) {
        st.pop()
        if (name === 'si') {
          shared.push(cur)
          inSi = false
        }
      },
      text(t) {
        if (inSi && st[st.length - 1] === 't' && !st.includes('rPh')) cur += t
      },
    })
  }

  const wb = new Workbook()
  const pr = child(wbXml, 'workbookPr')
  if (pr && (pr.attrs.date1904 === '1' || pr.attrs.date1904 === 'true')) wb.date1904 = true
  const ctx: Context = { wb, styles, xfMap: new Map(), shared, warnings, budget: { cells: 0 } }

  const sheetNodes = children(child(wbXml, 'sheets'), 'sheet')
  if (sheetNodes.length === 0) throw new SheetError('The workbook has no sheets')
  const sheetNames: string[] = []
  for (const sn of sheetNodes) {
    const rid = attr(sn.attrs, 'id')
    const rel = rels.find((r) => r.id === rid)
    let name = (sn.attrs.name ?? '').replace(/[[\]:*?/\\]/g, '_').replace(/^'+|'+$/g, '')
    if (name === '') name = 'Sheet' + (sheetNames.length + 1)
    name = name.slice(0, 31)
    let unique = name
    for (let k = 2; sheetNames.some((n) => n.toLowerCase() === unique.toLowerCase()); k++) unique = name.slice(0, 31 - String(k).length - 1) + '_' + k
    checkSheetName(unique, sheetNames)
    sheetNames.push(unique)
    const sheet = wb.addSheet(unique)
    if (sn.attrs.state === 'hidden' || sn.attrs.state === 'veryHidden') sheet.hidden = true
    if (!rel || !rel.type.endsWith('/worksheet')) {
      warnings.push(`"${unique}" is not a worksheet and was left empty`)
      continue
    }
    const path = resolvePath(workbookPath, rel.target)
    const xml = await zip.text(path)
    if (xml === undefined) throw new SheetError(`The workbook points at "${path}", which is not in the file`)
    const sheetRels = await readRels(zip, path)
    readSheet(ctx, sheet, xml, sheetRels)
    for (const rel of sheetRels.filter((r) => r.type.endsWith('/drawing') && !r.external)) await readDrawing(zip, ctx, sheet, resolvePath(path, rel.target))
  }
  if (wb.sheets.every((s) => s.hidden)) wb.sheets[0]!.hidden = false

  for (const dn of children(child(wbXml, 'definedNames'), 'definedName')) {
    const name = dn.attrs.name ?? ''
    if (name.startsWith('_xlnm.') || dn.attrs.hidden === '1') continue
    if (!/^[A-Za-z_\\][A-Za-z0-9_.]*$/.test(name) || parseCell(name)) continue
    const ref = formulaText(dn.text.trim())
    if (ref === '') continue
    const entry: { name: string; ref: string; sheet?: string } = { name, ref }
    if (dn.attrs.localSheetId !== undefined) {
      const local = sheetNames[Number(dn.attrs.localSheetId)]
      if (local) entry.sheet = local
    }
    wb.names.push(entry)
  }

  const names = zip.names
  for (const n of names.filter((x) => /^xl\/drawings\/drawing[^/]*\.xml$/i.test(x))) {
    if (/<(?:\w+:)?pic[\s>]/.test((await zip.text(n)) ?? '')) {
      warnings.push('Images were not read')
      break
    }
  }
  if (names.some((n) => /^xl\/comments|threadedComments/i.test(n))) warnings.push('Comments were not read')
  if (names.some((n) => /^xl\/pivot/i.test(n))) warnings.push('Pivot tables were not read')
  if (names.some((n) => /vbaProject/i.test(n))) warnings.push('Macros were not read')
  const core = await zip.text('docProps/core.xml')
  if (core !== undefined) {
    const c = parseXml(core)
    const title = child(c, 'title')?.text
    const creator = child(c, 'creator')?.text
    if (title) wb.props.title = title
    if (creator) wb.props.creator = creator
  }
  return { workbook: wb, warnings }
}
