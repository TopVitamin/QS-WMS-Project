import { nowIso, resetDemoClock } from '@/lib/clock'
import { withActionAudit } from '@/lib/action-audit'
import { useMemo } from 'react'
import { create } from 'zustand'
import { applyOutboundAction, outboundAuditRef } from './outbound-actions'
import { applyInventoryAction, inventoryAuditRef, type InventoryTerminal } from './inventory-actions'
import type { InventoryCommand } from '@/types/inventory'
import type { OutboundCommand } from '@/types/outbound'
import { persist } from 'zustand/middleware'
import { canConfirmReceiptClose, recomputeInboundOrder, syncInboundPutawayFromOrders } from '@/lib/inbound-derive'
import type {
  AuditLog,
  CarrierMaster,
  ChannelMaster,
  CustomerMaster,
  LocationMaster,
  MasterPushMessage,
  Sku,
  SkuMaster,
  UsageStatus,
  WarehouseMaster,
  ZoneMaster,
} from '@/types/wms'
import type {
  ContainerReceiptLineInput,
  InboundResult,
  NewSkuRecord,
  ReceiptContainerInput,
  UnclaimedRecord,
} from '@/types/inbound'
import type { PutawayRule, PutawayRuleInput } from '@/types/putaway-rule'
import { validatePutawayRule } from '@/lib/putaway-rule-engine'
import { validateWaveRule } from '@/lib/wave-rule'
import { validateAllocationRule } from '@/lib/allocation-rule'
import type { WaveRule, WaveRuleInput } from '@/types/wave-rule'
import type { AllocationRule, AllocationRuleInput } from '@/types/allocation-rule'
import { createWaveRules } from './seeds/wave-rules'
import { createAllocationRules } from './seeds/allocation-rules'
import { applyContainerReceipt, applyReceipt } from './inbound-receive-actions'
import {
  cancelInboundInstruction,
  changeInboundInstruction,
  pushInboundInstruction,
  type InboundRequestInput,
  type MockPushInboundInput,
} from './inbound-instruction-actions'
import {
  applyConfirmPutawayEntry,
  applyRemovePutawayLine,
  applySavePutawayLine,
  applySubmitPutawayOrder,
  type PutawayPlacementInput,
} from './putaway-actions'
import { applySubmitNewSkuMeasure, type SubmitNewSkuMeasureInput } from './new-sku-actions'
import { applyRegisterUnclaimed, type RegisterUnclaimedInput } from './unclaimed-actions'
import { applyDeliveryFailedReturn, applyReturnReceipt, applyReturnReceiptClose } from './return-actions'
import { recomputeReturnOrder } from '@/lib/return-derive'
import { createSeedData, type SeedData } from './seed'
import type { ReturnOrder, ReturnReceiptContainerInput } from '@/types/return'
import { nextDocNo } from '@/lib/doc-no'
import { currentOperator } from './current-operator'
import { createMasterActions } from './master-actions'
import { migrateContainerReferences } from './container-migration'
import { migrateInventoryProductionDates } from './production-date-migration'
import { migrateDomesticOpeningStock, migrateDomesticWarehouse } from './domestic-warehouse-migration'
import { migrateMissingWmsBatchNos } from './wms-batch-no'
import { migrateLocationMasters } from './location-master-migration'
import {
  bindContainerAction,
  createContainerAction,
  releaseEmptyContainerAction,
  setContainerStatusAction,
  updateContainerAction,
  type ActionWarning,
  type CreateContainerInput,
} from './container-actions'

// SeedData includes receiptRecords / putawayOrders / inboundExceptions

type ActionResult = { ok: true } | { ok: false; errorKey: string; params?: Record<string, string | number> }
/** 收货类动作：成功时可能带提醒（如容器超容），不影响已生效的结果 */
type ReceiptActionResult = ActionResult & { warnings?: ActionWarning[] }

