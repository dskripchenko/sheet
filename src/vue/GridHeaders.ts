import { defineComponent, h, type PropType, type VNode } from 'vue'
import { MAX_COLS, MAX_ROWS, colName } from '../model/ref'
import type { Pane } from './pane'
import type { SheetController } from './controller'

/** The column letters and row numbers that belong to a pane, lit where the selection touches them. */
export default defineComponent({
  name: 'SheetHeaders',
  props: {
    ctl: { type: Object as PropType<SheetController>, required: true },
    pane: { type: Object as PropType<Pane>, required: true },
    hw: { type: Number, required: true },
    hh: { type: Number, required: true },
  },
  setup(props) {
    return () => {
      const { ctl, pane, hw, hh } = props
      if (hw === 0 && hh === 0) return []
      void ctl.layoutStamp.value
      const layout = ctl.layout.value
      const ranges = ctl.selection.value.ranges
      const out: VNode[] = []
      const cols = pane.key === 'top' || pane.key === 'corner'
      const rows = pane.key === 'left' || pane.key === 'corner'
      if (pane.key === 'corner') out.push(h('div', { class: 'dsk-sheet__corner', 'data-hdr': 'corner', style: { left: '0px', top: '0px', width: hw + 'px', height: hh + 'px' } }))
      if (cols) {
        for (let c = pane.c1; c <= pane.c2; c++) {
          const w = layout.colWidth(c)
          if (w === 0) continue
          const full = ranges.some((r) => r.r1 === 0 && r.r2 >= MAX_ROWS - 1 && c >= r.c1 && c <= r.c2)
          const hit = full || ranges.some((r) => c >= r.c1 && c <= r.c2)
          out.push(h('div', { key: 'c' + c, class: ['dsk-sheet__colhead', hit ? 'is-active' : '', full ? 'is-full' : ''], style: { left: hw + layout.colX(c) + 'px', top: '0px', width: w + 'px', height: hh + 'px' } }, colName(c)))
        }
      }
      if (rows) {
        for (let r = pane.r1; r <= pane.r2; r++) {
          const ht = layout.rowHeight(r)
          if (ht === 0) continue
          const full = ranges.some((x) => x.c1 === 0 && x.c2 >= MAX_COLS - 1 && r >= x.r1 && r <= x.r2)
          const hit = full || ranges.some((x) => r >= x.r1 && r <= x.r2)
          out.push(h('div', { key: 'r' + r, class: ['dsk-sheet__rowhead', hit ? 'is-active' : '', full ? 'is-full' : ''], style: { left: '0px', top: hh + layout.rowY(r) + 'px', width: hw + 'px', height: ht + 'px' } }, String(r + 1)))
        }
      }
      return out
    }
  },
})
