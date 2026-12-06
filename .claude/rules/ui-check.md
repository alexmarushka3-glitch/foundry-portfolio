---
paths:
  - "app/**"
  - "components/**"
---

# UI check rules

After a change to what a page looks like, look at the page. The tests only check that it works.

- The script never starts the site: a dev server must be running. In a worktree, port 3000 may belong to another folder (see `CLAUDE.md`): start this folder's server on another port (`npx.cmd next dev -p 3111`) and pass `BASE_URL` (Bash: `BASE_URL=http://localhost:3111 npm run shots`; PowerShell: `$env:BASE_URL = "http://localhost:3111"; npm run shots`). The script prints the URL it shoots first: check it is this folder's server.
- Before the change: `npm run shots -- --label before`. After it: `npm run shots` (add a path such as `admin-demo` for another page; no leading slash, because Git Bash rewrites it). The PNGs land in `.shots/<label>/` as `<page>-<width>-<light or dark>.png`, for example `.shots/after/home-390-dark.png`. Each run first deletes that page's old shots in that label folder.
- The 404 page (`app/not-found.tsx`): `npm run shots -- no-such-page --any-status`. Without the flag a page that answers non-2xx is an error, so a mistyped path fails.
- The shots show each page as it first loads. A change inside a state that needs a click or a scroll (the stage while a run plays, the finished-app card) is NOT in them: drive the page to that state with Playwright or the browser tools and take a screenshot there, at both widths and in light and dark.
- Open the changed page's shots with the Read tool: 1280 and 390 px wide, light and dark.
- Compare them with what was asked and with the "before" shots.
- Name each mismatch specifically: what, where, how much (for example "the card title wraps to two lines at 390 px, dark").
- Fix, take new shots, and look again. Take shots at least twice after the change: once to find mismatches, once to confirm the fixes.
- In the PR, say what was compared.

This is a manual look, not a CI check: nothing fails by itself.
