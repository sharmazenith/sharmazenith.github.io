/* The postcard in the right panel follows the piece you are reading.
   A piece may carry its own picture; a shayari also changes the name to "Ziist urf Zenith" and, in place of the tagline, lists the meaning of its words.
   The panel is kept between pages by the router, so each piece hands over what it needs in data-card and this swaps it in, softly.
   While you are inside a piece the panel keeps only the card: the "Write to me" line, the links and "Last written" step away, so nothing pulls at the reading.
   Away from a piece, everything goes back to the way the panel started. */
interface Word { dev: string; rom: string; en: string }
interface CardData { photo: { src: string; srcset: string } | null; pen: boolean; words: Word[]; caption: { title: string; date: string } }

const FADE = 280 // ms: out, then in, with the same ease; nothing slides
let start: { src: string; srcset: string; name: string; caption: string } | null = null
let shown: string | undefined
let token = 0

const wanted = (): CardData | null => {
  const el = document.querySelector<HTMLElement>(".piece[data-card]")
  try { return el?.dataset.card ? (JSON.parse(el.dataset.card) as CardData) : null } catch { return null }
}

export function syncCard() {
  const img = document.querySelector<HTMLImageElement>(".polaroid .avatar")
  const name = document.querySelector<HTMLElement>(".card .name")
  const tag = document.querySelector<HTMLElement>(".card .tag")
  const gloss = document.querySelector<HTMLElement>(".card .gloss")
  if (!img || !name || !tag || !gloss) return
  const cap = document.querySelector<HTMLElement>(".polaroid figcaption")
  start ??= { src: img.getAttribute("src") ?? "", srcset: img.getAttribute("srcset") ?? "", name: name.textContent ?? "", caption: cap?.textContent ?? "" }
  const inPiece = !!document.querySelector(".piece")
  const d = wanted(), key = `${inPiece}|${JSON.stringify(d)}`
  if (key === shown) return
  const first = shown === undefined
  shown = key
  const mine = ++token
  const swap = (el: HTMLElement, fill: () => void) => {
    if (first) { fill(); return } // the first paint is not animated
    el.style.opacity = "0"
    window.setTimeout(() => { if (mine !== token) return; fill(); el.style.opacity = "" }, FADE)
  }

  const src = d?.photo?.src ?? start.src, srcset = d?.photo?.srcset ?? start.srcset
  if (img.getAttribute("src") !== src) {
    const put = () => { img.setAttribute("srcset", srcset); img.setAttribute("src", src) }
    if (first) put()
    else {
      img.style.opacity = "0"
      window.setTimeout(() => {
        if (mine !== token) return
        put()
        void (img.decode ? img.decode() : Promise.resolve()).catch(() => {}).then(() => { if (mine === token) img.style.opacity = "" })
      }, FADE)
    }
  }

  if (cap) swap(cap, () => { // the note on the postcard: the title and the date of the piece, or the usual line away from a piece
    cap.classList.toggle("two", !!(d && d.caption.title))
    if (!d) { cap.textContent = start!.caption; return }
    const t = document.createElement("span"), dt = document.createElement("span")
    t.textContent = d.caption.title; dt.textContent = d.caption.date
    cap.replaceChildren(...(d.caption.title ? [t, dt] : [dt]))
  })

  swap(name, () => {
    if (d?.pen) {
      name.textContent = "Ziist urf Zenith"
    } else name.textContent = start!.name
  })

  document.querySelectorAll<HTMLElement>(".card .write, .card .links, .card .latest").forEach((el) => swap(el, () => { el.style.display = inPiece ? "none" : "" }))

  const words = d?.words ?? []
  swap(tag, () => { tag.hidden = words.length > 0 })
  words_ = words
  renderGloss(first)
}

/* the list follows the script being read: Devanagari words with their English meaning, or Roman words with theirs. One tight line each. */
let words_: Word[] = []
let shownScript = ""
let glossToken = 0
const activeScript = () => document.querySelector<HTMLElement>(".piece p.st.on")?.dataset.script === "devanagari" ? "devanagari" : "roman"
function renderGloss(instant = false) {
  const gloss = document.querySelector<HTMLElement>(".card .gloss"); if (!gloss) return
  const script = activeScript()
  if (!instant && script === shownScript && !gloss.hidden === (words_.length > 0)) return
  shownScript = script
  const mine = ++glossToken
  const fill = () => {
    gloss.replaceChildren(...words_.map((w) => {
      const word = (script === "devanagari" ? w.dev || w.rom : w.rom || w.dev)
      const li = document.createElement("li"), a = document.createElement("span"), b = document.createElement("span")
      a.className = "g-w"; a.textContent = word; if (script === "devanagari" && w.dev) a.lang = "hi"
      b.className = "g-m"; b.textContent = w.en
      li.append(a, " ", b)
      return li
    }))
    gloss.hidden = words_.length === 0
  }
  if (instant) { fill(); return }
  gloss.style.opacity = "0"
  window.setTimeout(() => { if (mine !== glossToken) return; fill(); gloss.style.opacity = "" }, 600) // out with the old script, in with the new, a little behind the poem
}
// choosing Devanagari or Roman changes the words in the list too, with the same soft fade
document.addEventListener("click", (e) => { if ((e.target as Element).closest(".switcher button[data-script]")) window.setTimeout(() => renderGloss(), 0) })

document.addEventListener("astro:page-load", syncCard)
if (document.readyState !== "loading") syncCard()

/* On a wide screen the Devanagari / Roman / English switcher lives in the panel, under the last word of the list, so the poem itself can sit higher.
   It is the same element, moved: a marker holds its place in the piece, and on a narrow screen (no panel) or on the next page it goes back or is dropped. */
const wide = matchMedia("(min-width: 1024px)")
let docked: { el: HTMLElement; marker: HTMLElement } | null = null
export function dockSwitcher() {
  const card = document.querySelector<HTMLElement>(".card .gloss")
  if (docked && (!docked.marker.isConnected || !wide.matches)) { // a different page, or the panel went away
    if (docked.marker.isConnected) docked.marker.replaceWith(docked.el); else docked.el.remove()
    docked = null
  }
  if (docked || !card || !wide.matches) return
  const el = document.querySelector<HTMLElement>(".piece .switcher"); if (!el) return
  const marker = document.createElement("span"); marker.hidden = true
  el.replaceWith(marker)
  el.style.opacity = "0"
  card.after(el)
  docked = { el, marker }
  requestAnimationFrame(() => requestAnimationFrame(() => { el.style.opacity = "" }))
}
document.addEventListener("astro:page-load", dockSwitcher)
wide.addEventListener("change", dockSwitcher)
if (document.readyState !== "loading") dockSwitcher()
