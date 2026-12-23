import { useEffect, useMemo, useRef, useState } from 'react'
import { useTranslation } from 'react-i18next'
import { Link, useSearchParams } from 'react-router'
import { DataTable } from '@/components/biz/data-table'
import { BizCode, CodeName, DocNoTail, Empty } from '@/components/biz/display'
import { PageContainer, Panel } from '@/components/biz/page-container'
import { ScanField, type ScanFlash } from '@/components/biz/scan-field'
import { TagLabel } from '@/components/biz/status-badge'
import { WorkbenchCompactPrompt, type WorkbenchPromptState } from '@/components/biz/workbench'
import { Button } from '@/components/ui/button'
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogFooter,
  DialogHeader,
  DialogTitle,
} from '@/components/ui/dialog'
import { Input } from '@/components/ui/input'
import { outboundStatusMeta, outboundTypeMeta } from '@/config/status'
import { useConfirm } from '@/hooks/use-confirm'
import { openTask } from '@/mock/outbound-actions'
import { orderTasks, sum } from '@/lib/outbound-derive'
import {
  boxNoOf,
  defaultVerifySession,
  findPackMaterial,
  nextBoxNo,
  normalizeVerifySession,
  PACK_MATERIALS,
  toVerifyQty,
  verifyPackProblem,
  verifyRows,
  type VerifyRow as StationRow,
} from '@/lib/outbound-verify'
import { cn } from '@/lib/utils'
import { useShallow } from 'zustand/react/shallow'
import { useDb, useLookups } from '@/mock/db'
import { useSettings } from '@/stores/settings'
import { useWebVerifySession, webVerifyKey, type WebVerifySession } from '@/stores/web-verify-session'
import type { OutboundOrder, OutboundVerification } from '@/types/outbound'
import { VerifyCandidateTable } from './verify-candidate-table'
import { VerifyModeButtons } from './verify-mode-buttons'
import { VerifyPackSetting } from './verify-pack-setting'
import { MaterialHint } from './verify-station-single-page'
import { useVerifyRowColumns, type VerifySkuRow } from './verify-station-columns'

const live = (o: OutboundOrder) => o.status !== 'SHIPPED' && o.status !== 'CANCELLED'

/**
 * 按单复核（一单多件，复核工作台前端Demo版PRD 第四节；作业台规范见 docs/04-作业台设计规范.md）：
 * 扫出库单号 → 逐件扫商品/序列号 → B2C 边复核边装箱：扫包材定箱型，装不下就封箱，箱号递增启用下一箱。
 * 一箱一条复核记录（VERIFY），封箱后可查看、可重做（DELETE_VERIFY）。
 * 复核方式为「仅复核」时不扫包材，整单一个包裹。FBA 箱托、其他类型的容器规则不变。
 */
