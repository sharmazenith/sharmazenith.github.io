import { getChoice, setChoice, preload, tick, audition, KEYS } from "./typing"
import { toDevanagari } from "../lib/translit"
import { justify } from "./justify"
import * as md from "./mdedit"
import { stanzas, plan, toSend, merge } from "../lib/stanzas"
// Admin only: write, edit, unpublish. Nothing here is visible to visitors; it all hangs off a signed token
// that only exists in this browser after signing in at /admin/login. The Worker re-checks every call.

const rail = document.getElementById("rail") as HTMLElement
const api = rail.dataset.api ?? ""
const TOKEN = "admin-token"
const AUTOSAVE = "elsewhere-draft"
const root = document.documentElement
const pane = () => document.getElementById("pane") as HTMLElement
const writeBtn = document.getElementById("write-entry") as HTMLButtonElement
const tpl = document.getElementById("editor-tpl") as HTMLTemplateElement

type Lang = "hi" | "ur" | "en"
export type Type = "shayari" | "note" | "quote"
const BOXES = ["devanagari", "roman", "english"] as const
export interface Fields { type: Type; lang: Lang; date: string; title: string; attribution: string; devanagari: string; roman: string; english: string; words: string; photo: string; draft?: boolean }
const PRIMARY: Record<Lang, "devanagari" | "roman" | "english"> = { hi: "devanagari", ur: "roman", en: "english" }
const SEG: Record<Type, string> = { shayari: "shayari", note: "notes", quote: "quotes" }

/* ---------- the token ---------- */
function token(): string | null {
  try {
    const t = localStorage.getItem(TOKEN)
    if (!t) return null
    const p = JSON.parse(atob(t.split(".")[0].replace(/-/g, "+").replace(/_/g, "/")))
    if (p.exp * 1000 < Date.now()) { localStorage.removeItem(TOKEN); return null }
    return t
  } catch { return null }
}
export function refreshAdmin() {
  const on = !!token()
  root.toggleAttribute("data-admin", on)
  writeBtn.hidden = !on
  const out = document.getElementById("sign-out"); if (out) out.hidden = !on
  const movie = document.getElementById("movie-entry"); if (movie) movie.hidden = !on
  document.querySelectorAll<HTMLElement>(".admin-bar").forEach((e) => (e.hidden = !on))
}

export async function call(method: string, path: string, body?: unknown, signal?: AbortSignal): Promise<{ status: number; data: any }> {
  const t = token()
  if (!t) return { status: 401, data: { error: "unauthorized" } }
  try {
    const res = await fetch(api + path, { method, headers: { authorization: `Bearer ${t}`, ...(body ? { "content-type": "application/json" } : {}) }, body: body ? JSON.stringify(body) : undefined, signal })
    const data = await res.json().catch(() => ({}))
    if (res.status === 401) { try { localStorage.removeItem(TOKEN) } catch { /* ignore */ } refreshAdmin() }
    return { status: res.status, data }
  } catch (e) { if ((e as Error)?.name === "AbortError") return { status: -1, data: {} }; return { status: 0, data: { error: "Couldn't reach the publishing service. Nothing was changed." } } }
}
export function explain(r: { status: number; data: any }): string {
  if (r.status === 401) return "You're signed out. Open /admin/login to sign in again."
  if (r.status === 409) return "This piece changed elsewhere. Reload to get the latest."
  if (r.status === 422 && Array.isArray(r.data?.errors)) return r.data.errors.join(". ") + "."
  return r.data?.error ?? "Something went wrong. Nothing was changed."
}

/* ---------- the editor ---------- */
export const today = () => new Intl.DateTimeFormat("en-CA", { timeZone: "America/Chicago" }).format(new Date()) // YYYY-MM-DD, Chicago time
const blank = (type: Type = "shayari"): Fields => ({ type, lang: type === "shayari" ? "hi" : "en", date: today(), title: "", attribution: "", devanagari: "", roman: "", english: "", words: "", photo: "" })
/* unfinished writing is kept per kind, so starting a note never writes over a half done shayari */
export const keyFor = (t: Type) => `${AUTOSAVE}-${t}`
export function forget(t: Type) { try { localStorage.removeItem(keyFor(t)) } catch { /* ignore */ } }
export function saved(t: Type): (Fields & { dated?: boolean }) | null {
  try {
    const old = JSON.parse(localStorage.getItem(AUTOSAVE) ?? "null") // the single shared slot used before
    if (old?.type) { if (!localStorage.getItem(keyFor(old.type))) localStorage.setItem(keyFor(old.type), JSON.stringify(old)); localStorage.removeItem(AUTOSAVE) }
    const f = JSON.parse(localStorage.getItem(keyFor(t)) ?? "null")
    if (f && !f.dated) f.date = today() // a piece picked up again is dated today, unless a date was chosen by hand
    return f
  } catch { return null }
}
let dated = false
let keepNow = () => {}
/* the box a piece is written in: a shayari in Roman, unless only the Devanagari is there */
const primaryOf = (f: Fields) => (f.type !== "shayari" ? PRIMARY[f.lang] : !f.roman.trim() && f.devanagari.trim() ? "devanagari" : "roman")
let ed: HTMLFormElement | null = null
let mode: { kind: "new" } | { kind: "edit"; slug: string; sha: string } = { kind: "new" }
/* the Roman stanzas the other two boxes were last made from: the piece as it was opened, or as last translated or published.
   Publish compares the Roman with it, and translates again only the stanzas that differ. null for a piece not yet translated or saved. */
let baseline: string[] | null = null
/* a piece reopened from a saved draft: nothing says whether its Devanagari and English still match its Roman, so Publish asks once */
let unsure = false, fromDraft = false

/* textareas grow with what is typed, so nothing is hidden behind a scrollbar */
function grow(t: HTMLTextAreaElement) { t.style.height = "auto"; t.style.height = `${Math.max(t.scrollHeight + 2, root.hasAttribute("data-writing") ? Math.round(innerHeight * 0.45) : 150)}px` }
const seg = (name: string) => ed!.querySelector<HTMLElement>(`[data-seg="${name}"]`)!
const input = (name: string) => ed!.elements.namedItem(name) as HTMLInputElement | HTMLTextAreaElement
function read(): Fields {
  const on = (name: string) => seg(name).querySelector<HTMLElement>('[aria-pressed="true"]')!.dataset.val!
  return {
    type: on("type") as Type, lang: on("lang") as Lang, date: input("date").value, title: input("title").value,
    attribution: "", devanagari: input("devanagari").value, roman: input("roman").value, english: input("english").value,
    words: readWords(), photo: input("photo").value,
  }
}
function write(f: Fields) {
  for (const [name, val] of [["type", f.type], ["lang", f.lang]] as const) seg(name).querySelectorAll<HTMLElement>("button").forEach((b) => b.setAttribute("aria-pressed", String(b.dataset.val === val)))
  for (const k of ["date", "title", "devanagari", "roman", "english"] as const) input(k).value = f[k] ?? ""
  input("photo").value = f.photo ?? ""
  drawWords(f.words ?? "")
  syncPhoto()
  layout()
}
/* a shayari shows all three boxes; a note shows one box, in the language chosen */
function layout() {
  syncDate()
  const f = read()
  const verse = f.type === "shayari"
  ed!.dataset.kind = verse ? "verse" : "single"
  for (const k of BOXES) ed!.querySelector<HTMLElement>(`[data-var="${k}"]`)!.hidden = !verse && k !== PRIMARY[f.lang]
  seg("lang").hidden = verse; ed!.querySelector<HTMLElement>(".ed-sep")!.hidden = verse // a shayari has all its scripts, so there is no language to choose
  ed!.querySelector<HTMLElement>("[data-words]")!.hidden = !verse
  const source = f.devanagari.trim() || f.roman.trim()
  const tr = ed!.querySelector<HTMLButtonElement>('[data-act="translate"]')!
  tr.hidden = !verse
  tr.disabled = !source || ed!.classList.contains("ed-busy")
  const vo = ed!.querySelector<HTMLButtonElement>('[data-act="voice"]')! // the Voice is for notes: a shayari is not rephrased
  vo.hidden = f.type !== "note"
  vo.disabled = !f[PRIMARY[f.lang]].trim() || ed!.classList.contains("ed-busy")
  // markdown is read on notes only; a shayari or quote is shown exactly as written
  const prose = f.type === "note"
  ed!.querySelector<HTMLElement>("[data-md-bar]")!.hidden = !prose
  ed!.querySelectorAll<HTMLTextAreaElement>("textarea").forEach((t) => { md.paint(t, prose && t.name === PRIMARY[f.lang]); grow(t) })
  stats()
  input("title").placeholder = f.type === "note" ? "Title" : "Title (optional)"
  const hint = verse ? { roman: "Your shayari, in Roman", devanagari: "Or paste Devanagari here and the rest fills in", english: "The meaning, in English" } : null
  for (const k of BOXES) input(k).placeholder = hint ? hint[k] : k === PRIMARY[f.lang] ? "Start writing" : ""
}
/* The date: a small calm month card instead of the browser's own picker. The real value lives in a hidden field (YYYY-MM-DD), so saving and
   loading work as before; this only draws it and changes it. */
