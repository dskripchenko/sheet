// Model data is plain JSON. structuredClone throws on Vue reactive proxies, which hosts commonly pass in.
export function clone<T>(value: T): T {
  return JSON.parse(JSON.stringify(value)) as T
}
