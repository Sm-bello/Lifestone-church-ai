import { useState, useEffect, useCallback, useRef } from "react"
import { invoke } from "@tauri-apps/api/core"
import { toast } from "sonner"

import { Button } from "@/components/ui/button"
import { Badge } from "@/components/ui/badge"
import { Input } from "@/components/ui/input"
import {
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue,
} from "@/components/ui/select"
import { RadioGroup, RadioGroupItem } from "@/components/ui/radio-group"
import { Slider } from "@/components/ui/slider"
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogTitle,
  DialogTrigger,
} from "@/components/ui/dialog"
import {
  Sidebar,
  SidebarContent,
  SidebarGroup,
  SidebarGroupContent,
  SidebarMenu,
  SidebarMenuButton,
  SidebarMenuItem,
  SidebarProvider,
} from "@/components/ui/sidebar"
import {
  MicIcon,
  TvIcon,
  KeyIcon,
  SettingsIcon,
  CheckIcon,
  BookOpenIcon,
  RadioIcon,
  HelpCircleIcon,
  GraduationCapIcon,
  BrainCircuitIcon,
  AwardIcon,
  Volume2Icon,
  WifiIcon,
  RefreshCwIcon,
  ShieldCheckIcon,
  HeartHandshakeIcon,
} from "lucide-react"
import { useSettingsStore, useBroadcastStore, useWorldStore, useAudioModeStore } from "@/stores"
import { useAudioOutputs } from "@/hooks/use-audio-outputs"
import { useBuildEdition } from "@/hooks/use-build-edition"
import { resolveBuildTimeBibleBrainKey } from "@/lib/bible-brain-provider"
import { useTutorialStore } from "@/stores/tutorial-store"
import { useSettingsDialogStore } from "@/lib/settings-dialog"
import { CreditsListContent } from "@/components/credits-dialog"
import { DeveloperStorySection } from "@/components/developer-story-section"
import { openExternalUrl } from "@/lib/open-external"
import {
  TRANSLATION_ATTRIBUTIONS,
  getTranslationAttribution,
  toTranslationCreditsSlide,
} from "@/lib/translation-credits"
import type { DeviceInfo } from "@/types/audio"

/* -------------------------------------------------------------------------- */
/*  Nav definition                                                            */
/* -------------------------------------------------------------------------- */

type NavSection = "audio" | "speech" | "bible" | "display" | "api-keys" | "remote" | "credits" | "help" | "developer"

const navItems: { name: string; id: NavSection; icon: React.ReactNode }[] = [
  {
    name: "Audio",
    id: "audio",
    icon: <MicIcon strokeWidth={2} />,
  },
  {
    name: "Speech Recognition",
    id: "speech",
    icon: <BrainCircuitIcon strokeWidth={2} />,
  },
  {
    name: "Bible",
    id: "bible",
    icon: <BookOpenIcon strokeWidth={2} />,
  },
  {
    name: "Display Mode",
    id: "display",
    icon: <TvIcon strokeWidth={2} />,
  },
  {
    name: "Remote Control",
    id: "remote",
    icon: <RadioIcon strokeWidth={2} />,
  },
  {
    name: "API Keys",
    id: "api-keys",
    icon: <KeyIcon strokeWidth={2} />,
  },
  {
    name: "About & Credits",
    id: "credits",
    icon: <AwardIcon strokeWidth={2} />,
  },
  {
    name: "Help",
    id: "help",
    icon: <HelpCircleIcon strokeWidth={2} />,
  },
  {
    name: "About the Developer",
    id: "developer",
    icon: <HeartHandshakeIcon strokeWidth={2} className="text-amber-400" />,
  },
]

/* -------------------------------------------------------------------------- */
/*  Section: Audio                                                            */
/* -------------------------------------------------------------------------- */