let calView: { y: number; m: number } | null = null
const pad2 = (n: number) => String(n).padStart(2, "0")
const isoOf = (y: number, m: number, d: number) => `${y}-${pad2(m + 1)}-${pad2(d)}`
function syncDate() {
  if (!ed) return
  const v = input("date").value, [y, m, d] = v.split("-").map(Number)
  const label = ed.querySelector<HTMLElement>("[data-date-label]"); if (!label) return
  const has = !!y && !!m && !!d
  label.textContent = has ? new Date(y, m - 1, d).toLocaleDateString("en", { day: "numeric", month: "short", year: "numeric" }) : "Pick a date"
  if (!calView) calView = has ? { y, m: m - 1 } : { y: new Date().getFullYear(), m: new Date().getMonth() }
  drawCal()
}
function drawCal() {
  if (!ed || !calView) return
  const grid = ed.querySelector<HTMLElement>("[data-cal-grid]"); if (!grid) return
  const { y, m } = calView, now = new Date(), sel = input("date").value
  ed.querySelector<HTMLElement>("[data-cal-month]")!.textContent = new Date(y, m, 1).toLocaleDateString("en", { month: "long", year: "numeric" })
  const first = new Date(y, m, 1).getDay(), days = new Date(y, m + 1, 0).getDate(), cells: HTMLElement[] = []
  for (let i = 0; i < first; i++) cells.push(document.createElement("i"))
  for (let d = 1; d <= days; d++) {
    const b = document.createElement("button"); b.type = "button"; b.textContent = String(d); b.dataset.day = isoOf(y, m, d)
    if (b.dataset.day === sel) b.setAttribute("aria-pressed", "true")
    if (y === now.getFullYear() && m === now.getMonth() && d === now.getDate()) b.dataset.today = ""
    cells.push(b)
  }
  grid.replaceChildren(...cells)
}
function initDate() {
  calView = null; syncDate()
  ed!.querySelector(".ed-cal")?.addEventListener("click", (e) => {
    const b = (e.target as Element).closest<HTMLButtonElement>("button"); if (!b || !calView) return
    if (b.dataset.day) { dated = true; input("date").value = b.dataset.day; input("date").dispatchEvent(new Event("input", { bubbles: true })); syncDate(); window.setTimeout(closePops, 220); return }
    const go = b.dataset.cal
    if (go === "prev" || go === "next") { const n = new Date(calView.y, calView.m + (go === "next" ? 1 : -1), 1); calView = { y: n.getFullYear(), m: n.getMonth() }; drawCal() }
    else if (go === "today") { dated = true; const t = new Date(); calView = { y: t.getFullYear(), m: t.getMonth() }; input("date").value = isoOf(t.getFullYear(), t.getMonth(), t.getDate()); input("date").dispatchEvent(new Event("input", { bubbles: true })); syncDate(); window.setTimeout(closePops, 220) }
  })
}

/* The words of a shayari: a small dictionary for the postcard. Each row is the Devanagari word, the Roman word and its English meaning.
   The rows are drawn from, and written back to, one hidden field of "Devanagari | Roman | English" lines. */
function wordRow(dev = "", rom = "", en = ""): HTMLElement {
  const row = document.createElement("div"); row.className = "ed-w-row"
  const mk = (cls: string, ph: string, v: string, lang?: string) => { const i = document.createElement("input"); i.type = "text"; i.className = cls; i.placeholder = ph; i.value = v; i.autocomplete = "off"; i.spellcheck = false; i.setAttribute("aria-label", ph); if (lang) i.lang = lang; return i }
  const x = document.createElement("button"); x.type = "button"; x.className = "ed-w-x"; x.setAttribute("aria-label", "Remove this word"); x.textContent = "×"
  const devIn = mk("w-dev", "हिन्दी", dev, "hi"), romIn = mk("w-rom", "Roman", rom), enIn = mk("w-en", "Meaning", en, "en")
  // typing the Roman fills in the Devanagari, until the Devanagari is written by hand (clear it to hand control back)
  if (dev) devIn.dataset.own = "1"
  devIn.addEventListener("input", () => { if (devIn.value.trim()) devIn.dataset.own = "1"; else delete devIn.dataset.own })
  romIn.addEventListener("input", () => { if (!devIn.dataset.own) devIn.value = toDevanagari(romIn.value) })
  row.append(devIn, romIn, enIn, x)
  return row
}
function readWords(): string {
  return [...(ed?.querySelectorAll<HTMLElement>(".ed-w-row") ?? [])]
    .map((r) => [".w-dev", ".w-rom", ".w-en"].map((s) => r.querySelector<HTMLInputElement>(s)!.value.replace(/[|\n]/g, " ").trim()))
    .filter((p) => p.some(Boolean)).map((p) => p.join(" | ")).join("\n")
}
function drawWords(text: string) {
  const list = ed?.querySelector<HTMLElement>("[data-words-list]"); if (!list) return
  const rows = text.split("\n").map((l) => l.split("|").map((x) => x.trim())).filter((p) => p.some(Boolean))
    .map((p) => (p.length >= 3 ? wordRow(p[0], p[1], p.slice(2).join(" | ")) : wordRow("", p[0], p[1] ?? "")))
  list.replaceChildren(...(rows.length ? rows : [wordRow()]))
}
function initWords() {
  const list = ed!.querySelector<HTMLElement>("[data-words-list]")! // the rows were already drawn by write(), from the piece being edited
  ed!.querySelector("[data-words-add]")!.addEventListener("click", () => { const r = wordRow(); list.append(r); const f = r.querySelector<HTMLInputElement>(".w-rom")!; f.focus({ preventScroll: true }); r.scrollIntoView({ block: "nearest", behavior: "smooth" }) })
  list.addEventListener("click", (e) => {
    const x = (e.target as Element).closest(".ed-w-x"); if (!x) return
    x.parentElement!.remove(); if (!list.children.length) list.append(wordRow())
    input("words").value = readWords(); ed!.dispatchEvent(new Event("input", { bubbles: true }))
  })
  list.addEventListener("keydown", (e) => { // Enter on the last meaning starts the next word
    const t = e.target as HTMLInputElement
    if ((e as KeyboardEvent).key === "Enter" && t.classList.contains("w-en")) { e.preventDefault(); if (t.closest(".ed-w-row") === list.lastElementChild && t.value.trim()) { const r = wordRow(); list.append(r); r.querySelector<HTMLInputElement>(".w-rom")!.focus() } }
  })
}

