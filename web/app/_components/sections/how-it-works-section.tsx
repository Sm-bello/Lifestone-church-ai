"use client";

import { useState } from "react";
import {
  IconCast,
  IconHeadphones,
  IconKeyboard,
  IconMicrophone,
  IconSearch,
  IconVolume,
} from "@tabler/icons-react";
import { Container } from "../ui/container";
import { Reveal } from "../ui/reveal";
import { cn } from "../../_lib/utils";

const WORKFLOWS = [
  {
    id: "voice",
    label: "Live Sermon Listening",
    icon: IconMicrophone,
    note: "Runs 100% offline on Standard GPU builds using dual local Whisper models.",
    steps: [
      {
        num: "01",
        title: "Listen",
        body: "Connect your mixer or microphone. Lifestone transcribes the sermon locally with zero internet or cloud lag.",
      },
      {
        num: "02",
        title: "Detect",
        body: "Identifies direct references, book ranges, and paraphrased verses in under a second across bundled or World Mode Bibles.",
      },
      {
        num: "03",
        title: "Project",
        body: "Send straight to your HDMI projector (auto-detected on plug-in) and transparent NDI overlay for OBS Studio or vMix.",
      },
    ],
  },
  {
    id: "audio",
    label: "Audio Chapter Broadcast",
    icon: IconHeadphones,
    note: "Optional online streaming powered by Faith Comes By Hearing / Bible Brain (used with permission).",
    steps: [
      {
        num: "01",
        title: "Allow Key Once",
        body: "Open Audio Mode and approve the protected built-in key in Settings → API Keys. Normal Lifestone stays 100% offline.",
      },
      {
        num: "02",
        title: "Pick a Language",
        body: "Browse 147+ languages with clear Text+Audio, Timed, and Full/NT Audio badges — matching text and audio from the same version.",
      },
      {
        num: "03",
        title: "Auto-Advance & HDMI",
        body: "Press Send to Live & NDI to sync each spoken verse across every display automatically and route narration through HDMI.",
      },
    ],
  },
  {
    id: "search",
    label: "Manual 3-Step Search",
    icon: IconKeyboard,
    note: "Works identically on both Standard GPU and ultra-light Lifestone Lite (~47 MB).",
    steps: [
      {
        num: "01",
        title: "Type the Book",
        body: "Type full names or abbreviations (like Neh) without being cut off mid-word — accepts local World Mode book names too.",
      },
      {
        num: "02",
        title: "Step to Chapter & Verse",
        body: "Press Enter or click > to move cleanly into Chapter, then Verse — zero premature jumps while the preacher speaks.",
      },
      {
        num: "03",
        title: "Queue or Go Live",
        body: "Build a service queue, pin recurring passages, save full Desktop Sessions, or launch straight to the sanctuary screen.",
      },
    ],
  },
] as const;

export function HowItWorksSection() {
  const [tabId, setTabId] = useState<(typeof WORKFLOWS)[number]["id"]>("voice");
  const active = WORKFLOWS.find((w) => w.id === tabId) ?? WORKFLOWS[0];

  return (
    <section
      id="how-it-works"
      aria-labelledby="how-it-works-heading"
      className="relative py-20 lg:py-28"
    >
      <Container className="flex flex-col gap-10 lg:gap-12">
        <Reveal className="flex flex-col items-center text-center">
          <p className="text-[12px] font-semibold uppercase tracking-[0.22em] text-accent-cyan">
            Three Ways to Run Sunday
          </p>
          <h2
            id="how-it-works-heading"
            className="mt-3 max-w-[700px] text-balance text-[34px] font-medium leading-[1.08] tracking-[-0.035em] text-foreground sm:text-[48px]"
          >
            From spoken word to screen in three calm steps.
          </h2>

          {/* Interactive Workflow Tabs */}
          <div
            role="tablist"
            aria-label="Workflow modes"
            className="mt-8 inline-flex flex-wrap items-center justify-center gap-1.5 rounded-2xl border border-white/10 bg-white/[0.03] p-1.5 backdrop-blur-md"
          >
            {WORKFLOWS.map((w) => {
              const Icon = w.icon;
              const isActive = w.id === tabId;
              return (
                <button
                  key={w.id}
                  type="button"
                  role="tab"
                  aria-selected={isActive}
                  onClick={() => setTabId(w.id)}
                  className={cn(
                    "inline-flex cursor-pointer items-center gap-2 rounded-xl px-4 py-2 text-[13.5px] font-medium transition-all",
                    isActive
                      ? "bg-[#F7FAFF] text-[#07111F] shadow-sm"
                      : "text-muted-foreground hover:bg-white/[0.05] hover:text-foreground"
                  )}
                >
                  <Icon size={16} aria-hidden />
                  <span>{w.label}</span>
                </button>
              );
            })}
          </div>
        </Reveal>

        {/* 3-Step Cards */}
        <div className="grid grid-cols-1 gap-4 md:grid-cols-3 lg:gap-5">
          {active.steps.map((step, i) => (
            <Reveal key={`${active.id}-${step.num}`} delay={i * 70}>
              <div className="glass-card flex h-full flex-col gap-4 rounded-2xl p-6 sm:p-7">
                <div className="flex items-center justify-between">
                  <span className="inline-flex size-9 items-center justify-center rounded-xl border border-accent-cyan/30 bg-accent-cyan/10 font-mono text-xs font-bold text-accent-cyan">
                    {step.num}
                  </span>
                  {i === 0 && <IconSearch size={18} className="text-subtle-foreground" aria-hidden />}
                  {i === 1 && <IconVolume size={18} className="text-subtle-foreground" aria-hidden />}
                  {i === 2 && <IconCast size={18} className="text-subtle-foreground" aria-hidden />}
                </div>
                <h3 className="text-[20px] font-medium tracking-[-0.02em] text-foreground">
                  {step.title}
                </h3>
                <p className="text-[14.5px] leading-relaxed text-muted-foreground">
                  {step.body}
                </p>
              </div>
            </Reveal>
          ))}
        </div>

        <p className="text-center text-[13px] text-subtle-foreground">
          {active.note}
        </p>
      </Container>
    </section>
  );
}
