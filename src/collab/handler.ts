import type { SheetServer } from './server'
import { cleanPresence } from './presence'
import type { Batch } from './types'

export interface SheetRequest {
  method: string
  /** What follows the workbook's base URL: `snapshot`, `batches` or `presence`. */
  path: string
  /** Query parameters (`after`, `wait`). */
  query?: Record<string, string | undefined>
  /** The parsed JSON body of a POST. */
  body?: unknown
}

export interface SheetResponse {
  status: number
  body: unknown
}

/**
 * The HTTP contract of {@link httpProvider} on top of a {@link SheetServer},
 * independent of any web framework: a host maps its request to a
 * {@link SheetRequest} (after checking who may read or edit) and sends the
 * response back as JSON.
 *
 * `maxWait` caps the long poll in seconds. Reads and writes are told apart by
 * the method, so a host can allow read-only users to GET alone.
 */
export function sheetHandler(server: SheetServer, options: { maxWait?: number } = {}): (req: SheetRequest) => Promise<SheetResponse> {
  const maxWait = options.maxWait ?? 25
  return async (req) => {
    const path = req.path.replace(/^\/+|\/+$/g, '')
    try {
      if (path === 'snapshot' && req.method === 'GET') return { status: 200, body: server.snapshot() }
      if (path === 'batches' && req.method === 'GET') {
        const after = Number(req.query?.after ?? 0)
        const wait = Math.min(Math.max(Number(req.query?.wait ?? 0), 0), maxWait)
        if (!Number.isInteger(after) || after < 0) return { status: 400, body: { error: 'after must be a number' } }
        const batches = await server.wait(after, wait * 1000)
        if (batches === null) return { status: 410, body: { error: 'The workbook must be loaded again' } }
        return { status: 200, body: { batches } }
      }
      if (path === 'batches' && req.method === 'POST') {
        const { batch } = server.receive(req.body as Batch)
        return { status: 200, body: { seq: batch.seq } }
      }
      if (path === 'presence' && req.method === 'POST') {
        const p = cleanPresence(req.body)
        if (!p) return { status: 400, body: { error: 'A presence needs a client' } }
        return { status: 200, body: { presence: server.touch(p) } }
      }
      return { status: 404, body: { error: 'Not found' } }
    } catch (e) {
      return { status: 400, body: { error: e instanceof Error ? e.message : 'Bad request' } }
    }
  }
}
