import { defineCollection } from "astro:content"
import { glob } from "astro/loaders"
import { z } from "astro/zod"

// Everything written lives in src/content/elsewhere/*.mdx (or .md).
// `lang` is the language of the original. A piece may carry script and translation variants:
// when more than one exists, the reader gets a switcher. With none, the body text is the piece.
const elsewhere = defineCollection({
  loader: glob({ pattern: "**/*.{md,mdx}", base: "./src/content/elsewhere" }),
  schema: z.object({
    title: z.string().optional(),
    type: z.enum(["shayari", "note", "quote"]),
    date: z.coerce.date(),
    lang: z.enum(["hi", "ur", "en"]).default("en"),
    excerpt: z.string().optional(),
    attribution: z.string().optional(), // quotes: who said it
    draft: z.boolean().default(false),
    devanagari: z.string().optional(),
    roman: z.string().optional(),
    english: z.string().optional(),
    photo: z.string().optional(), // the postcard picture for this piece: a file in src/assets/postcards
    words: z.string().optional(), // shayari: one word per line as "Devanagari | Roman | English"
  }),
})

// Movies I recommend: one small file each in src/content/movies, written by the admin Worker from TMDB.
const movies = defineCollection({
  loader: glob({ pattern: "**/*.md", base: "./src/content/movies" }),
  schema: z.object({
    title: z.string(),
    year: z.number().int().optional(),
    director: z.string().optional(),
    tmdb: z.number().int(),
    poster: z.string().regex(/^\/[\w-]+\.(jpg|png)$/).optional(), // a TMDB poster path
    category: z.enum(["hindi", "english", "holiday", "other"]),
    holiday: z.enum(["thanksgiving", "halloween", "christmas"]).optional(), // which one, when the category is holiday
    rating: z.number().min(0.5).max(5).optional(),
    date: z.coerce.date(),
    draft: z.boolean().default(false),
  }),
})

export const collections = { elsewhere, movies }
