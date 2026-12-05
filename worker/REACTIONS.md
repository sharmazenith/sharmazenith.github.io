# Watched and Loved

Each movie poster has two buttons. `reactions.js` keeps the answers in a Cloudflare D1 database.

## What stops one person counting twice
- A browser has one answer per movie. Pressing again takes it back; it never adds.
- One network can count at most 3 browsers per movie, so clearing the browser does not run up the number.
- 120 taps an hour per network, and browsers on other websites are turned away (a hand-written script can fake that, so the limit per network is the real guard).

People sharing one network (an office, some mobile carriers) share those 3 places.
It cannot be airtight without asking visitors to sign in: someone changing networks (mobile data, a VPN) and clearing their browser can count again.
No names or addresses are stored: a random browser number and a keyed fingerprint of the network.

## Set up (once), from this folder
    npx wrangler d1 create elsewhere-reactions          # copy the database_id into wrangler.reactions.toml
    npx wrangler d1 execute elsewhere-reactions --remote --file reactions.sql -c wrangler.reactions.toml
    openssl rand -hex 32 | npx wrangler secret put REACT_SALT -c wrangler.reactions.toml
    npx wrangler deploy -c wrangler.reactions.toml

## Try it on this computer (nothing leaves it)
Put `REACT_SALT=anything` in `.dev.vars`, then:

    npx wrangler d1 execute elsewhere-reactions --local --file reactions.sql -c wrangler.reactions.toml
    npx wrangler dev -c wrangler.reactions.toml --port 8787
