import type { InboundOrder, InboundSupply, PutawayOrder, PutawaySourceType, ReceiptRecord } from '@/types/inbound'
import type { OutboundOrder, OutboundPickTask, OutboundType, OutboundVerification, PickLine } from '@/types/outbound'
import type { InventoryRecord, Location, SkuMaster } from '@/types/wms'
import { orderComposition, orderTotals, type OrderComposition } from './outbound-derive'

/**
 * 列表和详情里「从别处汇总来的」字段都在这里算：暂存库位、容器数、已拣未复核、重量体积、拣货人等。
 * 先按单号建一次索引再逐行取，避免每行各扫一遍全部单据。
 */

const unique = <T>(rows: (T | undefined | null | '')[]): T[] =>
  [...new Set(rows.filter((v) => v !== undefined && v !== null && v !== ''))] as T[]
const earliest = (rows: (string | undefined)[]) => unique<string>(rows).sort()[0]
const latest = (rows: (string | undefined)[]) => unique<string>(rows).sort().at(-1)
const groupBy = <T>(rows: T[], keyOf: (row: T) => string | undefined) => {
  const map = new Map<string, T[]>()
  rows.forEach((row) => {
    const key = keyOf(row)
    if (key === undefined) return
    const list = map.get(key)
    if (list) list.push(row)
    else map.set(key, [row])
  })
  return map
}

// ---------- 重量体积 ----------

export type SkuOf = (customerId: string, skuCode: string) => SkuMaster | undefined

export function indexSkus(skuMasters: SkuMaster[]): SkuOf {
  const map = new Map(skuMasters.map((m) => [`${m.customerId}|${m.code}`, m]))
  return (customerId, skuCode) => map.get(`${customerId}|${skuCode}`)
}

export interface GoodsMeasure {
  weightKg: number
  volumeM3: number
  /** 有商品没维护仓内规格，合计不完整 */
  partial: boolean
}

/** 按商品仓内规格估算毛重和体积；一件都算不出来时返回 undefined */
export function measureGoods(
  lines: { skuCode: string; qty: number }[],
  customerId: string,
  skuOf: SkuOf,
): GoodsMeasure | undefined {
  let weightKg = 0
  let volumeM3 = 0
  let known = 0
  let missing = 0
  lines.forEach(({ skuCode, qty }) => {
    if (qty <= 0) return
    const sku = skuOf(customerId, skuCode)
    if (!sku?.grossWeightKg || !sku.lengthCm || !sku.widthCm || !sku.heightCm) {
      missing += 1
      return
    }
    known += 1
    weightKg += sku.grossWeightKg * qty
    volumeM3 += (sku.lengthCm * sku.widthCm * sku.heightCm * qty) / 1_000_000
  })
  return known ? { weightKg, volumeM3, partial: missing > 0 } : undefined
}

// ---------- 收货暂存与上架 ----------

export interface StagingInsight {
  /** 收货暂存库位 */
  stagingCodes: string[]
  /** 收货用过的容器（含已经上架完的） */
  usedContainers: string[]
  /** 还没上架完的容器 */
  pendingContainers: string[]
  /** 还在收货暂存库位的件数（容器和散件都算） */
  stagingQty: number
  /** 其中没有容器号的散件 */
  bulkQty: number
  /** 暂存最久的一批从什么时候开始放 */
  oldestSince?: string
  /** 产品批号 */
  batchNos: string[]
}

/** 上架单还没提交的件数：保存未提交的落位仍在暂存库位 */
export function putawayStagingQty(order: PutawayOrder): number {
  if (order.status === 'COMPLETED') return 0
  const plan = order.planLines.reduce((n, l) => n + l.planQty, 0)
  const done = order.actualLines.filter((l) => l.submitted).reduce((n, l) => n + l.qty, 0)
  return Math.max(0, plan - done)
}

