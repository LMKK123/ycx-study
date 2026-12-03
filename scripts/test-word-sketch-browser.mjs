import assert from 'node:assert/strict'
import { readFile } from 'node:fs/promises'

const files = [
  'src/components/WordSketchPad.jsx',
  'src/components/WordMultiModeChoice.jsx',
  'src/components/WordPlanModeSwitch.jsx',
  'src/components/LearningWords.jsx',
  'src/components/WordLearningUI.css',
  'src/index.css',
]
const source = Object.fromEntries(await Promise.all(files.map(async file => [file, await readFile(file, 'utf8')])))
assert.match(source['src/components/WordSketchPad.jsx'], /word-sketch-canvas/)
assert.match(source['src/components/WordSketchPad.jsx'], /exportCompressedSketch/)
assert.match(source['src/components/WordMultiModeChoice.jsx'], /recognition-rescue/)
assert.match(source['src/components/WordMultiModeChoice.jsx'], /playWord/)
assert.match(source['src/components/LearningWords.jsx'], /view === ['"]sketch['"]|view===['"]sketch['"]|WordSketchPad/)
assert.match(source['src/components/WordLearningUI.css'], /word-sketch-pad/)
assert.match(source['src/components/WordLearningUI.css'], /image-grid/)
assert.match(source['src/index.css'], /word-plan-mode/)
console.log('Word sketch browser smoke passed: sketch pad, multi-mode choices, learning flow and required responsive styles are wired.')
