import { useState, useEffect, useCallback, useRef, useMemo } from "react"
import { invoke } from "@tauri-apps/api/core"
import { ScrollArea } from "@/components/ui/scroll-area"
import { Button } from "@/components/ui/button"
import {
  findMatchingBooks,
  shouldOfferInlineBookSuggestion,
  parseFullReferenceInput,
  getBookChapterCount,
} from "@/lib/quick-search"
import {
  Popover,
  PopoverContent,
  PopoverTrigger,
} from "@/components/ui/popover"
import { openExternalUrl } from "@/lib/open-external"
import {
  TRANSLATION_ATTRIBUTIONS,
  getTranslationAttribution,
  toTranslationCreditsSlide,
} from "@/lib/translation-credits"
import { useCreditsDialogStore } from "@/lib/credits-dialog-store"
import { useBroadcastStore, useWorldStore, useAudioModeStore } from "@/stores"
import { BIBLE_BRAIN_SOURCE_CREDIT } from "@/lib/bible-brain-provider"
import { resolveScriptTypography } from "@/lib/scripture-typography"
import { getCoverageBadgeLabel } from "@/data/world-regions"
import {
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue,
} from "@/components/ui/select"
import { cn } from "@/lib/utils"
import {
  BookOpenIcon,
  SparklesIcon,
  ArrowLeftIcon,
  ArrowRightIcon,
  ArrowUpIcon,
  ArrowDownIcon,
  CheckIcon,
  PlusIcon,
  ChevronRightIcon,
  Loader2Icon,
  RefreshCwIcon,
  InfoIcon,
  TvIcon,
  GlobeIcon,
  MicIcon,
  XIcon,
  HeadphonesIcon,
  PlayIcon,
  PauseIcon,
  PowerOffIcon,
  RadioIcon,
  WifiOffIcon,
} from "lucide-react"
import {
  Tooltip,
  TooltipContent,
  TooltipProvider,
  TooltipTrigger,
} from "@/components/ui/tooltip"
import { useBible, bibleActions } from "@/hooks/use-bible"
import { useBibleStore, useQueueStore } from "@/stores"
import type { Book, Verse, SemanticSearchResult } from "@/types"
import { Input } from "@/components/ui/input"
import { searchContextWithFuse } from "@/lib/context-search"

type SearchTab = "book" | "context"

/** Which stable-nav step is active (for the 3-box navigation bar) */
type NavStep = "book" | "chapter" | "verse"

