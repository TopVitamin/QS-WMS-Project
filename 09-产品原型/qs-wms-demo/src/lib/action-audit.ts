import { nowIso } from '@/lib/clock'
import type { DbState } from '@/mock/db'
import type { AuditLog } from '@/types/wms'
import type { ReturnMessage } from '@/types/return'
import { useSettings } from '@/stores/settings'
import { outboundAuditRef } from '@/mock/outbound-actions'
import { inventoryAuditRef } from '@/mock/inventory-actions'

type Entry = Omit<AuditLog, 'id' | 'createdAt'>
const uid = () => `AUD-${Date.now()}-${Math.random().toString(36).slice(2)}`

export function auditObject(s: DbState, refType: AuditLog['refType'], refNo: string) {
  switch (refType) {
    case 'INBOUND':
      return (
        s.inbounds.find((o) => o.inboundNo === refNo) ??
        s.newSkuRecords.find((o) => o.recordNo === refNo) ??
        s.unclaimedRecords.find((o) => o.registerNo === refNo)
      )
    case 'RETURN':
      return s.returnOrders.find((o) => o.returnNo === refNo)
    case 'OUTBOUND':
      return s.outboundOrders.find((o) => o.no === refNo)
    case 'PUTAWAY':
      return s.putawayOrders.find((o) => o.putawayNo === refNo)
    case 'PICK_TASK':
      return s.outboundPickTasks.find((o) => o.no === refNo)
    case 'WAVE':
      return s.outboundWaves.find((o) => o.no === refNo)
    case 'PUTBACK':
      return s.outboundPutbacks.find((o) => o.no === refNo)
    case 'STOCKTAKE':
      return s.inventoryCounts.find((o) => o.no === refNo)
    case 'STOCK_MOVE':
      return s.stockMoves.find((o) => o.no === refNo)
    case 'INVENTORY':
      return s.inventory.find((o) => o.id === refNo)
    case 'MASTER':
      return (
        s.skuMasters.find((o) => `${o.ownerCode}/${o.code}` === refNo) ??
        s.containers.find((o) => o.containerNo === refNo) ??
        s.locationMasters.find((o) => o.code === refNo) ??
        s.customerMasters.find((o) => o.code === refNo)
      )
    default:
      return undefined
  }
}
const moduleOf = (ref: AuditLog['refType']): AuditLog['module'] => {
  if (['PUTAWAY', 'INBOUND'].includes(ref)) return 'INBOUND'
  if (['OUTBOUND', 'WAVE', 'PICK_TASK', 'PUTBACK'].includes(ref)) return 'OUTBOUND'
  if (['STOCKTAKE', 'STOCK_MOVE', 'INVENTORY'].includes(ref)) return 'INVENTORY'
  return ref as AuditLog['module']
}
export function auditObjectPath(s: DbState, log: AuditLog, warehouseCode: string): string | undefined {
  const object = auditObject(s, log.refType, log.refNo)
  if (
    !object ||
    !log.warehouseCode ||
    log.warehouseCode !== warehouseCode ||
    ('warehouseCode' in object && object.warehouseCode !== warehouseCode)
  )
    return undefined
  const paths: Partial<Record<AuditLog['refType'], string>> = {
    INBOUND: '/wms/inbound/orders',
    RETURN: '/wms/returns/orders',
    OUTBOUND: '/wms/outbound/orders',
    PUTAWAY: '/wms/inbound/putaway',
    PICK_TASK: '/wms/outbound/pick-tasks',
    WAVE: '/wms/outbound/waves',
    PUTBACK: '/wms/outbound/return-putaway',
    STOCKTAKE: '/wms/inventory/counts',
    STOCK_MOVE: '/wms/inventory/moves',
  }
  return paths[log.refType] ? `${paths[log.refType]}/${encodeURIComponent(log.refNo)}` : undefined
}