export function OutboundVerifyStationMultiPage() {
  const { t, i18n } = useTranslation()
  const db = useDb(
    useShallow((s) => ({
      outboundOrders: s.outboundOrders,
      outboundPickTasks: s.outboundPickTasks,
      outboundVerifications: s.outboundVerifications,
      containers: s.containers,
      skuMasters: s.skuMasters,
      skuBarcodes: s.skuBarcodes,
      outboundAction: s.outboundAction,
    })),
  )
  const warehouse = useSettings((s) => s.warehouseCode)
  const operator = useSettings((s) => s.operator)
  const packMode = useSettings((s) => s.verifyPackMode)
  const { customerCode, customerName, sku } = useLookups()
  const { confirm } = useConfirm()
  const [params, setParams] = useSearchParams()
  const no = params.get('no') ?? ''
  const sessions = useWebVerifySession((s) => s.sessions)
  const saveSession = useWebVerifySession((s) => s.set)
  const clearSession = useWebVerifySession((s) => s.clear)

  const orderRef = useRef<HTMLInputElement>(null)
  const scanRef = useRef<HTMLInputElement>(null)
  const materialRef = useRef<HTMLInputElement>(null)
  const containerNoRef = useRef<HTMLInputElement>(null)
  const parentContainerNoRef = useRef<HTMLInputElement>(null)
  const weightRef = useRef<HTMLInputElement>(null)
  const actionLock = useRef(false)
  const [orderValue, setOrderValue] = useState('')
  const [scanValue, setScanValue] = useState('')
  const [materialValue, setMaterialValue] = useState('')
  const [viewBox, setViewBox] = useState<OutboundVerification>()
  const [flash, setFlash] = useState<ScanFlash>()
  const [feedback, setFeedback] = useState<WorkbenchPromptState>()
  // 结果文案在发生时已翻译；切换语言时清掉，回到当前语言的默认提示（规范 §6）
  const [feedbackLang, setFeedbackLang] = useState(i18n.language)
  if (feedbackLang !== i18n.language) {
    setFeedbackLang(i18n.language)
    setFeedback(undefined)
  }

  const verifiable = (o: OutboundOrder) => o.warehouseCode === warehouse && live(o) && toVerifyQty(o) > 0
  const candidates = db.outboundOrders.filter(verifiable)
  const hasRecords = (o: OutboundOrder) => db.outboundVerifications.some((v) => v.orderNo === o.no && !v.deleted)
  /** 已全部复核、未出库的 B2C 单：保留查看已封箱和重做的入口 */
  const redoable = db.outboundOrders.filter(
    (o) => o.warehouseCode === warehouse && live(o) && o.type === 'B2C' && toVerifyQty(o) === 0 && hasRecords(o),
  )
  /** 已全部复核的 B2C 单仍可打开：查看已封箱、重做某一箱 */
  const openable = (o: OutboundOrder) =>
    verifiable(o) || (o.warehouseCode === warehouse && live(o) && o.type === 'B2C' && hasRecords(o))
  const found = db.outboundOrders.find((o) => o.no === no && o.warehouseCode === warehouse)
  const order = found && openable(found) ? found : undefined
  const records = useMemo(
    () => (order ? db.outboundVerifications.filter((v) => v.orderNo === order.no && !v.deleted) : []),
    [db.outboundVerifications, order],
  )
  const key = order ? webVerifyKey(warehouse, order.no) : ''
  const session: WebVerifySession | undefined = order
    ? forcePackingDefaults(
        order,
        normalizeVerifySession(order, records, sessions[key] ?? defaultVerifySession(order, records)),
        records,
      )
    : undefined
  const update = (patch: Partial<WebVerifySession>) => {
    if (order && session) saveSession(key, { ...session, ...patch })
  }

  const snEnabled = (skuCode: string) =>
    Boolean(order && db.skuMasters.find((m) => m.customerId === order.customerId && m.code === skuCode)?.snEnabled)

  const rows: StationRow[] = useMemo(
    () => (order && session ? verifyRows(db, order, session.lines, true) : []),
    [db, order, session],
  )

  const draftTotal = sum(rows, (r) => r.qty)
  const toVerify = order ? toVerifyQty(order) : 0
  const isB2C = order?.type === 'B2C'
  const isFba = order?.type === 'FBA'
  const needsPack = isB2C || isFba
  /** B2C 复核并装箱：扫包材、封箱、箱号递增 */
  const boxing = isB2C && packMode === 'PACK'
  const boxNo = order ? (boxing ? nextBoxNo(order, records) : boxNoOf(order.no, 1)) : ''
  const boxes = isB2C ? records.filter((v) => v.containerType === 'PACKAGE') : []
  /** FBA 容器候选：只列本仓、本货主、类型匹配且空闲（或被本单占用）的档案 */
  const availableContainers = (type: 'CARTON' | 'PALLET') => {
    if (!order || !isFba) return []
    const activeForOrder = records.filter((record) => record.lines.some((line) => line.effectiveQty > 0))
    return db.containers
      .filter((container) => {
        if (
          container.warehouseCode !== order.warehouseCode ||
          container.customerId !== order.customerId ||
          container.containerType !== type
        )
          return false
        if (type === 'PALLET' && container.parentContainerNo) return false
        const usedByThisOrder = activeForOrder.some((record) =>
          [record.containerNo, record.parentContainerNo].some(
            (no) => no?.trim().toUpperCase() === container.containerNo.trim().toUpperCase(),
          ),
        )
        return container.status === 'IDLE' || (container.status === 'OUTBOUND' && usedByThisOrder)
      })
      .sort((a, b) => a.containerNo.localeCompare(b.containerNo))
      .slice(0, 8)
  }
  const fbaContainerOptions =
    session && session.containerType !== 'NONE'
      ? availableContainers(session.containerType === 'PALLET' ? 'PALLET' : 'CARTON')
      : []
  const fbaParentOptions = session?.containerType === 'BOX' ? availableContainers('PALLET') : []
  const material = session?.packMaterial ? findPackMaterial(session.packMaterial) : undefined
  const complete = Boolean(order) && toVerify === 0
  /** 已拣部分复核完，但拣货任务还在进行：不能说“本单复核完成” */
  const picking = order ? orderTasks(db, order.no).some(openTask) : false
  /** 仅复核是整单一个包裹；已有包裹时不能再按整单提交，避免同箱号 */
  const onlyVerifyBlocked = Boolean(order) && isB2C && !boxing && boxes.length > 0
  const canSeal = draftTotal > 0 && (boxing || (draftTotal === toVerify && !onlyVerifyBlocked))

  /** 复核并装箱：扫单 → 扫包材定箱型 → 扫商品；封箱后回到包材，给下一箱定箱型 */
  const needMaterial = boxing && !complete && !material
  const focusStep = () => {
    if (!order) orderRef.current?.focus()
    else if (needMaterial) materialRef.current?.focus()
    else scanRef.current?.focus()
  }
  const refocusScan = () => requestAnimationFrame(focusStep)
  /** 弹窗关闭后 Radix 会恢复触发按钮焦点；先即时聚焦，再等关闭动画结束后补一次 */
  const refocusAfterDialog = () => {
    focusStep()
    window.setTimeout(focusStep, 250)
  }
  // 只在步骤变化时（换单、需要扫包材、扫完包材）把焦点切到当前步骤的框
  const step = !order ? 'order' : needMaterial ? 'material' : 'item'
  useEffect(() => {
    requestAnimationFrame(() => {
      if (step === 'order') orderRef.current?.focus()
      else if (step === 'material') materialRef.current?.focus()
      else scanRef.current?.focus()
    })
  }, [step, order?.no])

  // FBA/其他类型扫齐商品后，下一步是容器号；把焦点从商品框移到容器框，避免扫箱号打进商品框
  const orderNo = order?.no
  const containerType = session?.containerType
  const containerNoValue = session?.containerNo ?? ''
  useEffect(() => {
    if (!orderNo || isB2C || draftTotal === 0 || draftTotal !== toVerify || containerType === 'NONE') return
    if (containerNoValue.trim()) return
    const frame = requestAnimationFrame(() => containerNoRef.current?.focus())
    return () => cancelAnimationFrame(frame)
  }, [orderNo, isB2C, containerType, containerNoValue, draftTotal, toVerify])
  const clearInputs = () => {
    setOrderValue('')
    setScanValue('')
    setMaterialValue('')
  }
  const result = (ok: boolean, prompt: WorkbenchPromptState) => {
    setFlash((f) => ({ ok, key: (f?.key ?? 0) + 1 }))
    setFeedback(prompt)
    clearInputs()
    refocusScan()
  }
  /** 业务阻断：「知道了」弹窗；扫码框先让出焦点，防止扫描枪回车重复触发 */
  const block = async (title: string, description: string) => {
    setFlash((f) => ({ ok: false, key: (f?.key ?? 0) + 1 }))
    scanRef.current?.blur()
    await confirm({ title, description, hideCancel: true, confirmText: t('pda.gotIt') })
    clearInputs()
    refocusAfterDialog()
  }

  const setLine = (id: string, qty: number, serialNos: string[]) => {
    if (!session) return
    const lines = { ...session.lines }
    if (qty > 0) lines[id] = { qty, serialNos }
    else delete lines[id]
    update({ lines, activeId: id })
  }

  /** 定位原单：只接受本仓、未出库未取消、有待复核量的出库单 */
  const openOrder = (code: string) => {
    const target = db.outboundOrders.find((o) => o.no.toLowerCase() === code.toLowerCase())
    if (target && openable(target)) {
      setParams({ no: target.no })
      result(true, {
        tone: 'success',
        title: t('outbound.ui.stationOpenedTitle', { no: target.no }),
        detail:
          target.type === 'B2C' && packMode === 'PACK' && toVerifyQty(target) > 0
            ? t('outbound.ui.stationOpenedPackDetail', { count: toVerifyQty(target) })
            : t('outbound.ui.stationOpenedDetail', { count: toVerifyQty(target) }),
      })
      return
    }
    result(false, {
      tone: 'error',
      title: t('outbound.ui.stationOrderMissTitle', { code }),
      detail: t(unavailableReason(target, warehouse)),
    })
  }

  const resolveSku = (code: string) => {
    if (!order) return undefined
    const codes = [...new Set(rows.map((r) => r.skuCode))]
    const bySku = codes.find((c) => c.toLowerCase() === code.toLowerCase())
    if (bySku) return bySku
    const ownerCode = customerCode(order.customerId)
    const normalized = code.toLowerCase()
    const disabled = db.skuBarcodes.some(
      (b) => b.ownerCode === ownerCode && b.status !== 'ENABLED' && b.barcode.toLowerCase() === normalized,
    )
    if (disabled) return undefined
    const barcode = db.skuBarcodes.find(
      (b) => b.barcode.toLowerCase() === normalized && b.ownerCode === ownerCode && b.status === 'ENABLED',
    )
    if (barcode && codes.includes(barcode.skuCode)) return barcode.skuCode
    // 主条码可能还没登记在商品条码表里，此时允许按主条码匹配；已登记但停用的已在上面拦掉。
    return codes.find((c) => sku(c)?.barcode?.toLowerCase() === normalized)
  }

  const onScan = () => {
    const code = scanValue.trim()
    if (!code) return
    if (!order || !session) return
    // 装箱时在商品框里扫到包材，也按包材处理
    if (boxing && findPackMaterial(code)) {
      scanMaterial(code)
      return
    }
    // 序列号：本单某行尚未复核、本次也没扫过
    const snRow = rows.find((r) => r.sn && r.serialsLeft.includes(code))
    if (snRow) {
      if (snRow.serialNos.includes(code)) {
        result(false, {
          tone: 'error',
          title: t('outbound.ui.stationSnDupTitle', { sn: code }),
          detail: t('outbound.ui.stationSnDupDetail'),
        })
        return
      }
      setLine(snRow.id, snRow.qty + 1, [...snRow.serialNos, code])
      result(true, {
        tone: 'success',
        title: t('outbound.ui.stationBumpTitle', { sku: snRow.skuCode }),
        detail: t('outbound.ui.stationBumpDetail', {
          count: draftTotal + 1,
          left:
            sum(
              rows.filter((r) => r.skuCode === snRow.skuCode),
              (r) => r.remaining - r.qty,
            ) - 1,
        }),
      })
      return
    }
    if (records.some((v) => v.lines.some((l) => l.effectiveQty > 0 && l.serialNos.includes(code)))) {
      result(false, {
        tone: 'error',
        title: t('outbound.ui.stationSnVerifiedTitle', { sn: code }),
        detail: t('outbound.ui.stationSnDupDetail'),
      })
      return
    }
    const hit = resolveSku(code)
    if (!hit) {
      result(false, {
        tone: 'error',
        title: t('outbound.ui.stationMissTitle', { code }),
        detail: t('outbound.ui.stationMissDetail'),
      })
      return
    }
    if (snEnabled(hit)) {
      result(false, {
        tone: 'error',
        title: t('outbound.ui.stationNeedSnTitle', { sku: hit }),
        detail: t('outbound.ui.stationNeedSnDetail'),
      })
      return
    }
    const open = rows.filter((r) => r.skuCode === hit && r.qty < r.remaining)
    const row = open.find((r) => r.id === session.activeId) ?? open[0]
    if (!row) {
      result(false, {
        tone: 'error',
        title: t('outbound.ui.stationFullTitle', { sku: hit }),
        detail: t('outbound.ui.stationFullDetail', {
          count: sum(
            rows.filter((r) => r.skuCode === hit),
            (r) => r.qty,
          ),
        }),
      })
      return
    }
    setLine(row.id, row.qty + 1, [])
    result(true, {
      tone: 'success',
      title: t('outbound.ui.stationBumpTitle', { sku: hit }),
      detail: t('outbound.ui.stationBumpDetail', {
        count: draftTotal + 1,
        left:
          sum(
            rows.filter((r) => r.skuCode === hit),
            (r) => r.remaining - r.qty,
          ) - 1,
      }),
    })
  }

  const changeContainerType = (containerType: OutboundVerification['containerType']) => {
    update({
      containerType,
      parentContainerNo: containerType === 'PALLET' ? '' : session?.parentContainerNo,
    })
    if (!isB2C && containerType !== 'NONE') {
      requestAnimationFrame(() => containerNoRef.current?.focus())
    } else {
      refocusScan()
    }
  }

  const pickContainer = (containerNo: string) => {
    if (!order) return
    const container = db.containers.find(
      (row) =>
        row.warehouseCode === order.warehouseCode &&
        row.containerNo.trim().toUpperCase() === containerNo.trim().toUpperCase(),
    )
    update({ containerNo, parentContainerNo: container?.parentContainerNo ?? '' })
    requestAnimationFrame(() => containerNoRef.current?.focus())
  }

  const pickParentContainer = (containerNo: string) => {
    update({ parentContainerNo: containerNo })
    requestAnimationFrame(() => parentContainerNoRef.current?.focus())
  }

  const fail = (title: string, detail: string, focus?: React.RefObject<HTMLInputElement | null>) => {
    setFlash((f) => ({ ok: false, key: (f?.key ?? 0) + 1 }))
    setFeedback({ tone: 'error', title, detail })
    if (focus) requestAnimationFrame(() => focus.current?.focus())
    else refocusScan()
  }

  const scanMaterial = (code: string) => {
    if (!order || !session) return
    const hit = findPackMaterial(code)
    if (!hit) {
      result(false, {
        tone: 'error',
        title: t('outbound.ui.stationMaterialMissTitle', { code }),
        detail: t('outbound.ui.stationMaterialMissDetail', { list: PACK_MATERIALS.map((m) => m.code).join(' / ') }),
      })
      return
    }
    update({ packMaterial: hit.code })
    result(true, {
      tone: 'success',
      title: t('outbound.ui.stationMaterialSetTitle', { box: boxNo, material: hit.code }),
      detail: t('outbound.ui.stationMaterialSetDetail', { size: hit.size }),
    })
  }

  /** 写记录/打面单是幂等敏感动作：同一帧内重复点击只允许一次 */
  const lockAction = () => {
    if (actionLock.current) return false
    actionLock.current = true
    window.setTimeout(() => {
      actionLock.current = false
    }, 300)
    return true
  }

  /** B2C 封箱（或仅复核时提交整单包裹）：本箱商品写成一条复核记录，面单随即打印 */
  const sealBox = () => {
    if (!order || !session) return
    const lines = rows.filter((r) => r.qty > 0)
    if (!lines.length) return fail(t('outbound.ui.stationEmptyTitle'), t('outbound.ui.stationEmptyDetail'))
    if (!boxing && boxes.length > 0) {
      return fail(
        t('outbound.ui.stationOnlyVerifyHasPackagesTitle'),
        t('outbound.ui.stationOnlyVerifyHasPackagesDetail'),
      )
    }
    if (!boxing && draftTotal < toVerify) {
      return fail(
        t('outbound.ui.stationOnlyVerifyPartialTitle'),
        t('outbound.ui.stationOnlyVerifyPartialDetail', { count: toVerify - draftTotal }),
      )
    }
    if (boxing && !material) {
      return fail(
        t('outbound.ui.stationMaterialRequiredTitle', { box: boxNo }),
        t('outbound.ui.stationMaterialRequiredDetail'),
        materialRef,
      )
    }
    const weight = session.weight.trim() ? Number(session.weight) : undefined
    if (weight !== undefined && (!Number.isFinite(weight) || weight <= 0)) {
      return fail(t('outbound.ui.stationWeightTitle'), t('outbound.ui.stationWeightDetail'), weightRef)
    }
    if (!lockAction()) return
    const res = db.outboundAction(
      {
        type: 'VERIFY',
        no: order.no,
        method: 'PACK',
        containerType: 'PACKAGE',
        containerNo: boxNo,
        packMaterial: boxing ? material?.code : undefined,
        weightKg: weight,
        lines: lines.map((r) => ({ assignmentId: r.id, qty: r.qty, serialNos: r.serialNos })),
      },
      operator,
    )
    if (!res.ok) {
      void block(t('outbound.ui.stationSubmitFailTitle'), t(res.errorKey, res.params))
      return
    }
    const count = sum(lines, (r) => r.qty)
    const record = useDb.getState().outboundVerifications.find((v) => v.no === res.no)
    clearSession(key)
    const latest = useDb.getState()
    const after = latest.outboundOrders.find((o) => o.no === order.no)
    const left = after ? toVerifyQty(after) : 0
    const afterPicking = orderTasks(latest, order.no).some(openTask)
    result(true, {
      tone: 'success',
      title: boxing
        ? t('outbound.ui.stationSealedTitle', { box: boxNo, count })
        : t('outbound.ui.stationSubmittedTitle', { no: res.no, count }),
      detail: [
        t('outbound.ui.stationLabelPrinted', { no: record?.trackingNo ?? '' }),
        left === 0
          ? afterPicking
            ? t('outbound.ui.stationPickedPartDetail')
            : t('outbound.ui.stationSubmittedDone', { no: order.no })
          : boxing
            ? t('outbound.ui.stationNextBox', { count: left })
            : t('outbound.ui.stationSubmittedLeft', { count: left }),
      ].join(' · '),
    })
  }

  const redoBox = async (record: OutboundVerification) => {
    const count = sum(record.lines, (l) => l.effectiveQty)
    const ok = await confirm({
      title: t('outbound.ui.stationRedoTitle', { box: record.containerNo }),
      description: t('outbound.ui.stationRedoDesc', { count }),
      variant: 'destructive',
    })
    if (!ok) {
      // 从箱明细弹窗打开时，取消后仍停在弹窗里，不能把焦点拉到弹窗后面的扫码框
      if (!viewBox) refocusAfterDialog()
      return
    }
    const res = db.outboundAction({ type: 'DELETE_VERIFY', no: record.no }, operator)
    if (!res.ok) {
      void block(t('outbound.ui.stationSubmitFailTitle'), t(res.errorKey, res.params))
      return
    }
    setViewBox(undefined)
    result(true, {
      tone: 'warning',
      title: t('outbound.ui.stationRedoneTitle', { box: record.containerNo }),
      detail: t('outbound.ui.stationRedoneDetail', { count }),
    })
    refocusAfterDialog()
  }

  const submit = () => {
    if (!order || !session) return
    if (isB2C) return sealBox()
    const lines = rows.filter((r) => r.qty > 0)
    if (!lines.length) return fail(t('outbound.ui.stationEmptyTitle'), t('outbound.ui.stationEmptyDetail'))
    const containerNo = session.containerNo.trim()
    const problem = verifyPackProblem(order, session, records, db.containers)
    if (problem) {
      const title =
        problem.key === 'stationContainerNo'
          ? t('outbound.ui.stationContainerNoTitle', {
              type: t(`outbound.containers.${problem.params?.type ?? session.containerType}`),
            })
          : t(`outbound.ui.${problem.key}Title`)
      const containerProblem =
        problem.key === 'stationContainerNo' ||
        (problem.key.startsWith('stationFba') &&
          !problem.key.includes('Parent') &&
          problem.key !== 'stationFbaType' &&
          problem.key !== 'stationFbaNoWeight')
      const focus = containerProblem
        ? containerNoRef
        : problem.key.includes('Parent')
          ? parentContainerNoRef
          : problem.key === 'stationWeight'
            ? weightRef
            : undefined
      const detail =
        problem.key === 'stationContainerNo' && isFba
          ? t('outbound.ui.stationFbaContainerNoDetail')
          : t(`outbound.ui.${problem.key}Detail`)
      return fail(title, detail, focus)
    }
    const weight =
      order.type === 'B2C' && session.method === 'PACK' && session.weight.trim() ? Number(session.weight) : undefined
    if (!lockAction()) return
    const res = db.outboundAction(
      {
        type: 'VERIFY',
        no: order.no,
        method: session.method,
        containerType: session.containerType,
        containerNo: session.containerType === 'NONE' ? '' : containerNo,
        parentContainerNo: session.parentContainerNo?.trim() || undefined,
        weightKg: weight,
        lines: lines.map((r) => ({ assignmentId: r.id, qty: r.qty, serialNos: r.serialNos })),
      },
      operator,
    )
    if (!res.ok) {
      void block(t('outbound.ui.stationSubmitFailTitle'), t(res.errorKey, res.params))
      return
    }
    const count = sum(lines, (r) => r.qty)
    const record = useDb.getState().outboundVerifications.find((v) => v.no === res.no)
    clearSession(key)
    const after = useDb.getState().outboundOrders.find((o) => o.no === order.no)
    const left = after ? toVerifyQty(after) : 0
    if (left === 0) setParams({})
    result(true, {
      tone: 'success',
      title: t('outbound.ui.stationSubmittedTitle', { no: res.no, count }),
      detail: [
        record?.containerType !== 'NONE' && record?.containerNo
          ? t('outbound.ui.stationSubmittedContainer', {
              type: t(`outbound.containers.${record.containerType}`),
              no: record.containerNo,
            })
          : '',
        record?.trackingNo ? t('outbound.ui.stationSubmittedTracking', { no: record.trackingNo }) : '',
        left === 0
          ? t('outbound.ui.stationSubmittedDone', { no: order.no })
          : t('outbound.ui.stationSubmittedLeft', { count: left }),
      ]
        .filter(Boolean)
        .join(' · '),
    })
  }

  const onClear = async () => {
    const ok = await confirm({
      title: t('outbound.ui.stationClear'),
      description: t('outbound.ui.stationClearConfirm', { count: draftTotal }),
      variant: 'destructive',
    })
    if (!ok) {
      refocusAfterDialog()
      return
    }
    clearSession(key)
    clearInputs()
    setFeedback(undefined)
    refocusAfterDialog()
  }

  const changeOrder = async () => {
    if (draftTotal > 0) {
      const ok = await confirm({
        title: t('outbound.ui.stationChangeOrder'),
        description: t('outbound.ui.stationClearConfirm', { count: draftTotal }),
        variant: 'destructive',
      })
      if (!ok) {
        refocusAfterDialog()
        return
      }
    }
    clearSession(key)
    clearInputs()
    setParams({})
    setFeedback(undefined)
    refocusAfterDialog()
  }

  const defaultPrompt: WorkbenchPromptState = !order
    ? no
      ? {
          tone: 'error',
          title: t('outbound.ui.stationOrderMissTitle', { code: no }),
          detail: t(unavailableReason(found, warehouse)),
        }
      : {
          tone: 'warning',
          title: t('outbound.ui.stationScanOrderTitle'),
          detail: t('outbound.ui.stationScanOrderDetail'),
        }
    : complete && picking
      ? {
          tone: 'warning',
          title: t('outbound.ui.stationPickedPartTitle', { no: order.no }),
          detail: t('outbound.ui.stationPickedPartDetail'),
        }
      : onlyVerifyBlocked
        ? {
            tone: 'error',
            title: t('outbound.ui.stationOnlyVerifyHasPackagesTitle'),
            detail: t('outbound.ui.stationOnlyVerifyHasPackagesDetail'),
          }
        : complete
          ? {
              tone: 'success',
              title: t('outbound.ui.stationOrderCompleteTitle', { no: order.no }),
              detail: isB2C
                ? t(
                    boxing ? 'outbound.ui.stationOrderCompleteDetail' : 'outbound.ui.stationOrderCompletePackageDetail',
                    { count: boxes.length },
                  )
                : undefined,
            }
          : needMaterial
            ? {
                tone: 'warning',
                title: t('outbound.ui.stationScanMaterialTitle', { box: boxNo }),
                detail: t('outbound.ui.stationScanMaterialDetail'),
              }
            : draftTotal > 0 && draftTotal === toVerify
              ? {
                  tone: 'info',
                  title: t('outbound.ui.stationAllScannedTitle', { count: draftTotal }),
                  detail: t('outbound.ui.stationAllScannedDetail'),
                }
              : {
                  tone: 'info',
                  title: t('outbound.ui.stationScanItemTitle'),
                  detail: t('outbound.ui.stationScanItemDetail', { count: draftTotal, left: toVerify - draftTotal }),
                }

  /** 点明细里的条码/SKU：填进商品条码框，回车即复核一件 */
  const pickCode = (code: string) => {
    if (!order || complete) return
    if (needMaterial) {
      result(false, {
        tone: 'error',
        title: t('outbound.ui.stationScanMaterialTitle', { box: boxNo }),
        detail: t('outbound.ui.stationScanMaterialDetail'),
      })
      return
    }
    setScanValue(code)
    setFeedback({
      tone: 'info',
      title: t('outbound.ui.stationPickedTitle', { code }),
      detail: t('outbound.ui.stationPickedDetail'),
    })
    refocusScan()
  }

  /** 撤销上一件：优先撤 session.activeId 指向的行，否则撤最后一个还有数量的行 */
  const undoLast = () => {
    if (!order || !session) return
    const active = session.activeId
    const id =
      active && (session.lines[active]?.qty ?? 0) > 0
        ? active
        : Object.keys(session.lines)
            .reverse()
            .find((lineId) => (session.lines[lineId]?.qty ?? 0) > 0)
    if (!id) return
    const line = session.lines[id]
    if (!line) return
    const row = rows.find((item) => item.id === id)
    setLine(id, line.qty - 1, line.serialNos.slice(0, -1))
    result(true, {
      tone: 'warning',
      title: t('outbound.ui.stationUndoTitle', { sku: row?.skuCode ?? '' }),
      detail: t('outbound.ui.stationUndoDetail', {
        count: draftTotal - 1,
        left: toVerify - draftTotal + 1,
      }),
    })
  }

  const rowColumns = useVerifyRowColumns(pickCode)
  const ownerCode = order ? customerCode(order.customerId) : ''
  const skuRows: VerifySkuRow[] = [...new Set(rows.map((r) => r.skuCode))].map((skuCode) => {
    const lines = rows.filter((r) => r.skuCode === skuCode)
    const master = sku(skuCode, order?.customerId)
    const barcodes = db.skuBarcodes
      .filter((b) => b.ownerCode === ownerCode && b.skuCode === skuCode && b.status === 'ENABLED')
      .sort((a, b) => Number(b.isPrimary) - Number(a.isPrimary))
      .map((b) => b.barcode)
    const masterBarcode = master?.barcode
    const masterBarcodeDisabled =
      Boolean(masterBarcode) &&
      db.skuBarcodes.some(
        (b) =>
          b.ownerCode === ownerCode &&
          b.skuCode === skuCode &&
          b.status !== 'ENABLED' &&
          b.barcode.toLowerCase() === masterBarcode!.toLowerCase(),
      )
    if (masterBarcode && !masterBarcodeDisabled && !barcodes.includes(masterBarcode)) {
      barcodes.unshift(masterBarcode)
    }
    return {
      skuCode,
      barcodes,
      name: master?.name,
      verified: sum(lines, (r) => r.verified + r.qty),
      remaining: sum(lines, (r) => r.remaining - r.qty),
    }
  })

  const closeViewBox = () => {
    setViewBox(undefined)
    refocusAfterDialog()
  }

  const switchMode = async (mode: 'multi' | 'single') => {
    if (mode === 'multi') return
    if (draftTotal > 0) {
      const ok = await confirm({
        title: t('outbound.ui.stationModeSwitchTitle'),
        description: t('outbound.ui.stationModeSwitchDetail', { count: draftTotal }),
        variant: 'destructive',
      })
      if (!ok) {
        refocusAfterDialog()
        return
      }
      clearSession(key)
      setFeedback(undefined)
    }
    setParams({ mode: 'single' })
  }

  return (
    <PageContainer fill title={t('menu.verifyStation')} actions={<VerifyPackSetting onChange={refocusAfterDialog} />}>
      <div className="grid min-h-0 flex-1 gap-3 xl:grid-cols-[360px_minmax(0,1fr)]">
        <Panel className="flex min-h-0 flex-col gap-3 overflow-hidden p-4">
          <VerifyModeButtons mode="multi" onSwitch={(mode) => void switchMode(mode)} />
          <WorkbenchCompactPrompt prompt={feedback ?? defaultPrompt} />
          <div className="flex min-h-0 flex-1 flex-col gap-3 overflow-y-auto pr-1">
            <div className="flex flex-col gap-1.5">
              <span className="text-sm font-medium">{t('outbound.ui.no')}</span>
              <ScanField
                inputRef={orderRef}
                fallback={!order}
                flash={!order ? flash : undefined}
                disabled={Boolean(order)}
                className={cn(order && doneFieldClass)}
                placeholder={t('outbound.ui.stationScanOrder')}
                value={order ? order.no : orderValue}
                onChange={setOrderValue}
                onEnter={() => orderValue.trim() && openOrder(orderValue.trim())}
              />
              {order && (
                <span className="flex flex-wrap items-center gap-2 text-sm text-muted-foreground">
                  <CodeName code={customerCode(order.customerId)} name={customerName(order.customerId)} />
                  <TagLabel meta={outboundTypeMeta[order.type]} />
                </span>
              )}
            </div>

            {boxing && !complete && (
              <div className="flex flex-col gap-1.5">
                <span className="text-sm font-medium">{t('outbound.ui.stationMaterial')}</span>
                <ScanField
                  inputRef={materialRef}
                  fallback={needMaterial}
                  flash={needMaterial ? flash : undefined}
                  disabled={!order || complete}
                  placeholder={t('outbound.ui.stationScanMaterial')}
                  value={materialValue}
                  onChange={setMaterialValue}
                  onEnter={() => materialValue.trim() && scanMaterial(materialValue.trim())}
                />
                {order && needMaterial && <MaterialHint onPick={scanMaterial} />}
              </div>
            )}
            <div className="flex flex-col gap-1.5">
              <span className="text-sm font-medium">{t('outbound.ui.stationItemLabel')}</span>
              <ScanField
                inputRef={scanRef}
                fallback={Boolean(order) && !needMaterial && !complete}
                flash={order && !needMaterial ? flash : undefined}
                disabled={!order || complete || needMaterial}
                placeholder={t('outbound.ui.stationScanItem')}
                value={scanValue}
                onChange={setScanValue}
                onEnter={onScan}
              />
            </div>
          </div>

          <div className="mt-auto flex shrink-0 flex-col gap-2 border-t pt-3">
            {order && (
              <Button variant="outline" asChild>
                <Link to={`/wms/outbound/orders/${encodeURIComponent(order.no)}?tab=reviews`}>
                  {t('outbound.ui.stationOrderDetail')}
                </Link>
              </Button>
            )}
            {order && (
              <Button variant="outline" onClick={() => void changeOrder()}>
                {t('outbound.ui.stationChangeOrder')}
              </Button>
            )}
            {order && draftTotal > 0 && (
              <Button variant="ghost" className="text-muted-foreground" onClick={undoLast}>
                {t('outbound.ui.stationUndoLast')}
              </Button>
            )}
            {order && draftTotal > 0 && (
              <Button variant="ghost" className="text-muted-foreground" onClick={() => void onClear()}>
                {t('outbound.ui.stationClear')}
              </Button>
            )}
          </div>
        </Panel>

        <Panel className="flex min-h-0 flex-col gap-3 overflow-hidden p-4">
          {!order ? (
            <>
              <h2 className="text-base font-medium">{t('outbound.ui.stationCandidates')}</h2>
              <div className="min-h-0 flex-1 overflow-y-auto">
                <VerifyCandidateTable orders={candidates} onOpen={openOrder} />
                {redoable.length > 0 && (
                  <div className="mt-5">
                    <h2 className="text-base font-medium">{t('outbound.ui.stationRedoable')}</h2>
                    <div className="mt-2 divide-y overflow-hidden rounded-lg border">
                      {redoable.map((candidate) => {
                        const packageCount = db.outboundVerifications.filter(
                          (v) =>
                            v.orderNo === candidate.no &&
                            !v.deleted &&
                            v.containerType === 'PACKAGE' &&
                            v.lines.some((line) => line.effectiveQty > 0),
                        ).length
                        return (
                          <button
                            key={candidate.no}
                            type="button"
                            className="flex w-full flex-wrap items-center gap-x-4 gap-y-1 px-3 py-2.5 text-left hover:bg-muted/40"
                            onClick={() => openOrder(candidate.no)}
                          >
                            <DocNoTail value={candidate.no} tail={4} className="text-base" />
                            <TagLabel meta={outboundStatusMeta[candidate.status]} />
                            <span className="text-sm text-muted-foreground">
                              {customerCode(candidate.customerId)} · {customerName(candidate.customerId)}
                            </span>
                            <span className="ml-auto text-sm text-muted-foreground">
                              {t('outbound.ui.stationRedoableCount', { count: packageCount })}
                            </span>
                          </button>
                        )
                      })}
                    </div>
                  </div>
                )}
              </div>
            </>
          ) : session ? (
            <>
              <div className="flex flex-wrap items-start justify-between gap-3">
                <div>
                  <div className="flex items-center gap-2">
                    <DocNoTail value={order.no} tail={4} className="text-xl" />
                    <TagLabel meta={outboundStatusMeta[order.status]} />
                  </div>
                  <p className="mt-0.5 text-sm text-muted-foreground">
                    {customerCode(order.customerId)} · {customerName(order.customerId)}
                  </p>
                </div>
                <div className="flex flex-wrap items-center gap-4 text-sm">
                  <span className="text-muted-foreground">
                    {boxing ? t('outbound.ui.stationInBox') : t('outbound.ui.stationThisTime')}{' '}
                    <b className="text-base font-semibold text-primary tabular-nums">{draftTotal}</b>
                  </span>
                  <span className="text-muted-foreground">
                    {t('outbound.ui.stationToVerify')}{' '}
                    <b className="text-base font-semibold text-warning-text tabular-nums">{toVerify - draftTotal}</b>
                  </span>
                </div>
              </div>

              <DataTable
                className="min-h-0 flex-1"
                data={skuRows}
                columns={rowColumns}
                getRowId={(r) => r.skuCode}
                paginate={false}
                showColumnSettings={false}
                selectable={false}
              />

              {isB2C && (
                <section className="flex max-h-[45%] shrink-0 flex-col gap-3 rounded-lg border p-3">
                  {!complete && (
                    <div className="flex flex-wrap items-center gap-x-4 gap-y-2">
                      <span className="text-sm text-muted-foreground">
                        {boxing ? t('outbound.ui.stationCurrentBox') : t('outbound.ui.stationWholePackage')}
                      </span>
                      <BizCode className="text-lg font-semibold">{boxNo}</BizCode>
                      {boxing &&
                        (material ? (
                          <TagLabel tone="blue">
                            {material.code} · {material.size}
                          </TagLabel>
                        ) : (
                          <TagLabel tone="orange">{t('outbound.ui.stationNoMaterial')}</TagLabel>
                        ))}
                      <span className="text-sm text-muted-foreground">
                        {boxing
                          ? t('outbound.ui.stationBoxCount', { count: draftTotal })
                          : t('outbound.ui.stationPackageCount', { count: draftTotal })}
                      </span>
                      <label className="flex items-center gap-2">
                        <span className="text-sm text-muted-foreground">{t('outbound.ui.weight')}</span>
                        <Input
                          ref={weightRef}
                          className="h-9 w-28"
                          type="number"
                          min={0}
                          step={0.01}
                          value={session.weight}
                          placeholder={t('common.inputPlaceholder')}
                          onChange={(e) => update({ weight: e.target.value })}
                          onKeyDown={(e) => e.key === 'Enter' && refocusScan()}
                        />
                      </label>
                      <Button className="ml-auto h-10 px-5 text-base" disabled={!canSeal} onClick={sealBox}>
                        {boxing
                          ? t('outbound.ui.stationSeal', { count: draftTotal })
                          : t('outbound.ui.stationSubmit', { count: draftTotal })}
                      </Button>
                    </div>
                  )}
                  {!boxing && !onlyVerifyBlocked && draftTotal > 0 && draftTotal < toVerify && (
                    <p className="text-sm text-warning-text">
                      {t('outbound.ui.stationOnlyVerifyPartialDetail', { count: toVerify - draftTotal })}
                    </p>
                  )}
                  {boxes.length > 0 && (
                    <div className="flex min-h-0 flex-col gap-1.5">
                      <span className="text-sm font-medium">
                        {boxing
                          ? t('outbound.ui.stationSealedBoxes', { count: boxes.length })
                          : t('outbound.ui.stationSubmittedPackages', { count: boxes.length })}
                      </span>
                      <div className="min-h-0 overflow-y-auto rounded-md border">
                        <table className="w-full text-sm">
                          <thead className="bg-muted/40 text-muted-foreground">
                            <tr>
                              <th className="px-3 py-1.5 text-left font-medium">
                                {boxing ? t('outbound.ui.stationBoxNo') : t('outbound.ui.stationPackageNo')}
                              </th>
                              {boxing && (
                                <th className="px-3 py-1.5 text-left font-medium">
                                  {t('outbound.ui.stationMaterial')}
                                </th>
                              )}
                              <th className="px-3 py-1.5 text-right font-medium">{t('outbound.ui.stationBoxQty')}</th>
                              <th className="px-3 py-1.5 text-left font-medium">{t('outbound.ui.stationLabelNo')}</th>
                              <th className="px-3 py-1.5 text-right font-medium">{t('common.actions')}</th>
                            </tr>
                          </thead>
                          <tbody className="divide-y">
                            {boxes.map((box) => (
                              <tr key={box.no}>
                                <td className="px-3 py-1.5">
                                  <BizCode>{box.containerNo}</BizCode>
                                </td>
                                {boxing && <td className="px-3 py-1.5">{box.packMaterial ?? <Empty />}</td>}
                                <td className="px-3 py-1.5 text-right tabular-nums">
                                  {sum(box.lines, (l) => l.effectiveQty)}
                                </td>
                                <td className="px-3 py-1.5">
                                  {box.trackingNo ? <BizCode>{box.trackingNo}</BizCode> : <Empty />}
                                </td>
                                <td className="px-3 py-1.5 text-right whitespace-nowrap">
                                  <button
                                    type="button"
                                    className="text-primary hover:underline"
                                    onClick={() => setViewBox(box)}
                                  >
                                    {t('outbound.ui.stationViewBox')}
                                  </button>
                                  <button
                                    type="button"
                                    className="ml-3 text-destructive hover:underline"
                                    onClick={() => void redoBox(box)}
                                  >
                                    {t('outbound.ui.stationRedo')}
                                  </button>
                                </td>
                              </tr>
                            ))}
                          </tbody>
                        </table>
                      </div>
                    </div>
                  )}
                </section>
              )}

              {!isB2C && (
                <section className="shrink-0 rounded-lg border p-3">
                  <div className="flex items-center justify-between gap-2">
                    <h2 className="text-base font-medium">
                      {isB2C
                        ? t('outbound.ui.stationPackingB2c')
                        : isFba
                          ? t('outbound.ui.stationPackingFba')
                          : t('outbound.ui.stationPackingOptional')}
                    </h2>
                    <span className="text-sm text-muted-foreground">
                      {isB2C
                        ? t('outbound.ui.stationPackingHintB2c')
                        : isFba
                          ? t('outbound.ui.stationPackingHintFba')
                          : t('outbound.ui.stationPackingHintOptional')}
                    </span>
                  </div>
                  <div className="mt-2 flex flex-wrap items-end gap-x-5 gap-y-3">
                    {isFba && (
                      <ChoiceRow
                        label={t('outbound.ui.stationPackBy')}
                        value={session.containerType === 'PALLET' ? 'PALLET' : 'BOX'}
                        options={[
                          { value: 'BOX', label: t('outbound.ui.stationPackBox') },
                          { value: 'PALLET', label: t('outbound.ui.stationPackPallet') },
                        ]}
                        onChange={(containerType) => changeContainerType(containerType)}
                      />
                    )}

                    {!isB2C && !isFba && (
                      <ChoiceRow
                        label={t('outbound.ui.stationContainerOptional')}
                        value={session.containerType}
                        options={(
                          [
                            { value: 'NONE', label: t('outbound.containers.NONE') },
                            { value: 'BOX', label: t('outbound.containers.BOX') },
                            { value: 'PALLET', label: t('outbound.containers.PALLET') },
                          ] as const
                        ).map((o) => ({ value: o.value, label: o.label }))}
                        onChange={(containerType) => changeContainerType(containerType)}
                      />
                    )}

                    {session.containerType !== 'NONE' && (
                      <label className="flex min-w-48 flex-col gap-1">
                        <span className="text-sm text-muted-foreground">
                          {isB2C
                            ? t('outbound.ui.stationPackageNo')
                            : isFba
                              ? t('outbound.ui.stationFbaContainerNo')
                              : t('outbound.ui.stationContainerNo')}
                        </span>
                        <Input
                          ref={containerNoRef}
                          className="h-10 w-full text-base"
                          value={session.containerNo}
                          placeholder={t('common.inputPlaceholder')}
                          onChange={(e) => {
                            const containerNo = e.target.value
                            const container = db.containers.find(
                              (row) =>
                                row.warehouseCode === order.warehouseCode &&
                                row.containerNo.trim().toUpperCase() === containerNo.trim().toUpperCase(),
                            )
                            update({
                              containerNo,
                              parentContainerNo: container?.parentContainerNo ?? '',
                            })
                          }}
                          onKeyDown={(e) => e.key === 'Enter' && refocusScan()}
                        />
                      </label>
                    )}

                    {isFba && (
                      <div className="flex basis-full flex-wrap items-center gap-x-2 gap-y-1 text-sm text-muted-foreground">
                        <span>{t('outbound.ui.stationContainerOptions')}</span>
                        {fbaContainerOptions.length ? (
                          fbaContainerOptions.map((container) => (
                            <button
                              key={container.containerNo}
                              type="button"
                              className="text-primary hover:underline"
                              onClick={() => pickContainer(container.containerNo)}
                            >
                              {container.containerNo}
                            </button>
                          ))
                        ) : (
                          <span>{t('outbound.ui.stationContainerNone')}</span>
                        )}
                        <Link className="text-primary hover:underline" to="/wms/master/containers">
                          {t('outbound.ui.manageContainers')}
                        </Link>
                      </div>
                    )}

                    {isFba && session.containerType === 'BOX' && (
                      <label className="flex min-w-48 flex-col gap-1">
                        <span className="text-sm text-muted-foreground">{t('outbound.ui.parentContainerNo')}</span>
                        <Input
                          ref={parentContainerNoRef}
                          className="h-10 w-full text-base"
                          value={session.parentContainerNo ?? ''}
                          placeholder={t('common.inputPlaceholder')}
                          onChange={(e) => update({ parentContainerNo: e.target.value })}
                          onKeyDown={(e) => e.key === 'Enter' && refocusScan()}
                        />
                      </label>
                    )}

                    {isFba && session.containerType === 'BOX' && (
                      <div className="flex basis-full flex-wrap items-center gap-x-2 gap-y-1 text-sm text-muted-foreground">
                        <span>{t('outbound.ui.stationParentOptions')}</span>
                        {fbaParentOptions.length ? (
                          fbaParentOptions.map((container) => (
                            <button
                              key={container.containerNo}
                              type="button"
                              className="text-primary hover:underline"
                              onClick={() => pickParentContainer(container.containerNo)}
                            >
                              {container.containerNo}
                            </button>
                          ))
                        ) : (
                          <span>{t('outbound.ui.stationParentNone')}</span>
                        )}
                        <Link className="text-primary hover:underline" to="/wms/master/containers">
                          {t('outbound.ui.manageContainers')}
                        </Link>
                      </div>
                    )}

                    <Button className="ml-auto h-10 px-5 text-base" disabled={draftTotal === 0} onClick={submit}>
                      {needsPack
                        ? t('outbound.ui.stationSubmitPack', { count: draftTotal })
                        : t('outbound.ui.stationSubmit', { count: draftTotal })}
                    </Button>
                  </div>
                </section>
              )}
            </>
          ) : null}
        </Panel>
      </div>

      <Dialog open={Boolean(viewBox)} onOpenChange={(open) => !open && closeViewBox()}>
        <DialogContent className="sm:max-w-lg">
          <DialogHeader>
            <DialogTitle>{viewBox?.containerNo}</DialogTitle>
            <DialogDescription>
              {[viewBox?.packMaterial, viewBox?.trackingNo, viewBox?.no].filter(Boolean).join(' · ')}
            </DialogDescription>
          </DialogHeader>
          {viewBox && order && (
            <div className="overflow-hidden rounded-lg border">
              <table className="w-full text-sm">
                <thead className="bg-muted/40 text-muted-foreground">
                  <tr>
                    <th className="px-3 py-2 text-left font-medium">{t('outbound.ui.sortDetailProduct')}</th>
                    <th className="px-3 py-2 text-right font-medium">{t('outbound.ui.stationBoxQty')}</th>
                  </tr>
                </thead>
                <tbody className="divide-y">
                  {viewBox.lines
                    .filter((line) => line.effectiveQty > 0)
                    .map((line) => (
                      <tr key={line.assignmentId}>
                        <td className="px-3 py-2">
                          <BizCode className="text-base font-semibold">{line.skuCode}</BizCode>
                          <div className="text-xs text-muted-foreground">
                            {sku(line.skuCode, order.customerId)?.name}
                          </div>
                          {line.serialNos.length > 0 && (
                            <div className="text-xs text-muted-foreground">SN {line.serialNos.join('、')}</div>
                          )}
                        </td>
                        <td className="px-3 py-2 text-right text-base font-semibold tabular-nums">
                          {line.effectiveQty}
                        </td>
                      </tr>
                    ))}
                </tbody>
              </table>
            </div>
          )}
          <DialogFooter>
            {viewBox && (
              <Button variant="outline" className="text-destructive" onClick={() => void redoBox(viewBox)}>
                {t('outbound.ui.stationRedo')}
              </Button>
            )}
            <Button variant="outline" onClick={closeViewBox}>
              {t('outbound.ui.sortSlotDetailClose')}
            </Button>
          </DialogFooter>
        </DialogContent>
      </Dialog>
    </PageContainer>
  )
}

