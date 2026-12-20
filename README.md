# @dskripchenko/sheet

> 🌐 **English** · [Deutsch](docs/de/README.md) · [Русский](docs/ru/README.md) · [中文](docs/zh/README.md)

[![CI](https://github.com/dskripchenko/sheet/actions/workflows/ci.yml/badge.svg)](https://github.com/dskripchenko/sheet/actions/workflows/ci.yml)
[![Conformance](https://github.com/dskripchenko/sheet/actions/workflows/conformance.yml/badge.svg)](https://github.com/dskripchenko/sheet/actions/workflows/conformance.yml)
[![License: MIT](https://img.shields.io/badge/license-MIT-blue.svg)](LICENSE)

A spreadsheet for the browser: a virtualized grid with formulas, number formats, charts and real `.xlsx` import and export, as a Vue 3 component and as a plain TypeScript core with no dependencies and no DOM. MIT, no paid tier.

It is built to sit inside other products: a data-management control in an admin panel, a macro in a wiki page, a table in a document. Everything the editor does is a command on a model you can drive from code, and the model is plain JSON.

## Features

- **Grid.** Virtualized rows and columns, frozen panes, merged cells, resizing, hiding, selection of cells, rows and columns, fill handle, copy and paste (also to and from Excel and Google Sheets), find and replace, sort, filter, undo and redo.
- **Formulas.** About 160 functions: maths, text, logic, lookup (`XLOOKUP`, `INDEX`/`MATCH`), dates, statistics, finance; ranges, absolute references, other sheets, defined names.
- **Formatting.** Fonts, colours, borders, alignment, wrapping, number formats (including dates, percent, currency, fractions, conditions and colours), conditional formats (rules, colour scales, data bars, icon sets), data validation with drop-down lists, hyperlinks.
- **Charts.** Column, bar, line, area, pie, doughnut and scatter charts that follow the cells, drawn as SVG; move, resize and edit them in the editor.
- **Files.** Read and write `.xlsx` in the browser (no server needed), including styles, formulas, charts, validation and conditional formats; CSV and TSV import and export. Output is checked against the ECMA-376 schema and opened by LibreOffice in CI.
- **Collaboration.** Several people edit one workbook; a server orders the changes, every copy converges, cursors and selections are shown. HTTP long polling out of the box; the server logic is a small framework-independent class.
- **Embeddable.** Light and dark themes through CSS variables, English, Russian, German and Chinese interface (override any string or add a language), read-only view, keyboard and screen-reader support.
- **No dependencies.** The core imports nothing; the Vue entry needs only `vue`. Untrusted workbooks are parsed with limits (zip bombs, XML nesting, cell counts).

## Install

```bash
npm install @dskripchenko/sheet vue
```

## Quick start

```vue
<script setup lang="ts">
import { ref } from 'vue'
import { SheetEditor } from '@dskripchenko/sheet/vue'
import '@dskripchenko/sheet/style.css'
import type { WorkbookJSON } from '@dskripchenko/sheet'

const book = ref<WorkbookJSON>({
  version: 1,
  sheets: [{ name: 'Sales', cells: { A1: { v: 'Q1' }, B1: { v: 120 }, B2: { v: 80 }, B3: { f: 'SUM(B1:B2)' } } }],
})
</script>

<template>
  <SheetEditor v-model="book" style="height: 480px" />
</template>
```

Without Vue:

```ts
import { Session, readXlsx, writeXlsx } from '@dskripchenko/sheet'

const { workbook, warnings } = await readXlsx(await file.arrayBuffer())
const session = new Session(workbook)
const sheet = workbook.sheets[0]!
session.setInput(sheet, 0, 3, '=SUM(B1:B3)') // D1
session.undo()
const bytes = await writeXlsx(session.workbook)
```

## Documentation

| | |
|---|---|
| [Getting started](docs/en/getting-started.md) | Install, the editor, the core, themes and languages |
| [The editor](docs/en/editor.md) | Props, events, methods, keyboard, read-only mode |
| [The model](docs/en/model.md) | Workbook JSON, the session and its commands, formulas, formats, charts |
| [Files](docs/en/files.md) | `.xlsx` and CSV: what is kept, what is not, limits |
| [Collaboration](docs/en/collaboration.md) | Providers, the HTTP contract, the server, presence |

Other languages: [Deutsch](docs/de/README.md) · [Русский](docs/ru/README.md) · [中文](docs/zh/README.md).

## Status

The package is not published yet; the first release will follow once it is wired into its host products. Until then the `main` branch is the source of truth.

## License

[MIT](LICENSE)
