/**
 * 业务时钟：业务代码取「现在」一律走这里，不要直接写 new Date() / dayjs()。
 *
 * 演示种子的单据日期是固定的（最晚 2026-11-06），如果「现在」跟着真实日期走，过一段时间演示数据就会坏：
 * 临期商品自动转成不良品、今日/近 7 天全是 0、每张出库单都超时几十天。
 * 所以浏览器里从种子最后一笔业务的时刻开始计时，之后照常一分一秒往前走。
 *
 * 不调用 startDemoClock() 时（单元测试、以后接真实后端）就是系统时间。
 */

/** 演示时间起点：紧跟在最晚一笔种子业务（2026-11-06T18:28Z）之后，美西仓当地 10:30 */
export const DEMO_CLOCK_ANCHOR = '2026-11-06T18:30:00.000Z'

const STORAGE_KEY = 'qs-wms-demo-clock'
/** 页面关着的时间不超过这么久，演示时间照走；更久就从上次停下的地方接着走 */
const PAUSE_AFTER_MS = 12 * 3_600_000
const HEARTBEAT_MS = 30_000

interface SavedClock {
  /** 演示时间 − 真实时间 */
  offset: number
  /** 最近一次心跳的真实时间 */
  seenAt: number
}

let offset = 0
let running = false

function readSaved(): SavedClock | undefined {
  try {
    const saved = JSON.parse(localStorage.getItem(STORAGE_KEY) ?? 'null') as SavedClock | null
    return saved && Number.isFinite(saved.offset) && Number.isFinite(saved.seenAt) ? saved : undefined
  } catch {
    return undefined
  }
}

function save() {
  try {
    localStorage.setItem(STORAGE_KEY, JSON.stringify({ offset, seenAt: Date.now() } satisfies SavedClock))
  } catch {
    // 存储写不进去时只影响下次打开的起点，不影响本次演示
  }
}

/** 由上次保存的时钟推出这次的偏移；抽成纯函数便于测试 */
export function resumeOffset(saved: SavedClock | undefined, realNow: number): number {
  if (!saved) return Date.parse(DEMO_CLOCK_ANCHOR) - realNow
  if (realNow - saved.seenAt <= PAUSE_AFTER_MS) return saved.offset
  return saved.seenAt + saved.offset - realNow
}

/** 应用启动时调用一次；WMS 与 PDA 两个标签页共用同一份偏移 */
export function startDemoClock() {
  if (running) return
  running = true
  offset = resumeOffset(readSaved(), Date.now())
  save()
  window.setInterval(save, HEARTBEAT_MS)
  window.addEventListener('storage', (e) => {
    if (e.key === STORAGE_KEY) offset = readSaved()?.offset ?? offset
  })
}

/** 重置演示数据时一起把时间拨回起点 */
export function resetDemoClock() {
  if (!running) return
  offset = Date.parse(DEMO_CLOCK_ANCHOR) - Date.now()
  save()
}

export const isDemoClock = () => running
export const nowMs = () => Date.now() + offset
export const nowDate = () => new Date(nowMs())
export const nowIso = () => nowDate().toISOString()
