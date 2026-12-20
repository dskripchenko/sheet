<script setup lang="ts">
import { computed, onBeforeUnmount, onMounted, ref } from 'vue'
import type { SheetController } from './controller'

const props = defineProps<{ ctl: SheetController }>()
const ctl = props.ctl
const name = ref('')
const naming = ref(false)
const area = ref<HTMLTextAreaElement | null>(null)

onMounted(() => {
  ctl.barInput = area.value
})
onBeforeUnmount(() => {
  if (ctl.barInput === area.value) ctl.barInput = null
})

const shownName = computed(() => (naming.value ? name.value : (ctl.selection.value, ctl.selectionName)))

const text = computed(() => {
  ctl.version.value
  const e = ctl.edit.value
  if (e) return e.text
  const a = ctl.selection.value.active
  return ctl.inputOf(a.row, a.col)
})

function focusName(ev: FocusEvent): void {
  naming.value = true
  name.value = ctl.selectionName
  ;(ev.target as HTMLInputElement).select()
}

function nameKey(ev: KeyboardEvent): void {
  if (ev.key === 'Enter') {
    ev.preventDefault()
    if (!ctl.goTo(name.value)) ctl.notify(ctl.labels.nameBox + ': ' + name.value)
    naming.value = false
    ctl.focus()
  } else if (ev.key === 'Escape') {
    naming.value = false
    ctl.focus()
  }
}

function focusBar(): void {
  if (ctl.readOnly.value) return
  const e = ctl.edit.value
  if (!e) ctl.startEdit({ from: 'bar', mode: 'edit' })
  else if (e.from !== 'bar') ctl.edit.value = { ...e, from: 'bar' }
}

function onInput(ev: Event): void {
  ctl.updateEdit((ev.target as HTMLTextAreaElement).value)
}

function barKey(ev: KeyboardEvent): void {
  if (ev.key === 'Enter' && !ev.altKey) {
    ev.preventDefault()
    ctl.commitEdit(ev.shiftKey ? 'up' : 'down')
  } else if (ev.key === 'Tab') {
    ev.preventDefault()
    ctl.commitEdit(ev.shiftKey ? 'left' : 'right')
  } else if (ev.key === 'Escape') {
    ev.preventDefault()
    ctl.cancelEdit()
  }
}

function blurBar(ev: FocusEvent): void {
  const e = ctl.edit.value
  if (!e || e.from !== 'bar') return
  const next = ev.relatedTarget as Node | null
  if (next && (ev.target as HTMLElement).closest('.dsk-sheet')?.contains(next)) return
  ctl.commitEdit(null)
}
</script>

<template>
  <div class="dsk-sheet__fbar">
    <input class="dsk-sheet__name" :value="shownName" :aria-label="ctl.labels.nameBox" spellcheck="false" @focus="focusName" @input="name = ($event.target as HTMLInputElement).value" @keydown="nameKey" @blur="naming = false" />
    <span class="dsk-sheet__fx" aria-hidden="true">fx</span>
    <textarea ref="area" class="dsk-sheet__formula" rows="1" :value="text" :readonly="ctl.readOnly.value" :aria-label="ctl.labels.formulaBar" spellcheck="false" autocomplete="off" @focus="focusBar" @input="onInput" @keydown="barKey" @blur="blurBar" />
  </div>
</template>
