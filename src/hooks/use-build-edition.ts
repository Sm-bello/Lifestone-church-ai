import { useEffect, useState } from "react"
import { invoke } from "@tauri-apps/api/core"

export interface BuildEditionInfo {
  edition: "standard" | "lite"
  hasLocalWhisper: boolean
  hasLocalOnnx: boolean
  appVersion: string
  platform: "windows" | "macos" | "linux"
  aiVaultReady: boolean
  aiVaultSavedBytes: number
  bibleVaultReady?: boolean
  bibleVaultSavedBytes?: number
}

const DEFAULT_EDITION_INFO: BuildEditionInfo = {
  edition: "standard",
  hasLocalWhisper: true,
  hasLocalOnnx: true,
  appVersion: "1.3.10",
  platform:
    typeof navigator !== "undefined" && /Mac/i.test(navigator.userAgent)
      ? "macos"
      : typeof navigator !== "undefined" && /Linux/i.test(navigator.userAgent)
        ? "linux"
        : "windows",
  aiVaultReady: false,
  aiVaultSavedBytes: 0,
  bibleVaultReady: false,
  bibleVaultSavedBytes: 0,
}

let cachedEdition: BuildEditionInfo | null = null
let editionPromise: Promise<BuildEditionInfo> | null = null

export function getCachedBuildEdition(): BuildEditionInfo {
  return cachedEdition ?? DEFAULT_EDITION_INFO
}

export function fetchBuildEdition(forceRefresh = false): Promise<BuildEditionInfo> {
  if (!forceRefresh && cachedEdition) {
    return Promise.resolve(cachedEdition)
  }
  if (!forceRefresh && editionPromise) {
    return editionPromise
  }

  editionPromise = invoke<BuildEditionInfo>("get_build_edition")
    .then((res) => {
      if (res && typeof res === "object" && typeof res.hasLocalWhisper === "boolean") {
        cachedEdition = res
        return res
      }
      cachedEdition = cachedEdition ?? DEFAULT_EDITION_INFO
      return cachedEdition
    })
    .catch(() => {
      cachedEdition = cachedEdition ?? DEFAULT_EDITION_INFO
      return cachedEdition
    })
    .finally(() => {
      editionPromise = null
    })

  return editionPromise
}

export function useBuildEdition() {
  const [info, setInfo] = useState<BuildEditionInfo>(() => getCachedBuildEdition())

  useEffect(() => {
    let active = true
    void fetchBuildEdition().then((resolved) => {
      if (active) setInfo(resolved)
    })
    return () => {
      active = false
    }
  }, [])

  return {
    ...info,
    isLite: info.edition === "lite" || !info.hasLocalWhisper,
  }
}
