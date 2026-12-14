// Wallpapers for the Elsewhere section. The header's wallpaper button opens a row of numbered circles. A chosen wallpaper is
// remembered and stays until the visitor picks another or turns it off. The layer is persisted, so it never flashes between pages.
import { popover } from "./picker"
import "./starsky"

const KEY = "wallpaper" // index, or absent = none
// tone is the wallpaper's own brightness, which decides whether the text on top of it is dark or light
const WALLS = [
  { name: "Daylight", file: "daylight.jpg", tone: "light" },
  { name: "Misty Mountains", file: "misty-mountains.jpg", tone: "light" },
  { name: "Snowed In", file: "snowed-in.jpg", tone: "light" },
  { name: "White Snow", file: "white-snow.jpg", tone: "light" },
  { name: "Night Sky", file: "night-sky.jpg", tone: "dark" },
  { name: "Your Sky", file: "", tone: "dark", live: "real" }, // the real stars overhead for the visitor, with names on hover
  { name: "Sky Atlas", file: "", tone: "dark", live: "atlas" }, // Your Sky as a small planetarium: drag to turn it, click a star to open it in Stellarium Web
] as const

const layer = document.getElementById("wallpaper") as HTMLElement | null
const list = document.getElementById("wall-list")
const offBtn = document.getElementById("wall-off") as HTMLButtonElement | null
const opener = document.getElementById("pick-wall") as HTMLButtonElement | null
const panel = document.getElementById("pick-wall-panel") as HTMLElement | null

let current = -1
function read(): number {
  try { const v = localStorage.getItem(KEY); const n = Number(v); return v !== null && Number.isInteger(n) && n >= 0 && n < WALLS.length ? n : -1 } catch { return -1 }
}
function paint() {
  list?.querySelectorAll("button").forEach((b, i) => { if (i === current) b.setAttribute("aria-current", "true"); else b.removeAttribute("aria-current") })
  offBtn?.setAttribute("aria-pressed", String(current < 0))
}

let token = 0
function apply(i: number) {
  current = i
  paint()
  if (!layer) return
  const mine = ++token
  if (layer.hasAttribute("data-live")) layer.style.removeProperty("--wp") // leaving a live sky: no older picture may show while the layer fades
  layer.removeAttribute("data-live")
  dispatchEvent(new Event("sky:off"))
  if (i < 0) { layer.removeAttribute("data-on"); layer.removeAttribute("data-tone"); layer.removeAttribute("data-wp"); return }
  const w = WALLS[i]
  if ("live" in w) { layer.dataset.live = w.live; layer.dataset.tone = w.tone; layer.dataset.wp = String(i); layer.dataset.on = ""; dispatchEvent(new CustomEvent("sky:on", { detail: w.live })); return }
  const img = new Image()
  img.onload = () => {
    if (mine !== token) return
    // full height always; the sides are extended by a blurred copy (see .wallpaper in global.css), so nothing is cropped top or bottom
    layer.style.setProperty("--wp", `url(/wallpapers/${w.file})`)
    layer.style.setProperty("--ar", String(img.naturalWidth / img.naturalHeight))
    layer.dataset.tone = w.tone
    layer.dataset.wp = String(i)
    layer.dataset.on = ""
  }
  img.src = `/wallpapers/${w.file}`
}

if (layer && list && offBtn && opener && panel) {
  WALLS.forEach((w, i) => {
    const li = document.createElement("li")
    const b = document.createElement("button")
    b.type = "button"
    b.className = "pick-c"
    b.textContent = String(i + 1).padStart(2, "0") // numbers only, same as the music picker
    b.setAttribute("aria-label", w.name) // names are announced, not shown
    b.addEventListener("click", () => { try { localStorage.setItem(KEY, String(i)) } catch { /* lasts this visit */ } apply(i) })
    li.append(b)
    list.append(li)
  })
  offBtn.addEventListener("click", () => { try { localStorage.removeItem(KEY) } catch { /* ignore */ } apply(-1) })
  // phones keep the light and dark themes only: no wallpaper is drawn there, whatever was chosen on a laptop
  const phone = matchMedia("(max-width: 767px)")
  // at Christmas the page belongs to the Christmas scene, so no wallpaper either; the saved choice is kept and returns in Work
  const xmas = () => document.documentElement.hasAttribute("data-christmas")
  const want = () => (phone.matches || xmas() ? -1 : read())
  apply(want())
  phone.addEventListener("change", () => apply(want()))
  // the button shows beside the music icon only where a wallpaper applies. The state is kept on the header, which survives a
  // page change, so the button slides in or out instead of arriving with the new page
  const header = document.querySelector<HTMLElement>(".header")
  const showButton = () => {
    if (!header) return
    void header.offsetWidth // the header has just been moved to the new page: let it take its old look first, so there is something to slide from
    header.dataset.walls = document.documentElement.dataset.section === "elsewhere" && !xmas() ? "on" : "off"
  }
  showButton()
  new MutationObserver(showButton).observe(document.documentElement, { attributeFilter: ["data-christmas", "data-section"] })
  let was = xmas()
  new MutationObserver(() => { if (xmas() !== was) { was = xmas(); apply(want()) } }).observe(document.documentElement, { attributeFilter: ["data-christmas"] })
  popover(opener, panel)
}

export {}