/* The postcard photo: chosen here, shrunk in the browser to a postcard-sized JPEG, and sent with the piece. The Worker saves it next to the piece. */
let photoData: string | null = null
function syncPhoto() {
  if (!ed) return
  const name = input("photo").value
  const label = ed.querySelector<HTMLElement>("[data-photo-label]"), clear = ed.querySelector<HTMLElement>('[data-photo="clear"]')
  if (label) label.textContent = photoData ? "New photo ready" : name ? "Has its own photo" : "The usual one"
  if (clear) clear.hidden = !photoData && !name
}
function shrink(file: File): Promise<string> {
  return new Promise((resolve, reject) => {
    const url = URL.createObjectURL(file), img = new Image()
    img.onload = () => {
      const s = Math.min(1, 1400 / Math.max(img.width, img.height)), c = document.createElement("canvas")
      c.width = Math.round(img.width * s); c.height = Math.round(img.height * s)
      c.getContext("2d")!.drawImage(img, 0, 0, c.width, c.height)
      URL.revokeObjectURL(url); resolve(c.toDataURL("image/jpeg", 0.86))
    }
    img.onerror = () => { URL.revokeObjectURL(url); reject(new Error("That file is not a picture I can read.")) }
    img.src = url
  })
}
function initPhoto() {
  photoData = null; syncPhoto()
  const file = ed!.querySelector<HTMLInputElement>("[data-photo-file]")!
  ed!.querySelector('[data-photo="pick"]')!.addEventListener("click", () => file.click())
  ed!.querySelector('[data-photo="clear"]')!.addEventListener("click", () => { photoData = null; input("photo").value = ""; file.value = ""; syncPhoto(); ed!.dispatchEvent(new Event("input", { bubbles: true })) })
  file.addEventListener("change", async () => {
    const f = file.files?.[0]; if (!f) return
    try { photoData = await shrink(f); syncPhoto(); ed!.dispatchEvent(new Event("input", { bubbles: true })) } catch (e) { msg((e as Error).message) }
  })
}

/* full screen: the browser's own bars step away and only the page remains. Escape leaves it, as always. */
async function toggleFullscreen() {
  try { if (document.fullscreenElement) await document.exitFullscreen(); else await document.documentElement.requestFullscreen() } catch { /* the browser said no (some phones) */ }
}
document.addEventListener("fullscreenchange", () => {
  const on = !!document.fullscreenElement
  ed?.querySelector<HTMLElement>('[data-act="fullscreen"]')?.setAttribute("aria-pressed", String(on))
  const b = ed?.querySelector<HTMLElement>('[data-act="fullscreen"]'); if (b) { b.dataset.tip = on ? "Exit full screen" : "Full screen"; b.ariaLabel = b.dataset.tip }
})

/* writing happens in the editor, or in the quote box that opens over the page */
const writing = (t: EventTarget | null) => t instanceof Element && (!!(ed?.isConnected && ed.contains(t)) || !!t.closest("dialog.compose"))

/* smart punctuation, as you type, in English and Roman text (never Devanagari): straight quotes curl the right way, -- becomes a dash, ... becomes an ellipsis.
   Backspace straight after one of them gives you back what you typed. */
