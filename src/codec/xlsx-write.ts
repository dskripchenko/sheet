import { BUILTIN_FORMATS } from '../format/numfmt'
import { mapNodes, printFormula } from '../formula/ast'
import { parseFormula } from '../formula/parse'
import { colName, posOfKey, rangeName, type Range } from '../model/ref'
import { parseSqref } from '../model/rules'
import type { CfRuleJSON, ColumnJSON, StyleJSON, ValidationJSON } from '../model/types'
import { DEFAULT_COLUMN_WIDTH, DEFAULT_ROW_HEIGHT, type Sheet, type Workbook } from '../model/workbook'
import type { Engine } from '../formula/engine'
import { drawingFor } from './xlsx-chart'
import { escapeXml } from './xml'
import { writeZip, type ZipEntry } from './zip'

const XLFN = new Set(['CONCAT', 'DAYS', 'IFNA', 'IFS', 'MAXIFS', 'MINIFS', 'NUMBERVALUE', 'SWITCH', 'TEXTJOIN', 'UNICHAR', 'UNICODE', 'XLOOKUP', 'XMATCH', 'XOR', 'STDEV.P', 'STDEV.S', 'VAR.P', 'VAR.S'])

const NS_MAIN = 'http://schemas.openxmlformats.org/spreadsheetml/2006/main'
const NS_REL = 'http://schemas.openxmlformats.org/officeDocument/2006/relationships'
const NS_PKG_REL = 'http://schemas.openxmlformats.org/package/2006/relationships'
const HEADER = '<?xml version="1.0" encoding="UTF-8" standalone="yes"?>\n'

export interface XlsxWriteOptions {
  /** The creation time to record, in milliseconds since 1970. Fix it to get the same bytes every time. */
  timestamp?: number
}

function formulaOut(f: string): string {
  let ast
  try {
    ast = parseFormula(f)
  } catch {
    return f
  }
  let changed = false
  const out = mapNodes(ast, (n) => {
    if (n.k === 'call' && XLFN.has(n.name.toUpperCase())) {
      changed = true
      return { ...n, name: '_xlfn.' + n.name.toUpperCase() }
    }
    return n
  })
  return changed ? printFormula(out) : f
}

const rgb = (c: string): string => `<color rgb="FF${c}"/>`

// ------------------------------------------------------------------ styles

class StylesOut {
  private fonts: string[] = []
  private fontIndex = new Map<string, number>()
  private fills: string[] = ['<fill><patternFill patternType="none"/></fill>', '<fill><patternFill patternType="gray125"/></fill>']
  private fillIndex = new Map<string, number>()
  private borders: string[] = ['<border><left/><right/><top/><bottom/><diagonal/></border>']
  private borderIndex = new Map<string, number>()
  private formats = new Map<string, number>()
  private builtin = new Map<string, number>()
  private dxfs: string[] = []
  private dxfIndex = new Map<string, number>()

  constructor() {
    for (const [id, code] of Object.entries(BUILTIN_FORMATS)) this.builtin.set(code, Number(id))
    this.font({})
  }

  private font(s: StyleJSON): number {
    const x =
      '<font>' +
      (s.bold ? '<b/>' : '') +
      (s.italic ? '<i/>' : '') +
      (s.strike ? '<strike/>' : '') +
      (s.underline ? '<u/>' : '') +
      `<sz val="${s.size ?? 11}"/>` +
      (s.color ? rgb(s.color) : '<color theme="1"/>') +
      `<name val="${escapeXml(s.font ?? 'Calibri')}"/><family val="2"/>` +
      '</font>'
    let i = this.fontIndex.get(x)
    if (i === undefined) {
      i = this.fonts.length
      this.fonts.push(x)
      this.fontIndex.set(x, i)
    }
    return i
  }

  private fill(color: string | undefined): number {
    if (!color) return 0
    const x = `<fill><patternFill patternType="solid"><fgColor rgb="FF${color}"/><bgColor indexed="64"/></patternFill></fill>`
    let i = this.fillIndex.get(x)
    if (i === undefined) {
      i = this.fills.length
      this.fills.push(x)
      this.fillIndex.set(x, i)
    }
    return i
  }

