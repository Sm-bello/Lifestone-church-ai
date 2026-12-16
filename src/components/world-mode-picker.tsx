import { useEffect, useMemo, useState } from "react"
import { open as openFileDialog } from "@tauri-apps/plugin-dialog"
import { toast } from "sonner"
import {
  GlobeIcon,
  DownloadIcon,
  CheckCircle2Icon,
  FolderInputIcon,
  RefreshCwIcon,
  Trash2Icon,
  AlertTriangleIcon,
  ShieldCheckIcon,
  ShieldAlertIcon,
  MicIcon,
  PauseIcon,
  XIcon,
  WifiOffIcon,
  BookOpenIcon,
  Loader2Icon,
} from "lucide-react"
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogHeader,
  DialogTitle,
} from "@/components/ui/dialog"
import { Button } from "@/components/ui/button"
import { Badge } from "@/components/ui/badge"
import { Input } from "@/components/ui/input"
import { ScrollArea } from "@/components/ui/scroll-area"
import { Switch } from "@/components/ui/switch"
import { useWorldStore } from "@/stores/world-store"
import {
  getAvailablePackUpdates,
  isPackUpdateAvailable,
} from "@/lib/world-pack-updates"
import {
  WORLD_COUNTRY_SUGGESTIONS,
  WORLD_LANGUAGE_LABELS,
  formatBytesCompact,
  getCoverageBadgeLabel,
} from "@/data/world-regions"
import type { WorldCatalogEntry, WorldPackManifest } from "@/types/world"

