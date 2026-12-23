import { nowIso } from '@/lib/clock'
import { create } from 'zustand'
import { persist } from 'zustand/middleware'

/** 最近一次扫描放入的格口，用于提示与撤销 */
export interface SecondarySortLastScan {
  assignmentId: string
  orderNo: string
  slot: number
  skuCode: string
}

export interface SecondarySortSession {
  /** 本次作业绑定的播种墙编号；空字符串表示尚未绑定 */
  wallCode: string
  /** 按实拣归属 id 记录已放入件数 */
  sorted: Record<string, number>
  last?: SecondarySortLastScan
  updatedAt: string
}

interface SecondarySortState {
  sessions: Record<string, SecondarySortSession>
  bind: (key: string, wallCode: string) => void
  scan: (key: string, last: SecondarySortLastScan) => void
  undo: (key: string) => void
  clear: (key: string) => void
  /** 重置演示数据时清空：种子重建后旧实拣归属已不存在 */
  reset: () => void
}

export const secondarySortKey = (warehouseCode: string, waveNo: string) => `${warehouseCode}:${waveNo}`

/**
 * 二次分拣工作台的本次作业（按仓库＋波次分开）：
 * 只记播种墙绑定和已放入格口的件数，不改库存、预占、已拣或已复核；刷新后继续。
 */
export const useSecondarySortSession = create<SecondarySortState>()(
  persist(
    (set) => ({
      sessions: {},
      bind: (key, wallCode) =>
        set((s) => ({
          sessions: {
            ...s.sessions,
            [key]: {
              wallCode,
              sorted: s.sessions[key]?.sorted ?? {},
              last: s.sessions[key]?.last,
              updatedAt: nowIso(),
            },
          },
        })),
      scan: (key, last) =>
        set((s) => {
          const current = s.sessions[key]
          if (!current) return s
          return {
            sessions: {
              ...s.sessions,
              [key]: {
                ...current,
                sorted: {
                  ...current.sorted,
                  [last.assignmentId]: (current.sorted[last.assignmentId] ?? 0) + 1,
                },
                last,
                updatedAt: nowIso(),
              },
            },
          }
        }),
      undo: (key) =>
        set((s) => {
          const current = s.sessions[key]
          if (!current?.last) return s
          const sorted = { ...current.sorted }
          const next = Math.max(0, (sorted[current.last.assignmentId] ?? 0) - 1)
          if (next > 0) sorted[current.last.assignmentId] = next
          else delete sorted[current.last.assignmentId]
          return {
            sessions: {
              ...s.sessions,
              [key]: { ...current, sorted, last: undefined, updatedAt: nowIso() },
            },
          }
        }),
      clear: (key) =>
        set((s) => {
          const next = { ...s.sessions }
          delete next[key]
          return { sessions: next }
        }),
      reset: () => set({ sessions: {} }),
    }),
    { name: 'qs-wms-demo-secondary-sort', version: 1 },
  ),
)
