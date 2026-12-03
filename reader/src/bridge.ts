const allowed = new Set(['https://ycx.lununl.cn', 'https://ycx-d0gvm56pa0e15ba9d-1406516883.tcloudbaseapp.com']);
export function parentOrigin() {
  if (window.parent === window) return null;
  try {
    const origin = new URLSearchParams(location.search).get('parentOrigin') || new URL(document.referrer).origin;
    return origin === location.origin || allowed.has(origin) ? origin : null;
  } catch { return null; }
}
export function notifyParent(type: string, payload = {}) {
  const origin = parentOrigin();
  if (origin) window.parent.postMessage({ type, ...payload }, origin);
}
