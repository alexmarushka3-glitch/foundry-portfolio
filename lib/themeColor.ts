/** The browser bar colour for each theme: the page background. The same two values are in `app/layout.tsx`'s viewport. */
export const THEME_COLORS = { light: "#EEF0F0", dark: "#12161A" } as const;

/**
 * Sets the browser bar colour to the theme the visitor picked. The page's own theme-color tags carry a media query for
 * the system setting, so without this the phone's browser bar keeps the system's colour after the switch is used.
 * It adds one tag of its own at the top of the head (the first tag that applies wins) and leaves the page's tags alone:
 * React puts back any of those it finds changed.
 */
export function applyThemeColor(theme: "light" | "dark") {
  let meta = document.querySelector('meta[name="theme-color"][data-picked]');
  if (!meta) {
    meta = document.createElement("meta");
    meta.setAttribute("name", "theme-color");
    meta.setAttribute("data-picked", "");
    document.head.prepend(meta);
  }
  meta.setAttribute("content", THEME_COLORS[theme]);
}