function AudioSection() {
  const {
    audioDeviceId,
    setAudioDeviceId,
    audioOutputDeviceId,
    setAudioOutputDeviceId,
    gain,
    setGain,
  } = useSettingsStore()
  const audioOutputs = useAudioOutputs()
  const edition = useBuildEdition()

  const [devices, setDevices] = useState<DeviceInfo[]>([])
  const [loading, setLoading] = useState(true)

  const loadDevices = useCallback(async () => {
    try {
      setLoading(true)
      const result = await invoke<DeviceInfo[]>("get_audio_devices")
      setDevices(result)
    } catch {
      // Tauri command may not be available during dev
      setDevices([])
    } finally {
      setLoading(false)
    }
  }, [])

  useEffect(() => {
    loadDevices()
  }, [loadDevices])

  // gain is 0.0-2.0 in store, display as 0-100%
  const gainPercent = Math.round((gain / 2.0) * 100)

  return (
    <div className="flex flex-col gap-6">
      {/* Device selector */}
      <div className="flex flex-col gap-2">
        <label className="text-xs font-medium uppercase tracking-wider text-muted-foreground">
          Input Device
        </label>
        <Select
          value={audioDeviceId ?? "__default__"}
          onValueChange={(v) => setAudioDeviceId(v === "__default__" ? null : v)}
          disabled={loading}
        >
          <SelectTrigger className="h-8 text-xs">
            <SelectValue
              placeholder={loading ? "Loading devices..." : "System default"}
            />
          </SelectTrigger>
          <SelectContent>
            <SelectItem value="__default__">System default</SelectItem>
            {devices.map((device) => (
              <SelectItem key={device.id} value={device.id}>
                {device.name}
                {device.is_default ? " (default)" : ""}
              </SelectItem>
            ))}
          </SelectContent>
        </Select>
        <p className="text-[0.625rem] text-muted-foreground">
          Selected device persists across sessions. Leave as system default to
          follow OS audio routing.
        </p>
      </div>

      {/* Input gain */}
      <div className="flex flex-col gap-2">
        <div className="flex items-center justify-between">
          <label className="text-xs font-medium uppercase tracking-wider text-muted-foreground">
            Input Gain
          </label>
          <span className="text-xs tabular-nums text-muted-foreground">
            {gainPercent}%
          </span>
        </div>
        <Slider
          min={0}
          max={100}
          step={1}
          value={[gainPercent]}
          onValueChange={([v]) => setGain((v / 100) * 2.0)}
        />
        <p className="text-[0.625rem] text-muted-foreground">
          Amplifies the incoming audio signal before transcription. 50% is unity
          gain.
        </p>
      </div>

      {/* Audio Output / HDMI Cable Routing */}
      <div className="flex flex-col gap-2 border-t border-border pt-4">
        <div className="flex items-center justify-between gap-2">
          <div className="flex items-center gap-2">
            <label className="flex items-center gap-1.5 text-xs font-medium uppercase tracking-wider text-muted-foreground">
              <Volume2Icon className="size-3.5" />
              Audio Output (Speakers / HDMI Cable)
            </label>
            {audioOutputs.hasHdmiOutput && (
              <Badge variant="outline" className="border-emerald-500/40 text-[0.55rem] text-emerald-300">
                HDMI Audio Ready
              </Badge>
            )}
          </div>
          <div className="flex items-center gap-1.5">
            {audioOutputs.hasRedactedLabels && (
              <Button
                type="button"
                size="xs"
                variant="outline"
                className="h-6 text-[0.625rem]"
                onClick={() => void audioOutputs.unlockDeviceLabels()}
              >
                Reveal Device Names
              </Button>
            )}
            <Button
              type="button"
              size="icon-xs"
              variant="ghost"
              className="h-6 w-6"
              title="Refresh audio output devices"
              onClick={() => void audioOutputs.refreshOutputs()}
            >
              <RefreshCwIcon className={`size-3 ${audioOutputs.loading ? "animate-spin" : ""}`} />
            </Button>
          </div>
        </div>
        <Select
          value={audioOutputDeviceId ?? "__default__"}
          onValueChange={(v) => setAudioOutputDeviceId(v === "__default__" ? null : v)}
        >
          <SelectTrigger className="h-8 text-xs">
            <SelectValue placeholder="System default speakers" />
          </SelectTrigger>
          <SelectContent>
            <SelectItem value="__default__">System default output</SelectItem>
            {audioOutputs.browserOutputs
              .filter((o) => o.sinkId !== "default")
              .map((out) => (
                <SelectItem key={out.sinkId} value={out.sinkId}>
                  {out.isHdmi ? `📺 HDMI · ${out.label}` : out.label}
                </SelectItem>
              ))}
          </SelectContent>
        </Select>
        <p className="text-[0.625rem] leading-relaxed text-muted-foreground">
          {edition.platform === "macos" ? (
            <>
              On macOS, select your HDMI TV, projector, or sanctuary soundboard
              under <strong>System Settings → Sound → Output</strong> for Audio Mode
              chapter playback.
            </>
          ) : (
            <>
              Choose your HDMI TV, sanctuary soundboard, or speakers for Audio Mode
              chapter playback.{" "}
              {!audioOutputs.hasHdmiOutput &&
                "No HDMI audio device detected yet — connect an audio-capable HDMI display/projector and click Refresh."}
            </>
          )}
        </p>
      </div>
    </div>
  )
}

/* -------------------------------------------------------------------------- */
/*  Section: Speech Recognition                                               */
/* -------------------------------------------------------------------------- */

