---
paths:
  - "app/**"
  - "components/**"
---

# UI check rules

After a change to what a page looks like, look at the page. The tests only check that it works.

- The script never starts the site: `npm run dev` must be running (see `CLAUDE.md` on port 3000 and other folders).
- Before the change: `npm run shots -- --label before`. After it: `npm run shots` (add a path such as `admin-demo` for another page; no leading slash, because Git Bash rewrites it). The PNGs land in `.shots/<label>/` as `<page>-<width>-<light or dark>.png`, for example `.shots/after/home-390-dark.png`.
- Open the changed page's shots with the Read tool: 1280 and 390 px wide, light and dark.
- Compare them with what was asked and with the "before" shots.
- Name each mismatch specifically: what, where, how much (for example "the card title wraps to two lines at 390 px, dark").
- Fix, take new shots, and look again. Take shots at least twice after the change: once to find mismatches, once to confirm the fixes.
- In the PR, say what was compared.

This is a manual look, not a CI check: nothing fails by itself.
