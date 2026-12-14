// Admin only. Write asks what you are writing, over the page you are on. A quote is then written right there; a shayari or a note opens the writing view.
// Also the Edit and Unpublish under each quote, since a quote has no page of its own.
import { call, explain, today, saved, forget, keyFor, startEditor, type Fields, type Type } from "./admin"
import { untag } from "../lib/untag"

type Existing = { slug: string; sha: string; fields: Fields }
const BOX = { en: "english", hi: "devanagari", ur: "roman" } as const

function show(): HTMLDialogElement {
  document.querySelector("dialog.compose")?.remove()
  const d = (document.getElementById("compose-tpl") as HTMLTemplateElement).content.firstElementChild!.cloneNode(true) as HTMLDialogElement
  document.body.append(d)
  d.addEventListener("close", () => d.remove())
  d.addEventListener("click", (e) => { if (e.target === d || (e.target as Element).closest('[data-co="close"]')) d.close() }) // × or a click outside; the writing is kept
  d.showModal()
  return d
}

function ask() {
  const d = show()
  d.querySelectorAll<HTMLButtonElement>("[data-kind]").forEach((b) => {
    const kind = b.dataset.kind as Type, f = saved(kind)
    b.querySelector("em")!.hidden = !f || !(f.title || f.devanagari || f.roman || f.english)
    b.addEventListener("click", () => { if (kind === "quote") quote(d); else { d.close(); startEditor(kind) } })
  })
}

function quote(d: HTMLDialogElement, was?: Existing) {
  d.querySelector<HTMLElement>('[data-co-step="pick"]')!.hidden = true
  const form = d.querySelector<HTMLFormElement>('[data-co-step="quote"]')!
  form.hidden = false
  const area = form.querySelector("textarea")!, by = form.querySelector("input")!, go = form.querySelector<HTMLButtonElement>(".co-go")!
  const say = (text: string) => { form.querySelector(".co-msg")!.textContent = text }
  const from = was?.fields ?? saved("quote")
  let lang: Fields["lang"] = from?.lang ?? "en"
  const setLang = (l: Fields["lang"]) => {
    lang = l
    form.querySelectorAll<HTMLElement>("[data-lang]").forEach((b) => b.setAttribute("aria-pressed", String(b.dataset.lang === l)))
    area.lang = l === "en" ? "en" : l === "hi" ? "hi" : "hi-Latn"
  }
  setLang(lang)
  area.value = from ? from[BOX[lang]] || from.english || from.devanagari || from.roman : ""
  by.value = from?.attribution ?? ""
  if (was) { form.querySelector(".co-h")!.textContent = "Edit the quote"; go.textContent = "Save" }
  // one text in one box, so there is never anything saved that you cannot see
  const fields = (): Fields => ({ type: "quote", lang, date: was?.fields.date ?? today(), title: "", attribution: by.value, devanagari: "", roman: "", english: "", words: "", photo: was?.fields.photo ?? "", draft: false, [BOX[lang]]: area.value })
  const keep = () => {
    if (was) return
    if (!area.value && !by.value) return forget("quote")
    try { localStorage.setItem(keyFor("quote"), JSON.stringify(fields())) } catch { /* storage full */ }
  }
  /* The Voice: the quote, rewritten the way the diary sounds. Someone else's quote is never touched, so it is off while "Said by" has a name. Undo puts the words back. */
  const voiceBtn = form.querySelector<HTMLButtonElement>(".co-voice")!, box = form.querySelector<HTMLElement>(".co-box")!, note = form.querySelector<HTMLElement>(".co-msg")!
  let busy = false
  const sync = () => {
    const theirs = !!by.value.trim()
    voiceBtn.disabled = busy || theirs || !untag(area.value)
    voiceBtn.title = theirs ? "Someone else's quote stays in their words" : "Rewrite in my voice"
  }
  voiceBtn.addEventListener("click", async () => {
    const before = area.value
    if (voiceBtn.disabled) return
    const stop = new AbortController(), t0 = Date.now()
    busy = true; box.classList.add("ed-working"); area.readOnly = true; voiceBtn.setAttribute("aria-busy", "true"); sync()
    const tick = () => {
      note.textContent = `Injecting the voice · ${Math.floor((Date.now() - t0) / 1000)}s `
      const c = document.createElement("button"); c.type = "button"; c.className = "ed-cancel"; c.textContent = "Cancel"; c.addEventListener("click", () => stop.abort()); note.append(c)
    }
    tick(); const timer = setInterval(tick, 1000)
    const r = await call("POST", "/voice", { text: before, kind: "quote", lang }, stop.signal)
    clearInterval(timer)
    busy = false; box.classList.remove("ed-working"); area.readOnly = false; voiceBtn.removeAttribute("aria-busy"); sync()
    if (r.status === -1) { say("Cancelled. Nothing was changed."); return }
    if (r.status !== 200) { say(explain(r)); return }
    area.value = r.data.text; keep(); sync()
    box.classList.remove("ed-landed"); void box.offsetWidth; box.classList.add("ed-landed")
    say(`Done in ${Math.max(1, Math.round((Date.now() - t0) / 1000))}s. `)
    const undo = document.createElement("button"); undo.type = "button"; undo.className = "ed-cancel"; undo.textContent = "Undo"
    undo.addEventListener("click", () => { area.value = before; keep(); sync(); say("Back to what you wrote.") })
    note.append(undo)
  })
  form.addEventListener("input", () => { keep(); sync() })
  form.querySelectorAll<HTMLElement>("[data-lang]").forEach((b) => b.addEventListener("click", () => { setLang(b.dataset.lang as Fields["lang"]); keep(); area.focus() }))
  sync()
  form.addEventListener("keydown", (e) => { if (e.key === "Enter" && (e.metaKey || e.ctrlKey)) { e.preventDefault(); form.requestSubmit() } })
  form.addEventListener("submit", async (e) => {
    e.preventDefault()
    if (go.disabled) return
    if (!untag(area.value)) { say("Write the quote first."); area.focus(); return }
    const f = fields()
    go.disabled = true; say(was ? "Saving…" : "Publishing…")
    const r = was ? await call("PUT", "/piece", { slug: was.slug, sha: was.sha, fields: f }) : await call("POST", "/publish", f)
    if (r.status !== 200) { go.disabled = false; say(explain(r)); return }
    if (!was) forget("quote")
    if (place(r.data.slug ?? was!.slug, f)) { d.close(); return }
    say("Done. It will be on the Quotes page in about a minute.")
    area.readOnly = by.readOnly = true; go.hidden = true
  })
  area.focus()
}

