export async function typeExerciseAnswer(page, text) {
  await page.getByLabel('请填写答案', { exact: true }).click()
  let uppercase = (await page.getByRole('button', { name: '大小写切换', exact: true }).getAttribute('aria-pressed')) === 'true'
  for (const character of text) {
    if (/[a-z]/i.test(character) && uppercase !== (character === character.toUpperCase())) {
      await page.getByRole('button', { name: '大小写切换', exact: true }).click()
      uppercase = !uppercase
    }
    await page.getByRole('button', { name: character === ' ' ? '空格' : `输入 ${character}`, exact: true }).click()
  }
}
