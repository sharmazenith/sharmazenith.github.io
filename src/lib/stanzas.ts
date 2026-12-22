/* A shayari is written in stanzas (couplets) separated by a blank line, and its Roman, Devanagari and English boxes line up stanza by stanza.
   These helpers find which Roman stanzas were changed since the other two boxes were last made, so only those are translated again. */

const norm = (s: string) => s.split("\n").map((l) => l.replace(/\s+/g, " ").trim()).join("\n")

/* the stanzas of a text, whitespace tidied, blank ones dropped */
export function stanzas(text: string): string[] {
  return text.replace(/\r\n?/g, "\n").split(/\n(?:[ \t]*\n)+/).map(norm).filter(Boolean)
}

export interface Plan {
  /* positions (0-based) of the Roman stanzas that need a fresh Devanagari and English */
  changed: number[]
  /* for every Roman stanza, the Devanagari and English to keep, or null where it is to be translated */
  dev: (string | null)[]
  en: (string | null)[]
  /* true when the other two boxes did not line up with the old Roman, so the whole piece is translated */
  whole: boolean
  /* true when the Roman is exactly as it was (a different Roman with nothing to translate is a stanza that was removed) */
  same: boolean
}

/* Which stanzas of `roman` are new or reworded compared with `before`, and what to keep for the rest.
   Stanzas that are the same keep the Devanagari and English at their old place, as long as those boxes lined up with the old Roman. */
export function plan(before: string[], roman: string, dev: string, en: string): Plan {
  const R = stanzas(roman), D = stanzas(dev), E = stanzas(en)
  if (R.length === before.length && R.every((x, i) => x === before[i])) return { changed: [], dev: [], en: [], whole: false, same: true } // the Roman is as it was: nothing to do, whatever the other boxes hold
  const lined = D.length === before.length && E.length === before.length
  if (!lined) return { changed: R.map((_, i) => i), dev: R.map(() => null), en: R.map(() => null), whole: true, same: false }
  // longest common run of identical stanzas, so a stanza added or removed in the middle does not shift the rest
  const n = before.length, m = R.length
  const L = Array.from({ length: n + 1 }, () => new Array<number>(m + 1).fill(0))
  for (let i = n - 1; i >= 0; i--) for (let j = m - 1; j >= 0; j--) L[i][j] = before[i] === R[j] ? L[i + 1][j + 1] + 1 : Math.max(L[i + 1][j], L[i][j + 1])
  const keepDev: (string | null)[] = R.map(() => null), keepEn: (string | null)[] = R.map(() => null)
  for (let i = 0, j = 0; i < n && j < m; ) {
    if (before[i] === R[j]) { keepDev[j] = D[i]; keepEn[j] = E[i]; i++; j++ }
    else if (L[i + 1][j] >= L[i][j + 1]) i++
    else j++
  }
  return { changed: R.flatMap((_, j) => (keepDev[j] === null ? [j] : [])), dev: keepDev, en: keepEn, whole: false, same: false }
}

/* the Roman stanzas to send to the translator, as one text with blank lines between */
export const toSend = (roman: string, p: Plan) => { const R = stanzas(roman); return p.changed.map((j) => R[j]).join("\n\n") }

/* the translator's answer put back in place: null if it did not come back as one stanza for each one sent */
export function merge(p: Plan, outDev: string, outEn: string): { devanagari: string; english: string } | null {
  const d = stanzas(outDev), e = stanzas(outEn)
  if (d.length !== p.changed.length || e.length !== p.changed.length) return null
  const put = (keep: (string | null)[], got: string[]) => { let k = 0; return keep.map((s) => s ?? got[k++]).join("\n\n") }
  return { devanagari: put(p.dev, d), english: put(p.en, e) }
}
