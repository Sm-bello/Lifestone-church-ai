"use client";

import { useState } from "react";
import Link from "next/link";
import {
  IconArrowRight,
  IconChevronDown,
  IconShieldCheck,
} from "@tabler/icons-react";
import { Container } from "../ui/container";
import { Reveal } from "../ui/reveal";
import { cn } from "../../_lib/utils";
import { FAQS } from "./faq-section.data";

const AUDIENCES = [
  {
    title: "Local Sanctuaries",
    detail: "Zero-latency HDMI projection and 2,938 hymns ready every Sunday.",
  },
  {
    title: "Livestream Teams",
    detail: "Alpha-transparent NDI overlays for OBS Studio & vMix.",
  },
  {
    title: "Multilingual Churches",
    detail: "438 offline World Mode Bibles across 272 languages + RTL scripts.",
  },
  {
    title: "Budget-PC Ministries",
    detail: "Lifestone Lite (~47 MB) runs smoothly on Pentium & Celeron laptops.",
  },
] as const;

export function FaqSection() {
  const [openIdx, setOpenIdx] = useState<number | null>(0);

  return (
    <section
      id="faq"
      aria-labelledby="faq-heading"
      className="relative py-20 lg:py-28"
    >
      <Container className="flex flex-col items-center gap-14 lg:gap-16">
        {/* Congregation Use Cases + Open-Licence Trust Bar */}
        <div className="flex w-full max-w-[1000px] flex-col gap-5">
          <div className="grid grid-cols-1 gap-3.5 sm:grid-cols-2 lg:grid-cols-4">
            {AUDIENCES.map((a, i) => (
              <Reveal key={a.title} delay={i * 50}>
                <div className="glass-card flex h-full flex-col gap-1.5 rounded-2xl p-5">
                  <h3 className="text-[15px] font-semibold text-foreground">
                    {a.title}
                  </h3>
                  <p className="text-[13px] leading-relaxed text-muted-foreground">
                    {a.detail}
                  </p>
                </div>
              </Reveal>
            ))}
          </div>

          <Reveal>
            <div className="glass-card flex flex-col items-start justify-between gap-4 rounded-2xl border-emerald-400/20 px-5 py-4 sm:flex-row sm:items-center sm:px-6">
              <div className="flex items-start gap-3">
                <IconShieldCheck
                  size={20}
                  className="mt-0.5 shrink-0 text-emerald-400"
                  aria-hidden
                />
                <p className="text-[13.5px] leading-relaxed text-muted-foreground">
                  <strong className="font-medium text-foreground">
                    Transparent open-licence stewardship:
                  </strong>{" "}
                  Every Bible translation, eBible.org pack, Audio Mode feed, font,
                  and upstream codebase is{" "}
                  <span className="text-foreground/90">
                    used with permission or under licence
                  </span>{" "}
                  with exact attribution preserved.
                </p>
              </div>
              <Link
                href="/credits"
                className="inline-flex shrink-0 items-center gap-1.5 rounded-xl border border-white/12 bg-white/[0.04] px-3.5 py-2 text-[12.5px] font-medium text-foreground transition-colors hover:border-accent-cyan/40 hover:text-accent-cyan"
              >
                <span>View Credits</span>
                <IconArrowRight size={14} aria-hidden />
              </Link>
            </div>
          </Reveal>
        </div>

        {/* Focused Accordion FAQ */}
        <div className="flex w-full max-w-[820px] flex-col gap-8">
          <Reveal className="text-center">
            <p className="text-[12px] font-semibold uppercase tracking-[0.22em] text-accent-gold">
              Questions &amp; Answers
            </p>
            <h2
              id="faq-heading"
              className="mt-2.5 text-[34px] font-medium leading-[1.08] tracking-[-0.035em] text-foreground sm:text-[44px]"
            >
              Common questions
            </h2>
          </Reveal>

          <dl
            className="flex flex-col gap-2.5"
            itemScope
            itemType="https://schema.org/FAQPage"
          >
            {FAQS.map((faq, i) => {
              const isOpen = openIdx === i;
              const panelId = `faq-panel-${i}`;
              return (
                <div
                  key={faq.question}
                  itemScope
                  itemProp="mainEntity"
                  itemType="https://schema.org/Question"
                  className={cn(
                    "glass-card overflow-hidden rounded-2xl transition-colors",
                    isOpen && "border-white/18 bg-white/[0.05]"
                  )}
                >
                  <dt itemProp="name">
                    <button
                      type="button"
                      aria-expanded={isOpen}
                      aria-controls={panelId}
                      onClick={() => setOpenIdx(isOpen ? null : i)}
                      className="flex w-full cursor-pointer items-center justify-between gap-4 px-5 py-4 text-left text-[15.5px] font-medium text-foreground sm:px-6 sm:py-5 sm:text-[16.5px]"
                    >
                      <span>{faq.question}</span>
                      <IconChevronDown
                        size={18}
                        aria-hidden
                        className={cn(
                          "shrink-0 text-muted-foreground transition-transform duration-300",
                          isOpen && "rotate-180 text-accent-cyan"
                        )}
                      />
                    </button>
                  </dt>
                  <dd
                    id={panelId}
                    hidden={!isOpen}
                    itemScope
                    itemProp="acceptedAnswer"
                    itemType="https://schema.org/Answer"
                    className="px-5 pb-5 text-[14.5px] leading-relaxed text-muted-foreground sm:px-6 sm:pb-6"
                  >
                    <span itemProp="text">{faq.answer}</span>
                  </dd>
                </div>
              );
            })}
          </dl>
        </div>
      </Container>
    </section>
  );
}
