import { nowIso } from '@/lib/clock'
import { containerDisableBlockers } from '@/lib/container-derive'
import { stagingLocationCode } from '@/lib/inbound-derive'
import type { ContainerMaster, ContainerStatus, ContainerType, ContainerSource } from '@/types/wms'
import type { PutawayOrder } from '@/types/inbound'
import type { SeedData } from './seed'
import { containerIdOf } from '@/lib/container-id'
import type { InventoryRecord } from '@/types/wms'

type ActionResult = { ok: true } | { ok: false; errorKey: string; params?: Record<string, string | number> }

/** 不影响提交的提醒：动作照常生效，页面用轻提示告诉操作员 */
export interface ActionWarning {
  key: string
  params: Record<string, string | number>
}

export interface CreateContainerInput {
  warehouseCode: string
  containerNo: string
  containerType: ContainerType
  source: ContainerSource
  customerId: string
  maxPieces?: number
  maxWeightKg?: number
  maxVolumeM3?: number
  parentContainerNo?: string
  remark?: string
}

const keyOf = (warehouseCode: string, containerNo: string) => `${warehouseCode}|${containerNo.trim().toUpperCase()}`

export function findContainer(
  containers: ContainerMaster[],
  warehouseCode: string,
  containerNo: string,
): ContainerMaster | undefined {
  return containers.find((c) => keyOf(c.warehouseCode, c.containerNo) === keyOf(warehouseCode, containerNo))
}

function validateCapacity(input: Partial<CreateContainerInput>): string | undefined {
  const values = [input.maxPieces, input.maxWeightKg, input.maxVolumeM3]
  if (values.some((v) => v !== undefined && (!Number.isFinite(v) || v < 0))) return 'container.error.capacity'
  return undefined
}

/** 收货/退货首次绑定容器时校验：停用或货主不符阻断；不存在则后续自动建档 */
export function receiptContainerIssue(
  containers: ContainerMaster[],
  warehouseCode: string,
  customerId: string,
  containerNo: string,
  options: { allowPutawaying?: boolean } = {},
): string | undefined {
  const found = findContainer(containers, warehouseCode, containerNo)
  if (!found) return undefined
  if (found.status === 'DISABLED') return 'container.error.disabled'
  if (found.customerId !== customerId) return 'container.error.ownerMismatch'
  /**
   * 已释放是非终态：内容拆散或不再保持整箱后可再次绑定收货（容器资料主PRD §6）。
   * 上架中容器只有在同单仍有未完成上架、且货物仍在收货暂存时才允许继续收新批次；
   * 已经有目标库位库存的容器不再接收，避免把已上架批次和新批次混在一起。
   */
  const allowed: ContainerMaster['status'][] = ['IDLE', 'RECEIVING', 'RELEASED']
  if (options.allowPutawaying) allowed.push('PUTAWAYING')
  if (!allowed.includes(found.status)) return 'container.error.busy'
  return undefined
}

/** 收货确认后把本次容器置为上架中；未知容器自动建档 */
export function upsertReceivingContainers(
  containers: ContainerMaster[],
  input: {
    warehouseCode: string
    customerId: string
    containerNos: string[]
    operator: string
    at: string
    status?: 'RECEIVING' | 'PUTAWAYING'
  },
): ContainerMaster[] {
  let next = [...containers]
  for (const raw of input.containerNos) {
    const containerNo = raw.trim()
    if (!containerNo) continue
    const idx = next.findIndex((c) => keyOf(c.warehouseCode, c.containerNo) === keyOf(input.warehouseCode, containerNo))
    if (idx >= 0) {
      const prev = next[idx]
      next[idx] = {
        ...prev,
        status: input.status ?? 'PUTAWAYING',
        currentLocationCode: undefined,
        lastScannedAt: input.at,
        lastScannedBy: input.operator,
        updatedAt: input.at,
        updatedBy: input.operator,
      }
    } else {
      next.push({
        warehouseCode: input.warehouseCode,
        containerNo,
        containerType: 'CARTON',
        source: 'EXTERNAL_LABEL',
        customerId: input.customerId,
        status: input.status ?? 'PUTAWAYING',
        createdAt: input.at,
        createdBy: input.operator,
        updatedAt: input.at,
        updatedBy: input.operator,
        lastScannedAt: input.at,
        lastScannedBy: input.operator,
      })
    }
  }
  return next
}

