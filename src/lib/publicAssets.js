export function publicAssetUrl(path) {
  const base = import.meta.env?.VITE_WEB_PUBLIC_BASE_URL || globalThis.__studyPublicBase || ''
  return base ? new URL(path.replace(/^\//, ''), base).href : '/' + path.replace(/^\//, '')
}
