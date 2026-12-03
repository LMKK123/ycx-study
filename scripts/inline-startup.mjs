// Keep a single module identity: feature chunks import React and shared exports
// from the entry. An import map points those imports to the same embedded module.
// Browsers without import maps retain the external module entry.
export function startupEntryOf(html) {
  return html.match(/data-entry="([^"]+)"/)?.[1] || html.match(/<script\b[^>]*\bsrc="([^"\s]+\.js)"/)?.[1] ||
    JSON.parse(html.match(/var p=("[^"\n]+")/)?.[1] || 'null')
}

export function inlineStartup(html, source, entryPath) {
  const tag = html.match(/<script\b[^>]*type="module"[^>]*src="([^"]+)"[^>]*>\s*<\/script>/)
  if (!tag || tag[1] !== entryPath) throw new Error('Cannot identify the startup module')
  const code = source
    .replace(/import\((['"])(\.{1,2}\/[^'"]+)\1\)/g, (_, quote, path) => `import(new URL(${JSON.stringify(path)},__studyEntryUrl).href)`)
    .replace(/import\.meta\.url/g, '__studyEntryUrl')
  const literal = value => JSON.stringify(value).replace(/</g, '\\u003c').replace(/\u2028/g, '\\u2028').replace(/\u2029/g, '\\u2029')
  const boot = `(function(){var p=${literal(entryPath)},s=document.createElement('script');s.type='module';if(HTMLScriptElement.supports&&HTMLScriptElement.supports('importmap')){var u=new URL(p,location.href).href,c='const __studyEntryUrl='+JSON.stringify(u)+';\\n'+${literal(code)},b=URL.createObjectURL(new Blob([c],{type:'text/javascript'})),m=document.createElement('script');m.type='importmap';m.textContent=JSON.stringify({imports:{[u]:b}});document.head.appendChild(m);s.src=b;}else{s.src=p;}s.addEventListener('error',function(){var t=document.getElementById('startup-message');if(t){t.textContent='页面资源加载失败，请检查网络后刷新重试。';document.getElementById('startup-retry').hidden=false;}});document.head.appendChild(s);})();`
  // Put boot after the root element, so a fast embedded module can render it.
  return html.replace(tag[0], '').replace('</body>', `<script data-study-startup="embedded-v1">${boot}</script>\n</body>`)
}
