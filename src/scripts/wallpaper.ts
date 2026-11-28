// Wallpapers for the Elsewhere section. The header's wallpaper button opens a row of numbered circles. A chosen wallpaper is
// remembered and stays until the visitor picks another or turns it off. The layer is persisted, so it never flashes between pages.
import { popover } from "./picker"

const KEY = "wallpaper" // index, or absent = none
// tone is the wallpaper's own brightness, which decides whether the text on top of it is dark or light
const WALLS = [
  { name: "Daylight", file: "daylight.jpg", tone: "light" },
  { name: "Misty Mountains", file: "misty-mountains.jpg", tone: "light" },
  { name: "Snowed In", file: "snowed-in.jpg", tone: "light" },
  { name: "White Snow", file: "white-snow.jpg", tone: "light" },
  { name: "Night Sky", file: "night-sky.jpg", tone: "dark" },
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
  if (i < 0) { layer.removeAttribute("data-on"); layer.removeAttribute("data-tone"); return }
  const w = WALLS[i]
  const img = new Image()
  img.onload = () => {
    if (mine !== token) return
    // full height always; the sides are extended by a blurred copy (see .wallpaper in global.css), so nothing is cropped top or bottom
    layer.style.setProperty("--wp", `url(/wallpapers/${w.file})`)
    layer.style.setProperty("--ar", String(img.naturalWidth / img.naturalHeight))
    layer.dataset.tone = w.tone
    layer.dataset.on = ""
  }
  img.src = `/wallpapers/${w.file}`
}

if (layer && list && offBtn && opener && panel) {
  WALLS.forEach((w, i) => {
    const li = document.createElement("li")
    const b = document.createElement("button")
    b.type = "button"
    b.className = "pick-c pick-w"
    b.style.backgroundImage = `url(/wallpapers/thumbs/${w.file})` // a small square preview of the actual picture
    const n = document.createElement("span")
    n.className = "pick-n"
    n.textContent = String(i + 1).padStart(2, "0")
    b.append(n)
    b.setAttribute("aria-label", w.name) // names are announced, not shown
    b.addEventListener("click", () => { try { localStorage.setItem(KEY, String(i)) } catch { /* lasts this visit */ } apply(i) })
    li.append(b)
    list.append(li)
  })
  offBtn.addEventListener("click", () => { try { localStorage.removeItem(KEY) } catch { /* ignore */ } apply(-1) })
  apply(read())
  popover(opener, panel)
}

export {}
