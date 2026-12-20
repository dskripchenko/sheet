# @dskripchenko/sheet

> 🌐 [English](../../README.md) · **Deutsch** · [Русский](../ru/README.md) · [中文](../zh/README.md)

[![CI](https://github.com/dskripchenko/sheet/actions/workflows/ci.yml/badge.svg)](https://github.com/dskripchenko/sheet/actions/workflows/ci.yml)
[![Conformance](https://github.com/dskripchenko/sheet/actions/workflows/conformance.yml/badge.svg)](https://github.com/dskripchenko/sheet/actions/workflows/conformance.yml)
[![License: MIT](https://img.shields.io/badge/license-MIT-blue.svg)](../../LICENSE)

Eine Tabellenkalkulation für den Browser: ein virtualisiertes Raster mit Formeln, Zahlenformaten, Diagrammen und echtem `.xlsx`-Import und -Export, als Vue-3-Komponente und als reiner TypeScript-Kern ohne Abhängigkeiten und ohne DOM. MIT, kein Bezahltarif.

Das Paket ist zum Einbetten in andere Produkte gedacht: als Steuerelement für Daten in einer Admin-Oberfläche, als Makro auf einer Wiki-Seite, als Tabelle in einem Dokument. Alles, was der Editor tut, ist ein Befehl auf einem Modell, das sich aus Code steuern lässt, und das Modell ist schlichtes JSON.

## Funktionen

- **Raster.** Virtualisierte Zeilen und Spalten, fixierte Bereiche, verbundene Zellen, Größenänderung, Ausblenden, Auswahl von Zellen, Zeilen und Spalten, Ausfüllkästchen, Kopieren und Einfügen (auch von und nach Excel und Google Sheets), Suchen und Ersetzen, Sortieren, Filtern, Rückgängig und Wiederholen.
- **Formeln.** Rund 160 Funktionen: Mathematik, Text, Logik, Nachschlagen (`XLOOKUP`, `INDEX`/`MATCH`), Datum, Statistik, Finanzen; Bereiche, absolute Bezüge, andere Blätter, definierte Namen.
- **Formatierung.** Schriften, Farben, Rahmen, Ausrichtung, Umbruch, Zahlenformate (Datum, Prozent, Währung, Brüche, Bedingungen und Farben), bedingte Formatierung (Regeln, Farbskalen, Datenbalken, Symbolsätze), Datenüberprüfung mit Dropdown-Listen, Hyperlinks.
- **Diagramme.** Säulen-, Balken-, Linien-, Flächen-, Kreis-, Ring- und Punktdiagramme folgen den Zellen und werden als SVG gezeichnet; im Editor lassen sie sich verschieben, skalieren und bearbeiten.
- **Dateien.** `.xlsx` lesen und schreiben direkt im Browser (kein Server nötig), samt Stilen, Formeln, Diagrammen, Datenüberprüfung und bedingter Formatierung; CSV- und TSV-Import und -Export. Die Ausgabe wird in CI gegen das ECMA-376-Schema geprüft und von LibreOffice geöffnet.
- **Zusammenarbeit.** Mehrere Personen bearbeiten eine Arbeitsmappe; ein Server ordnet die Änderungen, alle Kopien konvergieren, Cursor und Auswahlen sind sichtbar. HTTP-Long-Polling ist eingebaut; die Serverlogik ist eine kleine, frameworkunabhängige Klasse.
- **Einbettbar.** Helles und dunkles Thema über CSS-Variablen, englische, russische, deutsche und chinesische Oberfläche (jede Zeichenkette überschreibbar, Sprachen ergänzbar), Lesemodus, Tastatur- und Screenreader-Unterstützung.
- **Keine Abhängigkeiten.** Der Kern importiert nichts; der Vue-Teil braucht nur `vue`. Fremde Arbeitsmappen werden mit Grenzen eingelesen (Zip-Bomben, XML-Verschachtelung, Zellenzahl).

## Installation

```bash
npm install @dskripchenko/sheet vue
```

## Schnellstart

```vue
<script setup lang="ts">
import { ref } from 'vue'
import { SheetEditor } from '@dskripchenko/sheet/vue'
import '@dskripchenko/sheet/style.css'
import type { WorkbookJSON } from '@dskripchenko/sheet'

const book = ref<WorkbookJSON>({
  version: 1,
  sheets: [{ name: 'Umsatz', cells: { A1: { v: 'Q1' }, B1: { v: 120 }, B2: { v: 80 }, B3: { f: 'SUM(B1:B2)' } } }],
})
</script>

<template>
  <SheetEditor v-model="book" locale="en" style="height: 480px" />
</template>
```

Ohne Vue:

```ts
import { Session, readXlsx, writeXlsx } from '@dskripchenko/sheet'

const { workbook, warnings } = await readXlsx(await file.arrayBuffer())
const session = new Session(workbook)
const sheet = workbook.sheets[0]!
session.setInput(sheet, 0, 3, '=SUM(B1:B3)') // D1
session.undo()
const bytes = await writeXlsx(session.workbook)
```

## Dokumentation

| | |
|---|---|
| [Erste Schritte](getting-started.md) | Installation, Editor, Kern, Themen und Sprachen |
| [Der Editor](editor.md) | Eigenschaften, Ereignisse, Methoden, Tastatur, Lesemodus |
| [Das Modell](model.md) | Arbeitsmappen-JSON, die Sitzung und ihre Befehle, Formeln, Formate, Diagramme |
| [Dateien](files.md) | `.xlsx` und CSV: was erhalten bleibt, was nicht, Grenzen |
| [Zusammenarbeit](collaboration.md) | Provider, HTTP-Vertrag, Server, Anwesenheit |

## Stand

Das Paket ist noch nicht veröffentlicht; die erste Version folgt, sobald es in die Produkte eingebunden ist, für die es gebaut wird. Bis dahin ist der Zweig `main` maßgeblich.

## Lizenz

[MIT](../../LICENSE)
