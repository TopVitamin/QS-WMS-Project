import { nowIso } from '@/lib/clock'
import { warehouseSerialStocks, serialStockId, updateSerialStocks } from '@/lib/serial-stock'
import { lineUnreceivedQty, recomputeInboundOrder, stagingLocationCode } from '@/lib/inbound-derive'
import { countingStocktake, inboundExpiryIssue, warehouseLocalDate } from '@/lib/inventory-derive'
import { balanceLog } from '@/lib/inventory-ledger'
import { isNewSku } from '@/lib/new-sku'
import { nextDocNo } from '@/lib/doc-no'
import { containerIdOf } from '@/lib/container-id'
import { completeExpiryDatePair } from '@/lib/expiry-date'
import {
  putawayContainerTypeOf,
  recommendLocationsForPutawayPlanLines,
  type PutawayRuleEngineContext,
} from '@/lib/putaway-rule-engine'
import {
  canReceiveAnotherBatch,
  findContainer,
  receiptContainerIssue,
  settleReceivedContainers,
} from './container-actions'
import type {
  ContainerReceiptLineInput,
  InboundException,
  PutawayOrder,
  PutawayPlanLine,
  ReceiptContainerInput,
  ReceiptRecord,
  ReceiptRecordLine,
} from '@/types/inbound'
import type { InboundOrder, InventoryLog, InventoryRecord } from '@/types/wms'
import type { SeedData } from './seed'

type ActionResult = { ok: true } | { ok: false; errorKey: string; params?: Record<string, string | number> }

function uid(prefix: string) {
  return `${prefix}-${Date.now().toString(36)}-${Math.random().toString(36).slice(2, 7)}`
}

const sum = (lines: ReceiptRecordLine[], pick: (l: ReceiptRecordLine) => number) =>
  lines.reduce((total, l) => total + pick(l), 0)

const normalizeNo = (value?: string) => value?.trim().toUpperCase() ?? ''

const round = (value: number, digits = 3) => Number(value.toFixed(digits))

/** 容器维护了容量时，收货按件数/毛重/体积硬校验；未维护的维度不限制 */
function containerCapacityIssue(
  state: SeedData,
  customerId: string,
  warehouseCode: string,
  containerNo: string,
  lines: ContainerReceiptLineInput[],
): { errorKey: string; params: Record<string, string | number> } | undefined {
  const container = findContainer(state.containers ?? [], warehouseCode, containerNo)
  if (!container) return undefined
  if (container.maxPieces == null && container.maxWeightKg == null && container.maxVolumeM3 == null) return undefined

  let pieces = 0
  let weightKg = 0
  let volumeM3 = 0
  const addSkuQty = (skuCode: string, qty: number) => {
    const master = state.skuMasters.find(
      (candidate) => candidate.customerId === customerId && candidate.code === skuCode,
    )
    pieces += qty
    weightKg += qty * (master?.grossWeightKg ?? 0)
    volumeM3 += qty * (((master?.lengthCm ?? 0) * (master?.widthCm ?? 0) * (master?.heightCm ?? 0)) / 1_000_000)
  }
  /** 同一容器继续收新批次时，已有暂存数量也占容量 */
  state.inventory
    .filter((row) => row.containerId === containerIdOf(warehouseCode, containerNo) && row.onHandQty > 0)
    .forEach((row) => addSkuQty(row.skuCode, row.onHandQty))
  for (const line of lines) {
    /** 拒收的货不进容器，不占容量 */
    addSkuQty(line.skuCode, line.goodQty + line.defectQty)
  }

  const exceeded: string[] = []
  if (container.maxPieces != null && pieces > container.maxPieces)
    exceeded.push(`${pieces} > ${container.maxPieces} pcs`)
  if (container.maxWeightKg != null && weightKg > container.maxWeightKg)
    exceeded.push(`${round(weightKg)} > ${container.maxWeightKg} kg`)
  if (container.maxVolumeM3 != null && volumeM3 > container.maxVolumeM3)
    exceeded.push(`${round(volumeM3)} > ${container.maxVolumeM3} m³`)
  if (exceeded.length === 0) return undefined
  return {
    errorKey: 'inbound.receive.containerOverCapacity',
    params: { no: containerNo, detail: exceeded.join(', ') },
  }
}

