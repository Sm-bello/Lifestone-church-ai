import Link from "next/link";
import {
  IconBrandApple,
  IconBrandGithub,
  IconBrandLinkedin,
  IconBrandWindows,
  IconBrandX,
  IconMail,
  IconTerminal2,
} from "@tabler/icons-react";
import { Container } from "../ui/container";
import { LifestoneLogo } from "../ui/lifestone-logo";
import { SITE } from "../../_lib/site";

const GROUPS = [
  {
    heading: "Product",
    links: [
      { label: "Features", href: "/#features" },
      { label: "Gallery", href: "/#gallery" },
      { label: "Workflow", href: "/#how-it-works" },
      { label: "Choose Build", href: "/#pricing" },
    ],
  },
  {
    heading: "Resources",
    links: [
      { label: "Documentation", href: "/docs" },
      { label: "Getting started", href: "/docs/getting-started/installation" },
      { label: "Latest Releases", href: SITE.repo.releasesLatest, external: true },
      { label: "Discussions", href: SITE.repo.discussions, external: true },
    ],
  },
  {
    heading: "Community",
    links: [
      { label: "GitHub", href: SITE.socials.github, external: true },
      { label: "Email", href: SITE.socials.email },
      { label: "X (Twitter)", href: SITE.socials.twitter, external: true },
      { label: "LinkedIn", href: SITE.socials.linkedin, external: true },
    ],
  },
  {
    heading: "Open Lineage",
    links: [
      { label: "About the Developer", href: "/about" },
      { label: "Credits & Licences", href: "/credits" },
      { label: "Rhema by OpenBezal (MIT)", href: SITE.attribution.rhemaUrl, external: true },
      { label: "BibliaTodo (NTBT)", href: SITE.attribution.bibliatodoUrl, external: true },
      { label: "FAQs", href: "/#faq" },
    ],
  },
];

export function SiteFooter() {
  return (
    <footer className="border-t border-white/[0.08] bg-[#050B16]/90 py-16 lg:py-20">
      <Container>
        <div className="grid grid-cols-1 gap-10 md:grid-cols-[minmax(0,1.5fr)_repeat(4,minmax(0,1fr))] md:gap-8">
          <div className="flex flex-col gap-3">
            <LifestoneLogo size="sm" />
            <p className="max-w-[300px] text-[14.5px] leading-relaxed text-muted-foreground">
              Offline AI Bible verse detection, 438 World Mode Bible packs,
              synchronized Audio Mode, and 2,938 classic hymns for every sanctuary.
            </p>
            <div className="mt-1 flex flex-wrap gap-1.5">
              <span className="inline-flex items-center gap-1.5 rounded-full border border-white/12 bg-white/[0.03] px-3 py-1 text-[12px] text-foreground/90">
                <IconBrandWindows size={13} aria-hidden />
                Windows
              </span>
              <span className="inline-flex items-center gap-1.5 rounded-full border border-white/12 bg-white/[0.03] px-3 py-1 text-[12px] text-foreground/90">
                <IconTerminal2 size={13} aria-hidden />
                Linux
              </span>
              <span className="inline-flex items-center gap-1.5 rounded-full border border-white/12 bg-white/[0.03] px-3 py-1 text-[12px] text-foreground/90">
                <IconBrandApple size={13} aria-hidden />
                macOS
              </span>
            </div>
          </div>

          {GROUPS.map((g) => (
            <nav
              key={g.heading}
              aria-label={g.heading}
              className="flex flex-col gap-2.5"
            >
              <h4 className="text-[13px] font-semibold uppercase tracking-wider text-foreground/90">
                {g.heading}
              </h4>
              <ul className="flex flex-col gap-2">
                {g.links.map((l) => (
                  <li key={l.label}>
                    <FooterLink
                      href={l.href}
                      external={"external" in l ? l.external : false}
                    >
                      {l.label}
                    </FooterLink>
                  </li>
                ))}
              </ul>
            </nav>
          ))}
        </div>

        {/* Respectful Licence-Compliant Attribution Bar (zero third-party logos) */}
        <div className="mt-10 rounded-2xl border border-white/[0.08] bg-white/[0.025] px-5 py-4 text-[12px] leading-relaxed text-muted-foreground">
          Built with gratitude on{" "}
          <a
            href={SITE.attribution.rhemaUrl}
            target="_blank"
            rel="noopener noreferrer"
            className="text-accent-cyan underline underline-offset-4 transition-colors hover:text-foreground"
          >
            {SITE.attribution.rhemaName}
          </a>{" "}
          ({SITE.attribution.rhemaCopyright}, MIT License). Spanish NTBT (
          <a
            href={SITE.attribution.bibliatodoUrl}
            target="_blank"
            rel="noopener noreferrer"
            className="text-foreground underline underline-offset-4 transition-colors hover:text-accent-cyan"
          >
            {SITE.attribution.bibliatodoName}
          </a>
          ), World Mode packs (eBible.org), and Audio Mode streams (Faith Comes By
          Hearing / Bible Brain) are used with permission or under licence.{" "}
          <Link
            href="/credits"
            className="text-foreground/90 underline underline-offset-4 transition-colors hover:text-accent-cyan"
          >
            Full credits &amp; licences
          </Link>
          .
        </div>

        <div className="mt-7 flex flex-col items-start justify-between gap-4 border-t border-white/[0.07] pt-7 text-[12.5px] text-subtle-foreground md:flex-row md:items-center">
          <p>
            © {new Date().getFullYear()} {SITE.legalName} media · Lifestone. Free
            &amp; MIT Open Source.
          </p>
          <div className="flex items-center gap-4">
            <a
              href={SITE.socials.github}
              aria-label="GitHub"
              target="_blank"
              rel="noopener noreferrer"
              className="text-muted-foreground transition-colors hover:text-foreground"
            >
              <IconBrandGithub size={17} stroke={2} />
            </a>
            <a
              href={SITE.socials.twitter}
              aria-label="X (Twitter)"
              target="_blank"
              rel="noopener noreferrer"
              className="text-muted-foreground transition-colors hover:text-foreground"
            >
              <IconBrandX size={17} stroke={2} />
            </a>
            <a
              href={SITE.socials.linkedin}
              aria-label="LinkedIn"
              target="_blank"
              rel="noopener noreferrer"
              className="text-muted-foreground transition-colors hover:text-foreground"
            >
              <IconBrandLinkedin size={17} stroke={2} />
            </a>
            <a
              href={SITE.socials.email}
              aria-label="Email"
              className="text-muted-foreground transition-colors hover:text-foreground"
            >
              <IconMail size={17} stroke={2} />
            </a>
          </div>
        </div>
      </Container>
    </footer>
  );
}

function FooterLink({
  href,
  external,
  children,
}: {
  href: string;
  external?: boolean;
  children: React.ReactNode;
}) {
  const className =
    "text-[14px] leading-6 text-muted-foreground transition-colors hover:text-foreground";
  if (external || /^https?:|^mailto:/.test(href)) {
    return (
      <a
        href={href}
        target={external ? "_blank" : undefined}
        rel={external ? "noopener noreferrer" : undefined}
        className={className}
      >
        {children}
      </a>
    );
  }
  return (
    <Link href={href} className={className}>
      {children}
    </Link>
  );
}
