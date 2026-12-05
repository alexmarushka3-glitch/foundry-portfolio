"use client";

import { useEffect, useState } from "react";
import Logo from "@/components/Logo";
import { profile } from "@/lib/profile";

/** Without JavaScript nothing can tell when the hero has scrolled away, so the link is simply shown. */
const NO_SCRIPT_STYLE = '.brand[data-shown="false"]{visibility:visible;opacity:1}';

/**
 * The small logo and name at the left of the sticky nav. While the hero's own logo and name are on screen it
 * would only repeat them, so it stays hidden until they have scrolled away under the nav. Hidden means not
 * focusable and not read out either: the hero's h1 names the site then.
 */
export default function NavBrand() {
  const [shown, setShown] = useState(false);

  useEffect(() => {
    const lockup = document.querySelector(".hero .lockup");
    if (!lockup || typeof IntersectionObserver === "undefined") {
      setShown(true);
      return;
    }
    let observer: IntersectionObserver | undefined;
    let watchedHeight = -1;
    // "On screen" stops at the nav's bottom edge, not the top of the window: the nav covers what is under it.
    // The nav is taller on a phone (two rows), so it is measured again when the window is resized.
    const watch = () => {
      const navHeight = Math.round(
        document.querySelector("header.nav")?.getBoundingClientRect().height ?? 0,
      );
      if (navHeight === watchedHeight) return;
      watchedHeight = navHeight;
      observer?.disconnect();
      observer = new IntersectionObserver(
        (entries) => {
          // several reports can arrive at once, oldest first: the newest is the current state
          const latest = entries[entries.length - 1];
          if (latest) setShown(!latest.isIntersecting);
        },
        { rootMargin: `-${navHeight}px 0px 0px 0px` },
      );
      observer.observe(lockup);
    };
    watch();
    window.addEventListener("resize", watch);
    return () => {
      window.removeEventListener("resize", watch);
      observer?.disconnect();
    };
  }, []);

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
