import type { Delta } from '../model/delta'
import { Session, type SessionOptions } from '../model/session'
import { EDIT_METHODS, applyBatch, encodeCall, inverseOf, runCall } from './calls'
import type { Batch, Call, Presence, SeqBatch, SheetProvider } from './types'

export interface SyncOptions {
  client?: string
  user?: string
  session?: SessionOptions
}

interface Pending {
  cseq: number
  /** What the copy shows of this batch now: it is taken back and applied again when the base changes. */
  applied: Delta[]
  /** For calls: the history step to keep up to date. For exact changes: what was sent. */
  step: Delta[]
  calls?: Call[]
  deltas?: Delta[]
}

function newId(): string {
  const c = (globalThis as { crypto?: { randomUUID?: () => string } }).crypto
  return c?.randomUUID?.() ?? Math.random().toString(36).slice(2) + Date.now().toString(36)
}

/**
 * Keeps a {@link Session} in step with a server.
 *
 * - `session` is the session to give to the editor. What it does is shown at
 *   once and sent as a batch of calls.
 * - The server's batches are applied in its order. The copy shows them with
 *   its own unacknowledged batches repeated on top: when a batch from someone
 *   else arrives, ours are taken back, the new one is applied, and ours are
 *   made again, so that the structure edits of two people meet.
 * - Our own batch coming back is the acknowledgement.
 *
 * Every copy applies the same batches in the same order, so all of them end
 * up equal once the queues drain. Undo is local: it sends the exact inverse
 * of your own last step; it never takes back others' changes.
 */
export class SheetSync {
  /** The session for the editor: its editing methods are sent to the server. */
  readonly session: Session
  /** The plain session behind it. */
  readonly raw: Session
  readonly client: string
  private seq = 0
  private cseq = 0
  private pending: Pending[] = []
  private early = new Map<number, SeqBatch>()
  private offs: (() => void)[] = []
  private capture: { step: Delta[]; source: 'local' | 'undo' | 'redo'; deltas: Delta[] } | null = null
  private calls: Call[] | null = null
  private depth = 0
  private recording = false
  private listeners = new Set<() => void>()

  private constructor(
    private readonly provider: SheetProvider,
    session: Session,
    seq: number,
    private readonly options: SyncOptions,
  ) {
    this.raw = session
    this.client = options.client ?? newId()
    this.seq = seq
    this.session = this.wrap(session)
    this.offs.push(
      session.onDeltas((deltas, source, step) => {
        if (source !== 'remote' && this.capture === null && this.recording) this.capture = { step, source, deltas }
      }),
    )
    this.offs.push(provider.onBatch((b) => this.receive(b)))
  }

  /** Loads the server's workbook and starts to follow it. */
  static async connect(provider: SheetProvider, options: SyncOptions = {}): Promise<SheetSync> {
    const early: SeqBatch[] = []
    const off = provider.onBatch((b) => early.push(b))
    const snap = await provider.load()
    off()
    const sync = new SheetSync(provider, Session.fromJSON(snap.workbook, { trustCached: true, ...options.session }), snap.seq, options)
    for (const b of early) sync.receive(b)
    return sync
  }

  /** Called when the number of unacknowledged edits may have changed. Returns an unsubscribe. */
  onPending(cb: () => void): () => void {
    this.listeners.add(cb)
    return () => this.listeners.delete(cb)
  }

  get pendingCount(): number {
    return this.pending.length
  }

  get lastSeq(): number {
    return this.seq
  }

  // Local edits

  private wrap(target: Session): Session {
    return new Proxy(target, {
      get: (t, prop) => {
        if (typeof prop === 'string') {
          if (EDIT_METHODS.has(prop)) return (...args: unknown[]) => this.edit(prop, args)
          if (prop === 'batch') return <T>(fn: () => T) => this.group(fn)
          if (prop === 'undo') return () => this.history('undo')
          if (prop === 'redo') return () => this.history('redo')
        }
        const v = Reflect.get(t, prop, t)
        return typeof v === 'function' ? v.bind(t) : v
      },
    })
  }

