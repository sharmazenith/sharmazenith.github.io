import { getCollection, type CollectionEntry } from "astro:content"
import { untag } from "./untag"

export type Piece = CollectionEntry<"elsewhere">
export type PieceType = Piece["data"]["type"]

/* filter keys, labels and the plural each is counted under */
export const TYPES = [
  { key: "shayari", seg: "shayari", label: "Shayari", empty: "No shayari yet." },
  { key: "note", seg: "notes", label: "Notes", empty: "No notes yet." },
  { key: "quote", seg: "quotes", label: "Quotes", empty: "No quotes yet." },
] as const
export type Seg = (typeof TYPES)[number]["seg"]
export const segOf = (t: PieceType): Seg => TYPES.find((x) => x.key === t)!.seg
export const hrefOf = (e: Piece) => `/elsewhere/${segOf(e.data.type)}/${e.id}/`

export async function getPieces(): Promise<Piece[]> {
  return (await getCollection("elsewhere", (e) => !e.data.draft)).sort((a, b) => b.data.date.getTime() - a.data.date.getTime())
}

// Non empty lines stay as lines; a blank line becomes a gap between couplets.
export interface Line { text: string; gap: boolean }
export function toLines(body: string | undefined): Line[] {
  const out: Line[] = []
  for (const raw of (body ?? "").replace(/\r/g, "").trim().split("\n")) {
    const text = raw.trim()
    if (!text) { if (out.length && !out[out.length - 1].gap) out.push({ text: "", gap: true }); continue }
    out.push({ text, gap: false })
  }
  while (out.length && out[out.length - 1].gap) out.pop()
  return out
}

/* script and translation variants of a poem or quote, with the lang tag each needs for correct shaping */
export interface Variant { key: "devanagari" | "roman" | "english"; label: string; lang: string; text: string }
export function variantsOf(e: Piece): Variant[] {
  const { devanagari, roman, english, lang } = e.data
  const list: Variant[] = []
  if (devanagari?.trim()) list.push({ key: "devanagari", label: "देवनागरी", lang: "hi", text: devanagari })
  if (roman?.trim()) list.push({ key: "roman", label: "Roman", lang: `${lang === "ur" ? "ur" : "hi"}-Latn`, text: roman })
  if (english?.trim()) list.push({ key: "english", label: "English", lang: "en", text: english })
  if (list.length === 0 && (e.body ?? "").trim()) {
    list.push({ key: lang === "en" ? "english" : "devanagari", label: lang === "en" ? "English" : "Original", lang, text: e.body ?? "" })
  }
  if (e.data.type !== "quote") return list
  // a quote is one text, in its own language: anything left over in another box is not part of it
  const own = list.find((v) => v.key === (lang === "en" ? "english" : lang === "ur" ? "roman" : "devanagari")) ?? list[0]
  // an English quote saved while the editor was set to Hindi is still English: go by the letters, so it gets the right type
  return (own ? [own] : []).map((v) => ({ ...v, text: untag(v.text) })).filter((v) => v.text)
    .map((v) => (v.key === "devanagari" && !/[\u0900-\u097F\u0600-\u06FF]/.test(v.text) ? { key: "english" as const, label: "English", lang: "en", text: v.text } : v))
}

/* a quote stands on its own words: its one text, and who said it */
export function quoteOf(e: Piece): { text: string; lang: string; by: string } {
  const vs = variantsOf(e)
  const v = vs.find((x) => x.key === "roman") ?? vs[0]
  return { text: v ? stanzasOf(v.text).join("\n\n") : "", lang: v?.lang ?? e.data.lang, by: untag(e.data.attribution ?? "") }
}

/* the row label: the title, or for untitled shayari (and every quote) the first line of the first variant */
export function labelOf(e: Piece): string {
  if (e.data.title && e.data.type !== "quote") return e.data.title
  const first = variantsOf(e)[0]
  return toLines(first?.text).find((l) => !l.gap)?.text ?? "Untitled"
}

const MONTHS = ["Jan", "Feb", "Mar", "Apr", "May", "Jun", "Jul", "Aug", "Sep", "Oct", "Nov", "Dec"]
export const fmtDay = (d: Date) => `${d.getUTCDate()} ${MONTHS[d.getUTCMonth()]} ${d.getUTCFullYear()}`

/* the word list of a shayari: lines of "Devanagari | Roman | English" (a word may also be just "Roman | English") */
export interface Word { dev: string; rom: string; en: string }
export function wordsOf(e: Piece): Word[] {
  return (e.data.words ?? "").replace(/\r/g, "").split("\n").map((l) => l.split("|").map((x) => x.trim())).filter((p) => p.length >= 2 && p.some(Boolean))
    .map((p) => (p.length >= 3 ? { dev: p[0], rom: p[1], en: p.slice(2).join(" | ") } : { dev: "", rom: p[0], en: p[1] }))
}

/* ---------- the index of first lines ---------- */
const trimEnd = (s: string) => s.replace(/[\s,;:]+$/, "")
/* a stanza is a run of lines; a blank line ends it */
export const stanzasOf = (text: string) => text.replace(/\r/g, "").trim().split(/\n\s*\n/).map((st) => st.split("\n").map((l) => l.trim()).filter(Boolean).join("\n")).filter(Boolean)
const plain = (md: string) => md.replace(/^---[\s\S]*?---/, "").replace(/^import .*$/gm, "").replace(/<[^>]+>/g, "").replace(/!?\[([^\]]*)\]\([^)]*\)/g, "$1").replace(/^#{1,6}\s+/gm, "").replace(/[*_`>]/g, "")
/* the first sentence of a note */
export function firstSentence(body?: string): string {
  const para = plain(body ?? "").trim().split(/\n\s*\n/).find((p) => p.trim()) ?? ""
  const flat = para.replace(/\s+/g, " ").trim()
  return trimEnd((flat.match(/^.+?[.!?](?=\s|$)/)?.[0] ?? flat))
}
/* the first line of each script of a shayari or quote (Devanagari and Roman, or English when that is all there is) */
export function firstLinesOf(e: Piece): { key: Variant["key"]; lang: string; text: string }[] {
  const vs = variantsOf(e)
  const scripts = vs.filter((v) => v.key !== "english")
  return (scripts.length ? scripts : vs).map((v) => ({ key: v.key, lang: v.lang, text: trimEnd(toLines(v.text).find((l) => !l.gap)?.text ?? "") })).filter((v) => v.text)
}
export const fmtLong = (d: Date) => d.toLocaleDateString("en-GB", { day: "numeric", month: "long", year: "numeric", timeZone: "UTC" }) // 26 November 2026
export const fmtMonth = (d: Date) => `${MONTHS[d.getUTCMonth()]} ${d.getUTCFullYear()}`
