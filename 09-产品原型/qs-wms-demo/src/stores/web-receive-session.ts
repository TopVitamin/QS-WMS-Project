import { create } from 'zustand'
import { persist } from 'zustand/middleware'
import type { InboundReceiveDraft } from '@/lib/inbound-receive'
import { BULK_BOX_KEY, boxKeyOf } from '@/stores/pda-receive-session'

export { BULK_BOX_KEY, boxKeyOf }

/**
 * Web 收货作业台里的一个容器（或一组无容器收货）。edits 按 SKU 记本次录入的批次行：
 * 普通商品只有一行；启用批次/效期的商品每批一行，数量相同也不合并（主 PRD R16）。
 */
export interface WebReceiveBox {
  key: string
  containerNo?: string
  bulkPiece: boolean
  edits: Record<string, InboundReceiveDraft[]>
}

export interface WebReceiveSession {
  boxes: WebReceiveBox[]
  /** 正在录入的容器；为空时扫码框用来扫下一个容器 */
  activeKey?: string
}

interface WebReceiveSessionState {
  sessions: Record<string, WebReceiveSession>
  update: (inboundNo: string, fn: (session: WebReceiveSession) => WebReceiveSession) => void
  clear: (inboundNo: string) => void
  reset: () => void
}

export const EMPTY_WEB_RECEIVE_SESSION: WebReceiveSession = { boxes: [] }

/**
 * Web 收货作业台的本次收货（按入库单分开）：一次可连续收多个容器，最后一起提交成一条收货记录。
 * 和 PDA 暂存一样不是业务记录：不改库存、不生成上架单；切页签、刷新后还在，提交成功或手动清空后移除。
 */
export const useWebReceiveSession = create<WebReceiveSessionState>()(
  persist(
    (set) => ({
      sessions: {},
      update: (inboundNo, fn) =>
        set((s) => ({
          sessions: { ...s.sessions, [inboundNo]: fn(s.sessions[inboundNo] ?? EMPTY_WEB_RECEIVE_SESSION) },
        })),
      clear: (inboundNo) =>
        set((s) => {
          const next = { ...s.sessions }
          delete next[inboundNo]
          return { sessions: next }
        }),
      reset: () => set({ sessions: {} }),
    }),
    {
      name: 'qs-wms-demo-web-receive',
      version: 2,
      // v1 每个 SKU 一份录入：包成只有一行的批次行
      migrate: (persisted, version) => {
        const state = persisted as { sessions?: Record<string, { boxes: Array<{ edits: Record<string, unknown> }> }> }
        if (version < 2)
          Object.values(state.sessions ?? {}).forEach((session) =>
            session.boxes.forEach((box) => {
              box.edits = Object.fromEntries(
                Object.entries(box.edits).map(([sku, edit]) => [sku, Array.isArray(edit) ? edit : [edit]]),
              )
            }),
          )
        return state as WebReceiveSessionState
      },
    },
  ),
)
