import { useCallback, useEffect, useState } from "react"
import { invoke } from "@tauri-apps/api/core"
import type { DeviceInfo } from "@/types/audio"

export interface AudioOutputOption {
  /** Chromium `audiooutput` sinkId passed to `HTMLMediaElement.setSinkId`. */
  sinkId: string
  label: string
  isDefault: boolean
  isHdmi: boolean
}

const HDMI_LABEL_PATTERN =
  /\b(hdmi|display\s*audio|tv|projector|nvidia\s+high\s+def|amd\s+high\s+def|intel.*display)\b/i

export function isHdmiAudioLabel(label: string): boolean {
  return HDMI_LABEL_PATTERN.test(label)
}

export function useAudioOutputs() {
  const [browserOutputs, setBrowserOutputs] = useState<AudioOutputOption[]>([])
  const [systemOutputs, setSystemOutputs] = useState<DeviceInfo[]>([])
  const [loading, setLoading] = useState(true)

  const refreshOutputs = useCallback(async () => {
    setLoading(true)
    try {
      const [mediaDevs, rustOut] = await Promise.all([
        typeof navigator !== "undefined" && navigator.mediaDevices?.enumerateDevices
          ? navigator.mediaDevices.enumerateDevices().catch(() => [] as MediaDeviceInfo[])
          : Promise.resolve([] as MediaDeviceInfo[]),
        invoke<DeviceInfo[]>("get_audio_output_devices").catch(() => [] as DeviceInfo[]),
      ])

      const rawOutputs = mediaDevs.filter((d) => d.kind === "audiooutput")
      const mapped: AudioOutputOption[] = []
      const seenIds = new Set<string>()

      for (const dev of rawOutputs) {
        const sinkId = dev.deviceId || "default"
        if (seenIds.has(sinkId)) continue
        seenIds.add(sinkId)

        const rawLabel = dev.label?.trim() || ""
        const fallbackLabel =
          sinkId === "default"
            ? "System Default Output"
            : sinkId === "communications"
              ? "Communications Default"
              : `Audio Output (${mapped.length + 1})`
        const label = rawLabel || fallbackLabel

        mapped.push({
          sinkId,
          label,
          isDefault: sinkId === "default",
          isHdmi: isHdmiAudioLabel(label),
        })
      }

      setBrowserOutputs(mapped)
      setSystemOutputs(rustOut)
    } finally {
      setLoading(false)
    }
  }, [])

  /**
   * Some WebView2 sessions redact non-default `audiooutput` labels until mic permission
   * is granted once. Requesting & immediately releasing a mic stream unlocks full labels
   * such as `SAMSUNG TV (NVIDIA High Definition Audio)`.
   */
  const unlockDeviceLabels = useCallback(async () => {
    try {
      if (!navigator.mediaDevices?.getUserMedia) return
      const stream = await navigator.mediaDevices.getUserMedia({ audio: true })
      for (const track of stream.getTracks()) {
        track.stop()
      }
      await refreshOutputs()
    } catch {
      // User declined permission or no mic attached; still refresh system list
      await refreshOutputs()
    }
  }, [refreshOutputs])

  useEffect(() => {
    void refreshOutputs()
    const md = typeof navigator !== "undefined" ? navigator.mediaDevices : undefined
    if (!md?.addEventListener) return
    const handler = () => {
      void refreshOutputs()
    }
    md.addEventListener("devicechange", handler)
    return () => {
      md.removeEventListener("devicechange", handler)
    }
  }, [refreshOutputs])

  const hasRedactedLabels =
    browserOutputs.some((o) => /^Audio Output \(\d+\)$/.test(o.label)) ||
    (browserOutputs.length <= 1 && systemOutputs.length > 1)

  const hdmiSystemDevices = systemOutputs.filter((d) => isHdmiAudioLabel(d.name))
  const hasHdmiOutput =
    browserOutputs.some((o) => o.isHdmi) || hdmiSystemDevices.length > 0

  return {
    browserOutputs,
    systemOutputs,
    hdmiSystemDevices,
    hasHdmiOutput,
    hasRedactedLabels,
    loading,
    refreshOutputs,
    unlockDeviceLabels,
  }
}