function SpeechSection() {
  const {
    sttProvider,
    setSttProvider,
    deepgramApiKey,
    setDeepgramApiKey,
    whisperModel,
    setWhisperModel,
  } = useSettingsStore()
  const edition = useBuildEdition()
  const effectiveProvider = edition.isLite ? "deepgram" : sttProvider

  const [keyValue, setKeyValue] = useState(deepgramApiKey ?? "")
  const [saved, setSaved] = useState(false)

  const handleSaveKey = () => {
    setDeepgramApiKey(keyValue || null)
    setSaved(true)
    setTimeout(() => setSaved(false), 2000)
  }

  return (
    <div className="flex flex-col gap-6">
      {/* Provider selector */}
      <div className="flex flex-col gap-3">
        <label className="text-xs font-medium uppercase tracking-wider text-muted-foreground">
          Provider
        </label>

        <RadioGroup
          value={effectiveProvider}
          onValueChange={(v) => {
            if (edition.isLite && v === "whisper") return
            setSttProvider(v as "deepgram" | "whisper")
          }}
          className="gap-3"
        >
          {/* Deepgram (cloud) */}
          <label
            className={`flex cursor-pointer items-start gap-3 rounded-lg border p-3 transition-colors has-data-[state=checked]:border-primary/50 has-data-[state=checked]:bg-primary/5 has-data-[state=checked]:ring-1 has-data-[state=checked]:ring-primary/20 ${
              sttProvider !== "deepgram" ? "hover:border-muted-foreground/25" : ""
            }`}
          >
            <RadioGroupItem value="deepgram" className="mt-0.5" />
            <div className="flex flex-col gap-1">
              <span className="text-xs font-medium text-foreground">
                Cloud (Deepgram)
              </span>
              <p className="text-[0.625rem] leading-relaxed text-muted-foreground">
                Uses Deepgram Nova-3 for real-time streaming transcription.
                Requires an API key and internet connection. Best accuracy with
                keyword boosting for Bible terms.
              </p>
            </div>
          </label>

          {/* Whisper (local) */}
          <label
            className={`flex items-start gap-3 rounded-lg border p-3 transition-colors ${
              edition.isLite
                ? "cursor-not-allowed border-border/60 bg-muted/20 opacity-75"
                : "cursor-pointer has-data-[state=checked]:border-primary/50 has-data-[state=checked]:bg-primary/5 has-data-[state=checked]:ring-1 has-data-[state=checked]:ring-primary/20"
            } ${
              !edition.isLite && sttProvider !== "whisper"
                ? "hover:border-muted-foreground/25"
                : ""
            }`}
          >
            <RadioGroupItem
              value="whisper"
              disabled={edition.isLite}
              className="mt-0.5"
            />
            <div className="flex flex-col gap-1">
              <div className="flex items-center gap-2">
                <span className="text-xs font-medium text-foreground">
                  Local · Offline (Whisper Cascaded AI)
                </span>
                {edition.isLite && (
                  <Badge
                    variant="outline"
                    className="border-cyan-500/40 text-[0.55rem] text-cyan-300"
                  >
                    Standard GPU Edition Only
                  </Badge>
                )}
              </div>
              <p className="text-[0.625rem] leading-relaxed text-muted-foreground">
                {edition.isLite
                  ? "Omitted in Lifestone Lite to save 300+ MB of disk/RAM and prevent CPU lag on low-commodity computers. Use Audio Mode, World Mode, or Cloud Deepgram above."
                  : "High-speed dual-engine Whisper Base (142 MB) + Tiny (75 MB). Instant sub-second screen navigation and continuous offline Scripture speech recognition. 100% offline, zero cloud latency."}
              </p>
            </div>
          </label>
        </RadioGroup>
      </div>

      {/* Whisper model selector — show when whisper is selected on Standard */}
      {effectiveProvider === "whisper" && !edition.isLite && (
        <div className="flex flex-col gap-2">
          <label className="text-xs font-medium uppercase tracking-wider text-muted-foreground">
            Speech Engine Mode
          </label>
          <div className="flex flex-col gap-2">
            <button
              type="button"
              className={`flex cursor-pointer items-center justify-between rounded-lg border px-3 py-2 text-left text-xs transition-colors ${
                whisperModel === "ggml-base.bin"
                  ? "border-emerald-500/50 bg-emerald-500/10 text-emerald-300"
                  : "border-border hover:border-muted-foreground/30 text-foreground"
              }`}
              onClick={() => setWhisperModel("ggml-base.bin")}
            >
              <div className="flex flex-col">
                <span className="font-semibold">Dual-Engine Cascade (Base 142MB + Tiny 75MB)</span>
                <span className="text-[0.65rem] text-muted-foreground">
                  Recommended: Sub-second voice commands ("next verse") + continuous sermon accuracy
                </span>
              </div>
              {whisperModel === "ggml-base.bin" && (
                <Badge variant="outline" className="border-emerald-500/50 text-[0.6rem] text-emerald-400">
                  Active
                </Badge>
              )}
            </button>

            <button
              type="button"
              className={`flex cursor-pointer items-center justify-between rounded-lg border px-3 py-2 text-left text-xs transition-colors ${
                whisperModel === "ggml-tiny.bin"
                  ? "border-emerald-500/50 bg-emerald-500/10 text-emerald-300"
                  : "border-border hover:border-muted-foreground/30 text-foreground"
              }`}
              onClick={() => setWhisperModel("ggml-tiny.bin")}
            >
              <div className="flex flex-col">
                <span className="font-semibold">Whisper Tiny (75MB Standalone)</span>
                <span className="text-[0.65rem] text-muted-foreground">
                  Maximum speed on ultra-low-spec CPU laptops
                </span>
              </div>
              {whisperModel === "ggml-tiny.bin" && (
                <Badge variant="outline" className="border-emerald-500/50 text-[0.6rem] text-emerald-400">
                  Active
                </Badge>
              )}
            </button>
          </div>
          <p className="text-[0.625rem] text-muted-foreground">
            Both models are bundled directly with Lifestone. Zero external network calls or daemons.
          </p>
        </div>
      )}

      {/* Deepgram settings — show when deepgram is selected */}
      {effectiveProvider === "deepgram" && (
        <div className="flex flex-col gap-2">
          <div className="flex items-center gap-2">
            <label className="text-xs font-medium uppercase tracking-wider text-muted-foreground">
              Deepgram API Key
            </label>
            {deepgramApiKey && (
              <Badge variant="outline" className="text-[0.5rem]">
                Key configured
              </Badge>
            )}
          </div>
          <div className="flex gap-2">
            <Input
              type="password"
              placeholder="Enter your Deepgram API key..."
              value={keyValue}
              onChange={(e) => setKeyValue(e.target.value)}
              className="flex-1 text-xs"
            />
            <Button size="sm" onClick={handleSaveKey}>
              {saved ? (
                <>
                  <CheckIcon className="size-3" />
                  Saved
                </>
              ) : (
                "Save"
              )}
            </Button>
          </div>
          <p className="text-[0.625rem] text-muted-foreground">
            Required for live transcription. Get a key at{" "}
            <span className="text-primary">deepgram.com</span>
          </p>
        </div>
      )}
    </div>
  )
}

/* -------------------------------------------------------------------------- */
/*  Section: Display Mode                                                     */
/* -------------------------------------------------------------------------- */

