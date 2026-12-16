import { IconCheck, IconMinus } from "@tabler/icons-react";
import { Container } from "../ui/container";
import { Reveal } from "../ui/reveal";

type CellValue = { label: string; positive?: boolean; muted?: boolean };

interface MatrixRow {
  feature: string;
  lifestone: CellValue;
  propresenter: CellValue;
  easyworship: CellValue;
  proclaim: CellValue;
}

const ROWS: readonly MatrixRow[] = [
  {
    feature: "Price & licensing",
    lifestone: { label: "$0 forever (MIT)", positive: true },
    propresenter: { label: "Paid subscription" },
    easyworship: { label: "Paid subscription" },
    proclaim: { label: "Paid subscription" },
  },
  {
    feature: "Offline voice-to-Scripture AI",
    lifestone: { label: "Bundled offline", positive: true },
    propresenter: { label: "Not bundled", muted: true },
    easyworship: { label: "Not bundled", muted: true },
    proclaim: { label: "Not bundled", muted: true },
  },
  {
    feature: "Low-spec Pentium / Celeron build",
    lifestone: { label: "Lite (~47 MB)", positive: true },
    propresenter: { label: "Heavier spec", muted: true },
    easyworship: { label: "Standard spec", muted: true },
    proclaim: { label: "Cloud-heavy", muted: true },
  },
  {
    feature: "438 offline World Mode Bibles",
    lifestone: { label: "Free · monthly sync", positive: true },
    propresenter: { label: "Paid add-ons" },
    easyworship: { label: "Paid add-ons" },
    proclaim: { label: "Account-tied" },
  },
  {
    feature: "Audio Mode & HDMI routing",
    lifestone: { label: "147+ languages", positive: true },
    propresenter: { label: "Manual audio", muted: true },
    easyworship: { label: "Manual audio", muted: true },
    proclaim: { label: "Manual audio", muted: true },
  },
  {
    feature: "HDMI auto-detect & NDI alpha",
    lifestone: { label: "Built-in", positive: true },
    propresenter: { label: "Supported" },
    easyworship: { label: "Supported" },
    proclaim: { label: "Supported" },
  },
  {
    feature: "Smart delta in-app updates",
    lifestone: { label: "~19–24 MB", positive: true },
    propresenter: { label: "Full installer", muted: true },
    easyworship: { label: "Full installer", muted: true },
    proclaim: { label: "Full installer", muted: true },
  },
];

export function ComparisonSection() {
  return (
    <section
      id="why-lifestone"
      aria-labelledby="comparison-heading"
      className="relative py-20 lg:py-28"
    >
      <Container className="flex flex-col items-center gap-10 lg:gap-12">
        <Reveal className="flex flex-col items-center text-center">
          <p className="text-[12px] font-semibold uppercase tracking-[0.22em] text-accent-cyan">
            Honest Comparison
          </p>
          <h2
            id="comparison-heading"
            className="mt-3 max-w-[740px] text-balance text-[34px] font-medium leading-[1.08] tracking-[-0.035em] text-foreground sm:text-[46px]"
          >
            Built for every church, not only big budgets.
          </h2>
        </Reveal>

        <Reveal className="w-full max-w-[1000px]">
          <div className="glass-card overflow-hidden rounded-2xl">
            <div className="overflow-x-auto">
              <table className="w-full min-w-[640px] border-collapse text-left text-[13.5px]">
                <thead>
                  <tr className="border-b border-white/10 bg-white/[0.03] text-[12px] font-semibold uppercase tracking-wider text-muted-foreground">
                    <th className="px-5 py-4">Capability</th>
                    <th className="bg-accent-cyan/[0.08] px-5 py-4 text-accent-cyan">
                      Lifestone ($0)
                    </th>
                    <th className="px-5 py-4">ProPresenter</th>
                    <th className="px-5 py-4">EasyWorship</th>
                    <th className="px-5 py-4">Proclaim</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-white/[0.07]">
                  {ROWS.map((row) => (
                    <tr
                      key={row.feature}
                      className="transition-colors hover:bg-white/[0.02]"
                    >
                      <td className="px-5 py-3.5 font-medium text-foreground/90">
                        {row.feature}
                      </td>
                      <td className="bg-accent-cyan/[0.05] px-5 py-3.5 font-semibold text-foreground">
                        <span className="inline-flex items-center gap-2">
                          <IconCheck
                            size={15}
                            stroke={2.5}
                            className="shrink-0 text-emerald-400"
                            aria-hidden
                          />
                          <span>{row.lifestone.label}</span>
                        </span>
                      </td>
                      <OtherCell cell={row.propresenter} />
                      <OtherCell cell={row.easyworship} />
                      <OtherCell cell={row.proclaim} />
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          </div>
          <p className="mt-3 text-center text-[11.5px] text-subtle-foreground">
            Summary reflects typical default church plans; all third-party product
            names belong to their respective owners.
          </p>
        </Reveal>
      </Container>
    </section>
  );
}

function OtherCell({ cell }: { cell: CellValue }) {
  return (
    <td
      className={
        cell.muted
          ? "px-5 py-3.5 text-subtle-foreground"
          : "px-5 py-3.5 text-muted-foreground"
      }
    >
      <span className="inline-flex items-center gap-1.5">
        {cell.muted && (
          <IconMinus size={13} className="shrink-0 opacity-60" aria-hidden />
        )}
        <span>{cell.label}</span>
      </span>
    </td>
  );
}
