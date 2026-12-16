"use client";

import { useState } from "react";
import Link from "next/link";
import {
  IconArrowRight,
  IconCheck,
  IconGlobe,
  IconMovie,
  IconMusic,
  IconPlayerPause,
  IconPlayerPlay,
  IconRefresh,
  IconSearch,
  IconVolume,
  IconWaveSine,
} from "@tabler/icons-react";
import { Container } from "../ui/container";
import { Reveal } from "../ui/reveal";
import { cn } from "../../_lib/utils";

const VOICE_SAMPLES = [
  {
    spoken: "John 3:16",
    ref: "John 3:16",
    latency: "0.3s",
    text: "For God so loved the world, that he gave his only begotten Son…",
  },
  {
    spoken: "Shepherd psalm",
    ref: "Psalm 23:1",
    latency: "0.2s",
    text: "The LORD is my shepherd; I shall not want.",
  },
  {
    spoken: "In the beginning",
    ref: "Genesis 1:1",
    latency: "0.3s",
    text: "In the beginning God created the heaven and the earth.",
  },
] as const;

const WORLD_LANGUAGES = [
  { label: "Hausa", code: "HAU", region: "Nigeria · Niger", detail: "Full Bible & NT · 100% offline SQLite pack", rtl: false },
  { label: "Igbo", code: "IBO", region: "Nigeria", detail: "Full Bible · Verified SHA-256 pack", rtl: false },
  { label: "Yorùbá", code: "YOR", region: "Nigeria · Benin", detail: "Full Bible · Accent-insensitive search", rtl: false },
  { label: "Swahili", code: "SWH", region: "Kenya · Tanzania", detail: "East Africa · Cleared offline packs", rtl: false },
  { label: "हिन्दी", code: "HIN", region: "India", detail: "Devanagari font bundled offline", rtl: false },
  { label: "العربية", code: "ARB", region: "Middle East · N. Africa", detail: "Full RTL canvas & Scheherazade font", rtl: true },
  { label: "Español", code: "SPA", region: "Latin America · Spain", detail: "7+ packs plus bundled NTBT & SpaRV", rtl: false },
  { label: "Français", code: "FRA", region: "West Africa · Europe", detail: "Plus bundled FreJND 1885 offline", rtl: false },
] as const;

const VIDEO_PRESETS = [
  { id: "cinema", label: "Cinema Dim", overlay: "bg-black/45", blur: "backdrop-blur-[1px]" },
  { id: "blur", label: "Soft Blur", overlay: "bg-black/35", blur: "backdrop-blur-md" },
  { id: "deep", label: "Deep Dim", overlay: "bg-black/68", blur: "backdrop-blur-[2px]" },
] as const;

const BENTO_WAVE = [
  24, 52, 34, 78, 48, 96, 62, 38, 86, 72, 44, 92, 58, 80, 34, 66, 28,
];

const AUDIO_VERSES = [
  "Psalm 23:1 · The LORD is my shepherd…",
  "Psalm 23:2 · He maketh me to lie down…",
  "Psalm 23:3 · He restoreth my soul…",
] as const;

