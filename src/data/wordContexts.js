import { wordExamples } from './wordExamples.js'

// Short, reviewed contexts. Unmatched vocabulary keeps its original definition;
// never fabricate a sentence for a different sense of a polysemous word.
const contexts = {
  borrow: ['借', 'Can I borrow your pen?', '我可以借你的钢笔吗？'],
  museum: ['博物馆', 'The museum is near our school.', '博物馆在我们学校附近。'],
  science: ['科学', 'I like science.', '我喜欢科学。'],
  library: ['图书馆', 'We read books in the library.', '我们在图书馆里读书。'],
  travel: ['旅行', 'I like to travel with my family.', '我喜欢和家人一起旅行。'],
  forest: ['森林', 'There are many trees in the forest.', '森林里有许多树。'],
  planet: ['行星', 'Earth is a planet.', '地球是一颗行星。'],
  bridge: ['桥', 'There is a bridge over the river.', '河上有一座桥。'],
  village: ['村庄', 'My grandma lives in a small village.', '我奶奶住在一个小村庄里。'],
  journey: ['旅', 'Our journey starts today.', '我们的旅程从今天开始。'],
  'post office': ['邮局', 'The post office is next to the bank.', '邮局在银行旁边。'],
  hospital: ['医院', 'My father works in a hospital.', '我爸爸在医院工作。'],
  bookstore: ['书店', 'I buy a book at the bookstore.', '我在书店买一本书。'],
  cinema: ['电影', 'We go to the cinema on Sunday.', '我们周日去电影院。'],
  supermarket: ['超市', 'She buys milk at the supermarket.', '她在超市买牛奶。'],
  straight: ['直', 'Go straight and turn left.', '直走，然后左转。'],
  left: ['左', 'Turn left at the school.', '在学校那里左转。'],
  right: ['右', 'The shop is on your right.', '商店在你的右边。'],
  afraid: ['怕', 'The little boy is afraid of dogs.', '这个小男孩怕狗。'],
  angry: ['生气', 'Please do not be angry.', '请不要生气。'],
  worried: ['担心', 'She is worried about her cat.', '她担心她的猫。'],
  happy: ['高兴', 'I am happy to see you.', '见到你我很高兴。'],
  healthy: ['健康', 'Fruit helps us stay healthy.', '水果帮助我们保持健康。'],
  exercise: ['锻炼', 'We should do more exercise.', '我们应该多锻炼。'],
  together: ['一起', 'We can read together.', '我们可以一起读书。'],
  tomorrow: ['明天', 'I will see you tomorrow.', '明天见。'],
  tonight: ['今晚', 'I will read a book tonight.', '今晚我要读一本书。'],
  hobby: ['爱好', 'Reading is my hobby.', '阅读是我的爱好。'],
  difficult: ['难', 'This question is difficult.', '这道题很难。'],
  remember: ['记', 'I remember this word.', '我记得这个单词。']
}
export function wordContext(word) {
  if (word?.example?.trim()) return { sentence: word.example.trim(), meaning: word.exampleMeaning || word.chinese, translation: word.exampleTranslation || '', translationTarget: word.exampleTranslationTarget || word.exampleMeaning || word.chinese }
  const spelling = String(word?.spelling || '').trim().toLowerCase()
  const normalizeMeaning = value => String(value || '').trim().replace(/\s/g, '').replace(/；/g, ';').replace(/，/g, ',')
  const example = wordExamples[spelling]
  if (example?.definitions?.some(definition => normalizeMeaning(definition) === normalizeMeaning(word?.chinese))) {
    return { sentence: example.sentence, translation: example.translation, meaning: example.meaning, translationTarget: example.translationTarget, translationStart: example.translationStart }
  }
  const found = contexts[spelling]
  const preciseTargets = { cinema: '电影院', journey: '旅程', remember: '记得' }
  return found && String(word?.chinese || '').includes(found[0]) ? { sentence: found[1], translation: found[2], meaning: found[0], translationTarget: preciseTargets[spelling] || found[0] } : null
}
