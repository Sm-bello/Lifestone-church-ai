import { useEffect } from "react"
import { PanelHeader } from "@/components/ui/panel-header"
import { CanvasVerse } from "@/components/ui/canvas-verse"
import { Switch } from "@/components/ui/switch"
import { cn } from "@/lib/utils"
import { useBroadcastStore, useBibleStore, useAudioModeStore } from "@/stores"
import { deriveLiveVerse } from "@/hooks/use-broadcast"

export function LiveOutputPanel() {
  const isLive = useBroadcastStore((s) => s.isLive)
  const themes = useBroadcastStore((s) => s.themes)
  const activeThemeId = useBroadcastStore((s) => s.activeThemeId)
  const currentMedia = useBroadcastStore((s) => s.currentMedia)

  const selectedVerse = useBibleStore((s) => s.selectedVerse)
  const translations = useBibleStore((s) => s.translations)
  const activeTranslationId = useBibleStore((s) => s.activeTranslationId)
  const audioEnabled = useAudioModeStore((s) => s.enabled)
  const audioBible = useAudioModeStore((s) => s.selectedBible)
  const audioBundle = useAudioModeStore((s) => s.chapterBundle)
  const audioVerseIndex = useAudioModeStore((s) => s.activeVerseIndex)
  const audioIsPlaying = useAudioModeStore((s) => s.isPlaying)
  const audioOfflineDrop = useAudioModeStore((s) => s.isOfflineDrop)
  const audioOverride = useAudioModeStore((s) => s.overrideLiveScreen)

  const activeTheme = themes.find((t) => t.id === activeThemeId) ?? themes[0]
  const translation =
    translations.find((t) => t.id === activeTranslationId)?.abbreviation ?? "KJV"

  // Subscribe to audio mode fields so verse/chapter auto-advance updates Live Output, Projector & NDI immediately
  void audioBible
  void audioVerseIndex
  void audioOfflineDrop
  void audioOverride

  const verseData = deriveLiveVerse({
    isLive,
    selectedVerse,
    translation,
  })

  useEffect(() => {
    useBroadcastStore.getState().setLiveVerse(verseData)
  }, [verseData])

  return (
    <div
      data-slot="live-output-panel"
      className={cn(
        "flex min-h-0 flex-col overflow-hidden rounded-lg border border-border bg-card",
        isLive && "shadow-[inset_0_2px_0_0_rgba(16,185,129,0.3)]"
      )}
    >
      <PanelHeader title="Live display">
        <div className="flex items-center gap-2">
          {audioEnabled && audioBundle && isLive && (
            <span className="inline-flex items-center gap-1 rounded-full border border-emerald-500/40 bg-emerald-500/15 px-2 py-0.5 text-[0.58rem] font-semibold uppercase tracking-wider text-emerald-300">
              <span className={audioIsPlaying ? "size-1.5 animate-pulse rounded-full bg-emerald-400" : "size-1.5 rounded-full bg-emerald-400/70"} />
              {audioIsPlaying ? "Audio Live" : "Audio Ready"}
            </span>
          )}
          <label className="flex items-center gap-2">
            <span
              className={cn(
                "text-[0.625rem] font-medium uppercase tracking-wider transition-colors",
                isLive ? "text-emerald-400" : "text-muted-foreground"
              )}
            >
              {isLive ? "Live" : "Go live"}
            </span>
            <Switch
              checked={isLive}
              onCheckedChange={(checked) =>
                useBroadcastStore.getState().setLive(checked)
              }
              className="data-[state=checked]:bg-emerald-500"
            />
          </label>
        </div>
      </PanelHeader>

      <div
        className={cn(
          "flex min-h-0 flex-1 items-center justify-center p-3 transition-opacity",
          !isLive && "opacity-40"
        )}
      >
        <CanvasVerse theme={activeTheme} verse={verseData} media={currentMedia} />
      </div>
    </div>
  )
}