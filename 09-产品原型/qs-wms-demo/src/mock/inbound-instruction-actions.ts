import { nextDocNo } from '@/lib/doc-no'
import { recomputeInboundOrder } from '@/lib/inbound-derive'
import { findSkuMaster } from '@/lib/sku-master'
import { isInboundArrivalMethod, type InboundMessage, type InboundMessageAction } from '@/types/inbound'
import type { AuditLog, InboundOrder, InboundOrderLine } from '@/types/wms'
import type { SeedData } from './seed'

type Params = Record<string, string | number>
type Result = { ok: true; inboundNo?: string } | { ok: false; errorKey: string; params?: Params }
interface Outcome {
  result: Result
  patch?: Partial<Pick<SeedData, 'inbounds' | 'inboundMessages' | 'auditLogs'>>
}
type PlanItem = { skuCode: string; plannedQty: number }

export interface MockPushInboundInput {
  customerId: string
  warehouseCode: string
  bizType: InboundOrder['bizType']
  upstreamNo: string
  /** 上游消息标识；页面推送不填，按新消息处理 */
  messageId?: string
  /** 完整 Mock 台用 items；保留 skuCode/plannedQty 兼容旧的单行快速推单 */
  items?: PlanItem[]
  skuCode?: string
  plannedQty?: number
  messageSource?: string
  cartonMarks?: string[]
  arrivalMethod?: InboundOrder['arrivalMethod']
  containerNo?: string
  trackingNos?: string
  etaAt?: string
}

export interface InboundRequestInput {
  inboundNo: string
  messageId?: string
  /** 预期对象版本；页面操作不填，按当前版本提交 */
  version?: number
}

const DEFAULT_SOURCE = 'OMS Mock'
const uid = (prefix: string) => `${prefix}-${Date.now().toString(36)}-${Math.random().toString(36).slice(2, 7)}`
const sourceOf = (o: { messageSource?: string }) => o.messageSource ?? DEFAULT_SOURCE
/** 种子与旧数据没有版本号，按新建后的第 1 版处理 */
const versionOf = (o: InboundOrder) => o.instructionVersion ?? 1

const planLines = (items: PlanItem[]): InboundOrderLine[] =>
  items.map((item, i) => ({
    lineNo: i + 1,
    skuCode: item.skuCode,
    plannedQty: item.plannedQty,
    receivedQty: 0,
    rejectedQty: 0,
    goodQty: 0,
    defectQty: 0,
    putawayQty: 0,
    status: 'PENDING_RECEIVE',
  }))

const badItems = (items: PlanItem[]) =>
  items.length === 0 ||
  new Set(items.map((i) => i.skuCode)).size !== items.length ||
  items.some((i) => !Number.isInteger(i.plannedQty) || i.plannedQty <= 0)

/** 只比较上游给出的业务内容；同一单号再次下发时用来判断是重发还是改了内容 */
const contentOf = (o: {
  customerId: string
  warehouseCode: string
  items: PlanItem[]
}): string =>
  JSON.stringify([
    o.customerId,
    o.warehouseCode,
    o.items.map((i) => [i.skuCode, i.plannedQty]).sort((a, b) => String(a[0]).localeCompare(String(b[0]))),
  ])

function audit(refNo: string, action: AuditLog['action'], operator: string, at: string, detail?: string): AuditLog {
  return { id: uid('AUD'), refType: 'INBOUND', refNo, action, operator, detail, createdAt: at }
}

/** 生成留痕：受理与拒绝都记一条消息，拒绝时不改单据 */
function recorder(
  state: SeedData,
  base: { action: InboundMessageAction; upstreamNo: string; version: number; messageId?: string; fingerprint: string },
  at: string,
) {
  const message = (extra: Partial<InboundMessage> & Pick<InboundMessage, 'status'>): InboundMessage[] => [
    {
      id: base.messageId ?? uid(`MSG-${base.action}`),
      upstreamNo: base.upstreamNo,
      version: base.version,
      action: base.action,
      fingerprint: base.fingerprint,
      at,
      ...extra,
    },
    ...state.inboundMessages,
  ]
  return {
    accept: (inboundNo: string) => message({ status: 'ACCEPTED', inboundNo }),
    reject: (errorKey: string, params?: Params, inboundNo?: string): Outcome => ({
      result: { ok: false, errorKey, params },
      patch: { inboundMessages: message({ status: 'REJECTED', errorKey, params, inboundNo }) },
    }),
    /** 原标识已被占用，冲突记录另取一个标识 */
    conflict: (inboundNo?: string): Outcome => {
      const errorKey = 'inbound.messageConflict'
      const id = uid(`MSG-${base.action}-CONFLICT`)
      return {
        result: { ok: false, errorKey },
        patch: { inboundMessages: message({ id, status: 'REJECTED', errorKey, inboundNo }) },
      }
    },
  }
}

