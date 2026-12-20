# Getting started

## Install

```bash
npm install @dskripchenko/sheet vue
```

`vue` is an optional peer dependency: the core (`@dskripchenko/sheet`) works without it, the components live in `@dskripchenko/sheet/vue`.

## The editor

```vue
<script setup lang="ts">
import { ref } from 'vue'
import { SheetEditor } from '@dskripchenko/sheet/vue'
import '@dskripchenko/sheet/style.css'
import type { WorkbookJSON } from '@dskripchenko/sheet'

const book = ref<WorkbookJSON>({ version: 1, sheets: [{ name: 'Sheet1' }] })
</script>

<template>
  <SheetEditor v-model="book" locale="en" style="height: 480px" />
</template>
```

`v-model` holds the workbook as JSON. Edits made inside are sent back (debounced by 250 ms); a new value from outside replaces the workbook. The editor fills the height of its box, so give it one (`height` prop or CSS).

To hand over a finished file, use the exposed methods:

```vue
<SheetEditor ref="editor" v-model="book" />
<button @click="download">Save</button>
```

```ts
const editor = ref<InstanceType<typeof SheetEditor>>()
async function download() {
  const bytes = await editor.value!.exportXlsx()
  // a Uint8Array with the .xlsx file
}
```

`SheetView` is the same component locked for reading, with no toolbar.

## The core

The core has no DOM and no dependencies. It reads and writes files, holds the model and recalculates formulas:

```ts
import { Session, readXlsx, writeXlsx } from '@dskripchenko/sheet'

const { workbook, warnings } = await readXlsx(bytes)   // warnings name what the file had and was left out
const session = new Session(workbook)
const sheet = workbook.sheets[0]!

session.setInput(sheet, 0, 0, '=1+2')   // row 0, column 0 is A1
session.engine.valueAt(sheet, 0, 0)     // 3
session.undo()

const json = session.toJSON()           // the plain JSON form
const file = await writeXlsx(session.workbook)
```

Rows and columns are zero-based everywhere in the API; names such as `B7` and `A1:C3` are used in JSON and in formulas.

## Themes

Colours come from the `@dskripchenko/ui` tokens when the page loads them and fall back to a neutral light palette. Restyle one editor by overriding variables on `.dsk-sheet`:

```css
.dsk-sheet {
  --dsk-sheet-accent: #0d9488;
  --dsk-sheet-bg: #fff;
  --dsk-sheet-head: #f1f5f9;
  --dsk-sheet-border: #cbd5e1;
  --dsk-sheet-grid: #e2e8f0;
  --dsk-sheet-text: #0f172a;
}
```

Other variables: `--dsk-sheet-panel`, `--dsk-sheet-muted`, `--dsk-sheet-solid`, `--dsk-sheet-accent-text`, `--dsk-sheet-danger`, `--dsk-sheet-link`. For a dark page, set them to dark values (or load the `@dskripchenko/ui` dark theme, which they follow).

## Languages

English, Russian, German and Chinese ship with the package (`locale="en"`, `"ru"`, `"de"`, `"zh"`). Change single strings with `labels`, or pass a whole dictionary for another language:

```vue
<SheetEditor v-model="book" locale="fr" :labels="fr" />
```

```ts
import { en, type SheetLabels } from '@dskripchenko/sheet/vue'
const fr: SheetLabels = { ...en, undo: 'Annuler', redo: 'Rétablir' /* … */ }
```

Number, date and currency display follows `formatLocale` (decimal and group separators, month and day names); it defaults to English.
