import { Waves } from 'lucide-react'
import { useEffect, useRef, useState } from 'react'
import { useTranslation } from 'react-i18next'
import { Link, useSearchParams } from 'react-router'
import { BizCode, DocNoTail, Empty } from '@/components/biz/display'
import { PageContainer, Panel } from '@/components/biz/page-container'
import { ScanField, type ScanFlash } from '@/components/biz/scan-field'
import { WorkbenchCompactPrompt, WorkbenchProductName, type WorkbenchPromptState } from '@/components/biz/workbench'
import { Button } from '@/components/ui/button'
import { useConfirm } from '@/hooks/use-confirm'
import { waveStatus, sum } from '@/lib/outbound-derive'
import {
  findPackMaterial,
  nextBoxNo,
  PACK_MATERIALS,
  toVerifyQty,
  verifyRows,
  type VerifyRow,
} from '@/lib/outbound-verify'
import { cn } from '@/lib/utils'
import { orderAssignments } from '@/mock/outbound-actions'
import { useDb, useLookups } from '@/mock/db'
import { useSettings } from '@/stores/settings'
import type { OutboundOrder, OutboundVerification } from '@/types/outbound'
import { useShallow } from 'zustand/react/shallow'
import { VerifyModeButtons } from './verify-mode-buttons'
import { VerifyPackSetting } from './verify-pack-setting'
import { PickableProductCode } from './verify-station-columns'

interface WaveOrderView {
  order: OutboundOrder
  eligible: boolean
  cancelled: boolean
  pending: number
  assignments: { assignmentId: string; skuCode: string; qty: number }[]
  record?: OutboundVerification
}

interface PendingReview {
  order: OutboundOrder
  row: VerifyRow
  serialNos: string[]
}

/** 已完成的步骤：输入框禁用但保持可读 */
const doneFieldClass = 'border-border bg-muted/40 opacity-100'

/**
 * 波次复核（一单一件，复核工作台前端Demo版PRD 第五节）：
 * 扫波次 → 扫商品反查订单 → 扫包材装箱（默认第 1 箱）→ 打印面单，进入称重发运。
 * 复核方式为「仅复核」时，扫商品命中订单即提交，整单一个包裹，不扫包材。
 */