function DisplayModeSection() {
  const {
    autoMode,
    setAutoMode,
    confidenceThreshold,
    setConfidenceThreshold,
  } = useSettingsStore()

  const thresholdPercent = Math.round(confidenceThreshold * 100)

  return (
    <div className="flex flex-col gap-6">
      {/* Mode selector */}
      <div className="flex flex-col gap-3">
        <label className="text-xs font-medium uppercase tracking-wider text-muted-foreground">
          Broadcast Mode
        </label>

        <RadioGroup
          value={autoMode ? "auto" : "manual"}
          onValueChange={(v) => setAutoMode(v === "auto")}
          className="gap-3"
        >
          {/* Auto mode */}
          <label
            className={`flex cursor-pointer items-start gap-3 rounded-lg border p-3 transition-colors has-data-[state=checked]:border-primary/50 has-data-[state=checked]:bg-primary/5 has-data-[state=checked]:ring-1 has-data-[state=checked]:ring-primary/20 ${
              !autoMode ? "hover:border-muted-foreground/25" : ""
            }`}
          >
            <RadioGroupItem value="auto" className="mt-0.5" />
            <div className="flex flex-col gap-1">
              <span className="text-xs font-medium text-foreground">Auto</span>
              <p className="text-[0.625rem] leading-relaxed text-muted-foreground">
                Automatically displays the highest-confidence detected verse on
                broadcast output. A 2.5-second cooldown prevents rapid flickering.
                Best for hands-off operation.
              </p>
            </div>
          </label>

          {/* Manual mode */}
          <label
            className={`flex cursor-pointer items-start gap-3 rounded-lg border p-3 transition-colors has-data-[state=checked]:border-primary/50 has-data-[state=checked]:bg-primary/5 has-data-[state=checked]:ring-1 has-data-[state=checked]:ring-primary/20 ${
              autoMode ? "hover:border-muted-foreground/25" : ""
            }`}
          >
            <RadioGroupItem value="manual" className="mt-0.5" />
            <div className="flex flex-col gap-1">
              <span className="text-xs font-medium text-foreground">Manual</span>
              <p className="text-[0.625rem] leading-relaxed text-muted-foreground">
                Nothing goes to broadcast until you explicitly send it. Detected
                verses still appear in the AI Detections panel and queue, but you
                decide which ones to display and when. Best for important services.
              </p>
            </div>
          </label>
        </RadioGroup>
      </div>

      {/* Confidence threshold — only when auto */}
      {autoMode && (
        <div className="flex flex-col gap-2">
          <div className="flex items-center justify-between">
            <label className="text-xs font-medium uppercase tracking-wider text-muted-foreground">
              Confidence Threshold
            </label>
            <span className="text-xs tabular-nums text-muted-foreground">
              {thresholdPercent}%
            </span>
          </div>
          <Slider
            min={35}
            max={100}
            step={1}
            value={[thresholdPercent]}
            onValueChange={([v]) => setConfidenceThreshold(v / 100)}
          />
          <p className="text-[0.625rem] text-muted-foreground">
            Only verses with confidence above this threshold will be sent to
            broadcast automatically. Higher values reduce false positives.
          </p>
        </div>
      )}
    </div>
  )
}

/* -------------------------------------------------------------------------- */
/*  Section: API Keys                                                         */
/* -------------------------------------------------------------------------- */

function ApiKeysSection() {
  const {
    deepgramApiKey,
    sttProvider,
    bibleBrainApiKey,
    setBibleBrainApiKey,
    allowBundledAudioKey,
    setAllowBundledAudioKey,
  } = useSettingsStore()
  const [bbInput, setBbInput] = useState(bibleBrainApiKey ?? "")
  const [bbSaved, setBbSaved] = useState(false)
  const buildTimeKeyPresent = Boolean(resolveBuildTimeBibleBrainKey())

  const handleAllowBundledKey = () => {
    setAllowBundledAudioKey(true)
    toast.success("Audio Bible API Key Allowed", {
      description: "Internet connection is required to stream Faith Comes By Hearing chapter audio.",
    })
    const audioStore = useAudioModeStore.getState()
    const shouldReturnToAudio = audioStore.returnToAudioAfterKeyAllow || audioStore.enabled
    if (shouldReturnToAudio) {
      audioStore.setReturnToAudioAfterKeyAllow(false)
      useSettingsDialogStore.getState().closeSettings()
      if (!audioStore.enabled) {
        void audioStore.toggleAudioMode(true)
      } else {
        audioStore.seedLanguagesIfEmpty()
        audioStore.setConsoleOpen(true)
        void audioStore.loadLanguages(false, true)
      }
    }
  }

  const handleRevokeBundledKey = () => {
    setAllowBundledAudioKey(false)
    const audioStore = useAudioModeStore.getState()
    if (audioStore.enabled && !useSettingsStore.getState().bibleBrainApiKey?.trim()) {
      audioStore.pause()
    }
  }

  const handleSaveBibleBrainKey = () => {
    const trimmed = bbInput.trim() || null
    setBibleBrainApiKey(trimmed)
    setBbSaved(true)
    setTimeout(() => setBbSaved(false), 2000)
    if (useAudioModeStore.getState().enabled) {
      void useAudioModeStore.getState().loadLanguages()
    }
  }

  return (
    <div className="flex flex-col gap-6">
      {/* Deepgram key status (configured in Speech Recognition section) */}
      <div className="flex flex-col gap-2">
        <div className="flex items-center gap-2">
          <label className="text-xs font-medium uppercase tracking-wider text-muted-foreground">
            Deepgram API Key
          </label>
          {deepgramApiKey ? (
            <Badge variant="outline" className="text-[0.5rem]">
              Key configured
            </Badge>
          ) : (
            <Badge variant="outline" className="text-[0.5rem] text-muted-foreground">
              Not set
            </Badge>
          )}
        </div>
        <p className="text-[0.625rem] text-muted-foreground">
          {sttProvider === "whisper"
            ? "Not required when using local Whisper. "
            : "Required for cloud transcription. "}
          Configure in the Speech Recognition section.
        </p>
      </div>

      {/* Built-in Baked Audio Bible Key (Masked Dots + Allow Key Consent) */}
      <div className="flex flex-col gap-3 border-t border-border pt-4">
        <div className="flex flex-wrap items-center justify-between gap-2">
          <div className="flex items-center gap-2">
            <label className="text-xs font-medium uppercase tracking-wider text-muted-foreground">
              Audio Bible Access (Faith Comes By Hearing / Bible Brain)
            </label>
            {bibleBrainApiKey ? (
              <Badge variant="outline" className="border-sky-500/40 text-[0.55rem] text-sky-300">
                Custom override active
              </Badge>
            ) : allowBundledAudioKey && buildTimeKeyPresent ? (
              <Badge variant="outline" className="border-emerald-500/40 bg-emerald-500/10 text-[0.55rem] text-emerald-300">
                Allowed &amp; Active
              </Badge>
            ) : buildTimeKeyPresent ? (
              <Badge variant="outline" className="border-amber-500/40 bg-amber-500/10 text-[0.55rem] text-amber-300">
                Ready — Click Allow Key
              </Badge>
            ) : (
              <Badge variant="outline" className="text-[0.55rem] text-muted-foreground">
                Not configured
              </Badge>
            )}
          </div>
          <Badge variant="outline" className="gap-1 border-sky-500/35 text-[0.55rem] text-sky-300">
            <WifiIcon className="size-2.5" />
            Internet Required
          </Badge>
        </div>

        {buildTimeKeyPresent && (
          <div className="flex flex-col gap-2.5 rounded-lg border border-sky-500/30 bg-sky-500/5 p-3">
            <div className="flex items-center justify-between gap-2">
              <span className="text-xs font-medium text-foreground">
                Built-in Lifestone Audio Bible Key
              </span>
              <span className="text-[0.625rem] text-muted-foreground">
                Protected (Hidden)
              </span>
            </div>

            <div className="flex flex-wrap items-center gap-2">
              <Input
                type="password"
                readOnly
                aria-label="Masked built-in Audio Bible API key"
                value="••••••••••••••••••••••••••••••••"
                className="flex-1 cursor-default select-none font-mono text-xs tracking-widest text-muted-foreground"
              />
              {allowBundledAudioKey ? (
                <Button
                  type="button"
                  size="sm"
                  variant="outline"
                  onClick={handleRevokeBundledKey}
                  className="gap-1.5 border-emerald-500/40 bg-emerald-500/10 text-xs text-emerald-300 hover:bg-emerald-500/20"
                >
                  <ShieldCheckIcon className="size-3.5" />
                  Key Allowed · Disable
                </Button>
              ) : (
                <Button
                  type="button"
                  size="sm"
                  onClick={handleAllowBundledKey}
                  className="gap-1.5 bg-sky-600 text-xs font-semibold text-white hover:bg-sky-500"
                >
                  <ShieldCheckIcon className="size-3.5" />
                  Allow Key
                </Button>
              )}
            </div>

            <p className="text-[0.65rem] leading-relaxed text-amber-300/90">
              <WifiIcon className="mr-1 inline size-3" />
              <strong>Internet Reminder:</strong> Audio Mode requires an active
              internet connection to stream Scripture audio and timings. Normal
              Lifestone and downloaded World Mode packs stay 100% offline.
            </p>
          </div>
        )}

        {/* Optional Custom Override Key */}
        <div className="flex flex-col gap-1.5 pt-1">
          <label className="text-[0.68rem] font-medium text-muted-foreground">
            Optional: Custom Bible Brain API Key Override
          </label>
          <div className="flex gap-2">
            <Input
              type="password"
              placeholder={
                buildTimeKeyPresent
                  ? "Optional: leave blank to use built-in Lifestone key..."
                  : "Enter Faith Comes By Hearing / Bible Brain v4 key..."
              }
              value={bbInput}
              onChange={(e) => setBbInput(e.target.value)}
              className="flex-1 text-xs"
            />
            <Button size="sm" variant="outline" onClick={handleSaveBibleBrainKey}>
              {bbSaved ? (
                <>
                  <CheckIcon className="size-3" />
                  Saved
                </>
              ) : (
                "Save"
              )}
            </Button>
          </div>
        </div>
      </div>
    </div>
  )
}