/** 同一消息标识：内容相同返回原结论，不重复处理；内容不同记一条冲突，不覆盖原消息 */
function replay(
  state: SeedData,
  messageId: string | undefined,
  fingerprint: string,
  log: ReturnType<typeof recorder>,
): Outcome | undefined {
  const prior = messageId ? state.inboundMessages.find((m) => m.id === messageId) : undefined
  if (!prior) return undefined
  if (prior.fingerprint && prior.fingerprint !== fingerprint) return log.conflict(prior.inboundNo)
  return {
    result:
      prior.status === 'ACCEPTED'
        ? { ok: true, inboundNo: prior.inboundNo }
        : { ok: false, errorKey: prior.errorKey ?? 'inbound.changeBlocked', params: prior.params },
  }
}

const versionIssue = (order: InboundOrder, expected: number): { errorKey: string; params: Params } | undefined => {
  const current = versionOf(order)
  if (expected === current) return undefined
  return {
    errorKey: expected < current ? 'inbound.versionStale' : 'inbound.versionAhead',
    params: { expected, current },
  }
}

/** 新建入库指令：按来源＋业务类型＋上游单号定位；不合格整单拒绝并留下拒收记录 */
export function pushInboundInstruction(
  state: SeedData,
  input: MockPushInboundInput,
  operator: string,
  at: string,
): Outcome {
  /** 页面必填没填完，还不算一条上游消息，不留痕 */
  if (!input.customerId) return { result: { ok: false, errorKey: 'inbound.mock.ownerRequired' } }
  const upstreamNo = input.upstreamNo.trim()
  if (!upstreamNo) return { result: { ok: false, errorKey: 'inbound.mock.upstreamRequired' } }

  const items = input.items?.length
    ? input.items
    : input.skuCode && input.plannedQty
      ? [{ skuCode: input.skuCode, plannedQty: input.plannedQty }]
      : []
  const content = contentOf({ ...input, items })
  const fingerprint = JSON.stringify(['CREATE', sourceOf(input), input.bizType, upstreamNo, content])
  const log = recorder(
    state,
    { action: 'CREATE', upstreamNo, version: 0, messageId: input.messageId, fingerprint },
    at,
  )
  const seen = replay(state, input.messageId, fingerprint, log)
  if (seen) return seen

  /** 已建过单：内容一致返回原单，不新增；内容不同要走变更指令 */
  const existing = state.inbounds.find(
    (o) => sourceOf(o) === sourceOf(input) && o.bizType === input.bizType && o.upstreamNo === upstreamNo,
  )
  if (existing) {
    if ((existing.createContent ?? contentOf(existing)) !== content)
      return log.reject('inbound.instructionConflict', { no: existing.inboundNo }, existing.inboundNo)
    return { result: { ok: true, inboundNo: existing.inboundNo } }
  }

  if (input.arrivalMethod !== undefined && !isInboundArrivalMethod(input.arrivalMethod))
    return log.reject('alignment.invalidArrivalMethod')
  if (!state.warehouseMasters.some((w) => w.code === input.warehouseCode && w.status === 'ENABLED'))
    return log.reject('inbound.mock.warehouseInvalid')
  const owner = state.customerMasters.find((c) => c.id === input.customerId)
  if (owner?.status !== 'ENABLED') return log.reject('inbound.mock.ownerInvalid')
  if (badItems(items)) return log.reject('inbound.mock.qtyInvalid')
  if (items.some((i) => findSkuMaster(state.skuMasters, owner.code, i.skuCode)?.status !== 'ENABLED'))
    return log.reject('inbound.mock.skuInvalid')

  const inboundNo = nextDocNo(
    'IB',
    state.inbounds.map((o) => o.inboundNo),
  )
  const order = recomputeInboundOrder({
    inboundNo,
    customerId: input.customerId,
    warehouseCode: input.warehouseCode,
    bizType: input.bizType,
    upstreamNo,
    messageSource: sourceOf(input),
    instructionVersion: 1,
    createContent: content,
    cartonMarks: input.cartonMarks,
    arrivalMethod: input.arrivalMethod,
    containerNo: input.containerNo,
    trackingNos: input.trackingNos,
    etaAt: input.etaAt,
    receiptCloseFlag: 'NOT_CONFIRMED',
    status: 'PENDING_RECEIVE',
    items: planLines(items),
    createdAt: at,
    updatedAt: at,
  })
  return {
    result: { ok: true, inboundNo },
    patch: {
      inbounds: [order, ...state.inbounds],
      inboundMessages: log.accept(inboundNo),
      auditLogs: [audit(inboundNo, 'INBOUND_MOCK_PUSH', operator, at, input.upstreamNo), ...state.auditLogs],
    },
  }
}