  private borderXml(b: NonNullable<StyleJSON['border']>, order: readonly ('left' | 'right' | 'top' | 'bottom')[]): string {
    return order
      .map((side) => {
        const e = b[side]
        return e ? `<${side} style="${e.style}">${e.color ? rgb(e.color) : '<color auto="1"/>'}</${side}>` : `<${side}/>`
      })
      .join('')
  }

  private border(b: StyleJSON['border']): number {
    if (!b) return 0
    const x = `<border>${this.borderXml(b, ['left', 'right', 'top', 'bottom'])}<diagonal/></border>`
    let i = this.borderIndex.get(x)
    if (i === undefined) {
      i = this.borders.length
      this.borders.push(x)
      this.borderIndex.set(x, i)
    }
    return i
  }

  private format(code: string | undefined): number {
    if (!code || code === 'General') return 0
    const b = this.builtin.get(code)
    if (b !== undefined) return b
    let i = this.formats.get(code)
    if (i === undefined) {
      i = 164 + this.formats.size
      this.formats.set(code, i)
    }
    return i
  }

  xf(s: StyleJSON): string {
    const numFmt = this.format(s.format)
    const font = this.font({ bold: s.bold, italic: s.italic, strike: s.strike, underline: s.underline, size: s.size, color: s.color, font: s.font })
    const fill = this.fill(s.background)
    const border = this.border(s.border)
    const al: string[] = []
    if (s.align) al.push(`horizontal="${s.align}"`)
    if (s.valign) al.push(`vertical="${s.valign === 'middle' ? 'center' : s.valign}"`)
    if (s.wrap) al.push('wrapText="1"')
    if (s.indent) al.push(`indent="${s.indent}"`)
    if (s.rotate) al.push(`textRotation="${s.rotate > 0 ? s.rotate : 90 - s.rotate}"`)
    const apply = (numFmt ? ' applyNumberFormat="1"' : '') + (font ? ' applyFont="1"' : '') + (fill ? ' applyFill="1"' : '') + (border ? ' applyBorder="1"' : '') + (al.length ? ' applyAlignment="1"' : '')
    return `<xf numFmtId="${numFmt}" fontId="${font}" fillId="${fill}" borderId="${border}" xfId="0"${apply}${al.length ? `><alignment ${al.join(' ')}/></xf>` : '/>'}`
  }

  dxf(s: StyleJSON): number {
    const font =
      s.bold || s.italic || s.strike || s.underline || s.color
        ? '<font>' + (s.bold ? '<b/>' : '') + (s.italic ? '<i/>' : '') + (s.strike ? '<strike/>' : '') + (s.underline ? '<u/>' : '') + (s.color ? rgb(s.color) : '') + '</font>'
        : ''
    let numFmt = ''
    if (s.format && s.format !== 'General') numFmt = `<numFmt numFmtId="${this.format(s.format) || 164}" formatCode="${escapeXml(s.format)}"/>`
    const fill = s.background ? `<fill><patternFill patternType="solid"><fgColor rgb="FF${s.background}"/><bgColor rgb="FF${s.background}"/></patternFill></fill>` : ''
    const border = s.border ? `<border>${this.borderXml(s.border, ['left', 'right', 'top', 'bottom'])}</border>` : ''
    const x = `<dxf>${font}${numFmt}${fill}${border}</dxf>`
    let i = this.dxfIndex.get(x)
    if (i === undefined) {
      i = this.dxfs.length
      this.dxfs.push(x)
      this.dxfIndex.set(x, i)
    }
    return i
  }

  xml(xfs: string[]): string {
    const custom = [...this.formats].map(([code, id]) => `<numFmt numFmtId="${id}" formatCode="${escapeXml(code)}"/>`).join('')
    return (
      HEADER +
      `<styleSheet xmlns="${NS_MAIN}">` +
      (custom ? `<numFmts count="${this.formats.size}">${custom}</numFmts>` : '') +
      `<fonts count="${this.fonts.length}">${this.fonts.join('')}</fonts>` +
      `<fills count="${this.fills.length}">${this.fills.join('')}</fills>` +
      `<borders count="${this.borders.length}">${this.borders.join('')}</borders>` +
      '<cellStyleXfs count="1"><xf numFmtId="0" fontId="0" fillId="0" borderId="0"/></cellStyleXfs>' +
      `<cellXfs count="${xfs.length}">${xfs.join('')}</cellXfs>` +
      '<cellStyles count="1"><cellStyle name="Normal" xfId="0" builtinId="0"/></cellStyles>' +
      `<dxfs count="${this.dxfs.length}">${this.dxfs.join('')}</dxfs>` +
      '</styleSheet>'
    )
  }
}