/* -------------------------------------------------------------------------- */
/*  Section titles                                                            */
/* -------------------------------------------------------------------------- */

const sectionTitles: Record<NavSection, string> = {
  audio: "Audio",
  speech: "Speech Recognition",
  bible: "Bible Translation",
  display: "Display Mode",
  remote: "Remote Control",
  "api-keys": "API Keys",
  credits: "About Lifestone — Credits & Licences",
  help: "Help",
  developer: "About the Developer — Story & Voluntary Support",
}

/* -------------------------------------------------------------------------- */
/*  Section: Bible Translation                                                */
/* -------------------------------------------------------------------------- */

interface TranslationInfo {
  id: number
  abbreviation: string
  title: string
  language: string
}

function BibleSection() {
  const [translations, setTranslations] = useState<TranslationInfo[]>([])
  const [activeId, setActiveId] = useState<number>(1)
  const [loading, setLoading] = useState(true)

  useEffect(() => {
    async function load() {
      try {
        const [trans, active] = await Promise.all([
          invoke<TranslationInfo[]>("list_translations"),
          invoke<number>("get_active_translation"),
        ])
        setTranslations(trans)
        setActiveId(active)
      } catch (e) {
        console.error("Failed to load translations:", e)
      } finally {
        setLoading(false)
      }
    }
    load()
  }, [])

  const handleChange = async (value: string) => {
    const id = parseInt(value)
    try {
      await invoke("set_active_translation", { translationId: id })
      setActiveId(id)
      // Update frontend stores so all panels use the new translation
      const { useBibleStore } = await import("@/stores")
      useBibleStore.getState().setActiveTranslation(id)
    } catch (e) {
      console.error("Failed to set translation:", e)
    }
  }

  const worldEnabled = useWorldStore((s) => s.enabled)
  const worldPackId = useWorldStore((s) => s.activePackId)
  const worldPacks = useWorldStore((s) => s.installedPacks)
  const activeWorldPack = worldEnabled
    ? worldPacks.find((p) => p.id === worldPackId) ?? null
    : null

  const englishTranslations = translations.filter((t) => t.language === "en")
  const otherTranslations = translations.filter((t) => t.language !== "en")
  const activeTranslation = translations.find((t) => t.id === activeId)
  const activeAttribution =
    getTranslationAttribution(activeTranslation?.abbreviation) ??
    TRANSLATION_ATTRIBUTIONS.KJV

  const handleProjectCreditsSlide = (abbreviation: string) => {
    const slide = toTranslationCreditsSlide(abbreviation, activeWorldPack)
    useBroadcastStore.getState().setLive(true)
    useBroadcastStore.getState().setLiveVerse(slide)
  }

  return (
    <div className="flex flex-col gap-6">
      <div className="flex flex-col gap-2">
        <label className="text-xs font-medium uppercase tracking-wider text-muted-foreground">
          Primary Translation
        </label>
        <Select
          value={String(activeId)}
          onValueChange={handleChange}
          disabled={loading}
        >
          <SelectTrigger className="h-8 text-xs">
            <SelectValue placeholder={loading ? "Loading..." : "Select translation"} />
          </SelectTrigger>
          <SelectContent>
            {englishTranslations.length > 0 && (
              <>
                <div className="px-2 py-1 text-[0.5625rem] font-medium uppercase tracking-wider text-muted-foreground">
                  English
                </div>
                {englishTranslations.map((t) => (
                  <SelectItem key={t.id} value={String(t.id)}>
                    {t.abbreviation} — {t.title}
                  </SelectItem>
                ))}
              </>
            )}
            {otherTranslations.length > 0 && (
              <>
                <div className="mt-1 px-2 py-1 text-[0.5625rem] font-medium uppercase tracking-wider text-muted-foreground">
                  Other Languages
                </div>
                {otherTranslations.map((t) => (
                  <SelectItem key={t.id} value={String(t.id)}>
                    {t.abbreviation} — {t.title}
                  </SelectItem>
                ))}
              </>
            )}
          </SelectContent>
        </Select>
        <p className="text-[0.625rem] text-muted-foreground">
          Detected verses will display in this translation.
          {translations.length > 0 && ` ${translations.length} translations available.`}
        </p>
      </div>

      {/* Translation Info & Stream Credits Section */}
      {worldEnabled && activeWorldPack ? (
        <div className="flex flex-col gap-3 rounded-lg border border-emerald-500/30 bg-emerald-500/5 p-3.5">
          <div className="flex items-center justify-between gap-2">
            <div className="flex items-center gap-2">
              <span className="text-xs font-semibold text-foreground">
                World Pack Info &amp; Stream Credits ({activeWorldPack.abbreviation})
              </span>
              <Badge variant="outline" className="text-[0.5625rem]">
                v{activeWorldPack.packVersion} · {activeWorldPack.coverage.toUpperCase()}
              </Badge>
            </div>
            <Button
              variant="outline"
              size="sm"
              className="h-7 text-[0.6875rem]"
              onClick={() => handleProjectCreditsSlide(activeWorldPack.abbreviation)}
            >
              <TvIcon className="mr-1.5 size-3" />
              Project Credits Slide
            </Button>
          </div>
          <p className="text-xs leading-relaxed text-foreground/90">
            {activeWorldPack.creditText}
          </p>
          <p className="text-[0.6875rem] text-muted-foreground">
            {activeWorldPack.licenseName}: {activeWorldPack.licenseText}
          </p>
          <div className="flex flex-wrap items-center gap-x-4 gap-y-1 text-[0.625rem] text-muted-foreground">
            <span>Language: {activeWorldPack.languageName}</span>
            <span>Release: {activeWorldPack.releaseDate}</span>
            <span>English speech recognition maps spoken references to this pack</span>
          </div>
        </div>
      ) : (
        <div className="flex flex-col gap-3 rounded-lg border border-border bg-muted/20 p-3.5">
          <div className="flex items-center justify-between gap-2">
            <div className="flex items-center gap-2">
              <span className="text-xs font-semibold text-foreground">
                Translation Info &amp; Stream Credits ({activeAttribution.abbreviation})
              </span>
              <Badge variant="outline" className="text-[0.5625rem]">
                {activeAttribution.releaseId}
              </Badge>
            </div>
            <Button
              variant="outline"
              size="sm"
              className="h-7 text-[0.6875rem]"
              onClick={() => handleProjectCreditsSlide(activeAttribution.abbreviation)}
            >
              <TvIcon className="mr-1.5 size-3" />
              Project Credits Slide
            </Button>
          </div>

          <p className="text-xs leading-relaxed text-foreground/90">
            {activeAttribution.creditPrefix}
            <a
              href={activeAttribution.url}
              onClick={(e) => {
                e.preventDefault()
                void openExternalUrl(activeAttribution.url)
              }}
              className="font-medium text-primary underline underline-offset-2 hover:text-primary/80"
            >
              {activeAttribution.publisherLinkText}
            </a>
            {activeAttribution.creditSuffix}
            <a
              href={activeAttribution.url}
              onClick={(e) => {
                e.preventDefault()
                void openExternalUrl(activeAttribution.url)
              }}
              className="text-primary underline underline-offset-2 hover:text-primary/80"
            >
              {activeAttribution.url}
            </a>
          </p>

          <div className="flex flex-wrap items-center gap-x-4 gap-y-1 text-[0.625rem] text-muted-foreground">
            <span>Release: {activeAttribution.releaseId}</span>
            {activeAttribution.cutoffDate && <span>Cut-off Date: {activeAttribution.cutoffDate}</span>}
            {activeAttribution.edition && (
              <span>
                Edition: {activeAttribution.edition}
                {activeAttribution.schemaVersion ? ` (Schema ${activeAttribution.schemaVersion})` : ""}
              </span>
            )}
            <span>License: {activeAttribution.licenseVersion}</span>
          </div>
        </div>
      )}
    </div>
  )
}