/* the quote takes its place on the page at once, in this browser; everyone else sees it when the site has rebuilt, about a minute later */
function place(slug: string, f: Fields): boolean {
  const list = /^\/elsewhere\/(quotes\/)?$/.test(location.pathname) ? document.querySelector("ul.first-lines") : null
  if (!list) return false
  const el = <K extends keyof HTMLElementTagNameMap>(tag: K, cls = "", text = "") => { const n = document.createElement(tag); n.className = cls; n.textContent = text; return n }
  const li = el("li", "q"); li.dataset.slug = slug
  const body = el("div", "q-body"); body.tabIndex = 0
  const words = el("blockquote", "", untag(f[BOX[f.lang]])); words.lang = f.lang === "en" ? "en" : "hi"
  body.append(words)
  if (untag(f.attribution)) body.append(el("span", "q-by", untag(f.attribution)))
  const tools = el("div", "q-admin")
  for (const [act, label] of [["edit", "Edit"], ["unpublish", "Unpublish"]]) { const b = el("button", "", label); b.type = "button"; b.dataset.q = act; tools.append(b) }
  const status = el("span"); status.setAttribute("role", "status"); tools.append(status)
  li.append(body, el("span", "q-soon", "Going live in about a minute"), tools)
  const old = list.querySelector(`li.q[data-slug="${CSS.escape(slug)}"]`)
  if (old) old.replaceWith(li); else list.prepend(li)
  li.scrollIntoView({ block: "nearest", behavior: "smooth" })
  return true
}

document.getElementById("write-entry")?.addEventListener("click", ask)
document.addEventListener("quote:edit", (e) => quote(show(), (e as CustomEvent<Existing>).detail))
document.addEventListener("click", async (e) => {
  const b = (e.target as Element).closest<HTMLButtonElement>(".q-admin [data-q]")
  if (!b) return
  const li = b.closest<HTMLElement>("li.q")!, slug = li.dataset.slug!, out = li.querySelector('.q-admin [role="status"]')!
  if (b.dataset.q === "unpublish" && b.dataset.armed !== "1") { b.dataset.armed = "1"; b.textContent = "Confirm unpublish"; window.setTimeout(() => { b.dataset.armed = ""; b.textContent = "Unpublish" }, 6000); return }
  b.disabled = true
  const cur = await call("GET", `/piece?slug=${encodeURIComponent(slug)}`) // the words as saved, and the file's current SHA
  if (cur.status !== 200) { b.disabled = false; out.textContent = explain(cur); return }
  if (b.dataset.q === "edit") { b.disabled = false; quote(show(), { slug, sha: cur.data.sha, fields: cur.data.fields }); return }
  const r = await call("POST", "/unpublish", { slug, sha: cur.data.sha })
  if (r.status === 200) li.remove(); else { b.disabled = false; out.textContent = explain(r) }
})
