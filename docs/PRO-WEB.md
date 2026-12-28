# Book Studio Pro in the web app

**Off** (2026-12-23). The code is here, and the published web app has none of it until the owner opens the sale.
With it off the build leaves the file out, `#key=` links do nothing and no shop is ever contacted.

## How it works

1. **Pro key** in the header, or a link `…/book-studio/#key=BSPRO-…` (what follows `#` never reaches a server, and
   the app takes it out of the address bar at once and fills it in; the person presses Activate).
2. `src/web/pro-access.ts` first makes sure this browser can keep Pro (service worker, storage). If it can't, it
   says so before asking the shop, so a private window doesn't use up a device.
3. `src/web/pro-shop.ts` asks the shop: is the key good, may this browser use it (one of the key's devices), where
   is the zip. It sends the key and a random id of the browser, nothing else.
4. `src/web/pro-pack.ts` checks every file of the zip's `web/` folder against `pack.json`, saves them in the cache
   `bs-pro` under `pro/<version>/…` and writes `pro/current.json` last. The app reloads.
5. `src/web/sw.js` answers the app's address with `pro/<version>/index.html` when there is one. That page loads its
   code, styles and fonts from `pro/<version>/…`, so Pro never mixes with the free files or with another version.
   Same address, so the same books. Works offline.

After that: once every 7 days the app confirms the key and looks for a new version. Only a clear no from the shop
(revoked key, device freed from My Licenses) goes back to the free app, when the person reloads or comes back, never under their hands; the books stay. No answer changes nothing.
A new version is saved next to the old one and opens after **Reload now**.

`?edition=free` opens the free app without removing the key, in case a Pro version ever fails to start.

## The pack

`scripts/pro-pack.mjs` turns a web build into the `web/` folder (`node scripts/pro-pack.mjs <built web app>
<version> <out dir>`). The private repository runs it when it makes the Pro zip. `pack.json`: `format`, `product`, `version`, `data` (the
`DB_VERSION` of `src/web/store.ts`: a Pro older than the books already saved is refused) and `files` (path to
SHA-256). The fonts are inside: an old Pro must keep working after the website changes its own.

What an old pack needs from the website: `sw.js`, `sample/`, `icons/`, `move.json`. Keep those addresses.

**Do not raise `DB_VERSION` without solving this first** (a test in `tests/pro-web.test.ts` stops you). Pro and the
free app open the same database, and a browser refuses a database newer than the app asks for. A buyer whose key
ends goes from Pro to the free app, and one whose year of updates ended keeps an old Pro next to a newer free app:
in both cases the books would not open. Either open the database without a version number, or keep the version.

## Opening the sale

1. The shop serves a `book-studio-pro` zip that has `web/`, and allows the web app's address
   (`CORS_ALLOWED_ORIGINS`, for `api/v1/license/*`).
2. The app that opens Pro is built with `BOOK_STUDIO_PRO_SHOP` (the shop's https origin) and served by the shop at
   `books.bolsterfy.com`, a host of its own: in a folder of the shop, a flaw here could read the buyers' accounts.
   The website on GitHub Pages stays without it.
3. In the same change, README "Network use" and "Privacy" say what the shop receives and when.
   The same variable shows what Pro adds on the front page and the landing pages, and the help pages' web
   activation and contact sections (`site/*.md`, between `<!-- pro-web -->` marks).
4. Check that a message sent from the shop's contact form reaches someone: the help pages point there.
5. Try it with a real key in Chrome, Safari and a phone.

Setting it back to empty later deletes the saved Pro from every browser at its next visit.

## Limits

- Other apps on the same address: every `*.github.io` page of this account shares one storage, and the service
  workers of `recall-radar` and `same-pill-new-look` delete the caches they don't know, Pro included. The app brings
  it back at the next visit with a network. Open the sale on the shop's own address, or fix those two first.
- My Licenses names each browser ("Chrome on Windows") only once the shop runs its web edition change; before that
  every one is "Obsidian device".
- A key can be used up by browsers that forget: Chrome's incognito has a service worker, so it takes a device.
  My Licenses frees it.
- Safari may clear a site that is not opened for 7 days, books included, unless it is on the Home Screen. The app
  brings Pro back by itself while the key is still saved.
- A revoked key can keep working for up to 7 days, or longer with no network.
- Pro is code in the buyer's browser: a determined person can copy it, as with the Obsidian plugin.
- A download that ends early or sends nothing for 20 seconds is a cut connection: the app says so, keeps the key and
  resumes at the next visit. Nothing half-downloaded is ever opened.
- Moving to another address does not carry the key: enter it again there.

## The same book in two tabs

The tab that saves tells the others. One with nothing unsaved loads the new text; one with unsaved work keeps both: its
own text stays, and what the other tab wrote is kept in Versions ("Written in another tab"). Versions hold the text and the settings,
not the cover nor the pictures. Check: `npx vitest run --config vitest.e2e.config.ts tests/e2e/tabs.e2e.ts`.
