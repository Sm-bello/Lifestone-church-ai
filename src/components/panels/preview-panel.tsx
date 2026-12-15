import { useEffect } from "react"
import { PanelHeader } from "@/components/ui/panel-header"
import { CanvasVerse } from "@/components/ui/canvas-verse"
import { useBibleStore, useBroadcastStore, useAudioModeStore } from "@/stores"
import { bibleActions } from "@/hooks/use-bible"
import { toVerseRenderData } from "@/hooks/use-broadcast"

export function PreviewPanel() {
  const selectedVerse = useBibleStore((s) => s.selectedVerse)
  const translations = useBibleStore((s) => s.translations)
  const activeTranslationId = useBibleStore((s) => s.activeTranslationId)
  const audioEnabled = useAudioModeStore((s) => s.enabled)
  const audioBible = useAudioModeStore((s) => s.selectedBible)
  const audioBundle = useAudioModeStore((s) => s.chapterBundle)
  const audioActiveVerseIdx = useAudioModeStore((s) => s.activeVerseIndex)
  const audioIsPlaying = useAudioModeStore((s) => s.isPlaying)
  const audioOfflineDrop = useAudioModeStore((s) => s.isOfflineDrop)

  // Keep subscription active so Bible switch or offline-drop snapshot triggers immediate re-render
  void audioBible
  void audioOfflineDrop

  // When translation changes, re-fetch the selected verse in the new translation
  useEffect(() => {
    const verse = useBibleStore.getState().selectedVerse
    if (verse && verse.book_number > 0 && verse.chapter > 0 && verse.verse > 0) {
      bibleActions
        .fetchVerse(verse.book_number, verse.chapter, verse.verse)
        .then((v) => {
          if (v) bibleActions.selectVerse(v)
        })
        .catch(() => {})
    }
  }, [activeTranslationId])

  const themes = useBroadcastStore((s) => s.themes)
  const activeThemeId = useBroadcastStore((s) => s.activeThemeId)
  const currentMedia = useBroadcastStore((s) => s.currentMedia)

  const activeTheme = themes.find((t) => t.id === activeThemeId) ?? themes[0]
  const translation = translations.find((t) => t.id === activeTranslationId)?.abbreviation ?? "KJV"

  const verseData =
    audioEnabled && (audioBundle || audioActiveVerseIdx >= 0)
      ? useAudioModeStore.getState().deriveCurrentVerseRenderData()
      : selectedVerse
      ? toVerseRenderData(selectedVerse, translation)
      : null

  return (
    <div
      data-slot="preview-panel"
      className="flex min-h-0 flex-col overflow-hidden rounded-lg border border-border bg-card"
    >
      <PanelHeader title="Program preview">
        {audioEnabled && audioBundle && (
          <span className="inline-flex items-center gap-1 rounded-full border border-sky-500/40 bg-sky-500/10 px-2 py-0.5 text-[0.58rem] font-semibold uppercase tracking-wider text-sky-300">
            <span className={audioIsPlaying ? "size-1.5 animate-pulse rounded-full bg-sky-400" : "size-1.5 rounded-full bg-sky-400/60"} />
            {audioIsPlaying ? "Audio Autopilot" : "Audio Mode"}
          </span>
        )}
      </PanelHeader>
      <div className="flex min-h-0 flex-1 items-center justify-center p-3">
        <CanvasVerse theme={activeTheme} verse={verseData} media={currentMedia} />
      </div>
    </div>
  )
}