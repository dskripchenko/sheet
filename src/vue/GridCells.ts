import { defineComponent, h, type PropType, type VNode } from 'vue'
import { formatGeneralFit } from '../format/numfmt'
import { intersects, keyOf, type Range } from '../model/ref'
import { isBlank } from '../model/workbook'
import type { BorderJSON, StyleJSON } from '../model/types'
import { iconGlyph } from './icons'
import { DEFAULT_FONT, DEFAULT_SIZE, textWidth } from './measure'
import { isEmpty, type Pane } from './pane'
import type { SheetController } from './controller'

const BORDER_WIDTH: Record<BorderJSON['style'], string> = { thin: '1px solid', medium: '2px solid', thick: '3px solid', dashed: '1px dashed', dotted: '1px dotted', double: '3px double', hair: '1px dotted' }

function line(b: BorderJSON | undefined): string | undefined {
  return b ? `${BORDER_WIDTH[b.style]} #${b.color ?? '000000'}` : undefined
}

const JUSTIFY = { left: 'flex-start', center: 'center', right: 'flex-end', justify: 'flex-start' } as const
const ALIGN = { top: 'flex-start', middle: 'center', bottom: 'flex-end' } as const

/** The cells of one pane. Selection is not drawn here, so moving the cursor does not redraw them. */
// Automatic text colour: a light fill must not inherit the light text of a dark theme.
function autoText(fill: string): string {
  const n = parseInt(fill.slice(0, 6), 16)
  const lum = (0.299 * ((n >> 16) & 255) + 0.587 * ((n >> 8) & 255) + 0.114 * (n & 255)) / 255
  return lum > 0.55 ? '#1f2328' : '#ffffff'
}

