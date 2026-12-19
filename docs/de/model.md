# Das Modell

Alles, was der Editor tut, läuft über das Modell, und das Modell hat kein DOM. Sie können es in jeder JavaScript-Umgebung lesen, ändern und speichern.

## Arbeitsmappen-JSON

Eine Arbeitsmappe ist schlichtes JSON. Zellen sind dünn besetzt und über ihren A1-Namen adressiert; Formeln stehen ohne führendes `=` neben dem Wert, den sie zuletzt ergeben haben.

```json
{
  "version": 1,
  "sheets": [
    {
      "name": "Sales",
      "cells": {
        "A1": { "v": "Region", "s": 1 },
        "B1": { "v": 120 },
        "B2": { "v": 80 },
        "B3": { "f": "SUM(B1:B2)", "v": 200 }
      },
      "cols": { "A": { "w": 18 } },
      "merges": ["A5:C5"],
      "freeze": { "rows": 1 },
      "charts": [{ "id": "chart1", "type": "column", "series": [{ "values": "Sales!$B$1:$B$2" }], "at": { "row": 4, "col": 0 }, "w": 480, "h": 288 }]
    }
  ],
  "styles": [{}, { "bold": true, "background": "DDEBF7" }]
}
```

- `styles` ist eine Liste verschiedener Stile; das `s` einer Zelle ist ein Index darin (`0`, der Standard, kann entfallen).
- Eine Zelle hat `v` (Zahl, Text oder Wahrheitswert), oder `f` (Formel) mit ihrem letzten Wert, oder `e` (einen Fehler wie `#DIV/0!`).
- Blätter können außerdem `rows`, `cols` (Größen, Ausblenden), `merges`, `cf` (bedingte Formate), `validations`, `links`, `charts`, `freeze`, `filter`, `hidden`, `gridlines` und `tabColor` enthalten.
- Die Arbeitsmappe hat `names` (definierte Namen), `date1904` und `props`.

`parseWorkbook(json)` prüft ein Dokument, das von überall kommen kann, und liefert eine `Workbook`; bei allem Unzulässigen (unbekannte Version, zu viele Zellen oder Blätter, fehlerhafte Bezüge oder Farben) wirft es `SheetError`. `workbook.toJSON()` schreibt sie zurück.

## Die Sitzung

`Session` ist eine Arbeitsmappe in Bearbeitung: das Modell, seine Formel-Engine und der Verlauf. Jede Methode, die die Arbeitsmappe ändert, ist eine Transaktion und ein Rückgängig-Schritt. Zeilen und Spalten sind nullbasiert.

```ts
import { Session } from '@dskripchenko/sheet'

const s = Session.fromJSON(json)          // oder Session.empty(), oder new Session(workbook)
const sheet = s.workbook.sheets[0]!

s.setInput(sheet, 0, 1, '=SUM(A1:A9)')    // Text, wie ein Mensch ihn tippt: Zahlen, Datum, Formeln
s.setValues(sheet, 1, 0, [['a', '1'], ['b', '2']])
s.styleRange(sheet, { r1: 0, c1: 0, r2: 0, c2: 3 }, { bold: true, background: 'DDEBF7' })
s.insert(sheet, 'row', 3)                 // Bezüge wandern mit den Zellen
s.sort(sheet, { r1: 1, c1: 0, r2: 9, c2: 2 }, [{ col: 1, ascending: false }])
s.batch(() => { /* mehrere Änderungen, ein Rückgängig-Schritt */ })
s.undo(); s.redo()

s.engine.valueAt(sheet, 0, 1)             // der berechnete Wert
s.subscribe((e) => e.cells)               // welche Zellen sich geändert haben
```

