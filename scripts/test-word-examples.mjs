import assert from 'node:assert/strict'
import { wordExamples } from '../src/data/wordExamples.js'
import { wordContext } from '../src/data/wordContexts.js'
import { clozeContext, sentenceChoiceContext, buildSentenceChoice } from '../src/lib/twoPassWords.js'

const entries = Object.entries(wordExamples)
assert.equal(entries.length, 495)
let checked = 0
for (const [spelling, entry] of entries) {
  assert.ok(entry.meaning.trim(), `${spelling}: missing target meaning`)
  assert.match(entry.translation, /[\u4e00-\u9fff]/, `${spelling}: missing translation`)
  assert.match(entry.sentence, /^[A-Z]/, `${spelling}: capital letter`)
  assert.match(entry.sentence, /[.!?]$/, `${spelling}: final punctuation`)
  assert.ok(entry.sentence.split(/\s+/).length <= 16, `${spelling}: sentence too long`)
  assert.ok(!entry.sentence.includes('_'), `${spelling}: store the complete sentence`)
  for (const chinese of entry.definitions) {
    const word = { spelling, chinese }
    const context = wordContext(word)
    assert.equal(context.sentence, entry.sentence, `${spelling}: supported meaning must use the authored sentence`)
    assert.equal(context.meaning, entry.meaning)
    const cloze = clozeContext(word)
    assert.ok(cloze, `${spelling}: no matching target in sentence`)
    assert.equal(cloze.parts.length, 2, `${spelling}: exactly one blank`)
    assert.equal(cloze.parts.join(spelling).toLowerCase(), entry.sentence.toLowerCase())
    assert.equal(clozeContext({ spelling: ` ${spelling.toUpperCase()} `, chinese }).parts.length, 2)
    const bilingual = sentenceChoiceContext(word)
    assert.ok(bilingual, `${spelling}: missing aligned Chinese translation`)
    assert.equal(bilingual.parts.join(bilingual.englishTarget), entry.sentence)
    assert.equal(bilingual.translationParts.join(bilingual.answerMeaning), entry.translation)
    assert.ok(!bilingual.translationParts.join('').includes(bilingual.answerMeaning), `${spelling}: answer leaks in the remaining translation`)
    const choices = buildSentenceChoice(word, [], `fixed-${spelling}`)
    assert.equal(choices.options.length, 4)
    assert.equal(new Set(choices.options).size, 4)
    assert.equal(choices.options[choices.correctIndex], spelling)
    assert.ok(choices.options.every(option => /^[a-z][a-z\s'-]*$/i.test(option)))
    assert.equal(choices.promptType, 'chinese_sentence_english_choice')
    assert.deepEqual(buildSentenceChoice(word, [], `fixed-${spelling}`), choices)
    checked++
  }
}
assert.equal(checked, 498)
assert.equal(wordContext({spelling:'bat',chinese:'球棒'}), null, 'Do not assign the animal sentence to a different meaning')
assert.equal(wordContext({spelling:'present',chinese:'现在的；出席的'}), null)
assert.equal(wordContext({spelling:'kind',chinese:'种类'}), null)
assert.equal(wordContext({spelling:'train',chinese:'训练'}), null)
assert.equal(wordContext({spelling:'constructor',chinese:'建造者'}), null)
assert.equal(wordContext({spelling:'right',chinese:'正确的；右边的'}).meaning, '正确的')
assert.equal(wordContext({spelling:'race',chinese:'比赛'}).sentence, wordContext({spelling:'race',chinese:'比赛；赛跑'}).sentence)
assert.equal(wordContext({spelling:'race',chinese:'比赛;赛跑'}).sentence, wordExamples.race.sentence)
assert.equal(wordContext({spelling:'when',chinese:'什么时候'}).meaning, '什么时候')
assert.equal(wordContext({spelling:'borrow',chinese:'借用'}).sentence, 'Can I borrow your pen?', 'Existing extra examples remain available')
assert.equal(wordContext({spelling:'cat',chinese:'猫',example:'My cat is sleeping.',exampleMeaning:'猫咪'}).sentence, 'My cat is sleeping.', 'Custom examples take precedence')
assert.equal(wordContext({spelling:'cat',chinese:'猫',example:'',exampleMeaning:''}).sentence, wordExamples.cat.sentence)
const custom = sentenceChoiceContext({ spelling:'cat', chinese:'猫', example:'My cat is sleeping.', exampleMeaning:'猫咪', exampleTranslation:'我的猫咪正在睡觉。' })
assert.deepEqual(custom.translationParts, ['我的','正在睡觉。'])
assert.equal(sentenceChoiceContext({ spelling:'cat', chinese:'猫', example:'My cat is sleeping.' }).sentence, wordExamples.cat.sentence, 'Old English-only overrides use complete built-in context')
console.log(`Word examples passed: ${entries.length} words, ${checked} definitions, aligned Chinese blanks, four stable English options and custom overrides.`)
