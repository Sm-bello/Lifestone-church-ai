"use client";

import { useState } from "react";
import Link from "next/link";
import {
  IconArrowLeft,
  IconBrandGithub,
  IconBrandLinkedin,
  IconCheck,
  IconCoffee,
  IconCopy,
  IconExternalLink,
  IconHeartHandshake,
  IconMail,
  IconMaximize,
  IconShieldCheck,
} from "@tabler/icons-react";
import { Container } from "../ui/container";
import { FounderPortraitLightbox } from "../ui/founder-portrait-lightbox";
import {
  DEVELOPER_PROFILE,
  DEVELOPER_STORY,
  DONATION_ACCOUNTS,
  formatAccountDetailsForClipboard,
  type DonationCurrencyCode,
} from "../../_lib/developer-support";
import { SITE } from "../../_lib/site";
import { cn } from "../../_lib/utils";

export function AboutDeveloperView() {
  const [selectedCurrency, setSelectedCurrency] =
    useState<DonationCurrencyCode>("USD");
  const [copiedKey, setCopiedKey] = useState<string | null>(null);
  const [portraitOpen, setPortraitOpen] = useState(false);

  const activeAccount =
    DONATION_ACCOUNTS.find((a) => a.currency === selectedCurrency) ??
    DONATION_ACCOUNTS[0];

  const handleCopy = async (value: string, key: string) => {
    try {
      await navigator.clipboard.writeText(value);
      setCopiedKey(key);
      window.setTimeout(() => {
        setCopiedKey((prev) => (prev === key ? null : prev));
      }, 2200);
    } catch {
      // Clipboard API unavailable in non-secure contexts
    }
  };

  return (
    <main className="py-14 sm:py-20 lg:py-24">
      <Container>
        <div className="mx-auto max-w-4xl space-y-12">
          {/* Top Back Link */}
          <div>
            <Link
              href="/"
              className="inline-flex items-center gap-2 text-sm text-muted-foreground transition-colors hover:text-foreground"
            >
              <IconArrowLeft size={16} aria-hidden />
              <span>Back to {SITE.name} Home</span>
            </Link>
          </div>

          {/* Spacious Editorial Founder Hero */}
          <section
            aria-labelledby="about-developer-heading"
            className="glass-card-strong relative overflow-hidden rounded-3xl p-6 sm:p-8 lg:p-10"
          >
            <div
              aria-hidden
              className="pointer-events-none absolute -top-24 -right-24 h-64 w-64 rounded-full bg-accent-gold/10 blur-3xl"
            />
            <div
              aria-hidden
              className="pointer-events-none absolute -bottom-24 -left-24 h-64 w-64 rounded-full bg-accent-cyan/10 blur-3xl"
            />

            <div className="relative grid grid-cols-1 items-center gap-8 md:grid-cols-[240px_minmax(0,1fr)] lg:grid-cols-[264px_minmax(0,1fr)] lg:gap-10">
              {/* Expandable 4:5 Portrait */}
              <div className="mx-auto w-full max-w-[240px] md:mx-0 lg:max-w-[264px]">
                <button
                  type="button"
                  onClick={() => setPortraitOpen(true)}
                  aria-label="Expand and zoom portrait of Mohammed Bello Sani"
                  className="group relative block aspect-[4/5] w-full cursor-pointer overflow-hidden rounded-2xl border border-accent-gold/35 bg-black shadow-[0_24px_60px_-20px_rgba(0,0,0,0.9)] transition-all duration-300 hover:border-accent-gold/75 hover:shadow-[0_24px_70px_-18px_rgba(244,201,93,0.28)] focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-accent-gold"
                >
                  {/* eslint-disable-next-line @next/next/no-img-element */}
                  <img
                    src={DEVELOPER_PROFILE.portraitSrc}
                    alt={DEVELOPER_PROFILE.portraitAlt}
                    className="h-full w-full object-cover object-top transition-transform duration-500 group-hover:scale-[1.03]"
                  />
                  <span className="pointer-events-none absolute inset-x-2.5 bottom-2.5 flex items-center justify-center gap-1.5 rounded-xl border border-white/20 bg-black/70 px-3 py-1.5 text-xs font-medium text-white backdrop-blur-md transition-colors group-hover:border-accent-gold/60 group-hover:text-accent-gold">
                    <IconMaximize size={13} aria-hidden />
                    <span>Tap to Expand &amp; Zoom</span>
                  </span>
                </button>
              </div>

              {/* Identity, Pull-Quote & Direct Actions */}
              <div className="space-y-5 text-center md:text-left">
                <div className="space-y-2">
                  <div className="flex flex-wrap items-center justify-center gap-2 md:justify-start">
                    <span className="rounded-full border border-accent-gold/35 bg-accent-gold/12 px-3 py-1 text-xs font-semibold tracking-wide text-accent-gold">
                      {DEVELOPER_PROFILE.studio}
                    </span>
                    <span className="rounded-full border border-emerald-400/35 bg-emerald-500/12 px-3 py-1 text-xs font-semibold tracking-wide text-emerald-300">
                      MIT Open Source · Free Forever
                    </span>
                  </div>
                  <p className="pt-1 text-xs font-semibold uppercase tracking-[0.2em] text-accent-cyan">
                    {DEVELOPER_STORY.eyebrow}
                  </p>
                  <h1
                    id="about-developer-heading"
                    className="text-3xl font-bold tracking-tight text-foreground sm:text-4xl"
                  >
                    {DEVELOPER_PROFILE.name}
                  </h1>
                  <p className="text-sm text-muted-foreground sm:text-base">
                    {DEVELOPER_PROFILE.role}
                  </p>
                </div>

                <blockquote className="rounded-2xl border border-white/10 bg-white/[0.035] px-4 py-3.5 text-left text-sm italic leading-relaxed text-foreground/90 sm:text-[15px]">
                  &ldquo;{DEVELOPER_STORY.pullQuote}&rdquo;
                </blockquote>

                <div className="flex flex-wrap items-center justify-center gap-3 pt-1 md:justify-start">
                  <a
                    href={DEVELOPER_PROFILE.selarShowLoveUrl}
                    target="_blank"
                    rel="noopener noreferrer"
                    className="inline-flex h-11 items-center gap-2 rounded-xl bg-accent-gold px-5 text-sm font-semibold text-[#07111F] shadow-[0_12px_32px_-10px_rgba(244,201,93,0.5)] transition-all hover:brightness-105"
                  >
                    <IconCoffee size={17} stroke={2.2} aria-hidden />
                    <span>Buy Me a Coffee (Selar)</span>
                    <IconExternalLink size={15} aria-hidden />
                  </a>
                  <a
                    href="#support"
                    className="inline-flex h-11 items-center gap-2 rounded-xl border border-white/15 bg-white/[0.05] px-4 text-sm font-medium text-foreground transition-colors hover:border-accent-cyan/50 hover:bg-white/[0.09]"
                  >
                    <IconHeartHandshake size={17} className="text-accent-cyan" aria-hidden />
                    <span>USD · GBP · EUR · NGN Accounts</span>
                  </a>
                </div>

                <div className="flex flex-wrap items-center justify-center gap-4 pt-1 text-xs text-muted-foreground md:justify-start">
                  <a
                    href={DEVELOPER_PROFILE.githubUrl}
                    target="_blank"
                    rel="noopener noreferrer"
                    className="inline-flex items-center gap-1.5 transition-colors hover:text-foreground"
                  >
                    <IconBrandGithub size={15} aria-hidden />
                    <span>GitHub</span>
                  </a>
                  <a
                    href={DEVELOPER_PROFILE.linkedinUrl}
                    target="_blank"
                    rel="noopener noreferrer"
                    className="inline-flex items-center gap-1.5 transition-colors hover:text-foreground"
                  >
                    <IconBrandLinkedin size={15} aria-hidden />
                    <span>LinkedIn</span>
                  </a>
                  <a
                    href={`mailto:${DEVELOPER_PROFILE.contactEmail}?subject=${encodeURIComponent(
                      "Lifestone Sanctuary Greeting & Support"
                    )}`}
                    className="inline-flex items-center gap-1.5 transition-colors hover:text-foreground"
                  >
                    <IconMail size={15} aria-hidden />
                    <span>{DEVELOPER_PROFILE.contactEmail}</span>
                  </a>
                </div>
              </div>
            </div>
          </section>

          {/* Full 7-Paragraph Editorial Story */}
          <article
            aria-labelledby="story-title"
            className="glass-card rounded-3xl p-6 sm:p-10"
          >
            <header className="mb-6 border-b border-white/10 pb-5">
              <p className="text-xs font-semibold uppercase tracking-[0.2em] text-accent-gold">
                The Vision &amp; Journey
              </p>
              <h2
                id="story-title"
                className="mt-2 text-2xl font-semibold tracking-tight text-foreground sm:text-3xl"
              >
                {DEVELOPER_STORY.title}
              </h2>
            </header>

            <div className="space-y-5 text-[15.5px] leading-[1.82] text-foreground/90 sm:text-base">
              {DEVELOPER_STORY.paragraphs.map((paragraph, idx) => (
                <p key={idx} className="text-pretty">
                  {paragraph}
                </p>
              ))}
            </div>

            <footer className="mt-8 flex flex-wrap items-center justify-between gap-3 border-t border-white/10 pt-5 text-sm text-muted-foreground">
              <span className="font-semibold text-foreground">
                — {DEVELOPER_PROFILE.name}
              </span>
              <span>{DEVELOPER_PROFILE.studio}</span>
            </footer>
          </article>

          {/* Global & Local Voluntary Support Hub */}
          <section
            id="support"
            aria-labelledby="support-heading"
            className="glass-card-strong rounded-3xl border border-accent-cyan/25 p-6 sm:p-10"
          >
            <div className="flex flex-col justify-between gap-5 border-b border-white/10 pb-6 sm:flex-row sm:items-center">
              <div className="space-y-1.5">
                <div className="inline-flex items-center gap-2 text-xs font-semibold uppercase tracking-[0.18em] text-accent-cyan">
                  <IconHeartHandshake size={16} aria-hidden />
                  <span>Voluntary Developer Appreciation</span>
                </div>
                <h2
                  id="support-heading"
                  className="text-2xl font-semibold tracking-tight text-foreground"
                >
                  Buy the Builder a Coffee — From Anywhere in the World
                </h2>
                <p className="max-w-2xl text-sm leading-relaxed text-muted-foreground">
                  Send a gift instantly by card or mobile money via{" "}
                  <strong className="text-foreground">Selar Show Love</strong>{" "}
                  (supports USD, GBP, EUR, NGN &amp; international cards), or use
                  any direct bank transfer option below.
                </p>
              </div>

              <a
                href={DEVELOPER_PROFILE.selarShowLoveUrl}
                target="_blank"
                rel="noopener noreferrer"
                className="inline-flex h-11 shrink-0 items-center justify-center gap-2 rounded-xl bg-accent-gold px-5 text-sm font-semibold text-[#07111F] shadow-[0_12px_32px_-10px_rgba(244,201,93,0.45)] transition-all hover:brightness-105"
              >
                <IconCoffee size={17} stroke={2.2} aria-hidden />
                <span>Give via Selar (Card / Any Currency)</span>
                <IconExternalLink size={15} aria-hidden />
              </a>
            </div>

            {/* Currency Tabs + Copy All */}
            <div className="mt-6 flex flex-wrap items-center justify-between gap-3">
              <div
                role="tablist"
                aria-label="Direct bank transfer currency"
                className="inline-flex flex-wrap gap-1.5 rounded-2xl border border-white/12 bg-[#050C17]/80 p-1.5"
              >
                {DONATION_ACCOUNTS.map((acct) => {
                  const active = acct.currency === selectedCurrency;
                  return (
                    <button
                      key={acct.currency}
                      type="button"
                      role="tab"
                      aria-selected={active}
                      onClick={() => setSelectedCurrency(acct.currency)}
                      className={cn(
                        "cursor-pointer rounded-xl px-4 py-2 text-xs font-semibold transition-all sm:text-sm",
                        active
                          ? "bg-[#F7FAFF] text-[#07111F] shadow-sm"
                          : "text-muted-foreground hover:bg-white/[0.06] hover:text-foreground"
                      )}
                    >
                      {acct.badge}
                    </button>
                  );
                })}
              </div>

              <button
                type="button"
                onClick={() =>
                  void handleCopy(
                    formatAccountDetailsForClipboard(activeAccount),
                    `all-${activeAccount.currency}`
                  )
                }
                className="inline-flex h-9 cursor-pointer items-center gap-1.5 rounded-xl border border-white/15 bg-white/[0.05] px-3.5 text-xs font-medium text-foreground transition-colors hover:border-accent-cyan/50 hover:bg-white/[0.09]"
              >
                {copiedKey === `all-${activeAccount.currency}` ? (
                  <>
                    <IconCheck size={15} className="text-emerald-400" aria-hidden />
                    <span>Copied All {activeAccount.currency} Details</span>
                  </>
                ) : (
                  <>
                    <IconCopy size={15} aria-hidden />
                    <span>Copy All {activeAccount.currency} Details</span>
                  </>
                )}
              </button>
            </div>

            <p className="mt-3 text-xs leading-relaxed text-muted-foreground sm:text-[13px]">
              <strong className="text-foreground">{activeAccount.railLabel}:</strong>{" "}
              {activeAccount.note}
            </p>

            {/* Copyable Fields Grid */}
            <div className="mt-4 grid grid-cols-1 gap-3 sm:grid-cols-2">
              {activeAccount.fields.map((field) => {
                const fieldKey = `${activeAccount.currency}-${field.label}`;
                const isCopied = copiedKey === fieldKey;
                return (
                  <div
                    key={fieldKey}
                    className="flex items-center justify-between gap-3 rounded-2xl border border-white/10 bg-[#050B15]/75 px-4 py-3"
                  >
                    <div className="min-w-0">
                      <p className="text-[11px] font-medium uppercase tracking-wider text-muted-foreground">
                        {field.label}
                      </p>
                      <p
                        className={cn(
                          "mt-0.5 truncate text-sm font-medium text-foreground",
                          field.mono && "font-mono tracking-tight"
                        )}
                      >
                        {field.value}
                      </p>
                    </div>
                    <button
                      type="button"
                      onClick={() => void handleCopy(field.value, fieldKey)}
                      aria-label={`Copy ${field.label}`}
                      title={`Copy ${field.label}`}
                      className="inline-flex size-8 shrink-0 cursor-pointer items-center justify-center rounded-xl border border-white/10 bg-white/[0.04] text-muted-foreground transition-colors hover:border-white/25 hover:text-foreground"
                    >
                      {isCopied ? (
                        <IconCheck size={15} className="text-emerald-400" />
                      ) : (
                        <IconCopy size={15} />
                      )}
                    </button>
                  </div>
                );
              })}
            </div>

            {/* Licence-Compliant Non-Commercial Stewardship Notice */}
            <div className="mt-6 flex items-start gap-3 rounded-2xl border border-emerald-400/25 bg-emerald-500/[0.07] px-4 py-3.5 text-xs leading-relaxed text-muted-foreground sm:text-[13px]">
              <IconShieldCheck
                size={18}
                className="mt-0.5 shrink-0 text-emerald-400"
                aria-hidden
              />
              <span>
                {DEVELOPER_STORY.stewardshipNotice}{" "}
                <Link
                  href="/credits"
                  className="text-foreground underline underline-offset-4 transition-colors hover:text-accent-cyan"
                >
                  View full Credits &amp; Licences
                </Link>
                .
              </span>
            </div>
          </section>
        </div>
      </Container>

      <FounderPortraitLightbox
        open={portraitOpen}
        onClose={() => setPortraitOpen(false)}
      />
    </main>
  );
}
