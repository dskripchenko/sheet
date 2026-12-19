import { escapeXml } from '../codec/xml'
import { viewCell } from '../model/view'
import type { Range } from '../model/ref'
import type { Sheet, Workbook } from '../model/workbook'
import type { FormatLocale } from '../format/numfmt'

/**
 * The selection as an HTML table, so that pasting into a word processor or
 * another spreadsheet keeps values, fonts and fills. Text is escaped; only
 * a fixed set of style properties is written.
 */
export function rangeToHtml(wb: Workbook, sheet: Sheet, range: Range, locale?: FormatLocale): string {
  const rows: string[] = []
  for (let r = range.r1; r <= range.r2; r++) {
    const cells: string[] = []
    for (let c = range.c1; c <= range.c2; c++) {
      const m = sheet.mergeAt({ row: r, col: c })
      if (m && (m.r1 !== r || m.c1 !== c) && m.r1 >= range.r1 && m.c1 >= range.c1) continue
      const view = viewCell(wb, sheet, r, c, locale)
      const s = view.style
      const css: string[] = []
      if (s.bold) css.push('font-weight:bold')
      if (s.italic) css.push('font-style:italic')
      const deco = [s.underline ? 'underline' : '', s.strike ? 'line-through' : ''].filter(Boolean).join(' ')
      if (deco) css.push('text-decoration:' + deco)
      const color = view.color ?? s.color
      if (color && /^[0-9A-Fa-f]{6}$/.test(color)) css.push('color:#' + color)
      if (s.background && /^[0-9A-Fa-f]{6}$/.test(s.background)) css.push('background:#' + s.background)
      css.push('text-align:' + view.align)
      let attrs = ''
      if (m && m.r1 === r && m.c1 === c) {
        const rs = Math.min(m.r2, range.r2) - r + 1
        const cs = Math.min(m.c2, range.c2) - c + 1
        if (rs > 1) attrs += ` rowspan="${rs}"`
        if (cs > 1) attrs += ` colspan="${cs}"`
      }
      cells.push(`<td${attrs} style="${css.join(';')}">${escapeXml(view.text).replace(/\n/g, '<br>')}</td>`)
    }
    rows.push('<tr>' + cells.join('') + '</tr>')
  }
  return '<table>' + rows.join('') + '</table>'
}
