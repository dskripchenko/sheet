<script setup lang="ts">
import { computed, onBeforeUnmount, onMounted, ref } from 'vue'
import { columnValues } from '../grid/filter'
import type { SheetController } from './controller'

const props = defineProps<{ ctl: SheetController; col: number; x: number; y: number }>()
const emit = defineEmits<{ (e: 'close'): void }>()
const ctl = props.ctl
const root = ref<HTMLElement>()
const query = ref('')
const pos = ref({ x: props.x, y: props.y })

const values = computed(() => {
  const range = ctl.sheet.value.filter
  return range ? columnValues(ctl.session, ctl.sheet.value, range, props.col, ctl.formatLocale) : []
})
const excluded = ref(new Set<string>(ctl.filterCriteria.get(props.col) ?? []))
const shown = computed(() => values.value.filter((v) => v.text.toLowerCase().includes(query.value.toLowerCase())))
const allOn = computed(() => shown.value.every((v) => !excluded.value.has(v.text)))

function toggle(text: string): void {
  const next = new Set(excluded.value)
  if (next.has(text)) next.delete(text)
  else next.add(text)
  excluded.value = next
}

function toggleAll(): void {
  const next = new Set(excluded.value)
  for (const v of shown.value) {
    if (allOn.value) next.add(v.text)
    else next.delete(v.text)
  }
  excluded.value = next
}

function apply(): void {
  ctl.setColumnFilter(props.col, excluded.value)
  emit('close')
}

function sort(asc: boolean): void {
  emit('close')
  ctl.sortSelection(asc, props.col)
}

function outside(e: Event): void {
  if (!root.value?.contains(e.target as Node)) emit('close')
}

onMounted(() => {
  document.addEventListener('pointerdown', outside, true)
  const b = root.value?.getBoundingClientRect()
  if (b) pos.value = { x: Math.max(4, Math.min(props.x - b.width + 18, window.innerWidth - b.width - 4)), y: Math.max(4, Math.min(props.y, window.innerHeight - b.height - 4)) }
  root.value?.querySelector<HTMLElement>('input')?.focus()
})
onBeforeUnmount(() => document.removeEventListener('pointerdown', outside, true))
</script>

<template>
  <div ref="root" class="dsk-sheet__menu dsk-sheet__filtermenu" :style="{ left: pos.x + 'px', top: pos.y + 'px' }" @keydown.esc.prevent="emit('close')">
    <button type="button" class="dsk-sheet__item" :disabled="ctl.readOnly.value" @click="sort(true)"><span class="dsk-sheet__label">{{ ctl.labels.sortAsc }}</span></button>
    <button type="button" class="dsk-sheet__item" :disabled="ctl.readOnly.value" @click="sort(false)"><span class="dsk-sheet__label">{{ ctl.labels.sortDesc }}</span></button>
    <div class="dsk-sheet__sep" />
    <input v-model="query" class="dsk-sheet__field" :placeholder="ctl.labels.filterSearch" :aria-label="ctl.labels.filterSearch" spellcheck="false" />
    <label class="dsk-sheet__opt"><input type="checkbox" :checked="allOn" @change="toggleAll" /> {{ ctl.labels.selectAll }}</label>
    <div class="dsk-sheet__values">
      <label v-for="v in shown" :key="v.text" class="dsk-sheet__opt">
        <input type="checkbox" :checked="!excluded.has(v.text)" @change="toggle(v.text)" />
        <span class="dsk-sheet__vtext">{{ v.text === '' ? ctl.labels.blanks : v.text }}</span>
        <span class="dsk-sheet__vcount">{{ v.count }}</span>
      </label>
    </div>
    <div class="dsk-sheet__actions">
      <button type="button" class="dsk-sheet__text-btn" @click="emit('close')">{{ ctl.labels.cancel }}</button>
      <button type="button" class="dsk-sheet__text-btn is-primary" @click="apply">{{ ctl.labels.ok }}</button>
    </div>
  </div>
</template>
