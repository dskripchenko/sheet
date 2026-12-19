<script setup lang="ts">
import { nextTick, onBeforeUnmount, onMounted, ref } from 'vue'
import type { MenuItem } from './menu'

const props = defineProps<{ items: MenuItem[]; x: number; y: number; minWidth?: number }>()
const emit = defineEmits<{ (e: 'close'): void }>()
const root = ref<HTMLElement>()
const pos = ref({ x: props.x, y: props.y })

function run(item: MenuItem): void {
  if (item.disabled || item.divider) return
  emit('close')
  item.action?.()
}

function outside(e: Event): void {
  if (!root.value?.contains(e.target as Node)) emit('close')
}

function buttons(): HTMLElement[] {
  return [...(root.value?.querySelectorAll<HTMLElement>('button:not(:disabled)') ?? [])]
}

function onKey(e: KeyboardEvent): void {
  if (e.key === 'Escape') {
    e.preventDefault()
    emit('close')
    return
  }
  if (e.key !== 'ArrowDown' && e.key !== 'ArrowUp') return
  e.preventDefault()
  const list = buttons()
  const i = list.indexOf(document.activeElement as HTMLElement)
  const next = e.key === 'ArrowDown' ? (i + 1) % list.length : (i - 1 + list.length) % list.length
  list[next]?.focus()
}

onMounted(() => {
  document.addEventListener('pointerdown', outside, true)
  nextTick(() => {
    const r = root.value
    if (!r) return
    const b = r.getBoundingClientRect()
    pos.value = { x: Math.max(4, Math.min(props.x, window.innerWidth - b.width - 4)), y: Math.max(4, Math.min(props.y, window.innerHeight - b.height - 4)) }
    r.focus({ preventScroll: true })
  })
})
onBeforeUnmount(() => document.removeEventListener('pointerdown', outside, true))
</script>

<template>
  <div ref="root" class="dsk-sheet__menu" role="menu" tabindex="-1" :style="{ left: pos.x + 'px', top: pos.y + 'px', minWidth: minWidth ? minWidth + 'px' : undefined }" @keydown="onKey" @contextmenu.prevent>
    <template v-for="(item, i) in items" :key="i">
      <div v-if="item.divider" class="dsk-sheet__sep" role="separator" />
      <button v-else type="button" role="menuitem" class="dsk-sheet__item" :class="{ 'is-danger': item.danger }" :disabled="item.disabled" @click="run(item)">
        <span class="dsk-sheet__check">{{ item.checked ? '\u2713' : '' }}</span>
        <span v-if="item.swatch" class="dsk-sheet__swatch" :style="{ background: item.swatch }" />
        <span class="dsk-sheet__label">{{ item.label }}</span>
        <span v-if="item.hint" class="dsk-sheet__hint">{{ item.hint }}</span>
      </button>
    </template>
  </div>
</template>
