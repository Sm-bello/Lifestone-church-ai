/// <reference types="vite/client" />

interface ImportMetaEnv {
  readonly BIBLE_BRAIN_API_KEY?: string
  readonly VITE_BIBLE_BRAIN_API_KEY?: string
  readonly VITE_BIBLE_BRAIN_PROXY_URL?: string
  readonly VITE_COMMAND_CENTER_URL?: string
}

interface ImportMeta {
  readonly env: ImportMetaEnv
}
