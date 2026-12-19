import { defineComponent, h, type PropType, type VNode } from 'vue'
import type { SheetController } from './controller'

const HANDLES = ['nw', 'n', 'ne', 'e', 'se', 's', 'sw', 'w'] as const
type Handle = (typeof HANDLES)[number]

interface Gesture {
  id: string
  handle: Handle | 'move'
  startX: number
  startY: number
  box: { x: number; y: number; w: number; h: number }
  moved: boolean
}

const MIN_W = 80
const MIN_H = 60

/** The charts of the open sheet, floating over the cells: select, drag, resize, and open on a double click. */
export default defineComponent({
  name: 'SheetCharts',
  props: {
    ctl: { type: Object as PropType<SheetController>, required: true },
    hw: { type: Number, required: true },
    hh: { type: Number, required: true },
  },
  setup(props) {
    let gesture: Gesture | null = null

    const compute = (g: Gesture, dx: number, dy: number): { x: number; y: number; w: number; h: number } => {
      let { x, y, w, h } = g.box
      if (g.handle === 'move') return { x: Math.max(0, x + dx), y: Math.max(0, y + dy), w, h }
      if (g.handle.includes('e')) w = Math.max(MIN_W, w + dx)
      if (g.handle.includes('s')) h = Math.max(MIN_H, h + dy)
      if (g.handle.includes('w')) {
        const nw = Math.max(MIN_W, w - dx)
        x += w - nw
        w = nw
      }
      if (g.handle.includes('n')) {
        const nh = Math.max(MIN_H, h - dy)
        y += h - nh
        h = nh
      }
      return { x: Math.max(0, x), y: Math.max(0, y), w, h }
    }

    const begin = (ev: PointerEvent, id: string, handle: Gesture['handle']): void => {
      if (ev.button !== 0) return
      const { ctl } = props
      if (ctl.edit.value && !ctl.commitEdit(null)) return
      ctl.menu.value = null
      ctl.dropdown.value = null
      ctl.filterMenu.value = null
      ctl.selectedChart.value = id
      ev.preventDefault()
      ctl.focus()
      const chart = ctl.sheet.value.charts.find((c) => c.id === id)
      if (!chart || ctl.readOnly.value) return
      gesture = { id, handle, startX: ev.clientX, startY: ev.clientY, box: ctl.chartBox(chart), moved: false }
      try {
        ;(ev.currentTarget as HTMLElement).setPointerCapture(ev.pointerId)
      } catch {
        /* the pointer is already gone */
      }
    }

    const move = (ev: PointerEvent): void => {
      const g = gesture
      if (!g) return
      const dx = ev.clientX - g.startX
      const dy = ev.clientY - g.startY
      if (!g.moved && Math.abs(dx) + Math.abs(dy) < 4) return
      g.moved = true
      props.ctl.chartDraft.value = { id: g.id, ...compute(g, dx, dy) }
    }

    const end = (ev: PointerEvent): void => {
      const g = gesture
      gesture = null
      const { ctl } = props
      ctl.chartDraft.value = null
      if (g?.moved) {
        const b = compute(g, ev.clientX - g.startX, ev.clientY - g.startY)
        ctl.placeChart(g.id, b.x, b.y, b.w, b.h)
      }
      ctl.focus()
    }

    return () => {
      const { ctl, hw, hh } = props
      void ctl.layoutStamp.value
      void ctl.version.value
      const draft = ctl.chartDraft.value
      const charts = ctl.sheet.value.charts
      const selected = ctl.selectedChart.value
      const out: VNode[] = []
      for (const chart of charts) {
        const box = draft && draft.id === chart.id ? draft : ctl.chartBox(chart)
        const isSelected = selected === chart.id
        const kids: VNode[] = [h('div', { class: 'dsk-sheet__chart-svg', innerHTML: ctl.chartSvg(chart, Math.round(box.w), Math.round(box.h)) })]
        if (isSelected && !ctl.readOnly.value) {
          for (const k of HANDLES) kids.push(h('span', { class: ['dsk-sheet__handle', 'is-' + k], onPointerdown: (ev: PointerEvent) => {
                ev.stopPropagation()
                begin(ev, chart.id, k)
              }, onPointermove: move, onPointerup: end, onPointercancel: end }))
        }
        out.push(
          h(
            'div',
            {
              key: chart.id,
              class: ['dsk-sheet__chart', isSelected ? 'is-selected' : '', draft?.id === chart.id ? 'is-dragging' : ''],
              'data-ui': 'chart',
              role: 'img',
              'aria-label': chart.title ?? chart.type,
              style: { left: hw + box.x + 'px', top: hh + box.y + 'px', width: box.w + 'px', height: box.h + 'px' },
              onPointerdown: (ev: PointerEvent) => begin(ev, chart.id, 'move'),
              onPointermove: move,
              onPointerup: end,
              onPointercancel: end,
              onDblclick: () => ctl.openChart(chart.id),
            },
            kids,
          ),
        )
      }
      return out
    }
  },
})
