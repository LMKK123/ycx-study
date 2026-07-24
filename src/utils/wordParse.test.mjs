import test from 'node:test'
import assert from 'node:assert/strict'
import {
  WORD_FORMAT_EXAMPLE,
  isMatch,
  parseCard,
  validateCard
} from './wordParse.js'

function firstExample() {
  const block = WORD_FORMAT_EXAMPLE.split(/^---$/m)[0]
  return {
    en: block.match(/^EN:\s*(.+)$/m)[1],
    cn: block.match(/^CN:\s*(.+)$/m)[1]
  }
}

test('fixed-format example identifies aligned target answers', () => {
  const { en, cn } = firstExample()
  const validation = validateCard(en, cn)
  const card = parseCard(en, cn)

  assert.equal(validation.valid, true)
  assert.equal(card.enAnswer, 'hardworking')
  assert.equal(card.cnAnswer, '勤奋的')
  assert.deepEqual(
    card.enSegs.filter((segment) => segment.group).map((segment) => segment.group),
    [1, 2, 3, 4, 5]
  )
})

test('format validation rejects mismatched bilingual groups', () => {
  const result = validateCard(
    '{1:I} {2*:study} {3:English}.',
    '{1:我}{2*:学习}{4:英语}。'
  )

  assert.equal(result.valid, false)
  assert.ok(result.errors.some((error) => error.includes('一一对应')))
})

test('English answers ignore case and repeated spaces', () => {
  assert.equal(isMatch('  LOOK   FORWARD TO ', 'look forward to'), true)
  assert.equal(isMatch('期待', '期待', true), true)
  assert.equal(isMatch('盼望', '期待', true), false)
})
