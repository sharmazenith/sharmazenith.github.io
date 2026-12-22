# Writing and publishing from the site

The site is static on GitHub Pages, so it cannot run server code. Publishing therefore runs in a second
Cloudflare Worker, `elsewhere-admin` (this folder: `admin.js`), next to the existing `now-playing` Worker.
The editor lives on the static page, appears only when you are signed in, and talks to the Worker.
Publishing commits a file to `src/content/elsewhere/` on `main`; the normal GitHub Pages workflow rebuilds on that push.

## One time setup

1. **GitHub OAuth app** (GitHub, Settings, Developer settings, OAuth Apps, New):
   - Homepage URL: `https://sharmazenith.github.io`
   - Authorization callback URL: `https://elsewhere-admin.znthshrm.workers.dev/callback`
   - Copy the Client ID, generate a Client secret.
2. **Fine grained token** (Settings, Developer settings, Fine-grained tokens): repository access to **only**
   `sharmazenith/sharmazenith.github.io`, permission **Contents: Read and write**. Nothing else.
3. **Deploy the Worker** from the project folder:
   ```
   cd worker
   # put the OAuth Client ID into wrangler.admin.toml (GITHUB_OAUTH_CLIENT_ID)
   npx wrangler secret put GITHUB_TOKEN -c wrangler.admin.toml
   npx wrangler secret put GITHUB_OAUTH_CLIENT_SECRET -c wrangler.admin.toml
   openssl rand -hex 32     # paste the result when asked for SESSION_SECRET
   npx wrangler secret put SESSION_SECRET -c wrangler.admin.toml
   npx wrangler deploy -c wrangler.admin.toml
   ```
   If the deployed URL differs from `https://elsewhere-admin.znthshrm.workers.dev`, update `ADMIN_API` in
   `src/config.ts` and the OAuth callback URL.
4. Merge this branch into `main` so the site ships the editor. Publishing commits to `main`.

## Using it

- Open `https://sharmazenith.github.io/admin/login` (not linked anywhere). Sign in with GitHub. Only the account in
  `ADMIN_GITHUB_LOGIN` is accepted. The session lasts 30 days in this browser.
- In Elsewhere a small **WRITE** label appears above the filters. It opens the editor in the middle column.
  Visitors never see it.
- **Preview** shows the exact published rendering. **Save draft** commits with `draft: true` (left off every list and page
  of the site, but **not private**: the repository is public, so anyone can read the file and its history on GitHub). **Publish** commits; it is live after the Pages build, about a minute.
- On any piece, **Edit** and **Unpublish** appear for you. Both send the file's SHA; if the file changed in the
  meantime you get "This piece changed elsewhere. Reload to get the latest." and nothing is overwritten.
- In progress writing autosaves in this browser every few seconds and is cleared after a successful publish.

## Translate Roman (optional, free)

In the editor, type romanized Hindi or Urdu in the **Roman** box and press **Translate Roman**. Google Gemini fills the
Devanagari box and a plain, unsoftened English translation (same line breaks, no padding). Both are drafts to read and
fix before publishing. It needs one more secret, from the free Gemini tier (no card):

```
# key: https://aistudio.google.com/apikey  (Create API key)
npx wrangler secret put GEMINI_API_KEY -c wrangler.admin.toml
npx wrangler deploy -c wrangler.admin.toml
```

Calls need your signed token and are limited to 60 per hour (Gemini's own free daily limit may be lower). The rules
live in `worker/admin.js` (`TRANSLATE_SYSTEM`); change them to change the tone. Safety filters are turned off for this
call so dark poetry is not blocked or softened. Free tier note: Google may use free tier inputs to improve its products.

### Editing a shayari: the other boxes follow the Roman

When you open a published shayari, change the Roman and press **Publish**, the editor compares each Roman stanza with the one the
Devanagari and English were made from. Only the stanzas that changed are sent to the same `/translate` route, and their new
Devanagari and English are put in place; the stanzas you did not touch (and any fixes you made to them) stay as they are. It then
stops, so you can read what was written, and the next **Publish** sends it live. **Undo** in the message line puts the old two
boxes back. If the translator fails, is cancelled, or does not return one version of each stanza, nothing is changed or published.
If the Devanagari or English did not line up with the Roman (for example a stanza was added by hand to one box only), the whole
piece is translated instead. No Worker change or redeploy is needed for this; it is all in the editor.

## The Voice (notes and quotes)

A round sparkle button in the editor's side rail (notes only) and beside the language choice in the quote box. It sends what you
wrote to `POST /voice`, which rephrases it in the diary voice and puts it back in the same box. While it works the button spins,
the box goes quiet under the thin moving line, and the message reads "Injecting the voice". **Undo** in the message line puts your
original back. It never touches a shayari, a movie, or a quote with a name in "Said by" (that is someone else's wording).

It uses the same keys as Translate (`LLM_API_KEY`, else `GEMINI_API_KEY`), so nothing new to set up, but the Worker has to be
redeployed once for the new route: `npx wrangler deploy -c wrangler.admin.toml`. Limited to 60 per hour. The voice itself is
`VOICE_SYSTEM` in `worker/admin.js`; change it there to change the tone.

## Security notes

- Every request except sign-in needs a signed, expiring token for the admin account; anything else gets 401.
  Requests from other origins get 403. The token is carried in an `Authorization` header, not a cookie, because the
  site and the Worker are on different domains, where a `SameSite=Strict` cookie would never be sent. Because it is
  a header, a malicious site cannot make your browser send it (the cross site request problem cookies have).
- Rate limit: 20 publishes per hour. Add the optional KV namespace in `wrangler.admin.toml` for a limit shared
  across all Cloudflare servers; without it the limit is per server instance.
- Submitted text is reduced to plain text and markdown: HTML tags and every `<` are removed, and `{ }` are escaped so one stray brace cannot
  break the MDX build.
- The token never reaches client code and is never logged; the Worker returns generic errors.

## Movies

"Add a movie" searches TMDB through the Worker and commits one small file to `src/content/movies/`. Posters are loaded straight from TMDB's image host.

Each movie goes on one shelf: Hindi, English, Holiday or Other. TMDB's language picks Hindi, English or Other to start with; Holiday is
your choice, and it then asks which one: Halloween or Christmas. Deploy the site before the Worker when a shelf is added,
so the site never meets a file it does not understand.

The Worker needs your TMDB read access token as a secret. It is kept locally in `worker/.dev.vars` (ignored by git). From the `worker` folder:

    sed -n 's/^TMDB_TOKEN=//p' .dev.vars | npx wrangler secret put TMDB_TOKEN -c wrangler.admin.toml
    npx wrangler deploy -c wrangler.admin.toml

TMDB is free for non-commercial use.
