import { defineComponent, h, type PropType, type VNode } from 'vue'
import { current } from '../grid/selection'
import { normalise, type Range } from '../model/ref'
import { validationAt } from '../model/validation'
import { isEmpty, type Pane } from './pane'
import type { SheetController } from './controller'

/**
 * What lies over the cells of a pane: the selection, the cursor, the marching
 * outline of a copy, the fill handle and the buttons on filtered columns and
 * list cells.
 */
export default defineComponent({
  name: 'SheetOverlay',
  props: {
    ctl: { type: Object as PropType<SheetController>, required: true },
    pane: { type: Object as PropType<Pane>, required: true },
    hw: { type: Number, required: true },
    hh: { type: Number, required: true },
  },
  setup(props) {
    return () => {
      const { ctl, pane, hw, hh } = props
      void ctl.layoutStamp.value
      void ctl.version.value
      const layout = ctl.layout.value
      const sheet = ctl.sheet.value
      const sel = ctl.selection.value
      const editing = ctl.edit.value !== null
      const out: VNode[] = []
      const fr = sheet.freeze.rows
      const fc = sheet.freeze.cols

      const rect = (range: Range): { css: Record<string, string>; t: boolean; r: boolean; b: boolean; l: boolean } | undefined => {
        const rr1 = Math.max(range.r1, pane.r1)
        const rr2 = Math.min(range.r2, pane.r2, layout.rows - 1)
        const cc1 = Math.max(range.c1, pane.c1)
        const cc2 = Math.min(range.c2, pane.c2, layout.cols - 1)
        if (rr2 < rr1 || cc2 < cc1) return undefined
        const x = hw + layout.colX(cc1)
        const y = hh + layout.rowY(rr1)
        const x2 = hw + layout.colX(cc2 + 1)
        const y2 = hh + layout.rowY(rr2 + 1)
        if (x2 <= x || y2 <= y) return undefined
        const t = rr1 === range.r1
        const b = rr2 === range.r2
        const l = cc1 === range.c1
        const r = cc2 === range.c2
        return {
          css: { left: x - 1 + 'px', top: y - 1 + 'px', width: x2 - x + 1 + 'px', height: y2 - y + 1 + 'px' },
          t,
          r,
          b,
          l,
        }
      }

      const box = (range: Range, cls: string, key: string, widthPx: number, color?: string): void => {
        const rc = rect(range)
        if (!rc) return
        out.push(
          h('div', {
            key,
            class: cls,
            style: { ...rc.css, ...(color ? { borderColor: color, '--dsk-sheet-peer': color } : {}), borderTopWidth: rc.t ? widthPx + 'px' : '0', borderRightWidth: rc.r ? widthPx + 'px' : '0', borderBottomWidth: rc.b ? widthPx + 'px' : '0', borderLeftWidth: rc.l ? widthPx + 'px' : '0' },
          }),
        )
      }

      const single = sel.ranges.length === 1 && sel.ranges[0]!.r1 === sel.ranges[0]!.r2 && sel.ranges[0]!.c1 === sel.ranges[0]!.c2
      sel.ranges.forEach((r, i) => {
        const range = normalise(r)
        const merged = sheet.mergeAt({ row: range.r1, col: range.c1 })
        const cellOnly = range.r1 === range.r2 && range.c1 === range.c2
        if (single || (cellOnly && !merged)) box(range, 'dsk-sheet__sel is-single', 'a' + i, 2)
        else box(range, 'dsk-sheet__sel', 's' + i, 1)
      })
      const a = sel.active
      const am = sheet.mergeAt(a)
      const activeRange: Range = am ?? { r1: a.row, c1: a.col, r2: a.row, c2: a.col }
      if (!editing) box(activeRange, 'dsk-sheet__cursor', 'cursor', 2)

      const mark = ctl.clipMark.value
      if (mark && mark.sheet === sheet) box(mark.range, 'dsk-sheet__mark', 'mark', 1)
      const drag = ctl.dragPreview.value
      if (drag) box(drag, 'dsk-sheet__preview', 'preview', 1)

      for (const peer of ctl.peers.value) {
        if (peer.sheet !== sheet.name || !peer.active) continue
        const color = peer.color ?? '#d97706'
        for (const [i, r] of (peer.ranges ?? []).entries()) box(normalise(r), 'dsk-sheet__peer', 'p' + peer.client + 'r' + i, 1, color)
        const pm = sheet.mergeAt(peer.active)
        const pr: Range = pm ?? { r1: peer.active.row, c1: peer.active.col, r2: peer.active.row, c2: peer.active.col }
        box(pr, 'dsk-sheet__peer is-active', 'p' + peer.client, 2, color)
        const at = rect(pr)
        if (at && at.t && peer.active.row === pr.r1 && peer.active.col === pr.c1) {
          out.push(h('div', { key: 'pn' + peer.client, class: 'dsk-sheet__peername', style: { left: at.css.left, top: parseFloat(at.css.top!) - 15 + 'px', background: color } }, peer.name ?? peer.user ?? ''))
        }
      }

      const last = normalise(current(sel))
      if (!editing && !ctl.readOnly.value && last.r2 < layout.rows - 1 && last.c2 < layout.cols - 1 && last.r2 >= pane.r1 && last.r2 <= pane.r2 && last.c2 >= pane.c1 && last.c2 <= pane.c2 && layout.rowHeight(last.r2) > 0 && layout.colWidth(last.c2) > 0) {
        out.push(h('div', { key: 'fill', class: 'dsk-sheet__fill', 'data-fill': '1', style: { left: hw + layout.colX(last.c2 + 1) - 4 + 'px', top: hh + layout.rowY(last.r2 + 1) - 4 + 'px' } }))
      }

      const inPane = (r: number, c: number): boolean => r >= pane.r1 && r <= pane.r2 && c >= pane.c1 && c <= pane.c2
      if (sheet.filter && !isEmpty(pane)) {
        const f = sheet.filter
        for (let c = Math.max(f.c1, pane.c1); c <= Math.min(f.c2, pane.c2); c++) {
          if (!inPane(f.r1, c) || layout.colWidth(c) < 20) continue
          const x = hw + layout.colX(c + 1)
          const y = hh + layout.rowY(f.r1 + 1)
          out.push(
            h('button', {
              key: 'f' + c,
              type: 'button',
              tabindex: -1,
              'data-ui': '1',
              class: ['dsk-sheet__filterbtn', ctl.filterCriteria.has(c) ? 'is-on' : ''],
              style: { left: x - 17 + 'px', top: y - Math.min(layout.rowHeight(f.r1), 20) + 1 + 'px' },
              'aria-label': ctl.labels.filter,
              onPointerdown: (e: PointerEvent) => e.stopPropagation(),
              onClick: (e: MouseEvent) => {
                const b = (e.currentTarget as HTMLElement).getBoundingClientRect()
                ctl.dropdown.value = null
                ctl.filterMenu.value = { col: c, x: b.left, y: b.bottom }
              },
            }, '\u25BE'),
          )
        }
      }

      if (!editing && !ctl.readOnly.value && inPane(a.row, a.col)) {
        const rule = validationAt(sheet, a.row, a.col)
        if (rule && rule.type === 'list' && rule.dropdown !== false) {
          const x2 = hw + layout.colX(activeRange.c2 + 1)
          const y2 = hh + layout.rowY(activeRange.r2 + 1)
          const hgt = Math.min(layout.rowY(activeRange.r2 + 1) - layout.rowY(activeRange.r1), 24)
          out.push(
            h('button', {
              key: 'dd',
              type: 'button',
              tabindex: -1,
              'data-ui': '1',
              class: 'dsk-sheet__ddbtn',
              style: { left: x2 - 17 + 'px', top: y2 - hgt + 'px', height: hgt - 1 + 'px' },
              'aria-label': ctl.labels.dropdown,
              onPointerdown: (e: PointerEvent) => e.stopPropagation(),
              onClick: (e: MouseEvent) => {
                const b = (e.currentTarget as HTMLElement).getBoundingClientRect()
                const items = ctl.dropdownItems(a.row, a.col) ?? []
                ctl.filterMenu.value = null
                const width = Math.max(layout.colX(activeRange.c2 + 1) - layout.colX(activeRange.c1), 140)
                ctl.dropdown.value = { row: a.row, col: a.col, x: b.right - width, y: b.bottom, width, items }
              },
            }, '\u25BE'),
          )
        }
      }

      if (fr > 0 && (pane.key === 'top' || pane.key === 'corner')) {
        const x1 = pane.key === 'corner' ? 0 : hw + layout.colX(pane.c1)
        const x2 = hw + layout.colX(pane.c2 + 1)
        out.push(h('div', { key: 'fy', class: 'dsk-sheet__freeze is-h', style: { left: x1 + 'px', width: x2 - x1 + 'px', top: hh + layout.rowY(fr) - 1 + 'px' } }))
      }
      if (fc > 0 && (pane.key === 'left' || pane.key === 'corner')) {
        const y1 = pane.key === 'corner' ? 0 : hh + layout.rowY(pane.r1)
        const y2 = hh + layout.rowY(pane.r2 + 1)
        out.push(h('div', { key: 'fx', class: 'dsk-sheet__freeze is-v', style: { top: y1 + 'px', height: y2 - y1 + 'px', left: hw + layout.colX(fc) - 1 + 'px' } }))
      }
      return out
    }
  },
})