interface DbActions {
  outboundAction: (
    command: OutboundCommand,
    operator: string,
    terminal?: 'WEB' | 'PDA',
  ) => { ok: true; no?: string } | { ok: false; errorKey: string; params?: Record<string, string | number> }
  /** 库内动作（品质转换、移库、差异上报、盘点）：管理端与 PDA 共用，terminal 记入流水 */
  inventoryAction: (
    command: InventoryCommand,
    operator: string,
    terminal?: InventoryTerminal,
  ) => { ok: true; no?: string } | { ok: false; errorKey: string; params?: Record<string, string | number> }
  resetDemo: () => void
  confirmReceiptClose: (inboundNo: string, operator: string) => ActionResult
  mockPushInboundInstruction: (input: MockPushInboundInput) => ActionResult & { inboundNo?: string }
  /** 上游明细变更：仅待收货且零实收可变更 */
  mockChangeInboundInstruction: (
    input: InboundRequestInput & { items: { skuCode: string; plannedQty: number }[] },
  ) => ActionResult
  /** 上游取消：仅整单零实收可受理 */
  mockCancelInboundInstruction: (input: InboundRequestInput & { reason?: string }) => ActionResult
  /** 重试入库完成结果回传（Demo 只重试已有结果） */
  retryInboundResult: (inboundNo: string) => ActionResult
  /** 退货收货（管理端与 PDA 共用）：一次提交含 1～N 个容器，生成退货收货记录、异常与共用上架单 */
  receiveReturn: (input: {
    returnNo: string
    containers: ReturnReceiptContainerInput[]
    operator: string
    terminal?: 'WEB' | 'PDA'
  }) => ReceiptActionResult
  /** 管理端确认退货收货完结；未收数量由此定型为最终短少。 */
  closeReturnReceipt: (input: { returnNo: string; operator: string }) => ActionResult
  /** 派送失败退回：扫原 B2C 出库单生成退货单 */
  createDeliveryFailedReturn: (input: {
    outboundNo: string
    operator: string
    terminal?: 'WEB' | 'PDA'
  }) => ActionResult & {
    returnNo?: string
  }
  /** 重试退货完成结果回传（Demo 只重试已有结果） */
  retryReturnResult: (returnNo: string) => ActionResult
  /** Demo：模拟退货结果回传失败，供系统集成页走查重交入口。 */
  simulateReturnResultFailure: (returnNo: string) => ActionResult
  /** OMS Mock 基础资料推送：货主或商品；接受/拒绝都留痕 */
  mockPushMasterData: (input: { masterType: 'OWNER' | 'SKU'; ownerCode: string; skuCode?: string }) => ActionResult
  /** 收货绑定容器：首次扫描自动建档，已停用/货主不符/占用中阻断 */
  bindContainer: (input: {
    warehouseCode: string
    customerId: string
    containerNo: string
    operator: string
    /** 同一容器分批收不同批次时传入 */
    inboundNo?: string
    terminal?: 'WEB' | 'PDA'
  }) => ActionResult
  /** 放弃未提交的收货容器，回到空闲 */
  releaseEmptyContainer: (input: { warehouseCode: string; containerNo: string; inboundNo?: string }) => ActionResult
  /** 容器档案维护 */
  createContainer: (input: CreateContainerInput) => ActionResult
  updateContainer: (input: {
    warehouseCode: string
    containerNo: string
    containerType: import('@/types/wms').ContainerType
    maxPieces?: number
    maxWeightKg?: number
    maxVolumeM3?: number
    parentContainerNo?: string
    remark?: string
  }) => ActionResult
  setContainerStatus: (input: {
    warehouseCode: string
    containerNo: string
    status: 'IDLE' | 'DISABLED'
  }) => ActionResult
  /** OMS Mock 退货预报：同来源+上游退货号重复接收返回原单 */
  mockReturnForecast: (input: {
    customerId: string
    warehouseCode: string
    sourceType: ReturnOrder['sourceType']
    upstreamNo: string
    skuCode: string
    plannedQty: number
    trackingNo?: string
    platformReturnNo?: string
    originalOutboundNo?: string
    returnReason?: string
    originalSalesNo?: string
    originalTrackingNo?: string
    remark?: string
  }) => ActionResult & { returnNo?: string }
  /** 上游取消退货单：仅整单零实收 */
  cancelReturnOrder: (returnNo: string, reason?: string) => ActionResult
  /** 收货提交（两端共用）：一次提交含 1～N 个容器，生成一条收货记录（主 PRD R16） */
  submitReceipt: (input: {
    inboundNo: string
    containers: ReceiptContainerInput[]
    operator: string
    terminal?: 'WEB' | 'PDA'
  }) => ReceiptActionResult
  /** 管理端收货作业台：单容器封装 */
  submitContainerReceipt: (input: {
    inboundNo: string
    containerNo?: string
    bulkPiece?: boolean
    lines: ContainerReceiptLineInput[]
    operator: string
    terminal?: 'WEB' | 'PDA'
  }) => ActionResult
  /** PDA 上架：保存落位，只记进度不动库存（上架单主PRD 第三节）；按应上架行号定位 */
  savePutawayLine: (input: {
    putawayNo: string
    locationCode: string
    planLineNo: number
    qty: number
    serialNos?: string[]
    operator: string
    terminal?: 'WEB' | 'PDA'
  }) => ActionResult
  /** PDA 上架：撤销一条未提交落位；按实际明细行号定位（同库位同行可有多条 SN 落位） */
  removePutawayLine: (input: {
    putawayNo: string
    actualLineNo: number
    operator: string
    terminal?: 'WEB' | 'PDA'
  }) => ActionResult
  /** PDA 上架：提交上架单，暂存库位库存移到目标货位 */
  submitPutawayOrder: (input: { putawayNo: string; operator: string; terminal?: 'WEB' | 'PDA' }) => ActionResult
  /** Web 端上架：本次落位逐条保存后整单提交，全部成功才生效；failedIndex 指出第几条落位不过 */
  confirmPutawayEntry: (input: {
    putawayNo: string
    placements: PutawayPlacementInput[]
    operator: string
    terminal?: 'WEB' | 'PDA'
  }) => ActionResult & { failedIndex?: number }
  /** 新品量方提交（管理端量方弹窗与 PDA 量方屏共用） */
  submitNewSkuMeasure: (input: SubmitNewSkuMeasureInput) => ActionResult & {
    record?: NewSkuRecord
  }
  /** 无主货登记（管理端登记弹窗与 PDA 登记屏共用）；只写 unclaimedRecords */
  registerUnclaimed: (input: RegisterUnclaimedInput) => ActionResult & { record?: UnclaimedRecord }
  updateWarehouseMaster: (
    code: string,
    patch: Omit<WarehouseMaster, 'code' | 'createdAt' | 'createdBy' | 'updatedAt' | 'updatedBy'>,
  ) => ActionResult
  createWarehouseMaster: (
    input: Omit<WarehouseMaster, 'createdAt' | 'createdBy' | 'updatedAt' | 'updatedBy'>,
  ) => ActionResult
  setWarehouseMasterStatus: (code: string, status: UsageStatus) => ActionResult
  createLocationMaster: (
    input: Omit<LocationMaster, 'createdAt' | 'createdBy' | 'updatedAt' | 'updatedBy'>,
  ) => ActionResult
  updateLocationMaster: (
    warehouseCode: string,
    code: string,
    patch: Partial<
      Omit<
        LocationMaster,
        'warehouseCode' | 'code' | 'zoneType' | 'createdAt' | 'createdBy' | 'updatedAt' | 'updatedBy'
      >
    >,
  ) => ActionResult
  setLocationMasterStatus: (warehouseCode: string, code: string, status: UsageStatus) => ActionResult
  createZoneMaster: (input: Omit<ZoneMaster, 'createdAt' | 'createdBy' | 'updatedAt' | 'updatedBy'>) => ActionResult
  updateZoneMaster: (
    warehouseCode: string,
    code: string,
    patch: Partial<Omit<ZoneMaster, 'code' | 'createdAt' | 'createdBy' | 'updatedAt' | 'updatedBy'>>,
  ) => ActionResult
  setZoneMasterStatus: (warehouseCode: string, code: string, status: UsageStatus) => ActionResult
  updateCustomerMaster: (
    code: string,
    patch: Partial<
      Omit<
        CustomerMaster,
        | 'id'
        | 'code'
        | 'ownerType'
        | 'upstreamOwnerId'
        | 'lastSyncAt'
        | 'createdAt'
        | 'createdBy'
        | 'updatedAt'
        | 'updatedBy'
      >
    >,
  ) => ActionResult
  setCustomerMasterStatus: (code: string, status: UsageStatus) => ActionResult
  updateSkuMaster: (
    ownerCode: string,
    code: string,
    patch: Partial<
      Omit<
        SkuMaster,
        'ownerCode' | 'code' | 'customerId' | 'upstreamSkuId' | 'createdAt' | 'createdBy' | 'updatedAt' | 'updatedBy'
      >
    >,
  ) => ActionResult
  setSkuMasterStatus: (ownerCode: string, code: string, status: UsageStatus) => ActionResult
  saveSkuBarcode: (input: {
    id?: string
    ownerCode: string
    skuCode: string
    barcode: string
    isPrimary: boolean
    status: UsageStatus
  }) => ActionResult
  setSkuBarcodeStatus: (id: string, status: UsageStatus) => ActionResult
  createCarrierMaster: (
    input: Omit<CarrierMaster, 'createdAt' | 'createdBy' | 'updatedAt' | 'updatedBy'>,
  ) => ActionResult
  updateCarrierMaster: (
    code: string,
    patch: Omit<CarrierMaster, 'code' | 'createdAt' | 'createdBy' | 'updatedAt' | 'updatedBy'>,
  ) => ActionResult
  setCarrierMasterStatus: (code: string, status: UsageStatus) => ActionResult
  createChannelMaster: (
    input: Omit<ChannelMaster, 'createdAt' | 'createdBy' | 'updatedAt' | 'updatedBy'>,
  ) => ActionResult
  updateChannelMaster: (
    code: string,
    patch: Omit<ChannelMaster, 'code' | 'createdAt' | 'createdBy' | 'updatedAt' | 'updatedBy'>,
  ) => ActionResult
  setChannelMasterStatus: (code: string, status: UsageStatus) => ActionResult
  createPutawayRule: (input: PutawayRuleInput) => ActionResult & { code?: string }
  updatePutawayRule: (code: string, input: PutawayRuleInput) => ActionResult
  setPutawayRuleStatus: (code: string, status: UsageStatus) => ActionResult
  createWaveRule: (input: WaveRuleInput) => ActionResult & { code?: string }
  updateWaveRule: (code: string, input: WaveRuleInput) => ActionResult
  setWaveRuleStatus: (code: string, status: UsageStatus) => ActionResult
  createAllocationRule: (input: AllocationRuleInput) => ActionResult & { code?: string }
  updateAllocationRule: (code: string, input: AllocationRuleInput) => ActionResult
  setAllocationRuleStatus: (code: string, status: UsageStatus) => ActionResult
}