/** Highlights words from the query that appear in the text. */
function HighlightedText({ text, query }: { text: string; query: string }) {
  if (!query || query.length < 2) return <>{text}</>

  const queryWords = new Set(
    query.toLowerCase().split(/\s+/).filter((w) => w.length >= 2)
  )
  if (queryWords.size === 0) return <>{text}</>

  const parts = text.split(/(\s+)/)
  return (
    <>
      {parts.map((part, i) => {
        const cleaned = part.toLowerCase().replace(/[^a-z']/g, "")
        if (cleaned.length >= 2 && queryWords.has(cleaned)) {
          return (
            <mark key={i} className="rounded-[2px] bg-emerald-800/90 px-0.5 text-foreground">
              {part}
            </mark>
          )
        }
        return <span key={i}>{part}</span>
      })}
    </>
  )
}

function TranslationInfoPopover({ abbreviation }: { abbreviation?: string }) {
  const audioEnabled = useAudioModeStore((s) => s.enabled)
  const audioBible = useAudioModeStore((s) => s.selectedBible)
  const audioCopyright = useAudioModeStore((s) => s.copyright)

  const worldEnabled = useWorldStore((s) => s.enabled)
  const activeWorldPackId = useWorldStore((s) => s.activePackId)
  const installedPacks = useWorldStore((s) => s.installedPacks)
  const activeWorldPack = worldEnabled
    ? installedPacks.find((p) => p.id === activeWorldPackId) ??
      installedPacks.find((p) => p.abbreviation === abbreviation) ??
      null
    : null

  if (audioEnabled && audioBible) {
    const copyrightStatement =
      audioCopyright?.copyrightText || `${audioBible.vname || audioBible.name} (${audioBible.abbreviation})`
    const handleProjectAudioCredits = () => {
      const slide = toTranslationCreditsSlide(audioBible.abbreviation, null, {
        abbreviation: audioBible.abbreviation,
        name: audioBible.vname || audioBible.name,
        copyrightText: copyrightStatement,
      })
      useBroadcastStore.getState().setLive(true)
      useBroadcastStore.getState().setLiveVerse(slide)
    }

    return (
      <Popover>
        <PopoverTrigger asChild>
          <Button
            variant="ghost"
            size="icon-xs"
            className="h-7 w-7 shrink-0 text-sky-400 hover:text-sky-300"
            title="Audio Mode Copyright & Source Info"
            aria-label="Audio Mode Copyright & Source Info"
          >
            <InfoIcon className="size-3.5" />
          </Button>
        </PopoverTrigger>
        <PopoverContent align="end" className="w-80 p-3.5 text-xs space-y-2.5">
          <div className="flex items-start justify-between gap-2">
            <span className="font-semibold text-foreground">
              {audioBible.vname || audioBible.name} ({audioBible.abbreviation})
            </span>
            <span className="shrink-0 rounded border border-sky-500/40 px-1.5 py-0.5 text-[0.625rem] text-sky-300">
              Audio Mode
            </span>
          </div>

          <p className="leading-relaxed text-foreground/90">{copyrightStatement}</p>

          <div className="rounded border border-border/60 bg-muted/20 p-2 text-[0.68rem] text-muted-foreground">
            <p className="font-medium text-foreground/85">{BIBLE_BRAIN_SOURCE_CREDIT}</p>
            <p>
              <a
                href="https://www.faithcomesbyhearing.com/bible-brain"
                onClick={(e) => {
                  e.preventDefault()
                  void openExternalUrl("https://www.faithcomesbyhearing.com/bible-brain")
                }}
                className="text-primary underline underline-offset-2 hover:text-primary/80"
              >
                https://www.faithcomesbyhearing.com/bible-brain
              </a>
            </p>
          </div>

          <div className="flex items-center justify-between pt-1 border-t border-border/60">
            <button
              type="button"
              onClick={() => useCreditsDialogStore.getState().openCredits()}
              className="text-[0.625rem] font-medium text-primary underline underline-offset-2 hover:text-primary/80"
            >
              All Credits &amp; Licences
            </button>
            <Button
              variant="outline"
              size="sm"
              className="h-6 px-2 text-[0.625rem]"
              onClick={handleProjectAudioCredits}
            >
              <TvIcon className="mr-1 size-3" />
              Credits Slide
            </Button>
          </div>
        </PopoverContent>
      </Popover>
    )
  }

  const attr = getTranslationAttribution(abbreviation) ?? TRANSLATION_ATTRIBUTIONS.KJV

  if (worldEnabled && activeWorldPack) {
    const cov = getCoverageBadgeLabel(activeWorldPack.coverage)
    const handleProjectWorldCredits = () => {
      const slide = toTranslationCreditsSlide(activeWorldPack.abbreviation, activeWorldPack)
      useBroadcastStore.getState().setLive(true)
      useBroadcastStore.getState().setLiveVerse(slide)
    }

    return (
      <Popover>
        <PopoverTrigger asChild>
          <Button
            variant="ghost"
            size="icon-xs"
            className="h-7 w-7 shrink-0 text-muted-foreground hover:text-foreground"
            title="World Pack Info, License & Stream Credits"
            aria-label="World Pack Info, License & Stream Credits"
          >
            <InfoIcon className="size-3.5" />
          </Button>
        </PopoverTrigger>
        <PopoverContent align="end" className="w-80 p-3.5 text-xs space-y-2.5">
          <div className="flex items-start justify-between gap-2">
            <span className="font-semibold text-foreground">
              {activeWorldPack.name} ({activeWorldPack.abbreviation})
            </span>
            <span className="shrink-0 rounded border border-border px-1.5 py-0.5 text-[0.625rem] text-muted-foreground">
              {cov.label} · v{activeWorldPack.packVersion}
            </span>
          </div>

          <p className="leading-relaxed text-foreground/90">
            {activeWorldPack.creditText}
          </p>

          <div className="rounded border border-border/60 bg-muted/20 p-2 space-y-1 text-[0.68rem] text-muted-foreground">
            <p className="font-medium text-foreground/80">
              License:{" "}
              {activeWorldPack.licenseUrl ? (
                <a
                  href={activeWorldPack.licenseUrl}
                  onClick={(e) => {
                    e.preventDefault()
                    void openExternalUrl(activeWorldPack.licenseUrl!)
                  }}
                  className="text-primary underline underline-offset-2 hover:text-primary/80"
                >
                  {activeWorldPack.licenseName}
                </a>
              ) : (
                activeWorldPack.licenseName
              )}
            </p>
            <p className="leading-relaxed">{activeWorldPack.licenseText}</p>
            <p>
              Source:{" "}
              <a
                href={activeWorldPack.sourceUrl}
                onClick={(e) => {
                  e.preventDefault()
                  void openExternalUrl(activeWorldPack.sourceUrl)
                }}
                className="text-primary underline underline-offset-2 hover:text-primary/80 break-all"
              >
                {activeWorldPack.sourceUrl}
              </a>
            </p>
          </div>

          <div className="flex items-center justify-between pt-1 border-t border-border/60">
            <button
              type="button"
              onClick={() => useCreditsDialogStore.getState().openCredits()}
              className="text-[0.625rem] font-medium text-primary underline underline-offset-2 hover:text-primary/80"
            >
              All Credits &amp; Licences
            </button>
            <Button
              variant="outline"
              size="sm"
              className="h-6 px-2 text-[0.625rem]"
              onClick={handleProjectWorldCredits}
            >
              <TvIcon className="mr-1 size-3" />
              Credits Slide
            </Button>
          </div>
        </PopoverContent>
      </Popover>
    )
  }

  const handleProjectCredits = () => {
    const slide = toTranslationCreditsSlide(attr.abbreviation)
    useBroadcastStore.getState().setLive(true)
    useBroadcastStore.getState().setLiveVerse(slide)
  }

  return (
    <Popover>
      <PopoverTrigger asChild>
        <Button
          variant="ghost"
          size="icon-xs"
          className="h-7 w-7 shrink-0 text-muted-foreground hover:text-foreground"
          title="Translation Info & Stream Credits"
          aria-label="Translation Info & Stream Credits"
        >
          <InfoIcon className="size-3.5" />
        </Button>
      </PopoverTrigger>
      <PopoverContent align="end" className="w-80 p-3.5 text-xs space-y-2.5">
        <div className="flex items-center justify-between gap-2">
          <span className="font-semibold text-foreground">
            {attr.title} ({attr.abbreviation})
          </span>
          <span className="rounded border border-border px-1.5 py-0.5 text-[0.625rem] text-muted-foreground">
            {attr.releaseId}
          </span>
        </div>

        <p className="leading-relaxed text-foreground/90">
          {attr.creditPrefix}
          <a
            href={attr.url}
            onClick={(e) => {
              e.preventDefault()
              void openExternalUrl(attr.url)
            }}
            className="font-medium text-primary underline underline-offset-2 hover:text-primary/80"
          >
            {attr.publisherLinkText}
          </a>
          {attr.creditSuffix}
          <a
            href={attr.url}
            onClick={(e) => {
              e.preventDefault()
              void openExternalUrl(attr.url)
            }}
            className="text-primary underline underline-offset-2 hover:text-primary/80 break-all"
          >
            {attr.url}
          </a>
        </p>

        <div className="flex items-center justify-between pt-1 border-t border-border/60">
          <button
            type="button"
            onClick={() => useCreditsDialogStore.getState().openCredits()}
            className="text-[0.625rem] font-medium text-primary underline underline-offset-2 hover:text-primary/80"
          >
            About &amp; All Credits ({attr.licenseVersion})
          </button>
          <Button
            variant="outline"
            size="sm"
            className="h-6 px-2 text-[0.625rem]"
            onClick={handleProjectCredits}
          >
            <TvIcon className="mr-1 size-3" />
            Credits Slide
          </Button>
        </div>
      </PopoverContent>
    </Popover>
  )
}

export function SearchPanel() {
  const worldEnabled = useWorldStore((s) => s.enabled)
  const worldLanguage = useWorldStore((s) => s.language)
  const worldActivePackId = useWorldStore((s) => s.activePackId)
  const worldInstalledPacks = useWorldStore((s) => s.installedPacks)
  const activeWorldPack = worldEnabled
    ? worldInstalledPacks.find((p) => p.id === worldActivePackId) ?? null
    : null

  const audioEnabled = useAudioModeStore((s) => s.enabled)
  const audioSelectedBible = useAudioModeStore((s) => s.selectedBible)
  const audioChapterBundle = useAudioModeStore((s) => s.chapterBundle)
  const audioActiveVerseIndex = useAudioModeStore((s) => s.activeVerseIndex)
  const audioIsPlaying = useAudioModeStore((s) => s.isPlaying)
  const audioIsLoadingChapter = useAudioModeStore((s) => s.isLoadingChapter)
  const audioIsOfflineDrop = useAudioModeStore((s) => s.isOfflineDrop)
  const audioIsLiveTakeover = useAudioModeStore((s) => s.isLiveTakeover)
  const audioCopyright = useAudioModeStore((s) => s.copyright)
  const isBroadcastLive = useBroadcastStore((s) => s.isLive)

  const isAudioPanelTakeover =
    audioEnabled && Boolean(audioSelectedBible || audioChapterBundle)

  useEffect(() => {
    if (isAudioPanelTakeover && audioIsLiveTakeover) {
      setActiveTab("book")
    }
  }, [isAudioPanelTakeover, audioIsLiveTakeover])

  const audioTypography = useMemo(
    () =>
      resolveScriptTypography({
        script: audioSelectedBible?.script,
        direction: audioSelectedBible?.direction,
        sampleText: audioChapterBundle?.verses[0]?.text ?? audioSelectedBible?.vname,
        preferCharisForLatin: true,
      }),
    [audioSelectedBible, audioChapterBundle]
  )

  // Keep the currently read Audio Mode verse centered in the main Bible panel automatically
  useEffect(() => {
    if (!isAudioPanelTakeover || !audioChapterBundle || audioChapterBundle.verses.length === 0) {
      return
    }
    document
      .getElementById(`audio-main-verse-${audioActiveVerseIndex}`)
      ?.scrollIntoView({ behavior: "smooth", block: "center" })
  }, [
    isAudioPanelTakeover,
    audioActiveVerseIndex,
    audioChapterBundle?.bookId,
    audioChapterBundle?.chapter,
    audioChapterBundle?.verses.length,
  ])

  const [activeTab, setActiveTab] = useState<SearchTab>("book")
  const [selectedBook, setSelectedBook] = useState<Book | null>(null)
  const [chapter, setChapter] = useState(1)
  const [selectedVerseId, setSelectedVerseId] = useState<number | null>(null)
  const [contextQuery, setContextQuery] = useState("")

  const [quickStage, setQuickStage] = useState<NavStep>("book")
  const [quickBook, setQuickBook] = useState<Book | null>(null)
  const [quickChapter, setQuickChapter] = useState<number | null>(null)
  const [quickInput, setQuickInput] = useState("")
  const [quickFocused, setQuickFocused] = useState(false)
  const [quickHighlightIdx, setQuickHighlightIdx] = useState(0)
  const [quickVersesList, setQuickVersesList] = useState<Verse[]>([])
  const [isLoadingQuickVerses, setIsLoadingQuickVerses] = useState(false)

  const quickInputRef = useRef<HTMLInputElement>(null)
  const panelRef = useRef<HTMLDivElement>(null)

  const bookScrollRef = useRef<HTMLDivElement>(null)
  const contextScrollRef = useRef<HTMLDivElement>(null)
  const [showScrollTop, setShowScrollTop] = useState(false)

  const {
    translations,
    books,
    currentChapter,
    semanticResults,
    activeTranslationId,
    selectedVerse,
  } = useBible()

  const queueItems = useQueueStore((s) => s.items)
  const queuedVerseKeys = useMemo(() => {
    return new Set(
      queueItems.map((item) => `${item.verse.book_number}:${item.verse.chapter}:${item.verse.verse}`)
    )
  }, [queueItems])

  const selectedBookNumber = selectedBook?.book_number

  const [initError, setInitError] = useState(false)
  const [isInitializing, setIsInitializing] = useState(false)

  const handleInitialize = useCallback(async () => {
    setIsInitializing(true)
    setInitError(false)
    try {
      const ok = await bibleActions.initializeBible(4, 300)
      if (ok) {
        useBibleStore.getState().setPendingNavigation({
          bookNumber: 1,
          chapter: 1,
          verse: 1,
        })
      } else {
        setInitError(true)
      }
    } catch {
      setInitError(true)
    } finally {
      setIsInitializing(false)
    }
  }, [])

  useEffect(() => {
    void handleInitialize()
  }, [handleInitialize])

  // Reload books whenever activeTranslationId or World Mode changes so localized book names & partial books update
  useEffect(() => {
    if (translations.length === 0 || activeTranslationId <= 0) {
      setSelectedBook(null)
      return
    }
    bibleActions
      .loadBooks(activeTranslationId)
      .then((loadedBooks) => {
        setSelectedBook((prev) => {
          const fallback = loadedBooks.find((b) => b.book_number === 1) ?? loadedBooks[0] ?? null
          if (!prev) {
            if (fallback) {
              setChapter(1)
            }
            return fallback
          }
          const updated = loadedBooks.find((b) => b.book_number === prev.book_number)
          if (updated) {
            return updated
          }
          if (fallback) {
            setChapter(1)
          }
          return fallback
        })
      })
      .catch(console.error)
  }, [activeTranslationId, translations.length, worldEnabled, worldActivePackId])

  useEffect(() => {
    if (selectedBookNumber && chapter >= 1) {
      bibleActions.loadChapter(selectedBookNumber, chapter).catch(console.error)
    }
  }, [selectedBookNumber, chapter, activeTranslationId])

  const effectiveSelectedVerseId = useMemo(() => {
    if (!selectedVerseId || currentChapter.length === 0) return null
    if (currentChapter.some((v) => v.id === selectedVerseId)) return selectedVerseId
    if (!selectedVerse) return null
    return currentChapter.find((v) => v.verse === selectedVerse.verse)?.id ?? null
  }, [currentChapter, selectedVerseId, selectedVerse])

  useEffect(() => {
    if (!selectedVerseId || !selectedVerse || currentChapter.length === 0) return
    const stillExists = currentChapter.some((v) => v.id === selectedVerseId)
    if (!stillExists) {
      const match = currentChapter.find((v) => v.verse === selectedVerse.verse)
      if (match && match.id !== selectedVerse.id) {
        bibleActions.selectVerse(match)
      }
    }
  }, [currentChapter, selectedVerseId, selectedVerse])

  const applyNavigationSelection = useCallback(
    (book: Book, navChapter: number) => {
      setActiveTab("book")
      setSelectedBook(book)
      setChapter(navChapter)
    },
    []
  )

  // Auto-default: if books are loaded but selectedBook is still null, default to Genesis (or first book)
  useEffect(() => {
    if (!selectedBook && books.length > 0) {
      const firstBook = books.find((b) => b.book_number === 1) ?? books[0]
      if (firstBook) {
        applyNavigationSelection(firstBook, 1)
      }
    }
  }, [selectedBook, books, applyNavigationSelection])

  useEffect(() => {
    let lastHandledKey: string | null = null

    const unsubscribe = useBibleStore.subscribe((state) => {
      const pendingNavigation = state.pendingNavigation
      if (!pendingNavigation) {
        lastHandledKey = null
        return
      }

      const { bookNumber, chapter: navChapter, verse: navVerse } = pendingNavigation
      const pendingKey = `${bookNumber}:${navChapter}:${navVerse}`
      if (pendingKey === lastHandledKey) return

      const book = state.books.find((b) => b.book_number === bookNumber)
      if (!book) return

      lastHandledKey = pendingKey
      applyNavigationSelection(book, navChapter)

      bibleActions.loadChapter(bookNumber, navChapter).then((verses) => {
        const target = verses.find((v) => v.verse === navVerse)
        if (target) {
          setSelectedVerseId(target.id)
          bibleActions.selectVerse(target)
          document
            .getElementById(`verse-${target.id}`)
            ?.scrollIntoView({ behavior: "smooth", block: "center" })
        }
        panelRef.current?.focus()
      }).catch(console.error).finally(() => {
        useBibleStore.getState().setPendingNavigation(null)
      })
    })

    return unsubscribe
  }, [applyNavigationSelection])

  const handleVerseClick = useCallback((verse: Verse) => {
    setSelectedVerseId(verse.id)
    bibleActions.selectVerse(verse)
    if (useBroadcastStore.getState().currentMedia) {
      useBroadcastStore.getState().setCurrentMedia(null)
    }
  }, [])

  const handleVerseDoubleClick = useCallback((verse: Verse) => {
    setSelectedVerseId(verse.id)
    bibleActions.selectVerse(verse)
    useBroadcastStore.getState().setLive(true)
    if (useBroadcastStore.getState().currentMedia) {
      useBroadcastStore.getState().setCurrentMedia(null)
    }
  }, [])

  const handleKeyDown = useCallback(
    (e: React.KeyboardEvent) => {
      const targetEl = e.target as HTMLElement | null
      const tag = targetEl?.tagName
      if (tag === "INPUT" || tag === "TEXTAREA" || targetEl?.isContentEditable) {
        return
      }
      if (e.key === "ArrowLeft") {
        e.preventDefault()
        if (chapter > 1) {
          setChapter((c) => c - 1)
          setSelectedVerseId(null)
        }
      } else if (e.key === "ArrowRight") {
        e.preventDefault()
        setChapter((c) => c + 1)
        setSelectedVerseId(null)
      } else if (e.key === "ArrowDown") {
        e.preventDefault()
        if (currentChapter.length === 0) return
        const currentIdx = effectiveSelectedVerseId
          ? currentChapter.findIndex((v) => v.id === effectiveSelectedVerseId)
          : -1
        const nextIdx = Math.min(currentIdx + 1, currentChapter.length - 1)
        const next = currentChapter[nextIdx]
        if (next) {
          setSelectedVerseId(next.id)
          bibleActions.selectVerse(next)
          document
            .getElementById(`verse-${next.id}`)
            ?.scrollIntoView({ behavior: "smooth", block: "nearest" })
        }
      } else if (e.key === "ArrowUp") {
        e.preventDefault()
        if (currentChapter.length === 0) return
        const currentIdx = effectiveSelectedVerseId
          ? currentChapter.findIndex((v) => v.id === effectiveSelectedVerseId)
          : currentChapter.length
        const prevIdx = Math.max(currentIdx - 1, 0)
        const prev = currentChapter[prevIdx]
        if (prev) {
          setSelectedVerseId(prev.id)
          bibleActions.selectVerse(prev)
          document
            .getElementById(`verse-${prev.id}`)
            ?.scrollIntoView({ behavior: "smooth", block: "nearest" })
        }
      }
    },
    [chapter, currentChapter, effectiveSelectedVerseId]
  )

  const resetQuickSearch = useCallback((focusInput = false) => {
    setQuickStage("book")
    setQuickBook(null)
    setQuickChapter(null)
    setQuickInput("")
    setQuickVersesList([])
    setQuickHighlightIdx(0)
    if (focusInput) {
      setQuickFocused(true)
      setTimeout(() => quickInputRef.current?.focus(), 20)
    }
  }, [])

  const handleNavVerseUp = useCallback(() => {
    if (currentChapter.length === 0) return
    const idx = effectiveSelectedVerseId
      ? currentChapter.findIndex((v) => v.id === effectiveSelectedVerseId)
      : currentChapter.length
    const prevIdx = Math.max(idx - 1, 0)
    const prev = currentChapter[prevIdx]
    if (prev) {
      setSelectedVerseId(prev.id)
      bibleActions.selectVerse(prev)
      document.getElementById(`verse-${prev.id}`)?.scrollIntoView({ behavior: "smooth", block: "nearest" })
    }
  }, [currentChapter, effectiveSelectedVerseId])

  const handleNavVerseDown = useCallback(() => {
    if (currentChapter.length === 0) return
    const idx = effectiveSelectedVerseId
      ? currentChapter.findIndex((v) => v.id === effectiveSelectedVerseId)
      : -1
    const nextIdx = Math.min(idx + 1, currentChapter.length - 1)
    const next = currentChapter[nextIdx]
    if (next) {
      setSelectedVerseId(next.id)
      bibleActions.selectVerse(next)
      document.getElementById(`verse-${next.id}`)?.scrollIntoView({ behavior: "smooth", block: "nearest" })
    }
  }, [currentChapter, effectiveSelectedVerseId])

  /** Reset stepped quick-search back to Book step and focus the top search bar */
  const handleNavReset = useCallback(() => {
    resetQuickSearch(true)
  }, [resetQuickSearch])

  const contextDebounceRef = useRef<ReturnType<typeof setTimeout> | null>(null)
  const contextSearchRequestIdRef = useRef(0)

  const runContextSearch = useCallback(async (query: string, translationId: number) => {
    const requestId = ++contextSearchRequestIdRef.current
    const isStale = () => requestId !== contextSearchRequestIdRef.current

    const hybridResults = await invoke<SemanticSearchResult[]>(
      "semantic_search", { query, limit: 15 }
    ).catch(() => null)

    if (isStale()) return

    if (hybridResults && hybridResults.length > 0) {
      useBibleStore.getState().setSemanticResults(hybridResults)
      return
    }

    const fuseResults = await searchContextWithFuse(query, translationId, 15).catch(() => [])
    if (isStale()) return
    useBibleStore.getState().setSemanticResults(fuseResults)
  }, [])

  const handleContextSearch = useCallback((query: string) => {
    setContextQuery(query)
    if (contextDebounceRef.current) clearTimeout(contextDebounceRef.current)
    if (query.length >= 5) {
      const translationId = useBibleStore.getState().activeTranslationId
      contextDebounceRef.current = setTimeout(() => {
        runContextSearch(query, translationId).catch(console.error)
      }, 280)
    } else {
      contextSearchRequestIdRef.current += 1
      useBibleStore.getState().setSemanticResults([])
    }
  }, [runContextSearch])

  useEffect(() => {
    if (activeTab !== "context" || contextQuery.length < 5) return
    if (contextDebounceRef.current) clearTimeout(contextDebounceRef.current)
    contextDebounceRef.current = setTimeout(() => {
      runContextSearch(contextQuery, activeTranslationId).catch(console.error)
    }, 120)
  }, [activeTranslationId, activeTab, contextQuery, runContextSearch])

  useEffect(() => {
    return () => {
      if (contextDebounceRef.current) clearTimeout(contextDebounceRef.current)
    }
  }, [])

  // ── Non-interrupting 3-step Quick Search (Book -> Chapter -> Verse) ─────
  const quickFullRef = useMemo(
    () => (quickStage === "book" ? parseFullReferenceInput(quickInput, books) : null),
    [quickStage, quickInput, books]
  )

  const quickBookMatches = useMemo(() => {
    if (quickStage !== "book" || quickFullRef) return []
    const q = quickInput.trim()
    if (!q) return books.slice(0, 8)
    return findMatchingBooks(q, books, 8)
  }, [quickStage, quickInput, books, quickFullRef])

  const quickInlineGhost = useMemo(() => {
    if (quickStage !== "book" || quickFullRef) return ""
    if (!shouldOfferInlineBookSuggestion(quickInput, books)) return ""
    const top = quickBookMatches[0]
    if (!top) return ""
    if (top.name.toLowerCase().startsWith(quickInput.trim().toLowerCase())) {
      return top.name
    }
    return ""
  }, [quickStage, quickInput, books, quickBookMatches, quickFullRef])

  const quickChapterSuggestions = useMemo(() => {
    if (quickStage !== "chapter" || !quickBook) return []
    const maxCh = getBookChapterCount(quickBook.book_number)
    const all = Array.from({ length: maxCh }, (_, idx) => idx + 1)
    const digits = quickInput.replace(/\D/g, "")
    if (!digits) return all.slice(0, 24)
    return all.filter((c) => String(c).startsWith(digits)).slice(0, 24)
  }, [quickStage, quickBook, quickInput])

  const quickVerseSuggestions = useMemo(() => {
    if (quickStage !== "verse") return []
    const digits = quickInput.replace(/\D/g, "")
    if (!digits) return quickVersesList.slice(0, 30)
    return quickVersesList
      .filter((v) => String(v.verse).startsWith(digits))
      .slice(0, 30)
  }, [quickStage, quickInput, quickVersesList])

  const advanceBookToChapter = useCallback((book: Book) => {
    setQuickBook(book)
    setQuickChapter(null)
    setQuickStage("chapter")
    setQuickInput("")
    setQuickHighlightIdx(0)
    setQuickVersesList([])
    setQuickFocused(true)
    requestAnimationFrame(() => quickInputRef.current?.focus())
  }, [])

  const advanceChapterToVerse = useCallback(
    (chNum: number, bookOverride?: Book) => {
      const targetBook = bookOverride ?? quickBook
      if (!targetBook || !Number.isFinite(chNum) || chNum < 1) return
      const maxCh = getBookChapterCount(targetBook.book_number)
      const clampedChapter = Math.min(Math.max(1, chNum), maxCh)

      setQuickBook(targetBook)
      setQuickChapter(clampedChapter)
      setQuickStage("verse")
      setQuickInput("")
      setQuickHighlightIdx(0)
      setQuickFocused(true)
      applyNavigationSelection(targetBook, clampedChapter)

      setIsLoadingQuickVerses(true)
      invoke<Verse[]>("get_chapter", {
        translationId: activeTranslationId,
        bookNumber: targetBook.book_number,
        chapter: clampedChapter,
      })
        .then((verses) => {
          setQuickVersesList(verses)
        })
        .catch(() => setQuickVersesList([]))
        .finally(() => {
          setIsLoadingQuickVerses(false)
          requestAnimationFrame(() => quickInputRef.current?.focus())
        })
    },
    [quickBook, activeTranslationId, applyNavigationSelection]
  )

  const commitQuickVerse = useCallback(
    (verseNum: number) => {
      if (!quickBook || !quickChapter || !Number.isFinite(verseNum) || verseNum < 1) return
      useBibleStore.getState().setPendingNavigation({
        bookNumber: quickBook.book_number,
        chapter: quickChapter,
        verse: verseNum,
      })
      resetQuickSearch(false)
      setQuickFocused(false)
    },
    [quickBook, quickChapter, resetQuickSearch]
  )

  const handleQuickStepAdvance = useCallback(() => {
    if (quickStage === "book") {
      if (quickFullRef) {
        if (quickFullRef.verse) {
          useBibleStore.getState().setPendingNavigation({
            bookNumber: quickFullRef.book.book_number,
            chapter: quickFullRef.chapter,
            verse: quickFullRef.verse,
          })
          resetQuickSearch(false)
          setQuickFocused(false)
        } else {
          advanceChapterToVerse(quickFullRef.chapter, quickFullRef.book)
        }
        return
      }
      const chosen = quickBookMatches[quickHighlightIdx] ?? quickBookMatches[0]
      if (chosen) {
        advanceBookToChapter(chosen)
      }
      return
    }

    if (quickStage === "chapter") {
      const typed = Number.parseInt(quickInput.replace(/\D/g, ""), 10)
      const ch =
        Number.isFinite(typed) && typed >= 1
          ? typed
          : quickChapterSuggestions[quickHighlightIdx] ?? quickChapterSuggestions[0] ?? 1
      advanceChapterToVerse(ch)
      return
    }

    if (quickStage === "verse") {
      const typed = Number.parseInt(quickInput.replace(/\D/g, ""), 10)
      const vNum =
        Number.isFinite(typed) && typed >= 1
          ? typed
          : quickVerseSuggestions[quickHighlightIdx]?.verse ?? 1
      commitQuickVerse(vNum)
    }
  }, [
    quickStage,
    quickFullRef,
    quickBookMatches,
    quickHighlightIdx,
    quickInput,
    quickChapterSuggestions,
    quickVerseSuggestions,
    advanceBookToChapter,
    advanceChapterToVerse,
    commitQuickVerse,
    resetQuickSearch,
  ])

  const canAdvanceStep = useMemo(() => {
    if (quickStage === "book") {
      return Boolean(quickFullRef || (quickInput.trim().length > 0 && quickBookMatches.length > 0))
    }
    if (quickStage === "chapter") {
      return Boolean(quickBook && (quickInput.replace(/\D/g, "").length > 0 || quickChapterSuggestions.length > 0))
    }
    return Boolean(quickBook && quickChapter)
  }, [quickStage, quickFullRef, quickInput, quickBookMatches.length, quickBook, quickChapterSuggestions.length, quickChapter])

  const shouldShowQuickDropdown = useMemo(() => {
    if (!quickFocused) return false
    if (quickStage === "book") {
      return quickInput.trim().length >= 1 && (quickBookMatches.length > 0 || Boolean(quickFullRef))
    }
    if (quickStage === "chapter") {
      return quickChapterSuggestions.length > 0
    }
    return quickVerseSuggestions.length > 0 || isLoadingQuickVerses
  }, [
    quickFocused,
    quickStage,
    quickInput,
    quickBookMatches.length,
    quickFullRef,
    quickChapterSuggestions.length,
    quickVerseSuggestions.length,
    isLoadingQuickVerses,
  ])

  const handleQuickInputChange = useCallback(
    (rawValue: string) => {
      if (quickStage === "chapter") {
        // Typing ":" inside chapter cleanly commits the typed chapter and moves to Verse!
        if (rawValue.includes(":")) {
          const digits = rawValue.split(":")[0]?.replace(/\D/g, "") ?? ""
          const ch = Number.parseInt(digits, 10)
          if (Number.isFinite(ch) && ch >= 1) {
            advanceChapterToVerse(ch)
            return
          }
        }
        setQuickInput(rawValue.replace(/[^\d]/g, ""))
        setQuickHighlightIdx(0)
        return
      }
      if (quickStage === "verse") {
        setQuickInput(rawValue.replace(/[^\d]/g, ""))
        setQuickHighlightIdx(0)
        return
      }
      setQuickInput(rawValue)
      setQuickHighlightIdx(0)
    },
    [quickStage, advanceChapterToVerse]
  )

  const handleQuickKeyDown = useCallback(
    (e: React.KeyboardEvent<HTMLInputElement>) => {
      if (e.key === "ArrowDown") {
        e.preventDefault()
        const maxLen =
          quickStage === "book"
            ? quickBookMatches.length
            : quickStage === "chapter"
              ? quickChapterSuggestions.length
              : quickVerseSuggestions.length
        if (maxLen > 0) {
          setQuickHighlightIdx((i) => Math.min(i + 1, maxLen - 1))
        }
        return
      }

      if (e.key === "ArrowUp") {
        e.preventDefault()
        setQuickHighlightIdx((i) => Math.max(i - 1, 0))
        return
      }

      if (e.key === "Backspace" && quickInput.length === 0) {
        if (quickStage === "verse") {
          e.preventDefault()
          setQuickStage("chapter")
          setQuickChapter(null)
          setQuickVersesList([])
          setQuickHighlightIdx(0)
          return
        }
        if (quickStage === "chapter") {
          e.preventDefault()
          setQuickStage("book")
          setQuickBook(null)
          setQuickHighlightIdx(0)
          return
        }
      }

      if (e.key === "Enter" || e.key === "Tab") {
        if (canAdvanceStep) {
          e.preventDefault()
          handleQuickStepAdvance()
        }
        return
      }

      if (e.key === "ArrowRight") {
        const atEnd =
          e.currentTarget.selectionStart === quickInput.length &&
          e.currentTarget.selectionEnd === quickInput.length
        if (atEnd && canAdvanceStep) {
          e.preventDefault()
          handleQuickStepAdvance()
        }
        return
      }

      if (e.key === "Escape") {
        e.preventDefault()
        resetQuickSearch(false)
        setQuickFocused(false)
      }
    },
    [
      quickStage,
      quickBookMatches.length,
      quickChapterSuggestions.length,
      quickVerseSuggestions.length,
      quickInput.length,
      canAdvanceStep,
      handleQuickStepAdvance,
      resetQuickSearch,
    ]
  )

  const handleQuickVerseClick = useCallback(
    (verse: Verse) => {
      commitQuickVerse(verse.verse)
    },
    [commitQuickVerse]
  )

  /* ── Scroll helpers ─────────────────────────────────────────────────── */
  const getViewport = (ref: React.RefObject<HTMLDivElement | null>) =>
    ref.current?.querySelector('[data-radix-scroll-area-viewport]') as HTMLElement | null

  // Reset scroll to top whenever chapter or book changes
  useEffect(() => {
    const viewport = getViewport(bookScrollRef)
    if (viewport) viewport.scrollTop = 0
    setShowScrollTop(false)
  }, [selectedBookNumber, chapter])

  // Track scroll position to show/hide "Back to top" button
  useEffect(() => {
    const viewport = getViewport(bookScrollRef)
    if (!viewport) return
    const onScroll = () => setShowScrollTop(viewport.scrollTop > 300)
    viewport.addEventListener("scroll", onScroll)
    return () => viewport.removeEventListener("scroll", onScroll)
  }, [selectedBookNumber, chapter])

  return (
    <div
      ref={panelRef}
      data-slot="search-panel"
      className="flex h-full min-h-0 flex-col overflow-hidden rounded-lg border border-border bg-card outline-none"
      onKeyDown={activeTab === "book" ? handleKeyDown : undefined}
      tabIndex={-1}
    >
      {/* STICKY: Tab row + search input — NEVER scrolls */}
      <div className="flex shrink-0 items-center gap-0 border-b border-border min-h-11">
        <div className="flex items-center gap-1 px-3 py-1.5">
          <button
            data-tour="book-search"
            onClick={() => setActiveTab("book")}
            className={cn(
              "flex items-center gap-1.5 rounded-md border px-2.5 py-1.5 text-xs font-medium transition-colors",
              activeTab === "book"
                ? "border-lime-500/50 bg-lime-500/15 "
                : "border-border text-muted-foreground hover:text-foreground"
            )}
          >
            <BookOpenIcon className={cn("size-3.5", activeTab === "book" ? "text-lime-400" : "text-muted-foreground")} />
            Book search
          </button>
          <button
            data-tour="context-search"
            onClick={() => {
              setActiveTab("context")
              setContextQuery("")
            }}
            className={cn(
              "flex items-center gap-1.5 rounded-md border px-2.5 py-1.5 text-xs font-medium transition-colors",
              activeTab === "context"
                ? "border-lime-500/50 bg-lime-500/15"
                : "border-border bg-background  text-muted-foreground hover:text-foreground"
            )}
          >
            <SparklesIcon className={cn("size-3.5", activeTab === "context" ? "text-lime-400" : "text-muted-foreground")} />
            Context search
          </button>
        </div>

        {activeTab === "book" ? (
          <div className="flex flex-1 items-center gap-2 pr-3 min-w-0">
            <div className="relative flex-1 min-w-[180px]">
              <div
                onClick={() => quickInputRef.current?.focus()}
                className={cn(
                  "flex h-7 w-full items-center gap-1 rounded-md border bg-background px-1.5 transition-colors",
                  quickFocused
                    ? "border-lime-500/70 ring-1 ring-lime-500/30"
                    : "border-input hover:border-border"
                )}
              >
                {quickBook && (
                  <span className="inline-flex shrink-0 items-center gap-1 rounded bg-lime-500/15 border border-lime-500/35 px-1.5 py-0.5 text-[11px] font-semibold text-lime-300">
                    <span className="max-w-[92px] truncate">{quickBook.name}</span>
                    {quickStage === "verse" && quickChapter && (
                      <span className="text-lime-200">{quickChapter}</span>
                    )}
                    <button
                      type="button"
                      onMouseDown={(e) => {
                        e.preventDefault()
                        e.stopPropagation()
                        resetQuickSearch(true)
                      }}
                      title="Clear selection"
                      className="text-lime-300/80 hover:text-lime-100"
                    >
                      <XIcon className="size-2.5" />
                    </button>
                  </span>
                )}

                <div className="relative flex-1 min-w-[60px]">
                  {quickInlineGhost &&
                    quickInlineGhost.toLowerCase().startsWith(quickInput.toLowerCase()) && (
                      <div className="pointer-events-none absolute inset-0 flex items-center text-xs">
                        <span className="invisible whitespace-pre">{quickInput}</span>
                        <span className="text-muted-foreground/65">
                          {quickInlineGhost.slice(quickInput.length)}
                        </span>
                      </div>
                    )}

                  <input
                    ref={quickInputRef}
                    data-tour="quick-nav"
                    value={quickInput}
                    onFocus={() => setQuickFocused(true)}
                    onBlur={() => {
                      setTimeout(() => setQuickFocused(false), 140)
                    }}
                    onChange={(e) => handleQuickInputChange(e.target.value)}
                    onKeyDown={handleQuickKeyDown}
                    placeholder={
                      quickStage === "book"
                        ? worldEnabled && books.length > 0
                          ? `Book (e.g. ${books[0].name})…`
                          : "Type book (e.g. Neh, John 3:16)…"
                        : quickStage === "chapter"
                          ? "Ch #…"
                          : "Verse #…"
                    }
                    className="h-6 w-full bg-transparent text-xs text-foreground placeholder:text-muted-foreground/70 outline-none"
                  />
                </div>

                <Button
                  type="button"
                  size="xs"
                  variant="ghost"
                  disabled={!canAdvanceStep}
                  onMouseDown={(e) => {
                    e.preventDefault()
                    handleQuickStepAdvance()
                  }}
                  title={
                    quickStage === "book"
                      ? "Confirm book and choose Chapter"
                      : quickStage === "chapter"
                        ? "Load chapter and choose Verse"
                        : "Jump to verse"
                  }
                  className={cn(
                    "h-5 shrink-0 gap-0.5 rounded px-1.5 text-[10px] font-semibold",
                    canAdvanceStep
                      ? "bg-lime-500/20 text-lime-300 hover:bg-lime-500/30 hover:text-lime-200"
                      : "text-muted-foreground/50"
                  )}
                >
                  <span>
                    {quickFullRef?.verse
                      ? "Go"
                      : quickStage === "book"
                        ? "Ch"
                        : quickStage === "chapter"
                          ? "Verse"
                          : "Go"}
                  </span>
                  <ChevronRightIcon className="size-3" />
                </Button>
              </div>

              {shouldShowQuickDropdown && (
                <div className="absolute top-full left-0 right-0 mt-1 z-50 max-h-64 overflow-y-auto rounded-md border border-border bg-popover shadow-lg">
                  {quickStage === "book" && quickFullRef && (
                    <div className="p-1">
                      <button
                        type="button"
                        onMouseDown={(e) => {
                          e.preventDefault()
                          handleQuickStepAdvance()
                        }}
                        className="flex w-full items-center justify-between gap-2 rounded-sm bg-accent/60 px-2.5 py-1.5 text-left text-xs text-accent-foreground"
                      >
                        <span className="font-semibold">
                          {quickFullRef.book.name} {quickFullRef.chapter}
                          {quickFullRef.verse ? `:${quickFullRef.verse}` : ""}
                        </span>
                        <span className="text-[10px] text-muted-foreground">Press Enter ↵</span>
                      </button>
                    </div>
                  )}

                  {quickStage === "book" && !quickFullRef && (
                    <div className="p-1 space-y-0.5">
                      <div className="px-2 py-1 text-[10px] font-medium text-muted-foreground">
                        Select Book (Press Enter or click Ch &gt;)
                      </div>
                      {quickBookMatches.map((b, idx) => (
                        <button
                          key={b.book_number}
                          type="button"
                          onMouseDown={(e) => {
                            e.preventDefault()
                            advanceBookToChapter(b)
                          }}
                          className={cn(
                            "flex w-full items-center justify-between gap-2 rounded-sm px-2 py-1.5 text-left text-xs",
                            idx === quickHighlightIdx
                              ? "bg-accent text-accent-foreground"
                              : "hover:bg-accent/60 hover:text-accent-foreground"
                          )}
                        >
                          <div className="flex items-center gap-2 min-w-0">
                            <span className="w-5 text-right text-[10px] font-mono text-muted-foreground shrink-0">
                              {b.abbreviation}
                            </span>
                            <span className="truncate font-medium">{b.name}</span>
                          </div>
                          <span className="shrink-0 text-[10px] text-muted-foreground">
                            {getBookChapterCount(b.book_number)} ch
                          </span>
                        </button>
                      ))}
                    </div>
                  )}

                  {quickStage === "chapter" && quickBook && (
                    <div className="p-2 space-y-1.5">
                      <div className="flex items-center justify-between text-[10px] text-muted-foreground">
                        <span>
                          <strong className="text-foreground">{quickBook.name}</strong> — Type chapter #, then Enter or Verse &gt;
                        </span>
                      </div>
                      <div className="flex flex-wrap gap-1">
                        {quickChapterSuggestions.map((chNum, idx) => (
                          <button
                            key={chNum}
                            type="button"
                            onMouseDown={(e) => {
                              e.preventDefault()
                              advanceChapterToVerse(chNum)
                            }}
                            className={cn(
                              "min-w-8 rounded border px-2 py-1 text-xs font-medium transition-colors",
                              idx === quickHighlightIdx
                                ? "border-lime-500/60 bg-lime-500/20 text-lime-200"
                                : "border-border/70 bg-muted/30 text-foreground hover:bg-accent"
                            )}
                          >
                            {chNum}
                          </button>
                        ))}
                      </div>
                    </div>
                  )}

                  {quickStage === "verse" && (
                    <div className="p-1">
                      <div className="px-2 py-1 text-[10px] font-medium text-muted-foreground">
                        {quickBook?.name} {quickChapter} — Type verse #, then Enter or click
                      </div>
                      {isLoadingQuickVerses ? (
                        <div className="flex items-center gap-2 px-2 py-2 text-xs text-muted-foreground">
                          <Loader2Icon className="size-3.5 animate-spin" />
                          <span>Loading verses…</span>
                        </div>
                      ) : (
                        quickVerseSuggestions.map((verse, idx) => (
                          <button
                            key={verse.id}
                            type="button"
                            onMouseDown={(e) => {
                              e.preventDefault()
                              handleQuickVerseClick(verse)
                            }}
                            className={cn(
                              "flex w-full items-start gap-2 rounded-sm px-2 py-1.5 text-left text-xs",
                              idx === quickHighlightIdx
                                ? "bg-accent text-accent-foreground"
                                : "hover:bg-accent/60 hover:text-accent-foreground"
                            )}
                          >
                            <span className="shrink-0 font-semibold text-primary w-6 text-right">
                              {verse.verse}
                            </span>
                            <span className="flex-1 text-muted-foreground line-clamp-1">
                              {verse.text}
                            </span>
                          </button>
                        ))
                      )}
                    </div>
                  )}
                </div>
              )}
            </div>

            <Select
              value={String(activeTranslationId)}
              disabled={translations.length === 0}
              onValueChange={async (v) => {
                const id = Number(v)
                try {
                  await invoke("set_active_translation", { translationId: id })
                  useBibleStore.getState().setActiveTranslation(id)
                  if (useWorldStore.getState().enabled) {
                    const dto = await invoke<import("@/types/world").WorldModeStateDto>("world_get_state")
                    useWorldStore.getState().syncFromDto(dto)
                  }
                } catch (err) { console.error(err) }
              }}
            >
              <SelectTrigger size="sm" className="h-7 w-[72px] shrink-0 text-xs">
                <SelectValue placeholder={translations.length === 0 ? "..." : undefined} />
              </SelectTrigger>
              <SelectContent>
                {translations.map((t) => (
                  <SelectItem key={t.id} value={String(t.id)}>
                    {t.abbreviation}
                  </SelectItem>
                ))}
              </SelectContent>
            </Select>
            <TranslationInfoPopover
              abbreviation={translations.find((t) => t.id === activeTranslationId)?.abbreviation}
            />
          </div>
        ) : (
          <div className="flex flex-1 items-center gap-2 pr-3">
            <Input
              placeholder="Search verse text..."
              value={contextQuery}
              onChange={(e) => handleContextSearch(e.target.value)}
              className="h-7 flex-1 text-xs"
            />
            <Select
              value={String(activeTranslationId)}
              disabled={translations.length === 0}
              onValueChange={async (v) => {
                const id = Number(v)
                try {
                  await invoke("set_active_translation", { translationId: id })
                  useBibleStore.getState().setActiveTranslation(id)
                  if (useWorldStore.getState().enabled) {
                    const dto = await invoke<import("@/types/world").WorldModeStateDto>("world_get_state")
                    useWorldStore.getState().syncFromDto(dto)
                  }
                } catch (err) { console.error(err) }
              }}
            >
              <SelectTrigger size="sm" className="h-7 w-[72px] shrink-0 text-xs">
                <SelectValue placeholder={translations.length === 0 ? "..." : undefined} />
              </SelectTrigger>
              <SelectContent>
                {translations.map((t) => (
                  <SelectItem key={t.id} value={String(t.id)}>
                    {t.abbreviation}
                  </SelectItem>
                ))}
              </SelectContent>
            </Select>
            <TranslationInfoPopover
              abbreviation={translations.find((t) => t.id === activeTranslationId)?.abbreviation}
            />
          </div>
        )}
      </div>

      {/* World Mode active banner (only visible when World Mode is ON and Audio Autopilot is not taking over) */}
      {worldEnabled && !isAudioPanelTakeover && (
        <div className="flex shrink-0 flex-wrap items-center justify-between gap-2 border-b border-emerald-500/20 bg-emerald-500/5 px-3 py-1.5 text-[0.68rem]">
          <div className="flex items-center gap-1.5 text-emerald-300">
            <GlobeIcon className="size-3 shrink-0" />
            {activeWorldPack ? (
              <span>
                <strong>{activeWorldPack.languageName}</strong> ·{" "}
                {getCoverageBadgeLabel(activeWorldPack.coverage).label} (
                {activeWorldPack.bookCount} books)
              </span>
            ) : (
              <span>
                World Mode{worldLanguage ? ` (${worldLanguage.toUpperCase()})` : ""} — no pack active
              </span>
            )}
          </div>
          <div className="flex items-center gap-2 text-muted-foreground">
            <span className="inline-flex items-center gap-1" title="Spoken English references and quotes automatically map to this pack">
              <MicIcon className="size-2.5 text-amber-400" />
              English speech recognition
            </span>
            <button
              type="button"
              onClick={() => useWorldStore.getState().setPickerOpen(true)}
              className="font-medium text-emerald-300 underline underline-offset-2 hover:text-emerald-200"
            >
              Change / Import
            </button>
          </div>
        </div>
      )}

      {/* Book search tab */}
      {activeTab === "book" && isAudioPanelTakeover && (
        <div className="flex min-h-0 flex-1 flex-col">
          {/* Audio Bible Autopilot banner */}
          <div className="flex shrink-0 flex-wrap items-center justify-between gap-2 border-b border-sky-500/25 bg-sky-500/10 px-3 py-1.5 text-[0.68rem]">
            <div className="flex items-center gap-2 text-sky-200 min-w-0">
              <RadioIcon
                className={cn(
                  "size-3.5 shrink-0",
                  audioIsPlaying && isBroadcastLive
                    ? "text-emerald-400 animate-pulse"
                    : "text-sky-400"
                )}
              />
              <span className="truncate font-semibold text-foreground">
                {audioIsPlaying && isBroadcastLive
                  ? "Audio Autopilot · Live"
                  : audioIsPlaying
                    ? "Audio Autopilot · Playing"
                    : "Audio Mode Active"}
              </span>
              {audioSelectedBible && (
                <span className="shrink-0 rounded border border-sky-500/40 bg-sky-500/15 px-1.5 py-0.2 font-mono text-[0.6rem] text-sky-200">
                  {audioSelectedBible.abbreviation}
                </span>
              )}
              {audioChapterBundle && (
                <span className="hidden sm:inline truncate text-[0.62rem] text-muted-foreground">
                  {audioChapterBundle.timestamps.length > 0
                    ? "Auto-advancing verses & chapters"
                    : "Auto-advancing chapters (manual verse)"}
                </span>
              )}
            </div>
            <div className="flex items-center gap-2 shrink-0">
              {audioIsOfflineDrop && (
                <button
                  type="button"
                  onClick={() => void useAudioModeStore.getState().retryAfterReconnect()}
                  className="inline-flex items-center gap-1 rounded border border-amber-500/45 bg-amber-500/10 px-1.5 py-0.5 text-[0.6rem] font-medium text-amber-300 hover:bg-amber-500/20"
                >
                  <WifiOffIcon className="size-2.5" />
                  Offline · Retry
                </button>
              )}
              <button
                type="button"
                onClick={() => useAudioModeStore.getState().setConsoleOpen(true)}
                className="inline-flex items-center gap-1 font-medium text-sky-300 underline underline-offset-2 hover:text-sky-200"
              >
                <HeadphonesIcon className="size-3" />
                Change Bible / Chapter
              </button>
              <button
                type="button"
                onClick={() => void useAudioModeStore.getState().toggleAudioMode(false)}
                className="inline-flex items-center gap-1 font-medium text-muted-foreground hover:text-foreground"
                title="Exit Audio Mode and return to normal local Bible"
              >
                <PowerOffIcon className="size-3" />
                Normal
              </button>
            </div>
          </div>

          {/* Inline Audio position & autonomous transport bar */}
          <div className="flex shrink-0 items-center justify-between gap-2 border-b border-border px-3 py-1.5">
            <span className="truncate text-xs text-muted-foreground">
              {audioChapterBundle ? (
                <>
                  <span className="font-semibold text-foreground">
                    {audioChapterBundle.bookName}
                  </span>{" "}
                  {audioChapterBundle.chapter}
                  {audioChapterBundle.verses[audioActiveVerseIndex]
                    ? `:${audioChapterBundle.verses[audioActiveVerseIndex].verseLabel}`
                    : ""}
                </>
              ) : (
                <span className="italic">Loading Audio Bible chapter…</span>
              )}
            </span>
            <div className="flex items-center gap-1">
              <Button
                variant="ghost"
                size="icon-xs"
                title="Previous chapter"
                disabled={audioIsLoadingChapter}
                onClick={() => void useAudioModeStore.getState().prevChapter()}
              >
                <ArrowLeftIcon className="size-3" />
              </Button>
              <Button
                variant="ghost"
                size="icon-xs"
                title="Previous verse"
                disabled={!audioChapterBundle || audioChapterBundle.verses.length === 0}
                onClick={() => useAudioModeStore.getState().prevVerse()}
              >
                <ArrowUpIcon className="size-3" />
              </Button>
              <Button
                size="xs"
                disabled={!audioChapterBundle?.audioUrl || audioIsLoadingChapter}
                className="h-6 gap-1 bg-sky-600 px-2 text-[0.65rem] text-white hover:bg-sky-500"
                onClick={() => {
                  const st = useAudioModeStore.getState()
                  if (audioIsPlaying) {
                    st.pause()
                  } else {
                    st.requestPlay()
                    if (!useAudioModeStore.getState().hasAcknowledgedDataWarning) {
                      st.setConsoleOpen(true)
                    }
                  }
                }}
              >
                {audioIsPlaying ? (
                  <>
                    <PauseIcon className="size-2.5" />
                    Pause
                  </>
                ) : (
                  <>
                    <PlayIcon className="size-2.5" />
                    Play
                  </>
                )}
              </Button>
              <Button
                variant="ghost"
                size="icon-xs"
                title="Next verse"
                disabled={!audioChapterBundle || audioChapterBundle.verses.length === 0}
                onClick={() => useAudioModeStore.getState().nextVerse()}
              >
                <ArrowDownIcon className="size-3" />
              </Button>
              <Button
                variant="ghost"
                size="icon-xs"
                title="Next chapter"
                disabled={audioIsLoadingChapter}
                onClick={() => void useAudioModeStore.getState().nextChapter()}
              >
                <ArrowRightIcon className="size-3" />
              </Button>
              {!isBroadcastLive && audioChapterBundle && (
                <Button
                  size="xs"
                  variant="outline"
                  className="ml-1 h-6 gap-1 border-emerald-500/45 bg-emerald-500/10 px-2 text-[0.62rem] font-semibold text-emerald-300 hover:bg-emerald-500/20"
                  onClick={() => {
                    const ok = useAudioModeStore
                      .getState()
                      .sendToLive({ startPlayback: true })
                    if (!ok) {
                      useAudioModeStore.getState().setConsoleOpen(true)
                    }
                  }}
                >
                  <TvIcon className="size-2.5" />
                  Send to Live
                </Button>
              )}
            </div>
          </div>

          {/* Synchronized Audio chapter verses list */}
          <div className="relative flex min-h-0 flex-1 flex-col">
            {audioIsLoadingChapter ? (
              <div className="flex flex-1 flex-col items-center justify-center gap-2 p-6 text-xs text-muted-foreground">
                <Loader2Icon className="size-6 animate-spin text-sky-400" />
                <span>Loading synchronized chapter from Bible Brain…</span>
              </div>
            ) : !audioChapterBundle ? (
              <div className="flex flex-1 flex-col items-center justify-center gap-2 p-6 text-center text-xs text-muted-foreground">
                <HeadphonesIcon className="size-6 text-sky-400" />
                <span>Open Audio Console to choose a book and chapter.</span>
              </div>
            ) : audioChapterBundle.verses.length === 0 ? (
              <div className="flex flex-1 flex-col items-center justify-center gap-2 p-6 text-center text-xs text-muted-foreground">
                <span className="rounded border border-sky-500/40 bg-sky-500/10 px-2 py-0.5 text-[0.65rem] font-medium text-sky-300">
                  Audio Only — {audioChapterBundle.bookName} {audioChapterBundle.chapter}
                </span>
                <p className="max-w-sm">
                  This Bible version provides spoken audio without a matching text fileset for this chapter.
                </p>
              </div>
            ) : (
              <ScrollArea
                key={`audio-main-${audioChapterBundle.bibleId}-${audioChapterBundle.bookId}-${audioChapterBundle.chapter}`}
                className="h-full"
              >
                <div
                  dir={audioTypography.direction}
                  style={{
                    fontFamily: audioTypography.fontFamily
                      ? `"${audioTypography.fontFamily}", serif`
                      : undefined,
                  }}
                  className="flex flex-col gap-0.5 p-2"
                >
                  {audioChapterBundle.verses.map((v, idx) => {
                    const isActive = idx === audioActiveVerseIndex
                    return (
                      <div
                        key={`${v.verseLabel}-${idx}`}
                        id={`audio-main-verse-${idx}`}
                        onClick={() => useAudioModeStore.getState().selectVerseManually(idx)}
                        onDoubleClick={() => {
                          const st = useAudioModeStore.getState()
                          st.selectVerseManually(idx)
                          const ok = st.sendToLive({ startPlayback: true })
                          if (!ok) st.setConsoleOpen(true)
                        }}
                        className={cn(
                          "group flex cursor-pointer items-start gap-3 rounded-lg p-3 transition-colors",
                          isActive
                            ? isBroadcastLive
                              ? "border border-emerald-500/60 bg-emerald-500/12"
                              : "border border-sky-500/60 bg-sky-500/12"
                            : "border border-transparent hover:bg-muted/50"
                        )}
                      >
                        <span
                          className={cn(
                            "w-7 shrink-0 text-right font-mono text-sm font-semibold",
                            isActive
                              ? isBroadcastLive
                                ? "text-emerald-400"
                                : "text-sky-400"
                              : "text-primary"
                          )}
                        >
                          {v.verseLabel}
                        </span>
                        <p className="flex-1 text-sm leading-relaxed text-foreground/90">
                          {v.text}
                        </p>
                        {isActive && (
                          <span
                            className={cn(
                              "shrink-0 rounded-full px-2 py-0.5 text-[0.58rem] font-semibold uppercase tracking-wider",
                              isBroadcastLive
                                ? "bg-emerald-500/20 text-emerald-300"
                                : "bg-sky-500/20 text-sky-300"
                            )}
                          >
                            {audioIsPlaying ? "Reading" : isBroadcastLive ? "Live" : "Selected"}
                          </span>
                        )}
                      </div>
                    )
                  })}
                </div>
              </ScrollArea>
            )}
          </div>

          {audioCopyright && (
            <div className="shrink-0 truncate border-t border-border/60 bg-muted/15 px-3 py-1 text-[0.6rem] text-muted-foreground">
              {audioCopyright.copyrightText} · <strong>{BIBLE_BRAIN_SOURCE_CREDIT}</strong>
            </div>
          )}
        </div>
      )}

      {/* Book search tab (Default Lifestone & World Mode — unchanged when Audio Mode is OFF) */}
      {activeTab === "book" && !isAudioPanelTakeover && (
        <>
          {/* Compact current Scripture position strip */}
          <div className="flex shrink-0 items-center gap-1 border-b border-border px-3 py-1">
            <span className="flex-1 text-xs text-muted-foreground truncate">
              {selectedBook ? (
                <>
                  <span className="font-semibold text-foreground">{selectedBook.name}</span>{" "}
                  {chapter}
                  {effectiveSelectedVerseId
                    ? `:${currentChapter.find((v) => v.id === effectiveSelectedVerseId)?.verse ?? ""}`
                    : ""}
                </>
              ) : (
                <span className="italic">No book selected</span>
              )}
            </span>
            <Button
              variant="ghost"
              size="icon-xs"
              title="Previous chapter"
              onClick={() => {
                if (chapter > 1) {
                  setChapter((c) => c - 1)
                  setSelectedVerseId(null)
                }
              }}
              disabled={!selectedBook || chapter <= 1}
            >
              <ArrowLeftIcon className="size-3" />
            </Button>
            <Button
              variant="ghost"
              size="icon-xs"
              title="Next chapter"
              onClick={() => {
                const maxCh = getBookChapterCount(selectedBook?.book_number)
                if (chapter < maxCh) {
                  setChapter((c) => c + 1)
                  setSelectedVerseId(null)
                }
              }}
              disabled={!selectedBook}
            >
              <ArrowRightIcon className="size-3" />
            </Button>
            <Button
              variant="ghost"
              size="icon-xs"
              title="Previous verse"
              onClick={handleNavVerseUp}
              disabled={!selectedBook}
            >
              <ArrowUpIcon className="size-3" />
            </Button>
            <Button
              variant="ghost"
              size="icon-xs"
              title="Next verse"
              onClick={handleNavVerseDown}
              disabled={!selectedBook}
            >
              <ArrowDownIcon className="size-3" />
            </Button>
            <Button
              variant="ghost"
              size="icon-xs"
              className="text-[10px] px-1.5 w-auto text-muted-foreground hover:text-foreground"
              onClick={handleNavReset}
              title="Focus quick search box"
            >
              ↩ Search
            </Button>
          </div>

          {/* SCROLLABLE: Verse list — only THIS scrolls */}
          <div className="relative flex flex-col min-h-0 flex-1">
            {translations.length === 0 ? (
              <div className="flex flex-col items-center justify-center p-8 text-center gap-3 text-muted-foreground flex-1 my-auto">
                {isInitializing ? (
                  <>
                    <Loader2Icon className="size-8 animate-spin text-primary" />
                    <p className="text-sm font-medium text-foreground">Loading Scripture Database...</p>
                    <p className="text-xs text-muted-foreground max-w-xs">
                      Connecting to local Bible translations. This will take just a moment.
                    </p>
                  </>
                ) : worldEnabled ? (
                  <>
                    <div className="rounded-full bg-emerald-500/10 p-3 text-emerald-400">
                      <GlobeIcon className="size-7" />
                    </div>
                    <p className="text-sm font-medium text-foreground">
                      No World Mode Bible Pack Selected
                    </p>
                    <p className="text-xs text-muted-foreground max-w-xs">
                      Choose a language and download a cleared regional pack, or import a verified `.sqlite` pack from USB / WhatsApp.
                    </p>
                    <Button
                      size="sm"
                      variant="secondary"
                      onClick={() => useWorldStore.getState().setPickerOpen(true)}
                      className="gap-2 text-xs mt-1"
                    >
                      <GlobeIcon className="size-3.5" />
                      Choose Language / Get Packs
                    </Button>
                  </>
                ) : (
                  <>
                    <div className="rounded-full bg-amber-500/10 p-3 text-amber-500">
                      <BookOpenIcon className="size-7" />
                    </div>
                    <p className="text-sm font-medium text-foreground">Scripture Database Offline</p>
                    <p className="text-xs text-muted-foreground max-w-xs">
                      The Bible database could not be loaded on startup.
                    </p>
                    <Button
                      size="sm"
                      variant="secondary"
                      onClick={() => void handleInitialize()}
                      disabled={isInitializing}
                      className="gap-2 text-xs mt-1"
                    >
                      <RefreshCwIcon className={cn("size-3.5", isInitializing && "animate-spin")} />
                      Reconnect Bible Database
                    </Button>
                  </>
                )}
              </div>
            ) : (
              <>
                <ScrollArea
                  key={`book-${selectedBookNumber}-${chapter}`}
                  ref={bookScrollRef}
                  className="h-full"
                >
                  <div className="flex flex-col gap-0 p-2">
                    {currentChapter.map((verse) => (
                      <div
                        key={verse.id}
                        id={`verse-${verse.id}`}
                        onClick={() => handleVerseClick(verse)}
                        onDoubleClick={() => handleVerseDoubleClick(verse)}
                        className={cn(
                          "group flex cursor-pointer items-center gap-3 rounded-lg p-3 transition-colors",
                          verse.id === effectiveSelectedVerseId
                            ? "border border-lime-500/50 bg-lime-500/10"
                            : "border border-transparent hover:bg-muted/50"
                        )}
                      >
                        <span className="w-6 shrink-0 text-right text-sm font-semibold text-primary">
                          {verse.verse}
                        </span>
                        <p
                          dir={activeWorldPack?.textDirection === "rtl" ? "rtl" : undefined}
                          className="flex-1 text-sm leading-relaxed text-foreground/80"
                        >
                          {verse.text}
                        </p>
                        {queuedVerseKeys.has(`${verse.book_number}:${verse.chapter}:${verse.verse}`) ? (
                          <TooltipProvider>
                            <Tooltip>
                              <TooltipTrigger asChild>
                                <span
                                  className="flex size-6 shrink-0 cursor-pointer items-center justify-center"
                                  onClick={(e) => {
                                    e.stopPropagation()
                                    const store = useQueueStore.getState()
                                    const idx = store.findDuplicate(verse.book_number, verse.chapter, verse.verse)
                                    if (idx !== -1) {
                                      store.flashItem(store.items[idx].id)
                                      document.querySelector(`[data-slot="queue-panel"] [data-queue-idx="${idx}"]`)
                                        ?.scrollIntoView({ behavior: "smooth", block: "nearest" })
                                    }
                                  }}
                                >
                                  <CheckIcon className="size-4 text-ai-direct" />
                                </span>
                              </TooltipTrigger>
                              <TooltipContent side="left">Already in queue</TooltipContent>
                            </Tooltip>
                          </TooltipProvider>
                        ) : (
                          <TooltipProvider>
                            <Tooltip>
                              <TooltipTrigger asChild>
                                <Button
                                  variant="ghost"
                                  size="icon-xs"
                                  className={cn(
                                    "shrink-0 opacity-0 group-hover:opacity-100 transition-opacity",
                                    verse.id === effectiveSelectedVerseId
                                      ? "hover:bg-lime-500/20 hover:text-lime-500"
                                      : "bg-primary/40! text-primary-foreground hover:bg-primary!"
                                  )}
                                  onClick={(e) => {
                                    e.stopPropagation()
                                    useQueueStore.getState().addItem({
                                      id: crypto.randomUUID(),
                                      verse,
                                      reference: `${verse.book_name} ${verse.chapter}:${verse.verse}`,
                                      confidence: 1,
                                      source: "manual",
                                      added_at: Date.now(),
                                    })
                                  }}
                                >
                                  <PlusIcon className="size-3" />
                                </Button>
                              </TooltipTrigger>
                              <TooltipContent side="left">Add to queue</TooltipContent>
                            </Tooltip>
                          </TooltipProvider>
                        )}
                      </div>
                    ))}
                  </div>
                </ScrollArea>

                {/* Floating "Back to top" button */}
                {showScrollTop && (
                  <Button
                    variant="secondary"
                    size="sm"
                    className="absolute bottom-3 right-3 z-50 h-8 shadow-lg border border-border/50 bg-background/90 backdrop-blur-sm hover:bg-background"
                    onClick={() => {
                      const viewport = getViewport(bookScrollRef)
                      if (viewport) viewport.scrollTop = 0
                      setShowScrollTop(false)
                    }}
                  >
                    <ArrowUpIcon className="size-3.5 mr-1" />
                    Top
                  </Button>
                )}
              </>
            )}
          </div>
        </>
      )}

      {/* Context search tab — semantic AI search */}
      {activeTab === "context" && (
        <div className="relative flex flex-col min-h-0 flex-1">
          <ScrollArea ref={contextScrollRef} className="h-full">
            <div className="flex flex-col gap-0 p-2">
              {contextQuery.length < 5 && (
                <p className="p-4 text-center text-xs text-muted-foreground">
                  Search by meaning — type a phrase, paraphrase, or topic...
                </p>
              )}
              {contextQuery.length >= 5 && semanticResults.length === 0 && (
                <p className="p-4 text-center text-xs text-muted-foreground">
                  No results found
                </p>
              )}
              {semanticResults.map((result, idx) => (
                <div
                  key={`${result.book_number}-${result.chapter}-${result.verse}-${idx}`}
                  onClick={() => {
                    bibleActions.selectVerse({
                      id: 0,
                      translation_id: activeTranslationId,
                      book_number: result.book_number,
                      book_name: result.book_name,
                      book_abbreviation: "",
                      chapter: result.chapter,
                      verse: result.verse,
                      text: result.verse_text,
                    })
                    if (useBroadcastStore.getState().currentMedia) {
                      useBroadcastStore.getState().setCurrentMedia(null)
                    }
                  }}
                  onDoubleClick={() => {
                    bibleActions.selectVerse({
                      id: 0,
                      translation_id: activeTranslationId,
                      book_number: result.book_number,
                      book_name: result.book_name,
                      book_abbreviation: "",
                      chapter: result.chapter,
                      verse: result.verse,
                      text: result.verse_text,
                    })
                    useBroadcastStore.getState().setLive(true)
                    if (useBroadcastStore.getState().currentMedia) {
                      useBroadcastStore.getState().setCurrentMedia(null)
                    }
                  }}
                  className="group flex flex-col cursor-pointer gap-1 rounded-lg p-3 transition-colors hover:bg-muted/50 relative"
                >
                  <div className="flex shrink-0 flex-row items-start gap-2">
                    <span className="text-xs font-semibold ">
                      {result.book_name}   {result.chapter}:{result.verse}
                    </span>
                    <span
                      className="mt-0.5 text-[0.5rem] text-muted-foreground"
                    >
                      {Math.round(result.similarity * 100)}%
                    </span>
                  </div>
                  <p className="flex-1 text-xs leading-relaxed text-muted-foreground">
                    <HighlightedText text={result.verse_text} query={contextQuery} />
                  </p>
                  {queuedVerseKeys.has(`${result.book_number}:${result.chapter}:${result.verse}`) ? (
                    <TooltipProvider>
                      <Tooltip>
                        <TooltipTrigger asChild>
                          <span
                            className="flex size-6 absolute right-2 top-1/2 -translate-y-1/2 shrink-0 cursor-pointer items-center justify-center"
                            onClick={(e) => {
                              e.stopPropagation()
                              const store = useQueueStore.getState()
                              const idx = store.findDuplicate(result.book_number, result.chapter, result.verse)
                              if (idx !== -1) {
                                store.flashItem(store.items[idx].id)
                                document.querySelector(`[data-slot="queue-panel"] [data-queue-idx="${idx}"]`)
                                  ?.scrollIntoView({ behavior: "smooth", block: "nearest" })
                              }
                            }}
                          >
                            <CheckIcon className="size-4 text-ai-direct" />
                          </span>
                        </TooltipTrigger>
                        <TooltipContent side="left">Already in queue</TooltipContent>
                      </Tooltip>
                    </TooltipProvider>
                  ) : (
                    <TooltipProvider>
                      <Tooltip>
                        <TooltipTrigger asChild>
                          <Button
                            variant="ghost"
                            size="icon-xs"
                            className="absolute right-2 top-1/2 -translate-y-1/2 shrink-0 opacity-0 group-hover:opacity-100 transition-opacity bg-primary text-primary-foreground hover:bg-primary/80"
                            onClick={(e) => {
                              e.stopPropagation()
                              useQueueStore.getState().addItem({
                                id: crypto.randomUUID(),
                                verse: {
                                  id: 0,
                                  translation_id: activeTranslationId,
                                  book_number: result.book_number,
                                  book_name: result.book_name,
                                  book_abbreviation: "",
                                  chapter: result.chapter,
                                  verse: result.verse,
                                  text: result.verse_text,
                                },
                                reference: `${result.book_name} ${result.chapter}:${result.verse}`,
                                confidence: result.similarity,
                                source: "manual",
                                added_at: Date.now(),
                              })
                            }}
                          >
                            <PlusIcon className="size-3" />
                          </Button>
                        </TooltipTrigger>
                        <TooltipContent side="left">Add to queue</TooltipContent>
                      </Tooltip>
                    </TooltipProvider>
                  )}
                </div>
              ))}
            </div>
          </ScrollArea>
        </div>
      )}
    </div>
  )
}