/** 已完成的步骤：输入框禁用但保持可读 */
const doneFieldClass = 'border-border bg-muted/40 opacity-100'

function forcePackingDefaults(
  order: OutboundOrder,
  session: WebVerifySession,
  records: OutboundVerification[],
): WebVerifySession {
  if (order.type === 'B2C') {
    return {
      ...session,
      method: 'PACK',
      containerType: 'PACKAGE',
      containerNo: '',
      parentContainerNo: '',
    }
  }
  if (order.type === 'FBA') {
    return {
      ...session,
      method: 'PACK',
      containerType: session.containerType === 'PALLET' ? 'PALLET' : 'BOX',
      weight: '',
    }
  }
  // 其他类型首条可以是随分拣；同单已有一条 SORT 后，剩余量必须改随打包装箱。
  // 不能在这里无条件强制 SORT，否则第二条会被 verifyPackProblem 的 stationSortUsed 永久拦住。
  const hasSortRecord = records.some((record) => record.method === 'SORT' && !record.deleted)
  const method = session.method === 'SORT' && hasSortRecord ? 'PACK' : session.method
  return {
    ...session,
    method,
    containerType: ['NONE', 'BOX', 'PALLET'].includes(session.containerType) ? session.containerType : 'NONE',
    parentContainerNo: '',
    weight: '',
  }
}

function unavailableReason(order: OutboundOrder | undefined, warehouse: string) {
  if (!order || order.warehouseCode !== warehouse) return 'outbound.ui.stationReasonNotFound'
  if (order.status === 'SHIPPED') return 'outbound.ui.stationReasonShipped'
  if (order.status === 'CANCELLED') return 'outbound.ui.stationReasonCancelled'
  return 'outbound.ui.stationReasonNothing'
}

function ChoiceRow<T extends string>({
  label,
  value,
  options,
  onChange,
}: {
  label: string
  value: T
  options: { value: T; label: string }[]
  onChange: (value: T) => void
}) {
  return (
    <div className="flex items-center gap-2">
      <span className="text-sm text-muted-foreground">{label}</span>
      <div role="radiogroup" aria-label={label} className="flex gap-1">
        {options.map((o) => (
          <Button
            key={o.value}
            role="radio"
            aria-checked={o.value === value}
            variant={o.value === value ? 'default' : 'outline'}
            className="h-10 px-4 text-base"
            onClick={() => onChange(o.value)}
          >
            {o.label}
          </Button>
        ))}
      </div>
    </div>
  )
}
