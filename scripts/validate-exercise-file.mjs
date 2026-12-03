import { readFileSync } from 'node:fs'
import { parseDailyExercisePackage, parseExerciseInput, validateExerciseRows } from '../src/lib/exerciseImport.js'
const path = process.argv[2]
if (!path) { console.error('用法：node scripts/validate-exercise-file.mjs 文件.json（也支持 .txt）'); process.exit(1) }
try {
  const text = readFileSync(path, 'utf8')
  let json = null
  try { json = JSON.parse(text.replace(/^\uFEFF/, '')) } catch { /* The regular parser reports syntax errors below. */ }
  if (json?.kind === 'daily-exercise-package') {
    const packageData = parseDailyExercisePackage(text)
    if (!packageData.valid) throw new Error(packageData.errors.join('\n'))
    console.log(`通过：${packageData.title}，${packageData.questions.length} 道题，${packageData.studyCards.length} 张预学卡`)
    process.exit(0)
  }
  const rows = validateExerciseRows(parseExerciseInput(text))
  if (!rows.length) throw new Error('文件中没有题目')
  const invalid = rows.filter(q => !q.valid)
  for (const row of invalid) console.error(`第 ${row.sourceRow} 题 ${row.stem || ''}：${row.errors.join('；')}`)
  if (invalid.length) process.exitCode = 1
  else console.log(`通过：${rows.length} 道题，${[...new Set(rows.map(q => q.questionType))].join(' / ')}`)
} catch (error) { console.error(error.message); process.exitCode = 1 }