/**
 * 收货确认后更新本次用到的容器：有实收的置为上架中；只拒收的没有实物要上架，直接释放。
 * 只拒收但容器里还有本单之前收的货（仍在上架中）时保持原状态。其他容器一律不动。
 */
export function settleReceivedContainers(
  containers: ContainerMaster[],
  input: {
    warehouseCode: string
    customerId: string
    groups: Array<{ containerNo?: string; lines: Array<{ goodQty: number; defectQty: number }> }>
    operator: string
    at: string
  },
): ContainerMaster[] {
  const used = input.groups.filter((g): g is typeof g & { containerNo: string } => Boolean(g.containerNo?.trim()))
  const rejectOnly = new Map(
    used
      .filter((g) => !g.lines.some((line) => line.goodQty + line.defectQty > 0))
      .map((g) => [
        keyOf(input.warehouseCode, g.containerNo),
        findContainer(containers, input.warehouseCode, g.containerNo)?.status === 'PUTAWAYING',
      ]),
  )
  return upsertReceivingContainers(containers, {
    warehouseCode: input.warehouseCode,
    customerId: input.customerId,
    containerNos: used.map((g) => g.containerNo),
    operator: input.operator,
    at: input.at,
  }).map((container) =>
    rejectOnly.get(keyOf(container.warehouseCode, container.containerNo)) === false
      ? { ...container, status: 'RELEASED' as const, currentLocationCode: undefined }
      : container,
  )
}

/** 上架提交后更新容器：全部落位在同一库位为在库，拆散为已释放 */
export function syncPutawayContainers(
  containers: ContainerMaster[],
  order: PutawayOrder,
  operator: string,
  at: string,
  putawayOrders: PutawayOrder[] = [order],
  inventory: InventoryRecord[] = [],
): ContainerMaster[] {
  if (!order.containerNo) return containers
  const containerId = order.containerId ?? containerIdOf(order.warehouseCode, order.containerNo)
  const idx = containers.findIndex(
    (c) => keyOf(c.warehouseCode, c.containerNo) === keyOf(order.warehouseCode, order.containerNo!),
  )
  if (idx < 0) return containers
  const pending = putawayOrders.some(
    (candidate) =>
      (candidate.containerId ?? containerIdOf(candidate.warehouseCode, candidate.containerNo)) === containerId &&
      candidate.status !== 'COMPLETED',
  )
  const rows = inventory.filter((r) => r.containerId === containerId && r.onHandQty > 0)
  const locations = [...new Set(rows.map((r) => r.locationCode))]
  const one = !pending && rows.length > 0 && locations.length === 1 ? locations[0] : undefined
  const next = [...containers]
  next[idx] = {
    ...next[idx],
    status: pending ? 'PUTAWAYING' : one ? 'IN_STOCK' : 'RELEASED',
    currentLocationCode: one,
    lastScannedAt: at,
    lastScannedBy: operator,
    updatedAt: at,
    updatedBy: operator,
  }
  return next
}

