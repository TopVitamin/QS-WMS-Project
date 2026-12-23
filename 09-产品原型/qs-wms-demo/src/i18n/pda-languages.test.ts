import { describe, expect, it } from 'vitest'
import en from './locales/en-US'
import { pdaDe } from './locales/pda-de'
import { pdaEs } from './locales/pda-es'
import zh from './locales/zh-CN'
import { convertTree, toTraditional, type LocaleTree } from './zh-hant'

function flatten(tree: LocaleTree, prefix = '', out: Record<string, string> = {}) {
  for (const [k, v] of Object.entries(tree))
    if (typeof v === 'string') out[prefix + k] = v
    else flatten(v, `${prefix}${k}.`, out)
  return out
}
const enFlat = flatten(en)
const placeholders = (s: string) => (s.match(/\{\{[^}]+\}\}/g) ?? []).sort().join()

/** PDA 页面、PDA 组件里写死的文案键；拼接出来的键（状态、错误）不在这里查，缺了会回退英文 */
const sources = import.meta.glob<string>(['../pages/pda/**/*.{ts,tsx}', '../components/pda/*.tsx', '../components/biz/due-tag.tsx'], {
  query: '?raw',
  import: 'default',
  eager: true,
})
const usedKeys = [
  ...new Set(
    Object.values(sources).flatMap((code) =>
      [...code.matchAll(/['"`]([a-zA-Z]\w*(?:\.[\w-]+)+)['"`]/g)].map((m) => m[1]).filter((k) => k in enFlat),
    ),
  ),
]

describe.each([
  ['西班牙语', pdaEs],
  ['德语', pdaDe],
])('PDA %s', (_name, dict) => {
  it('PDA 页面用到的文案都有译文', () => {
    expect(usedKeys.length).toBeGreaterThan(500)
    expect(usedKeys.filter((k) => !(k in dict))).toEqual([])
  })
  it('没有多余的 key，占位符与英文一致，不残留中文', () => {
    expect(Object.keys(dict).filter((k) => !(k in enFlat))).toEqual([])
    expect(Object.entries(dict).filter(([k, v]) => placeholders(v) !== placeholders(enFlat[k]))).toEqual([])
    expect(Object.values(dict).filter((v) => /[\u4e00-\u9fff]/.test(v))).toEqual([])
  })
})

describe('繁体转换', () => {
  it('一简对多繁按词处理', () => {
    expect(toTraditional('复核后重复发货，恢复库存')).toBe('覆核後重複發貨，恢復庫存')
    expect(toTraditional('只能在当前工作台选联系人')).toBe('只能在當前工作台選聯絡人')
  })
  it('键和占位符不变', () => {
    const hant = flatten(convertTree(zh))
    const zhFlat = flatten(zh)
    expect(Object.keys(hant)).toEqual(Object.keys(zhFlat))
    expect(Object.keys(hant).filter((k) => placeholders(hant[k]) !== placeholders(zhFlat[k]))).toEqual([])
  })
})
