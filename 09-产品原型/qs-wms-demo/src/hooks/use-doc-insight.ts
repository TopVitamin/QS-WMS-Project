import { useMemo } from 'react'
import {
  indexOutbound,
  indexPickWork,
  indexSkus,
  indexStagedSince,
  indexStaging,
  indexStockOrigin,
} from '@/lib/doc-insight'
import { indexContainerTracks } from '@/lib/container-insight'
import { useDb } from '@/mock/db'
import { useCurrentWarehouse } from '@/stores/settings'
import type { PutawaySourceType } from '@/types/inbound'

/** 列表按单号取汇总字段：索引只在相关数据变化时重建，逐行渲染只查表 */

export function useSkuOf() {
  const skuMasters = useDb((s) => s.skuMasters)
  return useMemo(() => indexSkus(skuMasters), [skuMasters])
}

export function useStagingInsight(sourceType: PutawaySourceType) {
  const putawayOrders = useDb((s) => s.putawayOrders)
  return useMemo(() => indexStaging(putawayOrders, sourceType), [putawayOrders, sourceType])
}

export function useOutboundInsight() {
  const tasks = useDb((s) => s.outboundPickTasks)
  const verifications = useDb((s) => s.outboundVerifications)
  return useMemo(() => indexOutbound(tasks, verifications), [tasks, verifications])
}

export function usePickWorkInsight() {
  const orders = useDb((s) => s.outboundOrders)
  const inventory = useDb((s) => s.inventory)
  const locations = useDb((s) => s.locations)
  return useMemo(() => indexPickWork(orders, inventory, locations), [orders, inventory, locations])
}

export function useStockOrigin() {
  const receipts = useDb((s) => s.receiptRecords)
  const inbounds = useDb((s) => s.inbounds)
  return useMemo(() => indexStockOrigin(receipts, inbounds), [receipts, inbounds])
}

export function useStagedSince() {
  const locations = useDb((s) => s.locations)
  const tasks = useDb((s) => s.outboundPickTasks)
  const orders = useDb((s) => s.outboundOrders)
  return useMemo(() => indexStagedSince(locations, tasks, orders), [locations, tasks, orders])
}

export function useContainerTracks() {
  const receiptRecords = useDb((s) => s.receiptRecords)
  const returnReceipts = useDb((s) => s.returnReceipts)
  const inventoryLogs = useDb((s) => s.inventoryLogs)
  const outboundVerifications = useDb((s) => s.outboundVerifications)
  const outboundOrders = useDb((s) => s.outboundOrders)
  return useMemo(
    () =>
      indexContainerTracks({ receiptRecords, returnReceipts, inventoryLogs, outboundVerifications, outboundOrders }),
    [receiptRecords, returnReceipts, inventoryLogs, outboundVerifications, outboundOrders],
  )
}

/** 国内仓和海外仓默认先看的列不一样；其余列在「列设置」里 */
export function useIsDomestic() {
  return useCurrentWarehouse().kind === 'DOMESTIC'
}
