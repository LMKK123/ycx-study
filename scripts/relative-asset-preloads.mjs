import { createRequire } from 'node:module'
const { parse } = createRequire(import.meta.url)('@babel/parser')

// Vite's default preload URLs start at the page's origin. Resolve them from
// the module instead so a complete version can be served by either origin.
export function relativeAssetPreloads(code) {
  if (!code.includes('vite:preloadError')) return code
  const ast = parse(code, { sourceType: 'module' })
  const edits = []
  const visit = node => {
    if (!node || typeof node !== 'object') return
    if (['FunctionExpression', 'ArrowFunctionExpression'].includes(node.type) && node.params.length >= 1 && node.body.type === 'BlockStatement') {
      const body = node.body.body
      const arg = body.length === 1 && body[0].type === 'ReturnStatement' ? body[0].argument : null
      if (arg?.type === 'BinaryExpression' && arg.operator === '+' && arg.left.value === '/' && arg.right.type === 'Identifier' && arg.right.name === node.params[0].name) {
        edits.push({ start: arg.start, end: arg.end, text: `(new URL('../'+${arg.right.name},import.meta.url)).href` })
      }
    }
    for (const value of Object.values(node)) if (Array.isArray(value)) value.forEach(visit); else if (value && typeof value === 'object') visit(value)
  }
  visit(ast)
  for (const edit of edits.sort((a, b) => b.start - a.start)) code = code.slice(0, edit.start) + edit.text + code.slice(edit.end)
  parse(code, { sourceType: 'module' })
  return code
}