Änderungsmethoden: `setInput`, `setValues`, `clear`, `styleRange`, `setBorders`, `merge`, `unmerge`, `setColWidth`, `setRowHeight`, `setHidden`, `setFreeze`, `setFilter`, `insert`, `remove`, `sort`, `fill`, `copy`, `paste`, `setConditionalFormats`, `setValidations`, `setLink`, `addChart`, `updateChart`, `removeChart`, `addSheet`, `removeSheet`, `renameSheet`, `moveSheet`, `setSheetProp`, `setNames`. Das Einfügen und Löschen von Zeilen und Spalten sowie das Umbenennen und Entfernen von Blättern schreiben Formeln, definierte Namen, Datenüberprüfungen, bedingte Formate und Diagrammbezüge um.

`SessionOptions`: `historyLimit` (Standard 200 Schritte), `trustCached` (die Werte behalten, die eine Datei schon hat, statt neu zu rechnen) und `engine`-Optionen.

## Formeln

Die Engine kennt rund 160 Funktionen:

- **Mathematik.** `ABS`, `ACOS`, `ASIN`, `ATAN`, `ATAN2`, `CEILING`, `COS`, `DEGREES`, `EVEN`, `EXP`, `FACT`, `FLOOR`, `GCD`, `INT`, `LCM`, `LN`, `LOG`, `LOG10`, `MOD`, `MROUND`, `ODD`, `PI`, `POWER`, `PRODUCT`, `QUOTIENT`, `RADIANS`, `RAND`, `RANDBETWEEN`, `ROUND`, `ROUNDDOWN`, `ROUNDUP`, `SIGN`, `SIN`, `SQRT`, `SUBTOTAL`, `SUM`, `SUMIF`, `SUMIFS`, `SUMPRODUCT`, `SUMSQ`, `TAN`, `TRUNC`
- **Statistik.** `AVERAGE`, `AVERAGEIF`, `AVERAGEIFS`, `CORREL`, `COUNT`, `COUNTA`, `COUNTBLANK`, `COUNTIF`, `COUNTIFS`, `LARGE`, `MAX`, `MAXIFS`, `MEDIAN`, `MIN`, `MINIFS`, `MODE`, `PERCENTILE`, `QUARTILE`, `RANK`, `SMALL`, `STDEV`, `STDEV.P`, `STDEV.S`, `VAR`, `VAR.P`, `VAR.S`
- **Text.** `CHAR`, `CLEAN`, `CODE`, `CONCAT`, `CONCATENATE`, `EXACT`, `FIND`, `LEFT`, `LEN`, `LOWER`, `MID`, `NUMBERVALUE`, `PROPER`, `REPLACE`, `REPT`, `RIGHT`, `SEARCH`, `SUBSTITUTE`, `T`, `TEXT`, `TEXTJOIN`, `TRIM`, `UNICHAR`, `UNICODE`, `UPPER`, `VALUE`
- **Logik und Information.** `AND`, `FALSE`, `IF`, `IFERROR`, `IFNA`, `IFS`, `ISBLANK`, `ISERR`, `ISERROR`, `ISEVEN`, `ISLOGICAL`, `ISNA`, `ISNONTEXT`, `ISNUMBER`, `ISODD`, `ISREF`, `ISTEXT`, `N`, `NA`, `NOT`, `OR`, `SWITCH`, `TRUE`, `XOR`
- **Nachschlagen und Bezüge.** `ADDRESS`, `CHOOSE`, `COLUMN`, `COLUMNS`, `HLOOKUP`, `INDEX`, `INDIRECT`, `LOOKUP`, `MATCH`, `OFFSET`, `ROW`, `ROWS`, `TRANSPOSE`, `VLOOKUP`, `XLOOKUP`, `XMATCH`
- **Datum und Zeit.** `DATE`, `DATEDIF`, `DATEVALUE`, `DAY`, `DAYS`, `EDATE`, `EOMONTH`, `HOUR`, `MINUTE`, `MONTH`, `NETWORKDAYS`, `NOW`, `SECOND`, `TIME`, `TIMEVALUE`, `TODAY`, `WEEKDAY`, `WEEKNUM`, `WORKDAY`, `YEAR`
- **Finanzen.** `FV`, `IRR`, `NPER`, `NPV`, `PMT`, `PV`