// ------------------------------------------------------------------ sheets

class Strings {
  readonly list: string[] = []
  private readonly index = new Map<string, number>()
  total = 0

  id(s: string): number {
    this.total++
    let i = this.index.get(s)
    if (i === undefined) {
      i = this.list.length
      this.list.push(s)
      this.index.set(s, i)
    }
    return i
  }

  xml(): string {
    const items = this.list.map((s) => `<si><t${/^\s|\s$|[\r\n]/.test(s) ? ' xml:space="preserve"' : ''}>${escapeXml(s)}</t></si>`).join('')
    return HEADER + `<sst xmlns="${NS_MAIN}" count="${this.total}" uniqueCount="${this.list.length}">${items}</sst>`
  }
}

function num(v: number): string {
  return String(v)
}

function cfXml(rule: CfRuleJSON, priority: number, dxf: (s: StyleJSON) => number): string {
  const ranges = parseSqref(rule.range) ?? []
  const tl = ranges[0] ? colName(ranges[0].c1) + (ranges[0].r1 + 1) : 'A1'
  const attrs = ` priority="${priority}"${rule.stop ? ' stopIfTrue="1"' : ''}`
  const style = rule.style && Object.keys(rule.style).length ? ` dxfId="${dxf(rule.style)}"` : ''
  const f = (x: string): string => `<formula>${escapeXml(x)}</formula>`
  let inner = ''
  let type: string
  let extra = ''
  switch (rule.type) {
    case 'cell':
      type = 'cellIs'
      extra = ` operator="${rule.operator}"`
      inner = f(rule.a ?? '0') + (rule.b !== undefined ? f(rule.b) : '')
      break
    case 'expression':
      type = 'expression'
      inner = f(rule.formula ?? 'FALSE')
      break
    case 'duplicates':
      type = 'duplicateValues'
      break
    case 'unique':
      type = 'uniqueValues'
      break
    case 'top':
    case 'bottom':
      type = 'top10'
      extra = ` rank="${rule.rank}"${rule.percent ? ' percent="1"' : ''}${rule.type === 'bottom' ? ' bottom="1"' : ''}`
      break
    case 'aboveAverage':
      type = 'aboveAverage'
      break
    case 'belowAverage':
      type = 'aboveAverage'
      extra = ' aboveAverage="0"'
      break
    case 'text':
      type = 'containsText'
      extra = ` operator="containsText" text="${escapeXml(rule.text ?? '')}"`
      inner = f(`NOT(ISERROR(SEARCH("${(rule.text ?? '').replace(/"/g, '""')}",${tl})))`)
      break
    case 'blanks':
      type = 'containsBlanks'
      inner = f(`LEN(TRIM(${tl}))=0`)
      break
    case 'errors':
      type = 'containsErrors'
      inner = f(`ISERROR(${tl})`)
      break
    case 'colorScale': {
      type = 'colorScale'
      const colors = rule.colors ?? ['F8696B', '63BE7B']
      const three = colors.length === 3
      inner = `<colorScale><cfvo type="min"/>${three ? '<cfvo type="percentile" val="50"/>' : ''}<cfvo type="max"/>${colors.map(rgb).join('')}</colorScale>`
      break
    }
    case 'dataBar':
      type = 'dataBar'
      inner = `<dataBar><cfvo type="min"/><cfvo type="max"/>${rgb(rule.color ?? '638EC6')}</dataBar>`
      break
    case 'iconSet': {
      type = 'iconSet'
      const name = rule.icons ?? '3TrafficLights1'
      const n = Number(name[0])
      let cfvo = ''
      for (let i = 0; i < n; i++) cfvo += `<cfvo type="percent" val="${Math.floor((100 * i) / n)}"/>`
      inner = `<iconSet iconSet="${name}"${rule.reverse ? ' reverse="1"' : ''}>${cfvo}</iconSet>`
      break
    }
  }
  return `<cfRule type="${type}"${rule.type === 'colorScale' || rule.type === 'dataBar' || rule.type === 'iconSet' ? '' : style}${attrs}${extra}>${inner}</cfRule>`
}

