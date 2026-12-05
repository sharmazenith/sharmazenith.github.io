// The poster wall's order: by title, by year (newest first; press Year again for oldest first), or by how many have watched or liked.
// Equal films stay in title order. The choice is remembered.
type Order = "az" | "new" | "old" | "watched" | "loved"
const KEY = "movie-order"
const read = (): Order => { try { const v = localStorage.getItem(KEY); return v === "new" || v === "old" || v === "watched" || v === "loved" ? v : "az" } catch { return "az" } }

export function orderMovies(order: Order = read()) {
  const list = document.querySelector<HTMLElement>(".posters")
  if (!list) return
  const live = !!document.querySelector(".movies[data-live]") // the counts have arrived (reactions.ts)
  const shown: Order = !live && (order === "watched" || order === "loved") ? "az" : order
  const byTitle = (a: HTMLElement, b: HTMLElement) => a.dataset.title!.localeCompare(b.dataset.title!, "en")
  const number = (e: HTMLElement, key: "year" | "watched" | "loved") => Number(e.dataset[key]) || 0
  const first = (a: HTMLElement, b: HTMLElement) =>
    shown === "az" ? 0 : shown === "old" ? number(a, "year") - number(b, "year") : number(b, shown === "new" ? "year" : shown) - number(a, shown === "new" ? "year" : shown)
  list.append(...([...list.children] as HTMLElement[]).sort((a, b) => first(a, b) || byTitle(a, b)))
  const pressed = shown === "new" || shown === "old" ? "year" : shown
  document.querySelectorAll<HTMLButtonElement>("[data-order]").forEach((b) => {
    b.setAttribute("aria-pressed", String(b.dataset.order === pressed))
    if (b.dataset.order !== "year") return
    b.querySelector("i")!.textContent = shown === "old" ? "↑" : "↓"
    b.setAttribute("aria-label", shown === "old" ? "By year, oldest first" : "By year, newest first")
  })
}

document.addEventListener("click", (e) => {
  const b = (e.target as Element).closest<HTMLButtonElement>("[data-order]")
  if (!b) return
  const order = b.dataset.order === "year" ? (read() === "new" ? "old" : "new") : (b.dataset.order as Order)
  try { localStorage.setItem(KEY, order) } catch { /* lasts this visit */ }
  orderMovies(order)
})
document.addEventListener("astro:after-swap", () => orderMovies()) // before the new page is painted, so posters never jump
orderMovies()
