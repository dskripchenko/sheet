# Erste Schritte

## Installation

```bash
npm install @dskripchenko/sheet vue
```

`vue` ist eine optionale Peer-Abhängigkeit: Der Kern (`@dskripchenko/sheet`) läuft ohne sie, die Komponenten liegen in `@dskripchenko/sheet/vue`.

## Der Editor

```vue
<script setup lang="ts">
import { ref } from 'vue'
import { SheetEditor } from '@dskripchenko/sheet/vue'
import '@dskripchenko/sheet/style.css'
import type { WorkbookJSON } from '@dskripchenko/sheet'

const book = ref<WorkbookJSON>({ version: 1, sheets: [{ name: 'Tabelle1' }] })
</script>

<template>
  <SheetEditor v-model="book" locale="en" style="height: 480px" />
</template>
```

`v-model` hält die Arbeitsmappe als JSON. Änderungen im Editor werden zurückgegeben (um 250 ms verzögert); ein neuer Wert von außen ersetzt die Arbeitsmappe. Der Editor füllt die Höhe seines Kastens aus, geben Sie ihm also eine (Eigenschaft `height` oder CSS).

Für eine fertige Datei dienen die offenen Methoden:

```vue
<SheetEditor ref="editor" v-model="book" />
<button @click="download">Speichern</button>
```

```ts
const editor = ref<InstanceType<typeof SheetEditor>>()
async function download() {
  const bytes = await editor.value!.exportXlsx()
  // ein Uint8Array mit der .xlsx-Datei
}
```

`SheetView` ist dieselbe Komponente, schreibgeschützt und ohne Symbolleiste.

## Der Kern

Der Kern hat kein DOM und keine Abhängigkeiten. Er liest und schreibt Dateien, hält das Modell und berechnet Formeln neu:

```ts
import { Session, readXlsx, writeXlsx } from '@dskripchenko/sheet'

const { workbook, warnings } = await readXlsx(bytes)   // warnings nennt, was die Datei hatte und das Modell nicht aufnimmt
const session = new Session(workbook)
const sheet = workbook.sheets[0]!

session.setInput(sheet, 0, 0, '=1+2')   // Zeile 0, Spalte 0 ist A1
session.engine.valueAt(sheet, 0, 0)     // 3
session.undo()

const json = session.toJSON()           // die schlichte JSON-Form
const file = await writeXlsx(session.workbook)
```

Zeilen und Spalten sind in der API überall nullbasiert; Namen wie `B7` und `A1:C3` stehen in JSON und in Formeln.

## Themen

Die Farben kommen aus den Tokens von `@dskripchenko/ui`, wenn die Seite sie lädt, sonst aus einer neutralen hellen Palette. Einen einzelnen Editor gestalten Sie um, indem Sie Variablen auf `.dsk-sheet` überschreiben:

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

Weitere Variablen: `--dsk-sheet-panel`, `--dsk-sheet-muted`, `--dsk-sheet-solid`, `--dsk-sheet-accent-text`, `--dsk-sheet-danger`, `--dsk-sheet-link`. Für eine dunkle Seite setzen Sie dunkle Werte (oder laden das dunkle Thema von `@dskripchenko/ui`, dem sie folgen).

## Sprachen

Englisch, Russisch, Deutsch und Chinesisch gehören zum Paket (`locale="en"`, `"ru"`, `"de"`, `"zh"`). Einzelne Texte ändern Sie mit `labels`, für eine andere Sprache übergeben Sie ein ganzes Wörterbuch:

```vue
<SheetEditor v-model="book" locale="fr" :labels="fr" />
```

```ts
import { en, type SheetLabels } from '@dskripchenko/sheet/vue'
const fr: SheetLabels = { ...en, undo: 'Annuler', redo: 'Rétablir' /* … */ }
```

Zahlen, Datum und Währung richten sich nach `formatLocale` (Dezimal- und Tausendertrenner, Monats- und Tagesnamen); Standard ist Englisch.
