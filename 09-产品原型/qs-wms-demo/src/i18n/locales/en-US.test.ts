import { describe, expect, it } from 'vitest'
import en from './en-US'
import zh from './zh-CN'

function collectCjk(value: unknown, path: string, out: string[]) {
  if (typeof value === 'string') {
    if (/[\u4e00-\u9fff]/.test(value)) out.push(`${path}: ${value}`)
    return
  }
  if (Array.isArray(value)) {
    value.forEach((item, index) => collectCjk(item, `${path}[${index}]`, out))
    return
  }
  if (value && typeof value === 'object') {
    for (const [key, item] of Object.entries(value)) collectCjk(item, path ? `${path}.${key}` : key, out)
  }
}

function collectKeys(value: unknown, path: string, out: string[]) {
  if (Array.isArray(value)) {
    value.forEach((item, index) => collectKeys(item, `${path}[${index}]`, out))
    return
  }
  if (value && typeof value === 'object') {
    for (const [key, item] of Object.entries(value)) {
      const next = path ? `${path}.${key}` : key
      out.push(next)
      collectKeys(item, next, out)
    }
  }
}

function collectLeaves(value: unknown, path: string, out: Map<string, string>) {
  if (typeof value === 'string') {
    out.set(path, value)
    return
  }
  if (Array.isArray(value)) {
    value.forEach((item, index) => collectLeaves(item, `${path}[${index}]`, out))
    return
  }
  if (value && typeof value === 'object') {
    for (const [key, item] of Object.entries(value)) collectLeaves(item, path ? `${path}.${key}` : key, out)
  }
}

describe('英文语言包', () => {
  it('用户可见文案不残留中文', () => {
    const bad: string[] = []
    collectCjk(en, '', bad)
    expect(bad).toEqual([])
  })

  it('与中文包保持同一套 key', () => {
    const enKeys: string[] = []
    const zhKeys: string[] = []
    collectKeys(en, '', enKeys)
    collectKeys(zh, '', zhKeys)
    expect(enKeys.sort()).toEqual(zhKeys.sort())
  })

  it('每条文案的插值占位符与中文包一致', () => {
    const enLeaves = new Map<string, string>()
    const zhLeaves = new Map<string, string>()
    collectLeaves(en, '', enLeaves)
    collectLeaves(zh, '', zhLeaves)
    const mismatched: string[] = []
    const placeholders = (value: string) =>
      [...value.matchAll(/\{\{([^}]+)\}\}/g)].map((match) => match[1]).sort()
    for (const [key, zhValue] of zhLeaves) {
      const enValue = enLeaves.get(key)
      if (enValue === undefined) continue
      const a = placeholders(zhValue)
      const b = placeholders(enValue)
      if (a.join('|') !== b.join('|')) mismatched.push(`${key}: zh=${a.join(',')} en=${b.join(',')}`)
    }
    expect(mismatched).toEqual([])
  })
})
