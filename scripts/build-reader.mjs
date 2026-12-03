import { build, loadEnv } from 'vite'
import react from '@vitejs/plugin-react'
import { fileURLToPath } from 'node:url'
import { validateAssetBase } from '../reader/src/assetUrl.js'

const projectRoot = fileURLToPath(new URL('../', import.meta.url))
const mode = process.env.NODE_ENV === 'development' ? 'development' : 'production'
const env = loadEnv(mode, projectRoot, 'VITE_')
const assetBase = validateAssetBase(process.env.VITE_READER_ASSET_BASE_URL ?? env.VITE_READER_ASSET_BASE_URL ?? '')

// Keep the book library while rebuilding the embedded React reader.
await build({
  configFile: false,
  root: fileURLToPath(new URL('../reader/', import.meta.url)),
  base: './',
  plugins: [react()],
  define: { 'import.meta.env.VITE_READER_ASSET_BASE_URL': JSON.stringify(assetBase) },
  build: {
    outDir: fileURLToPath(new URL('../public/raz-reader/', import.meta.url)),
    emptyOutDir: false,
  },
})
