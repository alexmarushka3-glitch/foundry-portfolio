import DemoLink from "@/components/DemoLink";
import { FactsStrip, Statement, Steps } from "@/components/home/Intro";
import { AboutSection, ProjectSection, ScopeSection, SiteFooter } from "@/components/home/Lower";
import Logo from "@/components/Logo";
import NavBrand from "@/components/NavBrand";
import Stage from "@/components/Stage";
import ThemeToggle from "@/components/ThemeToggle";
import { profile } from "@/lib/profile";
import type { Metadata } from "next";

// The old foundry-portfolio address serves the same page; this names the one search engines should keep.
export const metadata: Metadata = { alternates: { canonical: "/" } };

export default function Home() {
  return (
    <>
      <a className="skip" href="#top">
        Skip to content
      </a>
      <header className="nav">
        <NavBrand />
        <nav aria-label="Sections">
          <a href="#demo">Demo</a>
          <a href="#project">Project</a>
          <a href="#reality">Scope</a>
          <a href="#about">About</a>
        </nav>
        <a className="nav-resume" href={profile.resume} target="_blank" rel="noreferrer">
          Resume
        </a>
        <ThemeToggle />
      </header>

      <main id="top">
        <section className="hero">
          <div className="lockup">
            <Logo className="hero-mark" />
            <h1 className="hero-name">{profile.headline}</h1>
          </div>
          <p className="hero-tagline">{profile.tagline}</p>
          <div className="hero-side">
            <p className="hero-lede">{profile.intro}</p>
            <div className="hero-actions">
              <DemoLink className="btn btn-primary">Watch it build</DemoLink>
              <a className="btn btn-ghost" href="#reality">
                Scope and limits
              </a>
            </div>
            {/* who built it, once, on the first screen; the contact links stay in About and the footer */}
            <p className="hero-by">
              Built by <a href="#about">{profile.name}</a>, {profile.school}
            </p>
          </div>
        </section>

        <FactsStrip />

        <Stage />

        <Statement />
        <Steps />

        <ProjectSection />
        <ScopeSection />
        <AboutSection />
      </main>

      <SiteFooter />
    </>
  );
}
