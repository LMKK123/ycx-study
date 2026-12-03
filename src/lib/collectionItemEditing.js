const qualities = new Set(['white', 'green', 'blue', 'gold', 'red'])
export function collectionItemChanges(values) {
  const name = String(values.name ?? '').trim(), description = String(values.description ?? '').trim()
  if (!name || name.length > 80) throw new Error('名称请填写 1–80 个字符')
  if (description.length > 500) throw new Error('介绍不能超过 500 个字符')
  const season = Number(values.season)
  if (!Number.isInteger(season) || season < 1 || season > 9999) throw new Error('请选择有效赛季')
  if (!qualities.has(values.quality)) throw new Error('请选择有效品质')
  const targets = values.targets == null ? null : [...new Set(values.targets)]
  if (targets && (!targets.length || targets.length > 100 || targets.some(user => typeof user !== 'string' || !/^[a-z0-9_-]{1,32}$/.test(user)))) throw new Error('请选择适用学生')
  return { name, description, quality: values.quality, season, targets }
}
export function canEditCollectionItem(item, user, admin) {
  return !!user && !item.builtin && !item.deleted && (!!admin || (item.targets?.length === 1 && item.targets[0] === user))
}
export function canDeleteCollectionItem(item, user, admin) {
  return !!user && !item.deleted && (item.builtin ? !!admin : canEditCollectionItem(item, user, admin))
}
