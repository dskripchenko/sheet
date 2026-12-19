/** A number that is not a usable value (the engine never returns one, but files can hold them). */
export function isErrorValue(v: number): boolean {
  return !Number.isFinite(v)
}
