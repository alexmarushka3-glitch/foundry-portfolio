// The nav's small logo and name are sent hidden (see components/NavBrand.tsx), and NavBrand shows them once the
// hero's own logo and name have scrolled under the nav. NavBrand only runs after the page's script has loaded, so
// on a page opened part-way down (/#about, or a reload) the nav would have no logo until then, or ever if that
// script fails to load. This small script sits in the page's head (app/layout.tsx, next to the theme script) and
// covers that gap: on each scroll it marks <html data-nav-brand="show"> while the hero's logo and name are under
// the nav, and a CSS rule shows the link while the mark is there. NavBrand calls window.__navBrandDone once it
// has taken over. On a page with no hero it does nothing.
// Plain ES5 on purpose: it runs as written, with no build step.
export const NAV_BRAND_SCRIPT = `(function(){var d=document.documentElement;function c(){try{var l=document.querySelector(".hero .lockup"),n=document.querySelector("header.nav");if(l&&n&&l.getBoundingClientRect().bottom<=n.getBoundingClientRect().bottom){d.setAttribute("data-nav-brand","show")}else{d.removeAttribute("data-nav-brand")}}catch(e){}}window.addEventListener("scroll",c,{passive:true});window.__navBrandDone=function(){window.removeEventListener("scroll",c);d.removeAttribute("data-nav-brand")}})()`;
