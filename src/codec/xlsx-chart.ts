import { PALETTE } from '../chart/render'
import type { Engine } from '../formula/engine'
import { parseFormula } from '../formula/parse'
import { PX_PER_CHAR, PX_PER_POINT } from '../grid/layout'
import { chartData, freshChartId, parseChart, resolveRange, type ChartData } from '../model/chart'
import { MAX_COLS, MAX_ROWS, colName } from '../model/ref'
import { printFormula } from '../formula/ast'
import { CHART_TYPES, type ChartJSON, type ChartSeriesJSON, type ChartType } from '../model/types'
import { DEFAULT_COLUMN_WIDTH, DEFAULT_ROW_HEIGHT, type Sheet, type Workbook } from '../model/workbook'
import { attr, child, children, escapeXml, type XmlNode } from './xml'

export const NS_C = 'http://schemas.openxmlformats.org/drawingml/2006/chart'
export const NS_A = 'http://schemas.openxmlformats.org/drawingml/2006/main'
export const NS_XDR = 'http://schemas.openxmlformats.org/drawingml/2006/spreadsheetDrawing'
const NS_R = 'http://schemas.openxmlformats.org/officeDocument/2006/relationships'
const EMU = 9525

const colPx = (sheet: Sheet, col: number): number => (sheet.isColHidden(col) ? 0 : Math.max(0, Math.round(sheet.colWidth(col) * PX_PER_CHAR)))
const rowPx = (sheet: Sheet, row: number): number => (sheet.isRowHidden(row) ? 0 : Math.max(0, Math.round(sheet.rowHeight(row) * PX_PER_POINT)))

/** The cell and the offset inside it that lie `px` pixels from `from` along a row of columns or a column of rows. */
function walk(size: (i: number) => number, limit: number, from: number, offset: number, px: number): { index: number; offset: number } {
  let index = from
  let left = offset + px
  for (;;) {
    const s = size(index)
    if (left < s || index >= limit - 1) return { index, offset: Math.min(left, s) }
    left -= s
    index++
  }
}

/** The pixels from the top left corner of the sheet to a point inside a cell. */
function pixelsTo(size: (i: number) => number, index: number, offset: number): number {
  let px = offset
  for (let i = 0; i < index; i++) px += size(i)
  return px
}

const COLUMN_FALLBACK = Math.round(DEFAULT_COLUMN_WIDTH * PX_PER_CHAR)
const ROW_FALLBACK = Math.round(DEFAULT_ROW_HEIGHT * PX_PER_POINT)

// ------------------------------------------------------------------ writing