function applyRuleRecommendations(
  order: PutawayOrder,
  planLines: PutawayPlanLine[],
  input: {
    docType: 'NORMAL_INBOUND' | 'TRANSFER_INBOUND'
    engineContext: PutawayRuleEngineContext
  },
): PutawayPlanLine[] {
  const results = recommendLocationsForPutawayPlanLines(
    {
      warehouseCode: order.warehouseCode,
      customerId: order.customerId,
      docType: input.docType,
      containerType: putawayContainerTypeOf(order, input.engineContext.containers),
      lines: planLines.map((line) => ({
        lineKey: String(line.lineNo),
        skuCode: line.skuCode,
        qualityType: order.qualityType,
        batchNo: line.batchNo,
      })),
    },
    input.engineContext,
  )
  const byKey = new Map(results.map((result) => [result.lineKey, result]))
  return planLines.map((line) => {
    const result = byKey.get(String(line.lineNo))
    if (!result) return line
    return {
      ...line,
      suggestedLocationCode: result.locationCode,
      matchedRuleCode: result.ruleCode,
      matchedRuleLineId: result.ruleLineId,
      matchedRuleSummary:
        result.ruleCode && result.ruleLineId ? `${result.ruleCode} · ${result.ruleLineId}` : undefined,
    }
  })
}

function appendPutawayPlan(
  orders: PutawayOrder[],
  input: {
    inboundNo: string
    warehouseCode: string
    customerId: string
    receiptNo: string
    stagingLocationCode: string
    containerNo?: string
    containerId?: string
    qualityType: 'GOOD' | 'DEFECTIVE'
    skuCode: string
    qty: number
    receiptLineNo: number
    wmsBatchNo?: string
    batchNo?: string
    productionDate?: string
    expiryDate?: string
    docType: 'NORMAL_INBOUND' | 'TRANSFER_INBOUND'
    engineContext: PutawayRuleEngineContext
    ts: string
  },
): PutawayOrder[] {
  if (input.qty <= 0) return orders
  /** 按「容器 × 品质」拆单；无容器收货按「本次收货记录 × 品质」合并（宏观架构 2.1.1） */
  const idx = orders.findIndex(
    (p) =>
      p.sourceType === 'INBOUND' &&
      p.sourceNo === input.inboundNo &&
      p.qualityType === input.qualityType &&
      (p.containerNo ?? '') === (input.containerNo ?? '') &&
      p.receiptNo === input.receiptNo &&
      p.status !== 'COMPLETED',
  )
  const planLine: Omit<PutawayPlanLine, 'lineNo'> = {
    skuCode: input.skuCode,
    planQty: input.qty,
    receiptLineNo: input.receiptLineNo,
    wmsBatchNo: input.wmsBatchNo,
    batchNo: input.batchNo,
    productionDate: input.productionDate,
    expiryDate: input.expiryDate,
  }
  if (idx >= 0) {
    const po = orders[idx]
    const planLines = [...po.planLines]
    /** 同SKU不同批次各占一行，不能按商品合并 */
    const lineIdx = planLines.findIndex(
      (l) =>
        l.skuCode === input.skuCode &&
        (l.wmsBatchNo ?? '') === (input.wmsBatchNo ?? '') &&
        (l.batchNo ?? '') === (input.batchNo ?? '') &&
        (l.productionDate ?? '') === (input.productionDate ?? '') &&
        (l.expiryDate ?? '') === (input.expiryDate ?? ''),
    )
    if (lineIdx >= 0) {
      planLines[lineIdx] = { ...planLines[lineIdx], planQty: planLines[lineIdx].planQty + input.qty }
    } else {
      planLines.push({ ...planLine, lineNo: planLines.length + 1 })
    }
    const next = [...orders]
    next[idx] = {
      ...po,
      planLines: applyRuleRecommendations(po, planLines, input),
      receiptNo: input.receiptNo,
    }
    return next
  }
  const created: PutawayOrder = {
    putawayNo: nextDocNo(
      'PA',
      orders.map((o) => o.putawayNo),
      input.ts,
    ),
    sourceType: 'INBOUND',
    sourceNo: input.inboundNo,
    warehouseCode: input.warehouseCode,
    customerId: input.customerId,
    receiptNo: input.receiptNo,
    stagingLocationCode: input.stagingLocationCode,
    containerNo: input.containerNo,
    containerId: input.containerId,
    qualityType: input.qualityType,
    status: 'PENDING',
    planLines: [{ ...planLine, lineNo: 1 }],
    actualLines: [],
    createdAt: input.ts,
  }
  created.planLines = applyRuleRecommendations(created, created.planLines, input)
  return [...orders, created]
}