/** Capture at the action boundary, including actions whose legacy implementation wrote no log. Historical records are not enriched. */
function masterObject(s: DbState, name: string, args: unknown[]) {
  const input = (args[0] && typeof args[0] === 'object' ? args[0] : {}) as Record<string, unknown>
  const code =
    input.code ?? args[name.includes('Location') || name.includes('Zone') || name.includes('SkuMaster') ? 1 : 0]
  if (name.includes('WarehouseMaster')) return s.warehouseMasters.find((o) => o.code === code)
  if (name.includes('LocationMaster'))
    return s.locationMasters.find((o) => o.code === code && o.warehouseCode === (input.warehouseCode ?? args[0]))
  if (name.includes('ZoneMaster'))
    return s.zoneMasters.find((o) => o.code === code && o.warehouseCode === (input.warehouseCode ?? args[0]))
  if (name.includes('CustomerMaster')) return s.customerMasters.find((o) => o.code === code)
  if (name.includes('SkuMaster')) return s.skuMasters.find((o) => o.code === code && o.ownerCode === args[0])
  if (name.includes('CarrierMaster')) return s.carrierMasters.find((o) => o.code === code)
  if (name.includes('ChannelMaster')) return s.channelMasters.find((o) => o.code === code)
  return undefined
}
function snapshot(object: unknown) {
  if (!object || typeof object !== 'object') return null
  const obj = object as Record<string, unknown>
  const result: Record<string, unknown> = {}
  for (const field of [
    'code',
    'name',
    'status',
    'unit',
    'productForm',
    'snEnabled',
    'batchEnabled',
    'expiryEnabled',
    'remark',
    'receiveClosedAt',
    'receiptCloseFlag',
  ]) {
    if (obj[field] !== undefined) result[field] = obj[field]
  }
  const lines = (obj.items ?? obj.lines ?? obj.actualLines) as Record<string, unknown>[] | undefined
  if (Array.isArray(lines)) {
    result.lines = lines.length
    for (const qty of [
      'plannedQty',
      'demandQty',
      'receivedQty',
      'rejectedQty',
      'putawayQty',
      'pickedQty',
      'verifiedQty',
      'shippedQty',
      'qty',
    ]) {
      if (lines.some((l) => typeof l[qty] === 'number'))
        result[qty] = lines.reduce((n, l) => n + (typeof l[qty] === 'number' ? (l[qty] as number) : 0), 0)
    }
  }
  return result
}
export function withActionAudit(actions: DbState, get: () => DbState, set: (patch: Partial<DbState>) => void): DbState {
  const wrapped = { ...actions }
  for (const name of Object.keys(actions) as (keyof DbState)[]) {
    const original = actions[name]
    if (typeof original !== 'function' || name === 'resetDemo') continue
    const invoke = (...args: unknown[]) => {
      const before = get()
      const result = (original as (...args: unknown[]) => unknown)(...args) as
        | {
            ok?: boolean
            no?: string
            returnNo?: string
            inboundNo?: string
            errorKey?: string
            params?: Record<string, string | number>
          }
        | undefined
      const after = get()
      const input = (args[0] && typeof args[0] === 'object' ? args[0] : {}) as Record<string, unknown>
      const terminal =
        input.terminal ?? (name === 'outboundAction' || name === 'inventoryAction' ? args[2] : undefined) ?? 'WEB'
      const beforeMaster = masterObject(before, name, args)
      const afterMaster = masterObject(after, name, args)
      const inputNo = String(
        input.returnNo ??
          input.putawayNo ??
          input.inboundNo ??
          input.no ??
          input.outboundNo ??
          input.containerNo ??
          (input.ownerCode && input.skuCode ? `${input.ownerCode}/${input.skuCode}` : undefined) ??
          input.code ??
          input.upstreamNo ??
          (typeof args[0] === 'string' ? args[0] : ''),
      )
      let base: Entry = {
        refType: name.toLowerCase().includes('return')
          ? 'RETURN'
          : name.toLowerCase().includes('putaway')
            ? 'PUTAWAY'
            : name.includes('Inbound') ||
                [
                  'submitReceipt',
                  'submitContainerReceipt',
                  'submitNewSkuMeasure',
                  'registerUnclaimed',
                  'confirmReceiptClose',
                ].includes(name)
              ? 'INBOUND'
              : 'MASTER',
        refNo:
          result?.returnNo ?? result?.inboundNo ?? result?.no ?? afterMaster?.code ?? beforeMaster?.code ?? inputNo,
        action: name.toLowerCase().includes('return') ? 'RETURN_MOCK_FORECAST' : 'MASTER_MOCK_PUSH',
        operator: String(input.operator ?? useSettings.getState().operator),
      }
      if (name === 'outboundAction')
        base = {
          ...base,
          ...outboundAuditRef(before, args[0] as Parameters<typeof outboundAuditRef>[1], result?.no),
          action: 'OUTBOUND_ACTION',
          command: String(input.type),
        }
      if (name === 'inventoryAction')
        base = {
          ...base,
          ...inventoryAuditRef(args[0] as Parameters<typeof inventoryAuditRef>[0], result?.no),
          action: 'INVENTORY_ACTION',
        }
      const actionsByMethod: Partial<Record<string, AuditLog['action']>> = {
        mockPushInboundInstruction: 'INBOUND_MOCK_PUSH',
        mockChangeInboundInstruction: 'INBOUND_MOCK_CHANGE',
        mockCancelInboundInstruction: 'INBOUND_MOCK_CANCEL',
        retryInboundResult: 'INBOUND_RESULT_RETRY',
        confirmReceiptClose: 'INBOUND_RECEIPT_CLOSE',
        submitNewSkuMeasure: 'NEW_SKU_MEASURE',
        registerUnclaimed: 'UNCLAIMED_REGISTER',
        mockReturnForecast: 'RETURN_MOCK_FORECAST',
        cancelReturnOrder: 'RETURN_CANCEL',
        receiveReturn: 'RETURN_RECEIVE',
        createDeliveryFailedReturn: 'RETURN_DELIVERY_FAILED_CREATE',
        closeReturnReceipt: 'RETURN_RECEIPT_CLOSE',
        submitReceipt: 'INBOUND_RECEIVE',
        submitContainerReceipt: 'INBOUND_RECEIVE',
        savePutawayLine: 'PUTAWAY_SAVE',
        removePutawayLine: 'PUTAWAY_REMOVE',
        submitPutawayOrder: 'PUTAWAY',
        confirmPutawayEntry: 'PUTAWAY',
      }
      base.action = actionsByMethod[name] ?? base.action
      const newJob =
        after.outboundVerifications.find((v) => !before.outboundVerifications.some((old) => old.no === v.no))?.no ??
        after.outboundPickTasks.find((v) => !before.outboundPickTasks.some((old) => old.no === v.no))?.no ??
        after.outboundPutbacks.find((v) => !before.outboundPutbacks.some((old) => old.no === v.no))?.no ??
        after.receiptRecords.find((v) => !before.receiptRecords.some((old) => old.receiptNo === v.receiptNo))
          ?.receiptNo ??
        after.returnReceipts.find((v) => !before.returnReceipts.some((old) => old.receiptNo === v.receiptNo))?.receiptNo
      const oldIds = new Set(before.auditLogs.map((l) => l.id))
      let newLogs = after.auditLogs.filter((l) => !oldIds.has(l.id))
      if (
        !newLogs.length &&
        result?.ok !== undefined &&
        !(name === 'inventoryAction' && input.type === 'PROCESS_EXPIRED_CONVERSIONS' && result.ok)
      )
        newLogs = [{ ...base, id: uid(), createdAt: nowIso() }]
      const enriched = newLogs.map((log): AuditLog => {
        if (log.module && log.result) return log // nested actions already captured their own context
        const obj =
          afterMaster ??
          auditObject(after, log.refType, log.refNo) ??
          beforeMaster ??
          auditObject(before, log.refType, log.refNo)
        const scope = obj as { warehouseCode?: string; customerId?: string } | undefined
        const previous = snapshot(beforeMaster ?? auditObject(before, log.refType, log.refNo))
        const current = snapshot(afterMaster ?? auditObject(after, log.refType, log.refNo))
        const prev = JSON.stringify(previous)
        const next = JSON.stringify(current)
        const movement = after.inventoryLogs
          .slice(before.inventoryLogs.length)
          .find((l) => l.refNo === log.refNo || l.jobNo === log.refNo)
        return {
          ...log,
          actionName: log.command ?? name,
          module: moduleOf(log.refType),
          result: result?.ok === false ? 'REJECTED' : 'SUCCESS',
          terminal: log.operator === 'SYSTEM' ? 'SYSTEM' : (terminal as AuditLog['terminal']),
          warehouseCode:
            scope?.warehouseCode ??
            movement?.warehouseCode ??
            (typeof input.warehouseCode === 'string' ? input.warehouseCode : useSettings.getState().warehouseCode),
          customerId:
            scope?.customerId ??
            movement?.customerId ??
            (typeof input.customerId === 'string' ? input.customerId : undefined),
          jobNo: movement?.jobNo ?? newJob,
          resultNote: result?.errorKey,
          resultParams: result?.params,
          changeSummary:
            prev !== next ? JSON.stringify({ before: previous ?? null, after: current ?? null }) : undefined,
        }
      })
      const patch: Partial<DbState> = {}
      if (enriched.length)
        patch.auditLogs = [...enriched, ...after.auditLogs.filter((l) => !newLogs.some((n) => n.id === l.id))]
      if (
        ['mockReturnForecast', 'cancelReturnOrder', 'createDeliveryFailedReturn'].includes(name) &&
        result?.ok !== undefined
      ) {
        const returnNo = result.returnNo ?? (name === 'cancelReturnOrder' ? inputNo : undefined)
        const order = after.returnOrders.find((o) => o.returnNo === returnNo)
        const message: ReturnMessage = {
          id: `RT-MSG-${uid()}`,
          at: nowIso(),
          action:
            name === 'cancelReturnOrder' ? 'CANCEL' : name === 'mockReturnForecast' ? 'CREATE' : 'DELIVERY_FAILED',
          status: result.ok ? 'ACCEPTED' : 'REJECTED',
          returnNo,
          upstreamNo: order?.upstreamNo ?? (typeof input.upstreamNo === 'string' ? input.upstreamNo : inputNo),
          warehouseCode:
            order?.warehouseCode ?? (typeof input.warehouseCode === 'string' ? input.warehouseCode : undefined),
          customerId: order?.customerId ?? (typeof input.customerId === 'string' ? input.customerId : undefined),
          errorKey: result.errorKey,
        }
        patch.returnMessages = [message, ...(after.returnMessages ?? [])]
      }
      if (Object.keys(patch).length) set(patch)
      return result
    }
    ;(wrapped as unknown as Record<string, unknown>)[name] = invoke
  }
  return wrapped
}