export default defineComponent({
  name: 'SheetCells',
  props: {
    ctl: { type: Object as PropType<SheetController>, required: true },
    pane: { type: Object as PropType<Pane>, required: true },
    hw: { type: Number, required: true },
    hh: { type: Number, required: true },
  },
  setup(props) {
    return () => {
      const ctl = props.ctl
      void ctl.version.value
      void ctl.layoutStamp.value
      const { pane, hw, hh } = props
      const sheet = ctl.sheet.value
      const layout = ctl.layout.value
      const out: VNode[] = []
      if (isEmpty(pane)) return out
      const opaque = pane.key !== 'main'
      const region: Range = { r1: pane.r1, c1: pane.c1, r2: pane.r2, c2: pane.c2 }
      const fr = sheet.freeze.rows
      const fc = sheet.freeze.cols
      const ownsAnchor = (r: number, c: number): boolean => (pane.key === 'main' ? r >= fr && c >= fc : pane.key === 'top' ? r < fr && c >= fc : pane.key === 'left' ? r >= fr && c < fc : r < fr && c < fc)

      const covered = new Set<number>()
      const extra: Range[] = []
      for (const m of sheet.merges) {
        if (!intersects(m, region)) continue
        const r1 = Math.max(m.r1, region.r1)
        const r2 = Math.min(m.r2, region.r2)
        const c1 = Math.max(m.c1, region.c1)
        const c2 = Math.min(m.c2, region.c2)
        for (let r = r1; r <= r2; r++) for (let c = c1; c <= c2; c++) if (r !== m.r1 || c !== m.c1) covered.add(keyOf(r, c))
        const anchorInside = m.r1 >= region.r1 && m.r1 <= region.r2 && m.c1 >= region.c1 && m.c1 <= region.c2
        if (!anchorInside && ownsAnchor(m.r1, m.c1)) extra.push(m)
      }

      const merges = new Map<number, Range>()
      for (const m of sheet.merges) merges.set(keyOf(m.r1, m.c1), m)

      const styleOf = (r: number, c: number): StyleJSON => ctl.styleAt(r, c)

      const draw = (r: number, c: number, m: Range | undefined): void => {
        const r2 = m ? m.r2 : r
        const c2 = m ? m.c2 : c
        const x = layout.colX(c)
        const y = layout.rowY(r)
        const w = layout.colX(c2 + 1) - x
        const hgt = layout.rowY(r2 + 1) - y
        if (w <= 0 || hgt <= 0) return
        const v = ctl.view(r, c)
        const st = v.style
        const css: Record<string, string | number> = { left: hw + x + 'px', top: hh + y + 'px', width: w + 'px', height: hgt + 'px' }
        const classes = ['dsk-sheet__cell']
        if (st.background) css.background = '#' + st.background
        else if (opaque) css.background = 'var(--dsk-sh-bg)'
        const color = v.color ?? st.color
        if (color) css.color = '#' + color
        else if (st.background) css.color = autoText(st.background)
        if (st.bold) css.fontWeight = 'bold'
        if (st.italic) css.fontStyle = 'italic'
        const deco = [st.underline || v.link ? 'underline' : '', st.strike ? 'line-through' : ''].filter(Boolean).join(' ')
        if (deco) css.textDecoration = deco
        if (st.size && st.size !== DEFAULT_SIZE) css.fontSize = st.size + 'pt'
        if (st.font) css.fontFamily = `"${st.font.replace(/["\\]/g, '')}", ${DEFAULT_FONT}`
        if (v.link) classes.push('is-link')

        const cornerR = m ? styleOf(m.r1, m.c2) : st
        const cornerB = m ? styleOf(m.r2, m.c1) : st
        const rightB = line(cornerR.border?.right) ?? line(styleOf(m ? m.r1 : r, c2 + 1).border?.left)
        const bottomB = line(cornerB.border?.bottom) ?? line(styleOf(r2 + 1, m ? m.c1 : c).border?.top)
        const own = (k: 'top' | 'left'): string | undefined => ((k === 'top' ? r === 0 : c === 0) ? line(st.border?.[k]) : undefined)
        const hasFill = (rr: number, cc: number): boolean => !!styleOf(rr, cc).background
        const grid = sheet.gridlines
        const gridRight = grid && !st.background && !hasFill(r, c2 + 1)
        const gridBottom = grid && !st.background && !hasFill(r2 + 1, c)
        const br = rightB ?? (gridRight ? '1px solid var(--dsk-sh-grid)' : undefined)
        const bb = bottomB ?? (gridBottom ? '1px solid var(--dsk-sh-grid)' : undefined)
        if (br) css.borderRight = br
        if (bb) css.borderBottom = bb
        const bt = own('top')
        const bl = own('left')
        if (bt) css.borderTop = bt
        if (bl) css.borderLeft = bl

        if (isBlank(sheet.get(r, c)) && !v.bar && !v.icon) {
          out.push(h('div', { key: keyOf(r, c), class: classes, style: css }))
          return
        }

        let text = v.text
        const wrap = !!st.wrap
        let spillL = 0
        let spillR = 0
        const innerW = w - 6 - (v.icon ? 14 : 0)
        const children: VNode[] = []
        if (text !== '' && !wrap) {
          const rough = text.length * (st.size ?? DEFAULT_SIZE) * 0.45
          const tw = rough > innerW * 0.8 ? textWidth(text, st) : 0
          if (tw > innerW) {
            const cell = sheet.get(r, c)
            const raw = cell?.f !== undefined || cell?.e !== undefined ? ctl.session.engine.valueAt(sheet, r, c) : cell?.v
            const fitted =
              typeof raw === 'number' && !v.hashes && (!st.format || st.format === 'General')
                ? formatGeneralFit(raw, (s) => textWidth(s, st) <= innerW, ctl.formatLocale)
                : undefined
            if (fitted !== undefined) {
              text = fitted
            } else if (typeof raw === 'number' || v.hashes) {
              text = '#'.repeat(Math.max(1, Math.floor(w / 7)))
            } else if (v.align !== 'justify') {
              const need = tw - innerW
              const limitC = pane.key === 'left' || pane.key === 'corner' ? fc - 1 : layout.cols - 1
              const room = (from: number, dir: 1 | -1): number => {
                let acc = 0
                for (let i = from, n = 0; i >= 0 && i <= limitC && acc < need && n < 60; i += dir, n++) {
                  if (!isBlank(sheet.get(r, i)) || covered.has(keyOf(r, i)) || sheet.mergeAt({ row: r, col: i })) break
                  acc += layout.colWidth(i)
                }
                return Math.min(acc, need)
              }
              if (v.align === 'left') spillR = room(c2 + 1, 1)
              else if (v.align === 'right') spillL = room(c - 1, -1)
              else {
                const half = need / 2
                const l = room(c - 1, -1)
                const rr = room(c2 + 1, 1)
                const side = Math.min(l, rr, half)
                spillL = side
                spillR = side
              }
            }
          }
        }
        if (spillL || spillR) classes.push('is-spill')
        if (v.bar) children.push(h('div', { class: 'dsk-sheet__bar', style: { width: Math.round(v.bar.fraction * 100) + '%', background: '#' + v.bar.color } }))
        const inner: Record<string, string | number> = { justifyContent: JUSTIFY[v.align], alignItems: ALIGN[st.valign ?? 'bottom'] }
        if (spillL) inner.left = -spillL + 'px'
        if (spillR) inner.right = -spillR + 'px'
        if (v.align === 'justify') inner.textAlign = 'justify'
        if (v.align === 'left' && st.indent) inner.paddingLeft = 3 + st.indent * 9 + 'px'
        if (v.align === 'right' && st.indent) inner.paddingRight = 3 + st.indent * 9 + 'px'
        if (v.icon) {
          const g = iconGlyph(v.icon.set, v.icon.index)
          children.push(h('span', { class: 'dsk-sheet__icon', style: { color: g.color } }, g.glyph))
          inner.paddingLeft = '18px'
        }
        children.push(h('div', { class: ['dsk-sheet__text', wrap ? 'is-wrap' : ''], style: inner }, [h('span', { class: 'dsk-sheet__v' }, text)]))
        out.push(h('div', { key: keyOf(r, c), class: classes, style: css }, children))
      }

      for (let r = pane.r1; r <= pane.r2; r++) {
        if (layout.rowHeight(r) === 0) continue
        for (let c = pane.c1; c <= pane.c2; c++) {
          if (layout.colWidth(c) === 0) continue
          const key = keyOf(r, c)
          if (covered.has(key)) continue
          draw(r, c, merges.get(key))
        }
      }
      for (const m of extra) draw(m.r1, m.c1, m)
      return out
    }
  },
})
