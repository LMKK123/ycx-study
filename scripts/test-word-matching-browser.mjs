import assert from 'node:assert/strict'
import { createRequire } from 'node:module'
import { mkdir } from 'node:fs/promises'

const require = createRequire(import.meta.url)
const { chromium } = require(process.env.STUDY_PLAYWRIGHT_PATH || 'C:/Users/15899/.cache/codex-runtimes/codex-primary-runtime/dependencies/node/node_modules/playwright')
const server = await (await import('vite')).createServer({ server: { host: '127.0.0.1', port: 0, hmr: false } })
await server.listen()
const base = `http://127.0.0.1:${server.httpServer.address().port}`
const browser = await chromium.launch({ channel: 'msedge', headless: true })
const page = await browser.newPage({ viewport: { width: 390, height: 844 } })
const errors = []
page.on('pageerror', error => errors.push(error.message))
await page.route('https://**/*', route => route.abort())
await page.route(`${base}/matching-test`, route => route.fulfill({ contentType: 'text/html', body: `
  <meta charset="utf-8"><meta name="viewport" content="width=device-width, initial-scale=1"><div id="root"></div>
  <script type="module">
    import RefreshRuntime from '/@react-refresh';
    RefreshRuntime.injectIntoGlobalHook(window);
    window.$RefreshReg$ = () => {}; window.$RefreshSig$ = () => type => type;
    window.__vite_plugin_react_preamble_installed__ = true;
  </script>
  <script type="module" src="/@vite/client"></script>
  <script type="module">
    import React from '/node_modules/.vite/deps/react.js';
    import ReactDOM from '/node_modules/.vite/deps/react-dom_client.js';
    import WordMatchingGame from '/src/components/WordMatchingGame.jsx';
    import '/src/index.css'; import '/src/kids-colorful.css';
    import '/src/learning-layout.css'; import '/src/learning-theme.css';
    import '/src/components/ExercisePractice.css'; import '/src/components/WordLearningUI.css';
    const root = ReactDOM.createRoot(document.getElementById('root'));
    let session = 0;
    window.mountMatching = (words, round = 0, totalRounds = 1) => {
      window.completed = 0;
      root.render(React.createElement('div', { className: 'studio-page word-learning-page' },
        React.createElement('header', { className: 'studio-header' },
          React.createElement('button', {}, '‹ 单词中心'), React.createElement('span', {}, '单词学习')),
        React.createElement('main', { className: 'studio-main' },
          React.createElement('div', { className: 'word-sync-status' }, '学习记录已同步'),
          React.createElement(WordMatchingGame, { key: ++session, words, round, totalRounds, onContinue: () => window.completed++ }))));
    };
  </script>` }))

const words = [
  ['complementary', '互补的；补充的'], ['museum', '博物馆'], ['science', '科学'],
  ['library', '图书馆'], ['travel', '旅行'], ['forest', '森林'], ['planet', '行星'],
  ['bridge', '桥梁'], ['village', '村庄'], ['journey', '旅程'], ['chopstick', '筷子']
].map(([spelling, chinese], id) => ({ id: `w${id}`, spelling, chinese }))

async function checkLayout(count, round) {
  const game = page.locator('.word-matching')
  for (const width of [320, 390, 1440]) {
    await page.setViewportSize({ width, height: 844 })
    await page.evaluate(() => new Promise(resolve => requestAnimationFrame(() => requestAnimationFrame(resolve))))
    const columns = await game.locator('.word-matching-column').evaluateAll(elements => elements.map(element => ({
      count: element.children.length, scroll: element.scrollHeight > element.clientHeight,
      overflow: getComputedStyle(element).overflowY, bottom: element.getBoundingClientRect().bottom
    })))
    for (const column of columns) {
      assert.equal(column.count, count)
      assert.equal(column.scroll, false, 'No column needs scrolling')
      assert.equal(column.overflow, 'visible', 'Columns use normal page flow')
      assert.ok(column.bottom < 844, 'All choices are visible on a typical phone')
    }
    assert.ok(await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth), 'No horizontal overflow')
    const textFits = await game.locator('.word-fit-text').evaluateAll(elements => elements.every(e => e.firstElementChild.getBoundingClientRect().width <= e.clientWidth + 1))
    assert.ok(textFits, 'Long English words fit their cards')
    await page.screenshot({ path: `.tmp/word-matching/round-${round}-${width}.png`, fullPage: true })
  }
  await page.setViewportSize({ width: 390, height: 844 })
}

async function selectPair(leftWord, rightWord = leftWord) {
  const game = page.locator('.word-matching')
  const right = game.getByRole('group', { name: '中文意思' })
  await right.getByRole('button', { name: rightWord.chinese, exact: true }).and(right.locator('button:not(.paired)')).first().click()
  await game.getByRole('group', { name: '英文单词' }).getByRole('button', { name: leftWord.spelling, exact: true }).click()
}

