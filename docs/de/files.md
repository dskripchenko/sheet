# Dateien

Dateien werden im Browser oder in Node gelesen und geschrieben; ein Server ist nicht nötig.

## .xlsx

```ts
import { readXlsx, writeXlsx } from '@dskripchenko/sheet'

const { workbook, warnings } = await readXlsx(arrayBuffer)
const bytes = await writeXlsx(workbook, { timestamp: Date.now() })   // ein Uint8Array
```

`readXlsx` liefert die Arbeitsmappe und eine Liste `warnings`: was die Datei hatte, das Modell aber nicht aufnehmen kann und deshalb ausgelassen wurde. Der Editor zeigt sie nach dem Öffnen einer Datei. Geben Sie `timestamp` an `writeXlsx`, damit dieselbe Arbeitsmappe dieselben Bytes ergibt.

### Was gelesen und geschrieben wird

| | |
|---|---|
| Werte und Formeln | Zahlen, Text, Wahrheitswerte, Fehler; Formeln mit ihrem letzten Wert |
| Stile | Schriften, Farben (auch Themen- und Aufhellungsfarben), Füllungen, Rahmen, Ausrichtung, Umbruch, Einzug, Zahlenformate |
| Layout | Spaltenbreiten und Zeilenhöhen, ausgeblendete Zeilen und Spalten, verbundene Zellen, fixierte Bereiche, Autofilter-Bereich, Registerfarbe, Gitternetzlinien |
| Regeln | Bedingte Formate (Zellregeln, Ausdrücke, größte und kleinste, Durchschnitt, Duplikate, Text, Farbskalen, Datenbalken, Symbolsätze) und Datenüberprüfung (Listen, Zahlen, Datum, Länge, eigene Formel) |
| Links | Externe und interne Hyperlinks |
| Namen | Definierte Namen, auch blattlokale |
| Diagramme | Säulen-, Balken-, Linien-, Flächen-, Kreis-, Ring- und Punktdiagramme mit Datenreihenbezügen, Titel, Legende, Achsentiteln, Stapel- und Glättungskennzeichen und Position |

### Was ausgelassen wird

Beim Lesen werden mit Warnung übersprungen: Bilder, Kommentare und Kommentarthreads, Pivot-Tabellen, Makros, Diagramme anderer Typen (Netz, Blase, Kurs, 3D; Kombinationen behalten nur ihren ersten Typ), Diagramme, deren Daten kein Bereich der Arbeitsmappe sind, und Filterkriterien (die vom Filter ausgeblendeten Zeilen bleiben ausgeblendet, und das Filtermenü ermittelt aus diesen Zeilen, was abgewählt war). Beim Schreiben entsteht das ebenfalls nicht. Die Drehung einer Zelle wird gespeichert, im Editor aber nicht gezeichnet.

Funktionen, die Excel mit dem Präfix `_xlfn.` speichert (`XLOOKUP`, `TEXTJOIN`, `IFS` und andere), werden mit ihm geschrieben und gelesen.

### Grenzen

Eine Datei wird geprüft, bevor man ihr traut: höchstens 10 000 Archiveinträge, 256 MiB für einen Teil und insgesamt 512 MiB nach dem Entpacken, 5 Millionen Zellen, 255 Blätter, begrenzte XML-Verschachtelung. Verschlüsselte Dateien und Zip64-Archive werden abgelehnt. Die Zip-Grenzen ändern Sie über `readXlsx(bytes, { limits: { maxTotalBytes: … } })`.

### Gegen den Standard geprüft

Die Ausgabe des Pakets wird in CI gegen die ECMA-376-Schemas validiert, und die Arbeitsmappen, Diagramme eingeschlossen, werden von LibreOffice geöffnet und konvertiert. Siehe `.github/workflows/conformance.yml`.

## CSV und TSV

```ts
import { csvToWorkbook, sheetToDelimited, detectDelimiter } from '@dskripchenko/sheet'

const wb = csvToWorkbook(text, { delimiter: detectDelimiter(text), infer: true })
const csv = sheetToDelimited(wb.sheets[0]!, { delimiter: ';', formatted: true })
```

Der Import erkennt Zahlen, Datum und Wahrheitswerte (`infer: false` lässt alles als Text). Text, der mit `=` beginnt, wird **nicht** als Formel ausgeführt, außer Sie übergeben `formulas: true`. Der Export schreibt, was die Zellen anzeigen (`formatted: true`, Standard), und setzt vor Text, den eine Tabellenkalkulation als Formel ausführen würde, ein Apostroph (`guard: true`); eine heruntergeladene Datei führt beim Öffnen in Excel also nichts aus.

Im Editor öffnen die Dateischaltflächen der Symbolleiste `.xlsx` und `.csv` (und `.tsv`) und speichern als `.xlsx` oder `.csv`; die Komponente bietet `exportXlsx()` und `exportCsv()`.
