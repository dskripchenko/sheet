<script setup lang="ts">
import { computed, onBeforeUnmount, onMounted, ref, shallowRef, watch } from 'vue'
import { extendTo, selectAll, selectCell, selectCols, selectRows, addCell } from '../grid/selection'
import { MAX_ROWS, normalise, posName, rangeName, type Pos, type Range } from '../model/ref'
import type { PasteMode } from '../model/session'
import type { SheetController, EditState } from './controller'
import ChartsLayer from './ChartsLayer'
import GridCells from './GridCells'
import GridHeaders from './GridHeaders'
import GridOverlay from './GridOverlay'
import { fontOf, textWidth } from './measure'
import type { Pane } from './pane'

const props = withDefaults(defineProps<{ ctl: SheetController; headers?: boolean }>(), { headers: true })
const ctl = props.ctl

const scroller = ref<HTMLElement>()
const input = ref<HTMLTextAreaElement>()
const view = ref({ w: 800, h: 400 })
const scrollPos = ref({ top: 0, left: 0 })
const win = shallowRef({ r1: 0, r2: 40, c1: 0, c2: 20 })
const cursor = ref('')

const HEADER_H = 24
const hh = computed(() => (props.headers ? HEADER_H : 0))
const hw = computed(() => {
  ctl.layoutStamp.value
  return props.headers ? Math.max(38, String(ctl.layout.value.rows).length * 8 + 18) : 0
})

function frozen(): { fr: number; fc: number } {
  const l = ctl.layout.value
  const f = ctl.sheet.value.freeze
  return { fr: Math.min(f.rows, l.rows), fc: Math.min(f.cols, l.cols) }
}

function computeWindow(): void {
  const l = ctl.layout.value
  const { fr, fc } = frozen()
  const { top, left } = scrollPos.value
  const padY = 160
  const padX = 240
  const next = {
    r1: l.rowAt(Math.max(0, top + l.rowY(fr) - padY)),
    r2: l.rowAt(top + view.value.h - hh.value + padY),
    c1: l.colAt(Math.max(0, left + l.colX(fc) - padX)),
    c2: l.colAt(left + view.value.w - hw.value + padX),
  }
  const w = win.value
  if (next.r1 !== w.r1 || next.r2 !== w.r2 || next.c1 !== w.c1 || next.c2 !== w.c2) win.value = next
}

const panes = computed<Pane[]>(() => {
  ctl.layoutStamp.value
  const w = win.value
  const { fr, fc } = frozen()
  return [
    { key: 'main', r1: Math.max(w.r1, fr), r2: w.r2, c1: Math.max(w.c1, fc), c2: w.c2 },
    { key: 'top', r1: 0, r2: fr - 1, c1: Math.max(w.c1, fc), c2: w.c2 },
    { key: 'left', r1: Math.max(w.r1, fr), r2: w.r2, c1: 0, c2: fc - 1 },
    { key: 'corner', r1: 0, r2: fr - 1, c1: 0, c2: fc - 1 },
  ]
})

const contentStyle = computed(() => {
  ctl.layoutStamp.value
  const l = ctl.layout.value
  return { width: hw.value + l.width + 1 + 'px', height: hh.value + l.height + 1 + 'px' }
})

watch(() => ctl.layoutStamp.value, computeWindow)
watch(() => [hw.value, hh.value], computeWindow)

// Scrolling

let frame = 0
function onScroll(): void {
  const sc = scroller.value!
  scrollPos.value = { top: sc.scrollTop, left: sc.scrollLeft }
  if (!frame) {
    frame = requestAnimationFrame(() => {
      frame = 0
      computeWindow()
      const l = ctl.layout.value
      const sc2 = scroller.value
      if (!sc2) return
      const nearRows = sc2.scrollTop + sc2.clientHeight > hh.value + l.height - 160
      const nearCols = sc2.scrollLeft + sc2.clientWidth > hw.value + l.width - 240
      if ((nearRows || nearCols) && l.grow(nearRows ? 40 : 0, nearCols ? 8 : 0)) ctl.layoutStamp.value++
    })
  }
}