/** 出库复核成功后绑定已建档的箱/托。 */
export function bindOutboundContainers(
  containers: ContainerMaster[],
  input: {
    warehouseCode: string
    customerId: string
    containerNo: string
    containerType: Extract<ContainerType, 'CARTON' | 'PALLET'>
    parentContainerNo?: string
    operator: string
    at: string
  },
): ContainerMaster[] {
  const next = [...containers]
  const bind = (
    containerNo: string,
    containerType: Extract<ContainerType, 'CARTON' | 'PALLET'>,
    parentContainerNo?: string,
  ) => {
    const found = findContainer(next, input.warehouseCode, containerNo)
    if (!found) return
    const index = next.indexOf(found)
    next[index] = {
      ...found,
      containerType,
      parentContainerNo: parentContainerNo || undefined,
      status: 'OUTBOUND',
      currentLocationCode: undefined,
      lastScannedAt: input.at,
      lastScannedBy: input.operator,
      updatedAt: input.at,
      updatedBy: input.operator,
    }
  }

  const childNo = input.containerNo.trim()
  const parentNo = input.parentContainerNo?.trim()
  bind(childNo, input.containerType, parentNo)
  if (parentNo) bind(parentNo, 'PALLET')
  return next
}

/** 同单已有上架中订单的容器，只有在货物仍全在收货暂存时才允许继续收新批次 */
export function canReceiveAnotherBatch(
  state: SeedData,
  input: { warehouseCode: string; containerNo: string; inboundNo?: string },
): boolean {
  const containerId = containerIdOf(input.warehouseCode, input.containerNo)
  if (!containerId || !input.inboundNo) return false
  const hasOpenPutaway = (state.putawayOrders ?? []).some(
    (order) =>
      order.sourceType === 'INBOUND' &&
      order.sourceNo === input.inboundNo &&
      (order.containerId ?? containerIdOf(order.warehouseCode, order.containerNo)) === containerId &&
      order.status !== 'COMPLETED',
  )
  if (!hasOpenPutaway) return false
  const staging = state.warehouseMasters.find(
    (warehouse) => warehouse.code === input.warehouseCode,
  )?.receivingStagingLocation
  const stagingCode = stagingLocationCode(state.locations, input.warehouseCode, staging)
  return !state.inventory.some(
    (row) =>
      row.containerId === containerId &&
      row.onHandQty > 0 &&
      row.locationCode.toUpperCase() !== stagingCode.toUpperCase(),
  )
}

export function bindContainerAction(
  state: SeedData,
  input: {
    warehouseCode: string
    customerId: string
    containerNo: string
    operator: string
    /** 同一容器分批收不同批次时传入，用来确认同单仍有未完成上架 */
    inboundNo?: string
  },
  _operator: string,
): ActionResult & { patch?: Partial<SeedData> } {
  const containerNo = input.containerNo.trim()
  if (!containerNo) return { ok: false, errorKey: 'container.error.noRequired' }
  const allowPutawaying = canReceiveAnotherBatch(state, {
    warehouseCode: input.warehouseCode,
    containerNo,
    inboundNo: input.inboundNo,
  })
  const issue = receiptContainerIssue(state.containers ?? [], input.warehouseCode, input.customerId, containerNo, {
    allowPutawaying,
  })
  if (issue) return { ok: false, errorKey: issue }
  const existing = findContainer(state.containers ?? [], input.warehouseCode, containerNo)
  if (
    existing &&
    !['IDLE', 'RECEIVING', 'RELEASED', ...(allowPutawaying ? ['PUTAWAYING' as const] : [])].includes(existing.status)
  ) {
    return { ok: false, errorKey: 'container.error.busy' }
  }
  const at = nowIso()
  return {
    ok: true,
    patch: {
      containers: upsertReceivingContainers(state.containers ?? [], {
        warehouseCode: input.warehouseCode,
        customerId: input.customerId,
        containerNos: [containerNo],
        operator: input.operator,
        at,
        status: 'RECEIVING',
      }),
    },
  }
}