/* -------------------------------------------------------------------------- */
/*  Section: Remote Control                                                   */
/* -------------------------------------------------------------------------- */

interface RemoteStatus {
  running: boolean
  port: number | null
}

interface CommandLogEntry {
  id: number
  timestamp: string
  source: "OSC" | "HTTP"
  command: string
}

function RemoteControlSection() {
  const [oscPort, setOscPort] = useState("8000")
  const [httpPort, setHttpPort] = useState("8080")
  const [oscStatus, setOscStatus] = useState<RemoteStatus>({ running: false, port: null })
  const [httpStatus, setHttpStatus] = useState<RemoteStatus>({ running: false, port: null })
  const [oscError, setOscError] = useState<string | null>(null)
  const [httpError, setHttpError] = useState<string | null>(null)
  const [commandLog, setCommandLog] = useState<CommandLogEntry[]>([])
  const logIdRef = useRef(0)

  // Poll statuses
  useEffect(() => {
    const interval = setInterval(async () => {
      try {
        const osc = await invoke<RemoteStatus>("get_osc_status")
        setOscStatus(osc)
        if (osc.running) setOscError(null)
      } catch { /* ignore */ }
      try {
        const http = await invoke<RemoteStatus>("get_http_status")
        setHttpStatus(http)
        if (http.running) setHttpError(null)
      } catch { /* ignore */ }
    }, 2000)
    return () => clearInterval(interval)
  }, [])

  // Listen for remote commands to populate the log
  useEffect(() => {
    let cancelled = false
    const unlisteners: (() => void)[] = []

    async function setup() {
      const { listen } = await import("@tauri-apps/api/event")

      const remoteEvents = [
        "remote:next", "remote:prev", "remote:theme", "remote:opacity",
        "remote:on_air", "remote:show", "remote:hide", "remote:confidence",
      ]

      for (const event of remoteEvents) {
        const unlisten = await listen(event, () => {
          if (cancelled) return
          const entry: CommandLogEntry = {
            id: logIdRef.current++,
            timestamp: new Date().toLocaleTimeString(),
            source: "OSC", // We can't distinguish source at event level; default to OSC
            command: event.replace("remote:", ""),
          }
          setCommandLog((prev) => [entry, ...prev].slice(0, 50))
        })
        unlisteners.push(unlisten)
      }
    }

    setup()
    return () => {
      cancelled = true
      unlisteners.forEach((fn) => fn())
    }
  }, [])

  const handleOscToggle = async () => {
    try {
      if (oscStatus.running) {
        await invoke("stop_osc")
        setOscError(null)
      } else {
        const port = parseInt(oscPort) || 8000
        const boundPort = await invoke<number>("start_osc", { port })
        setOscPort(String(boundPort))
        setOscError(null)
      }
    } catch (e) {
      setOscError(String(e))
    }
  }

  const handleHttpToggle = async () => {
    try {
      if (httpStatus.running) {
        await invoke("stop_http")
        setHttpError(null)
      } else {
        const port = parseInt(httpPort) || 8080
        const boundPort = await invoke<number>("start_http", { port })
        setHttpPort(String(boundPort))
        setHttpError(null)
      }
    } catch (e) {
      setHttpError(String(e))
    }
  }

  return (
    <div className="flex flex-col gap-6">
      {/* OSC */}
      <div className="flex flex-col gap-3">
        <label className="text-xs font-medium uppercase tracking-wider text-muted-foreground">
          OSC (Open Sound Control)
        </label>
        <div className="flex items-center gap-3">
          <div className="flex items-center gap-2 flex-1">
            <label className="text-xs text-muted-foreground">Port</label>
            <Input
              type="number"
              value={oscPort}
              onChange={(e) => setOscPort(e.target.value)}
              className="h-7 w-24 text-xs"
              disabled={oscStatus.running}
            />
          </div>
          <StatusDot running={oscStatus.running} />
          <Button
            size="sm"
            variant={oscStatus.running ? "destructive" : "default"}
            onClick={handleOscToggle}
            className="text-xs"
          >
            {oscStatus.running ? "Stop" : "Start"}
          </Button>
        </div>
        {oscError && (
          <p className="text-[0.625rem] text-red-500">{oscError}</p>
        )}
        {oscStatus.running && oscStatus.port && (
          <p className="text-[0.625rem] text-muted-foreground">
            Listening on UDP port {oscStatus.port}
          </p>
        )}
        <p className="text-[0.625rem] text-muted-foreground">
          Receives commands from hardware controllers (Stream Deck, TouchOSC, Companion)
          via OSC over UDP.
        </p>
      </div>

      {/* HTTP API */}
      <div className="flex flex-col gap-3">
        <label className="text-xs font-medium uppercase tracking-wider text-muted-foreground">
          HTTP API
        </label>
        <div className="flex items-center gap-3">
          <div className="flex items-center gap-2 flex-1">
            <label className="text-xs text-muted-foreground">Port</label>
            <Input
              type="number"
              value={httpPort}
              onChange={(e) => setHttpPort(e.target.value)}
              className="h-7 w-24 text-xs"
              disabled={httpStatus.running}
            />
          </div>
          <StatusDot running={httpStatus.running} />
          <Button
            size="sm"
            variant={httpStatus.running ? "destructive" : "default"}
            onClick={handleHttpToggle}
            className="text-xs"
          >
            {httpStatus.running ? "Stop" : "Start"}
          </Button>
        </div>
        {httpError && (
          <p className="text-[0.625rem] text-red-500">{httpError}</p>
        )}
        {httpStatus.running && httpStatus.port && (
          <p className="text-[0.625rem] text-muted-foreground">
            Serving on http://localhost:{httpStatus.port}/api/v1/
          </p>
        )}
        <p className="text-[0.625rem] text-muted-foreground">
          REST API for status queries and control commands. Use with custom dashboards,
          automation scripts, or HTTP-capable controllers.
        </p>
      </div>

      {/* Firewall guidance */}
      <div className="rounded-lg border border-border bg-muted/30 p-3">
        <p className="text-[0.625rem] font-medium text-muted-foreground mb-1">Firewall Note</p>
        <p className="text-[0.625rem] text-muted-foreground leading-relaxed">
          Your OS may block incoming connections. On macOS, allow Lifestone through
          System Settings → Network → Firewall. On Windows, allow through
          Windows Security → Firewall → Allow an app.
        </p>
      </div>

      {/* Command Log */}
      <div className="flex flex-col gap-2">
        <div className="flex items-center justify-between">
          <label className="text-xs font-medium uppercase tracking-wider text-muted-foreground">
            Command Log
          </label>
          {commandLog.length > 0 && (
            <Button
              variant="ghost"
              size="sm"
              className="h-5 text-[0.5rem] px-1.5"
              onClick={() => setCommandLog([])}
            >
              Clear
            </Button>
          )}
        </div>
        <div className="h-32 overflow-y-auto rounded-lg border border-border bg-background p-2">
          {commandLog.length === 0 ? (
            <p className="text-[0.625rem] text-muted-foreground text-center mt-8">
              No commands received yet
            </p>
          ) : (
            <div className="flex flex-col gap-0.5">
              {commandLog.map((entry) => (
                <div key={entry.id} className="flex items-center gap-2 text-[0.625rem]">
                  <span className="text-muted-foreground tabular-nums shrink-0">
                    {entry.timestamp}
                  </span>
                  <Badge variant="outline" className="text-[0.5rem] h-3.5 px-1">
                    {entry.source}
                  </Badge>
                  <span className="text-foreground font-mono">{entry.command}</span>
                </div>
              ))}
            </div>
          )}
        </div>
      </div>
    </div>
  )
}