`FUNCTION_NAMES` listet sie auf. Bezüge können relativ oder absolut sein, auf andere Blätter zeigen (`'Mein Blatt'!A1`) und definierte Namen nutzen. Eine Formel, die sich direkt oder über andere auf sich selbst bezieht, ergibt `#REF!`. Dynamische Arrays (ein Ergebnis über mehrere Zellen ausbreiten) werden nicht unterstützt.

`parseFormula`, `printFormula`, `mapNodes` und `walk` legen den Syntaxbaum offen; `shiftFormula` und `adjustFormula` schreiben Bezüge so um, wie es Kopieren und Einfügen und das Einfügen von Zeilen tun.

## Zahlenformate

`formatValue(value, code, options)` gibt eine Zahl mit einem Excel-Zahlenformatcode aus: `0.00`, `#,##0`, `0%`, `0.00E+00`, `# ?/?`, Datum und Zeit (`yyyy-mm-dd`, `h:mm AM/PM`, `[h]:mm`), Textabschnitte, Bedingungen (`[>100]`), Farben (`[Red]`) und Währung. `isDateFormat` unterscheidet einen Datumscode von einem Zahlencode. `FormatLocale` enthält Dezimal- und Tausendertrenner sowie Monats- und Tagesnamen; `EN` ist der Standard.

## Datenüberprüfung und bedingte Formate

Regeln sind Daten des Blatts (`validations`, `cf`) und werden von `checkInput`, `listItems`, `validationAt` und `CfEvaluator` ausgewertet. Datenüberprüfung: Liste (Einträge oder Bereich), ganze Zahl, Dezimalzahl, Datum, Zeit, Textlänge, eigene Formel, mit Fehler- und Eingabemeldungen. Bedingte Formate: Wertregeln, Ausdrücke, Duplikate und Eindeutige, größte und kleinste, über und unter dem Durchschnitt, Text, leere Zellen, Fehler, Farbskalen, Datenbalken und Symbolsätze.

## Diagramme

Ein Diagramm hält Bezüge, keine Zahlen; es zeichnet sich neu, wenn sich die Zellen ändern.

```ts
s.addChart(sheet, {
  id: 'sales',
  type: 'column',                     // column, bar, line, area, pie, doughnut, scatter
  title: 'Umsatz nach Region',
  series: [{ nameRef: 'Sales!$B$1', values: 'Sales!$B$2:$B$9', categories: 'Sales!$A$2:$A$9' }],
  at: { row: 11, col: 0 },            // obere linke Zelle, optional mit dx und dy in Pixeln
  w: 480,
  h: 288,
  legend: 'bottom',
})
s.updateChart(sheet, 'sales', { title: '' })   // ein leerer Titel entfernt ihn
```

`chartData(workbook, engine, sheet, chart)` liefert, was ein Diagramm zeigt (Beschriftungen und Zahlen; ausgeblendete Zeilen und Spalten entfallen), und `renderChart(chart, data, { width, height })` zeichnet es als SVG-Zeichenkette in der Textfarbe der Seite. `seriesFromRange` und `detectOptions` bauen Datenreihen aus einem Zellblock, wie es der Dialog tut.

Grenzen: 50 Diagramme pro Blatt, 40 Datenreihen pro Diagramm, 5 000 Punkte pro Reihe.

## Deltas

Jede Änderung ist eine Liste von `Delta`-Werten: kleine Datensätze darüber, was sich geändert hat, mit altem und neuem Wert. Rückgängig wendet sie rückwärts an; die Zusammenarbeit sendet die Aufrufe, die sie erzeugt haben. `session.onDeltas` beobachtet sie, und `session.applyRemote(deltas)` wendet die einer anderen Person an.