const EMPTY_STAGING: StagingInsight = {
  stagingCodes: [],
  usedContainers: [],
  pendingContainers: [],
  stagingQty: 0,
  bulkQty: 0,
  batchNos: [],
}

/** 入库单、退货单共用：按来源单号取收货暂存和上架情况 */
export function indexStaging(putawayOrders: PutawayOrder[], sourceType: PutawaySourceType) {
  const bySource = groupBy(
    putawayOrders.filter((p) => p.sourceType === sourceType),
    (p) => p.sourceNo,
  )
  return (sourceNo: string): StagingInsight => {
    const orders = bySource.get(sourceNo)
    if (!orders) return EMPTY_STAGING
    const open = orders.filter((p) => putawayStagingQty(p) > 0)
    return {
      stagingCodes: unique(orders.map((p) => p.stagingLocationCode)),
      usedContainers: unique(orders.map((p) => p.containerNo)),
      pendingContainers: unique(open.map((p) => p.containerNo)),
      stagingQty: open.reduce((n, p) => n + putawayStagingQty(p), 0),
      bulkQty: open.filter((p) => !p.containerNo).reduce((n, p) => n + putawayStagingQty(p), 0),
      oldestSince: earliest(open.map((p) => p.createdAt)),
      batchNos: unique(orders.flatMap((p) => p.planLines.map((l) => l.batchNo))),
    }
  }
}

/** 上架单推荐库位落在哪些库区 */
export function putawayZones(order: PutawayOrder, locations: Location[]): string[] {
  return unique(
    order.planLines.map(
      (l) =>
        locations.find((loc) => loc.warehouseCode === order.warehouseCode && loc.code === l.suggestedLocationCode)
          ?.zone,
    ),
  )
}

// ---------- 出库单 ----------

export interface OutboundInsight {
  /** 出库暂存库位：有货在暂存时才有 */
  stagingCodes: string[]
  /** 出库暂存件数：已拣、还没出库 */
  stagingQty: number
  stagedSince?: string
  pickedUnverified: number
  verifiedUnshipped: number
  packages: number
  boxes: number
  pallets: number
  /** 装车时要搬的件数：码在托上的箱随托走，不重复计 */
  loadUnits: number
  trackingNos: string[]
  /** 包裹实际称重合计；没称过为空 */
  actualWeightKg?: number
  taskNos: string[]
  waveNos: string[]
  pickers: string[]
  checkers: string[]
  pickedAt?: string
  verifiedAt?: string
}

export function indexOutbound(tasks: OutboundPickTask[], verifications: OutboundVerification[]) {
  type Row = { task: OutboundPickTask; assignment: OutboundPickTask['assignments'][number] }
  const picks = groupBy<Row>(
    tasks.flatMap((task) => task.assignments.map((assignment) => ({ task, assignment }))),
    (r) => r.assignment.orderNo,
  )
  const tasksByOrder = new Map<string, OutboundPickTask[]>()
  tasks.forEach((task) =>
    taskMembers(task).forEach((no) => tasksByOrder.set(no, [...(tasksByOrder.get(no) ?? []), task])),
  )
  const checks = groupBy(
    verifications.filter((v) => !v.deleted && v.lines.some((l) => l.effectiveQty > 0)),
    (v) => v.orderNo,
  )
  return (order: OutboundOrder): OutboundInsight => {
    const done = order.status === 'SHIPPED' || order.status === 'CANCELLED'
    const rows = picks.get(order.no) ?? []
    const active = done ? [] : rows.filter((r) => r.assignment.activeQty > 0)
    const packs = checks.get(order.no) ?? []
    const related = tasksByOrder.get(order.no) ?? []
    const nos = (type: OutboundVerification['containerType']) =>
      unique(packs.filter((v) => v.containerType === type).map((v) => v.containerNo))
    const pallets = unique([...nos('PALLET'), ...packs.map((v) => v.parentContainerNo)])
    const totals = orderTotals(order)
    const weights = packs.map((v) => v.weightKg).filter((w): w is number => w !== undefined)
    return {
      stagingCodes: unique(active.map((r) => r.task.stagingCode)),
      stagingQty: active.reduce((n, r) => n + r.assignment.activeQty, 0),
      stagedSince: earliest(active.map((r) => r.assignment.at)),
      pickedUnverified: done ? 0 : Math.max(0, totals.picked - totals.verified),
      verifiedUnshipped: done ? 0 : totals.verified,
      packages: nos('PACKAGE').length,
      boxes: nos('BOX').length,
      pallets: pallets.length,
      loadUnits: unique([...packs.filter((v) => !v.parentContainerNo).map((v) => v.containerNo), ...pallets]).length,
      trackingNos: unique(packs.map((v) => v.trackingNo)),
      actualWeightKg: weights.length ? weights.reduce((n, w) => n + w, 0) : undefined,
      taskNos: unique(related.map((t) => t.no)),
      waveNos: unique(related.map((t) => t.waveNo)),
      pickers: unique(rows.map((r) => r.assignment.operator)),
      checkers: unique(packs.map((v) => v.operator)),
      pickedAt: latest(rows.map((r) => r.assignment.at)),
      verifiedAt: latest(packs.map((v) => v.at)),
    }
  }
}