export type DbState = SeedData & DbActions

const uid = (prefix: string) => `${prefix}-${Date.now().toString(36)}-${Math.random().toString(36).slice(2, 6)}`

function normalizePutawayRule(input: PutawayRuleInput): PutawayRuleInput {
  return {
    ...input,
    code: input.code.trim().toUpperCase(),
    name: input.name.trim(),
    customerIds: [...new Set(input.customerIds)],
    description: input.description?.trim() || undefined,
    lines: [...input.lines]
      .sort((a, b) => a.priority - b.priority || a.lineId.localeCompare(b.lineId))
      .map((line) => ({
        ...line,
        lineId: line.lineId.trim().toUpperCase(),
        targetZoneCode: line.targetZoneCode?.trim() || undefined,
        fixedLocationCode: line.fixedLocationCode?.trim() || undefined,
        remark: line.remark?.trim() || undefined,
      })),
  }
}

function putawayRuleError(
  errors: ReturnType<typeof validatePutawayRule>,
): { ok: false; errorKey: string; params?: Record<string, string | number> } | undefined {
  const first = errors[0]
  if (!first) return undefined
  return {
    ok: false,
    errorKey: first.key,
    params: { ...(first.params ?? {}), ...(first.lineId ? { lineId: first.lineId } : {}) },
  }
}

/** 整单完成时生成一次结果；取消单不回传完成结果 */
function ensureInboundResults(state: SeedData): Pick<SeedData, 'inboundResults'> | undefined {
  const existing = new Set(state.inboundResults.map((r) => r.inboundNo))
  const added = state.inbounds
    .filter((o) => o.status === 'COMPLETED' && !existing.has(o.inboundNo))
    .map<InboundResult>((o) => ({
      inboundNo: o.inboundNo,
      upstreamNo: o.upstreamNo,
      status: 'SENT',
      attempts: 1,
      items: o.items.map((l) => ({
        skuCode: l.skuCode,
        receivedQty: l.receivedQty,
        rejectedQty: l.rejectedQty,
        putawayQty: l.putawayQty,
      })),
      at: nowIso(),
    }))
  return added.length ? { inboundResults: [...added, ...state.inboundResults] } : undefined
}

/** 修改 seed 或数据结构后 +1，并按本次变更决定迁移旧数据或重建种子 */
const DB_VERSION = 53

const DB_NAME = 'qs-wms-demo-db'

/** 本地已有同版本数据时不必再造一遍种子（每次打开省一百多毫秒）；zustand 把 version 写在最后，看结尾就够 */
function hasCurrentData(): boolean {
  try {
    return localStorage.getItem(DB_NAME)?.endsWith(`"version":${DB_VERSION}}`) ?? false
  } catch {
    return false
  }
}

