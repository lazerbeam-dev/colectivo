import i18next from 'i18next'
import data from './tags.json'

const GROUP_ORDER = ['goes_to', 'explore', 'practical']

// [{ key, icon, group, en, es }] in display order
export const TAGS = Object.entries(data.tags)
  .map(([key, t]) => ({ key, ...t }))
  .sort((a, b) => GROUP_ORDER.indexOf(a.group) - GROUP_ORDER.indexOf(b.group))

export function tagLabel(key, lang = i18next.language) {
  const t = data.tags[key]
  if (!t) return key
  return (lang || 'en').startsWith('es') ? t.es : t.en
}

export function tagIcon(key) {
  return data.tags[key]?.icon ?? ''
}
