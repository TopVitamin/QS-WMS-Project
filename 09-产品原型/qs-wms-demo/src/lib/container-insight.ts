import { containerIdOf } from '@/lib/container-id'
import type { SeedData } from '@/mock/seed'
import type { ContainerMaster } from '@/types/wms'

/** 容器的环节、来源和流转轨迹：都从收货、上架、移库、拣货、复核记录推出来，不另存一份 */

export type ContainerStep =
  'IDLE' | 'RECEIVING' | 'STAGING_IN' | 'IN_STOCK' | 'STAGING_OUT' | 'SHIPPED' | 'RELEASED' | 'DISABLED'

export type ContainerTrackType =
  'CREATED' | 'RECEIVED' | 'RETURN_RECEIVED' | 'PUTAWAY' | 'MOVED' | 'PICKED' | 'PACKED' | 'SHIPPED'

export interface ContainerTrackEvent {
  type: ContainerTrackType
  at: string
  operator?: string
  /** 单据号：入库单、退货单、上架单、移库作业、拣货任务、出库单 */
  refNo?: string
  locationCode?: string
  qty?: number
}

type TrackState = Pick<
  SeedData,
  'receiptRecords' | 'returnReceipts' | 'inventoryLogs' | 'outboundVerifications' | 'outboundOrders'
>

/** 同一张单、同一时刻、同一库位的多行商品合成一条 */
function add(map: Map<string, ContainerTrackEvent[]>, id: string | undefined, event: ContainerTrackEvent) {
  if (!id) return
  const list = map.get(id) ?? []
  const same = list.find(
    (e) =>
      e.type === event.type && e.at === event.at && e.refNo === event.refNo && e.locationCode === event.locationCode,
  )
  if (same) same.qty = (same.qty ?? 0) + (event.qty ?? 0)
  else list.push({ ...event })
  map.set(id, list)
}

const LOG_EVENT = { PUTAWAY: 'PUTAWAY', MOVE: 'MOVED' } as const

export function indexContainerTracks(s: TrackState) {
  const map = new Map<string, ContainerTrackEvent[]>()
  s.receiptRecords.forEach((r) =>
    r.lines.forEach((l) =>
      add(map, containerIdOf(r.warehouseCode, l.containerNo), {
        type: 'RECEIVED',
        at: r.receivedAt,
        operator: r.operator,
        refNo: r.inboundNo,
        locationCode: r.stagingLocationCode,
        qty: l.goodQty + l.defectQty,
      }),
    ),
  )
  s.returnReceipts.forEach((r) =>
    r.lines.forEach((l) =>
      add(map, containerIdOf(r.warehouseCode, l.containerNo), {
        type: 'RETURN_RECEIVED',
        at: r.receivedAt,
        operator: r.operator,
        refNo: r.returnNo,
        locationCode: r.stagingLocationCode,
        qty: l.goodQty + l.defectQty,
      }),
    ),
  )
  s.inventoryLogs.forEach((l) => {
    if (!l.containerId) return
    if ((l.type === 'PUTAWAY' || l.type === 'MOVE') && l.qtyChange > 0)
      add(map, l.containerId, {
        type: LOG_EVENT[l.type],
        at: l.createdAt,
        operator: l.operator,
        refNo: l.jobNo ?? l.refNo,
        locationCode: l.locationCode,
        qty: l.qtyChange,
      })
    if (l.type === 'PICK' && l.qtyChange < 0)
      add(map, l.containerId, {
        type: 'PICKED',
        at: l.createdAt,
        operator: l.operator,
        refNo: l.jobNo ?? l.refNo,
        locationCode: l.locationCode,
        qty: -l.qtyChange,
      })
  })
  const orderOf = new Map(s.outboundOrders.map((o) => [o.no, o]))
  s.outboundVerifications.forEach((v) => {
    const order = orderOf.get(v.orderNo)
    if (v.deleted || !order) return
    const qty = v.lines.reduce((n, l) => n + l.effectiveQty, 0)
    ;[v.containerNo, v.parentContainerNo].forEach((no) => {
      const id = containerIdOf(order.warehouseCode, no)
      add(map, id, { type: 'PACKED', at: v.at, operator: v.operator, refNo: order.no, qty })
      if (order.status === 'SHIPPED' && order.shippedAt)
        add(map, id, { type: 'SHIPPED', at: order.shippedAt, refNo: order.no, qty })
    })
  })
  return (container: ContainerMaster): ContainerTrackEvent[] =>
    [
      { type: 'CREATED' as const, at: container.createdAt, operator: container.createdBy },
      ...(map.get(containerIdOf(container.warehouseCode, container.containerNo) ?? '') ?? []),
    ].sort((a, b) => b.at.localeCompare(a.at))
}

const SOURCE_EVENTS: ContainerTrackType[] = ['RECEIVED', 'RETURN_RECEIVED', 'PACKED']

/** 最近一次装货来自哪张单：收货、退货收货或复核 */
export const containerSourceEvent = (track: ContainerTrackEvent[]) => track.find((e) => SOURCE_EVENTS.includes(e.type))

/** 在当前位置待了多久：从最近一次收入、上架、移库或装箱算起；已离仓、已释放和空闲的不算 */
export function containerStaySince(container: ContainerMaster, track: ContainerTrackEvent[]): string | undefined {
  if (!['RECEIVING', 'PUTAWAYING', 'IN_STOCK', 'OUTBOUND'].includes(container.status)) return undefined
  return track.find((e) => ['RECEIVED', 'RETURN_RECEIVED', 'PUTAWAY', 'MOVED', 'PACKED'].includes(e.type))?.at
}

export function containerStep(container: ContainerMaster, contentQty: number): ContainerStep {
  switch (container.status) {
    case 'RECEIVING':
      return contentQty > 0 ? 'STAGING_IN' : 'RECEIVING'
    case 'PUTAWAYING':
      return 'STAGING_IN'
    case 'OUTBOUND':
      return 'STAGING_OUT'
    default:
      return container.status
  }
}

/**
 * 容器现在在哪：整容器落位的取档案库位；还在收货暂存的取内容所在库位；
 * 已装箱待发的取仓库的出库暂存库位。拆散、发走或空闲的没有位置。
 */
export function containerLocations(
  container: ContainerMaster,
  contents: { locationCode?: string }[],
  outboundStaging?: string,
): string[] {
  if (container.currentLocationCode) return [container.currentLocationCode]
  if (container.status === 'OUTBOUND') return outboundStaging ? [outboundStaging] : []
  if (!['RECEIVING', 'PUTAWAYING', 'IN_STOCK'].includes(container.status)) return []
  return [...new Set(contents.flatMap((c) => (c.locationCode ? [c.locationCode] : [])))]
}

export const childContainers = (container: ContainerMaster, containers: ContainerMaster[]) =>
  containers.filter(
    (c) =>
      c.warehouseCode === container.warehouseCode &&
      c.parentContainerNo?.trim().toUpperCase() === container.containerNo.trim().toUpperCase(),
  )