// ---------- 拣货任务与波次 ----------

/** 任务涉及的出库单：按单任务是本单，波次任务取各行分到的单 */
export function taskMembers(task: OutboundPickTask): string[] {
  return unique([
    task.orderNo,
    ...task.lines.flatMap((l) => l.shares.map((s) => s.orderNo)),
    ...task.assignments.map((a) => a.orderNo),
  ])
}

/** 整容器拣：计划量等于该容器在库的全部数量；已拣走的按计划量判断 */
export type PickUnit = 'WHOLE' | 'SPLIT' | 'MIXED' | 'BULK'

export interface PickWorkInsight {
  types: OutboundType[]
  compositions: OrderComposition[]
  channelCodes: string[]
  buyers: string[]
  appointmentAt?: string
  platforms: string[]
  skuKinds: number
  /** 只有一种商品时给出编码，列表直接显示 */
  skuCodes: string[]
  plannedQty: number
  locationCodes: string[]
  zones: string[]
  /** 从哪些容器里拣 */
  containerNos: string[]
  pickUnit: PickUnit
  stagingCodes: string[]
  pickers: string[]
  startedAt?: string
  completedAt?: string
}

/** 拣货行对应库存还剩多少；拣完的库存行已经减掉，要把已拣量加回去才能判断是不是整容器 */
function isWholeContainer(line: PickLine, stock: Map<string, InventoryRecord[]>) {
  if (!line.containerId) return false
  const left = (stock.get(line.containerId) ?? []).reduce((n, r) => n + r.onHandQty, 0)
  return left + line.pickedQty === line.plannedQty
}