const q = (name: string): string => "'" + name.replace(/'/g, "''") + "'"

function absoluteRef(wb: Workbook, ref: string, owner: Sheet): string | undefined {
  const r = resolveRange(wb, ref, owner)
  if (!r) return undefined
  const { range: g } = r
  const a = `$${colName(g.c1)}$${g.r1 + 1}`
  const b = `$${colName(g.c2)}$${g.r2 + 1}`
  return `${q(r.sheet.name)}!${a === b ? a : a + ':' + b}`
}

function numCache(values: (number | null)[], code = 'General'): string {
  return `<c:numCache><c:formatCode>${escapeXml(code)}</c:formatCode><c:ptCount val="${values.length}"/>${values.map((v, i) => (v === null ? '' : `<c:pt idx="${i}"><c:v>${v}</c:v></c:pt>`)).join('')}</c:numCache>`
}

function strCache(values: string[]): string {
  return `<c:strCache><c:ptCount val="${values.length}"/>${values.map((v, i) => `<c:pt idx="${i}"><c:v>${escapeXml(v)}</c:v></c:pt>`).join('')}</c:strCache>`
}

const fill = (hex: string): string => `<a:solidFill><a:srgbClr val="${hex}"/></a:solidFill>`

function richText(text: string, size: number, bold: boolean): string {
  return `<c:tx><c:rich><a:bodyPr/><a:lstStyle/><a:p><a:pPr><a:defRPr sz="${size}" b="${bold ? 1 : 0}"/></a:pPr><a:r><a:rPr lang="en-US" sz="${size}" b="${bold ? 1 : 0}"/><a:t>${escapeXml(text)}</a:t></a:r></a:p></c:rich></c:tx>`
}

const title = (text: string, size: number, bold: boolean): string => `<c:title>${richText(text, size, bold)}<c:overlay val="0"/></c:title>`

function colorOf(chart: ChartJSON, i: number): string {
  return chart.series[i]?.color ?? PALETTE[i % PALETTE.length]!.replace('#', '')
}

function seriesXml(wb: Workbook, owner: Sheet, chart: ChartJSON, data: ChartData, i: number): string {
  const s = chart.series[i]!
  const d = data.series[i]!
  const type = chart.type
  const parts: string[] = [`<c:idx val="${i}"/><c:order val="${i}"/>`]
  const nameRef = s.nameRef ? absoluteRef(wb, s.nameRef, owner) : undefined
  if (nameRef) parts.push(`<c:tx><c:strRef><c:f>${escapeXml(nameRef)}</c:f>${strCache([d.name])}</c:strRef></c:tx>`)
  else parts.push(`<c:tx><c:v>${escapeXml(d.name)}</c:v></c:tx>`)
  const color = colorOf(chart, i)
  if (type === 'line' || type === 'scatter') parts.push(`<c:spPr><a:ln w="28575" cap="rnd">${fill(color)}<a:round/></a:ln></c:spPr>`)
  else if (type !== 'pie' && type !== 'doughnut') parts.push(`<c:spPr>${fill(color)}</c:spPr>`)
  if (type === 'column' || type === 'bar') parts.push('<c:invertIfNegative val="0"/>')
  if (type === 'line') parts.push(`<c:marker><c:symbol val="circle"/><c:size val="5"/><c:spPr>${fill(color)}</c:spPr></c:marker>`)
  if (type === 'scatter') parts.push(`<c:marker><c:symbol val="circle"/><c:size val="6"/><c:spPr>${fill(color)}</c:spPr></c:marker>`)
  if (type === 'pie' || type === 'doughnut') {
    data.categories.forEach((_, k) => parts.push(`<c:dPt><c:idx val="${k}"/><c:bubble3D val="0"/><c:spPr>${fill(PALETTE[k % PALETTE.length]!.replace('#', ''))}</c:spPr></c:dPt>`))
  }
  const catRef = s.categories ? absoluteRef(wb, s.categories, owner) : undefined
  const valRef = absoluteRef(wb, s.values, owner)
  if (type === 'scatter') {
    if (catRef) parts.push(`<c:xVal><c:numRef><c:f>${escapeXml(catRef)}</c:f>${numCache(data.xs)}</c:numRef></c:xVal>`)
    if (valRef) parts.push(`<c:yVal><c:numRef><c:f>${escapeXml(valRef)}</c:f>${numCache(d.values)}</c:numRef></c:yVal>`)
    parts.push(`<c:smooth val="${chart.smooth ? 1 : 0}"/>`)
  } else {
    if (catRef) parts.push(`<c:cat><c:strRef><c:f>${escapeXml(catRef)}</c:f>${strCache(data.categories)}</c:strRef></c:cat>`)
    if (valRef) parts.push(`<c:val><c:numRef><c:f>${escapeXml(valRef)}</c:f>${numCache(d.values)}</c:numRef></c:val>`)
    if (type === 'line') parts.push(`<c:smooth val="${chart.smooth ? 1 : 0}"/>`)
  }
  return `<c:ser>${parts.join('')}</c:ser>`
}

function axisXml(kind: 'cat' | 'val', id: number, cross: number, pos: 'b' | 'l', text: string | undefined, grid: boolean): string {
  const tail =
    kind === 'cat'
      ? '<c:crosses val="autoZero"/><c:auto val="1"/><c:lblAlgn val="ctr"/><c:lblOffset val="100"/><c:noMultiLvlLbl val="0"/>'
      : '<c:crosses val="autoZero"/><c:crossBetween val="' + (pos === 'b' ? 'midCat' : 'between') + '"/>'
  return (
    `<c:${kind}Ax><c:axId val="${id}"/><c:scaling><c:orientation val="minMax"/></c:scaling><c:delete val="0"/><c:axPos val="${pos}"/>` +
    (grid ? '<c:majorGridlines><c:spPr><a:ln w="9525"><a:solidFill><a:srgbClr val="D9D9D9"/></a:solidFill></a:ln></c:spPr></c:majorGridlines>' : '') +
    (text ? title(text, 1000, false) : '') +
    `<c:numFmt formatCode="General" sourceLinked="1"/><c:majorTickMark val="out"/><c:minorTickMark val="none"/><c:tickLblPos val="nextTo"/><c:crossAx val="${cross}"/>${tail}</c:${kind}Ax>`
  )
}

/** The chart part for one chart; `data` fills the caches that let a viewer draw it without recalculating. */
export function chartXml(wb: Workbook, owner: Sheet, chart: ChartJSON, data: ChartData): string {
  const sers = chart.series.map((_, i) => seriesXml(wb, owner, chart, data, i)).join('')
  const stacked = chart.stacked === true
  const ax = '<c:axId val="111111111"/><c:axId val="222222222"/>'
  let plot: string
  let axes = ''
  switch (chart.type) {
    case 'column':
    case 'bar': {
      const horizontal = chart.type === 'bar'
      plot = `<c:barChart><c:barDir val="${horizontal ? 'bar' : 'col'}"/><c:grouping val="${stacked ? 'stacked' : 'clustered'}"/><c:varyColors val="0"/>${sers}<c:gapWidth val="60"/>${stacked ? '<c:overlap val="100"/>' : ''}${ax}</c:barChart>`
      axes = axisXml('cat', 111111111, 222222222, horizontal ? 'l' : 'b', horizontal ? chart.yTitle : chart.xTitle, false) + axisXml('val', 222222222, 111111111, horizontal ? 'b' : 'l', horizontal ? chart.xTitle : chart.yTitle, true)
      break
    }
    case 'line':
      plot = `<c:lineChart><c:grouping val="${stacked ? 'stacked' : 'standard'}"/><c:varyColors val="0"/>${sers}<c:marker val="1"/>${ax}</c:lineChart>`
      axes = axisXml('cat', 111111111, 222222222, 'b', chart.xTitle, false) + axisXml('val', 222222222, 111111111, 'l', chart.yTitle, true)
      break
    case 'area':
      plot = `<c:areaChart><c:grouping val="${stacked ? 'stacked' : 'standard'}"/><c:varyColors val="0"/>${sers}${ax}</c:areaChart>`
      axes = axisXml('cat', 111111111, 222222222, 'b', chart.xTitle, false) + axisXml('val', 222222222, 111111111, 'l', chart.yTitle, true)
      break
    case 'pie':
      plot = `<c:pieChart><c:varyColors val="1"/>${sers}<c:firstSliceAng val="0"/></c:pieChart>`
      break
    case 'doughnut':
      plot = `<c:doughnutChart><c:varyColors val="1"/>${sers}<c:firstSliceAng val="0"/><c:holeSize val="55"/></c:doughnutChart>`
      break
    case 'scatter':
      plot = `<c:scatterChart><c:scatterStyle val="${chart.smooth ? 'smoothMarker' : 'lineMarker'}"/><c:varyColors val="0"/>${sers}${ax}</c:scatterChart>`
      axes = axisXml('val', 111111111, 222222222, 'b', chart.xTitle, true) + axisXml('val', 222222222, 111111111, 'l', chart.yTitle, true)
      break
  }
  const legend = chart.legend ?? 'right'
  const pos = { right: 'r', bottom: 'b', top: 't', none: 'r' }[legend]
  return (
    '<?xml version="1.0" encoding="UTF-8" standalone="yes"?>\n' +
    `<c:chartSpace xmlns:c="${NS_C}" xmlns:a="${NS_A}" xmlns:r="${NS_R}"><c:roundedCorners val="0"/><c:chart>` +
    (chart.title ? title(chart.title, 1400, true) + '<c:autoTitleDeleted val="0"/>' : '<c:autoTitleDeleted val="1"/>') +
    `<c:plotArea><c:layout/>${plot}${axes}</c:plotArea>` +
    (legend === 'none' ? '' : `<c:legend><c:legendPos val="${pos}"/><c:overlay val="0"/></c:legend>`) +
    '<c:plotVisOnly val="1"/><c:dispBlanksAs val="gap"/></c:chart></c:chartSpace>'
  )
}

export interface DrawingOut {
  drawing: string
  /** The chart parts, in the order the drawing relates to them. */
  charts: string[]
}

/** The drawing part for a sheet's charts, with the chart parts it points at. Relationship `rIdN` names the Nth chart. */
export function drawingFor(wb: Workbook, sheet: Sheet, engine: Engine): DrawingOut {
  const charts: string[] = []
  const anchors: string[] = []
  const wide = (i: number): number => colPx(sheet, i)
  const high = (i: number): number => rowPx(sheet, i)
  sheet.charts.forEach((chart, k) => {
    charts.push(chartXml(wb, sheet, chart, chartData(wb, engine, sheet, chart)))
    const dx = Math.min(chart.at.dx ?? 0, Math.max(0, wide(chart.at.col) - 1))
    const dy = Math.min(chart.at.dy ?? 0, Math.max(0, high(chart.at.row) - 1))
    const end = walk(wide, MAX_COLS, chart.at.col, dx, chart.w)
    const bottom = walk(high, MAX_ROWS, chart.at.row, dy, chart.h)
    anchors.push(
      '<xdr:twoCellAnchor>' +
        `<xdr:from><xdr:col>${chart.at.col}</xdr:col><xdr:colOff>${dx * EMU}</xdr:colOff><xdr:row>${chart.at.row}</xdr:row><xdr:rowOff>${dy * EMU}</xdr:rowOff></xdr:from>` +
        `<xdr:to><xdr:col>${end.index}</xdr:col><xdr:colOff>${Math.round(end.offset) * EMU}</xdr:colOff><xdr:row>${bottom.index}</xdr:row><xdr:rowOff>${Math.round(bottom.offset) * EMU}</xdr:rowOff></xdr:to>` +
        `<xdr:graphicFrame macro=""><xdr:nvGraphicFramePr><xdr:cNvPr id="${k + 2}" name="${escapeXml(chart.id)}"/><xdr:cNvGraphicFramePr/></xdr:nvGraphicFramePr>` +
        '<xdr:xfrm><a:off x="0" y="0"/><a:ext cx="0" cy="0"/></xdr:xfrm>' +
        `<a:graphic><a:graphicData uri="${NS_C}"><c:chart xmlns:c="${NS_C}" xmlns:r="${NS_R}" r:id="rId${k + 1}"/></a:graphicData></a:graphic></xdr:graphicFrame><xdr:clientData/></xdr:twoCellAnchor>`,
    )
  })
  return {
    drawing: `<?xml version="1.0" encoding="UTF-8" standalone="yes"?>\n<xdr:wsDr xmlns:xdr="${NS_XDR}" xmlns:a="${NS_A}">${anchors.join('')}</xdr:wsDr>`,
    charts,
  }
}

// ------------------------------------------------------------------ reading

const find = (node: XmlNode | undefined, ...path: string[]): XmlNode | undefined => path.reduce<XmlNode | undefined>((n, p) => child(n, p), node)

function allText(node: XmlNode | undefined): string {
  if (!node) return ''
  return node.name === 't' ? node.text : node.children.map(allText).join(node.name === 'rich' ? ' ' : '')
}

function titleOf(node: XmlNode | undefined): string | undefined {
  const t = find(node, 'tx', 'rich')
  const text = t ? children(t, 'p').map(allText).join(' ').trim() : ''
  return text === '' ? undefined : text.slice(0, 255)
}

/** A series reference from a file, in the form the model keeps; `undefined` when it points outside the workbook or cannot be understood. */
function refOf(f: XmlNode | undefined): string | undefined {
  const text = f?.text.trim()
  if (!text) return undefined
  try {
    const ast = parseFormula(text)
    if (ast.k !== 'range' && ast.k !== 'ref') return undefined
    return printFormula(ast)
  } catch {
    return undefined
  }
}

const refIn = (node: XmlNode | undefined): string | undefined => {
  const holder = child(node, 'numRef') ?? child(node, 'strRef') ?? child(node, 'multiLvlStrRef')
  return refOf(child(holder, 'f'))
}

function seriesFrom(ser: XmlNode, i: number, scatter: boolean): ChartSeriesJSON | undefined {
  const values = refIn(child(ser, scatter ? 'yVal' : 'val'))
  if (!values) return undefined
  const out: ChartSeriesJSON = { values }
  const tx = child(ser, 'tx')
  const nameRef = refOf(child(child(tx, 'strRef'), 'f'))
  if (nameRef) {
    out.nameRef = nameRef
    const cached = children(child(child(tx, 'strRef'), 'strCache'), 'pt').map((p) => child(p, 'v')?.text ?? '').join('').trim()
    if (cached) out.name = cached.slice(0, 255)
  } else if (tx) {
    const v = child(tx, 'v')?.text.trim()
    if (v) out.name = v.slice(0, 255)
  }
  const cats = refIn(child(ser, scatter ? 'xVal' : 'cat'))
  if (cats) out.categories = cats
  const sp = child(ser, 'spPr')
  const clr = child(child(sp, 'solidFill'), 'srgbClr') ?? find(sp, 'ln', 'solidFill', 'srgbClr')
  const hex = clr?.attrs.val
  if (hex && /^[0-9A-Fa-f]{6}$/.test(hex) && hex.toUpperCase() !== PALETTE[i % PALETTE.length]!.replace('#', '').toUpperCase()) out.color = hex.toUpperCase()
  return out
}

const KINDS: Record<string, ChartType | undefined> = { areaChart: 'area', lineChart: 'line', pieChart: 'pie', doughnutChart: 'doughnut', scatterChart: 'scatter' }

/** Reads one chart part into the model, or says why it cannot. */
export function readChartXml(root: XmlNode, id: string, at: ChartJSON['at'], w: number, h: number): { chart?: ChartJSON; why?: string } {
  const plot = find(root, 'chart', 'plotArea')
  if (!plot) return { why: 'it has no plot area' }
  const kinds = plot.children.filter((n) => /Chart$/.test(n.name))
  const first = kinds[0]
  if (!first) return { why: 'it has no chart type' }
  let type: ChartType | undefined
  if (first.name === 'barChart') type = child(first, 'barDir')?.attrs.val === 'bar' ? 'bar' : 'column'
  else type = KINDS[first.name]
  const grouping = child(first, 'grouping')?.attrs.val
  const stacked = grouping === 'stacked' || grouping === 'percentStacked'
  if (!type || !(CHART_TYPES as readonly string[]).includes(type)) return { why: `the type "${first.name}" is not supported` }
  const scatter = type === 'scatter'
  const sers = children(first, 'ser')
  const series: ChartSeriesJSON[] = []
  sers.forEach((s, i) => {
    const one = seriesFrom(s, i, scatter)
    if (one) series.push(one)
  })
  if (sers.length > 0 && series.length === 0) return { why: 'its data is not a range of this workbook' }
  const chart: ChartJSON = { id, type, series, at, w, h }
  if (stacked && type !== 'pie' && type !== 'doughnut' && type !== 'scatter') chart.stacked = true
  const t = titleOf(child(find(root, 'chart'), 'title'))
  if (t) chart.title = t
  const lp = find(root, 'chart', 'legend', 'legendPos')?.attrs.val
  const hasLegend = find(root, 'chart', 'legend') !== undefined
  chart.legend = !hasLegend ? 'none' : lp === 'b' ? 'bottom' : lp === 't' ? 'top' : 'right'
  if (type === 'line') chart.smooth = sers.some((s) => child(s, 'smooth')?.attrs.val === '1' || child(s, 'smooth')?.attrs.val === 'true')
  else if (scatter) chart.smooth = child(first, 'scatterStyle')?.attrs.val === 'smoothMarker'
  if (!chart.smooth) delete chart.smooth
  const cat = children(plot, 'catAx')[0]
  const vals = children(plot, 'valAx')
  if (scatter) {
    const x = titleOf(child(vals[0], 'title'))
    const y = titleOf(child(vals[1], 'title'))
    if (x) chart.xTitle = x
    if (y) chart.yTitle = y
  } else {
    const c = titleOf(child(cat, 'title'))
    const v = titleOf(child(vals[0], 'title'))
    const horizontal = type === 'bar'
    if (c) chart[horizontal ? 'yTitle' : 'xTitle'] = c
    if (v) chart[horizontal ? 'xTitle' : 'yTitle'] = v
  }
  if (kinds.length > 1) return { chart, why: 'only its first chart type was kept' }
  return { chart }
}

export interface Anchor {
  at: ChartJSON['at']
  w: number
  h: number
  /** The relationship id of the chart part. */
  rid: string
  name?: string
}

const emu = (n: XmlNode | undefined): number => {
  const v = Number(n?.text)
  return Number.isFinite(v) ? v : 0
}

const MIN_W = 80
const MIN_H = 60

/** The charts a drawing part places on the sheet, with where and how big. */
export function readAnchors(drawing: XmlNode, sheet: Sheet): Anchor[] {
  const wide = (i: number): number => (i < MAX_COLS ? colPx(sheet, i) || (sheet.isColHidden(i) ? 0 : COLUMN_FALLBACK) : COLUMN_FALLBACK)
  const high = (i: number): number => (i < MAX_ROWS ? rowPx(sheet, i) || (sheet.isRowHidden(i) ? 0 : ROW_FALLBACK) : ROW_FALLBACK)
  const out: Anchor[] = []
  for (const a of drawing.children) {
    if (a.name !== 'twoCellAnchor' && a.name !== 'oneCellAnchor' && a.name !== 'absoluteAnchor') continue
    const frame = child(a, 'graphicFrame')
    const ref = find(frame, 'graphic', 'graphicData', 'chart')
    const rid = ref ? attr(ref.attrs, 'id') : undefined
    if (!rid) continue
    const name = find(frame, 'nvGraphicFramePr', 'cNvPr')?.attrs.name
    let at: ChartJSON['at']
    let w: number
    let h: number
    if (a.name === 'absoluteAnchor') {
      const pos = child(a, 'pos')
      const ext = child(a, 'ext')
      const x = Math.round(Number(pos?.attrs.x) / EMU) || 0
      const y = Math.round(Number(pos?.attrs.y) / EMU) || 0
      const c = walk(wide, MAX_COLS, 0, 0, Math.max(0, x))
      const r = walk(high, MAX_ROWS, 0, 0, Math.max(0, y))
      at = { row: r.index, col: c.index, dx: Math.round(c.offset), dy: Math.round(r.offset) }
      w = Math.round(Number(ext?.attrs.cx) / EMU) || 480
      h = Math.round(Number(ext?.attrs.cy) / EMU) || 288
    } else {
      const from = child(a, 'from')
      const col = Math.min(MAX_COLS - 1, Math.max(0, Math.trunc(emu(child(from, 'col')))))
      const row = Math.min(MAX_ROWS - 1, Math.max(0, Math.trunc(emu(child(from, 'row')))))
      const dx = Math.round(emu(child(from, 'colOff')) / EMU)
      const dy = Math.round(emu(child(from, 'rowOff')) / EMU)
      at = { row, col }
      if (dx > 0) at.dx = Math.min(4000, dx)
      if (dy > 0) at.dy = Math.min(4000, dy)
      if (a.name === 'twoCellAnchor') {
        const to = child(a, 'to')
        const col2 = Math.min(MAX_COLS - 1, Math.max(0, Math.trunc(emu(child(to, 'col')))))
        const row2 = Math.min(MAX_ROWS - 1, Math.max(0, Math.trunc(emu(child(to, 'row')))))
        w = pixelsTo(wide, col2, Math.round(emu(child(to, 'colOff')) / EMU)) - pixelsTo(wide, col, dx)
        h = pixelsTo(high, row2, Math.round(emu(child(to, 'rowOff')) / EMU)) - pixelsTo(high, row, dy)
      } else {
        const ext = child(a, 'ext')
        w = Math.round(Number(ext?.attrs.cx) / EMU) || 480
        h = Math.round(Number(ext?.attrs.cy) / EMU) || 288
      }
    }
    out.push({ at, w: Math.min(4000, Math.max(MIN_W, w)), h: Math.min(4000, Math.max(MIN_H, h)), rid, ...(name ? { name } : {}) })
  }
  return out
}

/** Gives a chart read from a file the id its drawing named, or a fresh one. */
export function chartId(name: string | undefined, taken: readonly ChartJSON[]): string {
  if (name && /^[A-Za-z0-9_-]{1,40}$/.test(name) && !taken.some((c) => c.id === name)) return name
  return freshChartId(taken)
}

/** Passes a chart through the same checks as one that came from anywhere, so a file cannot put in something the model would refuse. */
export function checked(chart: ChartJSON): ChartJSON | undefined {
  try {
    return parseChart(chart)
  } catch {
    return undefined
  }
}