/**
 * 收货提交（两端共用，主 PRD R03/R04/R15/R16）：一次提交可含 1～N 个容器（无容器收货至多一组），
 * 生成**一条**收货记录，明细按「容器 × SKU」成行；拒收行生成入库异常；按「容器 × 品质」生成上架单。
 */
export function applyReceipt(
  state: SeedData,
  input: { inboundNo: string; containers: ReceiptContainerInput[]; operator: string },
  /** 业务发生时间；页面不传，演示种子按固定时间回放时传入 */
  ts = nowIso(),
): ActionResult & { patch?: Partial<SeedData> } {
  const { inboundNo, operator } = input

  const order = state.inbounds.find((o) => o.inboundNo === inboundNo)
  if (!order) return { ok: false, errorKey: 'error.inboundNotFound' }
  if (order.status === 'CANCELLED') return { ok: false, errorKey: 'inbound.receive.cancelled' }
  if (order.receiptCloseFlag === 'CONFIRMED') return { ok: false, errorKey: 'inbound.receiptCloseStale' }

  const containers = input.containers
    .map((c) => ({
      containerNo: c.bulkPiece ? undefined : c.containerNo?.trim() || undefined,
      bulkPiece: Boolean(c.bulkPiece),
      lines: c.lines.map((line) => ({ ...line })),
    }))
    .filter((c) => c.lines.length > 0)
  if (containers.length === 0) return { ok: false, errorKey: 'inbound.receive.emptySubmit' }

  const seen = new Set<string>()
  for (const c of containers) {
    if (!c.bulkPiece && !c.containerNo) return { ok: false, errorKey: 'inbound.receive.containerRequired' }
    const key = c.containerNo?.toUpperCase() ?? '__BULK__'
    if (seen.has(key)) return { ok: false, errorKey: 'inbound.receive.containerDuplicated' }
    seen.add(key)
    if (c.containerNo) {
      const allowPutawaying = canReceiveAnotherBatch(state, {
        warehouseCode: order.warehouseCode,
        containerNo: c.containerNo,
        inboundNo,
      })
      const issue = receiptContainerIssue(
        state.containers ?? [],
        order.warehouseCode,
        order.customerId,
        c.containerNo,
        {
          allowPutawaying,
        },
      )
      if (issue) return { ok: false, errorKey: issue }
      const capacity = containerCapacityIssue(state, order.customerId, order.warehouseCode, c.containerNo, c.lines)
      if (capacity) return { ok: false, ...capacity }
    }
  }

  /** R04：同一 SKU 历史实收＋拒收，加本次各容器合计，不得超过预计；新品未维护阻断整次提交 */
  const activityBySku = new Map<string, number>()
  const today = warehouseLocalDate(
    state.warehouses.find((w) => w.code === order.warehouseCode)?.timezone ?? 'UTC',
    new Date(ts),
  )
  const existingSerials = new Set(
    warehouseSerialStocks(state)
      .filter((r) => r.status === 'IN_STOCK')
      .map(serialStockId),
  )
  const submittedSerials = new Set<string>()
  const submittedLineKeys = new Set<string>()
  for (const c of containers) {
    for (const line of c.lines) {
      if (countingStocktake(state.inventoryCounts, order.warehouseCode, order.customerId, line.skuCode))
        return { ok: false, errorKey: 'outbound.error.countFrozen' }
      if (!order.items.some((i) => i.skuCode === line.skuCode)) return { ok: false, errorKey: 'error.skuNotInOrder' }
      if (isNewSku(state.newSkuRecords ?? [], order.customerId, line.skuCode)) {
        return { ok: false, errorKey: 'inbound.receive.newSkuBlocked', params: { skuCode: line.skuCode } }
      }
      const rejectedQty = line.rejectedQty ?? 0
      if ([line.goodQty, line.defectQty, rejectedQty].some((n) => !Number.isInteger(n) || n < 0)) {
        return { ok: false, errorKey: 'error.qtyInvalid' }
      }
      const activity = line.goodQty + line.defectQty + rejectedQty
      if (activity <= 0) return { ok: false, errorKey: 'error.qtyInvalid' }
      if (rejectedQty > 0 && !line.rejectReason) return { ok: false, errorKey: 'inbound.receive.rejectReasonRequired' }

      const master = state.skuMasters.find((m) => m.customerId === order.customerId && m.code === line.skuCode)
      /** 只拒收的行不进库存，不采集批次与效期（收到的批次身份只认良品、不良品） */
      const rejectOnly = line.goodQty + line.defectQty === 0
      if (rejectOnly) {
        line.batchNo = undefined
        line.productionDate = undefined
        line.expiryDate = undefined
      }
      if (!rejectOnly && master?.batchEnabled && !line.batchNo?.trim())
        return { ok: false, errorKey: 'inbound.receive.batchRequired' }
      if (!rejectOnly && master?.expiryEnabled) {
        const dates = completeExpiryDatePair(line, master.shelfLifeDays)
        if (!dates) return { ok: false, errorKey: 'inbound.receive.expiryDateOrProductionRequired' }
        if (dates.productionDate! > dates.expiryDate!)
          return { ok: false, errorKey: 'inbound.receive.dateOrderInvalid' }
        line.productionDate = dates.productionDate
        line.expiryDate = dates.expiryDate
        /** 效期准入：良品、不良品都不能收，只能改记拒收 */
        const admission = inboundExpiryIssue(line.expiryDate, master, today)
        if (admission) {
          return {
            ok: false,
            errorKey: 'inbound.receive.expiryBelowInboundDays',
            params: { sku: line.skuCode, ...admission },
          }
        }
      }
      /**
       * 同一容器可以继续收不同批次，但同一批次不能重复提交。
       * 非批次商品的批次/效期都为空，等价于同一容器同一 SKU 不能重复收货。
       */
      if (c.containerNo && !rejectOnly) {
        const lineKey = [
          normalizeNo(c.containerNo),
          line.skuCode,
          line.batchNo?.trim() ?? '',
          ...(master?.batchEnabled ? [] : [line.productionDate ?? '', line.expiryDate ?? '']),
        ].join('::')
        if (submittedLineKeys.has(lineKey)) {
          return {
            ok: false,
            errorKey: 'inbound.receive.containerBatchReceived',
            params: { no: c.containerNo, sku: line.skuCode, batch: line.batchNo?.trim() || '-' },
          }
        }
        submittedLineKeys.add(lineKey)
        const duplicate = (state.receiptRecords ?? []).some(
          (record) =>
            record.inboundNo === inboundNo &&
            record.lines.some(
              (received) =>
                normalizeNo(received.containerNo) === normalizeNo(c.containerNo) &&
                received.skuCode === line.skuCode &&
                (received.batchNo?.trim() ?? '') === (line.batchNo?.trim() ?? '') &&
                (master?.batchEnabled ||
                  ((received.productionDate ?? '') === (line.productionDate ?? '') &&
                    (received.expiryDate ?? '') === (line.expiryDate ?? ''))),
            ),
        )
        if (duplicate) {
          return {
            ok: false,
            errorKey: 'inbound.receive.containerBatchReceived',
            params: { no: c.containerNo, sku: line.skuCode, batch: line.batchNo?.trim() || '-' },
          }
        }
      }
      const goodSerials = (line.goodSerialNos ?? []).map((sn) => sn.trim().toUpperCase()).filter(Boolean)
      const defectSerials = (line.defectSerialNos ?? []).map((sn) => sn.trim().toUpperCase()).filter(Boolean)
      if (master?.snEnabled) {
        if (goodSerials.length !== line.goodQty || defectSerials.length !== line.defectQty) {
          return { ok: false, errorKey: 'inbound.receive.serialCount' }
        }
        for (const sn of [...goodSerials, ...defectSerials]) {
          if (
            existingSerials.has(serialStockId({ customerId: order.customerId, skuCode: line.skuCode, serialNo: sn })) ||
            submittedSerials.has(`${line.skuCode}::${sn}`)
          ) {
            return { ok: false, errorKey: 'inbound.receive.serialDuplicated', params: { serialNo: sn } }
          }
          submittedSerials.add(`${line.skuCode}::${sn}`)
        }
      }
      activityBySku.set(line.skuCode, (activityBySku.get(line.skuCode) ?? 0) + activity)
    }
  }
  for (const [skuCode, activity] of activityBySku) {
    const item = order.items.find((i) => i.skuCode === skuCode)!
    if (activity > lineUnreceivedQty(item)) return { ok: false, errorKey: 'inbound.receive.overRemain' }
  }

  const receivingStaging = state.warehouseMasters.find((w) => w.code === order.warehouseCode)?.receivingStagingLocation
  const stagingCode = stagingLocationCode(state.locations, order.warehouseCode, receivingStaging)
  const receiptNo = nextDocNo(
    'RC',
    (state.receiptRecords ?? []).map((r) => r.receiptNo),
    ts,
  )
  /** WMS批次号按收货明细行生成，用于内部追溯；产品批号仍是现场采集的外部值 */
  const usedWmsBatchNos = (state.receiptRecords ?? [])
    .flatMap((r) => r.lines.map((line) => line.wmsBatchNo))
    .filter((no): no is string => Boolean(no))
  const receiptLines: ReceiptRecordLine[] = containers
    .flatMap((c) => c.lines.map((line) => ({ line, containerNo: c.containerNo })))
    .map(({ line, containerNo }, i) => {
      const rejectedQty = line.rejectedQty ?? 0
      const wmsBatchNo = nextDocNo('WB', usedWmsBatchNos, ts)
      usedWmsBatchNos.push(wmsBatchNo)
      return {
        lineNo: i + 1,
        skuCode: line.skuCode,
        containerNo,
        containerId: containerIdOf(order.warehouseCode, containerNo),
        receivedQty: line.goodQty + line.defectQty,
        rejectedQty,
        goodQty: line.goodQty,
        defectQty: line.defectQty,
        rejectReason: rejectedQty > 0 ? line.rejectReason : undefined,
        wmsBatchNo,
        batchNo: line.batchNo?.trim() || undefined,
        productionDate: line.productionDate,
        expiryDate: line.expiryDate,
        goodSerialNos: line.goodSerialNos?.map((sn) => sn.trim().toUpperCase()).filter(Boolean),
        defectSerialNos: line.defectSerialNos?.map((sn) => sn.trim().toUpperCase()).filter(Boolean),
      }
    })

  const receipt: ReceiptRecord = {
    receiptNo,
    inboundNo,
    warehouseCode: order.warehouseCode,
    customerId: order.customerId,
    containerNo: containers.length === 1 ? containers[0].containerNo : undefined,
    stagingLocationCode: stagingCode,
    operator,
    receivedAt: ts,
    lines: receiptLines,
  }

  /** R11：拒收数量大于 0 的收货明细行各生成一条拒收类入库异常 */
  const exceptions: InboundException[] = []
  receiptLines
    .filter((line) => line.rejectedQty > 0)
    .forEach((line) => {
      exceptions.push({
        exceptionNo: nextDocNo(
          'EX',
          [...(state.inboundExceptions ?? []), ...exceptions].map((e) => e.exceptionNo),
          ts,
        ),
        inboundNo,
        type: 'REJECT',
        skuCode: line.skuCode,
        qty: line.rejectedQty,
        reason: line.rejectReason,
        receiptNo,
        createdAt: ts,
      })
    })

  let updatedOrder: InboundOrder = {
    ...order,
    firstArrivalAt: order.firstArrivalAt ?? ts,
    updatedAt: ts,
    items: order.items.map((item) => {
      const hits = receiptLines.filter((l) => l.skuCode === item.skuCode)
      if (hits.length === 0) return item
      return {
        ...item,
        receivedQty: item.receivedQty + sum(hits, (l) => l.receivedQty),
        rejectedQty: item.rejectedQty + sum(hits, (l) => l.rejectedQty),
        goodQty: item.goodQty + sum(hits, (l) => l.goodQty),
        defectQty: item.defectQty + sum(hits, (l) => l.defectQty),
      }
    }),
  }
  updatedOrder = recomputeInboundOrder(updatedOrder)

  let putawayOrders: PutawayOrder[] = state.putawayOrders ?? []
  const inventory = [...state.inventory]
  const inventoryLogs: InventoryLog[] = [...state.inventoryLogs]
  /** 先建档/更新本批容器，规则按容器类型筛选时才能读到本次新扫入的档案 */
  const nextContainers = settleReceivedContainers(state.containers ?? [], {
    warehouseCode: order.warehouseCode,
    customerId: order.customerId,
    groups: containers,
    operator,
    at: ts,
  })
  const docType = order.bizType === 'TRANSFER' ? ('TRANSFER_INBOUND' as const) : ('NORMAL_INBOUND' as const)

  /** 收货确认按品质记入收货暂存库位，返回变化后的库存明细行，用来写流水 */
  const upsertStagingStock = (
    skuCode: string,
    qualityType: 'GOOD' | 'DEFECTIVE',
    qty: number,
    batchNo?: string,
    productionDate?: string,
    expiryDate?: string,
    serialNos?: string[],
    containerId?: string,
    wmsBatchNo?: string,
  ): InventoryRecord | undefined => {
    if (qty <= 0) return undefined
    const locked = qualityType === 'DEFECTIVE' ? qty : 0
    const idx = inventory.findIndex(
      (r) =>
        r.warehouseCode === order.warehouseCode &&
        r.locationCode === stagingCode &&
        r.skuCode === skuCode &&
        r.customerId === order.customerId &&
        (r.containerId ?? '') === (containerId ?? '') &&
        r.qualityType === qualityType &&
        r.wmsBatchNo === wmsBatchNo &&
        r.batchNo === batchNo &&
        r.productionDate === productionDate &&
        r.expiryDate === expiryDate,
    )
    if (idx >= 0) {
      inventory[idx] = {
        ...inventory[idx],
        onHandQty: inventory[idx].onHandQty + qty,
        lockedQty: inventory[idx].lockedQty + locked,
        ...(serialNos?.length ? { serialNos: [...(inventory[idx].serialNos ?? []), ...serialNos] } : {}),
      }
      return inventory[idx]
    }
    inventory.push({
      id: uid('INV'),
      warehouseCode: order.warehouseCode,
      locationCode: stagingCode,
      customerId: order.customerId,
      containerId,
      skuCode,
      qualityType,
      wmsBatchNo,
      batchNo,
      productionDate,
      expiryDate,
      serialNos: serialNos?.length ? serialNos : undefined,
      onHandQty: qty,
      lockedQty: locked,
      firstInboundAt: ts,
    })
    return inventory[inventory.length - 1]
  }

  for (const line of receiptLines) {
    /** 收货确认即按实收、按品质进入收货暂存库位库存；正常品、不良品各记一行收货流水 */
    const receiveLog = (row: InventoryRecord | undefined, qty: number) => {
      if (!row) return
      inventoryLogs.push(
        balanceLog(row, qty, {
          id: uid('IL'),
          type: 'RECEIVE',
          refNo: inboundNo,
          jobNo: receiptNo,
          sourceType: 'INBOUND',
          sourceLineNo: line.lineNo,
          serialNos: row.qualityType === 'GOOD' ? line.goodSerialNos : line.defectSerialNos,
          operator,
          createdAt: ts,
        }),
      )
    }
    receiveLog(
      upsertStagingStock(
        line.skuCode,
        'GOOD',
        line.goodQty,
        line.batchNo,
        line.productionDate,
        line.expiryDate,
        line.goodSerialNos,
        line.containerId,
        line.wmsBatchNo,
      ),
      line.goodQty,
    )
    receiveLog(
      upsertStagingStock(
        line.skuCode,
        'DEFECTIVE',
        line.defectQty,
        line.batchNo,
        line.productionDate,
        line.expiryDate,
        line.defectSerialNos,
        line.containerId,
        line.wmsBatchNo,
      ),
      line.defectQty,
    )

    const plan = {
      inboundNo,
      warehouseCode: order.warehouseCode,
      customerId: order.customerId,
      receiptNo,
      stagingLocationCode: stagingCode,
      containerNo: line.containerNo,
      containerId: line.containerId,
      skuCode: line.skuCode,
      receiptLineNo: line.lineNo ?? 0,
      wmsBatchNo: line.wmsBatchNo,
      batchNo: line.batchNo,
      productionDate: line.productionDate,
      expiryDate: line.expiryDate,
      docType,
      engineContext: {
        putawayRules: state.putawayRules,
        locations: state.locations,
        inventory,
        locationMasters: state.locationMasters,
        zoneMasters: state.zoneMasters,
        skuMasters: state.skuMasters,
        putawayOrders,
        containers: nextContainers,
        inbounds: state.inbounds,
        inventoryCounts: state.inventoryCounts,
      },
      ts,
    }
    putawayOrders = appendPutawayPlan(putawayOrders, { ...plan, qualityType: 'GOOD', qty: line.goodQty })
    putawayOrders = appendPutawayPlan(putawayOrders, { ...plan, qualityType: 'DEFECTIVE', qty: line.defectQty })
  }

  return {
    ok: true,
    patch: {
      inbounds: state.inbounds.map((o) => (o.inboundNo === inboundNo ? updatedOrder : o)),
      receiptRecords: [receipt, ...(state.receiptRecords ?? [])],
      inboundExceptions: [...exceptions, ...(state.inboundExceptions ?? [])],
      putawayOrders,
      inventory,
      inventoryLogs,
      serialStocks: updateSerialStocks(state, inventoryLogs.slice(state.inventoryLogs.length)),
      containers: nextContainers,
    },
  }
}

/** 管理端收货作业台：每次提交一个容器（或无容器收货），是 `applyReceipt` 的单容器封装 */
export function applyContainerReceipt(
  state: SeedData,
  input: {
    inboundNo: string
    containerNo?: string
    bulkPiece?: boolean
    lines: ContainerReceiptLineInput[]
    operator: string
  },
): ActionResult & { patch?: Partial<SeedData> } {
  return applyReceipt(state, {
    inboundNo: input.inboundNo,
    operator: input.operator,
    containers: [{ containerNo: input.containerNo, bulkPiece: input.bulkPiece, lines: input.lines }],
  })
}
