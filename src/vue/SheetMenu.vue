<script setup lang="ts">
import { computed } from 'vue'
import type { SheetController } from './controller'
import FilterMenu from './FilterMenu.vue'
import MenuList from './MenuList.vue'
import type { MenuItem } from './menu'

const props = defineProps<{ ctl: SheetController }>()
const ctl = props.ctl
const t = computed(() => ctl.labels)

function clipboard(kind: 'copy' | 'cut'): void {
  ctl.focus()
  document.execCommand(kind)
}

async function paste(mode: 'all' | 'values' | 'formats'): Promise<void> {
  try {
    const text = await navigator.clipboard.readText()
    ctl.paste(text, mode)
  } catch {
    ctl.notify(t.value.pasteBlocked)
  }
  ctl.focus()
}

const items = computed<MenuItem[]>(() => {
  const m = ctl.menu.value
  if (!m) return []
  const ro = ctl.readOnly.value
  const mod = /Mac|iPhone|iPad/.test(navigator.platform) ? '\u2318' : 'Ctrl+'
  const clip: MenuItem[] = [
    { label: t.value.cut, hint: mod + 'X', disabled: ro, action: () => clipboard('cut') },
    { label: t.value.copy, hint: mod + 'C', action: () => clipboard('copy') },
    { label: t.value.paste, hint: mod + 'V', disabled: ro, action: () => void paste('all') },
    { label: t.value.pasteValues, disabled: ro, action: () => void paste('values') },
    { label: t.value.pasteFormats, disabled: ro, action: () => void paste('formats') },
    { divider: true },
  ]
  if (m.kind === 'row') {
    return [
      ...clip,
      { label: t.value.insertRowAbove, disabled: ro, action: () => ctl.insert('row', false) },
      { label: t.value.insertRowBelow, disabled: ro, action: () => ctl.insert('row', true) },
      { label: t.value.deleteRows, disabled: ro, danger: true, action: () => ctl.remove('row') },
      { divider: true },
      { label: t.value.hideRows, disabled: ro, action: () => ctl.hide('row') },
      { label: t.value.showHidden, disabled: ro, action: () => ctl.showHidden('row') },
      { label: t.value.clearContents, disabled: ro, action: () => ctl.clearSelection() },
    ]
  }
  if (m.kind === 'col') {
    return [
      ...clip,
      { label: t.value.insertColLeft, disabled: ro, action: () => ctl.insert('col', false) },
      { label: t.value.insertColRight, disabled: ro, action: () => ctl.insert('col', true) },
      { label: t.value.deleteCols, disabled: ro, danger: true, action: () => ctl.remove('col') },
      { divider: true },
      { label: t.value.resizeColumn, disabled: ro, action: () => ctl.autosize(ctl.colsOf(ctl.active.col)) },
      { label: t.value.hideCols, disabled: ro, action: () => ctl.hide('col') },
      { label: t.value.showHidden, disabled: ro, action: () => ctl.showHidden('col') },
      { label: t.value.sortAsc, disabled: ro, action: () => ctl.sortSelection(true) },
      { label: t.value.sortDesc, disabled: ro, action: () => ctl.sortSelection(false) },
      { label: t.value.clearContents, disabled: ro, action: () => ctl.clearSelection() },
    ]
  }
  if (m.kind === 'corner') return clip.slice(0, 2)
  return [
    ...clip,
    { label: t.value.insertRowAbove, disabled: ro, action: () => ctl.insert('row', false) },
    { label: t.value.insertColLeft, disabled: ro, action: () => ctl.insert('col', false) },
    { label: t.value.deleteRows, disabled: ro, danger: true, action: () => ctl.remove('row') },
    { label: t.value.deleteCols, disabled: ro, danger: true, action: () => ctl.remove('col') },
    { divider: true },
    { label: t.value.link, disabled: ro, action: () => (ctl.dialog.value = 'link') },
    { label: t.value.sortAsc, disabled: ro, action: () => ctl.sortSelection(true) },
    { label: t.value.sortDesc, disabled: ro, action: () => ctl.sortSelection(false) },
    { divider: true },
    { label: t.value.clearContents, disabled: ro, action: () => ctl.clearSelection() },
    { label: t.value.clearFormat, disabled: ro, action: () => ctl.clearSelection('formats') },
  ]
})

const listItems = computed<MenuItem[]>(() => {
  const d = ctl.dropdown.value
  if (!d) return []
  const here = ctl.inputOf(d.row, d.col)
  return d.items.map((text) => ({ label: text, checked: text === here, action: () => ctl.pick(d.row, d.col, text) }))
})

function close(): void {
  ctl.menu.value = null
  ctl.dropdown.value = null
  ctl.filterMenu.value = null
  ctl.focus()
}
</script>

<template>
  <MenuList v-if="ctl.menu.value" :items="items" :x="ctl.menu.value.x" :y="ctl.menu.value.y" @close="close" />
  <MenuList v-if="ctl.dropdown.value" :items="listItems" :x="ctl.dropdown.value.x" :y="ctl.dropdown.value.y" :min-width="ctl.dropdown.value.width" @close="close" />
  <FilterMenu v-if="ctl.filterMenu.value" :ctl="ctl" :col="ctl.filterMenu.value.col" :x="ctl.filterMenu.value.x" :y="ctl.filterMenu.value.y" @close="close" />
</template>