export const useDb = create<DbState>()(
  persist(
    (set, get) => {
      const auditLog = (entry: Omit<AuditLog, 'id' | 'createdAt'>) => ({
        id: uid('AUD'),
        createdAt: nowIso(),
        ...entry,
      })

      const appendAudit = (entry: Omit<AuditLog, 'id' | 'createdAt'>) => [auditLog(entry), ...get().auditLogs]
      const finalizeInboundResults = () => {
        const extra = ensureInboundResults(get())
        if (extra) set(extra)
      }
      const finalizeReturnResults = () => {
        const state = get()
        const existing = new Set(state.returnResults.map((r) => r.returnNo))
        const added = state.returnOrders
          .filter((o) => o.status === 'COMPLETED' && !existing.has(o.returnNo))
          .map((o) => {
            const bySku = new Map<
              string,
              {
                skuCode: string
                plannedQty: number
                receivedQty: number
                goodQty: number
                defectQty: number
                rejectedQty: number
                shortQty: number
                putawayQty: number
              }
            >()
            o.items.forEach((line) => {
              const row = bySku.get(line.skuCode) ?? {
                skuCode: line.skuCode,
                plannedQty: 0,
                receivedQty: 0,
                goodQty: 0,
                defectQty: 0,
                rejectedQty: 0,
                shortQty: 0,
                putawayQty: 0,
              }
              row.plannedQty += line.plannedQty
              row.receivedQty += line.receivedQty
              row.goodQty += line.goodQty
              row.defectQty += line.defectQty
              row.rejectedQty += line.rejectedQty
              row.shortQty += Math.max(0, line.plannedQty - line.receivedQty - line.rejectedQty)
              row.putawayQty += line.putawayQty
              bySku.set(line.skuCode, row)
            })
            return {
              sequence: 1,
              returnNo: o.returnNo,
              upstreamNo: o.upstreamNo,
              sourceType: o.sourceType,
              sourceAssociationNo: o.originalOutboundNo ?? o.platformReturnNo ?? o.upstreamNo,
              status: 'SENT' as const,
              attempts: 1,
              items: [...bySku.values()],
              at: nowIso(),
            }
          })
        if (added.length) set({ returnResults: [...added, ...state.returnResults] })
      }

      return withActionAudit(
        {
          ...(hasCurrentData() ? ({} as SeedData) : createSeedData()),
          ...createMasterActions(get, set),
          outboundAction: (command, operator) => {
            get().inventoryAction({ type: 'PROCESS_EXPIRED_CONVERSIONS' }, 'SYSTEM', 'SYSTEM')
            const result = applyOutboundAction(get(), command, operator)
            if (result.patch)
              set({
                ...result.patch,
                auditLogs: result.ok
                  ? appendAudit({ ...outboundAuditRef(get(), command, result.no), action: 'OUTBOUND_ACTION', operator })
                  : get().auditLogs,
              })
            if (result.ok) get().inventoryAction({ type: 'PROCESS_EXPIRED_CONVERSIONS' }, 'SYSTEM', 'SYSTEM')
            return result.ok
              ? { ok: true, no: result.no }
              : { ok: false, errorKey: result.errorKey, params: result.params }
          },

          inventoryAction: (command, operator, terminal = 'WEB') => {
            const result = applyInventoryAction(get(), command, operator, undefined, terminal)
            if (!result.ok) return { ok: false, errorKey: result.errorKey, params: result.params }
            if (
              command.type === 'PROCESS_EXPIRED_CONVERSIONS' &&
              result.patch.inventoryLogs.length === get().inventoryLogs.length
            )
              return { ok: true, no: result.no }
            set({
              ...result.patch,
              auditLogs: appendAudit({
                ...inventoryAuditRef(command, result.no),
                action: 'INVENTORY_ACTION',
                operator,
              }),
            })
            return { ok: true, no: result.no }
          },

          resetDemo: () => {
            resetDemoClock()
            const seed = createSeedData()
            set({
              ...seed,
              auditLogs: [
                auditLog({
                  refType: 'SYSTEM',
                  refNo: '-',
                  action: 'DEMO_RESET',
                  operator: currentOperator(),
                }),
                ...seed.auditLogs,
              ],
            })
          },

          confirmReceiptClose: (inboundNo, operator) => {
            const state = get()
            const order = state.inbounds.find((o) => o.inboundNo === inboundNo)
            if (!order) return { ok: false, errorKey: 'error.inboundNotFound' }
            const synced = syncInboundPutawayFromOrders(order, state.putawayOrders)
            if (!canConfirmReceiptClose(synced)) return { ok: false, errorKey: 'inbound.receiptCloseStale' }
            if (synced.receiptCloseFlag === 'CONFIRMED') return { ok: true }
            const ts = nowIso()
            const next = recomputeInboundOrder({
              ...synced,
              receiptCloseFlag: 'CONFIRMED',
              receiptClosedBy: operator,
              receiptClosedAt: ts,
              updatedAt: ts,
            })
            set({
              inbounds: state.inbounds.map((o) => (o.inboundNo === inboundNo ? next : o)),
              auditLogs: appendAudit({
                refType: 'INBOUND',
                refNo: inboundNo,
                action: 'INBOUND_RECEIPT_CLOSE',
                operator,
              }),
            })
            finalizeInboundResults()
            return { ok: true }
          },

          mockPushInboundInstruction: (input) => {
            const { patch, result } = pushInboundInstruction(get(), input, currentOperator(), nowIso())
            if (patch) set(patch)
            return result
          },

          mockChangeInboundInstruction: (input) => {
            const { patch, result } = changeInboundInstruction(get(), input, currentOperator(), nowIso())
            if (patch) set(patch)
            return result
          },

          mockCancelInboundInstruction: (input) => {
            const { patch, result } = cancelInboundInstruction(get(), input, currentOperator(), nowIso())
            if (patch) set(patch)
            return result
          },

          retryInboundResult: (inboundNo) => {
            const state = get()
            const result = state.inboundResults.find((r) => r.inboundNo === inboundNo)
            if (!result) return { ok: false, errorKey: 'inbound.resultNotFound' }
            set({
              inboundResults: state.inboundResults.map((r) =>
                r.inboundNo === inboundNo ? { ...r, status: 'SENT', attempts: r.attempts + 1, at: nowIso() } : r,
              ),
              auditLogs: appendAudit({
                refType: 'INBOUND',
                refNo: inboundNo,
                action: 'INBOUND_RESULT_RETRY',
                operator: currentOperator(),
              }),
            })
            return { ok: true }
          },

          receiveReturn: ({ returnNo, containers, operator }) => {
            const result = applyReturnReceipt(get(), { returnNo, containers, operator })
            if (!result.ok) return result
            const lineCount = containers.reduce((n, c) => n + c.lines.length, 0)
            set({
              ...result.patch,
              auditLogs: appendAudit({
                refType: 'RETURN',
                refNo: returnNo,
                action: 'RETURN_RECEIVE',
                operator,
                detail: `${containers.length} containers · ${lineCount} lines`,
              }),
            })
            finalizeReturnResults()
            return result.warnings?.length ? { ok: true, warnings: result.warnings } : { ok: true }
          },

          closeReturnReceipt: ({ returnNo, operator }) => {
            const result = applyReturnReceiptClose(get(), { returnNo, operator })
            if (!result.ok) return result
            if (result.patch) {
              set({
                ...result.patch,
                auditLogs: appendAudit({
                  refType: 'RETURN',
                  refNo: returnNo,
                  action: 'RETURN_RECEIPT_CLOSE',
                  operator,
                }),
              })
            }
            finalizeReturnResults()
            return { ok: true }
          },

          createDeliveryFailedReturn: ({ outboundNo, operator }) => {
            const result = applyDeliveryFailedReturn(get(), { outboundNo, operator })
            if (!result.ok) return result
            if (result.patch) {
              set({
                ...result.patch,
                auditLogs: appendAudit({
                  refType: 'RETURN',
                  refNo: result.returnNo ?? outboundNo,
                  action: 'RETURN_DELIVERY_FAILED_CREATE',
                  operator,
                  detail: outboundNo,
                }),
              })
            }
            return { ok: true, returnNo: result.returnNo }
          },

          retryReturnResult: (returnNo) => {
            const state = get()
            const result = state.returnResults.find((r) => r.returnNo === returnNo)
            if (!result) return { ok: false, errorKey: 'return.error.resultNotFound' }
            if (result.status === 'SENT') return { ok: true }
            set({
              returnResults: state.returnResults.map((r) =>
                r.returnNo === returnNo ? { ...r, status: 'SENT', attempts: r.attempts + 1, at: nowIso() } : r,
              ),
              auditLogs: appendAudit({
                refType: 'RETURN',
                refNo: returnNo,
                action: 'RETURN_RESULT_RETRY',
                operator: currentOperator(),
              }),
            })
            return { ok: true }
          },

          simulateReturnResultFailure: (returnNo) => {
            const state = get()
            const result = state.returnResults.find((candidate) => candidate.returnNo === returnNo)
            if (!result) return { ok: false, errorKey: 'return.error.resultNotFound' }
            set({
              returnResults: state.returnResults.map((candidate) =>
                candidate.returnNo === returnNo ? { ...candidate, status: 'FAILED', at: nowIso() } : candidate,
              ),
              auditLogs: appendAudit({
                refType: 'RETURN',
                refNo: returnNo,
                action: 'RETURN_RESULT_SIMULATE_FAILURE',
                operator: currentOperator(),
              }),
            })
            return { ok: true }
          },

          bindContainer: ({ warehouseCode, customerId, containerNo, operator, inboundNo }) => {
            const result = bindContainerAction(
              get(),
              { warehouseCode, customerId, containerNo, operator, inboundNo },
              operator,
            )
            if (!result.ok) return result
            set({ ...result.patch })
            return { ok: true }
          },

          releaseEmptyContainer: ({ warehouseCode, containerNo, inboundNo }) => {
            const result = releaseEmptyContainerAction(
              get(),
              { warehouseCode, containerNo, inboundNo },
              currentOperator(),
            )
            if (!result.ok) return result
            if (result.patch) set({ ...result.patch })
            return { ok: true }
          },

          createContainer: (input) => {
            const result = createContainerAction(get(), input, currentOperator())
            if (!result.ok) return result
            set({
              ...result.patch,
              auditLogs: appendAudit({
                refType: 'MASTER',
                refNo: `${input.warehouseCode}/${input.containerNo}`,
                action: 'CONTAINER_SAVE',
                operator: currentOperator(),
                detail: 'CREATE',
              }),
            })
            return { ok: true }
          },

          updateContainer: (input) => {
            const result = updateContainerAction(get(), input, currentOperator())
            if (!result.ok) return result
            set({
              ...result.patch,
              auditLogs: appendAudit({
                refType: 'MASTER',
                refNo: `${input.warehouseCode}/${input.containerNo}`,
                action: 'CONTAINER_SAVE',
                operator: currentOperator(),
                detail: 'UPDATE',
              }),
            })
            return { ok: true }
          },

          setContainerStatus: (input) => {
            const result = setContainerStatusAction(get(), input, currentOperator())
            if (!result.ok) return result
            set({
              ...result.patch,
              auditLogs: appendAudit({
                refType: 'MASTER',
                refNo: `${input.warehouseCode}/${input.containerNo}`,
                action: 'CONTAINER_SAVE',
                operator: currentOperator(),
                detail: input.status,
              }),
            })
            return { ok: true }
          },

          mockPushMasterData: ({ masterType, ownerCode, skuCode }) => {
            const state = get()
            const at = nowIso()
            const owner = state.customerMasters.find((c) => c.code === ownerCode)
            const sku = owner
              ? state.skuMasters.find((m) => m.customerId === owner.id && m.code === skuCode)
              : undefined
            const rejected = (reason: string) => {
              const message: MasterPushMessage = {
                id: uid('MSG-MASTER'),
                masterType,
                ownerCode,
                skuCode,
                status: 'REJECTED',
                reason,
                at,
              }
              set({
                masterMessages: [message, ...state.masterMessages],
                auditLogs: appendAudit({
                  refType: 'MASTER',
                  refNo: skuCode ? `${ownerCode}/${skuCode}` : ownerCode,
                  action: 'MASTER_MOCK_PUSH',
                  operator: currentOperator(),
                  detail: `REJECTED ${reason}`,
                }),
              })
              return { ok: false as const, errorKey: `masterPush.error.${reason}` }
            }
            if (!owner || owner.status !== 'ENABLED') return rejected('ownerInvalid')
            if (masterType === 'SKU' && (!sku || sku.status !== 'ENABLED')) return rejected('skuInvalid')
            const message: MasterPushMessage = {
              id: uid('MSG-MASTER'),
              masterType,
              ownerCode,
              skuCode,
              status: 'ACCEPTED',
              at,
            }
            set({
              customerMasters:
                masterType === 'OWNER'
                  ? state.customerMasters.map((c) =>
                      c.code === ownerCode ? { ...c, lastSyncAt: at, updatedAt: at } : c,
                    )
                  : state.customerMasters,
              skuMasters:
                masterType === 'SKU' && sku
                  ? state.skuMasters.map((m) =>
                      m.ownerCode === owner.code && m.code === sku.code
                        ? { ...m, updatedAt: at, updatedBy: 'oms-mock' }
                        : m,
                    )
                  : state.skuMasters,
              masterMessages: [message, ...state.masterMessages],
              auditLogs: appendAudit({
                refType: 'MASTER',
                refNo: skuCode ? `${ownerCode}/${skuCode}` : ownerCode,
                action: 'MASTER_MOCK_PUSH',
                operator: currentOperator(),
                detail: 'ACCEPTED',
              }),
            })
            return { ok: true }
          },

          mockReturnForecast: (input) => {
            const state = get()
            if (!input.upstreamNo.trim()) return { ok: false, errorKey: 'return.error.upstreamRequired' }
            if (input.sourceType === 'CUSTOMER' && !input.trackingNo?.trim()) {
              return { ok: false, errorKey: 'return.error.trackingRequired' }
            }
            if (input.sourceType === 'PLATFORM' && !input.platformReturnNo?.trim()) {
              return { ok: false, errorKey: 'return.error.platformReturnRequired' }
            }
            if (!Number.isInteger(input.plannedQty) || input.plannedQty <= 0) {
              return { ok: false, errorKey: 'return.error.qtyInvalid' }
            }
            if (input.sourceType === 'DELIVERY_FAILED' && !input.originalOutboundNo?.trim()) {
              return { ok: false, errorKey: 'return.error.originalOutboundRequired' }
            }
            if (input.sourceType === 'DELIVERY_FAILED') {
              const outbound = state.outboundOrders.find(
                (o) => o.no.toUpperCase() === input.originalOutboundNo?.trim().toUpperCase(),
              )
              if (!outbound) return { ok: false, errorKey: 'return.error.outboundNotFound' }
              if (outbound.type !== 'B2C') return { ok: false, errorKey: 'return.error.outboundNotB2C' }
              if (outbound.status !== 'SHIPPED') return { ok: false, errorKey: 'return.error.outboundNotShipped' }
            }
            const customer = state.customerMasters.find((c) => c.id === input.customerId && c.status === 'ENABLED')
            const sku = customer
              ? state.skuMasters.find(
                  (m) => m.customerId === input.customerId && m.code === input.skuCode && m.status === 'ENABLED',
                )
              : undefined
            if (!customer || !sku) return { ok: false, errorKey: 'return.error.skuInvalid' }
            const dup = state.returnOrders.find(
              (o) => o.sourceType === input.sourceType && o.upstreamNo === input.upstreamNo.trim(),
            )
            if (dup) return { ok: true, returnNo: dup.returnNo }
            const at = nowIso()
            const returnNo = nextDocNo(
              'RT',
              state.returnOrders.map((o) => o.returnNo),
              at,
            )
            const order: ReturnOrder = recomputeReturnOrder({
              returnNo,
              warehouseCode: input.warehouseCode,
              customerId: input.customerId,
              sourceType: input.sourceType,
              upstreamNo: input.upstreamNo.trim(),
              trackingNo: input.trackingNo?.trim() || undefined,
              originalOutboundNo: input.originalOutboundNo?.trim() || undefined,
              platformReturnNo: input.platformReturnNo?.trim() || undefined,
              returnReason: input.returnReason?.trim() || undefined,
              creationMethod: 'FORECAST',
              originalSalesNo: input.originalSalesNo?.trim() || undefined,
              originalTrackingNo: input.originalTrackingNo?.trim() || undefined,
              remark: input.remark?.trim() || undefined,
              status: 'PENDING_RECEIVE',
              items: [
                {
                  lineNo: 1,
                  skuCode: input.skuCode,
                  plannedQty: input.plannedQty,
                  receivedQty: 0,
                  goodQty: 0,
                  defectQty: 0,
                  rejectedQty: 0,
                  putawayQty: 0,
                  status: 'PENDING_RECEIVE',
                },
              ],
              createdAt: at,
              updatedAt: at,
            })
            set({
              returnOrders: [order, ...state.returnOrders],
              auditLogs: appendAudit({
                refType: 'RETURN',
                refNo: returnNo,
                action: 'RETURN_MOCK_FORECAST',
                operator: currentOperator(),
                detail: input.upstreamNo,
              }),
            })
            return { ok: true, returnNo }
          },

          cancelReturnOrder: (returnNo, reason) => {
            const state = get()
            const order = state.returnOrders.find((o) => o.returnNo === returnNo)
            if (!order) return { ok: false, errorKey: 'return.error.notFound' }
            if (order.status === 'CANCELLED' || order.status === 'COMPLETED') {
              return { ok: false, errorKey: 'return.error.cancelBlocked' }
            }
            if (order.items.some((l) => l.receivedQty > 0)) {
              return { ok: false, errorKey: 'return.error.cancelBlocked' }
            }
            const at = nowIso()
            const next = recomputeReturnOrder({
              ...order,
              status: 'CANCELLED',
              cancelledAt: at,
              cancelReason: reason?.trim() || undefined,
              updatedAt: at,
            })
            set({
              returnOrders: state.returnOrders.map((o) => (o.returnNo === returnNo ? next : o)),
              auditLogs: appendAudit({
                refType: 'RETURN',
                refNo: returnNo,
                action: 'RETURN_CANCEL',
                operator: currentOperator(),
                detail: reason,
              }),
            })
            return { ok: true }
          },

          submitReceipt: ({ inboundNo, containers, operator }) => {
            const result = applyReceipt(get(), { inboundNo, containers, operator })
            if (!result.ok) return result
            const boxes = containers.filter((c) => c.lines.length > 0)
            set({
              ...result.patch,
              auditLogs: appendAudit({
                refType: 'INBOUND',
                refNo: inboundNo,
                action: 'INBOUND_RECEIVE',
                operator,
                detail: `${boxes.map((c) => (c.bulkPiece ? 'bulk' : c.containerNo)).join(', ')} · ${boxes.reduce((s, c) => s + c.lines.length, 0)} lines`,
              }),
            })
            finalizeInboundResults()
            return result.warnings?.length ? { ok: true, warnings: result.warnings } : { ok: true }
          },

          submitContainerReceipt: ({ inboundNo, containerNo, bulkPiece, lines, operator }) => {
            const state = get()
            const result = applyContainerReceipt(state, { inboundNo, containerNo, bulkPiece, lines, operator })
            if (!result.ok) return result
            set({
              ...result.patch,
              auditLogs: appendAudit({
                refType: 'INBOUND',
                refNo: inboundNo,
                action: 'INBOUND_RECEIVE',
                operator,
                detail: `container ${containerNo ?? 'bulk'} · ${lines.length} lines`,
              }),
            })
            finalizeInboundResults()
            return { ok: true }
          },

          savePutawayLine: ({ putawayNo, locationCode, planLineNo, qty, serialNos, operator }) => {
            const result = applySavePutawayLine(get(), { putawayNo, locationCode, planLineNo, qty, serialNos })
            if (!result.ok) return result
            set({
              ...result.patch,
              auditLogs: appendAudit({
                refType: 'PUTAWAY',
                refNo: putawayNo,
                action: 'PUTAWAY_SAVE',
                operator,
                detail: `#${planLineNo} ×${qty} → ${locationCode.toUpperCase()}`,
              }),
            })
            return { ok: true }
          },

          removePutawayLine: ({ putawayNo, actualLineNo, operator }) => {
            const result = applyRemovePutawayLine(get(), { putawayNo, actualLineNo })
            if (!result.ok) return result
            set({
              ...result.patch,
              auditLogs: appendAudit({
                refType: 'PUTAWAY',
                refNo: putawayNo,
                action: 'PUTAWAY_REMOVE',
                operator,
                detail: `#${result.removed!.planLineNo} @ ${result.removed!.locationCode}`,
              }),
            })
            return { ok: true }
          },

          submitPutawayOrder: ({ putawayNo, operator }) => {
            const result = applySubmitPutawayOrder(get(), { putawayNo, operator })
            if (!result.ok) return result
            /** 已完成单的重复提交没有 patch，不重复写操作日志和回传结果 */
            if (!result.patch) return { ok: true }
            set({
              ...result.patch,
              auditLogs: appendAudit({
                refType: 'PUTAWAY',
                refNo: putawayNo,
                action: 'PUTAWAY',
                operator,
                detail: `${result.order!.actualLines.length} lines`,
              }),
            })
            finalizeInboundResults()
            finalizeReturnResults()
            return { ok: true }
          },

          confirmPutawayEntry: ({ putawayNo, placements, operator }) => {
            const result = applyConfirmPutawayEntry(get(), { putawayNo, placements, operator })
            if (!result.ok) return result
            if (!result.patch) return { ok: true }
            /** 日志与分开操作时一致：每条落位一条保存，最后一条提交（新的在前） */
            const saves = placements.map((p) =>
              auditLog({
                refType: 'PUTAWAY',
                refNo: putawayNo,
                action: 'PUTAWAY_SAVE',
                operator,
                detail: `#${p.planLineNo} ×${p.qty} → ${p.locationCode.toUpperCase()}`,
              }),
            )
            const submit = auditLog({
              refType: 'PUTAWAY',
              refNo: putawayNo,
              action: 'PUTAWAY',
              operator,
              detail: `${result.order!.actualLines.length} lines`,
            })
            set({ ...result.patch, auditLogs: [submit, ...saves.reverse(), ...get().auditLogs] })
            finalizeInboundResults()
            finalizeReturnResults()
            return { ok: true }
          },

          submitNewSkuMeasure: (input) => {
            const result = applySubmitNewSkuMeasure(get(), input)
            if (!result.ok) return result
            set({
              ...result.patch,
              auditLogs: appendAudit({
                refType: 'INBOUND',
                refNo: result.record.recordNo,
                action: 'NEW_SKU_MEASURE',
                operator: input.operator,
                detail: `${result.record.skuCode} · ${result.record.lengthCm}×${result.record.widthCm}×${result.record.heightCm} cm · ${result.record.grossWeightKg} kg`,
              }),
            })
            return { ok: true, record: result.record }
          },

          registerUnclaimed: (input) => {
            const result = applyRegisterUnclaimed(get(), input)
            if (!result.ok) return result
            set({
              ...result.patch,
              auditLogs: appendAudit({
                refType: 'INBOUND',
                refNo: result.record.registerNo,
                action: 'UNCLAIMED_REGISTER',
                operator: input.operator,
                detail: `${result.record.cartonQty} cartons · ${result.record.trackingNos.length + result.record.cartonMarks.length} clues`,
              }),
            })
            return { ok: true, record: result.record }
          },

          createPutawayRule: (input) => {
            const state = get()
            const normalized = normalizePutawayRule(input)
            const now = nowIso()
            const operator = currentOperator()
            const rule: PutawayRule = {
              ...normalized,
              status: 'ENABLED',
              createdAt: now,
              createdBy: operator,
              updatedAt: now,
              updatedBy: operator,
            }
            const failed = putawayRuleError(
              validatePutawayRule(rule, state.putawayRules, {
                customerName: (id) => state.customerMasters.find((c) => c.id === id)?.name ?? id,
                warehouseName: (code) => state.warehouseMasters.find((w) => w.code === code)?.name ?? code,
              }),
            )
            if (failed) return failed
            set({ putawayRules: [rule, ...state.putawayRules] })
            return { ok: true, code: rule.code }
          },

          updatePutawayRule: (code, input) => {
            const state = get()
            const current = state.putawayRules.find((rule) => rule.code === code)
            if (!current) return { ok: false, errorKey: 'putawayRule.errors.notFound' }
            const normalized = normalizePutawayRule(input)
            const rule: PutawayRule = {
              ...current,
              ...normalized,
              code: current.code,
              warehouseCode: current.warehouseCode,
              updatedAt: nowIso(),
              updatedBy: currentOperator(),
            }
            const failed = putawayRuleError(
              validatePutawayRule(rule, state.putawayRules, {
                excludeCode: current.code,
                customerName: (id) => state.customerMasters.find((c) => c.id === id)?.name ?? id,
                warehouseName: (code) => state.warehouseMasters.find((w) => w.code === code)?.name ?? code,
              }),
            )
            if (failed) return failed
            set({ putawayRules: state.putawayRules.map((candidate) => (candidate.code === code ? rule : candidate)) })
            return { ok: true }
          },

          setPutawayRuleStatus: (code, status): ActionResult => {
            const state = get()
            const current = state.putawayRules.find((rule) => rule.code === code)
            if (!current) return { ok: false, errorKey: 'putawayRule.errors.notFound' }
            if (current.status === status) return { ok: true }
            if (status === 'ENABLED') {
              const failed = putawayRuleError(
                validatePutawayRule({ ...current, status }, state.putawayRules, {
                  excludeCode: current.code,
                  customerName: (id) => state.customerMasters.find((c) => c.id === id)?.name ?? id,
                  warehouseName: (code) => state.warehouseMasters.find((w) => w.code === code)?.name ?? code,
                }),
              )
              if (failed) return failed
            }
            set({
              putawayRules: state.putawayRules.map((candidate) =>
                candidate.code === code
                  ? { ...candidate, status, updatedAt: nowIso(), updatedBy: currentOperator() }
                  : candidate,
              ),
            })
            return { ok: true }
          },

          createWaveRule: (input) => {
            const state = get()
            const now = nowIso()
            const operator = currentOperator()
            const rule: WaveRule = {
              ...input,
              createdAt: now,
              createdBy: operator,
              updatedAt: now,
              updatedBy: operator,
            }
            const failed = validateWaveRule(rule, state.waveRules)
            if (failed) return { ok: false, ...failed }
            set({ waveRules: [rule, ...state.waveRules] })
            return { ok: true, code: rule.code }
          },

          updateWaveRule: (code, input) => {
            const state = get()
            const current = state.waveRules.find((rule) => rule.code === code)
            if (!current) return { ok: false, errorKey: 'waveRule.errors.notFound' }
            const rule: WaveRule = {
              ...current,
              ...input,
              code: current.code,
              warehouseCode: current.warehouseCode,
              updatedAt: nowIso(),
              updatedBy: currentOperator(),
            }
            const failed = validateWaveRule(rule, state.waveRules, code)
            if (failed) return { ok: false, ...failed }
            set({ waveRules: state.waveRules.map((candidate) => (candidate.code === code ? rule : candidate)) })
            return { ok: true }
          },

          setWaveRuleStatus: (code, status) => {
            const state = get()
            const current = state.waveRules.find((rule) => rule.code === code)
            if (!current) return { ok: false, errorKey: 'waveRule.errors.notFound' }
            if (current.status === status) return { ok: true }
            set({
              waveRules: state.waveRules.map((candidate) =>
                candidate.code === code
                  ? { ...candidate, status, updatedAt: nowIso(), updatedBy: currentOperator() }
                  : candidate,
              ),
            })
            return { ok: true }
          },

          createAllocationRule: (input) => {
            const state = get()
            const now = nowIso()
            const operator = currentOperator()
            const rule: AllocationRule = {
              ...input,
              createdAt: now,
              createdBy: operator,
              updatedAt: now,
              updatedBy: operator,
            }
            const failed = validateAllocationRule(rule, state.allocationRules)
            if (failed) return { ok: false, ...failed }
            set({ allocationRules: [rule, ...state.allocationRules] })
            return { ok: true, code: rule.code }
          },

          updateAllocationRule: (code, input) => {
            const state = get()
            const current = state.allocationRules.find((rule) => rule.code === code)
            if (!current) return { ok: false, errorKey: 'allocationRule.errors.notFound' }
            const rule: AllocationRule = {
              ...current,
              ...input,
              code: current.code,
              warehouseCode: current.warehouseCode,
              updatedAt: nowIso(),
              updatedBy: currentOperator(),
            }
            const failed = validateAllocationRule(rule, state.allocationRules, code)
            if (failed) return { ok: false, ...failed }
            set({
              allocationRules: state.allocationRules.map((candidate) => (candidate.code === code ? rule : candidate)),
            })
            return { ok: true }
          },

          setAllocationRuleStatus: (code, status) => {
            const state = get()
            const current = state.allocationRules.find((rule) => rule.code === code)
            if (!current) return { ok: false, errorKey: 'allocationRule.errors.notFound' }
            if (current.status === status) return { ok: true }
            set({
              allocationRules: state.allocationRules.map((candidate) =>
                candidate.code === code
                  ? { ...candidate, status, updatedAt: nowIso(), updatedBy: currentOperator() }
                  : candidate,
              ),
            })
            return { ok: true }
          },
        },
        get,
        set,
      )
    },
    {
      name: DB_NAME,
      // 修改 seed.ts 或数据结构后把版本号 +1，并按本次变更决定迁移旧数据或重建种子。
      /** 36：按品质库存与仓库级SN台账；37：容器库存维度；38：库存明细生产日期按唯一原始证据回填；39：上架规则接管推荐库位；40：移除候选库位限制条件，改为系统硬约束；41：方式4改为最近一次上架库位，库区增加混放/电池策略；42：第7讲入库串讲演示数据；43：第8讲出库串讲演示订单；45：波次规则改为可维护配置；46：出库分配规则（库存周转 + 库位分配）配置与试算；47：出库列表演示单（多货主、单品单件/单品多件、多库位）；48：演示单创建时间改到美西仓当地 11 月 6 日；49：改用演示时钟，旧数据是按真实日期写的，与新时钟对不上，备份后重建；50：作业库位并入库位资料，补效期样例的允许入库天数，保留已有单据；51：深圳自营仓纳入一期，补仓库资料、演示单据和单据上的业务字段，保留已有单据；52：深圳仓补上线前已在库的演示库存，没有 WMS批次号的旧库存补号，保留已有单据；53：盘盈新增的库存生成 WMS批次号，旧的盘盈库存补号。 */
      version: DB_VERSION,
      migrate: (_persisted: unknown, fromVersion: number) => {
        if (fromVersion < 36) {
          if (typeof localStorage !== 'undefined' && !localStorage.getItem('qs-wms-demo-db-before-inventory-v36')) {
            localStorage.setItem(
              'qs-wms-demo-db-before-inventory-v36',
              JSON.stringify({ state: _persisted, version: fromVersion }),
            )
          }
          return createSeedData() as unknown as typeof _persisted
        }
        let persisted = _persisted
        if (fromVersion < 37) persisted = migrateContainerReferences(persisted)
        if (fromVersion < 38) persisted = migrateInventoryProductionDates(persisted)
        // 39：推荐口径从货主配置改为上架规则，旧单的推荐快照需要按新规则重算
        // 40：规则行移除候选库位限制条件，需要按新种子重建
        // 41：方式4改最近一次上架库位，库区增加混放/电池策略
        // 42：补第7讲入库串讲演示数据，需要按新种子重建
        // 43：补第8讲出库串讲演示订单，需要按新种子重建
        if (fromVersion < 44) return createSeedData() as unknown as typeof _persisted
        // 45：新增波次规则配置，只补规则种子，不动已有单据
        if (fromVersion < 45) persisted = { ...(persisted as object), waveRules: createWaveRules() }
        // 46：新增出库分配规则配置，只补规则种子，不动已有单据
        if (fromVersion < 46) persisted = { ...(persisted as object), allocationRules: createAllocationRules() }
        // 47–48：出库列表演示单，以及创建时间改到美西仓当天，库存和单据一起重放
        if (fromVersion < 48) return createSeedData() as unknown as typeof _persisted
        // 49：旧数据里有按真实日期写的单据，也可能已把演示用临期商品转成不良品；留一份备份后重建
        if (fromVersion < 49) {
          try {
            localStorage.setItem(
              'qs-wms-demo-db-before-clock-v49',
              JSON.stringify({ state: _persisted, version: fromVersion }),
            )
          } catch {
            // 备份写不下时不阻断升级
          }
          return createSeedData() as unknown as typeof _persisted
        }
        // 50：作业库位并入库位资料，只补资料，不动单据和库存
        if (fromVersion < 50) persisted = migrateLocationMasters(persisted)
        // 51：补深圳仓和单据业务字段
        if (fromVersion < 51) persisted = migrateDomesticWarehouse(persisted)
        // 52：补深圳仓上线前已在库的货，并给旧库存补 WMS批次号；已有单据和数量不动
        if (fromVersion < 52) persisted = migrateDomesticOpeningStock(persisted)
        // 53：盘盈新增的库存也要有 WMS批次号，52 里已确认的盘盈补号；数量不动
        if (fromVersion < 53) persisted = migrateMissingWmsBatchNos(persisted)
        return persisted as typeof _persisted
      },
      // satisfies：SeedData 加了字段却忘了存，这里会编译报错（启动时不再重造种子，漏存就会丢）
      partialize: (s) =>
        ({
        serialStocks: s.serialStocks,
        outboundOrders: s.outboundOrders,
        outboundWaves: s.outboundWaves,
        outboundPickTasks: s.outboundPickTasks,
        outboundVerifications: s.outboundVerifications,
        outboundPutbacks: s.outboundPutbacks,
        outboundHandovers: s.outboundHandovers,
        skuAllocationControls: s.skuAllocationControls,
        outboundMessages: s.outboundMessages,
        outboundResults: s.outboundResults,
        inventoryCounts: s.inventoryCounts,
        stockMoves: s.stockMoves,
        warehouses: s.warehouses,
        warehouseMasters: s.warehouseMasters,
        zoneMasters: s.zoneMasters,
        locationMasters: s.locationMasters,
        putawayRules: s.putawayRules,
        waveRules: s.waveRules,
        allocationRules: s.allocationRules,
        carrierMasters: s.carrierMasters,
        channelMasters: s.channelMasters,
        customerMasters: s.customerMasters,
        customers: s.customers,
        skus: s.skus,
        skuMasters: s.skuMasters,
        skuBarcodes: s.skuBarcodes,
        locations: s.locations,
        inbounds: s.inbounds,
        receiptRecords: s.receiptRecords,
        putawayOrders: s.putawayOrders,
        inboundExceptions: s.inboundExceptions,
        inboundMessages: s.inboundMessages,
        inboundResults: s.inboundResults,
        returnMessages: s.returnMessages,
        returnOrders: s.returnOrders,
        returnReceipts: s.returnReceipts,
        returnExceptions: s.returnExceptions,
        returnResults: s.returnResults,
        newSkuRecords: s.newSkuRecords,
        unclaimedRecords: s.unclaimedRecords,
        inventory: s.inventory,
        inventoryLogs: s.inventoryLogs,
        auditLogs: s.auditLogs,
        masterMessages: s.masterMessages,
        containers: s.containers,
      }) satisfies Record<keyof SeedData, unknown>,
    },
  ),
)

