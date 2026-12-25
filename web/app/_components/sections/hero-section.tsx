"use client";

import { useEffect, useState } from "react";
import { createPortal } from "react-dom";
import {
  IconCast,
  IconMicrophone,
  IconPlayerPlay,
  IconRefresh,
  IconVolume,
  IconX,
} from "@tabler/icons-react";
import { Container } from "../ui/container";
import { DownloadButton } from "../ui/download-button";
import { cn } from "../../_lib/utils";

interface ShowcaseVerse {
  ref: string;
  translation: string;
  snippet: string;
  text: string;
  latency: string;
}

const SHOWCASE_VERSES: readonly ShowcaseVerse[] = [
  {
    ref: "JOHN 3:16",
    translation: "KJV",
    snippet: "For God so loved the world, that he gave his only begotten Son…",
    text: "For God so loved the world, that he gave his only begotten Son, that whosoever believeth in him should not perish, but have everlasting life.",
    latency: "0.3s",
  },
  {
    ref: "PSALM 23:1",
    translation: "KJV",
    snippet: "The LORD is my shepherd; I shall not want.",
    text: "The LORD is my shepherd; I shall not want. He maketh me to lie down in green pastures: he leadeth me beside the still waters.",
    latency: "0.2s",
  },
  {
    ref: "GENESIS 1:1",
    translation: "KJV",
    snippet: "In the beginning God created the heaven and the earth.",
    text: "In the beginning God created the heaven and the earth. And the earth was without form, and void; and darkness was upon the face of the deep.",
    latency: "0.3s",
  },
  {
    ref: "JUAN 3:16",
    translation: "NTBT",
    snippet: "Porque de tal manera amó Dios al mundo…",
    text: "Porque de tal manera amó Dios al mundo, que dio a su Hijo unigénito, para que todo aquel que cree en él no se pierda, sino que tenga vida eterna.",
    latency: "0.3s",
  },
];

const WAVE_HEIGHTS = [
  22, 42, 30, 68, 52, 92, 64, 40, 84, 98, 58, 76, 36, 88, 60, 44, 72, 30, 50,
  24, 38, 18,
];

