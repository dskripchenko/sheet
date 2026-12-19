<script setup lang="ts">
import { onBeforeUnmount, onMounted, ref } from 'vue'

defineProps<{ title: string; wide?: boolean }>()
const emit = defineEmits<{ (e: 'close'): void }>()
const root = ref<HTMLElement>()

function onKey(e: KeyboardEvent): void {
  if (e.key === 'Escape') {
    e.stopPropagation()
    emit('close')
  } else if (e.key === 'Tab') {
    const list = [...(root.value?.querySelectorAll<HTMLElement>('button:not(:disabled), input:not(:disabled), select:not(:disabled), textarea:not(:disabled)') ?? [])]
    if (!list.length) return
    const first = list[0]!
    const last = list[list.length - 1]!
    if (e.shiftKey && document.activeElement === first) {
      e.preventDefault()
      last.focus()
    } else if (!e.shiftKey && document.activeElement === last) {
      e.preventDefault()
      first.focus()
    }
  }
}

let before: Element | null = null
onMounted(() => {
  before = document.activeElement
  const el = root.value?.querySelector<HTMLElement>('[data-autofocus], input, select, textarea')
  ;(el ?? root.value)?.focus()
})
onBeforeUnmount(() => (before as HTMLElement | null)?.focus?.({ preventScroll: true }))
</script>

<template>
  <div class="dsk-sheet__scrim" @pointerdown.self="emit('close')">
    <div ref="root" class="dsk-sheet__dialog" :class="{ 'is-wide': wide }" role="dialog" aria-modal="true" :aria-label="title" tabindex="-1" @keydown="onKey">
      <header class="dsk-sheet__dialog-head">
        <h2>{{ title }}</h2>
        <button type="button" class="dsk-sheet__btn" aria-label="Close" @click="emit('close')">&#x2715;</button>
      </header>
      <div class="dsk-sheet__dialog-body"><slot /></div>
      <footer class="dsk-sheet__dialog-foot"><slot name="footer" /></footer>
    </div>
  </div>
</template>
