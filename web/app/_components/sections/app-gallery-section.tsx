"use client";

import { useCallback, useEffect, useRef, useState } from "react";
import { createPortal } from "react-dom";
import {
  IconCards,
  IconChevronLeft,
  IconChevronRight,
  IconLayoutColumns,
  IconMaximize,
  IconPlayerPause,
  IconPlayerPlay,
  IconX,
  IconZoomIn,
  IconZoomOut,
} from "@tabler/icons-react";
import { Container } from "../ui/container";
import { Reveal } from "../ui/reveal";
import { cn } from "../../_lib/utils";

interface GalleryItem {
  id: string;
  src: string;
  alt: string;
  badge: string;
  badgeTone: "emerald" | "cyan" | "gold" | "blue";
  title: string;
  caption: string;
}

const GALLERY_ITEMS: readonly GalleryItem[] = [
  {
    id: "world-mode",
    src: "/gallery/world-mode.png",
    alt: "Lifestone World Mode showing 272 languages, country shortcuts, and 438 offline Bible packs",
    badge: "World Mode",
    badgeTone: "emerald",
    title: "438 Offline Regional Bible Packs",
    caption:
      "Pick a language or country shortcut across 272 languages, unwrap a verified SQLite pack once onto your PC, and project 100% offline — zero API key required.",
  },
  {
    id: "audio-stream",
    src: "/gallery/audio-mode-stream.png",
    alt: "Lifestone Audio Mode streaming chapter narration with synchronized verse highlights and HDMI routing",
    badge: "Audio Mode",
    badgeTone: "cyan",
    title: "Synchronized Audio & HDMI Output",
    caption:
      "Stream verse-timed Scripture across 147+ languages with Override Live Screen, Send to Live & NDI, playback speed control, and direct HDMI TV/projector audio routing.",
  },
  {
    id: "hymnal-worship",
    src: "/gallery/hymnal-worship.png",
    alt: "Lifestone Hymnal and Worship console with searchable classic hymns and custom song import",
    badge: "Hymnal",
    badgeTone: "gold",
    title: "Hymnal & Worship Console",
    caption:
      "Browse and search thousands of built-in classic hymns by title, number, or lyrics — click any stanza to project live, or import your church's own songs.",
  },
  {
    id: "smart-update",
    src: "/gallery/smart-update.png",
    alt: "Lifestone Smart In-App Update downloading a 24 MB delta package in the background while saving 293 MB",
    badge: "Smart Update",
    badgeTone: "emerald",
    title: "Background ~24 MB Delta Updates",
    caption:
      "Keep projecting while Lifestone pulls a lightweight update (~24 MB Standard, ~19 MB Lite), preserving your vaulted AI models, Bible database, themes, and saved sessions.",
  },
  {
    id: "audio-setup",
    src: "/gallery/audio-mode-setup.png",
    alt: "Lifestone Audio Mode consent gate reminding the operator that Audio Mode uses internet while normal mode stays offline",
    badge: "Audio Setup",
    badgeTone: "blue",
    title: "Clear One-Click Audio Consent Gate",
    caption:
      "Transparent internet reminder and direct jump to approve the built-in Faith Comes By Hearing / Bible Brain access while keeping default Lifestone completely offline.",
  },
  {
    id: "audio-apikey",
    src: "/gallery/audio-mode-apikey.png",
    alt: "Lifestone Settings API Keys screen with protected masked built-in Audio Bible key and Allow Key button",
    badge: "Settings",
    badgeTone: "cyan",
    title: "Protected Built-in API Key",
    caption:
      "The bundled Audio Bible key stays strictly masked behind dots — press Allow Key once to enable streaming, or enter your own optional Bible Brain override.",
  },
];

