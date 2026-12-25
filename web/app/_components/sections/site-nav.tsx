"use client";

import { useEffect, useState } from "react";
import Link from "next/link";
import { IconMenu2, IconStarFilled, IconX } from "@tabler/icons-react";
import { DownloadButton } from "../ui/download-button";
import { LifestoneLogo } from "../ui/lifestone-logo";
import { SITE } from "../../_lib/site";
import { cn } from "../../_lib/utils";

type NavLink = { href: string; label: string };

const LINKS: ReadonlyArray<NavLink> = [
  { href: "/#features", label: "Features" },
  { href: "/#gallery", label: "Gallery" },
  { href: "/#how-it-works", label: "Workflow" },
  { href: "/#pricing", label: "Builds" },
  { href: "/about", label: "About" },
  { href: "/docs", label: "Docs" },
  { href: "/credits", label: "Credits" },
];

export function SiteNav({ stars }: { stars: number }) {
  const [scrolled, setScrolled] = useState(false);
  const [open, setOpen] = useState(false);

  useEffect(() => {
    const onScroll = () => setScrolled(window.scrollY > 16);
    onScroll();
    window.addEventListener("scroll", onScroll, { passive: true });
    return () => window.removeEventListener("scroll", onScroll);
  }, []);

  useEffect(() => {
    if (!open) return;
    const prev = document.body.style.overflow;
    document.body.style.overflow = "hidden";
    const onKey = (e: KeyboardEvent) => {
      if (e.key === "Escape") setOpen(false);
    };
    window.addEventListener("keydown", onKey);
    return () => {
      document.body.style.overflow = prev;
      window.removeEventListener("keydown", onKey);
    };
  }, [open]);

  return (
    <header className="pointer-events-none sticky top-0 z-50 w-full px-4 pt-3 sm:px-6 sm:pt-4">
      <div
        className={cn(
          "pointer-events-auto mx-auto flex h-14 w-full max-w-[1080px] items-center justify-between gap-3 rounded-2xl border px-3.5 transition-all duration-300 sm:h-[58px] sm:px-4",
          scrolled
            ? "border-white/14 bg-[#07111F]/88 shadow-[0_18px_48px_-20px_rgba(0,0,0,0.85)] backdrop-blur-xl"
            : "border-white/10 bg-[#081526]/65 shadow-[0_12px_36px_-20px_rgba(0,0,0,0.65)] backdrop-blur-lg"
        )}
      >
        <Link
          href="/"
          aria-label="Lifestone home"
          className="shrink-0 pl-1"
          onClick={() => setOpen(false)}
        >
          <LifestoneLogo size="sm" wordmarkClassName="text-[19px] tracking-[-0.4px]" />
        </Link>

        <nav
          aria-label="Primary"
          className="hidden flex-1 items-center justify-center gap-6 lg:flex"
        >
          {LINKS.map((l) => (
            <Link
              key={l.href}
              href={l.href}
              className="text-[14px] font-normal text-muted-foreground transition-colors hover:text-foreground"
            >
              {l.label}
            </Link>
          ))}
        </nav>

        <div className="hidden shrink-0 items-center gap-2 lg:flex">
          <a
            href={SITE.repo.url}
            target="_blank"
            rel="noopener noreferrer"
            aria-label={`Star Lifestone on GitHub, ${stars} stars`}
            className="inline-flex h-9 items-center gap-1.5 rounded-xl border border-white/12 bg-white/[0.04] px-3 text-[13px] font-medium text-foreground/90 transition-colors hover:border-accent-gold/40 hover:bg-white/[0.08]"
          >
            <IconStarFilled size={13} className="text-accent-gold" aria-hidden />
            <span>{formatStars(stars)}</span>
          </a>
          <DownloadButton
            size="md"
            label="Download"
            showIcon={false}
            className="h-9 rounded-xl bg-[#F7FAFF] px-4 text-[13.5px] font-semibold text-[#07111F] shadow-[0_0_24px_rgba(25,215,255,0.2)] hover:bg-white"
          />
        </div>

        <button
          type="button"
          aria-expanded={open}
          aria-controls="mobile-nav"
          aria-label="Toggle menu"
          onClick={() => setOpen((v) => !v)}
          className="inline-flex size-9 shrink-0 items-center justify-center rounded-xl border border-white/12 bg-white/[0.04] text-foreground transition-colors hover:bg-white/10 lg:hidden"
        >
          {open ? <IconX size={18} /> : <IconMenu2 size={18} />}
        </button>
      </div>

      {open && (
        <div
          id="mobile-nav"
          role="dialog"
          aria-modal="true"
          aria-label="Navigation menu"
          data-lenis-prevent
          className="pointer-events-auto mx-auto mt-2 max-w-[1080px] overflow-hidden rounded-2xl border border-white/12 bg-[#07111F]/96 p-4 shadow-2xl backdrop-blur-2xl lg:hidden"
        >
          <div className="flex flex-col gap-1">
            {LINKS.map((l) => (
              <Link
                key={l.href}
                href={l.href}
                onClick={() => setOpen(false)}
                className="rounded-xl px-3.5 py-2.5 text-[15px] text-foreground/90 transition-colors hover:bg-white/[0.06] hover:text-foreground"
              >
                {l.label}
              </Link>
            ))}
          </div>
          <div className="mt-4 flex flex-col gap-2 border-t border-white/10 pt-4">
            <a
              href={SITE.repo.url}
              target="_blank"
              rel="noopener noreferrer"
              className="inline-flex h-10 items-center justify-center gap-2 rounded-xl border border-white/12 bg-white/[0.04] text-sm font-medium text-foreground"
            >
              <IconStarFilled size={14} className="text-accent-gold" aria-hidden />
              <span>GitHub · {formatStars(stars)}</span>
            </a>
            <DownloadButton
              size="md"
              label="Download"
              className="h-10 w-full justify-center rounded-xl bg-[#F7FAFF] text-sm font-semibold text-[#07111F]"
            />
          </div>
        </div>
      )}
    </header>
  );
}

function formatStars(n: number) {
  if (n >= 1000) return `${(n / 1000).toFixed(1)}k`;
  return String(n);
}
