<script setup lang="ts">
import { computed, nextTick, ref, shallowRef } from 'vue'
import type { Sheet } from '../model/workbook'
import type { SheetController } from './controller'
import { ICONS } from './icons'
import MenuList from './MenuList.vue'
import type { MenuItem } from './menu'

const props = defineProps<{ ctl: SheetController }>()
const ctl = props.ctl
const t = computed(() => ctl.labels)
const renaming = shallowRef<Sheet | null>(null)
const draft = ref('')
const menu = ref<{ x: number; y: number; sheet: Sheet } | null>(null)
const field = ref<HTMLInputElement[]>()

const sheets = computed(() => {
  ctl.version.value
  return ctl.wb.sheets.filter((s) => !s.hidden)
})

const COLORS = ['', 'C0392B', 'E67E22', 'F1C40F', '27AE60', '2980B9', '8E44AD', '7F8C8D']

function startRename(s: Sheet): void {
  if (ctl.readOnly.value) return
  renaming.value = s
  draft.value = s.name
  nextTick(() => {
    const el = field.value?.[0]
    el?.focus()
    el?.select()
  })
}

function finishRename(keep: boolean): void {
  const s = renaming.value
  if (!s) return
  renaming.value = null
  if (keep && draft.value.trim() !== '') ctl.renameSheet(s, draft.value.trim())
  ctl.focus()
}

const items = computed<MenuItem[]>(() => {
  const m = menu.value
  if (!m) return []
  const s = m.sheet
  const wb = ctl.wb
  const ro = ctl.readOnly.value
  const i = wb.sheets.indexOf(s)
  const hidden = wb.sheets.filter((x) => x.hidden)
  const list: MenuItem[] = [
    { label: t.value.renameSheet, disabled: ro, action: () => startRename(s) },
    { label: t.value.duplicateSheet, disabled: ro, action: () => ctl.duplicateSheet(s) },
    { label: t.value.deleteSheet, disabled: ro || sheets.value.length < 2, danger: true, action: () => ctl.deleteSheet(s) },
    { divider: true },
    { label: t.value.moveLeft, disabled: ro || i === 0, action: () => ctl.moveSheet(s, -1) },
    { label: t.value.moveRight, disabled: ro || i === wb.sheets.length - 1, action: () => ctl.moveSheet(s, 1) },
    { label: t.value.hideSheet, disabled: ro || sheets.value.length < 2, action: () => ctl.hideSheet(s) },
    { divider: true },
    ...COLORS.map((c) => ({ label: c ? '#' + c : t.value.clear, swatch: c ? '#' + c : undefined, checked: (s.tabColor ?? '') === c, disabled: ro, action: () => ctl.setTabColor(s, c || undefined) })),
  ]
  if (hidden.length) list.push({ divider: true }, ...hidden.map((h) => ({ label: t.value.showSheet(h.name), disabled: ro, action: () => ctl.showSheet(h) })))
  return list
})

function onContext(ev: MouseEvent, s: Sheet): void {
  ev.preventDefault()
  menu.value = { x: ev.clientX, y: ev.clientY, sheet: s }
}

function onKey(ev: KeyboardEvent, i: number): void {
  const list = sheets.value
  if (ev.key === 'ArrowRight' || ev.key === 'ArrowLeft') {
    const n = list[(i + (ev.key === 'ArrowRight' ? 1 : list.length - 1)) % list.length]
    if (n) {
      ctl.openSheet(n)
      nextTick(() => (ev.target as HTMLElement).parentElement?.querySelector<HTMLElement>('[aria-selected="true"]')?.focus())
    }
  } else if (ev.key === 'F2') startRename(list[i]!)
}
</script>

<template>
  <div class="dsk-sheet__tabs">
    <button type="button" class="dsk-sheet__btn" :title="t.addSheet" :aria-label="t.addSheet" :disabled="ctl.readOnly.value" @click="ctl.addSheet(); ctl.focus()">
      <svg viewBox="0 0 24 24" aria-hidden="true"><path :d="ICONS.plus" /></svg>
    </button>
    <div class="dsk-sheet__tablist" role="tablist" :aria-label="t.sheets">
      <template v-for="(s, i) in sheets" :key="s.id">
        <input v-if="renaming === s" ref="field" v-model="draft" class="dsk-sheet__tabname" :aria-label="t.renameSheet" maxlength="31" @keydown.enter.prevent="finishRename(true)" @keydown.esc.prevent="finishRename(false)" @blur="finishRename(true)" />
        <button
          v-else
          type="button"
          role="tab"
          class="dsk-sheet__tab"
          :class="{ 'is-active': ctl.sheet.value === s }"
          :aria-selected="ctl.sheet.value === s"
          :style="s.tabColor ? { boxShadow: 'inset 0 -3px 0 #' + s.tabColor } : undefined"
          @click="ctl.openSheet(s)"
          @dblclick="startRename(s)"
          @contextmenu="onContext($event, s)"
          @keydown="onKey($event, i)"
        >
          {{ s.name }}
        </button>
      </template>
    </div>
    <MenuList v-if="menu" :items="items" :x="menu.x" :y="menu.y" @close="menu = null" />
  </div>
</template>
