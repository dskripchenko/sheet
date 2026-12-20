<script setup lang="ts">
import { computed, ref, watch } from 'vue'
import { SheetEditor } from '../src/vue'
import { MemoryHub, type WorkbookJSON } from '../src'
import { bigWorkbook, sampleWorkbook } from './sample'

const params = new URLSearchParams(location.search)
const bigRows = Number(params.get('big')) || 0
const initial = (): WorkbookJSON => (bigRows ? bigWorkbook(bigRows) : sampleWorkbook())
const doc = ref<WorkbookJSON>(initial())
const readOnly = ref(params.get('readonly') === '1')
const locale = ref(['ru', 'de', 'zh'].includes(params.get('locale') ?? '') ? params.get('locale')! : 'en')
const dark = ref(params.get('theme') === 'dark')
const collab = params.get('collab') === '1'
// Two editors on one in-memory server, with a delay, to see edits meet.
const hub = collab ? new MemoryHub({ workbook: sampleWorkbook(), seq: 0 }, () => 80 + Math.random() * 120) : null
const providers = hub ? [hub.provider(), hub.provider()] : []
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
        <option value="de">de</option>
        <option value="zh">zh</option>
      </select>
      <button type="button" @click="doc = initial()">reset</button>
      <span class="size">{{ size }} bytes of JSON</span>
    </header>
    <div v-if="collab" class="pair">
      <SheetEditor :provider="providers[0]" :user="{ name: 'Alice', color: '#2563eb' }" :read-only="readOnly" :locale="locale" class="editor" />
      <SheetEditor :provider="providers[1]" :user="{ name: 'Bob', color: '#db2777' }" :read-only="readOnly" :locale="locale" class="editor" />
    </div>
    <SheetEditor v-else v-model="doc" :read-only="readOnly" :locale="locale" class="editor" />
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
.pair {
  display: grid;
  flex: 1;
  grid-template-columns: 1fr 1fr;
  gap: 8px;
  min-height: 0;
}
.editor {
  flex: 1;
  min-height: 0;
}
</style>
