# Collaboration

Several people edit one workbook at the same time. Changes, cursors and selections travel live; a server orders the changes and every copy converges to the same workbook.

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

With a provider the workbook comes from the server (`modelValue` is not needed). The editor is locked until the snapshot has loaded. The footer shows the connection (connecting, online, offline with the number of unsent changes) and the avatars of the others; their cursors and selections are drawn on the grid with their names.

## How it works

- A user action is a **batch**: the editing calls that were made (`setInput`, `insert`, `addChart` …) with JSON arguments. The server gives every batch a number and sends it to everybody in that order.
- The client shows its own edits at once. When another person's batch arrives while its own are not yet confirmed, it takes its pending edits back, applies the other batch and repeats its own calls on top. Because calls, not cell positions, are repeated, structural edits (rows inserted, sheets removed) meet each other's results instead of stale addresses.
- Undo and redo are local to a person: they send the exact inverse changes as a batch of their own.
- A resent batch is recognised by `client` and `cseq` and applied once. After a lost connection the client asks for the batches after the last one it has; if the server no longer keeps them (`410`), the status becomes `stale` and the workbook must be loaded again.

## The HTTP contract

`httpProvider({ base })` talks to four endpoints:

| Request | |
|---|---|
| `GET {base}/snapshot` | `{ workbook, seq }` — the workbook as JSON and the number of the last batch in it |
| `POST {base}/batches` | A batch `{ client, cseq, calls?, deltas?, user? }` → `{ seq }` |
| `GET {base}/batches?after=N&wait=S` | `{ batches }` after number N; holds the request up to S seconds when there is nothing new (long polling); `410` when N is too old |
| `POST {base}/presence` | Your presence → `{ presence: [...] }`, everybody seen in the last 30 seconds |

Options: `wait` (long-poll seconds), `interval` (pause between polls), `headers`, `fetch`.

## The server

`SheetServer` is the logic, with no transport; `sheetHandler` maps a framework-independent request to the four endpoints above:

```ts
import { SheetServer, sheetHandler } from '@dskripchenko/sheet'

const server = new SheetServer({ workbook: json, seq: 0 })
const handle = sheetHandler(server, { maxWait: 25 })

// in any HTTP framework, after you have checked who the user is:
const res = await handle({ method: req.method, path: 'batches', query: req.query, body: req.body })
reply.status(res.status).json(res.body)
```

- `server.receive(batch)` validates, numbers and applies a batch. Only the editing methods in `EDIT_METHODS` can be called; a batch is limited in calls, changes and size (`ServerLimits`).
- `server.snapshot()` returns the current workbook and number; save it where you keep documents.
- `server.since(seq)` and `server.wait(seq, ms)` serve the log; `server.touch(presence)` serves presence.

**Permissions are the host's.** The server does not know users. Check that a person may read before `GET` and may edit before `POST batches`; `sheetHandler` tells reads from writes by the method, so a read-only user can be allowed `GET` alone. Presence is sanitised (colours must be `#rrggbb`, names are cut to 60 characters, positions are bounded) before it reaches anyone.

A host in another language can keep only the ordered log and the last snapshot: a client loads the snapshot and repeats the batches after it. Producing new snapshots needs something that can apply batches, such as the Node server above.

## Other transports

`SheetProvider` is a small interface (`load`, `send`, `onBatch`, `resume`, `presence`, `status`, `close`). `httpProvider` is one implementation; `MemoryHub` is another, for tests and demos with several editors on one page:

```ts
import { MemoryHub } from '@dskripchenko/sheet'

const hub = new MemoryHub({ workbook: json, seq: 0 }, 80)   // 80 ms of latency
const a = hub.provider()
const b = hub.provider()
```

A WebSocket provider is a few lines on top of the same interface: send batches as messages and call the `onBatch` callbacks with the server's answers.