// 上面跳过了种子，但本地数据截断或缺字段、没读出来：换回种子，避免白屏
if (!useDb.getState().outboundOrders || !useDb.getState().inventory) useDb.setState(createSeedData())

/** 常用查找：用于表格渲染时把 ID 转成名称 */
/** 商品主数据（含基础资料新模型）转成展示用 Sku；仓内规格字段缺失时按 0 兜底 */
function skuFromMaster(m: SkuMaster): Sku {
  return {
    code: m.code,
    customerId: m.customerId,
    name: m.name,
    barcode: m.primaryBarcode ?? '',
    weightG: Math.round((m.grossWeightKg ?? 0) * 1000),
    lengthCm: m.lengthCm ?? 0,
    widthCm: m.widthCm ?? 0,
    heightCm: m.heightCm ?? 0,
    declaredValue: { amount: 0, currency: 'USD' },
  }
}

export const useLookups = () => {
  const customers = useDb((s) => s.customers)
  const skus = useDb((s) => s.skus)
  const skuMasters = useDb((s) => s.skuMasters)
  return useMemo(() => {
    const customerMap = new Map(customers.map((c) => [c.id, c]))
    const key = (customerId: string, code: string) => `${customerId}::${code}`
    const skuMap = new Map(skus.map((s) => [key(s.customerId, s.code), s]))
    /**
     * 商品编码只在货主内唯一；作业对象都带货主，展示/扫码必须按货主取值。
     * 商品资料是主数据真源，同名 key 覆盖旧 Sku 投影的名称、条码和尺重。
     */
    skuMasters.forEach((m) => {
      const existing = skuMap.get(key(m.customerId, m.code))
      const projected = existing ?? skuFromMaster(m)
      skuMap.set(key(m.customerId, m.code), {
        ...projected,
        name: m.name,
        barcode: m.primaryBarcode ?? projected.barcode,
        ...(m.grossWeightKg != null ? { weightG: Math.round(m.grossWeightKg * 1000) } : {}),
        ...(m.lengthCm != null ? { lengthCm: m.lengthCm } : {}),
        ...(m.widthCm != null ? { widthCm: m.widthCm } : {}),
        ...(m.heightCm != null ? { heightCm: m.heightCm } : {}),
      })
    })
    /** 兼容只传编码的旧调用；同一编码跨货主时不返回名称，避免显示成另一个货主的商品 */
    const byCode = new Map<string, Sku>()
    const ambiguous = new Set<string>()
    skuMap.forEach((s) => {
      const existing = byCode.get(s.code)
      if (existing && existing.customerId !== s.customerId) ambiguous.add(s.code)
      else if (!existing) byCode.set(s.code, s)
    })
    ambiguous.forEach((code) => byCode.delete(code))
    const sku = (code: string, customerId?: string) =>
      (customerId ? skuMap.get(key(customerId, code)) : undefined) ?? byCode.get(code)
    return {
      customerName: (id: string) => customerMap.get(id)?.name ?? id,
      customerCode: (id: string) => customerMap.get(id)?.code ?? id,
      sku,
      skuByOwner: (customerId: string, code: string) => sku(code, customerId),
    }
  }, [customers, skus, skuMasters])
}
