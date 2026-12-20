# Der Editor

`SheetEditor` ist die vollständige Tabellenkalkulation: Symbolleiste, Formelleiste, Raster, Blattregister und Statusleiste.

## Eigenschaften

| Eigenschaft | Typ | |
|---|---|---|
| `modelValue` | `WorkbookJSON` | Die Arbeitsmappe. Änderungen kommen mit `update:modelValue` zurück. |
| `session` | `Session` | Oder eine Sitzung, die Sie halten; der Editor arbeitet direkt darauf. |
| `readOnly` | `boolean` | Bearbeiten sperren. Zellen lassen sich weiter auswählen und kopieren. |
| `locale` | `string` | Oberflächensprache: `en` oder `ru`. |
| `labels` | `Partial<SheetLabels>` | Texte der Oberfläche überschreiben. |
| `formatLocale` | `FormatLocale` | Dezimal- und Tausendertrenner, Monats- und Tagesnamen. |
| `toolbar` | `boolean \| string[]` | `false` blendet sie aus; eine Liste wählt Gruppen: `history`, `file`, `number`, `text`, `align`, `data`. |
| `formulaBar` | `boolean` | Formelleiste anzeigen (Standard `true`). |
| `tabs` | `boolean` | Blattregister anzeigen (Standard `true`). |
| `statusBar` | `boolean` | Summe, Mittelwert und Anzahl der Auswahl anzeigen (Standard `true`). |
| `headers` | `boolean` | Spaltenbuchstaben und Zeilennummern anzeigen (Standard `true`). |
| `currency` | `string` | Das Symbol, das die Währungsschaltfläche setzt. |
| `fileName` | `string` | Der Name für Downloads. |
| `trustCached` | `boolean` | Zwischengespeicherte Formelwerte aus einer Datei verwenden, statt beim Laden neu zu rechnen. |
| `height` | `string \| number` | Die Höhe des Editors. |
| `provider` | `SheetProvider` | Zusammenarbeit, siehe [Zusammenarbeit](collaboration.md). |
| `user` | `{ id, name, color }` | Wer Sie sind, für die Anwesenheitsanzeige. |

## Ereignisse

| Ereignis | Nutzlast |
|---|---|
| `update:modelValue` | Die Arbeitsmappe als JSON, verzögert. |
| `change` | Ein `ChangeEvent`: welche Zellen sich geändert haben und ob die Struktur betroffen ist. |
| `ready` | Die `Session`, sobald der Editor eine hält. |
| `error` | Ein Fehler beim Öffnen oder Speichern einer Datei. |
| `status` | Der Verbindungszustand, wenn ein `provider` gesetzt ist. |

## Offene Mitglieder

`controller`, `session`, `toJSON()`, `exportXlsx()`, `exportCsv()` und `openFile(file)`. Der Controller ist das Objekt, das die Komponenten zeichnen: das geöffnete Blatt, die Auswahl, die bearbeitete Zelle, die Dialoge. Seine Methoden ruft die Symbolleiste auf (`ctl.toggle('bold')`, `ctl.insert('row', false)`, `ctl.openChart(null)`).

## Was Nutzer tun können

- **Bearbeiten.** In eine Zelle oder die Formelleiste tippen, `F2` zum Bearbeiten, `Alt+Enter` für einen Zeilenumbruch. Ein Klick auf eine Zelle während der Formeleingabe fügt ihren Bezug ein. In Zellen mit Listenüberprüfung erscheint eine Dropdown-Liste.
- **Auswählen.** Klicken, Ziehen, `Shift`-Klick, `Ctrl`-Klick für mehrere Bereiche; ein Klick auf eine Kopfzelle wählt Spalte oder Zeile; die Ecke wählt alles.
- **Navigieren.** Pfeile, `Tab`, `Enter`, `PageUp`/`PageDown`, `Home`, `Ctrl+Home`, `Ctrl+End`, `Ctrl`+Pfeil springt zum Rand der Daten.
- **Formatieren.** `Ctrl+B`, `Ctrl+I`, `Ctrl+U`, `Ctrl+5` (durchgestrichen), Zahlenformate, Farben, Rahmen, Ausrichtung, Umbruch, Verbinden. Eine Zeile, deren Höhe nicht von Hand gesetzt wurde, wächst mit umbrochenem Text und großen Schriften.
- **Daten.** Ausfüllkästchen und `Ctrl+D` / `Ctrl+R`, Sortieren, Filtern, Suchen und Ersetzen (`Ctrl+F`, `Ctrl+H`), Links (`Ctrl+K`), bedingte Formate, Datenüberprüfung.
- **Diagramme.** Die Diagrammschaltfläche öffnet einen Dialog; bei markiertem Zellblock schlägt er die Datenreihen vor. Ein Klick wählt ein Diagramm, Ziehen verschiebt es, die Griffe ändern die Größe, Doppelklick öffnet die Bearbeitung, `Delete` entfernt es.
- **Dateien.** `.xlsx` und `.csv` öffnen; als `.xlsx` oder CSV speichern. Nach dem Öffnen werden Warnungen angezeigt, was die Datei hatte und der Editor nicht aufnehmen kann.
- **Verlauf.** `Ctrl+Z`, `Ctrl+Y`. Eine Nutzeraktion ist ein Schritt.

## Lesemodus

`readOnly` sperrt das Modell, nicht die Ansicht: Ein gesperrter Editor scrollt, wählt aus, kopiert, folgt Links und wechselt Blätter weiterhin. Änderungsversuche über den Controller zeigen einen Hinweis statt stillschweigend zu scheitern.

## Größe und Leistung

Nur die sichtbaren Zellen samt Rand liegen im DOM; die Größe eines Blatts ändert also nichts an den Kosten des Zeichnens. Die Formel-Engine rechnet nur die Zellen neu, die von einer Änderung abhängen.
