# Design fixtures for the starter kit

Three small apps written by hand (by Alex and Claude), used only to develop and look at the starter kit's design
base and its themes (`lib/starterBase.ts`). `npm run shots:kit` bundles each one with each theme and takes
pictures into `.shots/kit/`.

They are not agent output. They are never shown on the site and must never be described as something Foundry's
agents built.

Each folder has `index.html`, `style.css` (the app's own few rules) and `ui.js`. `app.js` and the rest come from
the starter kit (`lib/starter.ts`). A real run does not use the design base yet: the kit gets it in a later
change, and these pages are written the way the kit's page will be then.