export function WorldModePicker() {
  const isOpen = useWorldStore((s) => s.isPickerOpen)
  const enabled = useWorldStore((s) => s.enabled)
  const country = useWorldStore((s) => s.country)
  const language = useWorldStore((s) => s.language)
  const activePackId = useWorldStore((s) => s.activePackId)
  const installedPacks = useWorldStore((s) => s.installedPacks)
  const catalog = useWorldStore((s) => s.catalog)
  const catalogFromCache = useWorldStore((s) => s.catalogFromCache)
  const catalogError = useWorldStore((s) => s.catalogError)
  const isCatalogLoading = useWorldStore((s) => s.isCatalogLoading)
  const autoUpdateInstalledPacks = useWorldStore((s) => s.autoUpdateInstalledPacks)
  const isAutoUpdatingPacks = useWorldStore((s) => s.isAutoUpdatingPacks)
  const autoUpdateDeferredReason = useWorldStore((s) => s.autoUpdateDeferredReason)
  const progressByPack = useWorldStore((s) => s.downloadProgressByPackId)
  const importPreview = useWorldStore((s) => s.importPreview)
  const importError = useWorldStore((s) => s.importError)
  const isInspectingImport = useWorldStore((s) => s.isInspectingImport)

  const [countrySearch, setCountrySearch] = useState("")
  const [languageSearch, setLanguageSearch] = useState("")
  const [confirmDownload, setConfirmDownload] = useState<WorldCatalogEntry | null>(null)
  const [confirmDeleteId, setConfirmDeleteId] = useState<string | null>(null)
  const [unwrappedPack, setUnwrappedPack] = useState<WorldPackManifest | null>(null)
  const [confirmUpdateAll, setConfirmUpdateAll] = useState(false)

  const availableUpdates = useMemo(
    () => getAvailablePackUpdates(installedPacks, catalog),
    [installedPacks, catalog]
  )
  const totalUpdateBytes = useMemo(
    () => availableUpdates.reduce((sum, u) => sum + u.latest.sizeBytes, 0),
    [availableUpdates]
  )

  useEffect(() => {
    if (isOpen && !catalog && !isCatalogLoading) {
      void useWorldStore.getState().fetchCatalog()
    }
  }, [isOpen, catalog, isCatalogLoading])

  const allCountries = useMemo(() => {
    const byCode = new Map<string, { code: string; name: string; suggestedLanguages: string[] }>()
    for (const c of WORLD_COUNTRY_SUGGESTIONS) {
      byCode.set(c.code.toUpperCase(), {
        code: c.code.toUpperCase(),
        name: c.name,
        suggestedLanguages: [...c.suggestedLanguages],
      })
    }
    let displayNames: Intl.DisplayNames | null = null
    try {
      displayNames = new Intl.DisplayNames(["en"], { type: "region" })
    } catch {
      displayNames = null
    }
    for (const entry of [...installedPacks, ...(catalog?.packs ?? [])]) {
      for (const rawCode of entry.countries ?? []) {
        const code = rawCode.toUpperCase()
        if (!/^[A-Z]{2}$/.test(code) || code === "ZZ") continue
        let item = byCode.get(code)
        if (!item) {
          item = {
            code,
            name: displayNames?.of(code) || code,
            suggestedLanguages: [],
          }
          byCode.set(code, item)
        }
        const lang = entry.language.toLowerCase()
        if (!item.suggestedLanguages.includes(lang)) {
          item.suggestedLanguages.push(lang)
        }
      }
    }
    return Array.from(byCode.values()).sort((a, b) => a.name.localeCompare(b.name))
  }, [installedPacks, catalog])

  const selectedCountryMeta = useMemo(
    () =>
      allCountries.find(
        (c) => c.code.toUpperCase() === (country ?? "").toUpperCase()
      ) ?? null,
    [allCountries, country]
  )

  const filteredCountries = useMemo(() => {
    const q = countrySearch.trim().toLowerCase()
    if (!q) return allCountries
    return allCountries.filter(
      (c) => c.name.toLowerCase().includes(q) || c.code.toLowerCase().includes(q)
    )
  }, [allCountries, countrySearch])

  const languageChoices = useMemo(() => {
    const map = new Map<
      string,
      { code: string; name: string; nativeName: string; installedCount: number; catalogCount: number }
    >()

    const ensure = (code: string, name?: string, nativeName?: string) => {
      const k = code.toLowerCase()
      const known = WORLD_LANGUAGE_LABELS[k]
      if (!map.has(k)) {
        map.set(k, {
          code: k,
          name: name || known?.name || code.toUpperCase(),
          nativeName: nativeName || known?.nativeName || name || code.toUpperCase(),
          installedCount: 0,
          catalogCount: 0,
        })
      }
      return map.get(k)!
    }

    for (const p of installedPacks) {
      const entry = ensure(p.language, undefined, p.languageName)
      entry.installedCount += 1
    }
    for (const c of catalog?.packs ?? []) {
      const entry = ensure(c.language, undefined, c.languageName)
      entry.catalogCount += 1
    }
    if (selectedCountryMeta) {
      for (const code of selectedCountryMeta.suggestedLanguages) {
        if (map.has(code) || (catalog?.packs.length ?? 0) === 0) {
          ensure(code)
        }
      }
    }

    let list = Array.from(map.values())
    const q = languageSearch.trim().toLowerCase()
    if (q) {
      list = list.filter(
        (l) =>
          l.code.includes(q) ||
          l.name.toLowerCase().includes(q) ||
          l.nativeName.toLowerCase().includes(q)
      )
    }

    const suggestedOrder = selectedCountryMeta?.suggestedLanguages ?? []
    list.sort((a, b) => {
      if (language && a.code === language.toLowerCase()) return -1
      if (language && b.code === language.toLowerCase()) return 1
      const aIdx = suggestedOrder.indexOf(a.code)
      const bIdx = suggestedOrder.indexOf(b.code)
      if (aIdx !== -1 && bIdx !== -1) return aIdx - bIdx
      if (aIdx !== -1) return -1
      if (bIdx !== -1) return 1
      if (a.installedCount !== b.installedCount) return b.installedCount - a.installedCount
      return a.nativeName.localeCompare(b.nativeName)
    })
    return list
  }, [installedPacks, catalog, selectedCountryMeta, languageSearch, language])

  const visibleInstalledPacks = useMemo(() => {
    if (!language) return installedPacks
    return installedPacks.filter((p) => p.language.toLowerCase() === language.toLowerCase())
  }, [installedPacks, language])

  const catalogById = useMemo(() => {
    const m = new Map<string, WorldCatalogEntry>()
    for (const entry of catalog?.packs ?? []) {
      m.set(entry.id, entry)
    }
    return m
  }, [catalog])

  const installedIds = useMemo(() => new Set(installedPacks.map((p) => p.id)), [installedPacks])

  const visibleDownloadablePacks = useMemo(() => {
    const entries = catalog?.packs ?? []
    return entries.filter((entry) => {
      if (installedIds.has(entry.id)) return false
      if (language && entry.language.toLowerCase() !== language.toLowerCase()) return false
      if (!language && country) {
        return entry.countries.some((c) => c.toUpperCase() === country.toUpperCase())
      }
      return true
    })
  }, [catalog, installedIds, language, country])

  const handleSelectCountry = async (code: string | null) => {
    if (!code) {
      await useWorldStore.getState().selectCountry(null)
      return
    }
    const meta = allCountries.find((c) => c.code === code)
    const currentLang = useWorldStore.getState().language
    const suggested =
      currentLang && meta?.suggestedLanguages.includes(currentLang)
        ? currentLang
        : meta?.suggestedLanguages[0] ?? currentLang
    await useWorldStore.getState().selectCountry(code, suggested ?? null)
  }

  const handleBrowseImportFile = async () => {
    try {
      const selected = await openFileDialog({
        multiple: false,
        title: "Import World Mode Bible Pack (.sqlite)",
        filters: [{ name: "Lifestone Bible Pack", extensions: ["sqlite"] }],
      })
      if (typeof selected === "string" && selected.trim()) {
        await useWorldStore.getState().inspectImportFile(selected)
      }
    } catch (err) {
      toast.error("Could not open file picker", {
        description: err instanceof Error ? err.message : String(err),
      })
    }
  }

  const handleConfirmDownload = async (entry: WorldCatalogEntry) => {
    setConfirmDownload(null)
    const installed = await useWorldStore.getState().downloadPack(entry)
    if (installed) {
      setUnwrappedPack(installed)
      toast.success(`Unwrapped ${installed.abbreviation} — ${installed.name}`, {
        description: "Verified SHA-256 checksum & unpacked offline. Ready to browse chapters & verses!",
      })
    } else {
      const err = useWorldStore.getState().downloadProgressByPackId[entry.id]?.error
      if (err) {
        toast.error(`Download issue for ${entry.abbreviation}`, { description: err })
      }
    }
  }

  const handleAcceptImport = async () => {
    const installed = await useWorldStore.getState().acceptImportPack()
    if (installed) {
      setUnwrappedPack(installed)
      toast.success(`Unwrapped ${installed.abbreviation} (${installed.name})`, {
        description: `Verified ${installed.verseCount.toLocaleString()} verses in quarantine — saved 100% offline.`,
      })
    }
  }

  const handleDeletePack = async (pack: WorldPackManifest) => {
    if (confirmDeleteId !== pack.id) {
      setConfirmDeleteId(pack.id)
      return
    }
    setConfirmDeleteId(null)
    await useWorldStore.getState().deletePack(pack.id)
    toast.info(`Removed ${pack.abbreviation} (${pack.name}) from World Mode`)
  }

  return (
    <Dialog
      open={isOpen}
      onOpenChange={(open) => useWorldStore.getState().setPickerOpen(open)}
    >
      <DialogContent className="flex max-h-[84vh] w-[90vw] flex-col gap-4 overflow-hidden p-5 sm:max-w-5xl sm:p-6">
        {/* Top Bar: Title + Step Pills + Return to Normal */}
        <DialogHeader className="shrink-0 space-y-3 border-b border-border/60 pb-3.5 pr-8">
          <div className="flex flex-wrap items-center justify-between gap-3">
            <div className="flex items-center gap-3">
              <div className="flex size-10 shrink-0 items-center justify-center rounded-xl bg-emerald-500/15 text-emerald-400 ring-1 ring-emerald-500/30">
                <GlobeIcon className="size-5" />
              </div>
              <div>
                <DialogTitle className="text-base font-semibold tracking-tight sm:text-lg">
                  World Mode — Regional Languages &amp; Offline Bible Packs
                </DialogTitle>
                <DialogDescription className="text-xs text-muted-foreground">
                  Zero API keys required. Pick your country or language, unwrap a Bible pack once onto your PC, and project 100% offline forever.
                </DialogDescription>
              </div>
            </div>

            {enabled && (
              <Button
                size="sm"
                variant="outline"
                className="h-8 gap-1.5 border-border/80 px-3 text-xs"
                onClick={() => {
                  void useWorldStore.getState().toggleWorldMode(false)
                  useWorldStore.getState().setPickerOpen(false)
                }}
              >
                Exit to Default Lifestone
              </Button>
            )}
          </div>

          {/* Spacious Horizontal 3-Step Strip */}
          <div className="grid grid-cols-1 gap-2.5 sm:grid-cols-3">
            <div className="flex items-center gap-2.5 rounded-lg border border-emerald-500/20 bg-emerald-500/5 px-3 py-2 text-xs">
              <span className="flex size-5 shrink-0 items-center justify-center rounded-full bg-emerald-500/20 font-mono text-[0.65rem] font-bold text-emerald-300">
                1
              </span>
              <span className="text-muted-foreground">
                <strong className="text-foreground">Country / Language:</strong> Pick a language or tap a country shortcut.
              </span>
            </div>
            <div className="flex items-center gap-2.5 rounded-lg border border-emerald-500/20 bg-emerald-500/5 px-3 py-2 text-xs">
              <span className="flex size-5 shrink-0 items-center justify-center rounded-full bg-emerald-500/20 font-mono text-[0.65rem] font-bold text-emerald-300">
                2
              </span>
              <span className="text-muted-foreground">
                <strong className="text-foreground">Download &amp; Unwrap:</strong> Verified &amp; saved 100% offline on your PC.
              </span>
            </div>
            <div className="flex items-center gap-2.5 rounded-lg border border-emerald-500/20 bg-emerald-500/5 px-3 py-2 text-xs">
              <span className="flex size-5 shrink-0 items-center justify-center rounded-full bg-emerald-500/20 font-mono text-[0.65rem] font-bold text-emerald-300">
                3
              </span>
              <span className="text-muted-foreground">
                <strong className="text-foreground">Read &amp; Project:</strong> Open chapters &amp; verses or return to Normal Mode.
              </span>
            </div>
          </div>
        </DialogHeader>

        {/* Contextual Action Banners (only shown when active) */}
        {unwrappedPack && (
          <div className="flex shrink-0 flex-wrap items-center justify-between gap-3 rounded-xl border border-emerald-500/50 bg-emerald-500/15 px-4 py-2.5 text-xs">
            <div className="flex items-center gap-2.5">
              <CheckCircle2Icon className="size-5 shrink-0 text-emerald-400" />
              <div>
                <p className="font-semibold text-foreground">
                  Pack Unwrapped &amp; Ready Offline: {unwrappedPack.name} ({unwrappedPack.abbreviation})
                </p>
                <p className="text-[0.7rem] text-emerald-200/85">
                  {unwrappedPack.bookCount} books · {unwrappedPack.verseCount.toLocaleString()} verses saved on your PC.
                </p>
              </div>
            </div>
            <Button
              size="sm"
              className="h-8 gap-1.5 bg-emerald-600 px-3.5 text-xs text-white hover:bg-emerald-500"
              onClick={() => {
                setUnwrappedPack(null)
                useWorldStore.getState().setPickerOpen(false)
              }}
            >
              <BookOpenIcon className="size-3.5" />
              Open Chapters &amp; Verses
            </Button>
          </div>
        )}

        {importError && (
          <div className="flex shrink-0 items-start gap-2.5 rounded-xl border border-destructive/50 bg-destructive/10 px-3.5 py-2.5 text-xs text-destructive">
            <ShieldAlertIcon className="mt-0.5 size-4 shrink-0" />
            <div className="min-w-0 flex-1">
              <p className="font-semibold">Imported pack blocked by security check</p>
              <p className="opacity-90">{importError}</p>
            </div>
            <Button
              size="icon-xs"
              variant="ghost"
              className="h-6 w-6"
              onClick={() => useWorldStore.getState().clearImportState()}
            >
              <XIcon className="size-3.5" />
            </Button>
          </div>
        )}

        {importPreview && (
          <div className="shrink-0 space-y-2 rounded-xl border border-emerald-500/40 bg-emerald-500/10 p-3.5">
            <div className="flex items-start justify-between gap-2">
              <div className="flex items-center gap-2">
                <ShieldCheckIcon className="size-4.5 text-emerald-400" />
                <div>
                  <p className="text-xs font-semibold text-foreground">
                    Quarantine Verified: {importPreview.inspection.manifest.name} ({importPreview.inspection.manifest.abbreviation})
                  </p>
                  <p className="text-[0.68rem] text-muted-foreground">
                    From <span className="font-mono">{importPreview.originalFilename}</span> ·{" "}
                    {importPreview.inspection.manifest.bookCount} books ·{" "}
                    {importPreview.inspection.manifest.verseCount.toLocaleString()} verses · v{importPreview.inspection.manifest.packVersion}
                  </p>
                </div>
              </div>
              <div className="flex items-center gap-2">
                <Button
                  size="sm"
                  variant="ghost"
                  className="h-7 text-xs"
                  onClick={() => void useWorldStore.getState().rejectImportPreview()}
                >
                  Discard
                </Button>
                <Button
                  size="sm"
                  className="h-7 gap-1.5 text-xs"
                  onClick={() => void handleAcceptImport()}
                >
                  <ShieldCheckIcon className="size-3.5" />
                  Trust &amp; Unwrap Pack
                </Button>
              </div>
            </div>
          </div>
        )}

        {confirmDownload && (
          <div className="flex shrink-0 flex-wrap items-center justify-between gap-3 rounded-xl border border-amber-500/45 bg-amber-500/10 px-4 py-3 text-xs">
            <div className="flex items-start gap-2.5 max-w-2xl">
              <AlertTriangleIcon className="mt-0.5 size-4 shrink-0 text-amber-400" />
              <div className="space-y-0.5">
                <p className="font-semibold text-foreground">
                  Unwrap {confirmDownload.abbreviation} — {confirmDownload.name} ({formatBytesCompact(confirmDownload.sizeBytes)})?
                </p>
                <p className="text-muted-foreground">
                  {confirmDownload.bookCount} books ({getCoverageBadgeLabel(confirmDownload.coverage).label}). Works 100% offline once downloaded—be mindful on metered mobile data.
                </p>
              </div>
            </div>
            <div className="flex items-center gap-2">
              <Button
                size="sm"
                variant="ghost"
                className="h-8 text-xs"
                onClick={() => setConfirmDownload(null)}
              >
                Cancel
              </Button>
              <Button
                size="sm"
                className="h-8 gap-1.5 px-3.5 text-xs"
                onClick={() => void handleConfirmDownload(confirmDownload)}
              >
                <DownloadIcon className="size-3.5" />
                Download &amp; Unwrap ({formatBytesCompact(confirmDownload.sizeBytes)})
              </Button>
            </div>
          </div>
        )}

        {/* Spacious 2-Column Workspace */}
        <div className="grid min-h-0 flex-1 grid-cols-1 gap-5 overflow-hidden lg:grid-cols-12">
          {/* LEFT PANE: Country Shortcut + Language Explorer */}
          <div className="flex min-h-0 flex-col gap-3.5 overflow-y-auto custom-scroll pr-1 lg:col-span-5">
            {/* Country Shortcut */}
            <div className="space-y-2.5 rounded-xl border border-border/70 bg-muted/15 p-3.5">
              <div className="flex items-center justify-between gap-2">
                <div>
                  <p className="text-xs font-semibold text-foreground">Country Shortcut</p>
                  <p className="text-[0.68rem] text-muted-foreground">
                    Optional — highlights languages spoken in that country
                  </p>
                </div>
                {country && (
                  <Button
                    size="xs"
                    variant="ghost"
                    className="h-6 px-2 text-[0.68rem] text-emerald-300 hover:text-emerald-200"
                    onClick={() => void handleSelectCountry(null)}
                  >
                    Clear ({country})
                  </Button>
                )}
              </div>

              <Input
                value={countrySearch}
                onChange={(e) => setCountrySearch(e.target.value)}
                placeholder="Filter country (e.g. Nigeria, Ghana, Kenya, Brazil)..."
                className="h-8 text-xs"
              />

              <div className="flex max-h-24 flex-wrap gap-1.5 overflow-y-auto custom-scroll pr-1">
                {filteredCountries.slice(0, countrySearch.trim() ? 36 : 18).map((c) => {
                  const active = country?.toUpperCase() === c.code.toUpperCase()
                  return (
                    <Button
                      key={c.code}
                      size="xs"
                      variant={active ? "secondary" : "outline"}
                      className={`h-7 gap-1 px-2.5 text-[0.7rem] ${
                        active
                          ? "border-emerald-500/50 bg-emerald-500/15 text-emerald-300"
                          : "border-border/60 bg-background/40 text-muted-foreground hover:text-foreground"
                      }`}
                      onClick={() => void handleSelectCountry(c.code)}
                    >
                      <span className="font-mono text-[0.62rem] opacity-70">{c.code}</span>
                      <span>{c.name}</span>
                    </Button>
                  )
                })}
              </div>
            </div>

            {/* Language-First Explorer */}
            <div className="flex min-h-[180px] flex-1 flex-col gap-2.5 rounded-xl border border-border/70 bg-muted/15 p-3.5">
              <div className="flex flex-wrap items-center justify-between gap-2">
                <div className="flex items-center gap-2">
                  <span className="text-xs font-semibold text-foreground">
                    1. Language ({languageChoices.length})
                  </span>
                  {selectedCountryMeta && (
                    <Badge variant="outline" className="border-emerald-500/35 bg-emerald-500/10 text-[0.62rem] text-emerald-300">
                      Suggested for {selectedCountryMeta.name}
                    </Badge>
                  )}
                </div>
              </div>

              <Input
                value={languageSearch}
                onChange={(e) => setLanguageSearch(e.target.value)}
                placeholder="Search language (e.g. Hausa, Igbo, Yoruba, Arabic, Spanish)..."
                className="h-8 text-xs"
              />

              <div className="flex flex-1 flex-wrap content-start gap-1.5 overflow-y-auto custom-scroll pr-1">
                <Button
                  size="xs"
                  variant={language === null ? "default" : "outline"}
                  className="h-7 px-2.5 text-xs"
                  onClick={() => void useWorldStore.getState().selectLanguage(null)}
                >
                  All Languages
                </Button>
                {languageChoices.slice(0, languageSearch.trim() ? 80 : 36).map((lang) => {
                  const isSelected = language?.toLowerCase() === lang.code.toLowerCase()
                  const isSuggested =
                    selectedCountryMeta?.suggestedLanguages.includes(lang.code) ?? false
                  return (
                    <Button
                      key={lang.code}
                      size="xs"
                      variant={isSelected ? "default" : "outline"}
                      className={`h-7 gap-1.5 px-2.5 text-xs ${
                        !isSelected && isSuggested
                          ? "border-emerald-500/40 bg-emerald-500/8 text-emerald-200"
                          : ""
                      }`}
                      onClick={() => void useWorldStore.getState().selectLanguage(lang.code)}
                    >
                      <span>{lang.nativeName}</span>
                      <span className="font-mono text-[0.6rem] opacity-70 uppercase">
                        {lang.code}
                      </span>
                      {lang.installedCount > 0 && (
                        <Badge variant="secondary" className="h-4 px-1 text-[0.58rem]">
                          {lang.installedCount}
                        </Badge>
                      )}
                    </Button>
                  )
                })}
              </div>
            </div>

            {/* Compact Speech Note */}
            <div className="flex items-center gap-2 rounded-lg border border-border/60 bg-muted/20 px-3 py-2 text-[0.7rem] text-muted-foreground">
              <MicIcon className="size-3.5 shrink-0 text-amber-400" />
              <span>
                <strong className="text-foreground/90">English speech recognition:</strong> Spoken English references map automatically to your active regional Bible pack.
              </span>
            </div>
          </div>

          {/* RIGHT PANE: Spacious Bible Packs List */}
          <div className="flex min-h-0 flex-col gap-3 overflow-hidden rounded-xl border border-border/70 bg-muted/10 p-3.5 lg:col-span-7">
            <div className="flex shrink-0 flex-wrap items-center justify-between gap-2 border-b border-border/50 pb-2.5">
              <div className="flex flex-wrap items-center gap-2">
                <span className="text-xs font-semibold text-foreground">
                  2. Bible Packs ({visibleInstalledPacks.length} installed, {visibleDownloadablePacks.length} available)
                </span>
                {catalogFromCache && (
                  <Badge variant="outline" className="gap-1 border-emerald-500/30 text-[0.6rem] text-emerald-300">
                    <WifiOffIcon className="size-2.5" />
                    Offline Catalog Ready
                  </Badge>
                )}
              </div>

              <div className="flex items-center gap-1.5">
                <Button
                  size="xs"
                  variant="outline"
                  className="h-7 gap-1.5 px-2.5 text-xs"
                  disabled={isInspectingImport}
                  onClick={() => void handleBrowseImportFile()}
                  title="Safely inspect and import a .sqlite Bible pack from USB drive or WhatsApp"
                >
                  {isInspectingImport ? (
                    <Loader2Icon className="size-3 animate-spin" />
                  ) : (
                    <FolderInputIcon className="size-3" />
                  )}
                  Import Pack (.sqlite)
                </Button>
                <Button
                  size="xs"
                  variant="ghost"
                  className="h-7 gap-1 px-2 text-xs"
                  disabled={isCatalogLoading}
                  onClick={() => void useWorldStore.getState().fetchCatalog(true)}
                >
                  <RefreshCwIcon className={`size-3 ${isCatalogLoading ? "animate-spin" : ""}`} />
                  Refresh
                </Button>
              </div>
            </div>

            {catalogError && !catalogFromCache && (
              <div className="shrink-0 rounded-md border border-border/60 bg-muted/20 px-3 py-1.5 text-[0.7rem] text-muted-foreground">
                Catalog note: {catalogError}
              </div>
            )}

            {/* Quiet eBible.org Sync & Installed-Pack Auto-Update Strip */}
            <div className="flex shrink-0 flex-wrap items-center justify-between gap-2 rounded-lg border border-border/50 bg-background/40 px-2.5 py-1.5 text-[0.68rem]">
              <label
                htmlFor="world-auto-update-switch"
                className="flex cursor-pointer items-center gap-2 text-muted-foreground"
                title="Checks the eBible.org catalog via GitHub Releases weekly (using <1 KB ETag checks) and quietly updates only your already-installed packs when idle and not on a metered connection."
              >
                <Switch
                  id="world-auto-update-switch"
                  checked={autoUpdateInstalledPacks}
                  disabled={isAutoUpdatingPacks}
                  onCheckedChange={(checked) => {
                    setConfirmUpdateAll(false)
                    void useWorldStore.getState().setAutoUpdateInstalledPacks(checked)
                  }}
                />
                <span className="text-foreground/90">Auto-update installed packs</span>
                {autoUpdateDeferredReason === "live" && (
                  <span className="text-amber-400">· Paused while live</span>
                )}
                {autoUpdateDeferredReason === "metered" && (
                  <span className="text-amber-400">· Paused on metered data</span>
                )}
              </label>

              {availableUpdates.length > 0 ? (
                <Button
                  size="xs"
                  variant="outline"
                  disabled={isAutoUpdatingPacks}
                  className="h-6 gap-1 border-amber-500/40 bg-amber-500/10 px-2 text-[0.66rem] text-amber-300 hover:bg-amber-500/20"
                  title="Download and verify updated versions of your installed Bible packs (uses mobile/internet data)"
                  onClick={async () => {
                    if (!confirmUpdateAll) {
                      setConfirmUpdateAll(true)
                      return
                    }
                    setConfirmUpdateAll(false)
                    const count = await useWorldStore.getState().updateAllInstalledPacks()
                    if (count > 0) {
                      toast.success(
                        `Updated ${count} offline Bible pack${count === 1 ? "" : "s"}`,
                        { description: "Verified & saved offline from the eBible.org catalog." }
                      )
                    }
                  }}
                >
                  {isAutoUpdatingPacks ? (
                    <>
                      <Loader2Icon className="size-3 animate-spin" />
                      Updating…
                    </>
                  ) : confirmUpdateAll ? (
                    <>Confirm · {formatBytesCompact(totalUpdateBytes)}</>
                  ) : (
                    <>
                      Update {availableUpdates.length} pack{availableUpdates.length === 1 ? "" : "s"} ·{" "}
                      {formatBytesCompact(totalUpdateBytes)}
                    </>
                  )}
                </Button>
              ) : (
                catalog?.updatedAt && (
                  <span className="text-[0.64rem] text-muted-foreground/80">
                    eBible catalog · {catalog.updatedAt}
                  </span>
                )
              )}
            </div>

            <ScrollArea className="min-h-0 flex-1 pr-2">
              <div className="space-y-2.5 pb-1">
                {/* Installed Packs */}
                {visibleInstalledPacks.map((pack) => {
                  const isActive = enabled && activePackId === pack.id
                  const catalogMatch = catalogById.get(pack.id)
                  const hasUpdate = isPackUpdateAvailable(pack, catalogMatch)
                  const cov = getCoverageBadgeLabel(pack.coverage)

                  return (
                    <div
                      key={pack.id}
                      className={`rounded-xl border p-3.5 transition-colors ${
                        isActive
                          ? "border-emerald-500/50 bg-emerald-500/10"
                          : "border-border/70 bg-card/70 hover:border-border"
                      }`}
                    >
                      <div className="flex items-start justify-between gap-3">
                        <div className="min-w-0 flex-1 space-y-1">
                          <div className="flex flex-wrap items-center gap-2">
                            <span className="font-mono text-xs font-bold text-foreground">
                              {pack.abbreviation}
                            </span>
                            <span className="text-xs font-semibold text-foreground">
                              {pack.name}
                            </span>
                            <Badge variant="outline" className="h-4.5 px-1.5 text-[0.62rem]">
                              {cov.label}
                            </Badge>
                            <Badge variant="secondary" className="h-4.5 bg-emerald-500/15 px-1.5 text-[0.62rem] text-emerald-300">
                              ✓ Unwrapped Offline · v{pack.packVersion}
                            </Badge>
                          </div>
                          <p className="text-[0.7rem] text-muted-foreground">
                            {pack.languageName} · {pack.bookCount} books ·{" "}
                            {pack.verseCount.toLocaleString()} verses · {pack.licenseName}
                          </p>
                          <p className="line-clamp-1 text-[0.66rem] text-muted-foreground/80">
                            {pack.creditText}
                          </p>
                        </div>

                        <div className="flex shrink-0 items-center gap-1.5">
                          {hasUpdate && catalogMatch && (
                            <Button
                              size="xs"
                              variant="outline"
                              className="h-7 gap-1 border-amber-500/40 text-xs text-amber-400"
                              onClick={() => setConfirmDownload(catalogMatch)}
                            >
                              Update v{catalogMatch.packVersion}
                            </Button>
                          )}
                          <Button
                            size="xs"
                            variant={isActive ? "secondary" : "default"}
                            className="h-8 gap-1.5 px-3 text-xs"
                            onClick={async () => {
                              if (!enabled) {
                                await useWorldStore.getState().toggleWorldMode(true)
                              }
                              await useWorldStore.getState().selectActivePack(pack.id)
                              useWorldStore.getState().setPickerOpen(false)
                            }}
                          >
                            {isActive ? (
                              <>
                                <CheckCircle2Icon className="size-3.5 text-emerald-400" />
                                Open Chapters
                              </>
                            ) : (
                              <>
                                <BookOpenIcon className="size-3.5" />
                                Use Pack
                              </>
                            )}
                          </Button>
                          <Button
                            size="icon-xs"
                            variant={confirmDeleteId === pack.id ? "destructive" : "ghost"}
                            className="h-8 w-8"
                            title={
                              confirmDeleteId === pack.id
                                ? "Click again to remove this pack"
                                : "Remove pack"
                            }
                            onClick={() => void handleDeletePack(pack)}
                          >
                            <Trash2Icon className="size-3.5" />
                          </Button>
                        </div>
                      </div>
                    </div>
                  )
                })}

                {/* Downloadable Catalog Packs */}
                {visibleDownloadablePacks.slice(0, 80).map((entry) => {
                  const prog = progressByPack[entry.id]
                  const isDownloading =
                    prog?.status === "downloading" || prog?.status === "verifying"
                  const isPaused = prog?.status === "cancelled"
                  const pct =
                    prog && prog.totalBytes > 0
                      ? Math.min(100, Math.round((prog.downloadedBytes / prog.totalBytes) * 100))
                      : 0
                  const cov = getCoverageBadgeLabel(entry.coverage)

                  return (
                    <div
                      key={entry.id}
                      className="space-y-2 rounded-xl border border-border/60 bg-card/55 p-3.5 transition-colors hover:border-border"
                    >
                      <div className="flex items-start justify-between gap-3">
                        <div className="min-w-0 flex-1 space-y-1">
                          <div className="flex flex-wrap items-center gap-2">
                            <span className="font-mono text-xs font-bold text-foreground">
                              {entry.abbreviation}
                            </span>
                            <span className="text-xs font-medium text-foreground">
                              {entry.name}
                            </span>
                            <Badge variant="outline" className="h-4.5 px-1.5 text-[0.62rem]">
                              {cov.label}
                            </Badge>
                            <Badge variant="outline" className="h-4.5 px-1.5 font-mono text-[0.62rem]">
                              {formatBytesCompact(entry.sizeBytes)}
                            </Badge>
                          </div>
                          <p className="text-[0.7rem] text-muted-foreground">
                            {entry.languageName} · {entry.bookCount} books · {entry.licenseName} · v{entry.packVersion}
                          </p>
                          <p className="line-clamp-1 text-[0.66rem] text-muted-foreground/80">
                            {entry.creditText}
                          </p>
                        </div>

                        <div className="flex shrink-0 items-center gap-1.5">
                          {isDownloading ? (
                            <Button
                              size="xs"
                              variant="outline"
                              className="h-8 gap-1.5 px-3 text-xs"
                              onClick={() => void useWorldStore.getState().cancelDownload(entry.id)}
                            >
                              <PauseIcon className="size-3.5" />
                              Pause ({pct}%)
                            </Button>
                          ) : (
                            <Button
                              size="xs"
                              variant="outline"
                              className="h-8 gap-1.5 px-3 text-xs"
                              onClick={() => setConfirmDownload(entry)}
                            >
                              <DownloadIcon className="size-3.5" />
                              {isPaused ? `Resume (${pct}%)` : "Download"}
                            </Button>
                          )}
                        </div>
                      </div>

                      {(isDownloading || isPaused || prog?.status === "failed") && prog && (
                        <div className="space-y-1 pt-0.5">
                          <div className="h-1.5 w-full overflow-hidden rounded-full bg-muted">
                            <div
                              className="h-full bg-emerald-500 transition-[width]"
                              style={{ width: `${pct}%` }}
                            />
                          </div>
                          <p className="text-[0.68rem] text-muted-foreground">
                            {prog.status === "verifying"
                              ? "Verifying SHA-256 checksum & unwrapping offline SQLite pack..."
                              : prog.status === "cancelled"
                              ? `Paused at ${formatBytesCompact(prog.downloadedBytes)} / ${formatBytesCompact(prog.totalBytes)}. Click Resume anytime.`
                              : prog.status === "failed"
                              ? prog.error ?? "Download failed."
                              : `${formatBytesCompact(prog.downloadedBytes)} / ${formatBytesCompact(prog.totalBytes)} (${pct}%)`}
                          </p>
                        </div>
                      )}
                    </div>
                  )
                })}

                {visibleDownloadablePacks.length > 80 && (
                  <p className="px-2 py-2 text-center text-xs text-muted-foreground">
                    Showing 80 of {visibleDownloadablePacks.length} packs — choose a language or country on the left to narrow results.
                  </p>
                )}

                {visibleInstalledPacks.length === 0 && visibleDownloadablePacks.length === 0 && (
                  <div className="p-8 text-center text-xs text-muted-foreground">
                    No cleared packs found for this filter yet. Choose <strong>All Languages</strong> on the left or click <strong>Import Pack (.sqlite)</strong> to load a pack from USB or WhatsApp.
                  </div>
                )}
              </div>
            </ScrollArea>
          </div>
        </div>
      </DialogContent>
    </Dialog>
  )
}