  private edit(method: string, args: unknown[]): unknown {
    // A name picked from the copy's state would differ on other copies, and later changes refer to it.
    if (method === 'addSheet' && args[0] === undefined) args = [this.raw.workbook.freshSheetName(), ...args.slice(1)]
    const target = this.raw as unknown as Record<string, (...a: unknown[]) => unknown>
    if (this.depth > 0) {
      this.calls!.push(encodeCall(method, args))
      return target[method]!(...args)
    }
    return this.record([encodeCall(method, args)], () => target[method]!(...args))
  }

  private group<T>(fn: () => T): T {
    if (this.depth > 0) return fn()
    return this.record([], () => this.raw.batch(fn))
  }

  private record<T>(calls: Call[], run: () => T): T {
    this.calls = calls
    this.capture = null
    this.recording = true
    this.depth++
    let result: T
    try {
      result = run()
    } finally {
      this.depth--
      this.recording = false
    }
    const cap = this.capture as { step: Delta[]; source: string; deltas: Delta[] } | null
    this.capture = null
    this.calls = null
    if (cap && calls.length) this.submit({ calls, step: cap.step, applied: [...cap.step] })
    return result
  }

  private history(kind: 'undo' | 'redo'): boolean {
    this.capture = null
    this.recording = true
    let done: boolean
    try {
      done = kind === 'undo' ? this.raw.undo() : this.raw.redo()
    } finally {
      this.recording = false
    }
    const cap = this.capture as { step: Delta[]; source: string; deltas: Delta[] } | null
    this.capture = null
    if (done && cap) {
      const sent = [...cap.deltas]
      this.submit({ deltas: sent, step: sent, applied: sent })
    }
    return done
  }

  private submit(p: Omit<Pending, 'cseq'>): void {
    const pending: Pending = { ...p, cseq: ++this.cseq }
    this.pending.push(pending)
    const batch: Batch = { client: this.client, cseq: pending.cseq, ...(this.options.user ? { user: this.options.user } : {}) }
    if (pending.calls) batch.calls = pending.calls
    else batch.deltas = pending.deltas ?? pending.step
    this.provider.send(batch)
    this.listeners.forEach((l) => l())
  }

  // The server's batches

  private receive(b: SeqBatch): void {
    if (b.seq <= this.seq) return
    if (b.seq > this.seq + 1) {
      this.early.set(b.seq, b)
      return
    }
    this.applyConfirmed(b)
    let next = this.early.get(this.seq + 1)
    while (next) {
      this.early.delete(next.seq)
      this.applyConfirmed(next)
      next = this.early.get(this.seq + 1)
    }
    for (const s of this.early.keys()) if (s <= this.seq) this.early.delete(s)
  }

  private applyConfirmed(b: SeqBatch): void {
    this.seq = b.seq
    if (b.client === this.client) {
      const i = this.pending.findIndex((p) => p.cseq === b.cseq)
      if (i >= 0) this.pending.splice(0, i + 1)
      this.listeners.forEach((l) => l())
      return
    }
    if (this.pending.length === 0) {
      applyBatch(this.raw, b)
      return
    }
    // Take back what we have shown but the server has not confirmed, apply
    // the batch, and make ours again on top of it.
    const undo: Delta[] = []
    for (let i = this.pending.length - 1; i >= 0; i--) undo.push(...inverseOf(this.pending[i]!.applied))
    this.raw.applyRemote(undo)
    applyBatch(this.raw, b)
    for (const p of this.pending) {
      if (p.calls) {
        const calls = p.calls
        const again = this.raw.silently(() => {
          this.raw.batch(() => {
            for (const c of calls) runCall(this.raw, c)
          })
        }).deltas
        p.step.splice(0, p.step.length, ...again)
        p.applied = [...again]
      } else {
        p.applied = this.raw.applyRemote(p.step)
      }
    }
  }

  /** After a reconnect: resend what was not acknowledged (the server ignores duplicates). */
  resend(): void {
    this.provider.resume?.(this.seq)
    for (const p of this.pending) {
      const batch: Batch = { client: this.client, cseq: p.cseq, ...(this.options.user ? { user: this.options.user } : {}) }
      if (p.calls) batch.calls = p.calls
      else batch.deltas = p.deltas ?? p.step
      this.provider.send(batch)
    }
  }

  sendPresence(p: Omit<Presence, 'client'>): void {
    this.provider.presence?.send({ ...p, client: this.client, ...(this.options.user ? { user: this.options.user } : {}) })
  }

  close(): void {
    for (const off of this.offs) off()
    this.provider.close?.()
  }
}
