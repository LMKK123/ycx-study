import { build } from 'esbuild'
import { createRequire } from 'node:module'
import { fileURLToPath } from 'node:url'

const root = fileURLToPath(new URL('../', import.meta.url))
const require = createRequire(import.meta.url)
const literal = value => JSON.stringify(value).replace(/</g, '\\u003c').replace(/\u2028/g, '\\u2028').replace(/\u2029/g, '\\u2029')

export async function nativeStartupHtml(html, { entry, env, publishableKey }) {
  const renderer = await build({
    stdin: { contents: `import React from 'react';import{renderToStaticMarkup}from'react-dom/server';import Login from './src/components/Login.jsx';export const html=renderToStaticMarkup(React.createElement(Login,{rememberedAccounts:[]}));`, resolveDir: root, loader: 'jsx' },
    bundle: true, platform: 'browser', format: 'cjs', write: false, jsx: 'automatic',
    external: ['react', 'react-dom/server'], define: { 'import.meta.env': '{}' }
  })
  const module = { exports: {} }
  new Function('require', 'module', 'exports', renderer.outputFiles[0].text)(require, module, module.exports)
  const boot = await build({
    stdin: { contents: `import{startNativeLogin}from'./src/nativeStartup.js';startNativeLogin(${literal({ entry, env, publishableKey })});`, resolveDir: root },
    bundle: true, platform: 'browser', format: 'iife', minify: true, write: false,
    define: { 'import.meta.env': '{}' }
  })
  // Includes the IndexedDB boot/migration layer; keep SDKs and React out.
  if (boot.outputFiles[0].contents.length > 26000) throw new Error('Native startup unexpectedly includes a heavy dependency')
  // The old placeholder/error timer and full embedded React module go away.
  html = html.replace(/<script data-study-startup="embedded-v1">[\s\S]*?<\/script>/, '')
    .replace(/<script type="module"[^>]*src="[^"]+"[^>]*>\s*<\/script>/g, '')
    .replace(/    <script>\s*\(function \(\) \{[\s\S]*?<\/script>/, '')
  const rootStart = html.indexOf('<div id="root">')
  const rootEnd = html.indexOf('<noscript>', rootStart)
  if (rootStart < 0 || rootEnd < 0) throw new Error('Cannot find startup placeholder')
  const recovery = `<aside id="study-recovery" hidden aria-live="polite"><p role="status"></p><button id="study-retry" type="button">重新加载</button><button id="study-home" type="button">返回登录页</button></aside>`
  html = html.slice(0, rootStart) + `<div id="study-login">${module.exports.html}</div><div id="root"></div>${recovery}\n` + html.slice(rootEnd)
  html = html.replace('</head>', '<style>[hidden]{display:none!important}#study-recovery{position:fixed;z-index:99999;bottom:16px;left:50%;transform:translateX(-50%);box-sizing:border-box;width:min(92vw,480px);padding:16px;border:1px solid #c6d9e9;border-radius:16px;background:#fff;color:#294866;box-shadow:0 6px 24px #183d6026;font:14px/1.6 system-ui,"Microsoft YaHei",sans-serif}#study-recovery p{margin:0 0 8px}#study-recovery button{margin-right:8px;padding:8px 12px;border:0;border-radius:8px;background:#397cb4;color:#fff;font:inherit;cursor:pointer}</style></head>')
  return html.replace('</body>', `<script data-study-startup="native-v2" data-entry=${literal(entry)}>${boot.outputFiles[0].text.replace(/<\/script/gi, '<\\/script')}</script>\n</body>`)
}