export function indexPickWork(
  orders: OutboundOrder[],
  inventory: InventoryRecord[],
  locations: Location[],
): (tasks: OutboundPickTask[], memberNos?: string[]) => PickWorkInsight {
  const orderOf = new Map(orders.map((o) => [o.no, o]))
  const stock = groupBy(
    inventory.filter((r) => r.containerId && r.onHandQty > 0),
    (r) => r.containerId,
  )
  const zoneOf = new Map(locations.map((l) => [`${l.warehouseCode}|${l.code}`, l.zone]))
  return (tasks, memberNos) => {
    const members = (memberNos ?? unique(tasks.flatMap(taskMembers)))
      .map((no) => orderOf.get(no))
      .filter((o): o is OutboundOrder => Boolean(o))
    const lines = tasks.flatMap((t) => t.lines)
    const contained = lines.filter((l) => l.containerId)
    const whole = contained.filter((l) => isWholeContainer(l, stock))
    const assignments = tasks.flatMap((t) => t.assignments)
    return {
      types: unique(members.map((o) => o.type)),
      compositions: unique(members.map(orderComposition)),
      channelCodes: unique(members.map((o) => o.channelCode)),
      buyers: unique(members.map((o) => o.trade?.buyerName)),
      platforms: unique(members.map((o) => o.platform)),
      appointmentAt: earliest(members.map((o) => o.trade?.appointmentAt ?? o.headHaul?.loadingAt)),
      skuKinds: new Set(lines.map((l) => l.skuCode)).size,
      skuCodes: unique(lines.map((l) => l.skuCode)),
      plannedQty: lines.reduce((n, l) => n + l.plannedQty, 0),
      locationCodes: unique(lines.map((l) => l.locationCode)),
      zones: unique(lines.map((l) => zoneOf.get(`${tasks[0]?.warehouseCode}|${l.locationCode}`))),
      containerNos: unique(contained.map((l) => l.containerId!.split('::').at(-1))),
      pickUnit:
        contained.length === 0
          ? 'BULK'
          : whole.length === lines.length
            ? 'WHOLE'
            : whole.length === 0 && contained.length === lines.length
              ? 'SPLIT'
              : 'MIXED',
      stagingCodes: unique(tasks.map((t) => t.stagingCode)),
      pickers: unique(assignments.map((a) => a.operator)),
      startedAt: earliest(assignments.map((a) => a.at)),
      completedAt: tasks.every((t) => t.completedAt) ? latest(tasks.map((t) => t.completedAt)) : undefined,
    }
  }
}

// ---------- 库存追溯 ----------

export interface StockOrigin {
  inboundNo: string
  receiptNo: string
  receivedAt: string
  supply?: InboundSupply
}

/** 库存行按 WMS 批次号反查是哪张入库单、哪个供应商、哪张采购订单来的 */
export function indexStockOrigin(receipts: ReceiptRecord[], inbounds: InboundOrder[]) {
  const orderOf = new Map(inbounds.map((o) => [o.inboundNo, o]))
  const map = new Map<string, StockOrigin>()
  receipts.forEach((r) =>
    r.lines.forEach((l) => {
      if (l.wmsBatchNo)
        map.set(l.wmsBatchNo, {
          inboundNo: r.inboundNo,
          receiptNo: r.receiptNo,
          receivedAt: r.receivedAt,
          supply: orderOf.get(r.inboundNo)?.supply,
        })
    }),
  )
  return (wmsBatchNo?: string) => (wmsBatchNo ? map.get(wmsBatchNo) : undefined)
}

/**
 * 库存行从什么时候开始放在暂存库位；不在暂存库位的返回 undefined。
 * 收货暂存按收货时间；出库暂存按拣货确认时间，不能用首次入库时间，否则一拣出来就显示放了几个月。
 */
export function indexStagedSince(locations: Location[], tasks: OutboundPickTask[], orders: OutboundOrder[]) {
  // 已经出库的货不在暂存位了，它的拣货时间不能算到留下的货头上
  const gone = new Set(orders.filter((o) => o.status === 'SHIPPED').map((o) => o.no))
  const typeOf = new Map(locations.map((l) => [`${l.warehouseCode}|${l.code}`, l]))
  const pickedAt = new Map<string, string>()
  tasks.forEach((t) =>
    t.assignments.forEach((a) => {
      if (a.activeQty <= 0 || gone.has(a.orderNo)) return
      const prev = pickedAt.get(a.stagingInventoryId)
      if (!prev || a.at < prev) pickedAt.set(a.stagingInventoryId, a.at)
    }),
  )
  return (row: InventoryRecord): string | undefined => {
    if (typeOf.get(`${row.warehouseCode}|${row.locationCode}`)?.type !== 'STAGING') return undefined
    return pickedAt.get(row.id) ?? row.firstInboundAt
  }
}