function validationXml(v: ValidationJSON): string {
  const typeName = v.type === 'length' ? 'textLength' : v.type
  let a = ` type="${typeName}"`
  if (v.error?.style && v.error.style !== 'stop') a += ` errorStyle="${v.error.style}"`
  if (v.operator && v.operator !== 'between') a += ` operator="${v.operator}"`
  if (v.allowBlank !== false) a += ' allowBlank="1"'
  if (v.type === 'list' && v.dropdown === false) a += ' showDropDown="1"'
  a += ` showInputMessage="${v.prompt ? 1 : 0}" showErrorMessage="1"`
  if (v.error) a += ` errorTitle="${escapeXml(v.error.title ?? '')}" error="${escapeXml(v.error.message)}"`
  if (v.prompt) a += ` promptTitle="${escapeXml(v.prompt.title ?? '')}" prompt="${escapeXml(v.prompt.message)}"`
  let f1: string
  if (v.type === 'list') f1 = v.items ? '"' + v.items.join(',').replace(/"/g, '""') + '"' : (v.source ?? '')
  else f1 = v.a ?? ''
  return `<dataValidation${a} sqref="${v.range}"><formula1>${escapeXml(f1)}</formula1>${v.b !== undefined ? `<formula2>${escapeXml(v.b)}</formula2>` : ''}</dataValidation>`
}

function colsXml(sheet: Sheet, xfOf: (style: number) => number): string {
  const entries = [...sheet.cols].sort(([a], [b]) => a - b)
  if (entries.length === 0) return ''
  const groups: { min: number; max: number; info: ColumnJSON }[] = []
  for (const [c, info] of entries) {
    const last = groups[groups.length - 1]
    if (last && last.max === c - 1 && JSON.stringify(last.info) === JSON.stringify(info)) last.max = c
    else groups.push({ min: c, max: c, info })
  }
  const out = groups.map((g) => {
    const w = g.info.w ?? DEFAULT_COLUMN_WIDTH
    return `<col min="${g.min + 1}" max="${g.max + 1}" width="${num(w)}"${g.info.w !== undefined ? ' customWidth="1"' : ''}${g.info.hidden ? ' hidden="1"' : ''}${g.info.s ? ` style="${xfOf(g.info.s)}"` : ''}/>`
  })
  return `<cols>${out.join('')}</cols>`
}

function writeSheet(wb: Workbook, sheet: Sheet, strings: Strings, styles: StylesOut, links: string[], dxf: (s: StyleJSON) => number, drawing: boolean): string {
  const xfOf = (i: number): number => i
  const ext = sheet.extent()
  const parts: string[] = []
  parts.push(HEADER + `<worksheet xmlns="${NS_MAIN}" xmlns:r="${NS_REL}">`)
  if (sheet.tabColor) parts.push(`<sheetPr><tabColor rgb="FF${sheet.tabColor}"/></sheetPr>`)
  const dim: Range | undefined = ext
  parts.push(`<dimension ref="${dim ? rangeName(dim) : 'A1'}"/>`)
  let view = `<sheetView${sheet.gridlines ? '' : ' showGridLines="0"'}${wb.sheets.find((s) => !s.hidden) === sheet ? ' tabSelected="1"' : ''} workbookViewId="0"`
  const { rows: fr, cols: fc } = sheet.freeze
  if (fr || fc) {
    const pane = fr && fc ? 'bottomRight' : fr ? 'bottomLeft' : 'topRight'
    view += `><pane${fc ? ` xSplit="${fc}"` : ''}${fr ? ` ySplit="${fr}"` : ''} topLeftCell="${colName(fc)}${fr + 1}" activePane="${pane}" state="frozen"/><selection pane="${pane}"/></sheetView>`
  } else view += '/>'
  parts.push(`<sheetViews>${view}</sheetViews>`)
  parts.push(`<sheetFormatPr defaultRowHeight="${DEFAULT_ROW_HEIGHT}"/>`)
  parts.push(colsXml(sheet, xfOf))

  const byRow = new Map<number, { col: number; key: number }[]>()
  for (const key of sheet.cells.keys()) {
    const { row, col } = posOfKey(key)
    let list = byRow.get(row)
    if (!list) byRow.set(row, (list = []))
    list.push({ col, key })
  }
  for (const r of sheet.rows.keys()) if (!byRow.has(r)) byRow.set(r, [])
  parts.push('<sheetData>')
  for (const row of [...byRow.keys()].sort((a, b) => a - b)) {
    const info = sheet.rows.get(row)
    parts.push(`<row r="${row + 1}"${info?.h !== undefined ? ` ht="${num(info.h)}" customHeight="1"` : ''}${info?.hidden ? ' hidden="1"' : ''}>`)
    for (const { col, key } of byRow.get(row)!.sort((a, b) => a.col - b.col)) {
      const c = sheet.cells.get(key)!
      const ref = colName(col) + (row + 1)
      const s = c.s ? ` s="${xfOf(c.s)}"` : ''
      if (c.f !== undefined) {
        let t = ''
        let v = ''
        if (c.e !== undefined) {
          t = ' t="e"'
          v = `<v>${c.e}</v>`
        } else if (typeof c.v === 'string') {
          t = ' t="str"'
          v = `<v>${escapeXml(c.v)}</v>`
        } else if (typeof c.v === 'boolean') {
          t = ' t="b"'
          v = `<v>${c.v ? 1 : 0}</v>`
        } else if (typeof c.v === 'number') v = `<v>${num(c.v)}</v>`
        parts.push(`<c r="${ref}"${s}${t}><f>${escapeXml(formulaOut(c.f))}</f>${v}</c>`)
      } else if (c.e !== undefined) parts.push(`<c r="${ref}"${s} t="e"><v>${c.e}</v></c>`)
      else if (typeof c.v === 'string') parts.push(`<c r="${ref}"${s} t="s"><v>${strings.id(c.v)}</v></c>`)
      else if (typeof c.v === 'boolean') parts.push(`<c r="${ref}"${s} t="b"><v>${c.v ? 1 : 0}</v></c>`)
      else if (typeof c.v === 'number') parts.push(`<c r="${ref}"${s}><v>${num(c.v)}</v></c>`)
      else if (c.s) parts.push(`<c r="${ref}"${s}/>`)
    }
    parts.push('</row>')
  }
  parts.push('</sheetData>')
  if (sheet.filter) parts.push(`<autoFilter ref="${rangeName(sheet.filter)}"/>`)
  if (sheet.merges.length) parts.push(`<mergeCells count="${sheet.merges.length}">${sheet.merges.map((m) => `<mergeCell ref="${rangeName(m)}"/>`).join('')}</mergeCells>`)
  sheet.cf.forEach((rule, i) => {
    parts.push(`<conditionalFormatting sqref="${rule.range}">${cfXml(rule, i + 1, dxf)}</conditionalFormatting>`)
  })
  if (sheet.validations.length) parts.push(`<dataValidations count="${sheet.validations.length}">${sheet.validations.map(validationXml).join('')}</dataValidations>`)
  if (sheet.links.size) {
    const out: string[] = []
    for (const [key, link] of [...sheet.links].sort(([a], [b]) => a - b)) {
      const { row, col } = posOfKey(key)
      let a = ` ref="${colName(col)}${row + 1}"`
      if (link.url) {
        links.push(link.url)
        a += ` r:id="rId${links.length}"`
      }
      if (link.ref) a += ` location="${escapeXml(link.ref)}"`
      if (link.tip) a += ` tooltip="${escapeXml(link.tip)}"`
      out.push(`<hyperlink${a}/>`)
    }
    parts.push(`<hyperlinks>${out.join('')}</hyperlinks>`)
  }
  parts.push('<pageMargins left="0.7" right="0.7" top="0.75" bottom="0.75" header="0.3" footer="0.3"/>')
  if (drawing) parts.push(`<drawing r:id="rId${links.length + 1}"/>`)
  parts.push('</worksheet>')
  return parts.join('')
}

/** Writes a workbook as an .xlsx file. */
export async function writeXlsx(wb: Workbook, options: XlsxWriteOptions = {}): Promise<Uint8Array> {
  const enc = new TextEncoder()
  const strings = new Strings()
  const styles = new StylesOut()
  const xfs: string[] = []
  for (let i = 0; i < wb.styles.size; i++) xfs.push(styles.xf(wb.styles.get(i)))
  if (xfs.length === 0) xfs.push(styles.xf({}))
  const dxf = (s: StyleJSON): number => styles.dxf(s)

  const entries: ZipEntry[] = []
  const add = (name: string, text: string): void => {
    entries.push({ name, data: enc.encode(text) })
  }
  const sheetXml: string[] = []
  const sheetLinks: string[][] = []
  // The cached values are enough to fill a chart's caches; nothing needs recalculating to write a file.
  const cached = { valueAt: (s: Sheet, row: number, col: number) => s.get(row, col)?.v ?? null } as unknown as Engine
  const drawings: { sheet: number; xml: string; charts: number[] }[] = []
  const chartParts: string[] = []
  for (const sheet of wb.sheets) {
    const links: string[] = []
    const has = sheet.charts.length > 0
    sheetXml.push(writeSheet(wb, sheet, strings, styles, links, dxf, has))
    sheetLinks.push(links)
    if (has) {
      const d = drawingFor(wb, sheet, cached)
      drawings.push({ sheet: sheetXml.length - 1, xml: d.drawing, charts: d.charts.map((c) => chartParts.push(c)) })
    }
  }

  const now = new Date(options.timestamp ?? Date.now()).toISOString().replace(/\.\d+Z$/, 'Z')
  add(
    '[Content_Types].xml',
    HEADER +
      '<Types xmlns="http://schemas.openxmlformats.org/package/2006/content-types">' +
      '<Default Extension="rels" ContentType="application/vnd.openxmlformats-package.relationships+xml"/>' +
      '<Default Extension="xml" ContentType="application/xml"/>' +
      '<Override PartName="/xl/workbook.xml" ContentType="application/vnd.openxmlformats-officedocument.spreadsheetml.sheet.main+xml"/>' +
      wb.sheets.map((_, i) => `<Override PartName="/xl/worksheets/sheet${i + 1}.xml" ContentType="application/vnd.openxmlformats-officedocument.spreadsheetml.worksheet+xml"/>`).join('') +
      '<Override PartName="/xl/styles.xml" ContentType="application/vnd.openxmlformats-officedocument.spreadsheetml.styles+xml"/>' +
      '<Override PartName="/xl/sharedStrings.xml" ContentType="application/vnd.openxmlformats-officedocument.spreadsheetml.sharedStrings+xml"/>' +
      drawings.map((_, i) => `<Override PartName="/xl/drawings/drawing${i + 1}.xml" ContentType="application/vnd.openxmlformats-officedocument.drawing+xml"/>`).join('') +
      chartParts.map((_, i) => `<Override PartName="/xl/charts/chart${i + 1}.xml" ContentType="application/vnd.openxmlformats-officedocument.drawingml.chart+xml"/>`).join('') +
      '<Override PartName="/docProps/core.xml" ContentType="application/vnd.openxmlformats-package.core-properties+xml"/>' +
      '<Override PartName="/docProps/app.xml" ContentType="application/vnd.openxmlformats-officedocument.extended-properties+xml"/>' +
      '</Types>',
  )
  add(
    '_rels/.rels',
    HEADER +
      `<Relationships xmlns="${NS_PKG_REL}">` +
      `<Relationship Id="rId1" Type="${NS_REL}/officeDocument" Target="xl/workbook.xml"/>` +
      '<Relationship Id="rId2" Type="http://schemas.openxmlformats.org/package/2006/relationships/metadata/core-properties" Target="docProps/core.xml"/>' +
      `<Relationship Id="rId3" Type="${NS_REL}/extended-properties" Target="docProps/app.xml"/>` +
      '</Relationships>',
  )
  add(
    'docProps/core.xml',
    HEADER +
      '<cp:coreProperties xmlns:cp="http://schemas.openxmlformats.org/package/2006/metadata/core-properties" xmlns:dc="http://purl.org/dc/elements/1.1/" xmlns:dcterms="http://purl.org/dc/terms/" xmlns:xsi="http://www.w3.org/2001/XMLSchema-instance">' +
      (wb.props.title ? `<dc:title>${escapeXml(wb.props.title)}</dc:title>` : '') +
      `<dc:creator>${escapeXml(wb.props.creator ?? 'sheet')}</dc:creator>` +
      `<dcterms:created xsi:type="dcterms:W3CDTF">${now}</dcterms:created>` +
      `<dcterms:modified xsi:type="dcterms:W3CDTF">${now}</dcterms:modified>` +
      '</cp:coreProperties>',
  )
  add('docProps/app.xml', HEADER + '<Properties xmlns="http://schemas.openxmlformats.org/officeDocument/2006/extended-properties"><Application>@dskripchenko/sheet</Application></Properties>')

  const firstVisible = Math.max(0, wb.sheets.findIndex((s) => !s.hidden))
  const names = wb.names
    .map((n) => {
      const local = n.sheet !== undefined ? wb.indexOf(n.sheet) : -1
      return `<definedName name="${escapeXml(n.name)}"${local >= 0 ? ` localSheetId="${local}"` : ''}>${escapeXml(formulaOut(n.ref))}</definedName>`
    })
    .join('')
  add(
    'xl/workbook.xml',
    HEADER +
      `<workbook xmlns="${NS_MAIN}" xmlns:r="${NS_REL}">` +
      `<workbookPr${wb.date1904 ? ' date1904="1"' : ''}/>` +
      `<bookViews><workbookView activeTab="${firstVisible}"/></bookViews>` +
      '<sheets>' +
      wb.sheets.map((s, i) => `<sheet name="${escapeXml(s.name)}" sheetId="${i + 1}"${s.hidden ? ' state="hidden"' : ''} r:id="rId${i + 1}"/>`).join('') +
      '</sheets>' +
      (names ? `<definedNames>${names}</definedNames>` : '') +
      '<calcPr calcId="191029" fullCalcOnLoad="1"/>' +
      '</workbook>',
  )
  const n = wb.sheets.length
  add(
    'xl/_rels/workbook.xml.rels',
    HEADER +
      `<Relationships xmlns="${NS_PKG_REL}">` +
      wb.sheets.map((_, i) => `<Relationship Id="rId${i + 1}" Type="${NS_REL}/worksheet" Target="worksheets/sheet${i + 1}.xml"/>`).join('') +
      `<Relationship Id="rId${n + 1}" Type="${NS_REL}/styles" Target="styles.xml"/>` +
      `<Relationship Id="rId${n + 2}" Type="${NS_REL}/sharedStrings" Target="sharedStrings.xml"/>` +
      '</Relationships>',
  )
  sheetXml.forEach((x, i) => {
    add(`xl/worksheets/sheet${i + 1}.xml`, x)
    const links = sheetLinks[i]!
    const drawing = drawings.findIndex((d) => d.sheet === i)
    if (links.length || drawing >= 0) {
      add(
        `xl/worksheets/_rels/sheet${i + 1}.xml.rels`,
        HEADER +
          `<Relationships xmlns="${NS_PKG_REL}">` +
          links.map((u, k) => `<Relationship Id="rId${k + 1}" Type="${NS_REL}/hyperlink" Target="${escapeXml(u)}" TargetMode="External"/>`).join('') +
          (drawing >= 0 ? `<Relationship Id="rId${links.length + 1}" Type="${NS_REL}/drawing" Target="../drawings/drawing${drawing + 1}.xml"/>` : '') +
          '</Relationships>',
      )
    }
  })
  drawings.forEach((d, i) => {
    add(`xl/drawings/drawing${i + 1}.xml`, d.xml)
    add(
      `xl/drawings/_rels/drawing${i + 1}.xml.rels`,
      HEADER + `<Relationships xmlns="${NS_PKG_REL}">` + d.charts.map((n, k) => `<Relationship Id="rId${k + 1}" Type="${NS_REL}/chart" Target="../charts/chart${n}.xml"/>`).join('') + '</Relationships>',
    )
  })
  chartParts.forEach((x, i) => add(`xl/charts/chart${i + 1}.xml`, x))
  add('xl/styles.xml', styles.xml(xfs))
  add('xl/sharedStrings.xml', strings.xml())
  return writeZip(entries)
}
