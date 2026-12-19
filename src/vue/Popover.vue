<script setup lang="ts">
import { nextTick, onBeforeUnmount, ref, watch } from 'vue'

const props = defineProps<{ label: string; disabled?: boolean; active?: boolean }>()
const open = ref(false)
const trigger = ref<HTMLElement>()
const panel = ref<HTMLElement>()
const pos = ref({ x: 0, y: 0 })

function close(): void {
  open.value = false
}

function toggle(): void {
  if (open.value) return close()
  const r = trigger.value!.getBoundingClientRect()
  pos.value = { x: r.left, y: r.bottom + 2 }
  open.value = true
  nextTick(() => {
    const p = panel.value
    if (!p) return
    const b = p.getBoundingClientRect()
    pos.value = { x: Math.max(4, Math.min(pos.value.x, window.innerWidth - b.width - 4)), y: Math.min(pos.value.y, Math.max(4, window.innerHeight - b.height - 4)) }
  })
}

function outside(e: Event): void {
  const t = e.target as Node
  if (panel.value?.contains(t) || trigger.value?.contains(t)) return
  close()
}

function onKey(e: KeyboardEvent): void {
  if (e.key === 'Escape') {
    close()
    trigger.value?.focus()
  }
}

watch(open, (v) => {
  if (v) {
    document.addEventListener('pointerdown', outside, true)
    document.addEventListener('keydown', onKey)
  } else {
    document.removeEventListener('pointerdown', outside, true)
    document.removeEventListener('keydown', onKey)
  }
})
onBeforeUnmount(() => {
  document.removeEventListener('pointerdown', outside, true)
  document.removeEventListener('keydown', onKey)
})
defineExpose({ close })
void props
</script>

<template>
  <span class="dsk-sheet__pop">
    <button ref="trigger" type="button" class="dsk-sheet__btn" :class="{ 'is-on': active || open }" :title="label" :aria-label="label" aria-haspopup="true" :aria-expanded="open" :disabled="disabled" @mousedown.prevent @click="toggle">
      <slot name="trigger" />
    </button>
    <div v-if="open" ref="panel" class="dsk-sheet__panel" :style="{ left: pos.x + 'px', top: pos.y + 'px' }" @mousedown.prevent>
      <slot :close="close" />
    </div>
  </span>
</template>
