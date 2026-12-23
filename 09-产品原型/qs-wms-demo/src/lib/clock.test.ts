import { describe, expect, it } from 'vitest'
import { DEMO_CLOCK_ANCHOR, resumeOffset } from './clock'

const HOUR = 3_600_000
const anchor = Date.parse(DEMO_CLOCK_ANCHOR)

describe('演示时钟', () => {
  it('第一次打开从起点开始', () => {
    const real = Date.parse('2027-03-01T00:00:00Z')
    expect(real + resumeOffset(undefined, real)).toBe(anchor)
  })

  it('短时间关掉再开，演示时间照走', () => {
    const seenAt = Date.parse('2027-03-01T00:00:00Z')
    const offset = anchor - seenAt
    const real = seenAt + 2 * HOUR
    expect(real + resumeOffset({ offset, seenAt }, real)).toBe(anchor + 2 * HOUR)
  })

  it('隔很久再打开，从上次停下的地方接着走，不会一下跳过几十天', () => {
    const seenAt = Date.parse('2027-03-01T00:00:00Z')
    const offset = anchor + HOUR - seenAt
    const real = seenAt + 40 * 24 * HOUR
    expect(real + resumeOffset({ offset, seenAt }, real)).toBe(anchor + HOUR)
  })
})
