import { defineConfig, loadEnv } from 'vite'
import react from '@vitejs/plugin-react'
import { cpSync, readFileSync, writeFileSync } from 'node:fs'
import { resolve } from 'node:path'
import { fileURLToPath } from 'node:url'
import { validateAssetBase } from './reader/src/assetUrl.js'
import { nativeStartupHtml } from './scripts/native-startup.mjs'
import { guardModuleImports } from './scripts/guard-module-imports.mjs'
import { relativeAssetPreloads } from './scripts/relative-asset-preloads.mjs'
import { protectHtml } from './scripts/security-policy.mjs'

const embeddedStartup = env => ({
  name: 'embedded-startup',
  apply: 'build',
  enforce: 'post',
  async writeBundle(options, bundle) {
    const entry = Object.values(bundle).find(item => item.type === 'chunk' && item.isEntry && item.facadeModuleId?.endsWith('/index.html'))
    if (!entry || entry.imports.length) throw new Error('Startup must be a self-contained login module')
    const file = resolve(options.dir, 'index.html')
    const assetBase = validateAssetBase(process.env.VITE_WEB_ASSET_BASE_URL || env.VITE_WEB_ASSET_BASE_URL || '')
    const entryUrl = assetBase ? new URL(entry.fileName, assetBase).href : '/' + entry.fileName
    writeFileSync(file, protectHtml(await nativeStartupHtml(readFileSync(file, 'utf8'), { entry: entryUrl, env: env.VITE_CLOUDBASE_ENV_ID, publishableKey: env.VITE_CLOUDBASE_PUBLISHABLE_KEY })))
  }
})

// Keep first-visit login styles in the HTML so a stalled stylesheet request
// cannot hide the loading notice or delay rendering the login form.
const inlineLoginStyles = {
  name: 'inline-login-styles',
  transformIndexHtml() {
    return [{ tag: 'style', children: readFileSync(new URL('./src/login.css', import.meta.url), 'utf8'), injectTo: 'head' }]
  }
}

export default defineConfig(({ mode }) => {
  const root = fileURLToPath(new URL('./', import.meta.url))
  const env = loadEnv(mode, root, 'VITE_')
  const remoteLibrary = validateAssetBase(process.env.VITE_READER_ASSET_BASE_URL ?? env.VITE_READER_ASSET_BASE_URL ?? '')
  const publicRoot = resolve(root, 'public')
  const libraryRoot = resolve(publicRoot, 'raz-reader/library')
  // Keep the local source library, but omit its bytes from a COS-backed release.
  const copyPublicWithoutLibrary = {
    name: 'copy-public-without-library',
    apply: 'build',
    writeBundle(options) {
      cpSync(publicRoot, options.dir || resolve(root, 'dist'), {
        recursive: true,
        filter: source => source !== libraryRoot,
      })
    }
  }
  return {
    plugins: [react(), inlineLoginStyles, ...(remoteLibrary ? [copyPublicWithoutLibrary] : []), embeddedStartup(env), {
      name: 'bounded-feature-imports', enforce: 'post',
      renderChunk(code) {
        // Vite emits literal relative imports for lazy feature modules.
        return relativeAssetPreloads(guardModuleImports(code))
      }
    }],
    build: { copyPublicDir: !remoteLibrary },
    server: {
      host: true,
      port: 5173
    }
  }
})
