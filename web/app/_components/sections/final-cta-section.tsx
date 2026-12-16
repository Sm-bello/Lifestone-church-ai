import { IconBrandGithub } from "@tabler/icons-react";
import { Container } from "../ui/container";
import { DownloadButton } from "../ui/download-button";
import { Reveal } from "../ui/reveal";
import { SITE } from "../../_lib/site";

export function FinalCtaSection({ stars }: { stars: number }) {
  return (
    <section
      aria-labelledby="final-cta-heading"
      className="relative py-16 pb-24 lg:py-24 lg:pb-32"
    >
      <Container>
        <Reveal>
          <div className="glass-card-strong relative mx-auto flex max-w-[1000px] flex-col items-center overflow-hidden rounded-3xl border border-white/14 px-6 py-14 text-center sm:px-12 sm:py-20">
            <div
              aria-hidden
              className="pointer-events-none absolute inset-0"
              style={{
                background:
                  "radial-gradient(55% 65% at 25% 15%, rgba(25, 215, 255, 0.16) 0%, transparent 65%), radial-gradient(55% 65% at 80% 85%, rgba(244, 201, 93, 0.14) 0%, transparent 65%)",
              }}
            />
            <span className="relative text-[12px] font-semibold uppercase tracking-[0.22em] text-accent-gold">
              Free Forever · Built for Every Church
            </span>
            <h2
              id="final-cta-heading"
              className="relative mt-4 max-w-[680px] text-balance text-[34px] font-medium leading-[1.06] tracking-[-0.035em] text-foreground sm:text-[50px] lg:text-[58px]"
            >
              The Word, ready every Sunday.
            </h2>
            <p className="relative mt-4 max-w-[540px] text-[15.5px] leading-relaxed text-muted-foreground sm:text-[17px]">
              Download Lifestone in minutes — Standard GPU for modern booths or
              Lifestone Lite for older laptops. Zero accounts, zero subscriptions.
            </p>
            <div className="relative mt-8 flex flex-wrap items-center justify-center gap-3.5">
              <DownloadButton
                size="lg"
                className="h-12 rounded-xl bg-gradient-to-b from-[#F7FAFF] to-[#D8F3FF] px-7 text-[15px] font-semibold text-[#06101E] shadow-[0_0_32px_rgba(25,215,255,0.28)] hover:brightness-105"
              />
              <a
                href={SITE.repo.url}
                target="_blank"
                rel="noopener noreferrer"
                aria-label={`Star Lifestone on GitHub, ${stars} stars`}
                className="inline-flex h-12 items-center justify-center gap-2 rounded-xl border border-white/14 bg-white/[0.05] px-6 text-[15px] font-medium text-foreground transition-colors hover:border-white/25 hover:bg-white/[0.1]"
              >
                <IconBrandGithub size={17} aria-hidden stroke={2} />
                <span>
                  Star on GitHub{" "}
                  <span className="text-muted-foreground">· {stars}</span>
                </span>
              </a>
            </div>
          </div>
        </Reveal>
      </Container>
    </section>
  );
}
