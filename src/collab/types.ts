import type { Delta } from '../model/delta'
import type { Range } from '../model/ref'
import type { WorkbookJSON } from '../model/types'

/** One call of an editing method of the session, with its arguments as JSON. */
export interface Call {
  m: string
  a: unknown[]
}

/**
 * One user action as a client sends it: the editing calls that were made, or,
 * for undo and redo, the exact changes. Calls are repeated on every copy, in
 * the server's order, so that structural edits (rows inserted, sheets
 * removed) meet each other's results instead of stale positions.
 */
export interface Batch {
  /** The sending client (a browser tab). */
  client: string
  /** The client's own counter: with `client`, identifies the batch (resends are deduplicated). */
  cseq: number
  calls?: Call[]
  deltas?: Delta[]
  /** Who made the change (optional). */
  user?: string
}

/** A batch in the server's order. */
export interface SeqBatch extends Batch {
  seq: number
}

export interface Snapshot {
  workbook: WorkbookJSON
  /** The last batch the workbook includes. */
  seq: number
}

export interface Presence {
  client: string
  user?: string
  name?: string
  color?: string
  sheet?: string
  /** The active cell. */
  active?: { row: number; col: number }
  ranges?: Range[]
  /** Set by the server or the receiver: ms since epoch. */
  at?: number
}

/** `stale`: the server no longer has the batches this client missed; the workbook must be loaded again. */
export type ConnectionStatus = 'connecting' | 'online' | 'offline' | 'stale'

/** The transport. The workbook does not know how batches travel. */
export interface SheetProvider {
  /** The current workbook and the number of the last batch in it. */
  load(): Promise<Snapshot>
  /** Sends a batch; the server echoes it back through `onBatch` in its order (the acknowledgement). */
  send(batch: Batch): void
  /** Batches in the server's order, starting after the loaded snapshot. Returns an unsubscribe. */
  onBatch(cb: (batch: SeqBatch) => void): () => void
  /** Called after a reconnect: batches after `seq` should follow. */
  resume?(seq: number): void
  presence?: {
    send(p: Presence): void
    on(cb: (all: Presence[]) => void): () => void
  }
  status?: { on(cb: (s: ConnectionStatus) => void): () => void }
  close?(): void
}
