"use client";

import { useState } from "react";
import Link from "next/link";
import {
  IconArrowRight,
  IconCoffee,
  IconExternalLink,
  IconMaximize,
} from "@tabler/icons-react";
import { Container } from "../ui/container";
import { FounderPortraitLightbox } from "../ui/founder-portrait-lightbox";
import { Reveal } from "../ui/reveal";
import {
  DEVELOPER_PROFILE,
  DEVELOPER_STORY,
} from "../../_lib/developer-support";

export function DeveloperTeaserSection() {
  const [portraitOpen, setPortraitOpen] = useState(false);

  return (
    <section id="about-builder" className="py-16 sm:py-24">
      <Container>
        <Reveal>
          <div className="glass-card-strong relative mx-auto max-w-5xl overflow-hidden rounded-3xl p-6 sm:p-8 lg:p-10">
            <div
              aria-hidden
              className="pointer-events-none absolute -top-20 -right-20 h-56 w-56 rounded-full bg-accent-gold/10 blur-3xl"
            />
            <div className="relative grid grid-cols-1 items-center gap-7 md:grid-cols-[190px_minmax(0,1fr)] lg:grid-cols-[210px_minmax(0,1fr)] lg:gap-10">
              {/* Clickable Tap-to-Zoom Portrait */}
              <div className="mx-auto w-[176px] md:mx-0 md:w-full">
                <button
                  type="button"
                  onClick={() => setPortraitOpen(true)}
                  aria-label="Expand and zoom portrait of Mohammed Bello Sani"
                  className="group relative block aspect-[4/5] w-full cursor-pointer overflow-hidden rounded-2xl border border-accent-gold/35 bg-black shadow-xl transition-all duration-300 hover:border-accent-gold/75 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-accent-gold"
                >
                  {/* eslint-disable-next-line @next/next/no-img-element */}
                  <img
                    src={DEVELOPER_PROFILE.portraitSrc}
                    alt={DEVELOPER_PROFILE.portraitAlt}
                    loading="lazy"
                    className="h-full w-full object-cover object-top transition-transform duration-500 group-hover:scale-[1.03]"
                  />
                  <span className="pointer-events-none absolute inset-x-2 bottom-2 flex items-center justify-center gap-1 rounded-xl border border-white/20 bg-black/70 px-2.5 py-1 text-[11px] font-medium text-white backdrop-blur-md transition-colors group-hover:border-accent-gold/60 group-hover:text-accent-gold">
                    <IconMaximize size={12} aria-hidden />
                    <span>Tap to zoom</span>
                  </span>
                </button>
              </div>

              {/* Story Summary & Actions */}
              <div className="space-y-4 text-center md:text-left">
                <div className="space-y-1.5">
                  <p className="text-xs font-semibold uppercase tracking-[0.2em] text-accent-gold">
                    {DEVELOPER_STORY.eyebrow}
                  </p>
                  <h2 className="text-2xl font-bold tracking-tight text-foreground sm:text-3xl">
                    Built for Every Sanctuary — Rural or Urban, Free Forever
                  </h2>
                  <p className="text-xs text-muted-foreground sm:text-sm">
                    {DEVELOPER_PROFILE.name} · {DEVELOPER_PROFILE.studio}
                  </p>
                </div>

                <blockquote className="rounded-2xl border border-white/10 bg-white/[0.035] px-4 py-3 text-left text-sm italic leading-relaxed text-foreground/90">
                  &ldquo;{DEVELOPER_STORY.pullQuote}&rdquo;
                </blockquote>

                <p className="text-sm leading-relaxed text-muted-foreground sm:text-[15px]">
                  {DEVELOPER_STORY.paragraphs[0]}
                </p>

                <div className="flex flex-wrap items-center justify-center gap-3 pt-1 md:justify-start">
                  <Link
                    href="/about"
                    className="inline-flex h-10 items-center gap-2 rounded-xl bg-[#F7FAFF] px-4 text-sm font-semibold text-[#07111F] transition-colors hover:bg-white"
                  >
                    <span>Read the Full Story</span>
                    <IconArrowRight size={16} aria-hidden />
                  </Link>
                  <a
                    href={DEVELOPER_PROFILE.selarShowLoveUrl}
                    target="_blank"
                    rel="noopener noreferrer"
                    className="inline-flex h-10 items-center gap-2 rounded-xl border border-accent-gold/40 bg-accent-gold/12 px-4 text-sm font-semibold text-accent-gold transition-colors hover:bg-accent-gold/20"
                  >
                    <IconCoffee size={16} aria-hidden />
                    <span>Buy Me a Coffee</span>
                    <IconExternalLink size={14} aria-hidden />
                  </a>
                  <Link
                    href="/about#support"
                    className="inline-flex h-10 items-center rounded-xl border border-white/12 bg-white/[0.04] px-3.5 text-xs font-medium text-muted-foreground transition-colors hover:border-white/25 hover:text-foreground"
                  >
                    USD · GBP · EUR · NGN Accounts
                  </Link>
                </div>
              </div>
            </div>
          </div>
        </Reveal>
      </Container>

      <FounderPortraitLightbox
        open={portraitOpen}
        onClose={() => setPortraitOpen(false)}
      />
    </section>
  );
}
