<script setup lang="ts">
import { computed, ref } from 'vue'
import { colName, keyOf } from '../model/ref'
import { isSafeUrl } from '../model/rules'
import type { SheetController } from './controller'
import DialogShell from './DialogShell.vue'

const props = defineProps<{ ctl: SheetController }>()
const emit = defineEmits<{ (e: 'close'): void }>()
const ctl = props.ctl
const t = computed(() => ctl.labels)
const { row, col } = ctl.active
const sheet = ctl.sheet.value
const existing = sheet.links.get(keyOf(row, col))
const cell = sheet.get(row, col)
const empty = !cell || (cell.v === undefined && cell.f === undefined)
const kind = ref<'url' | 'ref'>(existing?.ref ? 'ref' : 'url')
const url = ref(existing?.url ?? 'https://')
const place = ref(existing?.ref ?? colName(col) + (row + 1))
const label = ref('')
const tip = ref(existing?.tip ?? '')
const error = ref('')

function save(): void {
  error.value = ''
  if (kind.value === 'url') {
    if (!isSafeUrl(url.value)) {
      error.value = t.value.invalidUrl
      return
    }
  } else if (!/^(?:(?:'(?:[^']|'')+'|[^!']+)!)?\$?[A-Za-z]{1,3}\$?\d+(?::\$?[A-Za-z]{1,3}\$?\d+)?$/.test(place.value.trim())) {
    error.value = t.value.badRange
    return
  }
  const link = kind.value === 'url' ? { url: url.value.trim() } : { ref: place.value.trim() }
  ctl.setLink(tip.value ? { ...link, tip: tip.value } : link, label.value || (kind.value === 'url' ? url.value : place.value))
  emit('close')
}

function remove(): void {
  ctl.setLink(undefined)
  emit('close')
}
</script>

<template>
  <DialogShell :title="t.link" @close="emit('close')">
    <section class="dsk-sheet__form" @keydown.enter.prevent="save">
      <label v-if="empty">{{ t.linkText }}<input v-model="label" class="dsk-sheet__field" /></label>
      <label class="dsk-sheet__opt"><input v-model="kind" type="radio" value="url" /> {{ t.linkUrl }}</label>
      <input v-model="url" class="dsk-sheet__field" :disabled="kind !== 'url'" spellcheck="false" data-autofocus />
      <label class="dsk-sheet__opt"><input v-model="kind" type="radio" value="ref" /> {{ t.linkPlace }}</label>
      <input v-model="place" class="dsk-sheet__field" :disabled="kind !== 'ref'" placeholder="Sheet2!A1" spellcheck="false" />
      <label>{{ t.linkTip }}<input v-model="tip" class="dsk-sheet__field" /></label>
      <p v-if="error" class="dsk-sheet__error" role="alert">{{ error }}</p>
    </section>
    <template #footer>
      <button v-if="existing" type="button" class="dsk-sheet__text-btn is-danger" @click="remove">{{ t.removeLink }}</button>
      <button type="button" class="dsk-sheet__text-btn" @click="emit('close')">{{ t.cancel }}</button>
      <button type="button" class="dsk-sheet__text-btn is-primary" @click="save">{{ t.apply }}</button>
    </template>
  </DialogShell>
</template>