/** 明细变更：先核对版本，再看单据是否还没有任何实收或拒收 */
export function changeInboundInstruction(
  state: SeedData,
  input: InboundRequestInput & { items: PlanItem[] },
  operator: string,
  at: string,
): Outcome {
  const order = state.inbounds.find((o) => o.inboundNo === input.inboundNo)
  if (!order) return { result: { ok: false, errorKey: 'error.inboundNotFound' } }
  const version = input.version ?? versionOf(order)
  const fingerprint = JSON.stringify(['CHANGE', order.inboundNo, version, input.items])
  const log = recorder(
    state,
    { action: 'CHANGE', upstreamNo: order.upstreamNo, version, messageId: input.messageId, fingerprint },
    at,
  )
  const seen = replay(state, input.messageId, fingerprint, log)
  if (seen) return seen
  const reject = (errorKey: string, params?: Params) => log.reject(errorKey, params, order.inboundNo)

  const stale = versionIssue(order, version)
  if (stale) return reject(stale.errorKey, stale.params)
  if (order.status !== 'PENDING_RECEIVE' || order.items.some((l) => l.receivedQty > 0 || l.rejectedQty > 0))
    return reject('inbound.changeBlocked')
  if (badItems(input.items)) return reject('inbound.changeInvalid')
  if (
    input.items.some(
      (i) =>
        state.skuMasters.find((m) => m.customerId === order.customerId && m.code === i.skuCode)?.status !== 'ENABLED',
    )
  )
    return reject('inbound.changeSkuInvalid')

  const next = recomputeInboundOrder({
    ...order,
    /** 种子单没存建单内容：变更前先记下，之后重发原新建指令仍能认出来 */
    createContent: order.createContent ?? contentOf(order),
    instructionVersion: version + 1,
    items: planLines(input.items),
    updatedAt: at,
  })
  return {
    result: { ok: true },
    patch: {
      inbounds: state.inbounds.map((o) => (o.inboundNo === order.inboundNo ? next : o)),
      inboundMessages: log.accept(order.inboundNo),
      auditLogs: [
        audit(order.inboundNo, 'INBOUND_MOCK_CHANGE', operator, at, `${input.items.length} lines`),
        ...state.auditLogs,
      ],
    },
  }
}

/** 取消：整单零实收才受理；已取消的再次取消不重复处理 */
export function cancelInboundInstruction(
  state: SeedData,
  input: InboundRequestInput & { reason?: string },
  operator: string,
  at: string,
): Outcome {
  const order = state.inbounds.find((o) => o.inboundNo === input.inboundNo)
  if (!order) return { result: { ok: false, errorKey: 'error.inboundNotFound' } }
  const version = input.version ?? versionOf(order)
  const fingerprint = JSON.stringify(['CANCEL', order.inboundNo, version, input.reason?.trim() ?? ''])
  const log = recorder(
    state,
    { action: 'CANCEL', upstreamNo: order.upstreamNo, version, messageId: input.messageId, fingerprint },
    at,
  )
  const seen = replay(state, input.messageId, fingerprint, log)
  if (seen) return seen
  if (order.status === 'CANCELLED') return { result: { ok: true } }
  const stale = versionIssue(order, version)
  if (stale) return log.reject(stale.errorKey, stale.params, order.inboundNo)
  if (order.items.some((l) => l.receivedQty > 0)) return log.reject('inbound.cancelBlocked', undefined, order.inboundNo)

  const next = recomputeInboundOrder({
    ...order,
    status: 'CANCELLED',
    instructionVersion: version + 1,
    updatedAt: at,
    remark: input.reason?.trim() || order.remark,
  })
  return {
    result: { ok: true },
    patch: {
      inbounds: state.inbounds.map((o) => (o.inboundNo === order.inboundNo ? next : o)),
      inboundMessages: log.accept(order.inboundNo),
      auditLogs: [audit(order.inboundNo, 'INBOUND_MOCK_CANCEL', operator, at, input.reason), ...state.auditLogs],
    },
  }
}
