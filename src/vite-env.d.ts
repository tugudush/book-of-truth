/// <reference types="vite/client" />

interface ImportMetaEnv {
  readonly PUBLIC_MOSS_PROXY_BASE?: string;
}

interface ImportMeta {
  readonly env: ImportMetaEnv;
}
