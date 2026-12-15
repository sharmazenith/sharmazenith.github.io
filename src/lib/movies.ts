// Movies I recommend. Posters come straight from TMDB's image host; only the path is stored.
import { getCollection, type CollectionEntry } from "astro:content"

export type Movie = CollectionEntry<"movies">
export const SHELVES = [{ key: "hindi", label: "Hindi" }, { key: "english", label: "English" }, { key: "holiday", label: "Holiday" }, { key: "other", label: "Other" }] as const
export type Shelf = (typeof SHELVES)[number]["key"]
// the Holiday shelf is split again (also listed in worker/admin.js and content.config.ts)
export const HOLIDAYS = [{ key: "thanksgiving", label: "Thanksgiving" }, { key: "halloween", label: "Halloween" }, { key: "christmas", label: "Christmas" }] as const
export type Holiday = (typeof HOLIDAYS)[number]["key"]
export const MOVIES = "/elsewhere/movies/"

export async function getMovies(): Promise<Movie[]> {
  return (await getCollection("movies", (m) => !m.data.draft)).sort((a, b) => a.data.title.localeCompare(b.data.title, "en"))
}

export const posterUrl = (path: string, size: "w185" | "w342") => `https://image.tmdb.org/t/p/${size}${path}`
export const posterSet = (path: string, widths: (185 | 342)[]) => widths.map((w) => `${posterUrl(path, `w${w}`)} ${w}w`).join(", ")