function reveal(p: Pos): void {
  const sc = scroller.value
  if (!sc) return
  const l = ctl.layout.value
  if (p.row >= l.rows - 2 || p.col >= l.cols - 2) {
    if (l.grow(p.row >= l.rows - 2 ? 30 : 0, p.col >= l.cols - 2 ? 6 : 0)) ctl.layoutStamp.value++
  }
  const { fr, fc } = frozen()
  const vw = sc.clientWidth - hw.value
  const vh = sc.clientHeight - hh.value
  if (p.col >= fc) {
    const x = l.colX(p.col)
    const w = l.colWidth(p.col)
    const fW = l.colX(fc)
    if (x - sc.scrollLeft < fW) sc.scrollLeft = Math.max(0, x - fW)
    else if (x + w - sc.scrollLeft > vw) sc.scrollLeft = x + w - vw
  }
  if (p.row >= fr) {
    const y = l.rowY(p.row)
    const h = l.rowHeight(p.row)
    const fH = l.rowY(fr)
    if (y - sc.scrollTop < fH) sc.scrollTop = Math.max(0, y - fH)
    else if (y + h - sc.scrollTop > vh) sc.scrollTop = y + h - vh
  }
}

let observer: ResizeObserver | undefined
onMounted(() => {
  const sc = scroller.value!
  const measure = (): void => {
    view.value = { w: sc.clientWidth, h: sc.clientHeight }
    computeWindow()
  }
  measure()
  if (typeof ResizeObserver !== 'undefined') {
    observer = new ResizeObserver(measure)
    observer.observe(sc)
  }
  ctl.reveal = reveal
  ctl.focus = () => input.value?.focus({ preventScroll: true })
})

onBeforeUnmount(() => {
  observer?.disconnect()
  cancelAnimationFrame(frame)
  cancelAnimationFrame(autoFrame)
  ctl.reveal = () => undefined
  ctl.focus = () => undefined
})

// Where things are on screen

function viewBox(row: number, col: number): { x: number; y: number; w: number; h: number } {
  const l = ctl.layout.value
  const { fr, fc } = frozen()
  const m = ctl.sheet.value.mergeAt({ row, col })
  const r1 = m ? m.r1 : row
  const c1 = m ? m.c1 : col
  const r2 = m ? m.r2 : row
  const c2 = m ? m.c2 : col
  const x = hw.value + l.colX(c1) - (c1 < fc ? 0 : scrollPos.value.left)
  const y = hh.value + l.rowY(r1) - (r1 < fr ? 0 : scrollPos.value.top)
  return { x, y, w: l.colX(c2 + 1) - l.colX(c1), h: l.rowY(r2 + 1) - l.rowY(r1) }
}

interface Hit {
  area: 'cell' | 'col' | 'row' | 'corner'
  row: number
  col: number
  /** Content coordinates under the pointer. */
  cx: number
  cy: number
}

function hitAt(clientX: number, clientY: number): Hit {
  const sc = scroller.value!
  const rect = sc.getBoundingClientRect()
  const px = clientX - rect.left
  const py = clientY - rect.top
  const l = ctl.layout.value
  const { fr, fc } = frozen()
  const xc = px - hw.value
  const yc = py - hh.value
  const fW = l.colX(fc)
  const fH = l.rowY(fr)
  const cx = xc >= 0 && xc < fW ? xc : xc + scrollPos.value.left
  const cy = yc >= 0 && yc < fH ? yc : yc + scrollPos.value.top
  const inCol = props.headers && py < hh.value
  const inRow = props.headers && px < hw.value
  return { area: inCol && inRow ? 'corner' : inCol ? 'col' : inRow ? 'row' : 'cell', row: l.rowAt(cy), col: l.colAt(cx), cx, cy }
}

/** The column or row whose edge sits under the pointer in a header, for resizing. */
function edgeOf(h: Hit): number | undefined {
  const l = ctl.layout.value
  if (h.area === 'col') {
    if (Math.abs(h.cx - l.colX(h.col + 1)) <= 4 && l.colWidth(h.col) > 0) return h.col
    if (Math.abs(h.cx - l.colX(h.col)) <= 4 && h.col > 0) return l.visibleCol(h.col - 1, -1)
  } else if (h.area === 'row') {
    if (Math.abs(h.cy - l.rowY(h.row + 1)) <= 3 && l.rowHeight(h.row) > 0) return h.row
    if (Math.abs(h.cy - l.rowY(h.row)) <= 3 && h.row > 0) return l.visibleRow(h.row - 1, -1)
  }
  return undefined
}