export function FeaturesSection() {
  const [voiceIdx, setVoiceIdx] = useState(0);
  const [langIdx, setLangIdx] = useState(0);
  const [audioPlaying, setAudioPlaying] = useState(false);
  const [audioIdx, setAudioIdx] = useState(0);
  const [videoPreset, setVideoPreset] = useState<(typeof VIDEO_PRESETS)[number]["id"]>("cinema");

  const activeVoice = VOICE_SAMPLES[voiceIdx];
  const activeLang = WORLD_LANGUAGES[langIdx];
  const activePreset = VIDEO_PRESETS.find((p) => p.id === videoPreset) ?? VIDEO_PRESETS[0];

  const handleToggleAudio = () => {
    setAudioPlaying((prev) => {
      if (!prev) setAudioIdx((i) => (i + 1) % AUDIO_VERSES.length);
      return !prev;
    });
  };

  return (
    <section
      id="features"
      aria-labelledby="features-heading"
      className="relative py-20 lg:py-28"
    >
      <Container className="flex flex-col gap-12 lg:gap-14">
        <Reveal className="flex flex-col items-center text-center">
          <p className="text-[12px] font-semibold uppercase tracking-[0.22em] text-accent-cyan">
            Engineered for the <span className="text-accent-gold">Sanctuary</span>
          </p>
          <h2
            id="features-heading"
            className="mt-3 max-w-[780px] text-balance text-[34px] font-medium leading-[1.08] tracking-[-0.035em] text-foreground sm:text-[48px] lg:text-[56px]"
          >
            Everything your media booth needs. Zero subscriptions.
          </h2>
        </Reveal>

        {/* Asymmetric 6-Card Sanctuary Bento Grid */}
        <div className="grid grid-cols-1 gap-4 md:grid-cols-2 lg:grid-cols-4 lg:gap-5">
          {/* Card 1 (wide): Offline Voice AI */}
          <Reveal className="md:col-span-2">
            <div className="glass-card group flex h-full flex-col justify-between gap-5 rounded-2xl p-6 transition-colors hover:border-accent-cyan/30 sm:p-7">
              <div className="flex items-center justify-between gap-3">
                <div className="flex items-center gap-2.5">
                  <IconWaveSine size={20} className="text-accent-cyan" aria-hidden />
                  <h3 className="text-[17px] font-medium tracking-[-0.01em] text-foreground">
                    Offline Voice AI
                  </h3>
                </div>
                <span className="rounded-md border border-accent-cyan/35 bg-accent-cyan/10 px-2 py-0.5 font-mono text-[11px] font-semibold text-accent-cyan">
                  {activeVoice.latency}
                </span>
              </div>

              <div className="grid grid-cols-1 items-center gap-4 sm:grid-cols-[160px_minmax(0,1fr)]">
                <div
                  aria-hidden
                  className="flex h-20 items-center justify-center gap-[3.5px] rounded-xl border border-white/[0.06] bg-white/[0.02] px-3"
                >
                  {BENTO_WAVE.map((h, i) => (
                    <span
                      key={i}
                      className="sanctuary-wave-bar w-[3px] rounded-full bg-gradient-to-t from-[#1677FF] to-[#19D7FF]"
                      style={{
                        height: `${h}%`,
                        animationDelay: `${(i * 110 + voiceIdx * 180) % 1500}ms`,
                      }}
                    />
                  ))}
                </div>

                <div className="rounded-xl border border-white/10 bg-[#071324]/85 p-3.5">
                  <p className="text-[11px] text-subtle-foreground">
                    Auto-detecting spoken Scripture…
                  </p>
                  <p className="mt-1.5 text-[13px] font-semibold text-foreground">
                    {activeVoice.ref}{" "}
                    <span className="font-normal text-accent-cyan">
                      · Detected in {activeVoice.latency}
                    </span>
                  </p>
                  <p className="mt-1 text-[12.5px] leading-relaxed text-muted-foreground">
                    {activeVoice.text}
                  </p>
                </div>
              </div>

              <div className="flex flex-wrap items-center justify-between gap-2 pt-1">
                <div className="flex flex-wrap gap-1.5">
                  {VOICE_SAMPLES.map((s, i) => (
                    <button
                      key={s.ref}
                      type="button"
                      onClick={() => setVoiceIdx(i)}
                      className={cn(
                        "cursor-pointer rounded-full border px-2.5 py-1 text-[11px] font-medium transition-colors",
                        i === voiceIdx
                          ? "border-accent-cyan/45 bg-accent-cyan/15 text-accent-cyan"
                          : "border-white/10 bg-white/[0.03] text-muted-foreground hover:border-white/20 hover:text-foreground"
                      )}
                    >
                      &ldquo;{s.spoken}&rdquo;
                    </button>
                  ))}
                </div>
                <span className="text-[11px] text-subtle-foreground">
                  Local Whisper · Zero cloud fees
                </span>
              </div>
            </div>
          </Reveal>

          {/* Card 2 (wide): World Mode — 438 Offline Bibles (also preserves #translations anchor) */}
          <Reveal delay={60} className="md:col-span-2">
            <div
              id="translations"
              className="glass-card flex h-full scroll-mt-24 flex-col justify-between gap-5 rounded-2xl p-6 transition-colors hover:border-emerald-400/30 sm:p-7"
            >
              <div className="flex items-center justify-between gap-3">
                <div className="flex items-center gap-2.5">
                  <IconGlobe size={20} className="text-accent-cyan" aria-hidden />
                  <h3 className="text-[17px] font-medium tracking-[-0.01em] text-foreground">
                    World Mode — 438 Offline Bibles
                  </h3>
                </div>
                <span className="rounded-md border border-emerald-400/35 bg-emerald-500/12 px-2 py-0.5 text-[11px] font-semibold text-emerald-300">
                  100% Offline
                </span>
              </div>

              <div className="grid grid-cols-1 items-center gap-4 sm:grid-cols-[120px_minmax(0,1fr)]">
                {/* Stylized Wireframe Globe SVG */}
                <div className="mx-auto flex size-[108px] items-center justify-center rounded-full border border-accent-cyan/25 bg-[radial-gradient(circle_at_35%_30%,rgba(25,215,255,0.22),rgba(7,17,31,0.9)_70%)] shadow-[0_0_32px_rgba(25,215,255,0.18)]">
                  <svg
                    viewBox="0 0 100 100"
                    className="size-[84px] text-accent-cyan/75"
                    fill="none"
                    stroke="currentColor"
                    strokeWidth="1.25"
                    aria-hidden
                  >
                    <circle cx="50" cy="50" r="42" />
                    <ellipse cx="50" cy="50" rx="22" ry="42" />
                    <ellipse cx="50" cy="50" rx="42" ry="18" />
                    <line x1="8" y1="50" x2="92" y2="50" />
                    <line x1="50" y1="8" x2="50" y2="92" />
                    <circle cx="52" cy="48" r="3.5" fill="#19D7FF" stroke="none" />
                    <circle cx="67" cy="40" r="2.5" fill="#F4C95D" stroke="none" />
                    <circle cx="31" cy="54" r="2.5" fill="#19D7FF" stroke="none" />
                  </svg>
                </div>

                <div className="space-y-3">
                  <div className="flex flex-wrap gap-1.5">
                    {WORLD_LANGUAGES.map((lang, i) => (
                      <button
                        key={lang.code}
                        type="button"
                        onClick={() => setLangIdx(i)}
                        className={cn(
                          "cursor-pointer rounded-lg border px-2.5 py-1 text-[11.5px] font-medium transition-colors",
                          i === langIdx
                            ? "border-emerald-400/50 bg-emerald-500/15 text-emerald-200"
                            : "border-white/10 bg-white/[0.04] text-muted-foreground hover:border-white/20 hover:text-foreground"
                        )}
                      >
                        {lang.label}
                      </button>
                    ))}
                    <span className="inline-flex items-center px-1.5 text-[11px] text-subtle-foreground">
                      272 languages
                    </span>
                  </div>

                  <div className="rounded-lg border border-white/[0.08] bg-[#071324]/75 px-3 py-2 text-[11.5px]">
                    <span className="font-semibold text-foreground">
                      {activeLang.label} ({activeLang.code})
                    </span>{" "}
                    <span className="text-subtle-foreground">· {activeLang.region}</span>
                    <p className="mt-0.5 text-muted-foreground">{activeLang.detail}</p>
                  </div>
                </div>
              </div>

              <div className="flex flex-wrap items-center justify-between gap-2 text-[11px] text-subtle-foreground">
                <span>
                  5 bundled on install (KJV, NTBT, SpaRV, FreJND, PorBLivre) · Synced monthly via eBible.org
                </span>
                <Link
                  href="/credits"
                  className="inline-flex items-center gap-1 text-accent-cyan transition-colors hover:text-foreground"
                >
                  <span>Used under licence</span>
                  <IconArrowRight size={11} aria-hidden />
                </Link>
              </div>
            </div>
          </Reveal>

          {/* Card 3: Audio Mode + HDMI Sound */}
          <Reveal delay={80}>
            <div className="glass-card flex h-full flex-col justify-between gap-4 rounded-2xl p-5 transition-colors hover:border-accent-cyan/30 sm:p-6">
              <div className="flex items-center gap-2">
                <IconVolume size={18} className="text-accent-cyan" aria-hidden />
                <h3 className="text-[15.5px] font-medium text-foreground">
                  Audio Mode + HDMI Sound
                </h3>
              </div>

              <div className="space-y-2.5">
                <div className="flex items-center gap-2.5 rounded-xl border border-white/10 bg-[#071324]/85 px-3 py-2.5">
                  <button
                    type="button"
                    onClick={handleToggleAudio}
                    aria-label={audioPlaying ? "Pause preview" : "Play preview"}
                    className="inline-flex size-6 shrink-0 cursor-pointer items-center justify-center rounded-full bg-white/10 text-foreground transition-colors hover:bg-accent-cyan/25 hover:text-accent-cyan"
                  >
                    {audioPlaying ? (
                      <IconPlayerPause size={12} className="fill-current" />
                    ) : (
                      <IconPlayerPlay size={12} className="fill-current" />
                    )}
                  </button>
                  <div className="relative h-1.5 flex-1 overflow-hidden rounded-full bg-white/10">
                    <div
                      className="h-full rounded-full bg-gradient-to-r from-[#1677FF] to-[#19D7FF] transition-all duration-500"
                      style={{ width: audioPlaying ? "68%" : "36%" }}
                    />
                  </div>
                  <IconVolume size={14} className="shrink-0 text-subtle-foreground" aria-hidden />
                </div>

                <div className="truncate rounded-lg border border-accent-gold/30 bg-accent-gold/[0.06] px-2.5 py-2 text-[11px] text-accent-gold">
                  {AUDIO_VERSES[audioIdx]}
                </div>
              </div>

              <p className="text-[12px] leading-relaxed text-muted-foreground">
                147+ streaming languages with verse-timed auto-advance, Live Screen
                override, and direct HDMI speaker output.
              </p>
            </div>
          </Reveal>

          {/* Card 4: Motion Video Theme Designer */}
          <Reveal delay={120}>
            <div className="glass-card flex h-full flex-col justify-between gap-4 rounded-2xl p-5 transition-colors hover:border-accent-cyan/30 sm:p-6">
              <div className="flex items-center gap-2">
                <IconMovie size={18} className="text-accent-cyan" aria-hidden />
                <h3 className="text-[15.5px] font-medium text-foreground">
                  Motion Video Themes
                </h3>
              </div>

              <div className="space-y-2">
                <div
                  className="relative flex h-[92px] flex-col items-center justify-center overflow-hidden rounded-xl border border-white/12 px-3 text-center"
                  style={{
                    background:
                      "radial-gradient(65% 80% at 30% 25%, rgba(25, 215, 255, 0.35), transparent 65%), radial-gradient(60% 80% at 75% 75%, rgba(244, 201, 93, 0.32), transparent 65%), #081221",
                  }}
                >
                  <div
                    className={cn(
                      "absolute inset-0 transition-all duration-300",
                      activePreset.overlay,
                      activePreset.blur
                    )}
                  />
                  <span className="relative text-[12px] font-bold tracking-[0.08em] text-white">
                    REJOICE IN HOPE
                  </span>
                  <span className="relative mt-0.5 font-mono text-[9.5px] tracking-[0.16em] text-accent-gold">
                    ROMANS 12:12
                  </span>
                </div>

                <div className="flex gap-1">
                  {VIDEO_PRESETS.map((p) => (
                    <button
                      key={p.id}
                      type="button"
                      onClick={() => setVideoPreset(p.id)}
                      className={cn(
                        "flex-1 cursor-pointer rounded-md border py-1 text-[10px] font-medium transition-colors",
                        p.id === videoPreset
                          ? "border-accent-cyan/45 bg-accent-cyan/15 text-accent-cyan"
                          : "border-white/10 bg-white/[0.02] text-subtle-foreground hover:text-foreground"
                      )}
                    >
                      {p.label}
                    </button>
                  ))}
                </div>
              </div>

              <p className="text-[12px] leading-relaxed text-muted-foreground">
                Loop full-frame MP4 backgrounds with brightness, soft blur, and dim
                scrim controls so Scripture always stays crisp.
              </p>
            </div>
          </Reveal>

          {/* Card 5: 2,938 Hymns & 3-Step Search */}
          <Reveal delay={160}>
            <div className="glass-card flex h-full flex-col justify-between gap-4 rounded-2xl p-5 transition-colors hover:border-accent-cyan/30 sm:p-6">
              <div className="flex items-center gap-2">
                <IconMusic size={18} className="text-accent-cyan" aria-hidden />
                <h3 className="text-[15.5px] font-medium text-foreground">
                  2,938 Hymns &amp; 3-Step Search
                </h3>
              </div>

              <div className="space-y-2.5">
                <div className="flex items-center justify-between gap-1 text-[11px] font-medium text-foreground/90">
                  <span className="rounded-lg border border-white/12 bg-white/[0.04] px-2.5 py-1.5">
                    Book
                  </span>
                  <IconArrowRight size={12} className="text-subtle-foreground" aria-hidden />
                  <span className="rounded-lg border border-accent-cyan/30 bg-accent-cyan/10 px-2.5 py-1.5 text-accent-cyan">
                    Chapter
                  </span>
                  <IconArrowRight size={12} className="text-subtle-foreground" aria-hidden />
                  <span className="rounded-lg border border-white/12 bg-white/[0.04] px-2.5 py-1.5">
                    Verse
                  </span>
                </div>

                <div className="flex items-center gap-2 rounded-lg border border-white/10 bg-[#071324]/80 px-3 py-2 text-[11.5px] text-subtle-foreground">
                  <IconSearch size={13} aria-hidden />
                  <span className="truncate">Search 2,938 hymns or songs…</span>
                </div>
              </div>

              <p className="text-[12px] leading-relaxed text-muted-foreground">
                Non-interrupting Book → Chapter → Verse typing (never jumps away
                mid-word), plus 2,938 classic hymns ready offline.
              </p>
            </div>
          </Reveal>

          {/* Card 6: Smart Delta Updates */}
          <Reveal delay={200}>
            <div className="glass-card flex h-full flex-col justify-between gap-4 rounded-2xl p-5 transition-colors hover:border-emerald-400/30 sm:p-6">
              <div className="flex items-center gap-2">
                <IconRefresh size={18} className="text-accent-cyan" aria-hidden />
                <h3 className="text-[15.5px] font-medium text-foreground">
                  Smart Delta Updates
                </h3>
              </div>

              <div className="space-y-3">
                <div className="flex items-center justify-between text-[13px] font-semibold">
                  <span className="text-subtle-foreground line-through decoration-white/30">
                    317 MB
                  </span>
                  <span className="inline-flex items-center gap-1.5 text-emerald-300">
                    <IconArrowRight size={13} aria-hidden />
                    24 MB
                  </span>
                  <span className="inline-flex size-5 items-center justify-center rounded-full border border-emerald-400/50 bg-emerald-500/15 text-emerald-300">
                    <IconCheck size={11} stroke={2.5} aria-hidden />
                  </span>
                </div>

                <div className="h-2 w-full overflow-hidden rounded-full bg-white/10">
                  <div className="h-full w-[78%] rounded-full bg-gradient-to-r from-[#1677FF] via-[#19D7FF] to-emerald-400" />
                </div>

                <div className="inline-flex w-full items-center justify-center rounded-lg border border-white/10 bg-white/[0.03] px-2.5 py-1.5 text-[11px] font-medium text-muted-foreground">
                  Saves ~92% data · ~19 MB on Lite
                </div>
              </div>

              <p className="text-[12px] leading-relaxed text-muted-foreground">
                Add/Re-install keeps your AI models, Bible vault, themes, and saved
                sessions intact across every release.
              </p>
            </div>
          </Reveal>
        </div>
      </Container>
    </section>
  );
}
