import { SheetError } from '../model/types'

export interface XmlHandler {
  open(name: string, attrs: Record<string, string>, selfClosing: boolean): void
  close(name: string): void
  text(text: string): void
}

const MAX_DEPTH = 200
const ENTITY = /&(#x[0-9A-Fa-f]+|#[0-9]+|amp|lt|gt|quot|apos);/g
const NAMED: Record<string, string> = { amp: '&', lt: '<', gt: '>', quot: '"', apos: "'" }

function decode(s: string): string {
  if (!s.includes('&')) return s
  return s.replace(ENTITY, (_m, e: string) => {
    if (e[0] !== '#') return NAMED[e]!
    const code = e[1] === 'x' ? parseInt(e.slice(2), 16) : parseInt(e.slice(1), 10)
    const ok = code === 9 || code === 10 || code === 13 || (code >= 0x20 && code <= 0xd7ff) || (code >= 0xe000 && code <= 0xfffd) || (code >= 0x10000 && code <= 0x10ffff)
    return ok ? String.fromCodePoint(code) : ''
  })
}

/** The name without its namespace prefix. */
export function localName(name: string): string {
  const i = name.indexOf(':')
  return i < 0 ? name : name.slice(i + 1)
}

function attributes(src: string): Record<string, string> {
  const out: Record<string, string> = {}
  const re = /([^\s=/>]+)\s*=\s*(?:"([^"]*)"|'([^']*)')/g
  let m: RegExpExecArray | null
  while ((m = re.exec(src)) !== null) out[m[1]!] = decode(m[2] ?? m[3] ?? '')
  return out
}

/**
 * Reads XML as a stream of events, with names stripped of their namespace
 * prefix (attributes keep theirs, so `r:id` stays apart from `id`). It
 * refuses document type declarations, which is how entity bombs and external
 * entities get in; the five predefined entities and numeric references are
 * the only ones it knows.
 */
export function parseXmlStream(input: string, h: XmlHandler): void {
  const s = input.charCodeAt(0) === 0xfeff ? input.slice(1) : input
  let i = 0
  let depth = 0
  const stack: string[] = []
  const n = s.length
  while (i < n) {
    const lt = s.indexOf('<', i)
    if (lt < 0) {
      if (s.slice(i).trim() !== '' && depth > 0) throw new SheetError('The XML ends inside an element')
      break
    }
    if (lt > i && depth > 0) h.text(decode(s.slice(i, lt)))
    i = lt
    if (s.startsWith('<!--', i)) {
      const end = s.indexOf('-->', i + 4)
      if (end < 0) throw new SheetError('The XML has an unclosed comment')
      i = end + 3
    } else if (s.startsWith('<![CDATA[', i)) {
      const end = s.indexOf(']]>', i + 9)
      if (end < 0) throw new SheetError('The XML has an unclosed CDATA section')
      if (depth > 0) h.text(s.slice(i + 9, end))
      i = end + 3
    } else if (s.startsWith('<?', i)) {
      const end = s.indexOf('?>', i + 2)
      if (end < 0) throw new SheetError('The XML has an unclosed declaration')
      i = end + 2
    } else if (s.startsWith('<!', i)) {
      throw new SheetError('The XML has a document type declaration, which is not accepted')
    } else if (s[i + 1] === '/') {
      const end = s.indexOf('>', i)
      if (end < 0) throw new SheetError('The XML has an unclosed tag')
      const name = localName(s.slice(i + 2, end).trim())
      if (stack.pop() !== name) throw new SheetError('The XML has mismatched tags')
      depth--
      h.close(name)
      i = end + 1
    } else {
      let j = i + 1
      let quote = ''
      while (j < n) {
        const ch = s[j]!
        if (quote) {
          if (ch === quote) quote = ''
        } else if (ch === '"' || ch === "'") quote = ch
        else if (ch === '>') break
        j++
      }
      if (j >= n) throw new SheetError('The XML has an unclosed tag')
      const selfClosing = s[j - 1] === '/'
      const body = s.slice(i + 1, selfClosing ? j - 1 : j)
      const sp = body.search(/\s/)
      const rawName = sp < 0 ? body : body.slice(0, sp)
      if (rawName === '') throw new SheetError('The XML has a tag without a name')
      const name = localName(rawName)
      const attrs = sp < 0 ? {} : attributes(body.slice(sp))
      if (selfClosing) {
        h.open(name, attrs, true)
        h.close(name)
      } else {
        if (++depth > MAX_DEPTH) throw new SheetError('The XML is nested too deeply')
        stack.push(name)
        h.open(name, attrs, false)
      }
      i = j + 1
    }
  }
  if (depth !== 0) throw new SheetError('The XML ends inside an element')
}

export interface XmlNode {
  name: string
  attrs: Record<string, string>
  children: XmlNode[]
  /** The text directly inside the element, in one piece. */
  text: string
}

/** The whole document as a tree; fine for the small parts of a workbook. */
export function parseXml(input: string): XmlNode {
  const root: XmlNode = { name: '#document', attrs: {}, children: [], text: '' }
  const stack: XmlNode[] = [root]
  parseXmlStream(input, {
    open(name, attrs) {
      const node: XmlNode = { name, attrs, children: [], text: '' }
      stack[stack.length - 1]!.children.push(node)
      stack.push(node)
    },
    close() {
      stack.pop()
    },
    text(t) {
      stack[stack.length - 1]!.text += t
    },
  })
  const top = root.children[0]
  if (!top) throw new SheetError('The XML has no content')
  return top
}

export function child(node: XmlNode | undefined, name: string): XmlNode | undefined {
  return node?.children.find((c) => c.name === name)
}

export function children(node: XmlNode | undefined, name: string): XmlNode[] {
  return node ? node.children.filter((c) => c.name === name) : []
}

/** An attribute by its local name, whatever namespace prefix the file chose for it. */
export function attr(attrs: Record<string, string>, name: string): string | undefined {
  if (name in attrs) return attrs[name]
  for (const k of Object.keys(attrs)) if (k.endsWith(':' + name)) return attrs[k]
  return undefined
}

function xmlSafe(s: string): string {
  let clean = true
  for (let i = 0; i < s.length; i++) {
    const c = s.charCodeAt(i)
    if (c < 0x20 ? c !== 9 && c !== 10 && c !== 13 : c >= 0xd800 && c <= 0xdfff) {
      clean = false
      break
    }
    if (c === 0xfffe || c === 0xffff) {
      clean = false
      break
    }
  }
  if (clean) return s
  let out = ''
  for (const ch of s) {
    const c = ch.codePointAt(0)!
    if (c === 9 || c === 10 || c === 13 || (c >= 0x20 && c <= 0xd7ff) || (c >= 0xe000 && c <= 0xfffd) || c >= 0x10000) out += ch
  }
  return out
}

/** Escapes text for an element or an attribute, dropping characters XML cannot carry. */
export function escapeXml(s: string): string {
  return xmlSafe(s).replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;').replace(/"/g, '&quot;')
}
