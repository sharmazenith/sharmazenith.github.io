# Learning from Shiny Frog: Bear and Lettera

Studied 5 December 2026. "Stated" means their pages say it. "Seen" means read off their screenshots or stylesheet.

## Who they are

Stated: "an artisanal app crafting team" spread across Italy, Ireland, Sweden, Germany, the UK and Japan. "We believe in open standards, privacy, and quality." Team titles are playful (Mostly Coder, Markdown Mayhemer, Spaghetti Designer).

| When | What |
|---|---|
| 2013 | Three friends who could not find a notes app they liked start building one in spare time |
| Nov 2016 | Bear launches; Apple names it Mac App of the Year that December |
| Jun 2017 | Apple Design Award |
| 2018 | Project Panda: the editor is rewritten from scratch, with their own Markdown parser |
| Jul 2023 | Bear 2 ships with that editor |
| Jul 2025 | Bear Web public beta |
| Jun 2026 | Lettera beta: Panda as its own Mac Markdown editor |
| Nov 2026 | Bear turns 10 |

The lesson in that timeline: the editor took years and was rebuilt once. Notes app first, editor refined underneath it.

## Their principles (stated, Bear's 10th anniversary post)

- "Bear should be delightful to use, and safe to trust."
- "No sign up, no tutorial. Just open a note and write."
- "The best tools disappear while you use them."
- They do not push everything in your face to promote it; features reward exploring.
- "We'd rather be a little stubborn about what feels like Bear than chase every trend."

## Lettera

Stated: a native Markdown editor for macOS, CommonMark, live rendering. **Markdown syntax hides when you are not editing.** A BIU formatting bar. Open a single file, or a folder as a workspace with a sidebar. Tabs, quick search, table of contents, word and paragraph counts with reading time, tables, checkboxes, code, math, attachments. Copy as text, rich text, Markdown or HTML; export to PDF, ePub, images and more. Beta, through TestFlight.

Seen in screenshots:

- Three zones: a quiet grey sidebar, a wide white page, an outline panel on the right. Both sides collapse from one button each.
- Almost no chrome. The top bar holds the file name, one BIU pill and one panel toggle.
- Selection is the only loud thing: a solid blue rounded row in the sidebar.
- Near the caret the `*` marks reappear in pale grey; elsewhere only the result shows.
- Highlight is a soft green block. Code is monospace on a faint tint. Callouts are a pale panel with a left rule.
- Outline rows are separated by hairlines, indented by level, with small disclosure chevrons.
- Sidebar icons are one family: same size, same blue grey, documents and folders only.

Seen in the website's stylesheet (their marketing site, not the app):

| Token | Value |
|---|---|
| Headings / body / muted | `#242629` / `#444444` / `#718aa2` |
| Accent / hover | `#1874d3` / `#226cf7` |
| Section band / hairline | `#f3f5f7` / `#d9d9d9` |
| Highlights | green `#dbfdae`, purple `#f8dcfd` |
| Type | Plus Jakarta Sans, JetBrains Mono |
| Corner radii | 10, 18, 32 |
| Shadows | cool blue grey, wide and faint, never black |

## Bear

Stated:

- **Tags live in the text.** `#work`, nested with `/`, multi word as `#vacation plans#`. No separate tagging step.
- **TagCons**: small icons beside tags in the sidebar. Common words (writing, travel, ideas) get one automatically; any tag can be given one by hand from a searchable set of 250+.
- Tags can be pinned, renamed, nested by renaming, or turned into a workspace that hides everything else.
- **Editor**: Markdown typed or applied from a B I U bar; marks can be hidden or shown. Pressing a closing mark or Return steps out of bold. Typing a bracket or quote over a selection wraps it. Pasting a URL over a selection makes a link. Current line moves with ⌘⌥ arrows.
- **Typography settings**: text, header and code fonts, size, line height, line width, paragraph spacing and indent.
- **Themes** change text, styling and background together. Three free, many more paid.
- **Info panel**: table of contents and backlinks, out of the way until asked for.

## What to borrow, and where it stands

| Idea | Here |
|---|---|
| Bold, italic, link from the keyboard and a small bar | Done, notes |
| Marks stay in the file, quietly styled while you type | Done, marks are dimmed |
| Wrap on typing, paste URL as link, step out of bold, lists continue | Done |
| An icon for each kind of writing | Done, in the Elsewhere filters |
| One icon family at one weight | Started: `src/components/Icon.astro` |
| Hide marks away from the caret | Later: needs a real editor engine (CodeMirror 6). A textarea cannot do it |
| Move the header, footer and editor icons into the one set | Next cleanup |
| Your own `#tags`, nested, with chosen icons | Next, once documents have a database |
| Outline panel for long pieces | Later |
| Typography settings (size, line height, width) | Later |
| Export and copy as Markdown, HTML, PDF | Later |

Borrow the behaviour, not the property: draw or license our own icons (these are Lucide, ISC), and do not reuse their artwork, screenshots or theme designs.

## From editor to app

Today: sign in with GitHub, write, and the Worker commits a file to the repository.

**Drafts are not private.** `sharmazenith.github.io` is a public repository, so a saved draft and its history can be read by anyone on GitHub. "Draft" only keeps it off the site. Drafts already saved stay in the history even after a change of storage.

Proposed order:

1. **Private drafts in the cloud.** Add a Cloudflare D1 database to the existing admin Worker. Drafts and autosave go there (photos in R2). Only Publish commits to GitHub. Same sign in.
2. **A writing room of its own** at `/write`: document list in the left column, editor in the middle, search, open any draft on any device.
3. **Tags**: read `#tags` from the text, nest with `/`, give each an icon.
4. **A better engine**: CodeMirror 6, for hidden marks, outline, tables and checkboxes.
5. Export, version history, offline.

## Sources

- https://lettera.md and its `styles.css`
- https://shinyfrog.net
- https://blog.bear.app/2026/06/introducing-lettera-a-native-markdown-editor-for-mac-now-in-beta/
- https://blog.bear.app/2026/11/bear-turns-10-and-it-still-feels-like-day-one/
- https://bear.app and its FAQ pages on tags, TagCons, Markdown, typography and themes
