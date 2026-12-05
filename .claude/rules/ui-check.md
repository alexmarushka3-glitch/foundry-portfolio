---
paths:
  - "app/**"
  - "components/**"
---

# UI check rules

After a change to what a page looks like, look at the page. The tests only check that it works.

- Before the change, with `npm run dev` running: `npm run shots -- --label before`. After it: `npm run shots` (add a path such as `/admin-demo` for another page). The PNGs land in `.shots/`.
- Open the changed page's shots with the Read tool: 1280 and 390 px wide, light and dark.
- Compare them with what was asked and with the "before" shots.
- Name each mismatch specifically: what, where, how much (for example "the card title wraps to two lines at 390 px, dark").
- Fix, take new shots, and look again. Do at least two rounds.
- In the PR, say what was compared.

This is a manual look, not a CI check: nothing fails by itself.