export function HeroSection() {
  const [activeIdx, setActiveIdx] = useState(0);
  const [demoOpen, setDemoOpen] = useState(false);
  const active = SHOWCASE_VERSES[activeIdx];

  useEffect(() => {
    if (!demoOpen) return;
    const prev = document.body.style.overflow;
    document.body.style.overflow = "hidden";
    const onKey = (e: KeyboardEvent) => {
      if (e.key === "Escape") setDemoOpen(false);
    };
    window.addEventListener("keydown", onKey);
    return () => {
      document.body.style.overflow = prev;
      window.removeEventListener("keydown", onKey);
    };
  }, [demoOpen]);

  return (
    <section
      id="top"
      aria-label="Lifestone introduction"
      className="relative overflow-hidden pt-10 pb-16 sm:pt-14 sm:pb-24 lg:pt-16 lg:pb-28"
    >
      {/* Ambient sanctuary radial glow */}
      <div
        aria-hidden
        className="pointer-events-none absolute inset-x-0 -top-28 mx-auto h-[580px] w-full max-w-[1440px]"
        style={{
          background:
            "radial-gradient(48% 48% at 28% 18%, rgba(25, 215, 255, 0.14) 0%, transparent 70%), radial-gradient(42% 46% at 74% 24%, rgba(244, 201, 93, 0.08) 0%, transparent 70%)",
        }}
      />

      <Container as="div" className="relative flex flex-col items-center text-center">
        {/* Live version pill (keep NEW IN vX.Y.Z marker for release automation) */}
        <a
          href="#features"
          className="mb-6 inline-flex max-w-full items-center gap-2 rounded-full border border-white/12 bg-white/[0.04] px-4 py-1.5 text-[12px] font-medium text-foreground/85 shadow-sm backdrop-blur-md transition-colors hover:border-accent-cyan/40 hover:text-foreground sm:text-[13px]"
        >
          <span className="h-1.5 w-1.5 shrink-0 rounded-full bg-accent-cyan shadow-[0_0_8px_#19D7FF]" />
          <span className="truncate">
            NEW IN v1.3.10: Full macOS Parity (.dmg) · 438 World Bibles · Audio Mode · Smart Updates
          </span>
        </a>

        {/* Editorial Headline */}
        <h1 className="max-w-[920px] text-balance text-[42px] font-medium leading-[1.04] tracking-[-0.04em] text-foreground sm:text-[60px] md:text-[72px] lg:text-[82px]">
          The Word, Projected the Moment It&apos;s Spoken.
        </h1>

        <p className="mt-5 max-w-[660px] text-pretty text-[16px] leading-[1.6] text-muted-foreground sm:text-[18px] md:text-[20px]">
          Offline voice-to-Scripture detection, 438 regional Bibles, and
          zero-latency projection built for worship sanctuaries — free &amp; MIT
          open source forever.
        </p>

        {/* Dual Primary CTAs */}
        <div className="mt-8 flex flex-wrap items-center justify-center gap-3.5">
          <DownloadButton
            size="lg"
            className="h-12 rounded-xl bg-gradient-to-b from-[#F7FAFF] to-[#D8F3FF] px-6 text-[15px] font-semibold text-[#06101E] shadow-[0_0_32px_rgba(25,215,255,0.32)] hover:brightness-105 sm:h-[52px] sm:px-7 sm:text-[16px]"
          />
          <button
            type="button"
            onClick={() => setDemoOpen(true)}
            className="inline-flex h-12 cursor-pointer items-center justify-center gap-2.5 rounded-xl border border-white/14 bg-white/[0.05] px-6 text-[15px] font-medium text-foreground backdrop-blur-md transition-all hover:border-white/25 hover:bg-white/[0.1] sm:h-[52px] sm:px-7 sm:text-[16px]"
          >
            <IconPlayerPlay size={16} className="fill-current" aria-hidden />
            <span>Watch Live Demo</span>
          </button>
        </div>

        <p className="mt-4 text-[13px] text-subtle-foreground">
          Windows (Standard ~317 MB &amp; Lite ~47 MB) · macOS (Apple Silicon .dmg) · Linux · No account required
        </p>

        {/* Floating Live Sanctuary App Showcase Frame */}
        <div id="demo" className="relative mt-12 w-full max-w-[1080px] sm:mt-16">
          {/* Twin cyan + sanctuary gold backlight */}
          <div
            aria-hidden
            className="pointer-events-none absolute -inset-x-6 -top-8 -bottom-10 rounded-[36px] blur-3xl"
            style={{
              background:
                "radial-gradient(45% 60% at 22% 48%, rgba(25, 215, 255, 0.24) 0%, transparent 70%), radial-gradient(45% 60% at 78% 55%, rgba(244, 201, 93, 0.22) 0%, transparent 70%)",
            }}
          />

          <div className="glass-card-strong relative overflow-hidden rounded-2xl border border-white/14 text-left sm:rounded-[22px]">
            {/* Window Chrome */}
            <div className="flex h-10 items-center justify-between border-b border-white/10 bg-white/[0.025] px-4">
              <div className="flex items-center gap-1.5">
                <span className="size-2.5 rounded-full bg-rose-400/75" />
                <span className="size-2.5 rounded-full bg-amber-300/75" />
                <span className="size-2.5 rounded-full bg-emerald-400/75" />
              </div>
              <span className="text-[11px] font-medium tracking-wide text-subtle-foreground">
                Lifestone Studio · Offline Sanctuary Console
              </span>
              <button
                type="button"
                onClick={() => setDemoOpen(true)}
                className="inline-flex cursor-pointer items-center gap-1 rounded-md px-2 py-0.5 text-[11px] font-medium text-accent-cyan transition-colors hover:bg-accent-cyan/10"
              >
                <IconPlayerPlay size={11} className="fill-current" aria-hidden />
                <span className="hidden sm:inline">Play video</span>
              </button>
            </div>

            {/* App Toolbar */}
            <div className="flex flex-wrap items-center justify-between gap-2 border-b border-white/[0.07] bg-[#081324]/80 px-4 py-2.5">
              <div className="flex items-center gap-2.5">
                {/* eslint-disable-next-line @next/next/no-img-element */}
                <img
                  src="/brand/lifestone-logo.png"
                  alt=""
                  aria-hidden
                  className="size-5 object-contain"
                />
                <span className="text-xs font-semibold text-foreground">
                  Lifestone
                </span>
                <span className="hidden rounded-md border border-emerald-400/25 bg-emerald-400/10 px-2 py-0.5 text-[10px] font-medium text-emerald-300 sm:inline-flex">
                  World · 438 Packs
                </span>
                <span className="hidden rounded-md border border-accent-cyan/25 bg-accent-cyan/10 px-2 py-0.5 text-[10px] font-medium text-accent-cyan md:inline-flex">
                  Audio Mode
                </span>
              </div>

              <div className="flex items-center gap-2">
                <span className="inline-flex items-center gap-1.5 rounded-full border border-emerald-400/30 bg-emerald-500/15 px-2.5 py-0.5 font-mono text-[10px] font-semibold tracking-wider text-emerald-300">
                  <span className="size-1.5 rounded-full bg-emerald-400 animate-pulse" />
                  PROJECTION ACTIVE · HDMI 1
                </span>
              </div>
            </div>

            {/* 3-Column Studio Body */}
            <div className="grid grid-cols-1 gap-3.5 p-3.5 sm:p-4 lg:grid-cols-[240px_minmax(0,1fr)_210px]">
              {/* Left: Voice Recognition + Clickable Detections */}
              <div className="flex flex-col gap-3 rounded-xl border border-white/[0.07] bg-[#060F1D]/80 p-3">
                <div className="flex items-center justify-between text-[11px] font-medium text-muted-foreground">
                  <span>Voice Recognition</span>
                  <span className="font-mono text-[10px] text-accent-cyan">
                    {active.latency}
                  </span>
                </div>

                {/* Animated Waveform */}
                <div
                  aria-hidden
                  className="flex h-12 items-center justify-between gap-[3px] rounded-lg border border-accent-cyan/15 bg-accent-cyan/[0.04] px-2.5"
                >
                  {WAVE_HEIGHTS.map((h, i) => (
                    <span
                      key={i}
                      className="sanctuary-wave-bar w-[3px] rounded-full bg-gradient-to-t from-[#1677FF] to-[#19D7FF]"
                      style={{
                        height: `${h}%`,
                        animationDelay: `${(i * 95) % 1400}ms`,
                      }}
                    />
                  ))}
                </div>

                <div className="flex items-center gap-1.5 text-[11px] text-accent-cyan">
                  <IconMicrophone size={13} aria-hidden />
                  <span>Listening offline (Whisper)…</span>
                </div>

                <div className="border-t border-white/[0.07] pt-2.5">
                  <p className="mb-2 text-[10px] font-semibold uppercase tracking-wider text-subtle-foreground">
                    Recent Detections — Click to preview
                  </p>
                  <div className="flex flex-col gap-1.5">
                    {SHOWCASE_VERSES.map((v, i) => {
                      const isActive = i === activeIdx;
                      return (
                        <button
                          key={v.ref}
                          type="button"
                          onClick={() => setActiveIdx(i)}
                          className={cn(
                            "w-full cursor-pointer rounded-lg border px-2.5 py-2 text-left transition-all",
                            isActive
                              ? "border-accent-cyan/40 bg-accent-cyan/10"
                              : "border-transparent bg-white/[0.02] hover:border-white/10 hover:bg-white/[0.04]"
                          )}
                        >
                          <div className="flex items-center justify-between gap-2">
                            <span className="text-[11px] font-semibold text-foreground">
                              {v.ref}
                            </span>
                            <span className="font-mono text-[9px] text-subtle-foreground">
                              {v.translation}
                            </span>
                          </div>
                          <p className="mt-0.5 line-clamp-1 text-[10px] text-muted-foreground">
                            {v.snippet}
                          </p>
                        </button>
                      );
                    })}
                  </div>
                </div>
              </div>

              {/* Center: Live Golden Sanctuary Verse Canvas */}
              <div
                className="relative flex min-h-[260px] flex-col items-center justify-center overflow-hidden rounded-xl border border-accent-gold/20 px-6 py-10 text-center sm:min-h-[340px] sm:px-10"
                style={{
                  background:
                    "radial-gradient(75% 75% at 50% 35%, rgba(212, 162, 68, 0.34) 0%, rgba(102, 72, 26, 0.28) 42%, rgba(10, 14, 22, 0.96) 100%)",
                }}
              >
                <div
                  aria-hidden
                  className="pointer-events-none absolute inset-0 opacity-30"
                  style={{
                    background:
                      "radial-gradient(circle at 20% 80%, rgba(244, 201, 93, 0.25), transparent 45%), radial-gradient(circle at 82% 22%, rgba(25, 215, 255, 0.14), transparent 40%)",
                  }}
                />
                <span className="relative font-mono text-[11px] font-semibold tracking-[0.2em] text-accent-gold sm:text-xs">
                  {active.ref} ({active.translation})
                </span>
                <p className="relative mt-4 max-w-[540px] text-balance text-[20px] font-medium leading-[1.38] tracking-[-0.015em] text-[#FFFDF7] drop-shadow-[0_2px_16px_rgba(0,0,0,0.65)] sm:text-[26px] md:text-[29px]">
                  {active.text}
                </p>
                <span className="relative mt-6 rounded-full border border-white/10 bg-black/35 px-3 py-1 text-[10px] text-white/60 backdrop-blur-sm">
                  Motion Video Theme · Dimmed for clean Scripture overlay
                </span>
              </div>

              {/* Right: Output Controls + Live Sanctuary PiP */}
              <div className="hidden flex-col justify-between gap-3 rounded-xl border border-white/[0.07] bg-[#060F1D]/80 p-3 lg:flex">
                <div className="space-y-3">
                  <div className="text-[11px] font-medium text-muted-foreground">
                    Projection Output
                  </div>
                  <div className="space-y-2 rounded-lg border border-white/[0.07] bg-white/[0.02] p-2.5 text-[11px]">
                    <div className="flex items-center justify-between text-foreground/90">
                      <span className="inline-flex items-center gap-1.5">
                        <IconCast size={13} className="text-emerald-400" aria-hidden />
                        HDMI 1 (1080p)
                      </span>
                      <span className="text-[10px] text-emerald-400">Live</span>
                    </div>
                    <div className="flex items-center justify-between text-muted-foreground">
                      <span>NDI Alpha Feed</span>
                      <span className="text-[10px] text-accent-cyan">Ready</span>
                    </div>
                    <div className="flex items-center justify-between text-muted-foreground">
                      <span className="inline-flex items-center gap-1.5">
                        <IconVolume size={13} aria-hidden />
                        Audio Routing
                      </span>
                      <span className="text-[10px]">HDMI</span>
                    </div>
                    <div className="flex items-center justify-between text-muted-foreground">
                      <span className="inline-flex items-center gap-1.5">
                        <IconRefresh size={13} aria-hidden />
                        eBible Sync
                      </span>
                      <span className="text-[10px] text-emerald-300">Monthly</span>
                    </div>
                  </div>
                </div>

                {/* Mini Live Sanctuary Projection Preview */}
                <div className="overflow-hidden rounded-xl border border-white/15 bg-[#050A12] shadow-lg">
                  <div className="flex items-center gap-1.5 border-b border-white/10 bg-black/60 px-2.5 py-1.5">
                    <span className="size-1.5 rounded-full bg-rose-500 animate-pulse" />
                    <span className="font-mono text-[8.5px] font-semibold tracking-wider text-white/80">
                      LIVE SANCTUARY
                    </span>
                  </div>
                  <div
                    className="flex flex-col items-center justify-center px-3 py-5 text-center"
                    style={{
                      background:
                        "radial-gradient(80% 70% at 50% 40%, rgba(212, 162, 68, 0.35), rgba(6, 10, 18, 0.96) 90%)",
                    }}
                  >
                    <span className="font-mono text-[7.5px] tracking-widest text-accent-gold">
                      {active.ref}
                    </span>
                    <p className="mt-1 line-clamp-3 text-[8.5px] leading-snug text-white/90">
                      {active.text}
                    </p>
                  </div>
                  <div className="h-3 bg-gradient-to-t from-black to-transparent" />
                </div>
              </div>
            </div>
          </div>
        </div>
      </Container>

      {/* Live Demo Video Lightbox Modal */}
      {demoOpen &&
        typeof document !== "undefined" &&
        createPortal(
          <div
            role="dialog"
            aria-modal="true"
            aria-label="Lifestone live demo video"
            data-lenis-prevent
            onClick={() => setDemoOpen(false)}
            className="fixed inset-0 z-[110] flex items-center justify-center bg-[#030710]/90 p-4 backdrop-blur-xl sm:p-8"
          >
            <div
              onClick={(e) => e.stopPropagation()}
              className="relative w-full max-w-5xl overflow-hidden rounded-2xl border border-white/15 bg-[#07111F] shadow-2xl"
            >
              <div className="flex items-center justify-between border-b border-white/10 bg-white/[0.03] px-4 py-2.5">
                <span className="font-mono text-xs text-muted-foreground">
                  Lifestone Studio · HDMI / NDI / OBS / vMix Demo
                </span>
                <button
                  type="button"
                  onClick={() => setDemoOpen(false)}
                  aria-label="Close demo video"
                  className="inline-flex size-8 cursor-pointer items-center justify-center rounded-lg text-muted-foreground transition-colors hover:bg-white/10 hover:text-foreground"
                >
                  <IconX size={18} />
                </button>
              </div>
              <div className="aspect-video w-full bg-black">
                <video
                  src="/demo-video.mp4"
                  autoPlay
                  loop
                  muted
                  playsInline
                  controls
                  className="h-full w-full object-contain"
                />
              </div>
            </div>
          </div>,
          document.body
        )}
    </section>
  );
}
