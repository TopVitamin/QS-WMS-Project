import { useCallback, useSyncExternalStore } from 'react'
import { nowDate, nowMs } from '@/lib/clock'

/** 整点对齐的共享时钟：同一间隔的所有组件共用一个快照，一页几十个倒计时也只有一次更新 */
const snapshots = new Map<number, Date>()

function snapshot(intervalMs: number): Date {
  const slot = Math.floor(nowMs() / intervalMs)
  const last = snapshots.get(intervalMs)
  if (last && Math.floor(last.getTime() / intervalMs) === slot) return last
  const next = nowDate()
  snapshots.set(intervalMs, next)
  return next
}

/** 当前时间，按间隔刷新（顶栏时钟、履约倒计时、PDA 模拟状态栏） */
export function useNow(intervalMs = 30_000) {
  const subscribe = useCallback(
    (onChange: () => void) => {
      const id = setInterval(onChange, Math.min(intervalMs, 10_000))
      return () => clearInterval(id)
    },
    [intervalMs],
  )
  return useSyncExternalStore(subscribe, () => snapshot(intervalMs))
}