/* -------------------------------------------------------------------------- */
/*  Section: Help                                                             */
/* -------------------------------------------------------------------------- */

function HelpSection() {
  const closeSettings = useSettingsDialogStore((s) => s.closeSettings)

  return (
    <div className="space-y-6">
      <div className="space-y-1">
        <p className="text-sm text-muted-foreground">
          Resources to help you get the most out of Lifestone.
        </p>
      </div>

      <div className="space-y-3">
        <div className="flex items-center justify-between rounded-lg border border-border bg-card p-4">
          <div className="flex items-center gap-3">
            <div className="flex size-9 shrink-0 items-center justify-center rounded-lg bg-primary/10">
              <GraduationCapIcon className="size-4 text-primary" />
            </div>
            <div>
              <p className="text-sm font-medium">Interactive Tutorial</p>
              <p className="text-xs text-muted-foreground">
                Step-by-step walkthrough of every feature
              </p>
            </div>
          </div>
          <Button
            variant="outline"
            size="sm"
            onClick={() => {
              closeSettings()
              setTimeout(() => {
                useTutorialStore.getState().startTutorial()
              }, 300)
            }}
          >
            <GraduationCapIcon className="mr-1.5 size-3.5" />
            Restart
          </Button>
        </div>

        <div className="flex items-center justify-between rounded-lg border border-border bg-card p-4">
          <div className="flex items-center gap-3">
            <div className="flex size-9 shrink-0 items-center justify-center rounded-lg bg-muted">
              <KeyIcon className="size-4 text-muted-foreground" />
            </div>
            <div>
              <p className="text-sm font-medium">Keyboard Shortcuts</p>
              <p className="text-xs text-muted-foreground">
                Arrow keys navigate the tutorial, Esc to dismiss
              </p>
            </div>
          </div>
        </div>
      </div>
    </div>
  )
}

