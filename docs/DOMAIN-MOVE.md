# Moving the web app to books.plugins.bolsterfy.com

**Replaced on 2026-12-28 for the sale of Pro in the browser:** the shop's own server gives the app out at
`books.bolsterfy.com`, with no second repository and nothing at GitHub. Kept for how books move between addresses.

Not switched on: the owner is not ready yet (2026-12-23). Do not do any of the steps until he asks. Books written in the web app are stored by the browser **per address**, and GitHub Pages
redirects `…github.io/book-studio/` for good once that repository gets a custom domain. So the domain must
**not** be set on this repository: the old address would stop loading and authors could not reach their books.

Instead, a second public repository serves the new address and this one stays where it is, offering to
send the books over.

## Before
1. `books.plugins.bolsterfy.com` is verified in the GitHub account (Settings → Pages) and has a CNAME to
   `perezamadorluisenrique-gif.github.io` (DNS only).

## Switch on
1. Create a public repository `books-web` with the file below as `.github/workflows/pages.yml`.
   Settings → Pages: source "GitHub Actions", custom domain `books.plugins.bolsterfy.com`, Enforce HTTPS. Run it.
2. Check the new address: the app opens, the sample builds, `move.json` says `from`.
3. In `book-studio`, Settings → Secrets and variables → Actions → Variables, set
   `SITE_URL=https://books.plugins.bolsterfy.com/` and `MOVED_TO=https://books.plugins.bolsterfy.com/`. Run "Web app".
   The old address now shows "Move my books" and points search engines to the new one.

To undo, delete the two variables and run "Web app" again.

```yaml
name: Web app
on:
  schedule:
    - cron: "17 6 * * *" # picks up changes merged in book-studio
  workflow_dispatch:
    inputs:
      ref:
        description: "Build this branch or tag instead of the latest release"
        required: false
permissions:
  contents: read
  pages: write
  id-token: write
jobs:
  deploy:
    runs-on: ubuntu-24.04
    environment:
      name: github-pages
      url: ${{ steps.deployment.outputs.page_url }}
    steps:
      # The latest published release, not main, so the free app and the Pro pack stay on the same version.
      - id: release
        env:
          GH_TOKEN: ${{ github.token }}
          OVERRIDE: ${{ inputs.ref }}
        run: echo "ref=${OVERRIDE:-$(gh api repos/perezamadorluisenrique-gif/book-studio/releases/latest --jq .tag_name)}" >> "$GITHUB_OUTPUT"
      - uses: actions/checkout@v4
        with:
          repository: perezamadorluisenrique-gif/book-studio
          ref: ${{ steps.release.outputs.ref }}
      - uses: actions/setup-node@v4
        with:
          node-version: "22"
      - uses: actions/setup-java@v4
        with:
          distribution: temurin
          java-version: "21"
      - run: npm ci
      - run: npm test
      - run: npm run build:web
        env:
          BOOK_STUDIO_SITE_URL: https://books.plugins.bolsterfy.com/
          BOOK_STUDIO_MOVED_FROM: https://perezamadorluisenrique-gif.github.io/book-studio/
      - run: npm run epubcheck
      - uses: actions/upload-pages-artifact@v3
        with:
          path: dist/web
      - id: deployment
        uses: actions/deploy-pages@v4
```

It builds the latest release, so a change merged in `book-studio` reaches the new address only once a version is
released (the daily run then picks it up; or run it by hand, always before anyone moves books, so it can read
copies made by the old one). Release 0.7.1 is older than the licence file, the help pages and the other changes for
writers: before the first switch-on, publish a newer version or run it once with `ref: main`. GitHub stops
scheduled runs after 60 days without commits in `books-web`.

Deleting the variables does not bring back books written at the new address: download them there and import
them at the old one.

Every `*.github.io` page of this account shares the old origin, so any of them can already read the books
there and could send books to the new address. Importing only ever adds; it never overwrites.

The published web app asks no shop about licences: the window that opens Book Studio Pro with a key is off until
that sale opens. When it does, the shop must allow this address and both builds need a variable: `docs/PRO-WEB.md`.
