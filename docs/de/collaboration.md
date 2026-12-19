# Zusammenarbeit

Mehrere Personen bearbeiten gleichzeitig eine Arbeitsmappe. Änderungen, Cursor und Auswahlen laufen live; ein Server ordnet die Änderungen, und alle Kopien konvergieren zur selben Arbeitsmappe.

```vue
<script setup lang="ts">
import { SheetEditor } from '@dskripchenko/sheet/vue'
import { httpProvider } from '@dskripchenko/sheet'

const provider = httpProvider({ base: '/api/sheets/42', headers: { 'X-CSRF-Token': token } })
</script>

<template>
  <SheetEditor :provider="provider" :user="{ id: 'u7', name: 'Anna', color: '#ec4899' }" style="height: 720px" />
</template>
```

Mit einem Provider kommt die Arbeitsmappe vom Server (`modelValue` entfällt). Bis der Schnappschuss geladen ist, ist der Editor gesperrt. Die Fußzeile zeigt die Verbindung (verbinde, online, offline mit der Zahl ungesendeter Änderungen) und die Avatare der anderen; deren Cursor und Auswahlen werden mit ihren Namen auf dem Raster gezeichnet.

## So funktioniert es

- Eine Nutzeraktion ist ein **Stapel**: die ausgeführten Änderungsaufrufe (`setInput`, `insert`, `addChart` …) mit JSON-Argumenten. Der Server gibt jedem Stapel eine Nummer und sendet ihn in dieser Reihenfolge an alle.
- Der Client zeigt eigene Änderungen sofort. Trifft ein fremder Stapel ein, solange eigene noch nicht bestätigt sind, nimmt er die ausstehenden zurück, wendet den fremden an und wiederholt seine eigenen Aufrufe darauf. Weil Aufrufe statt Zellpositionen wiederholt werden, treffen strukturelle Änderungen (eingefügte Zeilen, entfernte Blätter) auf die Ergebnisse der anderen statt auf veraltete Adressen.
- Rückgängig und Wiederholen sind pro Person: Sie senden die exakten inversen Änderungen als eigenen Stapel.
- Ein erneut gesendeter Stapel wird an `client` und `cseq` erkannt und nur einmal angewendet. Nach einem Verbindungsverlust fragt der Client nach den Stapeln nach dem letzten bekannten; hat der Server sie nicht mehr (`410`), wird der Status `stale`, und die Arbeitsmappe muss neu geladen werden.

## Der HTTP-Vertrag

`httpProvider({ base })` spricht vier Endpunkte an:

| Anfrage | |
|---|---|
| `GET {base}/snapshot` | `{ workbook, seq }` — die Arbeitsmappe als JSON und die Nummer des letzten darin enthaltenen Stapels |
| `POST {base}/batches` | Ein Stapel `{ client, cseq, calls?, deltas?, user? }` → `{ seq }` |
| `GET {base}/batches?after=N&wait=S` | `{ batches }` nach Nummer N; hält die Anfrage bis zu S Sekunden, wenn nichts Neues da ist (Long Polling); `410`, wenn N zu alt ist |
| `POST {base}/presence` | Ihre Anwesenheit → `{ presence: [...] }`, alle, die in den letzten 30 Sekunden gesehen wurden |

Optionen: `wait` (Long-Poll-Sekunden), `interval` (Pause zwischen Abfragen), `headers`, `fetch`.

## Der Server

`SheetServer` ist die Logik ohne Transport; `sheetHandler` bildet eine frameworkunabhängige Anfrage auf die vier Endpunkte ab:

```ts
import { SheetServer, sheetHandler } from '@dskripchenko/sheet'

const server = new SheetServer({ workbook: json, seq: 0 })
const handle = sheetHandler(server, { maxWait: 25 })

// in jedem HTTP-Framework, nachdem Sie geprüft haben, wer der Nutzer ist:
const res = await handle({ method: req.method, path: 'batches', query: req.query, body: req.body })
reply.status(res.status).json(res.body)
```

- `server.receive(batch)` prüft, nummeriert und wendet einen Stapel an. Aufrufbar sind nur die Änderungsmethoden aus `EDIT_METHODS`; ein Stapel ist in Aufrufen, Änderungen und Größe begrenzt (`ServerLimits`).
- `server.snapshot()` liefert die aktuelle Arbeitsmappe samt Nummer; speichern Sie sie dort, wo Sie Dokumente halten.
- `server.since(seq)` und `server.wait(seq, ms)` bedienen das Protokoll; `server.touch(presence)` bedient die Anwesenheit.

**Berechtigungen sind Sache des Hosts.** Der Server kennt keine Nutzer. Prüfen Sie vor `GET`, ob jemand lesen darf, und vor `POST batches`, ob er bearbeiten darf; `sheetHandler` unterscheidet Lesen und Schreiben an der Methode, sodass Lesern allein `GET` erlaubt werden kann. Die Anwesenheit wird bereinigt (Farben nur `#rrggbb`, Namen auf 60 Zeichen gekürzt, Positionen begrenzt), bevor sie jemanden erreicht.

Ein Host in einer anderen Sprache kann nur das geordnete Protokoll und den letzten Schnappschuss halten: Ein Client lädt den Schnappschuss und wiederholt die Stapel danach. Neue Schnappschüsse erfordern etwas, das Stapel anwenden kann, etwa den Node-Server oben.

## Andere Transporte

`SheetProvider` ist eine kleine Schnittstelle (`load`, `send`, `onBatch`, `resume`, `presence`, `status`, `close`). `httpProvider` ist eine Umsetzung, `MemoryHub` eine andere, für Tests und Demos mit mehreren Editoren auf einer Seite:

```ts
import { MemoryHub } from '@dskripchenko/sheet'

const hub = new MemoryHub({ workbook: json, seq: 0 }, 80)   // 80 ms Latenz
const a = hub.provider()
const b = hub.provider()
```

Ein WebSocket-Provider sind wenige Zeilen auf derselben Schnittstelle: Stapel als Nachrichten senden und die `onBatch`-Callbacks mit den Antworten des Servers aufrufen.
