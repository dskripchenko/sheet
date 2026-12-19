<script setup lang="ts">
import { nextTick, onMounted, ref } from 'vue'
import type { SheetController } from './controller'

const props = defineProps<{ ctl: SheetController }>()
const ctl = props.ctl
const field = ref<HTMLInputElement>()

onMounted(() => nextTick(() => field.value?.select()))

function key(ev: KeyboardEvent): void {
  if (ev.key === 'Escape') {
    ev.preventDefault()
    ctl.closeFind()
  } else if (ev.key === 'Enter') {
    ev.preventDefault()
    ctl.findStep(ev.shiftKey ? -1 : 1)
  }
}
</script>

<template>
  <div class="dsk-sheet__find" role="search" @keydown="key">
    <div class="dsk-sheet__findrow">
      <input ref="field" class="dsk-sheet__field" :value="ctl.find.value.needle" :placeholder="ctl.labels.findPlaceholder" :aria-label="ctl.labels.find" spellcheck="false" @input="ctl.setFind({ needle: ($event.target as HTMLInputElement).value })" />
      <span class="dsk-sheet__count" aria-live="polite">{{ ctl.find.value.needle ? (ctl.find.value.count ? ctl.find.value.index + 1 + ' / ' + ctl.find.value.count : ctl.labels.noMatches) : '' }}</span>
      <button type="button" class="dsk-sheet__btn" :title="ctl.labels.findPrev" :aria-label="ctl.labels.findPrev" @click="ctl.findStep(-1)">&#x25B2;</button>
      <button type="button" class="dsk-sheet__btn" :title="ctl.labels.findNext" :aria-label="ctl.labels.findNext" @click="ctl.findStep(1)">&#x25BC;</button>
      <button type="button" class="dsk-sheet__btn" :aria-label="ctl.labels.close" @click="ctl.closeFind()">&#x2715;</button>
    </div>
    <div v-if="ctl.find.value.replace" class="dsk-sheet__findrow">
      <input class="dsk-sheet__field" :value="ctl.find.value.by" :placeholder="ctl.labels.replacePlaceholder" :aria-label="ctl.labels.replace" spellcheck="false" @input="ctl.setFind({ by: ($event.target as HTMLInputElement).value })" />
      <button type="button" class="dsk-sheet__text-btn" :disabled="ctl.readOnly.value" @click="ctl.replaceCurrent()">{{ ctl.labels.replace }}</button>
      <button type="button" class="dsk-sheet__text-btn" :disabled="ctl.readOnly.value" @click="ctl.replaceAll()">{{ ctl.labels.replaceAll }}</button>
    </div>
    <label class="dsk-sheet__opt"><input type="checkbox" :checked="ctl.find.value.matchCase" @change="ctl.setFind({ matchCase: ($event.target as HTMLInputElement).checked })" /> {{ ctl.labels.matchCase }}</label>
  </div>
</template>
