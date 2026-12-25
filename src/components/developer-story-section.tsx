import { useState } from "react"
import { toast } from "sonner"
import {
  CheckIcon,
  CoffeeIcon,
  CopyIcon,
  ExternalLinkIcon,
  GlobeIcon,
  HeartHandshakeIcon,
  MailIcon,
  Maximize2Icon,
  RotateCcwIcon,
  ShieldCheckIcon,
  ZoomInIcon,
  ZoomOutIcon,
} from "lucide-react"
import { Button } from "@/components/ui/button"
import { Badge } from "@/components/ui/badge"
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogTitle,
} from "@/components/ui/dialog"
import { openExternalUrl } from "@/lib/open-external"
import {
  DEVELOPER_PROFILE,
  DEVELOPER_STORY,
  DONATION_ACCOUNTS,
  formatAccountDetailsForClipboard,
  type DonationCurrencyCode,
} from "@/data/developer-support"
import { cn } from "@/lib/utils"

const ZOOM_STEPS = [1, 1.75, 2.5] as const

export function DeveloperStorySection() {
  const [selectedCurrency, setSelectedCurrency] = useState<DonationCurrencyCode>("USD")
  const [copiedKey, setCopiedKey] = useState<string | null>(null)
  const [photoOpen, setPhotoOpen] = useState(false)
  const [zoomStepIdx, setZoomStepIdx] = useState(0)

  const activeAccount =
    DONATION_ACCOUNTS.find((a) => a.currency === selectedCurrency) ?? DONATION_ACCOUNTS[0]
  const zoomScale = ZOOM_STEPS[zoomStepIdx]

  const copyText = async (text: string, key: string, toastLabel: string) => {
    try {
      await navigator.clipboard.writeText(text)
      setCopiedKey(key)
      toast.success(toastLabel)
      setTimeout(() => {
        setCopiedKey((prev) => (prev === key ? null : prev))
      }, 2000)
    } catch {
      toast.error("Could not copy to clipboard")
    }
  }

  const cycleTapZoom = () => {
    setZoomStepIdx((i) => (i + 1) % ZOOM_STEPS.length)
  }

  return (
    <div className="flex flex-col gap-6 pb-4">
      {/* Spacious Founder Hero Card */}
      <div className="relative overflow-hidden rounded-2xl border border-amber-500/25 bg-gradient-to-br from-amber-500/[0.07] via-card to-cyan-500/[0.06] p-5">
        <div className="grid grid-cols-1 items-center gap-5 sm:grid-cols-[168px_minmax(0,1fr)]">
          {/* Expandable Portrait Thumbnail */}
          <button
            type="button"
            onClick={() => {
              setZoomStepIdx(0)
              setPhotoOpen(true)
            }}
            aria-label="Expand and zoom developer portrait"
            className="group relative mx-auto aspect-[4/5] w-[156px] shrink-0 cursor-pointer overflow-hidden rounded-xl border border-amber-400/35 bg-black shadow-lg transition-all hover:border-amber-300/70 hover:shadow-amber-500/15 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-amber-400 sm:mx-0 sm:w-[168px]"
          >
            <img
              src={DEVELOPER_PROFILE.portraitSrc}
              alt={DEVELOPER_PROFILE.portraitAlt}
              className="h-full w-full object-cover object-top transition-transform duration-300 group-hover:scale-[1.03]"
            />
            <span className="pointer-events-none absolute inset-x-1.5 bottom-1.5 flex items-center justify-center gap-1 rounded-lg border border-white/20 bg-black/70 px-2 py-1 text-[0.62rem] font-medium text-white backdrop-blur-md transition-colors group-hover:border-amber-300/60 group-hover:text-amber-200">
              <Maximize2Icon className="size-2.5" />
              Tap to zoom
            </span>
          </button>

          {/* Identity & Primary Buy Me a Coffee Action */}
          <div className="flex flex-col gap-3 text-center sm:text-left">
            <div className="space-y-1">
              <div className="flex flex-wrap items-center justify-center gap-2 sm:justify-start">
                <Badge
                  variant="outline"
                  className="border-amber-500/40 bg-amber-500/10 text-[0.62rem] text-amber-300"
                >
                  {DEVELOPER_PROFILE.studio}
                </Badge>
                <Badge
                  variant="outline"
                  className="border-emerald-500/35 bg-emerald-500/10 text-[0.62rem] text-emerald-300"
                >
                  MIT Open Source · Free Forever
                </Badge>
              </div>
              <h3 className="pt-1 text-lg font-semibold tracking-tight text-foreground">
                {DEVELOPER_PROFILE.name}
              </h3>
              <p className="text-xs text-muted-foreground">{DEVELOPER_PROFILE.role}</p>
            </div>

            <blockquote className="rounded-xl border border-border/70 bg-background/55 px-3.5 py-2.5 text-left text-xs italic leading-relaxed text-foreground/90">
              &ldquo;{DEVELOPER_STORY.pullQuote}&rdquo;
            </blockquote>

            <div className="flex flex-wrap items-center justify-center gap-2 pt-0.5 sm:justify-start">
              <Button
                type="button"
                size="sm"
                onClick={() => void openExternalUrl(DEVELOPER_PROFILE.selarShowLoveUrl)}
                className="h-8 gap-1.5 bg-amber-500 px-3.5 text-xs font-semibold text-slate-950 shadow-sm hover:bg-amber-400"
              >
                <CoffeeIcon className="size-3.5" />
                Buy Me a Coffee (Selar)
                <ExternalLinkIcon className="size-3 opacity-80" />
              </Button>
              <Button
                type="button"
                size="sm"
                variant="outline"
                onClick={() => void openExternalUrl(DEVELOPER_PROFILE.websiteStoryUrl)}
                className="h-8 gap-1.5 text-xs"
              >
                <GlobeIcon className="size-3.5" />
                View on Website
              </Button>
              <Button
                type="button"
                size="sm"
                variant="ghost"
                onClick={() =>
                  void openExternalUrl(
                    `mailto:${DEVELOPER_PROFILE.contactEmail}?subject=${encodeURIComponent(
                      "Lifestone Sanctuary Greeting & Support"
                    )}`
                  )
                }
                className="h-8 gap-1.5 text-xs text-muted-foreground hover:text-foreground"
              >
                <MailIcon className="size-3.5" />
                Email Builder
              </Button>
            </div>
          </div>
        </div>
      </div>

      {/* Soul-Soothing Editorial Story Card */}
      <div className="rounded-2xl border border-border/80 bg-card/60 p-5 sm:p-6">
        <div className="mb-4 border-b border-border/60 pb-3">
          <p className="text-[0.65rem] font-semibold uppercase tracking-[0.18em] text-amber-400">
            The Vision &amp; Journey
          </p>
          <h4 className="mt-1 text-base font-semibold tracking-tight text-foreground">
            {DEVELOPER_STORY.title}
          </h4>
        </div>

        <div className="space-y-3.5 text-[0.8125rem] leading-[1.72] text-foreground/90">
          {DEVELOPER_STORY.paragraphs.map((paragraph, idx) => (
            <p key={idx} className="text-pretty">
              {paragraph}
            </p>
          ))}
        </div>

        <div className="mt-5 flex items-center justify-between border-t border-border/60 pt-3.5 text-xs text-muted-foreground">
          <span className="font-medium text-foreground">
            — {DEVELOPER_PROFILE.name}
          </span>
          <span>{DEVELOPER_PROFILE.studio}</span>
        </div>
      </div>

      {/* Global & Local Voluntary Support Hub */}
      <div className="rounded-2xl border border-cyan-500/25 bg-cyan-500/[0.04] p-5 sm:p-6">
        <div className="flex flex-wrap items-start justify-between gap-3">
          <div className="space-y-1">
            <div className="flex items-center gap-2">
              <HeartHandshakeIcon className="size-4 text-cyan-400" />
              <h4 className="text-sm font-semibold text-foreground">
                Support the Developer — Buy a Coffee Anywhere in the World
              </h4>
            </div>
            <p className="max-w-2xl text-xs leading-relaxed text-muted-foreground">
              Give instantly by card or local payment via{" "}
              <strong className="text-foreground">Selar Show Love</strong> (supports
              USD, GBP, EUR, NGN &amp; more), or use any direct bank account below.
            </p>
          </div>

          <Button
            type="button"
            size="sm"
            onClick={() => void openExternalUrl(DEVELOPER_PROFILE.selarShowLoveUrl)}
            className="h-8 gap-1.5 bg-amber-500 px-3.5 text-xs font-semibold text-slate-950 hover:bg-amber-400"
          >
            <CoffeeIcon className="size-3.5" />
            Give via Selar (Card / Any Currency)
            <ExternalLinkIcon className="size-3" />
          </Button>
        </div>

        {/* Currency Switcher: USD · GBP · EUR · NGN */}
        <div className="mt-4 flex flex-wrap items-center justify-between gap-2 border-t border-border/60 pt-4">
          <div
            role="tablist"
            aria-label="Direct transfer currency"
            className="inline-flex flex-wrap gap-1.5 rounded-xl border border-border/80 bg-background/60 p-1"
          >
            {DONATION_ACCOUNTS.map((acct) => {
              const active = acct.currency === selectedCurrency
              return (
                <button
                  key={acct.currency}
                  type="button"
                  role="tab"
                  aria-selected={active}
                  onClick={() => setSelectedCurrency(acct.currency)}
                  className={cn(
                    "cursor-pointer rounded-lg px-3 py-1.5 text-xs font-semibold transition-colors",
                    active
                      ? "bg-primary text-primary-foreground shadow-xs"
                      : "text-muted-foreground hover:bg-muted/60 hover:text-foreground"
                  )}
                >
                  {acct.badge}
                </button>
              )
            })}
          </div>

          <Button
            type="button"
            size="xs"
            variant="outline"
            onClick={() =>
              void copyText(
                formatAccountDetailsForClipboard(activeAccount),
                `all-${activeAccount.currency}`,
                `Copied all ${activeAccount.currency} account details`
              )
            }
            className="h-7 gap-1.5 text-xs"
          >
            {copiedKey === `all-${activeAccount.currency}` ? (
              <>
                <CheckIcon className="size-3 text-emerald-400" />
                Copied All
              </>
            ) : (
              <>
                <CopyIcon className="size-3" />
                Copy All {activeAccount.currency} Details
              </>
            )}
          </Button>
        </div>

        <p className="mt-2.5 text-[0.7rem] text-muted-foreground">
          <strong className="text-foreground/90">{activeAccount.railLabel}:</strong>{" "}
          {activeAccount.note}
        </p>

        {/* Copyable Bank Fields Grid */}
        <div className="mt-3 grid grid-cols-1 gap-2 sm:grid-cols-2">
          {activeAccount.fields.map((field) => {
            const fieldKey = `${activeAccount.currency}-${field.label}`
            const isCopied = copiedKey === fieldKey
            return (
              <div
                key={fieldKey}
                className="flex items-center justify-between gap-2 rounded-xl border border-border/70 bg-background/70 px-3 py-2"
              >
                <div className="min-w-0">
                  <p className="text-[0.625rem] uppercase tracking-wider text-muted-foreground">
                    {field.label}
                  </p>
                  <p
                    className={cn(
                      "truncate text-xs font-medium text-foreground",
                      field.mono && "font-mono tracking-tight"
                    )}
                  >
                    {field.value}
                  </p>
                </div>
                <Button
                  type="button"
                  size="icon-xs"
                  variant="ghost"
                  title={`Copy ${field.label}`}
                  onClick={() =>
                    void copyText(
                      field.value,
                      fieldKey,
                      `Copied ${field.label}`
                    )
                  }
                  className="h-7 w-7 shrink-0"
                >
                  {isCopied ? (
                    <CheckIcon className="size-3.5 text-emerald-400" />
                  ) : (
                    <CopyIcon className="size-3.5 text-muted-foreground" />
                  )}
                </Button>
              </div>
            )
          })}
        </div>

        {/* Strict Open-Licence Stewardship Notice */}
        <div className="mt-4 flex items-start gap-2 rounded-xl border border-emerald-500/25 bg-emerald-500/[0.06] px-3.5 py-2.5 text-[0.68rem] leading-relaxed text-muted-foreground">
          <ShieldCheckIcon className="mt-0.5 size-3.5 shrink-0 text-emerald-400" />
          <span>{DEVELOPER_STORY.stewardshipNotice}</span>
        </div>
      </div>

      {/* Expandable Tap-to-Zoom Portrait Modal */}
      <Dialog open={photoOpen} onOpenChange={setPhotoOpen}>
        <DialogContent className="flex max-h-[92vh] w-[92vw] flex-col gap-3 overflow-hidden border-white/15 bg-slate-950/96 p-4 sm:max-w-2xl">
          <div className="flex items-center justify-between gap-2 pr-7">
            <div>
              <DialogTitle className="text-sm font-semibold text-foreground">
                {DEVELOPER_PROFILE.name}
              </DialogTitle>
              <DialogDescription className="text-xs text-muted-foreground">
                Tap or click the portrait to zoom ({Math.round(zoomScale * 100)}%)
              </DialogDescription>
            </div>
            <div className="flex items-center gap-1">
              <Button
                type="button"
                size="icon-xs"
                variant="outline"
                disabled={zoomStepIdx === 0}
                onClick={() => setZoomStepIdx((i) => Math.max(0, i - 1))}
                title="Zoom out"
                className="h-7 w-7"
              >
                <ZoomOutIcon className="size-3.5" />
              </Button>
              <Button
                type="button"
                size="icon-xs"
                variant="outline"
                disabled={zoomStepIdx === ZOOM_STEPS.length - 1}
                onClick={() =>
                  setZoomStepIdx((i) => Math.min(ZOOM_STEPS.length - 1, i + 1))
                }
                title="Zoom in"
                className="h-7 w-7"
              >
                <ZoomInIcon className="size-3.5" />
              </Button>
              {zoomStepIdx > 0 && (
                <Button
                  type="button"
                  size="icon-xs"
                  variant="ghost"
                  onClick={() => setZoomStepIdx(0)}
                  title="Reset zoom"
                  className="h-7 w-7"
                >
                  <RotateCcwIcon className="size-3.5" />
                </Button>
              )}
            </div>
          </div>

          <div className="flex min-h-0 flex-1 items-center justify-center overflow-auto rounded-xl border border-white/10 bg-black p-2">
            <img
              src={DEVELOPER_PROFILE.portraitSrc}
              alt={DEVELOPER_PROFILE.portraitAlt}
              onClick={cycleTapZoom}
              style={{
                width: zoomScale === 1 ? "auto" : `${Math.round(zoomScale * 100)}%`,
                maxWidth: zoomScale === 1 ? "100%" : "none",
                maxHeight: zoomScale === 1 ? "74vh" : "none",
              }}
              className={cn(
                "select-none rounded-lg object-contain transition-all duration-200",
                zoomStepIdx < ZOOM_STEPS.length - 1 ? "cursor-zoom-in" : "cursor-zoom-out"
              )}
            />
          </div>
        </DialogContent>
      </Dialog>
    </div>
  )
}
