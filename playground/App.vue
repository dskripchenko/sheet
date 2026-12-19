<script setup lang="ts">
import { computed, ref, watch } from 'vue'
import { SheetEditor } from '../src/vue'
import type { WorkbookJSON } from '../src'
import { sampleWorkbook } from './sample'

const params = new URLSearchParams(location.search)
const doc = ref<WorkbookJSON>(sampleWorkbook())
const readOnly = ref(params.get('readonly') === '1')
const locale = ref(params.get('locale') === 'ru' ? 'ru' : 'en')
const dark = ref(params.get('theme') === 'dark')
const size = computed(() => JSON.stringify(doc.value).length)

watch(dark, (v) => (document.documentElement.dataset.theme = v ? 'dark' : 'light'))
watch(locale, (v) => (document.documentElement.lang = v))
</script>

<template>
  <main class="demo">
    <header>
      <h1>@dskripchenko/sheet</h1>
      <label><input v-model="readOnly" type="checkbox" /> read only</label>
      <label><input v-model="dark" type="checkbox" /> dark</label>
      <select v-model="locale" aria-label="locale">
        <option value="en">en</option>
        <option value="ru">ru</option>
      </select>
      <button type="button" @click="doc = sampleWorkbook()">reset</button>
      <span class="size">{{ size }} bytes of JSON</span>
    </header>
    <SheetEditor v-model="doc" :read-only="readOnly" :locale="locale" class="editor" />
  </main>
</template>

<style>
html,
body,
#app {
  height: 100%;
  margin: 0;
}
body {
  background: var(--uid-surface-base, #fff);
  color: var(--uid-text-primary, #1f2328);
}
.demo {
  display: flex;
  flex-direction: column;
  height: 100%;
  padding: 12px;
  box-sizing: border-box;
  gap: 8px;
  font-family: var(--uid-font-family-sans, system-ui, sans-serif);
}
.demo header {
  display: flex;
  align-items: center;
  gap: 14px;
}
.demo h1 {
  margin: 0;
  font-size: 16px;
}
.size {
  margin-left: auto;
  opacity: 0.6;
  font-size: 12px;
}
.editor {
  flex: 1;
  min-height: 0;
}
</style>