/** 扫描后放弃、未形成收货记录的空容器回到空闲，避免容器列表积累“收货中”空档 */
export function releaseEmptyContainerAction(
  state: SeedData,
  input: { warehouseCode: string; containerNo: string; inboundNo?: string },
  operator: string,
): ActionResult & { patch?: Partial<SeedData> } {
  const container = findContainer(state.containers ?? [], input.warehouseCode, input.containerNo)
  if (!container || container.status !== 'RECEIVING') return { ok: true }
  const containerId = containerIdOf(container.warehouseCode, container.containerNo)
  const hasStock = state.inventory.some((row) => row.containerId === containerId && row.onHandQty > 0)
  const hasOpenPutaway = (state.putawayOrders ?? []).some(
    (order) =>
      (order.containerId ?? containerIdOf(order.warehouseCode, order.containerNo)) === containerId &&
      order.status !== 'COMPLETED',
  )
  const hasReceipt = (state.receiptRecords ?? []).some(
    (record) =>
      (!input.inboundNo || record.inboundNo === input.inboundNo) &&
      record.lines.some(
        (line) => line.containerNo?.trim().toUpperCase() === container.containerNo.trim().toUpperCase(),
      ),
  )
  if (hasStock || hasOpenPutaway || hasReceipt) return { ok: false, errorKey: 'container.error.busy' }
  const at = nowIso()
  return {
    ok: true,
    patch: {
      containers: state.containers.map((candidate) =>
        candidate.warehouseCode === container.warehouseCode && candidate.containerNo === container.containerNo
          ? { ...candidate, status: 'IDLE', currentLocationCode: undefined, updatedAt: at, updatedBy: operator }
          : candidate,
      ),
    },
  }
}

export function createContainerAction(
  state: SeedData,
  input: CreateContainerInput,
  operator: string,
): ActionResult & { patch?: Partial<SeedData> } {
  const containerNo = input.containerNo.trim()
  if (!containerNo) return { ok: false, errorKey: 'container.error.noRequired' }
  if (!input.warehouseCode) return { ok: false, errorKey: 'container.error.warehouseRequired' }
  const owner = state.customerMasters.find((c) => c.id === input.customerId && c.status === 'ENABLED')
  if (!owner) return { ok: false, errorKey: 'container.error.ownerInvalid' }
  if (findContainer(state.containers, input.warehouseCode, containerNo)) {
    return { ok: false, errorKey: 'container.error.duplicate' }
  }
  const capacityError = validateCapacity(input)
  if (capacityError) return { ok: false, errorKey: capacityError }
  const at = nowIso()
  const row: ContainerMaster = {
    warehouseCode: input.warehouseCode,
    containerNo,
    containerType: input.containerType,
    source: input.source,
    customerId: input.customerId,
    status: 'IDLE',
    maxPieces: input.maxPieces,
    maxWeightKg: input.maxWeightKg,
    maxVolumeM3: input.maxVolumeM3,
    parentContainerNo: input.parentContainerNo?.trim() || undefined,
    remark: input.remark?.trim() || undefined,
    createdAt: at,
    createdBy: operator,
    updatedAt: at,
    updatedBy: operator,
  }
  return { ok: true, patch: { containers: [row, ...state.containers] } }
}

export function updateContainerAction(
  state: SeedData,
  input: {
    warehouseCode: string
    containerNo: string
    containerType: ContainerType
    maxPieces?: number
    maxWeightKg?: number
    maxVolumeM3?: number
    parentContainerNo?: string
    remark?: string
  },
  operator: string,
): ActionResult & { patch?: Partial<SeedData> } {
  const idx = state.containers.findIndex(
    (c) => keyOf(c.warehouseCode, c.containerNo) === keyOf(input.warehouseCode, input.containerNo),
  )
  if (idx < 0) return { ok: false, errorKey: 'container.error.notFound' }
  const capacityError = validateCapacity(input)
  if (capacityError) return { ok: false, errorKey: capacityError }
  const at = nowIso()
  const next = [...state.containers]
  next[idx] = {
    ...next[idx],
    containerType: input.containerType,
    maxPieces: input.maxPieces,
    maxWeightKg: input.maxWeightKg,
    maxVolumeM3: input.maxVolumeM3,
    parentContainerNo: input.parentContainerNo?.trim() || undefined,
    remark: input.remark?.trim() || undefined,
    updatedAt: at,
    updatedBy: operator,
  }
  return { ok: true, patch: { containers: next } }
}

