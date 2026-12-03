import { createHash } from 'node:crypto'

export const domesticOrigin = 'https://ycx-d0gvm56pa0e15ba9d-1406516883.tcloudbaseapp.com'
export const appOrigin = 'https://ycx.lununl.cn'
export const apiOrigin = 'https://ycx-d0gvm56pa0e15ba9d.api.tcloudbasegateway.com'

// No script restriction here: this shared header also covers old immutable HTML.
// A document-specific meta policy below authorizes only its actual inline scripts.
export const sharedSecurityHeaders = {
  'Content-Security-Policy': `object-src 'none'; base-uri 'none'; form-action 'self'; frame-ancestors 'self' ${appOrigin} ${domesticOrigin}; upgrade-insecure-requests`,
  'X-Content-Type-Options': 'nosniff',
  'Referrer-Policy': 'strict-origin-when-cross-origin',
  'Strict-Transport-Security': 'max-age=31536000',
  'Permissions-Policy': 'camera=(), microphone=(self), geolocation=(), payment=()'
}

export function protectHtml(input) {
  // HTML parsing normalizes line endings before CSP hashes are checked.
  const normalized = input.replace(/\r\n?/g, '\n').replace(/\n?<meta\s+[^>]*data-study-security-policy[^>]*>/gi, '')
  // The default hosting domain cannot set frame-ancestors. Hide the login/app
  // before first paint if another page frames it; reader HTML is not transformed.
  const guard = '<style id="study-frame-guard">html{display:none!important}</style><script data-study-frame-guard="v1">if(window.top===window.self)document.getElementById("study-frame-guard").remove();</script>'
  const html = normalized.includes('data-study-frame-guard="v1"') ? normalized : normalized.replace(/(<meta\s+charset\s*=[^>]+>)/i, '$1' + guard)
  const scripts = [...html.matchAll(/<script\b([^>]*)>([\s\S]*?)<\/script\s*>/gi)]
    .filter(([, attrs, body]) => !/\bsrc\s*=/i.test(attrs) && body.trim() && !/\btype\s*=\s*["']application\/ld\+json/i.test(attrs))
    .map(([, , body]) => `'sha256-${createHash('sha256').update(body).digest('base64')}'`)
  const policy = [
    "default-src 'self'",
    `script-src 'self' 'wasm-unsafe-eval' ${domesticOrigin}/study/releases/ ${apiOrigin}/v1/storages/object/public/media/web-assets/ ${[...new Set(scripts)].join(' ')}`,
    `style-src 'self' 'unsafe-inline' ${domesticOrigin} ${apiOrigin}/v1/storages/object/public/media/web-assets/`,
    "img-src 'self' data: blob: https:",
    "media-src 'self' blob: https:",
    `connect-src 'self' blob: ${domesticOrigin} ${apiOrigin} https://*.myqcloud.com https://*.tencentcloudbase.com https://dict.youdao.com`,
    "font-src 'self' data:",
    `frame-src 'self' ${domesticOrigin}`,
    "worker-src 'self' blob:",
    "object-src 'none'", "base-uri 'none'", "form-action 'self'", 'upgrade-insecure-requests'
  ].join('; ')
  if (!/<meta\s+charset\s*=/i.test(html)) throw new Error('Expected a charset declaration before inserting CSP')
  return html.replace(/(<meta\s+charset\s*=[^>]+>)/i, `$1\n<meta data-study-security-policy="v1" http-equiv="Content-Security-Policy" content="${policy}">`)
}
