import { useMemo } from 'react'
import { useShallow } from 'zustand/react/shallow'
import { useNow } from '@/hooks/use-now'
import { dueSummary, opsAlerts, opsStages } from '@/lib/ops-board'
import { useDb } from '@/mock/db'
import { useSettings } from '@/stores/settings'

function useOpsState() {
  return useDb(
    useShallow((s) => ({
      inbounds: s.inbounds,
      putawayOrders: s.putawayOrders,
      returnOrders: s.returnOrders,
      outboundOrders: s.outboundOrders,
      outboundPickTasks: s.outboundPickTasks,
      outboundPutbacks: s.outboundPutbacks,
      outboundResults: s.outboundResults,
      inboundResults: s.inboundResults,
      returnResults: s.returnResults,
      inventory: s.inventory,
      inventoryCounts: s.inventoryCounts,
      skuAllocationControls: s.skuAllocationControls,
      skuMasters: s.skuMasters,
      unclaimedRecords: s.unclaimedRecords,
      warehouses: s.warehouses,
    })),
  )
}

/** 当前仓库的异常清单：工作台和顶栏铃铛共用 */
export function useOpsAlerts() {
  const state = useOpsState()
  const warehouseCode = useSettings((s) => s.warehouseCode)
  const now = useNow(60_000)
  return useMemo(() => opsAlerts(state, warehouseCode, now), [state, warehouseCode, now])
}

/** 当前仓库各环节待办：工作台和 PDA 首页共用，两处数字一致 */
export function useOpsStages() {
  const state = useOpsState()
  const warehouseCode = useSettings((s) => s.warehouseCode)
  return useMemo(() => opsStages(state, warehouseCode), [state, warehouseCode])
}

export function useDueSummary() {
  const orders = useDb((s) => s.outboundOrders)
  const warehouseCode = useSettings((s) => s.warehouseCode)
  const now = useNow(60_000)
  return useMemo(() => dueSummary(orders, warehouseCode, now.getTime()), [orders, warehouseCode, now])
}