let smartUndo: { el: HTMLTextAreaElement | HTMLInputElement; at: number; was: string } | null = null
const OPENERS = /[\s(\[{\u2014\u2013\u2018\u201C\-/]/
document.addEventListener("input", (e) => {
  const t = e.target as HTMLTextAreaElement | HTMLInputElement, ie = e as InputEvent
  if (!writing(t) || !t.matches?.("textarea, input[type=text]") || ie.isComposing || ie.inputType !== "insertText" || !ie.data) return
  if (t.lang === "hi" || t.name === "devanagari" || t.name === "date") return
  const pos = t.selectionStart ?? 0, v = t.value, ch = ie.data
  const put = (from: number, text: string, was: string) => { t.setRangeText(text, from, pos, "end"); smartUndo = { el: t, at: from, was } }
  if (ch === '"' || ch === "'") {
    const before = v[pos - 2], open = pos - 1 === 0 || OPENERS.test(before ?? " ")
    put(pos - 1, ch === '"' ? (open ? "\u201C" : "\u201D") : open ? "\u2018" : "\u2019", ch)
  } else if (ch === "." && v.slice(pos - 3, pos) === "...") put(pos - 3, "\u2026", "...")
  else if (ch === "-" && v.slice(pos - 2, pos) === "--") put(pos - 2, "\u2014", "--")
  else smartUndo = null
}, true)
document.addEventListener("keydown", (e) => {
  if (e.key !== "Backspace" || !smartUndo) return
  const { el, at, was } = smartUndo, len = was === "..." || was === "--" ? 1 : 1
  if (el !== e.target || el.selectionStart !== at + len || el.selectionEnd !== at + len) { smartUndo = null; return }
  e.preventDefault(); el.setRangeText(was, at, at + len, "end"); smartUndo = null
  el.dispatchEvent(new Event("input", { bubbles: true }))
}, true)

/* quiet counts under the writing: words, characters, reading time (about 200 words a minute) and an optional word target, kept in this browser */
const TARGET = "writing-target"
function stats() {
  const box = ed?.querySelector<HTMLElement>(".ed-stats"); if (!ed || !box) return
  const f = read(), text = f[primaryOf(f)]
  const words = (text.trim().match(/\S+/g) ?? []).length, chars = text.length
  box.classList.toggle("on", !(words === 0 && chars === 0 && !box.dataset.target)) // fades in once there is something to count
  const set = (k: string, v: string) => { box.querySelector<HTMLElement>(`[data-stat="${k}"]`)!.textContent = v }
  const target = Number(box.dataset.target) || 0
  set("words", target ? `${words.toLocaleString()} / ${target.toLocaleString()} words` : `${words.toLocaleString()} ${words === 1 ? "word" : "words"}`)
  set("chars", `${chars.toLocaleString()} characters`)
  set("read", words ? `${Math.max(1, Math.round(words / 200))} min read` : "")
  box.querySelector<HTMLElement>(".ed-st-bar")!.hidden = !target
  box.querySelector<HTMLElement>(".ed-st-bar b")!.style.width = `${target ? Math.min(100, (words / target) * 100) : 0}%`
  box.classList.toggle("done", !!target && words >= target)
  box.querySelector<HTMLElement>(".ed-st-target")!.textContent = target ? "Change target" : "Set a target"
}
function initStats() {
  const box = ed!.querySelector<HTMLElement>(".ed-stats")!, inp = box.querySelector<HTMLInputElement>(".ed-st-in")!, btn = box.querySelector<HTMLButtonElement>(".ed-st-target")!
  try { const v = Number(localStorage.getItem(TARGET)); if (v > 0) box.dataset.target = String(v) } catch { /* no target */ }
  const commit = () => {
    const v = Math.round(Number(inp.value))
    if (v > 0) { box.dataset.target = String(v); try { localStorage.setItem(TARGET, String(v)) } catch { /* lasts this visit */ } }
    else { delete box.dataset.target; try { localStorage.removeItem(TARGET) } catch { /* ignore */ } } // an empty box clears the target
    inp.hidden = true; btn.hidden = false; stats()
  }
  btn.addEventListener("click", () => { inp.value = box.dataset.target ?? ""; inp.hidden = false; btn.hidden = true; inp.focus() })
  inp.addEventListener("keydown", (e) => { if (e.key === "Enter") { e.preventDefault(); commit() } else if (e.key === "Escape") { inp.hidden = true; btn.hidden = false } })
  inp.addEventListener("blur", () => { if (!inp.hidden) commit() })
  stats()
}
const msg = (text: string, link?: { href: string; label: string }, faint = false) => {
  const el = ed!.querySelector<HTMLElement>(".ed-msg")!
  el.classList.toggle("faint", faint) // a passing note: small, in the corner, gone on its own
  el.textContent = text + (link ? " " : "")
  if (link) { const a = document.createElement("a"); a.href = link.href; a.textContent = link.label; el.append(a) }
}

/* the exact published markup, built from the fields (textContent only, so nothing typed can become HTML) */
// a line is shown exactly as written; the pen name is not italicised for you
function pen(p: HTMLElement, text: string) { p.append(text) }
/* The same markdown the published page understands, for Preview: # headings, - and 1. lists, > quotes, **bold**, and *italic* or _italic_.
   Built from DOM nodes (never innerHTML), so nothing typed can inject markup. */
function inlineMd(text: string, into: HTMLElement) {
  text.split(/(`[^`\n]+`|\*\*\*[^*\n]+\*\*\*|\*\*[^\n]+?\*\*|~~[^\n]+?~~|\*[^*\n]+\*|(?<![\w])_[^_\n]+_(?![\w])|\[[^\]\n]+\]\((?:https?:\/\/|mailto:|\/)[^)\s]*\))/).forEach((part, i) => {
    if (i % 2 === 0) { if (part) into.append(part); return }
    const a = part.match(/^\[([^\]]+)\]\((.*)\)$/)
    if (a) { const n = document.createElement("a"); n.href = a[2]; inlineMd(a[1], n); into.append(n); return }
    if (part.startsWith("***")) { const b = document.createElement("strong"), i = document.createElement("em"); inlineMd(part.slice(3, -3), i); b.append(i); into.append(b); return }
    const cut = part.startsWith("**") || part.startsWith("~~") ? 2 : 1
    const n = document.createElement(part.startsWith("**") ? "strong" : part.startsWith("~~") ? "del" : part[0] === "`" ? "code" : "em")
    if (part[0] === "`") n.textContent = part.slice(1, -1)
    else inlineMd(part.slice(cut, -cut), n)
    into.append(n)
  })
}
function markdown(src: string, into: HTMLElement) {
  for (const raw of src.replace(/\r/g, "").split(/\n{2,}/)) {
    const block = raw.trim(); if (!block) continue
    const lines = block.split("\n"), h = block.match(/^(#{1,3})\s+(.*)$/)
    if (h && lines.length === 1) { const e = document.createElement(`h${h[1].length}`); inlineMd(h[2], e); into.append(e) }
    else if (lines.every((l) => /^\s*[-*+]\s+/.test(l)) || lines.every((l) => /^\s*\d+[.)]\s+/.test(l))) {
      const e = document.createElement(/^\s*\d/.test(lines[0]) ? "ol" : "ul")
      for (const l of lines) { const li = document.createElement("li"); inlineMd(l.replace(/^\s*([-*+]|\d+[.)])\s+/, ""), li); e.append(li) }
      into.append(e)
    } else if (lines.every((l) => /^\s*>/.test(l))) { const e = document.createElement("blockquote"); inlineMd(lines.map((l) => l.replace(/^\s*>\s?/, "")).join(" "), e); into.append(e) }
    else { const e = document.createElement("p"); inlineMd(lines.map((l) => l.trim()).join(" "), e); into.append(e) }
  }
}
function preview(f: Fields): HTMLElement {
  const el = (tag: string, cls?: string, text?: string) => { const e = document.createElement(tag); if (cls) e.className = cls; if (text !== undefined) e.textContent = text; return e }
  const art = el("article", "piece")
  art.dataset.type = SEG[f.type]
  const prose = f.type === "note"
  if (f.title) art.append(el("h1", "ptitle", f.title))
  { const [y0, m0, d0] = f.date.split("-").map(Number); const M0 = ["Jan", "Feb", "Mar", "Apr", "May", "Jun", "Jul", "Aug", "Sep", "Oct", "Nov", "Dec"]; art.append(el("p", "rmeta", `${d0} ${M0[(m0 || 1) - 1]} ${y0}`)) }
  if (prose) {
    const body = el("div", "body-text"); body.lang = f.lang
    markdown(f[PRIMARY[f.lang]], body)
    art.append(body)
  } else {
    const vs = [
      f.devanagari.trim() && { key: "devanagari", label: "देवनागरी", lang: "hi", text: f.devanagari },
      f.roman.trim() && { key: "roman", label: "Roman", lang: `${f.lang === "ur" ? "ur" : "hi"}-Latn`, text: f.roman },
      f.english.trim() && { key: "english", label: "English", lang: "en", text: f.english },
    ].filter(Boolean) as { key: string; label: string; lang: string; text: string }[]
    const en = vs.length > 1 ? vs.find((v) => v.key === "english") : undefined
    const scr = en ? vs.filter((v) => v !== en) : vs
    const start = (scr.find((v) => v.key === "roman") ?? scr[0])?.key
    const stz = (t: string) => t.replace(/\r/g, "").trim().split(/\n\s*\n/).map((st) => st.split("\n").map((l) => l.trim()).filter(Boolean).join("\n")).filter(Boolean)
    if (scr.length > 1 || en) {
      const sw = el("div", "switcher"); sw.setAttribute("role", "group"); sw.setAttribute("aria-label", "script and translation")
      if (scr.length > 1) scr.forEach((v) => { const b = el("button", undefined, v.label) as HTMLButtonElement; b.type = "button"; b.dataset.script = v.key; if (v.key === "devanagari") b.lang = "hi"; b.setAttribute("aria-pressed", String(v.key === start)); sw.append(b) })
      if (en) { if (scr.length > 1) { const d = el("span", "sw-dot", "·"); d.setAttribute("aria-hidden", "true"); sw.append(d) } const b = el("button", undefined, "English") as HTMLButtonElement; b.type = "button"; b.dataset.translate = ""; b.setAttribute("aria-pressed", "false"); sw.append(b) }
      art.append(sw)
    }
    const byKey = Object.fromEntries(scr.map((v) => [v.key, stz(v.text)]))
    const tr = en ? stz(en.text) : []
    const n = Math.max(tr.length, ...scr.map((v) => byKey[v.key].length))
    const stack = el("div", "stack")
    for (let i = 0; i < n; i++) {
      const sher = el("div", "sher"), cell = el("div", "cell")
      scr.forEach((v) => { const t = byKey[v.key][i]; if (!t) return; const p = el("p", `st var${v.key === start ? " on" : ""}`); t.split("\n").forEach((l) => { const m = el("span", "misra"); pen(m, l); p.append(m) }); p.dataset.script = v.key; p.lang = v.lang; if (v.key !== start) p.setAttribute("aria-hidden", "true"); cell.append(p) })
      sher.append(cell)
      if (en && tr[i]) { const t = el("div", "tr"), inner = el("div"); const p = el("p"); tr[i].split("\n").forEach((l) => p.append(el("span", "misra", l))); p.lang = "en"; inner.append(p); t.append(inner); sher.append(t) }
      stack.append(sher)
    }
    art.append(stack)
  }
  return art
}

function open(prefill: Fields | null, m: typeof mode, type: Type = prefill?.type ?? "shayari") {
  // writing mode: leave only the writing. Closing the editor reloads the page, which brings everything back.
  root.setAttribute("data-writing", "")
  const node = tpl.content.firstElementChild!.cloneNode(true) as HTMLFormElement
  pane().replaceChildren(node)
  ed = node
  mode = m
  const start: (Fields & { dated?: boolean }) | null = prefill ?? (m.kind === "new" ? saved(type) : null)
  dated = !!start?.dated
  write(start ? { ...start, type } : blank(type))
  unsure = m.kind === "edit" && type === "shayari" && fromDraft; fromDraft = false; acked = ""
  baseline = m.kind === "edit" && type === "shayari" && !unsure ? stanzas(start?.roman ?? "") : null
  syncSound()
  preload() // the chosen keyboard is ready before the first key
  initStats()
  initDate()
  initWords()
  initPhoto()
  if (!document.fullscreenEnabled) node.querySelector<HTMLElement>('[data-act="fullscreen"]')!.hidden = true
  if (m.kind === "edit") msg("Editing. Publish saves over the current version.")
  else if (start) msg("Restored your unsaved writing.", undefined, true)
  void loadDrafts()
  // Everything typed is kept in this browser a moment after you stop typing, and again when the tab is hidden or closed, so a lost
  // connection, a stray Close or a crash costs nothing. It is only removed by Publish, Save draft, or the Discard button.
  const keep = () => {
    if (!node.isConnected || mode.kind !== "new") return
    const f = read()
    const has = !!(f.title || f.devanagari || f.roman || f.english)
    node.querySelector<HTMLElement>('[data-act="discard"]')!.hidden = !has
    if (has) { try { localStorage.setItem(keyFor(f.type), JSON.stringify({ ...f, dated })) } catch { /* storage full */ } }
  }
  keepNow = keep
  let t = 0
  const dock = node.querySelector<HTMLElement>(".ed-rail")!
  // Browsers also send a "pointer moved" event when the layout changes under a pointer that is just resting (a panel closing, the counts
  // appearing). Those must not wake the dock, so it wakes only when the pointer has really travelled a few pixels since you started typing.
  let px = 0, py = 0, qx = 0, qy = 0
  document.addEventListener("pointermove", (e) => { px = e.clientX; py = e.clientY }, true)
  dock.addEventListener("pointermove", (e) => { if (node.classList.contains("quiet") && Math.hypot(e.clientX - qx, e.clientY - qy) < 6) return; node.classList.add("peek") })
  dock.addEventListener("pointerleave", () => { if (!dock.querySelector('[aria-expanded="true"]')) node.classList.remove("peek") })
  dock.addEventListener("focusin", () => { if (!node.classList.contains("quiet") || dock.matches(":focus-within") && document.activeElement?.matches(":focus-visible")) node.classList.add("peek") })
  let calm = 0
  node.addEventListener("input", (e) => {
    if ((e.target as HTMLElement).matches("[name=date]")) { clearTimeout(t); t = window.setTimeout(keep, 400); return } // choosing a date is not writing
    clearTimeout(t); t = window.setTimeout(keep, 400)
    // while you are typing the counts step back; a moment after you pause they come gently forward again
    // the dock goes invisible once you start writing, even if the pointer is still resting on it, and any open panel closes;
    // it comes back only when the pointer moves over it (or it is reached with the keyboard)
    if (!node.classList.contains("quiet") || node.classList.contains("peek")) { qx = px; qy = py }
    node.classList.add("quiet"); node.classList.remove("peek"); closePops()
    const st = node.querySelector(".ed-stats"); st?.classList.add("typing"); clearTimeout(calm); calm = window.setTimeout(() => st?.classList.remove("typing"), 1800)
  })
  window.addEventListener("pagehide", keep)
  document.addEventListener("visibilitychange", () => { if (document.hidden) keep() })
  keep()
}
async function loadDrafts() {
  const r = await call("GET", "/pieces")
  const drafts = (r.data?.pieces ?? []).filter((p: any) => p.draft)
  if (!ed || drafts.length === 0) return
  const box = ed.querySelector<HTMLElement>("[data-drafts]")!, list = box.querySelector<HTMLElement>(".ed-draft-list")!
  list.replaceChildren(...drafts.map((p: any) => { const b = document.createElement("button"); b.type = "button"; b.dataset.draft = p.slug; b.textContent = p.title || p.slug; return b }))
  box.hidden = false
}
async function openExisting(slug: string) {
  const r = await call("GET", `/piece?slug=${encodeURIComponent(slug)}`)
  if (r.status !== 200) { if (ed) msg(explain(r)); return explain(r) }
  if (r.data.fields.type === "quote") { document.dispatchEvent(new CustomEvent("quote:edit", { detail: { slug, sha: r.data.sha, fields: r.data.fields } })); return null }
  fromDraft = r.data.fields.draft === true
  open({ ...r.data.fields, draft: undefined }, { kind: "edit", slug, sha: r.data.sha })
  return null
}

/* Roman in, Devanagari and a plain English translation out. They land in the boxes as drafts to read and fix. */
async function translate(btn: HTMLButtonElement) {
  const dev = input("devanagari").value.trim(), rom = input("roman").value.trim()
  const from = dev ? "devanagari" : rom ? "roman" : ""
  if (!from) { msg("Paste or write something in the Devanagari or Roman box first."); return }
  const targets = BOXES.filter((k) => k !== from)
  const filled = targets.some((k) => input(k).value.trim())
  if (filled && btn.dataset.armed !== "1") {
    btn.dataset.armed = "1"; msg("This overwrites the other two boxes. Press translate again to confirm.")
    window.setTimeout(() => { btn.dataset.armed = "" }, 6000)
    return
  }
  btn.dataset.armed = ""
  // working state: the boxes being filled go quiet under a thin moving line, the message counts the seconds, and you can cancel
  const cols = targets.map((n) => input(n).closest<HTMLElement>(".ed-col")!)
  const stop = new AbortController(), t0 = Date.now()
  ed!.classList.add("ed-busy"); cols.forEach((c) => c.classList.add("ed-working"))
  input(from).readOnly = true; btn.disabled = true; btn.setAttribute("aria-busy", "true")
  const line = ed!.querySelector<HTMLElement>(".ed-msg")!
  const tick1 = () => {
    line.textContent = `Translating · ${Math.floor((Date.now() - t0) / 1000)}s `
    const c = document.createElement("button"); c.type = "button"; c.className = "ed-cancel"; c.textContent = "Cancel"; c.addEventListener("click", () => stop.abort()); line.append(c)
  }
  tick1(); const timer = setInterval(tick1, 1000)
  const r = await call("POST", "/translate", { [from]: input(from).value }, stop.signal)
  clearInterval(timer)
  ed!.classList.remove("ed-busy"); cols.forEach((c) => c.classList.remove("ed-working"))
  input(from).readOnly = false; btn.removeAttribute("aria-busy"); layout()
  if (r.status === -1) { msg("Cancelled. Nothing was changed."); return }
  if (r.status !== 200) { msg(explain(r)); return }
  for (const k of targets) input(k).value = r.data[k] ?? ""
  baseline = stanzas(input("roman").value); unsure = false
  layout()
  cols.forEach((x) => { x.classList.remove("ed-landed"); void x.offsetWidth; x.classList.add("ed-landed") })
  msg(`Done in ${Math.max(1, Math.round((Date.now() - t0) / 1000))}s. Read both, fix anything that is off, then Preview or Publish.`)
}

/* Publish on a shayari whose Roman was changed since the Devanagari and English were made: translate only the changed stanzas, put the
   results in the two boxes, and stop so they can be read. The next Publish sends it live. Returns true when it handled the press. */
let acked = "" // the Roman the writer chose to publish although the other two boxes do not line up with it
async function refreshStale(): Promise<boolean> {
  const f = read()
  if (f.type !== "shayari" || !f.roman.trim()) return false
  const has = !!(f.devanagari.trim() || f.english.trim())
  if (unsure && has) {
    unsure = false
    msg("This was saved as a draft, so I can't tell whether the Devanagari and English still match the Roman. Press Translate to redo both, or Publish again to publish them as they are.")
    return true
  }
  if (!baseline?.length) return false
  const p = plan(baseline, f.roman, f.devanagari, f.english)
  if (p.same) return false
  const mine = ed!
  const cols = (["devanagari", "english"] as const).map((n) => input(n).closest<HTMLElement>(".ed-col")!)
  const line = mine.querySelector<HTMLElement>(".ed-msg")!
  const land = (out: { devanagari: string; english: string }, text: string) => {
    const was = { devanagari: f.devanagari, english: f.english }, wasBase = baseline
    input("devanagari").value = out.devanagari; input("english").value = out.english
    baseline = stanzas(f.roman)
    layout()
    cols.forEach((x) => { x.classList.remove("ed-landed"); void x.offsetWidth; x.classList.add("ed-landed") })
    msg(text + " Read them, fix anything that is off, then Publish again. ")
    const undo = document.createElement("button"); undo.type = "button"; undo.className = "ed-cancel"; undo.textContent = "Undo"
    undo.addEventListener("click", () => {
      if (input("devanagari").value !== out.devanagari || input("english").value !== out.english) { msg("You have edited them since, so nothing was put back."); return }
      input("devanagari").value = was.devanagari; input("english").value = was.english; baseline = wasBase; layout(); msg("Back to the Devanagari and English you had. Publish will update them again.")
    })
    line.append(undo)
    return true
  }
  // a stanza was only removed (or moved): nothing to translate, the two boxes just lose the matching stanza
  if (!p.changed.length) return land(merge(p, "", "")!, "Devanagari and English now match the Roman: the removed stanza is gone from both.")
  // the other boxes do not line up with the Roman and already hold writing: translating would write over it, so ask first
  if (p.whole && has) {
    if (acked === f.roman) return false
    acked = f.roman
    msg("The Devanagari and English don't line up with the Roman stanza by stanza, so I can't tell which to update. Press Translate to redo both, or Publish again to publish them as they are.")
    return true
  }
  const stop = new AbortController(), t0 = Date.now()
  const which = p.whole ? "the whole piece" : `stanza ${p.changed.map((j) => j + 1).join(", ")}`
  // while it works nothing can be pressed (buttons, the drafts list, the kind and language choices) or typed
  const locked = [...mine.querySelectorAll<HTMLButtonElement>("[data-act], .seg button, [data-draft]")].filter((b) => !b.disabled)
  locked.forEach((b) => (b.disabled = true))
  mine.classList.add("ed-busy"); cols.forEach((c) => c.classList.add("ed-working"))
  const boxes = [input("roman"), input("devanagari"), input("english")]
  boxes.forEach((t) => (t.readOnly = true))
  const tick1 = () => {
    line.textContent = `Roman changed. Updating the Devanagari and English for ${which} · ${Math.floor((Date.now() - t0) / 1000)}s `
    const c = document.createElement("button"); c.type = "button"; c.className = "ed-cancel"; c.textContent = "Cancel"; c.addEventListener("click", () => stop.abort()); line.append(c)
  }
  tick1(); const timer = setInterval(tick1, 1000)
  let r: Awaited<ReturnType<typeof call>>
  try { r = await call("POST", "/translate", { roman: toSend(f.roman, p) }, stop.signal) }
  finally {
    clearInterval(timer)
    mine.classList.remove("ed-busy"); cols.forEach((c) => c.classList.remove("ed-working"))
    boxes.forEach((t) => (t.readOnly = false)); locked.forEach((b) => (b.disabled = false))
  }
  if (ed !== mine || !mine.isConnected) return true // the editor was closed or replaced meanwhile: the answer belongs to nothing now
  layout()
  if (r.status === -1) { msg("Cancelled. Nothing was changed and nothing was published."); return true }
  if (r.status !== 200) { msg(explain(r) + " Nothing was published."); return true }
  const out = merge(p, r.data.devanagari ?? "", r.data.english ?? "")
  if (!out) { msg("The translator did not give back one version of each stanza, so nothing was changed or published. Press Translate to redo the whole piece."); return true }
  return land(out, `Devanagari and English updated for ${which}.`)
}

/* The Voice: the note, rewritten the way the diary sounds (worker/admin.js, VOICE_SYSTEM). It lands in the same box, and Undo puts the original back. */
async function voice(btn: HTMLButtonElement) {
  const f = read(), box = input(PRIMARY[f.lang]) as HTMLTextAreaElement, before = box.value
  if (f.type !== "note" || !before.trim()) { msg("Write something in the note first."); return }
  const col = box.closest<HTMLElement>(".ed-col")!
  const stop = new AbortController(), t0 = Date.now()
  ed!.classList.add("ed-busy"); col.classList.add("ed-working")
  box.readOnly = true; btn.disabled = true; btn.setAttribute("aria-busy", "true")
  const line = ed!.querySelector<HTMLElement>(".ed-msg")!
  const tick = () => {
    line.textContent = `Injecting the voice · ${Math.floor((Date.now() - t0) / 1000)}s `
    const c = document.createElement("button"); c.type = "button"; c.className = "ed-cancel"; c.textContent = "Cancel"; c.addEventListener("click", () => stop.abort()); line.append(c)
  }
  tick(); const timer = setInterval(tick, 1000)
  const r = await call("POST", "/voice", { text: before, kind: "note", lang: f.lang }, stop.signal)
  clearInterval(timer)
  ed!.classList.remove("ed-busy"); col.classList.remove("ed-working")
  box.readOnly = false; btn.removeAttribute("aria-busy"); layout()
  if (r.status === -1) { msg("Cancelled. Nothing was changed."); return }
  if (r.status !== 200) { msg(explain(r)); return }
  box.value = r.data.text; layout(); grow(box)
  col.classList.remove("ed-landed"); void col.offsetWidth; col.classList.add("ed-landed")
  msg(`Done in ${Math.max(1, Math.round((Date.now() - t0) / 1000))}s. Read it over and fix anything that is off. `)
  const undo = document.createElement("button"); undo.type = "button"; undo.className = "ed-cancel"; undo.textContent = "Undo"
  undo.addEventListener("click", () => { box.value = before; layout(); grow(box); msg("Back to what you wrote.") })
  line.append(undo)
}

/* point at what is missing instead of making you guess */
function missing(f: Fields): { name: string; text: string } | null {
  if (f.type === "shayari") return f.roman.trim() || f.devanagari.trim() ? null : { name: "roman", text: "Write it in Roman first (Devanagari works too)." }
  if (!f.title.trim()) return { name: "title", text: "Add a title first. Notes need one." }
  const primary = PRIMARY[f.lang]
  if (!f[primary].trim()) return { name: primary, text: `The ${primary === "devanagari" ? "देवनागरी" : primary === "roman" ? "Roman" : "English"} box is empty. It is the original language, so it is required.` }
  return null
}

/* only what you can see is saved: a note keeps its one box, a shayari its three */
function visibleOnly(f: Fields): Fields {
  const dev = !!f.devanagari.trim(), rom = !!f.roman.trim()
  if (f.type === "shayari") return { ...f, lang: dev && (!rom || f.lang !== "ur") ? "hi" : "ur" } // the language names the box that must be there
  const own = PRIMARY[f.lang]
  return { ...f, words: "", devanagari: own === "devanagari" ? f.devanagari : "", roman: own === "roman" ? f.roman : "", english: own === "english" ? f.english : "" }
}
/* and the text comes with you when the kind or the language changes */
function follow(was: Fields) {
  if (read().type !== was.type) {
    forget(was.type)
    const lang = read().type === "shayari" ? "hi" : "en"
    seg("lang").querySelectorAll<HTMLElement>("button").forEach((b) => b.setAttribute("aria-pressed", String(b.dataset.val === lang)))
  }
  const now = read(), from = primaryOf(was), to = now.type === "shayari" ? "roman" : PRIMARY[now.lang]
  if (from !== to && !now[to].trim() && was[from].trim()) { input(to).value = was[from]; input(from).value = "" }
}
async function submit(draft: boolean) {
  if (!draft && await refreshStale()) return
  const f = visibleOnly({ ...read(), draft })
  const payload = { ...f, ...(photoData ? { photoData } : {}) }
  const gap = draft ? null : missing(f)
  if (gap) { msg(gap.text); input(gap.name).focus(); return }
  const busy = ed!.querySelectorAll<HTMLButtonElement>("[data-act]")
  busy.forEach((b) => (b.disabled = true))
  msg(draft ? "Saving draft…" : "Publishing…")
  const r = mode.kind === "edit" ? await call("PUT", "/piece", { slug: mode.slug, sha: mode.sha, fields: payload }) : await call("POST", "/publish", payload)
  busy.forEach((b) => (b.disabled = false))
  if (r.status !== 200) { msg(explain(r)); return }
  if (typeof r.data.photo === "string") { input("photo").value = r.data.photo; photoData = null; syncPhoto() } // the piece now owns the photo that was sent
  if (mode.kind === "edit") { mode = { kind: "edit", slug: mode.slug, sha: r.data.sha }; if (f.type === "shayari" && !draft) baseline = stanzas(f.roman) } else forget(f.type)
  const href = `/elsewhere/${SEG[f.type]}/${r.data.slug}/`
  if (draft) msg("Draft saved. It is off the site, but readable in the public GitHub repository.")
  else msg(mode.kind === "edit" ? "Saved. It'll be live in about a minute." : "Published. It'll be live in about a minute.", { href, label: href })
  if (mode.kind === "new") { dated = false; baseline = null; write(blank(f.type)) } // clear the editor
}

/* ---------- wiring (delegated, because the middle is swapped and the rail is persisted) ---------- */
// markdown keys, paste and the format bar act on the one styled box (see mdedit.ts)
const styled = (n: EventTarget | null) => (ed?.isConnected && n instanceof HTMLTextAreaElement && ed.contains(n) && n.closest(".md-wrap.on") ? n : null)
document.addEventListener("keydown", (e) => { const t = styled(e.target); if (t) md.keydown(t, e) })
document.addEventListener("paste", (e) => { const t = styled(e.target); if (t) md.paste(t, e) })
document.addEventListener("mousedown", (e) => { if ((e.target as Element).closest?.("[data-md]")) e.preventDefault() }) // the selection stays put
document.addEventListener("click", (e) => {
  const b = (e.target as Element).closest<HTMLButtonElement>(".editor [data-md]")
  const t = ed?.querySelector<HTMLTextAreaElement>(".md-wrap.on textarea")
  if (b && t) md.act(t, b.dataset.md as md.Action)
})
export const startEditor = (type: Type) => open(null, { kind: "new" }, type)
document.addEventListener("click", async (e) => {
  const t = e.target as Element
  const soundBtn = t.closest<HTMLButtonElement>(".editor [data-sound] button")
  if (soundBtn && ed) { setChoice(soundBtn.dataset.val!); void audition(soundBtn.dataset.val!); syncSound(); return }
  const popBtn = t.closest<HTMLButtonElement>(".editor [data-pop]")
  if (popBtn && ed) { togglePop(popBtn); if (popBtn.dataset.pop === "sound") KEYS.forEach((k) => preload(k.id)); return }
  if (ed && !t.closest(".ed-pop")) closePops()
  const segBtn = t.closest<HTMLButtonElement>(".editor .seg button")
  if (segBtn && ed) {
    const was = read()
    segBtn.parentElement!.querySelectorAll("button").forEach((b) => b.setAttribute("aria-pressed", String(b === segBtn)))
    follow(was); layout(); keepNow(); return
  }
  const draftBtn = t.closest<HTMLButtonElement>(".editor [data-draft]")
  if (draftBtn) { await openExisting(draftBtn.dataset.draft!); return }
  const act = t.closest<HTMLButtonElement>(".editor [data-act]")
  if (act && ed) {
    const a = act.dataset.act
    if (a === "publish") await submit(false)
    else if (a === "draft") await submit(true)
    else if (a === "translate") await translate(act)
    else if (a === "voice") await voice(act)
    else if (a === "signout") signOut()
    else if (a === "discard") {
      if (act.dataset.armed !== "1") { act.dataset.armed = "1"; msg("Press discard again to delete this writing for good. Close keeps it."); window.setTimeout(() => { act.dataset.armed = "" }, 6000); return }
      const kind = read().type
      forget(kind); dated = false; baseline = null
      write(blank(kind)); act.dataset.armed = ""; act.hidden = true; msg("Discarded.")
    }
    else if (a === "fullscreen") void toggleFullscreen()
    else if (a === "close") { if (document.fullscreenElement) void document.exitFullscreen().catch(() => {}); location.reload() } // back to the page as visitors see it
    else if (a === "preview") {
      const box = ed.querySelector<HTMLElement>(".ed-preview")!, form = ed.querySelector<HTMLElement>(".ed-form")!
      const showing = box.hidden
      if (showing) { box.replaceChildren(preview(read())); justify(box) }
      box.hidden = !showing
      form.hidden = showing
      act.setAttribute("aria-pressed", String(showing)); act.ariaLabel = showing ? "Back to writing" : "Preview"; act.dataset.tip = showing ? "Edit" : "Preview"
    }
    return
  }
  const bar = t.closest<HTMLButtonElement>(".admin-bar button")
  if (bar) {
    const piece = bar.closest<HTMLElement>(".piece")!, slug = piece.dataset.slug!
    const out = bar.closest(".admin-bar")!.querySelector<HTMLElement>(".admin-msg")!
    if (bar.dataset.admin === "edit") { const err = await openExisting(slug); if (err) out.textContent = err }
    else if (bar.dataset.admin === "unpublish") {
      if (bar.dataset.armed !== "1") { bar.dataset.armed = "1"; bar.textContent = "Confirm unpublish"; return }
      const cur = await call("GET", `/piece?slug=${encodeURIComponent(slug)}`) // the file's current SHA
      if (cur.status !== 200) { out.textContent = explain(cur); return }
      const r = await call("POST", "/unpublish", { slug, sha: cur.data.sha })
      out.textContent = r.status === 200 ? "Unpublished. It will disappear in about a minute." : explain(r)
      bar.dataset.armed = ""; bar.textContent = "Unpublish"
    }
  }
})
document.addEventListener("input", (e) => { if (ed?.isConnected) { layout(); if ((e.target as Element).tagName === "TEXTAREA") grow(e.target as HTMLTextAreaElement) } })

// typing sounds: the choice lives in the sound button's panel; keys play only while typing inside the editor
function syncSound() {
  const now = getChoice()
  ed?.querySelectorAll<HTMLButtonElement>("[data-sound] button").forEach((b) => b.setAttribute("aria-pressed", String(b.dataset.val === now)))
}
document.addEventListener("focusin", (e) => { if (writing(e.target)) preload() })

/* the round buttons' panels: one open at a time, sliding out to the right of the button */
function closePops(except?: HTMLElement) {
  ed?.querySelectorAll<HTMLElement>(".ed-pop").forEach((p) => {
    if (p === except || p.hidden) return
    p.classList.remove("open"); p.previousElementSibling?.setAttribute("aria-expanded", "false"); closeGoo(p)
    window.setTimeout(() => { if (!p.classList.contains("open")) p.hidden = true }, 700)
  })
}
/* The gooey blob. Inside the panel's own box, a circle sits where the button is and a pill stretches out of it; those two are drawn in one
   layer that is blurred and then snapped back to hard edges (see #ed-gooey), so where they overlap they fuse into one liquid shape with a
   smooth neck. The button's icon and the chips are drawn above that layer, unfiltered, so they stay sharp. */
const PAD = 16
function gooFilter() {
  if (document.getElementById("ed-gooey")) return
  const d = document.createElement("div")
  d.innerHTML = '<svg width="0" height="0" aria-hidden="true" style="position:absolute"><defs><filter id="ed-gooey"><feGaussianBlur in="SourceGraphic" stdDeviation="3" result="blur"/><feColorMatrix in="blur" mode="matrix" values="1 0 0 0 0  0 1 0 0 0  0 0 1 0 0  0 0 0 18 -7" result="goo"/><feBlend in="SourceGraphic" in2="goo"/></filter></defs></svg>'
  document.body.append(d.firstElementChild!)
}
function openGoo(btn: HTMLElement, pop: HTMLElement, br: DOMRect, flip: boolean, full: number) {
  gooFilter()
  pop.querySelectorAll(".ed-goo, .ed-goo-icon").forEach((n) => n.remove())
  const span = br.width + full, side = flip ? "right" : "left"
  pop.style.cssText += `;left:${(flip ? br.right - span : br.left) - PAD}px;top:${br.top - PAD}px;width:${span + PAD * 2}px;height:${br.height + PAD * 2}px;--pad:${PAD}px;--bw:${br.width}px`
  const layer = document.createElement("div"); layer.className = "ed-goo"
  const a = document.createElement("i"); a.style.cssText = `${side}:${PAD}px;top:${PAD}px;width:${br.width}px;height:${br.height}px`
  const pill = document.createElement("i"); pill.className = "b"
  // starts narrow and thin, so as it stretches out of the circle the neck pinches and then fills
  pill.style.cssText = `${side}:${PAD}px;top:${PAD + 7}px;width:${br.width}px;height:${br.height - 14}px`
  layer.append(a, pill)
  const icon = document.createElement("span"); icon.className = "ed-goo-icon"
  icon.style.cssText = `${side}:${PAD}px;top:${PAD}px;width:${br.width}px;height:${br.height}px`
  const svg = btn.querySelector("svg"); if (svg) icon.append(svg.cloneNode(true))
  pop.prepend(layer, icon)
  void layer.offsetWidth
  pill.style.width = `${span}px`; pill.style.top = `${PAD}px`; pill.style.height = `${br.height}px`
}
function closeGoo(pop: HTMLElement) {
  const pill = pop.querySelector<HTMLElement>(".ed-goo .b"); if (!pill) return
  const w = pop.style.getPropertyValue("--bw"), h = parseFloat(pill.style.height)
  pill.style.transitionDelay = ".12s" // the words go first, then the shape folds back into the circle
  pill.style.width = w; pill.style.top = `${PAD + 7}px`; pill.style.height = `${h - 14}px`
}
function togglePop(btn: HTMLButtonElement) {
  const pop = btn.nextElementSibling as HTMLElement
  if (pop.classList.contains("open")) { closePops(); return }
  closePops(pop)
  pop.hidden = false; pop.classList.remove("flip")
  // The middle column scrolls and clips, so the panel is placed with fixed coordinates from its button: to the right of the rail,
  // outside the page width; with no room there (narrow windows) it opens to the left instead.
  const wide = innerWidth >= 1024, br = btn.getBoundingClientRect()
  if (wide) {
    const full = (pop.firstElementChild?.classList.contains("ed-goo") ? pop.querySelector<HTMLElement>(".ed-pop-in")! : (pop.firstElementChild as HTMLElement)).offsetWidth
    const flip = br.right + full > innerWidth - 8
    pop.classList.toggle("flip", flip); btn.dataset.side = flip ? "left" : "right"
    pop.style.cssText = ""
    openGoo(btn, pop, br, flip, full)
    pop.style.setProperty("--full", `${full}px`)
  } else { pop.style.cssText = ""; pop.querySelectorAll(".ed-goo, .ed-goo-icon").forEach((n) => n.remove()); delete btn.dataset.side }
  void pop.offsetWidth; pop.classList.add("open"); btn.setAttribute("aria-expanded", "true")
}
document.addEventListener("keydown", (e) => { if (e.key === "Escape" && ed?.isConnected) closePops() })
document.addEventListener("scroll", () => { if (ed?.isConnected) closePops() }, true)
document.addEventListener("keydown", (e) => {
  const t = e.target as HTMLElement
  if (!writing(t) || !t.matches("textarea, input[type=text]")) return
  if (e.repeat && e.key !== "Backspace") return
  if (e.ctrlKey || e.metaKey || e.altKey) return
  if (e.key.length === 1 || e.key === "Backspace" || e.key === "Enter") tick(getChoice(), e.code)
})

refreshAdmin()
document.addEventListener("astro:after-swap", refreshAdmin)
document.addEventListener("astro:page-load", refreshAdmin)

// in writing mode, the logo is the only way out besides Close: do a full reload so the wallpaper and side columns return
document.addEventListener("click", (e) => {
  const a = (e.target as Element).closest<HTMLAnchorElement>(".header a")
  if (a && root.hasAttribute("data-writing")) { e.preventDefault(); location.assign(a.href) }
})

/* sign out: forget the token in this browser and reload as an ordinary visitor (unsaved writing stays in this browser until you clear it) */
function signOut() {
  try { localStorage.removeItem(TOKEN) } catch { /* ignore */ }
  location.assign("/elsewhere/")
}
document.addEventListener("click", (e) => { if ((e.target as Element).closest("#sign-out")) signOut() })

/* paste a shayari in Devanagari into an empty editor and the Roman and English fill themselves */
document.addEventListener("paste", (e) => {
  const t = e.target as HTMLElement
  if (!ed?.isConnected || !t.matches?.('textarea[name="devanagari"]')) return
  window.setTimeout(() => {
    const f = read()
    if (f.type !== "shayari" || f.lang !== "hi" || !f.devanagari.trim() || f.roman.trim() || f.english.trim()) return
    void translate(ed!.querySelector<HTMLButtonElement>('[data-act="translate"]')!)
  }, 60)
})

/* a hover label for the round buttons: it fades in and slides out to the left of the button, and goes away when the pointer leaves.
   One shared element, placed with fixed coordinates, because the column the rail sits in clips anything outside the page width. */
let tip: HTMLElement | null = null
/* "light" = dark label (pictures 1 to 4 and the light page), "dark" = silver label (Night Sky, Your Sky, the dark page), "day" = white on the Sky Atlas's daytime blue */
function labelTone(): string {
  const w = document.getElementById("wallpaper")
  if (w && w.hasAttribute("data-on")) {
    if (w.dataset.live === "atlas" && w.dataset.sky === "day") return "day"
    return w.dataset.tone === "light" ? "light" : "dark"
  }
  const m = getComputedStyle(document.body).backgroundColor.match(/\d+(\.\d+)?/g)?.map(Number) ?? [255, 255, 255]
  return 0.299 * m[0] + 0.587 * m[1] + 0.114 * m[2] > 140 ? "light" : "dark"
}
function showTip(btn: HTMLElement) {
  if (btn.getAttribute("aria-expanded") === "true" || (btn as HTMLButtonElement).disabled) return
  const text = btn.dataset.tip; if (!text || innerWidth < 1024) return
  if (!tip) { tip = document.createElement("div"); tip.className = "ed-tip"; tip.setAttribute("aria-hidden", "true"); document.body.append(tip) }
  tip.textContent = text
  tip.dataset.tone = labelTone()
  const r = btn.getBoundingClientRect()
  tip.style.top = `${r.top + r.height / 2}px`; tip.style.right = `${innerWidth - r.left + 10}px`; tip.style.left = "auto"
  void tip.offsetWidth; tip.classList.add("on")
}
function hideTip() { tip?.classList.remove("on") }
document.addEventListener("pointerover", (e) => { const b = (e.target as Element).closest?.<HTMLElement>(".ed-b[data-tip]"); if (b && ed?.contains(b)) showTip(b) })
document.addEventListener("pointerout", (e) => { if ((e.target as Element).closest?.(".ed-b[data-tip]")) hideTip() })
document.addEventListener("click", (e) => { if ((e.target as Element).closest?.(".ed-b")) { tip?.classList.remove("on"); tip?.classList.add("off"); requestAnimationFrame(() => tip?.classList.remove("off")) } })
document.addEventListener("scroll", hideTip, true)
