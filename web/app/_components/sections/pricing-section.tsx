import {
  IconArrowRight,
  IconCircleCheckFilled,
  IconInfoCircle,
} from "@tabler/icons-react";
import { Container } from "../ui/container";
import { DownloadButton } from "../ui/download-button";
import { Reveal } from "../ui/reveal";
import { SITE } from "../../_lib/site";

const STANDARD_POINTS = [
  "Intel Core i3–i9 / AMD Ryzen & GPU",
  "Dual Offline Whisper AI Engine",
  "Motion Video Themes, World & Audio Mode",
  "~24 MB Smart In-App Updates (keeps sessions)",
] as const;

const LITE_POINTS = [
  "Pentium, Celeron, Atom & Older Laptops",
  "Full Themes, 438 World Bibles & Audio Mode",
  "Zero Lag (< 150 MB RAM footprint)",
  "~19 MB Smart In-App Updates (keeps sessions)",
] as const;

export function PricingSection() {
  return (
    <section
      id="pricing"
      aria-labelledby="pricing-heading"
      className="relative py-20 lg:py-28"
    >
      <div
        aria-hidden
        className="pointer-events-none absolute inset-x-0 top-1/2 mx-auto h-[460px] w-full max-w-[1000px] -translate-y-1/2 rounded-full blur-3xl"
        style={{
          background:
            "radial-gradient(50% 60% at 32% 50%, rgba(22, 119, 255, 0.14) 0%, transparent 70%), radial-gradient(50% 60% at 70% 50%, rgba(25, 215, 255, 0.12) 0%, transparent 70%)",
        }}
      />

      <Container className="relative flex flex-col items-center gap-10 lg:gap-12">
        <Reveal className="flex flex-col items-center text-center">
          <span className="inline-flex rounded-full border border-white/12 bg-white/[0.04] px-3.5 py-1 text-[11px] font-semibold uppercase tracking-[0.2em] text-muted-foreground">
            MIT Open Source · $0 Forever
          </span>
          <h2
            id="pricing-heading"
            className="mt-4 text-balance text-[34px] font-medium leading-[1.08] tracking-[-0.035em] text-foreground sm:text-[48px] lg:text-[54px]"
          >
            Choose Your Sanctuary Build
          </h2>
          <p className="mt-3 max-w-[600px] text-[16px] leading-relaxed text-muted-foreground sm:text-[18px]">
            100% free and MIT open source forever. Two specialized Windows
            installers for every PC — no subscriptions or usage limits.
          </p>
        </Reveal>

        {/* Side-by-Side Standard GPU vs. Lifestone Lite Cards */}
        <div className="grid w-full max-w-[920px] grid-cols-1 gap-5 md:grid-cols-2 lg:gap-6">
          {/* Standard GPU Card */}
          <Reveal className="flex">
            <div className="glass-card-strong relative flex w-full flex-col justify-between overflow-hidden rounded-2xl border border-white/12 p-7 sm:p-8">
              <div
                aria-hidden
                className="absolute inset-x-0 top-0 h-[3px] bg-gradient-to-r from-blue-500 via-[#2563EB] to-sky-400"
              />
              <div>
                <div className="flex items-start justify-between gap-3">
                  <h3 className="text-[22px] font-semibold tracking-[-0.02em] text-foreground">
                    Standard GPU (~317 MB)
                  </h3>
                  <span className="shrink-0 rounded-full bg-[#2563EB] px-2.5 py-1 text-[10px] font-bold uppercase tracking-wider text-white">
                    Recommended
                  </span>
                </div>
                <p className="mt-1.5 text-[14px] text-muted-foreground">
                  For modern PCs with dedicated or integrated graphics.
                </p>

                <ul className="mt-6 space-y-3.5 border-t border-white/10 pt-6">
                  {STANDARD_POINTS.map((pt) => (
                    <li
                      key={pt}
                      className="flex items-center gap-3 text-[14.5px] text-foreground/90"
                    >
                      <IconCircleCheckFilled
                        size={18}
                        className="shrink-0 text-[#3B82F6]"
                        aria-hidden
                      />
                      <span>{pt}</span>
                    </li>
                  ))}
                </ul>
              </div>

              <div className="mt-8">
                <DownloadButton
                  size="lg"
                  label="Download Standard"
                  className="h-12 w-full justify-center rounded-xl bg-gradient-to-r from-[#2563EB] to-[#1D4ED8] text-[15px] font-semibold text-white shadow-[0_12px_30px_-10px_rgba(37,99,235,0.65)] hover:brightness-110"
                />
              </div>
            </div>
          </Reveal>

          {/* Lifestone Lite Card */}
          <Reveal delay={70} className="flex">
            <div className="glass-card-strong relative flex w-full flex-col justify-between overflow-hidden rounded-2xl border border-white/12 p-7 sm:p-8">
              <div
                aria-hidden
                className="absolute inset-x-0 top-0 h-[3px] bg-gradient-to-r from-[#06B6D4] via-[#19D7FF] to-[#3B82F6]"
              />
              <div>
                <div className="flex items-start justify-between gap-3">
                  <h3 className="text-[22px] font-semibold tracking-[-0.02em] text-foreground">
                    Lifestone Lite (~47 MB)
                  </h3>
                  <span className="shrink-0 rounded-full bg-[#0891B2] px-2.5 py-1 text-[10px] font-bold uppercase tracking-wider text-white">
                    Universal Safe
                  </span>
                </div>
                <p className="mt-1.5 text-[14px] text-muted-foreground">
                  Ultra-lightweight for older or low-spec hardware.
                </p>

                <ul className="mt-6 space-y-3.5 border-t border-white/10 pt-6">
                  {LITE_POINTS.map((pt) => (
                    <li
                      key={pt}
                      className="flex items-center gap-3 text-[14.5px] text-foreground/90"
                    >
                      <IconCircleCheckFilled
                        size={18}
                        className="shrink-0 text-accent-cyan"
                        aria-hidden
                      />
                      <span>{pt}</span>
                    </li>
                  ))}
                </ul>
              </div>

              <div className="mt-8">
                <DownloadButton
                  size="lg"
                  label="Download Lite"
                  className="h-12 w-full justify-center rounded-xl bg-gradient-to-r from-[#06B6D4] via-[#0EA5E9] to-[#2563EB] text-[15px] font-semibold text-white shadow-[0_12px_30px_-10px_rgba(25,215,255,0.55)] hover:brightness-110"
                />
              </div>
            </div>
          </Reveal>
        </div>

        {/* 10-Second PC Check Strip */}
        <Reveal className="w-full max-w-[920px]">
          <div className="glass-card flex flex-col items-center justify-between gap-3 rounded-2xl px-5 py-4 text-center sm:flex-row sm:px-6 sm:text-left">
            <div className="inline-flex items-center gap-2 text-[14px] font-semibold text-foreground">
              <span>10-Second PC Check</span>
              <IconInfoCircle size={15} className="text-subtle-foreground" aria-hidden />
            </div>
            <code className="rounded-lg border border-white/10 bg-[#050C18] px-3 py-1.5 font-mono text-[12px] text-foreground/90">
              Win + I → System → About
            </code>
            <div className="flex flex-wrap items-center justify-center gap-2 text-[12.5px]">
              <span className="rounded-full border border-accent-cyan/30 bg-accent-cyan/10 px-3 py-1 font-medium text-accent-cyan">
                Pentium / Celeron → Lite
              </span>
              <span className="rounded-full border border-blue-400/30 bg-blue-500/10 px-3 py-1 font-medium text-blue-300">
                Core / Ryzen → Standard
              </span>
            </div>
          </div>
        </Reveal>

        <a
          href={SITE.repo.releasesLatest}
          target="_blank"
          rel="noopener noreferrer"
          className="inline-flex items-center gap-1.5 text-[13.5px] text-muted-foreground transition-colors hover:text-accent-cyan"
        >
          <span>Also available for macOS (Apple Silicon .dmg) &amp; Linux (.deb / .AppImage) on GitHub Releases</span>
          <IconArrowRight size={14} aria-hidden />
        </a>
      </Container>
    </section>
  );
}