export function setContainerStatusAction(
  state: SeedData,
  input: { warehouseCode: string; containerNo: string; status: Extract<ContainerStatus, 'IDLE' | 'DISABLED'> },
  operator: string,
): ActionResult & { patch?: Partial<SeedData> } {
  const idx = state.containers.findIndex(
    (c) => keyOf(c.warehouseCode, c.containerNo) === keyOf(input.warehouseCode, input.containerNo),
  )
  if (idx < 0) return { ok: false, errorKey: 'container.error.notFound' }
  const row = state.containers[idx]
  if (input.status === 'DISABLED') {
    const blockers = containerDisableBlockers(row, state)
    if (blockers.length)
      return { ok: false, errorKey: 'container.error.busy', params: { refs: blockers.map((b) => b.ref).join(', ') } }
  }
  if (input.status === 'IDLE' && row.status !== 'DISABLED' && row.status !== 'IDLE') {
    return { ok: false, errorKey: 'container.error.busy' }
  }
  if (input.status === 'DISABLED' && ['PUTAWAYING', 'IN_STOCK', 'OUTBOUND', 'SHIPPED'].includes(row.status)) {
    return { ok: false, errorKey: 'container.error.busy' }
  }
  const at = nowIso()
  const next = [...state.containers]
  next[idx] = { ...row, status: input.status, updatedAt: at, updatedBy: operator }
  return { ok: true, patch: { containers: next } }
}

const round = (value: number, digits = 3) => Number(value.toFixed(digits))

/**
 * 收货超容提醒（容器资料主PRD R04）：填了最大件数、毛重或体积才比较，没填的不比较。
 * 只提示、不阻断；已在容器里的货一起算，拒收的货没进容器，不算。
 */
export function containerCapacityWarning(
  state: Pick<SeedData, 'containers' | 'skuMasters' | 'inventory'>,
  customerId: string,
  warehouseCode: string,
  containerNo: string,
  lines: { skuCode: string; goodQty: number; defectQty: number }[],
): ActionWarning | undefined {
  const container = findContainer(state.containers ?? [], warehouseCode, containerNo)
  if (!container) return undefined
  if (container.maxPieces == null && container.maxWeightKg == null && container.maxVolumeM3 == null) return undefined

  let pieces = 0
  let weightKg = 0
  let volumeM3 = 0
  const addSkuQty = (skuCode: string, qty: number) => {
    const master = state.skuMasters.find((m) => m.customerId === customerId && m.code === skuCode)
    pieces += qty
    weightKg += qty * (master?.grossWeightKg ?? 0)
    volumeM3 += qty * (((master?.lengthCm ?? 0) * (master?.widthCm ?? 0) * (master?.heightCm ?? 0)) / 1_000_000)
  }
  state.inventory
    .filter((row) => row.containerId === containerIdOf(warehouseCode, containerNo) && row.onHandQty > 0)
    .forEach((row) => addSkuQty(row.skuCode, row.onHandQty))
  for (const line of lines) addSkuQty(line.skuCode, line.goodQty + line.defectQty)

  const exceeded: string[] = []
  if (container.maxPieces != null && pieces > container.maxPieces)
    exceeded.push(`${pieces} > ${container.maxPieces} pcs`)
  if (container.maxWeightKg != null && weightKg > container.maxWeightKg)
    exceeded.push(`${round(weightKg)} > ${container.maxWeightKg} kg`)
  if (container.maxVolumeM3 != null && volumeM3 > container.maxVolumeM3)
    exceeded.push(`${round(volumeM3)} > ${container.maxVolumeM3} m³`)
  if (exceeded.length === 0) return undefined
  return { key: 'inbound.receive.containerOverCapacity', params: { no: containerNo, detail: exceeded.join(', ') } }
}
