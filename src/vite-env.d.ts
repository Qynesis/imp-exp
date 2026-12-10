/// <reference types="vite/client" />

interface ImportMetaEnv {
  /** 'server' to use the books server; anything else keeps the books in this browser. */
  readonly VITE_BACKEND?: string
  /** Address of the exin-be NestJS API, e.g. http://localhost:3000. Unset = same origin (/api). */
  readonly VITE_API_URL?: string
}
interface ImportMeta {
  readonly env: ImportMetaEnv
}