// Pointer

type Drag =
  | { kind: 'cells' }
  | { kind: 'rows'; from: number }
  | { kind: 'cols'; from: number }
  | { kind: 'resize'; axis: 'col' | 'row'; index: number; list: number[]; startPx: number; size: number; edge: number }
  | { kind: 'fill'; src: Range; target?: { dir: 'down' | 'up' | 'right' | 'left'; count: number } }
  | { kind: 'point'; anchor: Pos }

let drag: Drag | null = null
let moved = false
let lastPointer = { x: 0, y: 0 }
let autoFrame = 0
let token: { start: number; end: number } | null = null

function editor(e: EditState): HTMLTextAreaElement | null {
  return e.from === 'grid' ? (input.value ?? null) : ctl.barInput
}

// The reference last written is replaced by the next click only while the
// caret still sits right after it; typing or moving the caret ends it.
function liveToken(e: EditState, caret: number): { start: number; end: number } | null {
  return token && caret === token.end && token.end <= e.text.length ? token : null
}

function pointingAllowed(e: EditState): boolean {
  if (!e.text.startsWith('=')) return false
  const el = editor(e)
  const caret = el?.selectionStart ?? e.text.length
  if (liveToken(e, caret)) return true
  return /[=(,+\-*/^&<>:;]$/.test(e.text.slice(0, caret))
}

function writeRef(name: string): void {
  const e = ctl.edit.value
  const el = e && editor(e)
  if (!e || !el) return
  const caret = el.selectionStart ?? e.text.length
  const live = liveToken(e, caret)
  const start = live ? live.start : caret
  const end = live ? live.end : caret
  const next = e.text.slice(0, start) + name + e.text.slice(end)
  token = { start, end: start + name.length }
  ctl.updateEdit(next)
  el.value = next
  el.focus({ preventScroll: true })
  el.setSelectionRange(token.end, token.end)
}

function onPointerdown(ev: PointerEvent): void {
  if (ev.button !== 0) return
  const target = ev.target as HTMLElement
  if (target.closest('[data-ui]')) return
  const sc = scroller.value!
  const rect = sc.getBoundingClientRect()
  if (ev.clientX - rect.left >= sc.clientWidth || ev.clientY - rect.top >= sc.clientHeight) return
  ev.preventDefault()
  const h = hitAt(ev.clientX, ev.clientY)
  const sheet = ctl.sheet.value
  moved = false
  lastPointer = { x: ev.clientX, y: ev.clientY }
  const sel = ctl.selection.value
  const edit = ctl.edit.value
  if (edit) {
    if (h.area === 'cell' && pointingAllowed(edit)) {
      const p = { row: h.row, col: h.col }
      writeRef(posName(p))
      drag = { kind: 'point', anchor: p }
      capture(ev)
      return
    }
    if (!ctl.commitEdit(null)) {
      input.value?.focus({ preventScroll: true })
      return
    }
  }
  token = null
  ctl.dropdown.value = null
  ctl.filterMenu.value = null
  ctl.menu.value = null
  input.value?.focus({ preventScroll: true })
  const additive = ev.ctrlKey || ev.metaKey
  if (h.area === 'corner') {
    ctl.select(selectAll())
    return
  }
  if (h.area === 'col') {
    const edge = edgeOf(h)
    if (edge !== undefined && !ctl.readOnly.value) {
      const list = ctl.colsOf(edge)
      drag = { kind: 'resize', axis: 'col', index: edge, list, startPx: ev.clientX, size: ctl.layout.value.colWidth(edge), edge: ctl.layout.value.colX(edge + 1) }
      capture(ev)
      return
    }
    const from = ev.shiftKey ? sel.anchor.col : h.col
    ctl.select(selectCols(from, h.col, additive ? sel : undefined))
    drag = { kind: 'cols', from }
    capture(ev)
    return
  }
  if (h.area === 'row') {
    const edge = edgeOf(h)
    if (edge !== undefined && !ctl.readOnly.value) {
      const list = ctl.rowsOf(edge)
      drag = { kind: 'resize', axis: 'row', index: edge, list, startPx: ev.clientY, size: ctl.layout.value.rowHeight(edge), edge: ctl.layout.value.rowY(edge + 1) }
      capture(ev)
      return
    }
    const from = ev.shiftKey ? sel.anchor.row : h.row
    ctl.select(selectRows(from, h.row, additive ? sel : undefined))
    drag = { kind: 'rows', from }
    capture(ev)
    return
  }
  if (target.dataset.fill) {
    const r = normalise(sel.ranges[sel.ranges.length - 1]!)
    drag = { kind: 'fill', src: r }
    capture(ev)
    return
  }
  const p = { row: h.row, col: h.col }
  if (ev.shiftKey) ctl.select(extendTo(sel, sheet, p))
  else if (additive) ctl.select(addCell(sel, sheet, p))
  else ctl.select(selectCell(sheet, p))
  drag = { kind: 'cells' }
  if (ev.pointerType !== 'touch') capture(ev)
}

function capture(ev: PointerEvent): void {
  try {
    scroller.value?.setPointerCapture(ev.pointerId)
  } catch {
    /* the pointer is already gone */
  }
}

function dragTo(x: number, y: number): void {
  const d = drag
  if (!d) return
  const sheet = ctl.sheet.value
  const h = hitAt(x, y)
  const p = { row: h.row, col: h.col }
  if (d.kind === 'cells') ctl.select(extendTo(ctl.selection.value, sheet, p))
  else if (d.kind === 'cols') ctl.select(selectCols(d.from, h.col))
  else if (d.kind === 'rows') ctl.select(selectRows(d.from, h.row))
  else if (d.kind === 'point') writeRef(rangeName(normalise({ r1: d.anchor.row, c1: d.anchor.col, r2: p.row, c2: p.col })))
  else if (d.kind === 'resize') {
    const delta = d.axis === 'col' ? x - d.startPx : y - d.startPx
    const size = Math.max(0, d.size + delta)
    const at = d.axis === 'col' ? viewBox(0, d.index).x + size : viewBox(d.index, 0).y + size
    ctl.guide.value = { axis: d.axis, at }
  } else if (d.kind === 'fill') {
    const s = d.src
    const dRow = p.row > s.r2 ? p.row - s.r2 : p.row < s.r1 ? p.row - s.r1 : 0
    const dCol = p.col > s.c2 ? p.col - s.c2 : p.col < s.c1 ? p.col - s.c1 : 0
    if (dRow === 0 && dCol === 0) {
      d.target = undefined
      ctl.dragPreview.value = null
      return
    }
    if (Math.abs(dRow) >= Math.abs(dCol) && dRow !== 0) {
      d.target = { dir: dRow > 0 ? 'down' : 'up', count: Math.abs(dRow) }
      ctl.dragPreview.value = dRow > 0 ? { ...s, r2: s.r2 + dRow } : { ...s, r1: s.r1 + dRow }
    } else {
      d.target = { dir: dCol > 0 ? 'right' : 'left', count: Math.abs(dCol) }
      ctl.dragPreview.value = dCol > 0 ? { ...s, c2: s.c2 + dCol } : { ...s, c1: s.c1 + dCol }
    }
  }
}

function autoScroll(): void {
  autoFrame = 0
  const sc = scroller.value
  if (!sc || !drag || (drag.kind !== 'cells' && drag.kind !== 'fill' && drag.kind !== 'point' && drag.kind !== 'cols' && drag.kind !== 'rows')) return
  const rect = sc.getBoundingClientRect()
  const l = ctl.layout.value
  const { fr, fc } = frozen()
  const minX = rect.left + hw.value + l.colX(fc)
  const maxX = rect.left + sc.clientWidth
  const minY = rect.top + hh.value + l.rowY(fr)
  const maxY = rect.top + sc.clientHeight
  const dx = lastPointer.x < minX && drag.kind !== 'rows' ? lastPointer.x - minX : lastPointer.x > maxX && drag.kind !== 'rows' ? lastPointer.x - maxX : 0
  const dy = lastPointer.y < minY && drag.kind !== 'cols' ? lastPointer.y - minY : lastPointer.y > maxY && drag.kind !== 'cols' ? lastPointer.y - maxY : 0
  if (dx || dy) {
    const before = sc.scrollTop + sc.scrollLeft
    sc.scrollLeft += Math.sign(dx) * Math.min(40, Math.abs(dx) / 2 + 4)
    sc.scrollTop += Math.sign(dy) * Math.min(40, Math.abs(dy) / 2 + 4)
    if (dy > 0 && sc.scrollTop + sc.clientHeight > hh.value + l.height - 40 && l.grow(20, 0)) ctl.layoutStamp.value++
    if (dx > 0 && sc.scrollLeft + sc.clientWidth > hw.value + l.width - 60 && l.grow(0, 4)) ctl.layoutStamp.value++
    if (sc.scrollTop + sc.scrollLeft !== before) dragTo(lastPointer.x, lastPointer.y)
    autoFrame = requestAnimationFrame(autoScroll)
  }
}

function onPointermove(ev: PointerEvent): void {
  if (!drag) {
    if (ev.buttons === 0) updateCursor(ev)
    return
  }
  if (Math.abs(ev.clientX - lastPointer.x) + Math.abs(ev.clientY - lastPointer.y) > 3) moved = true
  lastPointer = { x: ev.clientX, y: ev.clientY }
  dragTo(ev.clientX, ev.clientY)
  if (!autoFrame) autoFrame = requestAnimationFrame(autoScroll)
}

function updateCursor(ev: PointerEvent): void {
  if (!props.headers || ctl.readOnly.value) {
    cursor.value = ''
    return
  }
  const h = hitAt(ev.clientX, ev.clientY)
  const edge = edgeOf(h)
  cursor.value = edge === undefined ? '' : h.area === 'col' ? 'col-resize' : 'row-resize'
}

function onPointerup(ev: PointerEvent): void {
  const d = drag
  drag = null
  cancelAnimationFrame(autoFrame)
  autoFrame = 0
  try {
    scroller.value?.releasePointerCapture(ev.pointerId)
  } catch {
    /* not captured */
  }
  if (!d) return
  const sheet = ctl.sheet.value
  if (d.kind === 'resize') {
    ctl.guide.value = null
    const delta = d.axis === 'col' ? ev.clientX - d.startPx : ev.clientY - d.startPx
    if (Math.abs(delta) > 0) {
      if (d.axis === 'col') ctl.setColWidthPx(d.list, Math.max(0, d.size + delta))
      else ctl.setRowHeightPx(d.list, Math.max(0, d.size + delta))
    }
  } else if (d.kind === 'fill') {
    ctl.dragPreview.value = null
    if (d.target) {
      const t = d.target
      const src = d.src
      try {
        const out = ctl.session.fill(sheet, src, t.dir, t.count)
        ctl.select({ ranges: [{ r1: Math.min(src.r1, out.r1), c1: Math.min(src.c1, out.c1), r2: Math.max(src.r2, out.r2), c2: Math.max(src.c2, out.c2) }], anchor: { row: src.r1, col: src.c1 }, focus: { row: Math.max(src.r2, out.r2), col: Math.max(src.c2, out.c2) }, active: { row: src.r1, col: src.c1 } })
      } catch (e) {
        ctl.notify(e instanceof Error ? e.message : String(e))
      }
    }
  } else if (d.kind === 'cells' && !moved) {
    const link = ctl.view(ctl.active.row, ctl.active.col).link
    if (link && (ctl.readOnly.value || ev.ctrlKey || ev.metaKey)) ctl.openLink(link)
  }
  input.value?.focus({ preventScroll: true })
}

function onDblclick(ev: MouseEvent): void {
  const target = ev.target as HTMLElement
  if (target.closest('[data-ui]')) return
  const h = hitAt(ev.clientX, ev.clientY)
  if (h.area === 'col' && !ctl.readOnly.value) {
    const edge = edgeOf(h)
    if (edge !== undefined) ctl.autosize(ctl.colsOf(edge))
  } else if (h.area === 'row' && !ctl.readOnly.value) {
    const edge = edgeOf(h)
    if (edge !== undefined) ctl.setRowHeightPx(ctl.rowsOf(edge), 20)
  } else if (h.area === 'cell') {
    if (ctl.startEdit({ mode: 'edit' })) caretToEnd()
  }
}

function onContextmenu(ev: MouseEvent): void {
  ev.preventDefault()
  const target = ev.target as HTMLElement
  if (target.closest('[data-ui]')) return
  const h = hitAt(ev.clientX, ev.clientY)
  if (ctl.edit.value && !ctl.commitEdit(null)) return
  const sheet = ctl.sheet.value
  const sel = ctl.selection.value
  if (h.area === 'cell') {
    if (!ctl.isSelected({ row: h.row, col: h.col })) ctl.select(selectCell(sheet, { row: h.row, col: h.col }))
  } else if (h.area === 'col') {
    if (!sel.ranges.some((r) => r.r1 === 0 && r.r2 >= MAX_ROWS - 1 && h.col >= r.c1 && h.col <= r.c2)) ctl.select(selectCols(h.col, h.col))
  } else if (h.area === 'row') {
    if (!sel.ranges.some((r) => r.c1 === 0 && r.c2 >= 16383 && h.row >= r.r1 && h.row <= r.r2)) ctl.select(selectRows(h.row, h.row))
  } else ctl.select(selectAll())
  ctl.dropdown.value = null
  ctl.filterMenu.value = null
  ctl.menu.value = { x: ev.clientX, y: ev.clientY, kind: h.area }
  input.value?.focus({ preventScroll: true })
}

// Keyboard

let pasteMode: PasteMode = 'all'

function caretToEnd(): void {
  queueMicrotask(() => {
    const el = input.value
    if (el) {
      el.focus({ preventScroll: true })
      el.setSelectionRange(el.value.length, el.value.length)
    }
  })
}

function pageRows(): number {
  const l = ctl.layout.value
  const h = view.value.h - hh.value
  return Math.max(1, Math.floor(h / Math.max(1, l.rowHeight(Math.max(0, ctl.active.row)) || 20)) - 1)
}

function onKeydown(ev: KeyboardEvent): void {
  if (ev.isComposing || ev.keyCode === 229) return
  const mod = ev.ctrlKey || ev.metaKey
  const edit = ctl.edit.value
  const key = ev.key
  if (edit) {
    if (key === 'Enter') {
      ev.preventDefault()
      if (ev.altKey) {
        const el = input.value!
        const a = el.selectionStart
        const b = el.selectionEnd
        el.value = el.value.slice(0, a) + '\n' + el.value.slice(b)
        el.setSelectionRange(a + 1, a + 1)
        ctl.updateEdit(el.value)
      } else ctl.commitEdit(mod ? null : ev.shiftKey ? 'up' : 'down')
    } else if (key === 'Tab') {
      ev.preventDefault()
      ctl.commitEdit(ev.shiftKey ? 'left' : 'right')
    } else if (key === 'Escape') {
      ev.preventDefault()
      token = null
      ctl.cancelEdit()
    } else if (key === 'F2') {
      ev.preventDefault()
      ctl.setEditMode(edit.mode === 'edit' ? 'enter' : 'edit')
    } else if (edit.mode === 'enter' && !mod && !ev.altKey && key.startsWith('Arrow') && !(ev.shiftKey && (key === 'ArrowLeft' || key === 'ArrowRight'))) {
      ev.preventDefault()
      if (ctl.commitEdit(null)) ctl.moveBy(key === 'ArrowDown' ? 1 : key === 'ArrowUp' ? -1 : 0, key === 'ArrowRight' ? 1 : key === 'ArrowLeft' ? -1 : 0, false)
    } else if (mod && key.toLowerCase() === 'z') {
      ev.preventDefault()
    }
    return
  }
  if (ctl.selectedChart.value && !mod) {
    if (key === 'Delete' || key === 'Backspace') {
      ev.preventDefault()
      ctl.removeChart(ctl.selectedChart.value)
      return
    }
    if (key === 'Escape') {
      ctl.selectedChart.value = null
      return
    }
  }
  const shift = ev.shiftKey
  const move = (dr: number, dc: number): void => {
    ev.preventDefault()
    ctl.moveBy(dr, dc, shift, mod)
  }
  if (mod) {
    switch (key.toLowerCase()) {
      case 'z':
        ev.preventDefault()
        if (shift) ctl.redo()
        else ctl.undo()
        return
      case 'y':
        ev.preventDefault()
        ctl.redo()
        return
      case 'b':
        ev.preventDefault()
        ctl.toggle('bold')
        return
      case 'i':
        ev.preventDefault()
        ctl.toggle('italic')
        return
      case 'u':
        ev.preventDefault()
        ctl.toggle('underline')
        return
      case '5':
        ev.preventDefault()
        ctl.toggle('strike')
        return
      case 'a':
        ev.preventDefault()
        ctl.selectEverything()
        return
      case 'd':
        ev.preventDefault()
        ctl.fillSelection('down')
        return
      case 'r':
        ev.preventDefault()
        ctl.fillSelection('right')
        return
      case 'f':
        ev.preventDefault()
        ctl.openFind(false)
        return
      case 'h':
        ev.preventDefault()
        ctl.openFind(true)
        return
      case 'k':
        ev.preventDefault()
        if (!ctl.readOnly.value) ctl.dialog.value = 'link'
        return
      case 'v':
        pasteMode = shift ? 'values' : 'all'
        return
      case 'home':
        ev.preventDefault()
        ctl.moveTo({ row: 0, col: 0 }, shift)
        return
      case 'end': {
        ev.preventDefault()
        const u = ctl.sheet.value.usedRange()
        ctl.moveTo(u ? { row: u.r2, col: u.c2 } : { row: 0, col: 0 }, shift)
        return
      }
      case ' ': {
        ev.preventDefault()
        const c = ctl.active.col
        ctl.select(selectCols(c, c))
        return
      }
      default:
    }
  }
  switch (key) {
    case 'ArrowUp':
      return move(-1, 0)
    case 'ArrowDown':
      return move(1, 0)
    case 'ArrowLeft':
      return move(0, -1)
    case 'ArrowRight':
      return move(0, 1)
    case 'PageDown':
      ev.preventDefault()
      return ctl.page(1, pageRows(), shift)
    case 'PageUp':
      ev.preventDefault()
      return ctl.page(-1, pageRows(), shift)
    case 'Home':
      ev.preventDefault()
      return ctl.moveTo({ row: ctl.active.row, col: 0 }, shift)
    case 'Tab':
      ev.preventDefault()
      return ctl.step('col', shift)
    case 'Enter':
      ev.preventDefault()
      return ctl.step('row', shift)
    case 'F2':
      ev.preventDefault()
      if (ctl.startEdit({ mode: 'edit' })) caretToEnd()
      return
    case 'Delete':
    case 'Backspace':
      ev.preventDefault()
      ctl.clearSelection()
      return
    case 'Escape':
      ctl.clipMark.value = null
      ctl.menu.value = null
      ctl.dropdown.value = null
      ctl.filterMenu.value = null
      return
    case ' ':
      if (shift) {
        ev.preventDefault()
        const r = ctl.active.row
        ctl.select(selectRows(r, r))
        return
      }
      break
    default:
  }
  if (key.length === 1 && !mod && !ev.altKey) {
    if (!ctl.startEdit({ text: '', mode: 'enter' })) ev.preventDefault()
  }
}

function onCompositionstart(): void {
  if (!ctl.edit.value) ctl.startEdit({ text: '', mode: 'enter' })
}

function onInput(): void {
  const el = input.value!
  token = null
  if (!ctl.edit.value) {
    if (!ctl.startEdit({ text: el.value, mode: 'enter' })) el.value = ''
    return
  }
  ctl.updateEdit(el.value)
}

function onCopy(ev: ClipboardEvent, cut: boolean): void {
  if (ctl.edit.value) return
  ev.preventDefault()
  const r = ctl.copySelection(cut)
  if (r && ev.clipboardData) {
    ev.clipboardData.setData('text/plain', r.text)
    ev.clipboardData.setData('text/html', r.html)
  }
}

function onPaste(ev: ClipboardEvent): void {
  if (ctl.edit.value) return
  ev.preventDefault()
  const text = ev.clipboardData?.getData('text/plain') ?? ''
  const mode = pasteMode
  pasteMode = 'all'
  if (text !== '') ctl.paste(text, mode)
}

function onBlur(ev: FocusEvent): void {
  const e = ctl.edit.value
  if (!e || e.from !== 'grid') return
  const next = ev.relatedTarget as Node | null
  const host = scroller.value?.closest('.dsk-sheet')
  if (next && host?.contains(next)) return
  ctl.commitEdit(null)
}

// The cell editor and the text field that receives typing

watch(
  () => ctl.editSeq.value,
  () => {
    const el = input.value
    if (!el) return
    const e = ctl.edit.value
    el.value = e ? e.text : ''
    token = null
    if (e && e.from === 'grid') {
      el.focus({ preventScroll: true })
      if (e.mode === 'edit') caretToEnd()
    }
  },
)

watch(
  () => ctl.edit.value?.text,
  (t) => {
    const el = input.value
    if (el && t !== undefined && el.value !== t) el.value = t
  },
)

const inputStyle = computed(() => {
  ctl.layoutStamp.value
  scrollPos.value
  const a = ctl.active
  const b = viewBox(a.row, a.col)
  const e = ctl.edit.value
  const maxX = Math.max(0, view.value.w - 2)
  const maxY = Math.max(0, view.value.h - 2)
  if (!e || e.from !== 'grid') {
    return { left: Math.min(Math.max(b.x, 0), maxX) + 'px', top: Math.min(Math.max(b.y, 0), maxY) + 'px', width: '1px', height: '1px', opacity: '0' }
  }
  const st = ctl.styleAt(e.row, e.col)
  const lines = e.text.split('\n')
  const tw = textWidth(e.text, st)
  const width = Math.max(b.w, Math.min(tw + 30, Math.max(b.w, view.value.w - b.x - 4)))
  const lineH = Math.round(((st.size ?? 11) * 96) / 72 * 1.35)
  return {
    left: b.x + 'px',
    top: b.y + 'px',
    width: width + 'px',
    height: Math.max(b.h, lines.length * lineH + 4) + 'px',
    font: fontOf(st),
    textAlign: st.align && st.align !== 'justify' ? st.align : undefined,
  }
})

const editing = computed(() => ctl.edit.value?.from === 'grid')

const guideStyle = computed(() => {
  const g = ctl.guide.value
  if (!g) return undefined
  return g.axis === 'col' ? { left: g.at + 'px', top: '0', bottom: '0' } : { top: g.at + 'px', left: '0', right: '0' }
})

const announce = computed(() => {
  ctl.version.value
  const a = ctl.active
  return `${ctl.selectionName}: ${ctl.view(a.row, a.col).text}`
})
</script>

<template>
  <div class="dsk-sheet__grid" :class="{ 'is-readonly': ctl.readOnly.value }" role="grid" :aria-label="ctl.labels.grid" :aria-readonly="ctl.readOnly.value">
    <div
      ref="scroller"
      class="dsk-sheet__scroller"
      :style="{ cursor: cursor || undefined }"
      @scroll.passive="onScroll"
      @pointerdown="onPointerdown"
      @pointermove="onPointermove"
      @pointerup="onPointerup"
      @pointercancel="onPointerup"
      @dblclick="onDblclick"
      @contextmenu="onContextmenu"
    >
      <div class="dsk-sheet__content" :style="contentStyle">
        <div v-for="p in panes" :key="p.key" class="dsk-sheet__pane" :class="'is-' + p.key">
          <GridCells :ctl="ctl" :pane="p" :hw="hw" :hh="hh" />
          <GridHeaders :ctl="ctl" :pane="p" :hw="hw" :hh="hh" />
          <GridOverlay :ctl="ctl" :pane="p" :hw="hw" :hh="hh" />
        </div>
        <ChartsLayer :ctl="ctl" :hw="hw" :hh="hh" />
      </div>
    </div>
    <div v-if="guideStyle" class="dsk-sheet__guide" :class="'is-' + ctl.guide.value!.axis" :style="guideStyle" />
    <textarea
      ref="input"
      class="dsk-sheet__input"
      :class="{ 'is-editing': editing }"
      :style="inputStyle"
      :readonly="ctl.readOnly.value"
      :aria-label="ctl.labels.grid"
      rows="1"
      spellcheck="false"
      autocomplete="off"
      autocapitalize="off"
      @keydown="onKeydown"
      @input="onInput"
      @compositionstart="onCompositionstart"
      @copy="onCopy($event, false)"
      @cut="onCopy($event, true)"
      @paste="onPaste"
      @blur="onBlur"
    />
    <div class="dsk-sheet__sr" aria-live="polite">{{ announce }}</div>
  </div>
</template>
