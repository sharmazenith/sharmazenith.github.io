/* The postcard in the right panel follows the piece you are reading.
   A piece may carry its own picture; a shayari also changes the name to "Ziist urf Zenith" and, in place of the tagline, lists the meaning of its words.
   The panel is kept between pages by the router, so each piece hands over what it needs in data-card and this swaps it in with the page.
   While you are inside a piece the panel keeps only the card: the "Write to me" line, the links and "Last written" step away, so nothing pulls at the reading.
   Away from a piece, everything goes back to the way the panel started. */
interface Word { dev: string; rom: string; en: string }
interface CardData { photo: { src: string; srcset: string } | null; pen: boolean; words: Word[]; caption: { title: string; date: string } }

let start: { name: string; caption: string } | null = null
let shown: string | undefined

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
  start ??= { name: name.textContent ?? "", caption: cap?.textContent ?? "" }
  const inPiece = !!document.querySelector(".piece")
  const d = wanted(), key = `${inPiece}|${JSON.stringify(d)}`
  if (key === shown) return
  shown = key

  const pol = document.querySelector<HTMLElement>(".polaroid")
  pol?.toggleAttribute("data-blank", inPiece && !d?.photo) // a piece without a photo of its own gets an empty card: the title and date, no portrait of me
  // My portrait never leaves the card. A piece's own photo is laid over it and taken away again, so coming back shows the portrait at once.
  let over = pol?.querySelector<HTMLImageElement>(".pic") ?? null
  img.style.visibility = d?.photo ? "hidden" : ""
  if (!d?.photo) over?.remove()
  else if (over?.getAttribute("src") !== d.photo.src) {
    over?.remove()
    const next = document.createElement("img")
    next.className = "avatar pic"; next.alt = ""; next.style.opacity = "0"
    next.setAttribute("srcset", d.photo.srcset); next.setAttribute("src", d.photo.src)
    img.after(next) // under the canvas that hides it until it is touched
    void next.decode().catch(() => {}).then(() => { next.style.opacity = "" }) // eases in once it is ready
    over = next
  }

  if (cap) { // the note on the postcard: the title and the date of the piece, or the usual line away from a piece
    cap.classList.toggle("two", !!(d && d.caption.title))
    if (!d) cap.textContent = start.caption
    else {
      const t = document.createElement("span"), dt = document.createElement("span")
      t.textContent = d.caption.title; dt.textContent = d.caption.date
      cap.replaceChildren(...(d.caption.title ? [t, dt] : [dt]))
    }
  }

  name.textContent = d?.pen ? "Ziist urf Zenith" : start.name
  name.toggleAttribute("data-pen", !!d?.pen)

  document.querySelectorAll<HTMLElement>(".card .write, .card .links, .card .latest").forEach((el) => { el.style.display = inPiece ? "none" : "" })

  words_ = d?.words ?? []
  tag.hidden = inPiece || words_.length > 0 // inside a piece the card carries no tagline of mine: only the photo, the name and the piece's own words
  renderGloss(true)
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
  if (instant) { fill(); gloss.style.opacity = ""; return }
  gloss.style.opacity = "0"
  window.setTimeout(() => { if (mine !== glossToken) return; fill(); gloss.style.opacity = "" }, innerWidth < 768 ? 120 : 600) // out with the old script, in with the new, a little behind the poem
}
// choosing Devanagari or Roman changes the words in the list too, with the same soft fade
document.addEventListener("click", (e) => { if ((e.target as Element).closest(".switcher button[data-script]")) window.setTimeout(() => renderGloss(), 0) })

document.addEventListener("astro:page-load", syncCard)
if (document.readyState !== "loading") syncCard()
import "./ink"