const BADGE_STYLES: Record<GalleryItem["badgeTone"], string> = {
  emerald: "border-emerald-400/35 bg-emerald-500/15 text-emerald-300",
  cyan: "border-accent-cyan/35 bg-accent-cyan/15 text-accent-cyan",
  gold: "border-accent-gold/35 bg-accent-gold/15 text-accent-gold",
  blue: "border-blue-400/35 bg-blue-500/15 text-blue-300",
};

function circularDiff(index: number, active: number, length: number): number {
  let diff = index - active;
  if (diff > length / 2) diff -= length;
  if (diff < -length / 2) diff += length;
  return diff;
}

export function AppGallerySection() {
  const [activeIdx, setActiveIdx] = useState(0);
  const [viewMode, setViewMode] = useState<"fan" | "strip">("fan");
  const [autoRoll, setAutoRoll] = useState(true);
  const [isPaused, setIsPaused] = useState(false);
  const [lightboxOpen, setLightboxOpen] = useState(false);
  const [zoomed, setZoomed] = useState(false);
  const stripRef = useRef<HTMLDivElement>(null);

  const count = GALLERY_ITEMS.length;
  const active = GALLERY_ITEMS[activeIdx];

  const goPrev = useCallback(() => {
    setZoomed(false);
    setActiveIdx((i) => (i - 1 + count) % count);
  }, [count]);

  const goNext = useCallback(() => {
    setZoomed(false);
    setActiveIdx((i) => (i + 1) % count);
  }, [count]);

  const openLightbox = useCallback((idx: number) => {
    setActiveIdx(idx);
    setZoomed(false);
    setLightboxOpen(true);
  }, []);

  const closeLightbox = useCallback(() => {
    setLightboxOpen(false);
    setZoomed(false);
  }, []);

  // Gentle auto-roll — pauses on hover, focus, lightbox open, or prefers-reduced-motion
  useEffect(() => {
    if (!autoRoll || isPaused || lightboxOpen) return;
    if (
      typeof window !== "undefined" &&
      window.matchMedia("(prefers-reduced-motion: reduce)").matches
    ) {
      return;
    }
    const timer = window.setInterval(() => {
      setActiveIdx((i) => (i + 1) % count);
    }, 5200);
    return () => window.clearInterval(timer);
  }, [autoRoll, isPaused, lightboxOpen, count]);

  // Smoothly scroll strip to the active card when in rolling filmstrip view
  useEffect(() => {
    const container = stripRef.current;
    if (!container) return;
    if (viewMode !== "strip" && typeof window !== "undefined" && window.innerWidth >= 768) {
      return;
    }
    const card = container.querySelector<HTMLElement>(`[data-gallery-card="${activeIdx}"]`);
    if (!card) return;
    const targetLeft = card.offsetLeft - (container.clientWidth - card.clientWidth) / 2;
    container.scrollTo({ left: Math.max(0, targetLeft), behavior: "smooth" });
  }, [activeIdx, viewMode]);

  // Lightbox keyboard shortcuts & scroll lock
  useEffect(() => {
    if (!lightboxOpen) return;
    const prevOverflow = document.body.style.overflow;
    document.body.style.overflow = "hidden";
    const onKey = (e: KeyboardEvent) => {
      if (e.key === "Escape") closeLightbox();
      else if (e.key === "ArrowLeft") goPrev();
      else if (e.key === "ArrowRight") goNext();
    };
    window.addEventListener("keydown", onKey);
    return () => {
      document.body.style.overflow = prevOverflow;
      window.removeEventListener("keydown", onKey);
    };
  }, [lightboxOpen, closeLightbox, goPrev, goNext]);

  return (
    <section
      id="gallery"
      aria-labelledby="gallery-heading"
      className="relative overflow-hidden py-20 lg:py-28"
    >
      {/* Subtle ambient glow behind fanned showcase */}
      <div
        aria-hidden
        className="pointer-events-none absolute inset-x-0 top-1/2 mx-auto h-[420px] w-full max-w-[1100px] -translate-y-1/2 rounded-full blur-3xl"
        style={{
          background:
            "radial-gradient(50% 60% at 35% 50%, rgba(25, 215, 255, 0.11) 0%, transparent 70%), radial-gradient(50% 60% at 68% 50%, rgba(244, 201, 93, 0.09) 0%, transparent 70%)",
        }}
      />

      <Container className="relative flex flex-col gap-10">
        {/* Heading + View Mode Controls */}
        <Reveal className="flex flex-col items-center justify-between gap-6 text-center md:flex-row md:items-end md:text-left">
          <div className="max-w-[620px]">
            <p className="text-[12px] font-semibold uppercase tracking-[0.22em] text-accent-gold">
              Inside Lifestone
            </p>
            <h2
              id="gallery-heading"
              className="mt-2.5 text-balance text-[34px] font-medium leading-[1.08] tracking-[-0.035em] text-foreground sm:text-[46px] lg:text-[52px]"
            >
              Real screens from the booth.
            </h2>
            <p className="mt-3 text-[15.5px] leading-relaxed text-muted-foreground sm:text-[17px]">
              Fan through the deck, roll across the filmstrip, or click any screen to
              inspect it full size.
            </p>
          </div>

          <div className="flex flex-wrap items-center justify-center gap-2">
            {/* Desktop Fanned / Rolling toggle */}
            <div
              role="group"
              aria-label="Gallery layout"
              className="hidden items-center rounded-xl border border-white/12 bg-white/[0.04] p-1 backdrop-blur-md md:inline-flex"
            >
              <button
                type="button"
                aria-pressed={viewMode === "fan"}
                onClick={() => setViewMode("fan")}
                className={cn(
                  "inline-flex cursor-pointer items-center gap-1.5 rounded-lg px-3 py-1.5 text-[12.5px] font-medium transition-colors",
                  viewMode === "fan"
                    ? "bg-[#F7FAFF] text-[#07111F] shadow-sm"
                    : "text-muted-foreground hover:text-foreground"
                )}
              >
                <IconCards size={15} aria-hidden />
                <span>Fanned</span>
              </button>
              <button
                type="button"
                aria-pressed={viewMode === "strip"}
                onClick={() => setViewMode("strip")}
                className={cn(
                  "inline-flex cursor-pointer items-center gap-1.5 rounded-lg px-3 py-1.5 text-[12.5px] font-medium transition-colors",
                  viewMode === "strip"
                    ? "bg-[#F7FAFF] text-[#07111F] shadow-sm"
                    : "text-muted-foreground hover:text-foreground"
                )}
              >
                <IconLayoutColumns size={15} aria-hidden />
                <span>Rolling</span>
              </button>
            </div>

            {/* Auto-roll Play / Pause */}
            <button
              type="button"
              aria-pressed={autoRoll}
              onClick={() => setAutoRoll((v) => !v)}
              className="inline-flex h-[38px] cursor-pointer items-center gap-1.5 rounded-xl border border-white/12 bg-white/[0.04] px-3.5 text-[12.5px] font-medium text-foreground/90 backdrop-blur-md transition-colors hover:border-white/25 hover:bg-white/[0.08]"
            >
              {autoRoll ? (
                <>
                  <IconPlayerPause size={14} aria-hidden />
                  <span>Pause roll</span>
                </>
              ) : (
                <>
                  <IconPlayerPlay size={14} aria-hidden />
                  <span>Auto-roll</span>
                </>
              )}
            </button>
          </div>
        </Reveal>

        {/* Interactive Stage */}
        <div
          onMouseEnter={() => setIsPaused(true)}
          onMouseLeave={() => setIsPaused(false)}
          onFocusCapture={() => setIsPaused(true)}
          onBlurCapture={() => setIsPaused(false)}
          className="relative"
        >
          {/* FANNED 3D DECK (tablet/desktop when viewMode === "fan") */}
          {viewMode === "fan" && (
            <div
              className="relative hidden h-[400px] w-full items-center justify-center md:flex lg:h-[460px]"
              style={{ perspective: "1600px" }}
            >
              {GALLERY_ITEMS.map((item, i) => {
                const diff = circularDiff(i, activeIdx, count);
                const abs = Math.abs(diff);
                const isActive = diff === 0;
                const translateX = diff * 215;
                const translateY = abs === 0 ? 0 : abs === 1 ? 22 : abs === 2 ? 48 : 70;
                const rotateZ = diff * 6.5;
                const rotateY = diff * -9;
                const scale = abs === 0 ? 1 : abs === 1 ? 0.84 : abs === 2 ? 0.7 : 0.58;
                const opacity = abs === 0 ? 1 : abs === 1 ? 0.78 : abs === 2 ? 0.42 : 0;
                const zIndex = 30 - abs * 6;

                return (
                  <button
                    key={item.id}
                    type="button"
                    aria-label={
                      isActive
                        ? `Open full-size view of ${item.title}`
                        : `Bring ${item.title} to front`
                    }
                    tabIndex={abs <= 2 ? 0 : -1}
                    onClick={() => {
                      if (isActive) openLightbox(i);
                      else setActiveIdx(i);
                    }}
                    style={{
                      transform: `translate3d(${translateX}px, ${translateY}px, 0) rotateY(${rotateY}deg) rotateZ(${rotateZ}deg) scale(${scale})`,
                      opacity,
                      zIndex,
                      transition:
                        "transform 580ms cubic-bezier(0.22, 1, 0.36, 1), opacity 420ms ease, box-shadow 420ms ease, border-color 300ms ease",
                    }}
                    className={cn(
                      "group absolute aspect-[16/9] w-[min(68vw,690px)] cursor-pointer overflow-hidden rounded-2xl border bg-[#060D18] text-left focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-accent-cyan",
                      abs > 2 && "pointer-events-none",
                      isActive
                        ? "border-accent-cyan/50 shadow-[0_32px_90px_-24px_rgba(0,0,0,0.95),0_0_50px_-16px_rgba(25,215,255,0.42)]"
                        : "border-white/14 shadow-[0_24px_60px_-24px_rgba(0,0,0,0.85)] hover:border-white/30"
                    )}
                  >
                    {/* eslint-disable-next-line @next/next/no-img-element */}
                    <img
                      src={item.src}
                      alt={item.alt}
                      loading={abs <= 1 ? "eager" : "lazy"}
                      className={cn(
                        "h-full w-full object-cover object-center transition-transform duration-500",
                        isActive ? "group-hover:scale-[1.015]" : "brightness-[0.82] group-hover:brightness-95"
                      )}
                    />
                    <div className="pointer-events-none absolute inset-x-0 bottom-0 flex items-end justify-between gap-3 bg-gradient-to-t from-[#040912]/92 via-[#040912]/50 to-transparent px-4 pt-12 pb-3.5">
                      <div className="min-w-0">
                        <span
                          className={cn(
                            "inline-flex rounded-full border px-2 py-0.5 text-[10px] font-semibold uppercase tracking-wider",
                            BADGE_STYLES[item.badgeTone]
                          )}
                        >
                          {item.badge}
                        </span>
                        <p className="mt-1 truncate text-sm font-medium text-foreground">
                          {item.title}
                        </p>
                      </div>
                      {isActive && (
                        <span className="inline-flex shrink-0 items-center gap-1.5 rounded-full border border-white/20 bg-black/55 px-3 py-1 text-[11px] font-medium text-white backdrop-blur-md transition-colors group-hover:border-accent-cyan/60 group-hover:text-accent-cyan">
                          <IconMaximize size={13} aria-hidden />
                          <span>Click to view</span>
                        </span>
                      )}
                    </div>
                  </button>
                );
              })}

              {/* Left / Right Fan Arrows */}
              <button
                type="button"
                onClick={goPrev}
                aria-label="Previous screenshot"
                className="absolute left-1 z-40 inline-flex size-11 cursor-pointer items-center justify-center rounded-full border border-white/15 bg-[#07111F]/80 text-foreground shadow-lg backdrop-blur-xl transition-all hover:scale-105 hover:border-accent-cyan/50 hover:text-accent-cyan lg:left-4"
              >
                <IconChevronLeft size={20} />
              </button>
              <button
                type="button"
                onClick={goNext}
                aria-label="Next screenshot"
                className="absolute right-1 z-40 inline-flex size-11 cursor-pointer items-center justify-center rounded-full border border-white/15 bg-[#07111F]/80 text-foreground shadow-lg backdrop-blur-xl transition-all hover:scale-105 hover:border-accent-cyan/50 hover:text-accent-cyan lg:right-4"
              >
                <IconChevronRight size={20} />
              </button>
            </div>
          )}

          {/* ROLLING FILMSTRIP (always on mobile < md, or desktop when viewMode === "strip") */}
          <div className={cn(viewMode === "fan" ? "md:hidden" : "block")}>
            <div className="relative">
              <div
                ref={stripRef}
                data-lenis-prevent
                className="gallery-scrollbar-none flex snap-x snap-mandatory gap-4 overflow-x-auto pb-2"
              >
                {GALLERY_ITEMS.map((item, i) => {
                  const isActive = i === activeIdx;
                  return (
                    <button
                      key={item.id}
                      type="button"
                      data-gallery-card={i}
                      onClick={() => openLightbox(i)}
                      className={cn(
                        "group relative aspect-[16/9] w-[86vw] max-w-[560px] shrink-0 cursor-pointer snap-center overflow-hidden rounded-2xl border bg-[#060D18] text-left transition-all focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-accent-cyan sm:w-[70vw] md:w-[540px]",
                        isActive
                          ? "border-accent-cyan/50 shadow-[0_20px_50px_-20px_rgba(25,215,255,0.3)]"
                          : "border-white/12 opacity-85 hover:border-white/28 hover:opacity-100"
                      )}
                    >
                      {/* eslint-disable-next-line @next/next/no-img-element */}
                      <img
                        src={item.src}
                        alt={item.alt}
                        loading={i <= 2 ? "eager" : "lazy"}
                        className="h-full w-full object-cover object-center transition-transform duration-500 group-hover:scale-[1.02]"
                      />
                      <div className="pointer-events-none absolute inset-x-0 bottom-0 flex items-end justify-between gap-3 bg-gradient-to-t from-[#040912]/92 via-[#040912]/45 to-transparent px-4 pt-10 pb-3">
                        <div className="min-w-0">
                          <span
                            className={cn(
                              "inline-flex rounded-full border px-2 py-0.5 text-[10px] font-semibold uppercase tracking-wider",
                              BADGE_STYLES[item.badgeTone]
                            )}
                          >
                            {item.badge}
                          </span>
                          <p className="mt-1 truncate text-sm font-medium text-foreground">
                            {item.title}
                          </p>
                        </div>
                        <span className="inline-flex size-8 shrink-0 items-center justify-center rounded-full border border-white/20 bg-black/55 text-white backdrop-blur-md group-hover:border-accent-cyan/60 group-hover:text-accent-cyan">
                          <IconMaximize size={14} aria-hidden />
                        </span>
                      </div>
                    </button>
                  );
                })}
              </div>
            </div>
          </div>

          {/* Active Caption Bar + Dots + Controls */}
          <div className="glass-card mx-auto mt-6 flex max-w-[820px] flex-col items-start justify-between gap-4 rounded-2xl px-5 py-4 sm:flex-row sm:items-center sm:px-6">
            <div className="min-w-0 flex-1">
              <div className="flex flex-wrap items-center gap-2">
                <span
                  className={cn(
                    "inline-flex rounded-full border px-2 py-0.5 text-[10px] font-semibold uppercase tracking-wider",
                    BADGE_STYLES[active.badgeTone]
                  )}
                >
                  {active.badge}
                </span>
                <span className="font-mono text-[11px] text-subtle-foreground">
                  {activeIdx + 1} / {count}
                </span>
              </div>
              <h3 className="mt-1.5 text-[16px] font-medium text-foreground">
                {active.title}
              </h3>
              <p className="mt-1 text-[13.5px] leading-relaxed text-muted-foreground">
                {active.caption}
              </p>
            </div>

            <div className="flex shrink-0 items-center gap-2 self-end sm:self-center">
              <button
                type="button"
                onClick={goPrev}
                aria-label="Previous screen"
                className="inline-flex size-9 cursor-pointer items-center justify-center rounded-xl border border-white/12 bg-white/[0.04] text-foreground transition-colors hover:bg-white/10"
              >
                <IconChevronLeft size={16} />
              </button>
              <button
                type="button"
                onClick={goNext}
                aria-label="Next screen"
                className="inline-flex size-9 cursor-pointer items-center justify-center rounded-xl border border-white/12 bg-white/[0.04] text-foreground transition-colors hover:bg-white/10"
              >
                <IconChevronRight size={16} />
              </button>
              <button
                type="button"
                onClick={() => openLightbox(activeIdx)}
                className="inline-flex h-9 cursor-pointer items-center gap-1.5 rounded-xl border border-accent-cyan/40 bg-accent-cyan/12 px-3 text-[12.5px] font-medium text-accent-cyan transition-colors hover:bg-accent-cyan/20"
              >
                <IconMaximize size={14} aria-hidden />
                <span>Inspect</span>
              </button>
            </div>
          </div>

          {/* Thumbnail / Dot Selector */}
          <div
            role="tablist"
            aria-label="Select screenshot"
            className="mt-4 flex items-center justify-center gap-2"
          >
            {GALLERY_ITEMS.map((item, i) => (
              <button
                key={item.id}
                type="button"
                role="tab"
                aria-selected={i === activeIdx}
                aria-label={item.title}
                onClick={() => setActiveIdx(i)}
                className={cn(
                  "h-2 cursor-pointer rounded-full transition-all",
                  i === activeIdx
                    ? "w-7 bg-accent-cyan shadow-[0_0_12px_rgba(25,215,255,0.65)]"
                    : "w-2 bg-white/20 hover:bg-white/40"
                )}
              />
            ))}
          </div>
        </div>
      </Container>

      {/* Full-Screen Cinema Lightbox */}
      {lightboxOpen &&
        typeof document !== "undefined" &&
        createPortal(
          <div
            role="dialog"
            aria-modal="true"
            aria-label={active.title}
            data-lenis-prevent
            onClick={closeLightbox}
            className="fixed inset-0 z-[110] flex flex-col justify-between bg-[#030710]/94 p-3 backdrop-blur-2xl sm:p-5"
          >
            {/* Top Bar */}
            <div
              onClick={(e) => e.stopPropagation()}
              className="mx-auto flex w-full max-w-6xl items-center justify-between gap-3"
            >
              <div className="flex min-w-0 items-center gap-2.5">
                <span
                  className={cn(
                    "inline-flex shrink-0 rounded-full border px-2.5 py-0.5 text-[10.5px] font-semibold uppercase tracking-wider",
                    BADGE_STYLES[active.badgeTone]
                  )}
                >
                  {active.badge}
                </span>
                <span className="truncate text-sm font-medium text-foreground">
                  {active.title}
                </span>
                <span className="shrink-0 font-mono text-xs text-subtle-foreground">
                  {activeIdx + 1} / {count}
                </span>
              </div>

              <div className="flex shrink-0 items-center gap-1.5">
                <button
                  type="button"
                  onClick={() => setZoomed((z) => !z)}
                  aria-label={zoomed ? "Fit screenshot to screen" : "Zoom into screenshot"}
                  className="inline-flex h-9 cursor-pointer items-center gap-1.5 rounded-xl border border-white/14 bg-white/[0.05] px-3 text-xs font-medium text-foreground transition-colors hover:bg-white/12"
                >
                  {zoomed ? <IconZoomOut size={15} /> : <IconZoomIn size={15} />}
                  <span className="hidden sm:inline">{zoomed ? "Fit" : "Zoom"}</span>
                </button>
                <button
                  type="button"
                  onClick={closeLightbox}
                  aria-label="Close full-screen preview"
                  className="inline-flex size-9 cursor-pointer items-center justify-center rounded-xl border border-white/14 bg-white/[0.05] text-foreground transition-colors hover:bg-white/12"
                >
                  <IconX size={18} />
                </button>
              </div>
            </div>

            {/* Main Image Area */}
            <div
              onClick={(e) => e.stopPropagation()}
              className="relative mx-auto my-3 flex min-h-0 w-full max-w-6xl flex-1 items-center justify-center"
            >
              <button
                type="button"
                onClick={goPrev}
                aria-label="Previous screenshot"
                className="absolute left-2 z-20 inline-flex size-10 cursor-pointer items-center justify-center rounded-full border border-white/18 bg-black/65 text-white backdrop-blur-md transition-colors hover:border-accent-cyan/60 hover:text-accent-cyan sm:left-4 sm:size-11"
              >
                <IconChevronLeft size={22} />
              </button>

              <div
                className={cn(
                  "flex max-h-full w-full items-center justify-center rounded-2xl border border-white/12 bg-[#050A12] shadow-2xl",
                  zoomed ? "h-full overflow-auto p-2" : "overflow-hidden"
                )}
              >
                {/* eslint-disable-next-line @next/next/no-img-element */}
                <img
                  src={active.src}
                  alt={active.alt}
                  onClick={() => setZoomed((z) => !z)}
                  className={cn(
                    "select-none transition-all duration-300",
                    zoomed
                      ? "max-w-none cursor-zoom-out w-[145%] h-auto"
                      : "max-h-[70vh] w-auto cursor-zoom-in object-contain"
                  )}
                />
              </div>

              <button
                type="button"
                onClick={goNext}
                aria-label="Next screenshot"
                className="absolute right-2 z-20 inline-flex size-10 cursor-pointer items-center justify-center rounded-full border border-white/18 bg-black/65 text-white backdrop-blur-md transition-colors hover:border-accent-cyan/60 hover:text-accent-cyan sm:right-4 sm:size-11"
              >
                <IconChevronRight size={22} />
              </button>
            </div>

            {/* Bottom Caption + Thumbnails */}
            <div
              onClick={(e) => e.stopPropagation()}
              className="mx-auto flex w-full max-w-6xl flex-col items-center gap-3 text-center"
            >
              <p className="max-w-2xl text-xs leading-relaxed text-muted-foreground sm:text-[13.5px]">
                {active.caption}
              </p>
              <div className="gallery-scrollbar-none flex max-w-full gap-2 overflow-x-auto pb-1">
                {GALLERY_ITEMS.map((item, i) => (
                  <button
                    key={item.id}
                    type="button"
                    onClick={() => {
                      setActiveIdx(i);
                      setZoomed(false);
                    }}
                    aria-label={`View ${item.title}`}
                    className={cn(
                      "aspect-[16/9] w-20 shrink-0 cursor-pointer overflow-hidden rounded-lg border transition-all sm:w-24",
                      i === activeIdx
                        ? "border-accent-cyan ring-2 ring-accent-cyan/40"
                        : "border-white/15 opacity-55 hover:opacity-90"
                    )}
                  >
                    {/* eslint-disable-next-line @next/next/no-img-element */}
                    <img
                      src={item.src}
                      alt=""
                      aria-hidden
                      className="h-full w-full object-cover"
                    />
                  </button>
                ))}
              </div>
            </div>
          </div>,
          document.body
        )}
    </section>
  );
}
