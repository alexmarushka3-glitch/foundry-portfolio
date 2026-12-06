"use client";

import { useEffect, useState } from "react";
import Logo from "@/components/Logo";
import { profile } from "@/lib/profile";

/** Without JavaScript nothing can tell when the hero has scrolled away, so the link is simply shown. */
const NO_SCRIPT_STYLE = '.brand[data-shown="false"]{visibility:visible;opacity:1}';

/**
 * The small logo and name at the left of the sticky nav. While the hero's own logo and name are on screen it
 * would only repeat them, so it stays hidden until they have scrolled away under the nav. Hidden means not
 * focusable and not read out either: the hero's h1 names the site then. Pressing Enter on it takes the page to
 * the top, where it hides; the browser then carries Tab on from the top of the page, as for any in-page link.
 *
 * Until this component has loaded, a small script in the page's head (lib/navBrandScript.ts, placed by
 * app/layout.tsx) does the same job.
 */
export default function NavBrand() {
  const [shown, setShown] = useState(false);
  // true once this component knows where the hero is: from then on the pre-paint script is not needed
  const [ready, setReady] = useState(false);

  useEffect(() => {
    const lockup = document.querySelector(".hero .lockup");
    if (!lockup || typeof IntersectionObserver === "undefined") {
      setShown(true);
      setReady(true);
      return;
    }
    const nav = document.querySelector("header.nav");
    let observer: IntersectionObserver | undefined;
    let watchedHeight = -1;
    // "On screen" stops at the nav's bottom edge, not the top of the window: the nav covers what is under it.
    // The nav's height changes (two rows on a phone, a font that loads late), so it is measured again then.
    const watch = () => {
      const navHeight = Math.round(nav?.getBoundingClientRect().height ?? 0);
      if (navHeight === watchedHeight) return;
      watchedHeight = navHeight;
      observer?.disconnect();
      observer = new IntersectionObserver(
        (entries) => {
          // several reports can arrive at once, oldest first: the newest is the current state
          const latest = entries[entries.length - 1];
          if (!latest) return;
          setShown(!latest.isIntersecting);
          setReady(true);
        },
        { rootMargin: `-${navHeight}px 0px 0px 0px` },
      );
      observer.observe(lockup);
    };
    watch();
    // Watch the nav itself where the browser can; older ones only hear about window resizes.
    if (nav && typeof ResizeObserver !== "undefined") {
      const sizes = new ResizeObserver(watch);
      sizes.observe(nav);
      return () => {
        sizes.disconnect();
        observer?.disconnect();
      };
    }
    window.addEventListener("resize", watch);
    return () => {
      window.removeEventListener("resize", watch);
      observer?.disconnect();
    };
  }, []);

  // After the commit that carries the first real state, so the link never blinks between the two.
  useEffect(() => {
    if (ready) (window as { __navBrandDone?: () => void }).__navBrandDone?.();
  }, [ready]);

  return (
    <>
      <a href="#top" className="brand" data-shown={shown}>
        <Logo size={26} />
        <span>{profile.headline}</span>
      </a>
      <noscript>
        <style>{NO_SCRIPT_STYLE}</style>
      </noscript>
    </>
  );
}
