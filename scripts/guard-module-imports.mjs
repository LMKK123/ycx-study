import { createRequire } from 'node:module'
const { parse } = createRequire(import.meta.url)('@babel/parser')

export function guardModuleImports(code) {
  const ast = parse(code, { sourceType: 'module' })
  const edits = []
  function visit(node) {
    if (!node || typeof node !== 'object') return
    if (node.type === 'CallExpression' && node.callee.type === 'Import' && /^\.{1,2}\//.test(node.arguments[0]?.value || '')) {
      const path = JSON.stringify(node.arguments[0].value)
      edits.push({ start: node.start, end: node.end, text: `(window.__studyLoadModule?window.__studyLoadModule(new URL(${path},import.meta.url).href):import(${path}))` })
    }
    if (['FunctionExpression', 'ArrowFunctionExpression', 'FunctionDeclaration'].includes(node.type) && node.body.type === 'BlockStatement' && code.slice(node.start, node.end).includes('vite:preloadError')) {
      const ret = node.body.body.findLast(item => item.type === 'ReturnStatement')
      if (ret?.argument) {
        edits.push({ start: ret.argument.start, end: ret.argument.start, text: '(window.__studyAwaitModule||((p)=>p))(' })
        edits.push({ start: ret.argument.end, end: ret.argument.end, text: ')' })
      }
    }
    for (const value of Object.values(node)) {
      if (Array.isArray(value)) value.forEach(visit)
      else if (value && typeof value === 'object') visit(value)
    }
  }
  visit(ast)
  for (const edit of edits.sort((a, b) => b.start - a.start)) code = code.slice(0, edit.start) + edit.text + code.slice(edit.end)
  parse(code, { sourceType: 'module' })
  return code
}
