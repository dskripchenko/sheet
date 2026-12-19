import { Session, type SessionOptions } from '../model/session'
import type { WorkbookJSON } from '../model/types'
import { EDIT_METHODS, applyBatch } from './calls'
import { cleanPresence } from './presence'
import type { Batch, Presence, SeqBatch, Snapshot } from './types'

export interface ServerLimits {
  /** Calls in one batch. */
  maxCalls: number
  /** Changes in one batch of exact changes (undo, redo). */
  maxDeltas: number
  /** The size of one batch as JSON, characters. */
  maxBytes: number
}

const DEFAULT_LIMITS: ServerLimits = { maxCalls: 200, maxDeltas: 100_000, maxBytes: 4_000_000 }

/**
 * The reference server logic: orders batches, deduplicates resends, keeps the
 * workbook and a log for clients that resume. A host (a Node server, the
 * playground) wraps it with a transport and storage. A host in another
 * language can keep only the ordered log and the last snapshot: a client
 * loads the snapshot and repeats the batches after it.
 */
export class SheetServer {
  private readonly session: Session
  private seq: number
  private log: SeqBatch[] = []
  /** The last cseq per client, and the seq it got: a resend gets the same answer. */
  private seen = new Map<string, { cseq: number; seq: number }>()
  private presence = new Map<string, Presence>()
  private waiters = new Set<() => void>()

  constructor(
    snapshot: Snapshot = { workbook: { version: 1, sheets: [{ name: 'Sheet1' }] } as WorkbookJSON, seq: 0 },
    private readonly limits: ServerLimits = DEFAULT_LIMITS,
    /** Keep this many batches for resuming clients; older ones are only in the snapshot. */
    private readonly keep = 10_000,
    options: SessionOptions = {},
  ) {
    this.session = Session.fromJSON(snapshot.workbook, { historyLimit: 0, trustCached: true, ...options })
    this.seq = snapshot.seq
  }

  snapshot(): Snapshot {
    return { workbook: this.session.toJSON(), seq: this.seq }
  }

  /**
   * Accepts a batch: returns it with its number; `fresh` is false for a
   * resend of a batch already applied. Throws on a batch over the limits or
   * one that does not look like a batch.
   */
  receive(batch: Batch): { batch: SeqBatch; fresh: boolean } {
    const last = this.seen.get(batch.client)
    if (last && batch.cseq <= last.cseq) {
      const old = this.log.find((b) => b.client === batch.client && b.cseq === batch.cseq)
      return { batch: old ?? { ...batch, seq: last.seq }, fresh: false }
    }
    this.check(batch)
    const seq = ++this.seq
    const ordered: SeqBatch = { ...batch, seq }
    applyBatch(this.session, ordered)
    this.log.push(ordered)
    if (this.log.length > this.keep) this.log.splice(0, this.log.length - this.keep)
    this.seen.set(batch.client, { cseq: batch.cseq, seq })
    for (const wake of [...this.waiters]) wake()
    return { batch: ordered, fresh: true }
  }

  private check(b: Batch): void {
    if (typeof b.client !== 'string' || b.client === '' || !Number.isInteger(b.cseq)) throw new Error('A batch needs a client and a counter')
    if ((b.calls === undefined) === (b.deltas === undefined)) throw new Error('A batch holds calls or changes, not both')
    if (b.calls) {
      if (!Array.isArray(b.calls) || b.calls.length > this.limits.maxCalls) throw new Error(`A batch has more than ${this.limits.maxCalls} calls`)
      for (const c of b.calls) if (!c || !EDIT_METHODS.has(c.m) || !Array.isArray(c.a)) throw new Error('Unknown call: ' + String(c?.m))
    } else if (!Array.isArray(b.deltas) || b.deltas.length > this.limits.maxDeltas) throw new Error(`A batch has more than ${this.limits.maxDeltas} changes`)
    if (JSON.stringify(b).length > this.limits.maxBytes) throw new Error('A batch is too large')
  }

  /** Batches after `seq`, or null when they are no longer in the log (the client must reload). */
  since(seq: number): SeqBatch[] | null {
    if (seq >= this.seq) return []
    const first = this.log[0]
    if (!first || first.seq > seq + 1) return null
    return this.log.filter((b) => b.seq > seq)
  }

  /**
   * Batches after `seq`, waiting up to `ms` for one when there are none (long
   * polling). Resolves to null when the log no longer reaches back to `seq`.
   */
  wait(seq: number, ms: number): Promise<SeqBatch[] | null> {
    const now = this.since(seq)
    if (now === null || now.length > 0 || ms <= 0) return Promise.resolve(now)
    return new Promise((resolve) => {
      const done = (): void => {
        clearTimeout(timer)
        this.waiters.delete(done)
        resolve(this.since(seq))
      }
      const timer = setTimeout(done, ms)
      this.waiters.add(done)
    })
  }

  /** Updates a client's presence; returns everyone seen within `ttl` ms. */
  touch(p: Presence, now = Date.now(), ttl = 30_000): Presence[] {
    const clean = cleanPresence(p)
    if (clean) this.presence.set(clean.client, { ...clean, at: now })
    for (const [k, v] of this.presence) if ((v.at ?? 0) < now - ttl) this.presence.delete(k)
    return [...this.presence.values()]
  }
}