async function playRound(expected, testWrong = false) {
  const game = page.locator('.word-matching')
  const left = game.getByRole('group', { name: '英文单词' })
  const right = game.getByRole('group', { name: '中文意思' })
  assert.equal(await left.getByRole('button').count(), expected.length)
  assert.equal(await right.getByRole('button').count(), expected.length)
  assert.equal(await game.locator('.word-matching-continue').count(), 0)
  assert.equal(await game.locator('.word-matching-submit').isDisabled(), true)
  if (testWrong) {
    const first = left.getByRole('button', { name: expected[0].spelling, exact: true })
    await first.click()
    await first.click()
    assert.equal(await first.getAttribute('aria-pressed'), 'false', 'Click again deselects')
  }
  for (let n = 0; n < expected.length; n++) {
    await selectPair(expected[n], testWrong && n < 2 ? expected[1 - n] : expected[n])
    assert.equal(await game.locator('.pair-correct, .pair-wrong').count(), 0, 'No immediate grading, even for wrong pairs')
  }
  assert.equal(await game.locator('.word-matching-pair-number').count(), expected.length * 2)
  if (testWrong) await checkLayout(expected.length, 'selected')
  // Pair choices can still be edited after the last selection and before grading.
  await left.getByRole('button', { name: expected.at(-1).spelling, exact: true }).click()
  assert.equal(await game.locator('.word-matching-submit').isDisabled(), true)
  await right.getByRole('button', { name: expected.at(-1).chinese, exact: true }).and(right.locator('button:not(.paired)')).first().click()
  await game.locator('.word-matching-submit').click()
  if (testWrong) {
    assert.equal(await game.locator('.pair-wrong').count(), 4)
    assert.equal(await game.locator('.pair-correct').count(), (expected.length - 2) * 2)
    assert.equal(await game.locator('.word-matching-continue').count(), 0)
    await page.screenshot({ path: '.tmp/word-matching/batch-result-390.png', fullPage: true })
    await game.getByRole('button', { name: '重新配对 2 个错词', exact: true }).click()
    assert.equal(await left.getByRole('button').count(), 2, 'Only the two wrong words return')
    assert.equal(await right.getByRole('button').count(), 2)
    assert.equal(await game.locator('.pair-correct, .pair-wrong, .paired').count(), 0)
    for (const word of expected.slice(0, 2)) await selectPair(word)
    await game.locator('.word-matching-submit').click()
  }
  const action = game.getByRole('button', { name: '继续', exact: true })
  await action.waitFor()
  await action.click()
}

try {
  await mkdir('.tmp/word-matching', { recursive: true })
  await page.goto(`${base}/matching-test`)
  await page.waitForFunction(() => !!window.mountMatching)
  await page.evaluate(words => window.mountMatching(words, 0, 2), words.slice(0, 5))
  await page.getByText('第 1 / 2 轮 · 5 个单词', { exact: true }).waitFor()
  await checkLayout(5, 1)
  await playRound(words.slice(0, 5), true)
  assert.equal(await page.evaluate(() => window.completed), 1)
  await page.evaluate(words => window.mountMatching(words, 1, 2), words.slice(5))
  await page.getByText('第 2 / 2 轮 · 6 个单词', { exact: true }).waitFor()
  assert.equal(await page.locator('.paired, .selected').count(), 0, 'Second round starts with fresh state')
  await checkLayout(6, 2)
  await playRound(words.slice(5))
  assert.equal(await page.evaluate(() => window.completed), 1)

  for (const count of [1, 3, 5, 6]) {
    const sample = words.slice(0, count)
    if (count === 3) sample[1] = { ...sample[1], chinese: sample[0].chinese }
    await page.evaluate(words => window.mountMatching(words), sample)
    await page.getByText(`第 1 / 1 轮 · ${count} 个单词`, { exact: true }).waitFor()
    await playRound(sample)
    assert.equal(await page.evaluate(() => window.completed), 1)
  }
  // Keep the actual remaining right-side IDs when equal meanings were accepted.
  const duplicate = [words[0], { ...words[1], chinese: words[0].chinese }, words[2]]
  await page.evaluate(words => {
    window.originalMatchingRandom = Math.random
    Math.random = () => 0
    window.mountMatching(words)
  }, duplicate)
  await page.getByText('第 1 / 1 轮 · 3 个单词', { exact: true }).waitFor()
  await page.evaluate(() => { Math.random = window.originalMatchingRandom })
  await selectPair(duplicate[0], duplicate[1])
  await selectPair(duplicate[1], duplicate[2])
  await selectPair(duplicate[2], duplicate[0])
  await page.locator('.word-matching-submit').click()
  assert.equal(await page.locator('.pair-correct').count(), 2)
  assert.equal(await page.locator('.pair-wrong').count(), 4)
  await page.locator('.word-matching-retry').click()
  for (const word of duplicate.slice(1)) await selectPair(word)
  await page.locator('.word-matching-submit').click()
  await page.locator('.word-matching-continue').click()
  assert.equal(await page.evaluate(() => window.completed), 1, 'Duplicate translations still allow the remaining wrong pairs to be solved')
  assert.deepEqual(errors, [])
  console.log(JSON.stringify({ result: 'PASS', rounds: [5, 6], widths: [320, 390, 1440], batchGrading: true, editBeforeGrading: true, retryOnlyWrongPairs: true, duplicateMeanings: true, noColumnScrolling: true }))
} finally {
  await browser.close()
  await server.close()
}
