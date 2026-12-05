// Markdown writing aids for notes: live styling, shortcuts and a small format bar.
// The textarea stays the real input. A mirror behind it draws the same text, styled, with the marks dimmed. Nothing in the mirror may
// change a glyph's width or the caret drifts: bold is a stroke, italic is a slant, and no run gets padding or another face.

const INLINE = /(`[^`\n]+`|\*\*\*(?=[^\s*])[^*\n]*?[^\s*]\*\*\*|\*\*(?=\S)[^\n]*?\S\*\*|~~(?=\S)[^\n]*?\S~~|\*(?=[^\s*])[^*\n]*?[^\s*]\*|(?<!\w)_(?=\S)[^_\n]*?\S_(?!\w)|\[[^\]\n]*\]\([^)\n]*\))/

function span(cls: string, text = "") { const s = document.createElement("span"); s.className = cls; s.textContent = text; return s }
function inline(text: string, into: HTMLElement) {
  text.split(INLINE).forEach((part, i) => {
    if (!part) return
    if (i % 2 === 0) { into.append(part); return }
    const link = part.match(/^\[([^\]]*)\](\(.*\))$/)
    if (link) { into.append(span("md-m", "["), span("md-a", link[1]), span("md-m", "]" + link[2])); return }
    const n = part.startsWith("***") ? 3 : part.startsWith("**") || part.startsWith("~~") ? 2 : 1
    const run = span(n === 3 ? "md-b md-i" : part.startsWith("**") ? "md-b" : part.startsWith("~~") ? "md-s" : part[0] === "`" ? "md-c" : "md-i")
    if (part[0] === "`") run.textContent = part.slice(1, -1)
    else inline(part.slice(n, -n), run)
    into.append(span("md-m", part.slice(0, n)), run, span("md-m", part.slice(-n)))
  })
}
function render(src: string, into: HTMLElement) {
  into.replaceChildren()
  let fenced = false
  src.split("\n").forEach((line, i) => {
    if (i) into.append("\n")
    if (/^\s*```/.test(line)) { fenced = !fenced; into.append(span("md-m", line)); return }
    if (fenced) { into.append(span("md-c", line)); return }
    if (/^\s*(-{3,}|\*{3,})\s*$/.test(line)) { into.append(span("md-m", line)); return }
    const block = line.match(/^(#{1,6}\s+|\s*>\s?|\s*(?:[-*+]|\d+[.)])\s+(?:\[[ xX]\]\s+)?)(.*)$/)
    if (!block) { inline(line, into); return }
    const [, mark, rest] = block, kind = mark[0] === "#" ? "md-h" : mark.trim().startsWith(">") ? "md-q" : "md-l"
    const body = span(kind); inline(rest, body)
    into.append(span(kind === "md-l" ? "md-li" : "md-m", mark), body)
  })
  into.append("\u200b") // keeps a trailing empty line as tall as the textarea's
}

/* draws (or removes) the styled mirror behind a textarea; safe to call after every change */
export function paint(t: HTMLTextAreaElement, on: boolean) {
  let wrap = t.parentElement!.classList.contains("md-wrap") ? t.parentElement! : null
  if (!wrap) {
    if (!on) return
    wrap = document.createElement("div"); wrap.className = "md-wrap"
    const m = document.createElement("div"); m.className = "md-mirror"; m.setAttribute("aria-hidden", "true")
    const had = document.activeElement === t
    t.before(wrap); wrap.append(m, t)
    if (had) t.focus({ preventScroll: true })
  }
  wrap.classList.toggle("on", on)
  const mirror = wrap.firstElementChild as HTMLElement
  if (!on) { mirror.replaceChildren(); return }
  const cs = getComputedStyle(t)
  for (const k of ["fontFamily", "fontSize", "fontWeight", "lineHeight", "letterSpacing"] as const) mirror.style[k] = cs[k]
  mirror.lang = t.lang
  render(t.value, mirror)
}

/* ---------- editing ---------- */
export type Action = "bold" | "italic" | "heading" | "list" | "quote" | "link"
const URL_ONLY = /^(https?:\/\/|mailto:)\S+$/

/* replaces a range through the browser's own editing, so Cmd+Z still works, then selects [a, b] */
function put(t: HTMLTextAreaElement, from: number, to: number, text: string, a: number, b = a) {
  t.focus({ preventScroll: true }); t.setSelectionRange(from, to)
  const done = text ? document.execCommand("insertText", false, text) : document.execCommand("delete")
  if (!done) { t.setRangeText(text, from, to, "end"); t.dispatchEvent(new Event("input", { bubbles: true })) }
  t.setSelectionRange(a, b)
}
const runBefore = (v: string, at: number) => { let n = 0; while (v[at - 1 - n] === "*") n++; return n }
const runAfter = (v: string, at: number) => { let n = 0; while (v[at + n] === "*") n++; return n }

function emphasis(t: HTMLTextAreaElement, mark: "**" | "*") {
  const v = t.value, n = mark.length
  let s = t.selectionStart, e = t.selectionEnd
  while (s < e && /\s/.test(v[s])) s++
  while (e > s && /\s/.test(v[e - 1])) e--
  if (s === e) {
    if (v.slice(s, s + n) === mark && s > 0 && !/\s/.test(v[s - 1])) { t.setSelectionRange(s + n, s + n); return } // step out
    const head = v.slice(0, s).match(/[^\s*]*$/)![0].length, tail = v.slice(s).match(/^[^\s*]*/)![0].length
    if (!head || !tail) { put(t, s, s, mark + mark, s + n); return }
    s -= head; e += tail // the caret is inside a word: take the whole word
  }
  // a run of 1 or 3 stars holds italic; a run of 2 or 3 holds bold
  const around = Math.min(runBefore(v, s), runAfter(v, e))
  if (n === 2 ? around >= 2 : around % 2 === 1) { put(t, s - n, e + n, v.slice(s, e), s - n, e - n); return }
  const picked = v.slice(s, e)
  if (!picked.includes("\n")) { put(t, s, e, mark + picked + mark, s + n, e + n); return }
  const out = picked.split("\n").map((l) => l.replace(/^(\s*(?:#{1,6}\s+|>\s?|[-*+]\s+|\d+[.)]\s+)?)(.*?\S)(\s*)$/, `$1${mark}$2${mark}$3`)).join("\n")
  put(t, s, e, out, s, s + out.length)
}
function lines(t: HTMLTextAreaElement, change: (all: string[]) => string[]) {
  const v = t.value, s = t.selectionStart, e = t.selectionEnd
  const from = v.lastIndexOf("\n", s - 1) + 1, end = v.indexOf("\n", e > s && v[e - 1] === "\n" ? e - 1 : e), to = end < 0 ? v.length : end
  const out = change(v.slice(from, to).split("\n")).join("\n")
  if (s === e) put(t, from, to, out, Math.max(from, s + out.length - (to - from)))
  else put(t, from, to, out, from, from + out.length)
}
function link(t: HTMLTextAreaElement) {
  const s = t.selectionStart, e = t.selectionEnd, picked = t.value.slice(s, e)
  if (URL_ONLY.test(picked)) put(t, s, e, `[](${picked})`, s + 1)
  else put(t, s, e, `[${picked}]()`, picked ? s + picked.length + 3 : s + 1)
}
export function act(t: HTMLTextAreaElement, a: Action) {
  if (a === "bold") emphasis(t, "**")
  else if (a === "italic") emphasis(t, "*")
  else if (a === "link") link(t)
  else if (a === "heading") lines(t, (all) => all.map((l) => (l.startsWith("### ") ? l.slice(4) : l.startsWith("## ") ? "#" + l : "## " + l.replace(/^#\s+/, ""))))
  else {
    const has = a === "list" ? /^[-*+]\s+/ : /^>\s?/, mark = a === "list" ? "- " : "> "
    lines(t, (all) => (all.every((l) => has.test(l)) ? all.map((l) => l.replace(has, "")) : all.map((l) => mark + l.replace(has, ""))))
  }
}

const PAIRS: Record<string, [string, string]> = { "(": ["(", ")"], "[": ["[", "]"], "`": ["`", "`"], "*": ["*", "*"], "_": ["_", "_"], '"': ["\u201C", "\u201D"] }
export function keydown(t: HTMLTextAreaElement, e: KeyboardEvent) {
  if (e.isComposing) return
  const s = t.selectionStart, end = t.selectionEnd, v = t.value
  const mod = /Mac|iP/.test(navigator.platform) ? e.metaKey : e.ctrlKey // on a Mac, Ctrl keeps its own text keys
  if (mod && !e.altKey && !e.shiftKey) {
    const a = ({ b: "bold", i: "italic", k: "link" } as Record<string, Action>)[e.key.toLowerCase()]
    if (a) { e.preventDefault(); act(t, a) }
    return
  }
  if (e.metaKey || e.ctrlKey || e.altKey) return
  // typing a bracket or mark over a selection wraps it instead of replacing it
  const pair = PAIRS[e.key]
  if (pair && s !== end) { e.preventDefault(); put(t, s, end, pair[0] + v.slice(s, end) + pair[1], s + 1, end + 1); return }
  // Return carries a list or quote on; Return on an empty item ends it
  if (e.key === "Enter" && !e.shiftKey && s === end) {
    const from = v.lastIndexOf("\n", s - 1) + 1
    const m = v.slice(from, s).match(/^(\s*)([-*+]|\d+[.)]|>)(\s+)(\[[ xX]\]\s+)?/)
    if (!m) return
    e.preventDefault()
    const next = v.indexOf("\n", s), rest = v.slice(from + m[0].length, next < 0 ? v.length : next)
    if (!rest.trim()) { put(t, from, from + m[0].length, "", from); return }
    const bullet = /\d/.test(m[2]) ? `${parseInt(m[2], 10) + 1}${m[2].slice(-1)}` : m[2]
    const add = "\n" + m[1] + bullet + m[3] + (m[4] ? "[ ] " : "")
    put(t, s, s, add, s + add.length)
  }
}
/* pasting a web address over selected words turns them into a link */
export function paste(t: HTMLTextAreaElement, e: ClipboardEvent) {
  const url = e.clipboardData?.getData("text/plain").trim() ?? "", s = t.selectionStart, end = t.selectionEnd
  if (s === end || !URL_ONLY.test(url) || URL_ONLY.test(t.value.slice(s, end))) return
  e.preventDefault()
  const out = `[${t.value.slice(s, end)}](${url})`
  put(t, s, end, out, s + out.length)
}