function StatusDot({ running }: { running: boolean }) {
  return (
    <div className="flex items-center gap-1.5">
      <div
        className={`size-2 rounded-full ${
          running ? "bg-emerald-500 animate-pulse" : "bg-muted-foreground/30"
        }`}
      />
      <span className="text-[0.625rem] text-muted-foreground">
        {running ? "Listening" : "Stopped"}
      </span>
    </div>
  )
}

function CreditsSection() {
  const closeSettings = useSettingsDialogStore((s) => s.closeSettings)
  return <CreditsListContent onProjectSlide={() => closeSettings()} />
}

const sectionComponents: Record<NavSection, React.FC> = {
  audio: AudioSection,
  speech: SpeechSection,
  bible: BibleSection,
  display: DisplayModeSection,
  remote: RemoteControlSection,
  "api-keys": ApiKeysSection,
  credits: CreditsSection,
  help: HelpSection,
  developer: DeveloperStorySection,
}

/*  Main dialog                                                               */
/* -------------------------------------------------------------------------- */

export function SettingsDialog() {
  const open = useSettingsDialogStore((s) => s.isOpen)
  const activeSection = useSettingsDialogStore((s) => s.activeSection)
  const setActiveSection = useSettingsDialogStore((s) => s.setActiveSection)
  const openSettingsFn = useSettingsDialogStore((s) => s.openSettings)
  const closeSettings = useSettingsDialogStore((s) => s.closeSettings)

  const ActiveContent = sectionComponents[activeSection]

  return (
    <Dialog
      open={open}
      onOpenChange={(nextOpen) => {
        if (nextOpen) {
          openSettingsFn()
        } else {
          closeSettings()
        }
      }}
    >
      <DialogTrigger asChild>
        <Button variant="ghost" size="icon-sm" data-tour="settings">
          <SettingsIcon className="size-3.5" />
        </Button>
      </DialogTrigger>
      <DialogContent className="overflow-hidden p-0 md:max-h-[82vh] md:max-w-[860px] lg:max-w-[960px]">
        <DialogTitle className="sr-only">Settings</DialogTitle>
        <DialogDescription className="sr-only">
          Configure audio, display mode, API keys, and learn about the developer.
        </DialogDescription>
        <SidebarProvider className="items-start">
          <Sidebar collapsible="none" className="hidden md:flex">
            <div className="h-14 border-b border-border border-r px-4 flex items-center" >
              Settings
            </div>
            <SidebarContent className="border-r border-border">
              <SidebarGroup>
                <SidebarGroupContent>
                  <SidebarMenu>
                    {navItems.map((item) => (
                      <SidebarMenuItem key={item.id}>
                        <SidebarMenuButton
                          isActive={item.id === activeSection}
                          onClick={() => setActiveSection(item.id)}
                        >
                          {item.icon}
                          <span>{item.name}</span>
                        </SidebarMenuButton>
                      </SidebarMenuItem>
                    ))}
                  </SidebarMenu>
                </SidebarGroupContent>
              </SidebarGroup>
            </SidebarContent>
          </Sidebar>
          <main className="flex h-[min(78vh,660px)] flex-1 flex-col overflow-hidden">
            <header className="flex h-14 shrink-0 items-center gap-2 border-b border-border">
              <div className="flex items-center gap-2 px-5 font-medium">
                {sectionTitles[activeSection]}
              </div>
            </header>
            <div className="flex flex-1 flex-col overflow-y-auto p-5">
              <ActiveContent />
            </div>
          </main>
        </SidebarProvider>
      </DialogContent>
    </Dialog>
  )
}