export function OutboundVerifyStationSinglePage() {
  const { t, i18n } = useTranslation()
  const warehouseCode = useSettings((s) => s.warehouseCode)
  const operator = useSettings((s) => s.operator)
  const packMode = useSettings((s) => s.verifyPackMode)
  const packing = packMode === 'PACK'
  const db = useDb(
    useShallow((s) => ({
      outboundWaves: s.outboundWaves,
      outboundPickTasks: s.outboundPickTasks,
      outboundOrders: s.outboundOrders,
      outboundVerifications: s.outboundVerifications,
      skuMasters: s.skuMasters,
      skuBarcodes: s.skuBarcodes,
      outboundAction: s.outboundAction,
    })),
  )
  const { customerCode, customerName, sku } = useLookups()
  const { confirm } = useConfirm()
  const [params, setParams] = useSearchParams()
  const waveNo = params.get('wave') ?? ''
  const waveRef = useRef<HTMLInputElement>(null)
  const scanRef = useRef<HTMLInputElement>(null)
  const materialRef = useRef<HTMLInputElement>(null)
  const [waveValue, setWaveValue] = useState('')
  const [scanValue, setScanValue] = useState('')
  const [materialValue, setMaterialValue] = useState('')
  const [flash, setFlash] = useState<ScanFlash>()
  const [feedback, setFeedback] = useState<WorkbenchPromptState>()
  const [feedbackLang, setFeedbackLang] = useState(i18n.language)
  const [pending, setPending] = useState<PendingReview>()
  const [focusTick, setFocusTick] = useState(0)

  // 结果文案在发生时已翻译；切换语言时清掉，回到当前语言的默认提示
  if (feedbackLang !== i18n.language) {
    setFeedbackLang(i18n.language)
    setFeedback(undefined)
  }

  const viewOf = (order: OutboundOrder): WaveOrderView => {
    const assignments = orderAssignments(db, order.no)
      .filter((assignment) => assignment.activeQty > 0)
      .map((assignment) => ({
        assignmentId: assignment.id,
        skuCode: assignment.line.skuCode,
        qty: assignment.activeQty,
      }))
    const eligible = assignments.length === 1 && assignments[0].qty === 1
    const record = db.outboundVerifications
      .filter((v) => v.orderNo === order.no && !v.deleted)
      .sort((a, b) => b.at.localeCompare(a.at))[0]
    return {
      order,
      eligible,
      cancelled: order.status === 'CANCELLED',
      pending: toVerifyQty(order),
      assignments,
      record,
    }
  }

  const candidateWaves = db.outboundWaves
    .filter((w) => w.warehouseCode === warehouseCode && waveStatus(w, db.outboundPickTasks) === 'COMPLETED')
    .map((w) => ({
      wave: w,
      views: w.members
        .map((no) => db.outboundOrders.find((o) => o.no === no))
        .filter((order): order is OutboundOrder => Boolean(order))
        .map(viewOf)
        .filter((view) => !view.cancelled && view.eligible),
    }))
    .filter((item) => item.views.some((view) => view.pending > 0))
    .sort((a, b) => b.wave.createdAt.localeCompare(a.wave.createdAt))

  const foundWave = db.outboundWaves.find(
    (w) => w.no.toLowerCase() === waveNo.toLowerCase() && w.warehouseCode === warehouseCode,
  )
  const foundWaveViews = foundWave
    ? foundWave.members
        .map((no) => db.outboundOrders.find((o) => o.no === no))
        .filter((order): order is OutboundOrder => Boolean(order))
        .map(viewOf)
    : []
  // 刷新或直接打开 ?wave= 时也要走和扫波次相同的校验，不能绕过拣货完成状态
  const waveIssue = (() => {
    if (!foundWave) return waveNo ? 'outbound.ui.stationSingleReasonNotFound' : undefined
    const status = waveStatus(foundWave, db.outboundPickTasks)
    if (status === 'CANCELLED') return 'outbound.ui.stationSingleReasonCancelled'
    if (status !== 'COMPLETED') return 'outbound.ui.stationSingleReasonNotPicked'
    const eligible = foundWaveViews.filter((view) => view.eligible && !view.cancelled)
    if (!eligible.length) return 'outbound.ui.stationSingleReasonNoOrders'
    if (!eligible.some((view) => view.pending > 0)) return 'outbound.ui.stationSingleReasonNothing'
    return undefined
  })()
  const wave = foundWave && !waveIssue ? foundWave : undefined
  const waveViews = foundWaveViews
  const eligibleViews = waveViews.filter((view) => view.eligible && !view.cancelled)
  const pendingViews = eligibleViews.filter((view) => view.pending > 0)
  const done = eligibleViews.length > 0 && pendingViews.length === 0
  const doneCount = eligibleViews.length - pendingViews.length

  // 波次 → 商品 → 包材依次扫：只有当前步骤的框可用，完成一步焦点自动跳到下一个框
  useEffect(() => {
    requestAnimationFrame(() => {
      if (!wave) waveRef.current?.focus()
      else if (pending) materialRef.current?.focus()
      else scanRef.current?.focus()
    })
  }, [focusTick, pending, wave])
  const refocus = () => setFocusTick((tick) => tick + 1)
  /** 弹窗关闭后 Radix 会恢复触发按钮焦点；先即时聚焦，再等关闭动画结束后补一次 */
  const refocusAfterDialog = () => {
    setFocusTick((tick) => tick + 1)
    window.setTimeout(() => setFocusTick((tick) => tick + 1), 250)
  }

  const clearInputs = () => {
    setWaveValue('')
    setScanValue('')
    setMaterialValue('')
  }
  const result = (ok: boolean, prompt: WorkbenchPromptState) => {
    setFlash((f) => ({ ok, key: (f?.key ?? 0) + 1 }))
    setFeedback(prompt)
    clearInputs()
    refocus()
  }

  const openWave = (code: string) => {
    const target = db.outboundWaves.find(
      (w) => w.no.toLowerCase() === code.toLowerCase() && w.warehouseCode === warehouseCode,
    )
    const miss = (detail: string) =>
      result(false, { tone: 'error', title: t('outbound.ui.stationSingleWaveMissTitle', { code }), detail })
    if (!target) return miss(t('outbound.ui.stationSingleReasonNotFound'))
    const status = waveStatus(target, db.outboundPickTasks)
    if (status === 'CANCELLED') return miss(t('outbound.ui.stationSingleReasonCancelled'))
    if (status !== 'COMPLETED') return miss(t('outbound.ui.stationSingleReasonNotPicked'))
    const views = target.members
      .map((no) => db.outboundOrders.find((o) => o.no === no))
      .filter((order): order is OutboundOrder => Boolean(order))
      .map(viewOf)
      .filter((view) => !view.cancelled && view.eligible)
    if (!views.some((view) => view.pending > 0)) {
      return miss(
        views.length ? t('outbound.ui.stationSingleReasonNothing') : t('outbound.ui.stationSingleReasonNoOrders'),
      )
    }
    setPending(undefined)
    setParams({ mode: 'single', wave: target.no })
    result(true, {
      tone: 'success',
      title: t('outbound.ui.stationSingleOpenedTitle', { no: target.no }),
      detail: t('outbound.ui.stationSingleOpenedDetail', {
        count: views.length,
        pending: sum(views, (view) => view.pending),
      }),
    })
  }

  const resolveSkuCode = (order: OutboundOrder, code: string) => {
    const text = code.trim().toUpperCase()
    const direct = db.skuMasters.find((m) => m.customerId === order.customerId && m.code.toUpperCase() === text)?.code
    if (direct) return direct
    const barcode = db.skuBarcodes.find(
      (b) =>
        b.ownerCode === customerCode(order.customerId) &&
        b.status === 'ENABLED' &&
        b.barcode.toLowerCase() === code.trim().toLowerCase(),
    )
    return barcode?.skuCode
  }

  const matchInOrder = (order: OutboundOrder, code: string) => {
    const text = code.trim()
    const rows = verifyRows(db, order, {}).filter((row) => row.remaining > 0)
    const serialRow = rows.find(
      (row) => row.sn && row.serialsLeft.some((sn) => sn.toLowerCase() === text.toLowerCase()),
    )
    if (serialRow) return serialRow
    const skuCode = resolveSkuCode(order, code)
    return skuCode ? rows.find((row) => row.skuCode === skuCode) : undefined
  }

  /** 提交一单：箱号默认第 1 箱；装箱时带包材，仅复核时不带 */
  const submit = (target: PendingReview, material?: string) => {
    const records = useDb.getState().outboundVerifications
    const boxNo = nextBoxNo(target.order, records)
    const res = db.outboundAction(
      {
        type: 'VERIFY',
        no: target.order.no,
        method: 'PACK',
        containerType: 'PACKAGE',
        containerNo: boxNo,
        packMaterial: material,
        lines: [{ assignmentId: target.row.id, qty: 1, serialNos: target.serialNos }],
      },
      operator,
    )
    if (!res.ok) {
      result(false, {
        tone: 'error',
        title: t('outbound.ui.stationSubmitFailTitle'),
        detail: t(res.errorKey, res.params),
      })
      return
    }
    const record = useDb.getState().outboundVerifications.find((v) => v.no === res.no)
    const last = pendingViews.length === 1
    setPending(undefined)
    result(true, {
      tone: 'success',
      title: material
        ? t('outbound.ui.stationSinglePackedTitle', { no: target.order.no, box: boxNo, material })
        : t('outbound.ui.stationSingleVerifiedTitle', { no: target.order.no }),
      detail: [
        t('outbound.ui.stationLabelPrinted', { no: record?.trackingNo ?? '' }),
        last ? t('outbound.ui.stationSingleAllDoneDetail') : '',
      ]
        .filter(Boolean)
        .join(' · '),
    })
  }

  const scanItem = (code: string) => {
    if (!wave) return
    let hit: { view: WaveOrderView; row: VerifyRow } | undefined
    for (const view of pendingViews) {
      const row = matchInOrder(view.order, code)
      if (row) {
        hit = { view, row }
        break
      }
    }
    if (!hit) {
      const inWave = eligibleViews.some((view) => {
        const skuCode = resolveSkuCode(view.order, code)
        return skuCode ? view.assignments.some((assignment) => assignment.skuCode === skuCode) : false
      })
      result(false, {
        tone: 'error',
        title: inWave
          ? t('outbound.ui.stationSingleFullTitle', { code })
          : t('outbound.ui.stationSingleMissTitle', { code }),
        detail: inWave ? t('outbound.ui.stationSingleFullDetail') : t('outbound.ui.stationSingleMissDetail'),
      })
      return
    }
    const { view, row } = hit
    let serialNos: string[] = []
    if (row.sn) {
      const serial = row.serialsLeft.find((sn) => sn.toLowerCase() === code.trim().toLowerCase())
      if (!serial) {
        result(false, {
          tone: 'error',
          title: t('outbound.ui.stationNeedSnTitle', { sku: row.skuCode }),
          detail: t('outbound.ui.stationNeedSnDetail'),
        })
        return
      }
      serialNos = [serial]
    }
    const target = { order: view.order, row, serialNos }
    if (!packing) {
      submit(target)
      return
    }
    setPending(target)
    result(true, {
      tone: 'success',
      title: t('outbound.ui.stationSingleMatchedTitle', { sku: row.skuCode, no: view.order.no }),
      detail: t('outbound.ui.stationSingleScanMaterialDetail'),
    })
  }

  const scanMaterial = (code: string) => {
    if (!pending) return
    const material = findPackMaterial(code)
    if (!material) {
      result(false, {
        tone: 'error',
        title: t('outbound.ui.stationMaterialMissTitle', { code }),
        detail: t('outbound.ui.stationMaterialMissDetail', { list: PACK_MATERIALS.map((m) => m.code).join(' / ') }),
      })
      return
    }
    submit(pending, material.code)
  }

  /** 撤销已提交的一单一件复核记录，回到待扫商品 */
  const undoRecord = async (record: OutboundVerification) => {
    const count = sum(record.lines, (line) => line.effectiveQty)
    const ok = await confirm({
      title: t('outbound.ui.stationRedoTitle', { box: record.containerNo }),
      description: t('outbound.ui.stationRedoDesc', { count }),
      variant: 'destructive',
    })
    if (!ok) {
      refocusAfterDialog()
      return
    }
    const res = db.outboundAction({ type: 'DELETE_VERIFY', no: record.no }, operator)
    if (!res.ok) {
      result(false, {
        tone: 'error',
        title: t('outbound.ui.stationSubmitFailTitle'),
        detail: t(res.errorKey, res.params),
      })
      refocusAfterDialog()
      return
    }
    result(true, {
      tone: 'warning',
      title: t('outbound.ui.stationRedoneTitle', { box: record.containerNo }),
      detail: t('outbound.ui.stationRedoneDetail', { count }),
    })
    refocusAfterDialog()
  }

  /** 点列表里的条码/SKU：填进商品条码框，回车即匹配订单 */
  const pickCode = (code: string) => {
    setScanValue(code)
    setFeedback({
      tone: 'info',
      title: t('outbound.ui.stationPickedTitle', { code }),
      detail: t('outbound.ui.stationPickedDetail'),
    })
    refocus()
  }

  const cancelPending = () => {
    const no = pending?.order.no
    setPending(undefined)
    result(false, {
      tone: 'warning',
      title: t('outbound.ui.stationSingleCancelPending'),
      detail: no ? t('outbound.ui.stationSingleCancelPendingDetail', { no }) : '',
    })
  }

  const onReset = async () => {
    if (pending) {
      const ok = await confirm({
        title: t('outbound.ui.stationSingleResetPendingTitle'),
        description: t('outbound.ui.stationSingleResetPendingDetail', { no: pending.order.no }),
        variant: 'destructive',
      })
      if (!ok) {
        refocusAfterDialog()
        return
      }
    }
    setPending(undefined)
    clearInputs()
    setParams({ mode: 'single' })
    setFeedback(undefined)
    refocusAfterDialog()
  }

  const defaultPrompt: WorkbenchPromptState = !wave
    ? waveNo && waveIssue
      ? {
          tone: 'error',
          title: t('outbound.ui.stationSingleWaveMissTitle', { code: waveNo }),
          detail: t(waveIssue),
        }
      : { tone: 'warning', title: t('outbound.ui.stationSingleScanWaveTitle') }
    : pending
      ? {
          tone: 'info',
          title: t('outbound.ui.stationSingleScanMaterialTitle', { no: pending.order.no }),
        }
      : done
        ? {
            tone: 'success',
            title: t('outbound.ui.stationSingleAllDoneTitle', { count: eligibleViews.length }),
            detail: t('outbound.ui.stationSingleAllDoneDetail'),
          }
        : { tone: 'info', title: t('outbound.ui.stationSingleScanItemTitle') }

  return (
    <PageContainer
      fill
      title={t('menu.verifyStation')}
      actions={
        <VerifyPackSetting
          onChange={() => {
            setPending(undefined)
            setFeedback(undefined)
            clearInputs()
            refocusAfterDialog()
          }}
        />
      }
    >
      <div className="grid min-h-0 flex-1 gap-3 xl:grid-cols-[360px_minmax(0,1fr)]">
        <Panel className="flex min-h-0 flex-col gap-3 overflow-hidden p-4">
          <VerifyModeButtons
            mode="single"
            onSwitch={(mode) => {
              if (mode === 'single') return
              setPending(undefined)
              setParams({ mode: 'multi' })
            }}
          />
          <WorkbenchCompactPrompt prompt={feedback ?? defaultPrompt} />

          <div className="flex min-h-0 flex-1 flex-col gap-3 overflow-y-auto pr-1">
            <div className="flex flex-col gap-1.5">
              <span className="text-sm font-medium">{t('outbound.ui.waveNo')}</span>
              <ScanField
                inputRef={waveRef}
                fallback={!wave}
                flash={!wave ? flash : undefined}
                disabled={Boolean(wave)}
                className={cn(wave && doneFieldClass)}
                placeholder={t('outbound.ui.stationSingleScanWave')}
                value={wave ? wave.no : waveValue}
                onChange={setWaveValue}
                onEnter={() => waveValue.trim() && openWave(waveValue.trim())}
              />
            </div>

            <div className="flex flex-col gap-1.5">
              <span className="text-sm font-medium">{t('outbound.ui.sortBarcodeLabel')}</span>
              <ScanField
                inputRef={scanRef}
                fallback={Boolean(wave) && !pending}
                flash={wave && !pending ? flash : undefined}
                disabled={!wave || Boolean(pending)}
                className={cn(pending && doneFieldClass)}
                placeholder={t('outbound.ui.stationSingleScanItem')}
                value={pending ? pending.row.skuCode : scanValue}
                onChange={setScanValue}
                onEnter={() => scanValue.trim() && scanItem(scanValue.trim())}
              />
            </div>

            {packing && (
              <div className="flex flex-col gap-1.5">
                <span className="text-sm font-medium">{t('outbound.ui.stationMaterial')}</span>
                <ScanField
                  inputRef={materialRef}
                  fallback={Boolean(pending)}
                  flash={pending ? flash : undefined}
                  disabled={!pending}
                  placeholder={t('outbound.ui.stationScanMaterial')}
                  value={materialValue}
                  onChange={setMaterialValue}
                  onEnter={() => materialValue.trim() && scanMaterial(materialValue.trim())}
                />
                {pending && <MaterialHint onPick={scanMaterial} />}
              </div>
            )}

            {wave && (
              <div className="grid grid-cols-2 gap-2 text-sm">
                <div className="rounded-lg border px-2.5 py-2">
                  <div className="text-muted-foreground">{t('outbound.ui.stationSingleOrders')}</div>
                  <div className="text-xl font-semibold tabular-nums">
                    {doneCount} / {eligibleViews.length}
                  </div>
                </div>
                <div className="rounded-lg border px-2.5 py-2">
                  <div className="text-muted-foreground">{t('outbound.ui.stationSinglePendingLabel')}</div>
                  <div className="text-xl font-semibold tabular-nums">{pendingViews.length}</div>
                </div>
              </div>
            )}
          </div>

          <div className="flex shrink-0 flex-col gap-2 border-t pt-3">
            {pending && (
              <Button variant="outline" onClick={cancelPending}>
                {t('outbound.ui.stationSingleCancelPending')}
              </Button>
            )}
            <Button variant="outline" disabled={!wave && !waveNo} onClick={() => void onReset()}>
              {t('outbound.ui.sortReset')}
            </Button>
          </div>
        </Panel>

        <Panel className="flex min-h-0 flex-col gap-3 overflow-hidden p-4">
          {!wave ? (
            <>
              <h2 className="text-base font-medium">{t('outbound.ui.stationSingleCandidates')}</h2>
              {candidateWaves.length === 0 ? (
                <div className="flex min-h-40 flex-col items-center justify-center gap-2 rounded-xl border border-dashed text-center text-muted-foreground">
                  <Waves className="size-8 opacity-40" />
                  <p className="text-base">{t('outbound.ui.stationSingleNoCandidates')}</p>
                </div>
              ) : (
                <div className="grid gap-2 sm:grid-cols-2 xl:grid-cols-3">
                  {candidateWaves.map(({ wave: w, views }) => (
                    <button
                      key={w.no}
                      type="button"
                      className="flex items-center gap-3 rounded-xl border bg-card px-4 py-3 text-left transition-colors hover:bg-muted/40"
                      onClick={() => openWave(w.no)}
                    >
                      <Waves className="size-6 shrink-0 text-primary" />
                      <span className="min-w-0 flex-1">
                        <DocNoTail value={w.no} tail={4} className="text-lg" />
                        <span className="mt-1 block truncate text-sm text-muted-foreground">
                          {customerCode(w.customerId)} · {customerName(w.customerId)}
                        </span>
                      </span>
                      <span className="shrink-0 text-right text-sm text-muted-foreground">
                        <span className="block">
                          {t('outbound.ui.stationSingleOrderCount', { count: views.length })}
                        </span>
                        <span className="block">
                          {t('outbound.ui.stationSinglePendingCount', { count: sum(views, (view) => view.pending) })}
                        </span>
                      </span>
                    </button>
                  ))}
                </div>
              )}
            </>
          ) : (
            <>
              <div className="flex flex-wrap items-baseline justify-between gap-3">
                <div className="flex items-baseline gap-2">
                  <DocNoTail value={wave.no} tail={4} className="text-xl" />
                  <span className="text-sm text-muted-foreground">
                    {customerCode(wave.customerId)} · {customerName(wave.customerId)}
                  </span>
                </div>
                <span className="text-sm text-muted-foreground">
                  {t('outbound.ui.stationSingleOrders')}{' '}
                  <b className="text-base font-semibold text-foreground tabular-nums">
                    {doneCount} / {eligibleViews.length}
                  </b>
                </span>
              </div>

              <div className="min-h-0 flex-1 overflow-auto rounded-lg border">
                <table className="w-full text-sm">
                  <thead className="sticky top-0 z-10 bg-muted text-muted-foreground">
                    <tr>
                      <th className="px-3 py-2 text-left font-medium whitespace-nowrap">{t('outbound.ui.no')}</th>
                      <th className="px-3 py-2 text-left font-medium whitespace-nowrap">
                        {t('outbound.ui.stationBarcodeSku')}
                      </th>
                      <th className="px-3 py-2 text-left font-medium whitespace-nowrap">
                        {t('outbound.ui.stationProductName')}
                      </th>
                      <th className="px-3 py-2 text-left font-medium whitespace-nowrap">
                        {t('outbound.ui.stationSingleColStatus')}
                      </th>
                      <th className="px-3 py-2 text-left font-medium whitespace-nowrap">
                        {t('outbound.ui.stationBoxNo')}
                      </th>
                      <th className="px-3 py-2 text-left font-medium whitespace-nowrap">
                        {t('outbound.ui.stationMaterial')}
                      </th>
                      <th className="px-3 py-2 text-left font-medium whitespace-nowrap">
                        {t('outbound.ui.stationLabelNo')}
                      </th>
                    </tr>
                  </thead>
                  <tbody className="divide-y">
                    {waveViews.map((view) => {
                      const current = view.order.no === pending?.order.no
                      const assignment = view.assignments[0]
                      const master = assignment ? sku(assignment.skuCode, view.order.customerId) : undefined
                      const masterBarcodeDisabled =
                        Boolean(master?.barcode) &&
                        db.skuBarcodes.some(
                          (b) =>
                            b.ownerCode === customerCode(view.order.customerId) &&
                            b.skuCode === assignment?.skuCode &&
                            b.status !== 'ENABLED' &&
                            b.barcode.toLowerCase() === master!.barcode!.toLowerCase(),
                        )
                      const complete = view.pending === 0 && view.eligible && !view.cancelled
                      const record = complete ? view.record : undefined
                      return (
                        <tr
                          key={view.order.no}
                          className={cn(
                            (!view.eligible || view.cancelled) && 'opacity-50',
                            current && 'bg-primary/5 shadow-[inset_3px_0_0_var(--color-primary)]',
                            complete && 'bg-success/5',
                          )}
                        >
                          <td className="px-3 py-2.5 whitespace-nowrap">
                            <Link
                              className="hover:underline"
                              to={`/wms/outbound/orders/${encodeURIComponent(view.order.no)}?tab=reviews`}
                            >
                              <DocNoTail value={view.order.no} tail={4} className="text-base" />
                            </Link>
                            <div
                              className="mt-0.5 max-w-48 truncate text-xs text-muted-foreground"
                              title={`${view.order.recipient} · ${view.order.address}`}
                            >
                              {view.order.recipient}
                            </div>
                          </td>
                          <td className="min-w-48 px-3 py-2.5">
                            {assignment ? (
                              <PickableProductCode
                                barcodes={master?.barcode && !masterBarcodeDisabled ? [master.barcode] : []}
                                sku={assignment.skuCode}
                                onPick={wave && !pending && view.eligible && view.pending > 0 ? pickCode : undefined}
                              />
                            ) : (
                              <Empty />
                            )}
                          </td>
                          <td className="min-w-32 px-3 py-2.5">
                            <WorkbenchProductName name={master?.name} />
                          </td>
                          <td
                            className={cn(
                              'px-3 py-2.5 text-base whitespace-nowrap',
                              current
                                ? 'font-medium text-primary'
                                : complete
                                  ? 'text-success-text'
                                  : 'text-muted-foreground',
                            )}
                          >
                            {view.cancelled
                              ? t('outbound.ui.stationSingleOrderCancelled')
                              : !view.eligible
                                ? t('outbound.ui.stationSingleIneligible')
                                : current
                                  ? t('outbound.ui.stationSinglePacking')
                                  : complete
                                    ? t('outbound.ui.stationSingleOrderDone')
                                    : t('outbound.ui.stationSingleOrderWaiting')}
                            {complete && record && (
                              <button
                                type="button"
                                className="mt-1 block text-xs text-destructive hover:underline"
                                onClick={() => void undoRecord(record)}
                              >
                                {t('outbound.ui.stationRedo')}
                              </button>
                            )}
                          </td>
                          <td className="px-3 py-2.5 whitespace-nowrap">
                            {record ? (
                              <BizCode>{record.containerNo}</BizCode>
                            ) : current ? (
                              <BizCode className="text-muted-foreground">
                                {nextBoxNo(view.order, db.outboundVerifications)}
                              </BizCode>
                            ) : (
                              <Empty />
                            )}
                          </td>
                          <td className="px-3 py-2.5">{record?.packMaterial ?? <Empty />}</td>
                          <td className="px-3 py-2.5 whitespace-nowrap">
                            {record?.trackingNo ? <BizCode>{record.trackingNo}</BizCode> : <Empty />}
                          </td>
                        </tr>
                      )
                    })}
                  </tbody>
                </table>
              </div>
            </>
          )}
        </Panel>
      </div>
    </PageContainer>
  )
}

/** 包材候选：小字列出演示包材，点击等同扫码 */
export function MaterialHint({ onPick }: { onPick: (code: string) => void }) {
  const { t } = useTranslation()
  return (
    <p className="flex flex-wrap items-center gap-x-2 gap-y-1 text-sm text-muted-foreground">
      {t('outbound.ui.stationMaterialOptions')}
      {PACK_MATERIALS.map((material) => (
        <button
          key={material.code}
          type="button"
          className="text-primary hover:underline"
          title={material.size}
          onClick={() => onPick(material.code)}
        >
          {material.code}
        </button>
      ))}
    </p>
  )
}
