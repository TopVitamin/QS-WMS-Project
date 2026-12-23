import { Grid3X3, RotateCcw, Undo2, Waves } from 'lucide-react'
import { useEffect, useRef, useState } from 'react'
import { useTranslation } from 'react-i18next'
import { useSearchParams } from 'react-router'
import { useShallow } from 'zustand/react/shallow'
import { DocNoTail, Num } from '@/components/biz/display'
import { ProductCell } from '@/components/biz/product-cell'
import { PageContainer, Panel } from '@/components/biz/page-container'
import { ScanField, type ScanFlash } from '@/components/biz/scan-field'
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
import { useConfirm } from '@/hooks/use-confirm'
import { findSortTarget, sortProgress, type SortLine } from '@/lib/outbound-secondary-sort'
import { waveStatus } from '@/lib/outbound-derive'
import { toVerifyQty } from '@/lib/outbound-verify'
import { cn } from '@/lib/utils'
import { orderAssignments } from '@/mock/outbound-actions'
import { useDb, useLookups } from '@/mock/db'
import { useSettings } from '@/stores/settings'
import { secondarySortKey, useSecondarySortSession } from '@/stores/secondary-sort-session'
import type { OutboundOrder, OutboundWave } from '@/types/outbound'

/** 已完成的步骤：输入框禁用但保持可读，不再整体变淡 */
const doneFieldClass = 'border-border bg-muted/40 opacity-100'

/** 演示环境预置的播种墙；格口数用于容量校验，真实设备接入不在本期 */
const SORT_WALLS = [
  { code: 'WALL-01', slots: 20 },
  { code: 'WALL-02', slots: 12 },
  { code: 'WALL-03', slots: 12 },
] as const

interface SortSlotLine {
  assignmentId: string
  skuCode: string
  qty: number
  sorted: number
}

interface SortSlot {
  slot: number
  order: OutboundOrder
  lines: SortSlotLine[]
  required: number
  sorted: number
  complete: boolean
  cancelled: boolean
}

/**
 * 二次分拣工作台（播种墙）：
 * 左侧扫波次、选/扫播种墙、扫商品，右侧按墙格展示订单与进度。
 * 只记录本次播种进度，不改库存、预占、已拣和已复核。
 */
export function OutboundSecondarySortPage() {
  const { t, i18n } = useTranslation()
  const warehouseCode = useSettings((s) => s.warehouseCode)
  const db = useDb(
    useShallow((s) => ({
      outboundWaves: s.outboundWaves,
      outboundPickTasks: s.outboundPickTasks,
      outboundOrders: s.outboundOrders,
      skuMasters: s.skuMasters,
      skuBarcodes: s.skuBarcodes,
    })),
  )
  const { customerCode, customerName, sku } = useLookups()
  const { confirm } = useConfirm()
  const [params, setParams] = useSearchParams()
  const waveNo = params.get('wave') ?? ''
  const waveRef = useRef<HTMLInputElement>(null)
  const wallRef = useRef<HTMLInputElement>(null)
  const scanRef = useRef<HTMLInputElement>(null)
  const [waveValue, setWaveValue] = useState('')
  const [wallValue, setWallValue] = useState('')
  const [scanValue, setScanValue] = useState('')
  const [flash, setFlash] = useState<ScanFlash>()
  const [feedback, setFeedback] = useState<WorkbenchPromptState>()
  const [feedbackLang, setFeedbackLang] = useState(i18n.language)
  const [lastSlot, setLastSlot] = useState<number>()
  const [detailSlotNo, setDetailSlotNo] = useState<number>()
  const [focusTick, setFocusTick] = useState(0)
  const sessions = useSecondarySortSession((s) => s.sessions)
  const bind = useSecondarySortSession((s) => s.bind)
  const scan = useSecondarySortSession((s) => s.scan)
  const undo = useSecondarySortSession((s) => s.undo)
  const clear = useSecondarySortSession((s) => s.clear)

  // 结果文案在发生时已翻译；切换语言时清掉，回到当前语言的默认提示
  if (feedbackLang !== i18n.language) {
    setFeedbackLang(i18n.language)
    setFeedback(undefined)
  }

  const wave = db.outboundWaves.find(
    (w) => w.no.toLowerCase() === waveNo.toLowerCase() && w.warehouseCode === warehouseCode,
  )
  const session = wave ? sessions[secondarySortKey(warehouseCode, wave.no)] : undefined
  const wallCode = session?.wallCode ?? ''
  const wallSpec = SORT_WALLS.find((wall) => wall.code === wallCode)
  const capacity = wallSpec?.slots ?? 0

  const candidateWaves = db.outboundWaves
    .filter((w) => w.warehouseCode === warehouseCode && waveStatus(w, db.outboundPickTasks) === 'COMPLETED')
    .filter((w) => sortableSlots(w, db).some((slot) => !slot.cancelled && slot.required > 0))
    .filter((w) =>
      w.members.some((no) => {
        const order = db.outboundOrders.find((o) => o.no === no)
        return Boolean(order && order.status !== 'CANCELLED' && toVerifyQty(order) > 0)
      }),
    )
    .sort((a, b) => b.createdAt.localeCompare(a.createdAt))

  const slots = wave
    ? sortableSlots(wave, db).map((slot) => {
        const lines = slot.lines.map((line) => {
          const sorted = Math.min(session?.sorted[line.assignmentId] ?? 0, line.qty)
          return { ...line, sorted }
        })
        const required = lines.reduce((n, line) => n + line.qty, 0)
        const sorted = lines.reduce((n, line) => n + line.sorted, 0)
        return { ...slot, lines, required, sorted, complete: required > 0 && sorted >= required }
      })
    : []

  const allLines: SortLine[] = slots
    .filter((slot) => !slot.cancelled)
    .flatMap((slot) =>
      slot.lines.map((line) => ({
        assignmentId: line.assignmentId,
        orderNo: slot.order.no,
        slot: slot.slot,
        skuCode: line.skuCode,
        qty: line.qty,
        sorted: line.sorted,
      })),
    )
  const progress = sortProgress(allLines)
  const activeSlots = slots.filter((slot) => !slot.cancelled && slot.required > 0)
  const doneOrders = activeSlots.filter((slot) => slot.complete).length
  const done = activeSlots.length > 0 && doneOrders === activeSlots.length
  const detailSlot = slots.find((slot) => slot.slot === detailSlotNo)

  const refocus = () => setFocusTick((tick) => tick + 1)
  // 波次 → 播种墙 → 商品依次扫：只有当前步骤的框可用，完成一步焦点自动跳到下一个框
  useEffect(() => {
    requestAnimationFrame(() => {
      if (!wave) waveRef.current?.focus()
      else if (!wallCode) wallRef.current?.focus()
      else scanRef.current?.focus()
    })
  }, [focusTick, wallCode, wave])

  /** 推荐格口数够用的最小播种墙 */
  const neededSlots = wave ? sortableSlots(wave, db).length : 0
  const recommendedWall = [...SORT_WALLS].sort((a, b) => a.slots - b.slots).find((wall) => wall.slots >= neededSlots)

  const result = (ok: boolean, prompt: WorkbenchPromptState) => {
    setFlash((f) => ({ ok, key: (f?.key ?? 0) + 1 }))
    setFeedback(prompt)
    clearInputs()
    refocus()
  }
  const notify = (prompt: WorkbenchPromptState) => {
    setFeedback(prompt)
    clearInputs()
    refocus()
  }
  function clearInputs() {
    setWaveValue('')
    setWallValue('')
    setScanValue('')
  }

  const openWave = (code: string) => {
    const target = db.outboundWaves.find(
      (w) => w.no.toLowerCase() === code.toLowerCase() && w.warehouseCode === warehouseCode,
    )
    if (!target) {
      result(false, {
        tone: 'error',
        title: t('outbound.ui.sortWaveMissTitle', { code }),
        detail: t('outbound.ui.sortWaveReasonNotFound'),
      })
      return
    }
    const status = waveStatus(target, db.outboundPickTasks)
    if (status === 'CANCELLED') {
      result(false, {
        tone: 'error',
        title: t('outbound.ui.sortWaveMissTitle', { code }),
        detail: t('outbound.ui.sortWaveReasonCancelled'),
      })
      return
    }
    if (status !== 'COMPLETED') {
      result(false, {
        tone: 'error',
        title: t('outbound.ui.sortWaveMissTitle', { code }),
        detail: t('outbound.ui.sortWaveReasonNotPicked'),
      })
      return
    }
    const targetSlots = sortableSlots(target, db).filter((slot) => !slot.cancelled && slot.required > 0)
    if (targetSlots.length === 0) {
      result(false, {
        tone: 'error',
        title: t('outbound.ui.sortWaveMissTitle', { code }),
        detail: t('outbound.ui.sortWaveReasonNothing'),
      })
      return
    }
    if (
      !target.members.some((no) => {
        const order = db.outboundOrders.find((o) => o.no === no)
        return Boolean(order && order.status !== 'CANCELLED' && toVerifyQty(order) > 0)
      })
    ) {
      result(false, {
        tone: 'error',
        title: t('outbound.ui.sortWaveMissTitle', { code }),
        detail: t('outbound.ui.sortWaveReasonNothing'),
      })
      return
    }

    const wallToUse = sessions[secondarySortKey(warehouseCode, target.no)]?.wallCode
    setParams({ wave: target.no })
    result(true, {
      tone: 'success',
      title: t('outbound.ui.sortWaveLoadedTitle', { no: target.no }),
      detail: wallToUse
        ? t('outbound.ui.sortWaveLoadedWithWallDetail', { count: targetSlots.length, wall: wallToUse })
        : t('outbound.ui.sortWaveLoadedDetail', { count: targetSlots.length }),
    })
  }

  const chooseWall = (code: string) => {
    const normalized = code.trim().toUpperCase()
    const spec = SORT_WALLS.find((wall) => wall.code === normalized)
    if (!spec) {
      result(false, {
        tone: 'error',
        title: t('outbound.ui.sortWallMissTitle', { code }),
        detail: t('outbound.ui.sortWallMissDetail', { list: SORT_WALLS.map((wall) => wall.code).join(' / ') }),
      })
      return
    }
    if (!wave) return
    const targetSlots = sortableSlots(wave, db)
    if (targetSlots.length > spec.slots) {
      result(false, {
        tone: 'error',
        title: t('outbound.ui.sortWallCapacityErrorTitle'),
        detail: t('outbound.ui.sortWallCapacityErrorDetail', {
          need: targetSlots.length,
          wall: spec.code,
          capacity: spec.slots,
        }),
      })
      return
    }
    if (wallCode && wallCode !== normalized && progress.sorted > 0) {
      result(false, {
        tone: 'error',
        title: t('outbound.ui.sortWallBoundTitle', { wall: wallCode }),
        detail: t('outbound.ui.sortWallBoundDetail'),
      })
      return
    }
    bind(secondarySortKey(warehouseCode, wave.no), normalized)
    result(true, {
      tone: 'success',
      title: t('outbound.ui.sortWallBoundSuccessTitle', { wall: normalized }),
      detail: t('outbound.ui.sortWallBoundSuccessDetail', { no: wave.no }),
    })
  }

  const resolveSku = (code: string) => {
    if (!wave) return undefined
    const upper = code.trim().toUpperCase()
    const direct = db.skuMasters.find((m) => m.customerId === wave.customerId && m.code.toUpperCase() === upper)?.code
    if (direct) return direct
    const barcode = db.skuBarcodes.find(
      (b) =>
        b.ownerCode === customerCode(wave.customerId) &&
        b.status === 'ENABLED' &&
        b.barcode.toLowerCase() === code.trim().toLowerCase(),
    )
    return barcode?.skuCode
  }

  const scanItem = (code: string) => {
    if (!wave) return
    const skuCode = resolveSku(code)
    if (!skuCode) {
      result(false, {
        tone: 'error',
        title: t('outbound.ui.sortItemMissTitle', { code }),
        detail: t('outbound.ui.sortItemMissDetail'),
      })
      return
    }
    const target = findSortTarget(allLines, skuCode)
    if (!target) {
      const known = allLines.some((line) => line.skuCode === skuCode)
      result(false, {
        tone: 'error',
        title: known
          ? t('outbound.ui.sortItemFullTitle', { sku: skuCode })
          : t('outbound.ui.sortItemMissTitle', { code }),
        detail: known ? t('outbound.ui.sortItemFullDetail') : t('outbound.ui.sortItemMissDetail'),
      })
      return
    }
    scan(secondarySortKey(warehouseCode, wave.no), {
      assignmentId: target.assignmentId,
      orderNo: target.orderNo,
      slot: target.slot,
      skuCode: target.skuCode,
    })
    setLastSlot(target.slot)
    const next = progress.sorted + 1
    const finished = next >= progress.total
    result(
      true,
      finished
        ? {
            tone: 'success',
            title: t('outbound.ui.sortAllDoneTitle'),
            detail: t('outbound.ui.sortAllDoneDetail', {
              orders: activeSlots.length,
              count: progress.total,
            }),
          }
        : {
            tone: 'success',
            title: t('outbound.ui.sortBumpTitle', { sku: target.skuCode }),
            detail: t('outbound.ui.sortBumpDetail', {
              slot: target.slot,
              order: target.orderNo,
              done: next,
              total: progress.total,
            }),
          },
    )
  }

  const onWaveScan = () => {
    if (waveValue.trim()) openWave(waveValue.trim())
  }
  const onWallScan = () => {
    if (wallValue.trim()) chooseWall(wallValue.trim())
  }
  const onItemScan = () => {
    if (scanValue.trim()) scanItem(scanValue.trim())
  }

  const onUndo = () => {
    if (!wave || !session?.last) {
      result(false, {
        tone: 'error',
        title: t('outbound.ui.sortUndoEmptyTitle'),
        detail: t('outbound.ui.sortUndoEmptyDetail'),
      })
      return
    }
    undo(secondarySortKey(warehouseCode, wave.no))
    setLastSlot(undefined)
    notify({
      tone: 'warning',
      title: t('outbound.ui.sortUndoTitle', { slot: session.last.slot, sku: session.last.skuCode }),
      detail: t('outbound.ui.sortUndoDetail'),
    })
  }

  const onFinish = () => {
    setLastSlot(undefined)
    notify({
      tone: 'success',
      title: t('outbound.ui.sortAllDoneTitle'),
      detail: t('outbound.ui.sortAllDoneDetail', {
        orders: activeSlots.length,
        count: progress.total,
      }),
    })
  }

  const onReset = async () => {
    if (!wave) return
    const ok = await confirm({
      title: t('outbound.ui.sortReset'),
      description: t('outbound.ui.sortResetConfirm', { count: progress.sorted }),
      variant: 'destructive',
    })
    if (!ok) {
      refocus()
      return
    }
    clear(secondarySortKey(warehouseCode, wave.no))
    setParams({})
    clearInputs()
    setLastSlot(undefined)
    setDetailSlotNo(undefined)
    setFeedback(undefined)
    refocus()
  }

  const defaultPrompt: WorkbenchPromptState = !wave
    ? {
        tone: 'warning',
        title: t('outbound.ui.sortScanWaveTitle'),
      }
    : !wallCode
      ? {
          tone: 'warning',
          title: t('outbound.ui.sortScanWallTitle'),
        }
      : done
        ? {
            tone: 'success',
            title: t('outbound.ui.sortAllDoneTitle'),
            detail: t('outbound.ui.sortAllDoneDetail', {
              orders: activeSlots.length,
              count: progress.total,
            }),
          }
        : {
            tone: 'info',
            title: t('outbound.ui.sortScanItemTitle'),
          }
  const prompt = feedback ?? defaultPrompt

  return (
    <PageContainer fill title={t('menu.secondarySort')}>
      <div className="grid min-h-0 flex-1 gap-3 xl:grid-cols-[360px_minmax(0,1fr)]">
        <Panel className="flex min-h-0 flex-col gap-3 overflow-hidden p-4">
          <WorkbenchCompactPrompt prompt={prompt} />

          <div className="flex min-h-0 flex-1 flex-col gap-3 overflow-y-auto pr-1">
            <div className="flex flex-col gap-1.5">
              <span className="text-sm font-medium">{t('outbound.ui.waveNo')}</span>
              <ScanField
                inputRef={waveRef}
                flash={!wave ? flash : undefined}
                disabled={Boolean(wave)}
                className={cn(wave && doneFieldClass)}
                placeholder={t('outbound.ui.sortScanWave')}
                value={wave ? wave.no : waveValue}
                onChange={setWaveValue}
                onEnter={onWaveScan}
              />
              {!wave &&
                (candidateWaves.length === 0 ? (
                  <p className="text-sm text-muted-foreground">{t('outbound.ui.sortNoCandidates')}</p>
                ) : (
                  <div className="mt-1 flex flex-col gap-1.5">
                    <span className="text-sm text-muted-foreground">{t('outbound.ui.sortCandidateHint')}</span>
                    {candidateWaves.slice(0, 4).map((w) => {
                      const waveSlots = sortableSlots(w, db).filter((slot) => !slot.cancelled)
                      const total = waveSlots.reduce((n, slot) => n + slot.required, 0)
                      return (
                        <button
                          key={w.no}
                          type="button"
                          className="flex items-center gap-2 rounded-lg border bg-card px-3 py-2 text-left text-sm transition-colors hover:bg-muted/40"
                          onClick={() => openWave(w.no)}
                        >
                          <DocNoTail value={w.no} tail={4} className="min-w-0 flex-1" />
                          <span className="shrink-0 text-muted-foreground">
                            {t('outbound.ui.sortOrderCount', { count: w.members.length })} ·{' '}
                            {t('outbound.ui.sortRequiredQty', { count: total })}
                          </span>
                        </button>
                      )
                    })}
                  </div>
                ))}
            </div>

            <div className="flex flex-col gap-1.5">
              <span className="text-sm font-medium">{t('outbound.ui.sortWallLabel')}</span>
              <ScanField
                inputRef={wallRef}
                flash={wave && !wallCode ? flash : undefined}
                disabled={!wave || Boolean(wallCode)}
                className={cn(wallCode && doneFieldClass)}
                placeholder={t('outbound.ui.sortScanWall')}
                value={wallCode || wallValue}
                onChange={setWallValue}
                onEnter={onWallScan}
              />
              {wave && !wallCode && (
                <p className="text-sm text-muted-foreground">
                  {recommendedWall ? (
                    <>
                      {t('outbound.ui.sortWallRecommend')}{' '}
                      <button
                        type="button"
                        className="font-medium text-primary hover:underline"
                        onClick={() => chooseWall(recommendedWall.code)}
                      >
                        {recommendedWall.code}
                      </button>
                      {' · '}
                      {t('outbound.ui.sortWallRecommendDetail', {
                        slots: recommendedWall.slots,
                        count: neededSlots,
                      })}
                    </>
                  ) : (
                    t('outbound.ui.sortWallNoFit', { count: neededSlots })
                  )}
                </p>
              )}
            </div>

            <div className="flex flex-col gap-1.5">
              <span className="text-sm font-medium">{t('outbound.ui.sortBarcodeLabel')}</span>
              <ScanField
                inputRef={scanRef}
                flash={wave && wallCode ? flash : undefined}
                disabled={!wave || !wallCode}
                placeholder={t('outbound.ui.sortScanItem')}
                value={scanValue}
                onChange={setScanValue}
                onEnter={onItemScan}
              />
            </div>
          </div>

          <div className="flex shrink-0 flex-col gap-2 border-t pt-3">
            <Button className="h-11 w-full text-base" disabled={!done} onClick={onFinish}>
              {t('outbound.ui.sortFinish')}
            </Button>
            <div className="grid grid-cols-2 gap-2">
              {session?.last && (
                <Button variant="outline" className="h-10 w-full" onClick={onUndo}>
                  <Undo2 data-icon="inline-start" />
                  {t('outbound.ui.sortUndo')}
                </Button>
              )}
              <Button
                variant="outline"
                className={cn('h-10 w-full', !session?.last && 'col-span-2')}
                disabled={!wave}
                onClick={() => void onReset()}
              >
                <RotateCcw data-icon="inline-start" />
                {t('outbound.ui.sortReset')}
              </Button>
            </div>
          </div>
        </Panel>

        <Panel className="flex min-h-0 flex-col gap-3 overflow-hidden p-4">
          <div className="flex flex-wrap items-start justify-between gap-3">
            <div>
              <h2 className="flex items-center gap-2 text-base font-medium">
                <Grid3X3 className="size-5 text-primary" />
                {wallCode ? t('outbound.ui.sortWallTitle', { wall: wallCode }) : t('outbound.ui.sortWallLabel')}
              </h2>
            </div>
            <div className="flex flex-col items-end gap-2">
              <div className="flex flex-wrap items-center gap-4 text-sm">
                <span className="flex items-baseline gap-1.5 text-muted-foreground">
                  {t('outbound.ui.sortProgressOrders')}
                  <b className="text-base font-semibold text-foreground tabular-nums">
                    <Num value={doneOrders} /> / <Num value={activeSlots.length} />
                  </b>
                </span>
                <span className="flex items-baseline gap-1.5 text-muted-foreground">
                  {t('outbound.ui.sortProgressItems')}
                  <b className="text-base font-semibold text-foreground tabular-nums">
                    <Num value={progress.sorted} /> / <Num value={progress.total} />
                  </b>
                </span>
              </div>
              <div
                className={cn('flex flex-wrap items-center gap-3 text-sm text-muted-foreground', !wallSpec && 'hidden')}
              >
                <span className="flex items-center gap-1.5">
                  <span className="size-3 rounded-sm border bg-card" />
                  {t('outbound.ui.sortLegendUnfinished')}
                </span>
                <span className="flex items-center gap-1.5">
                  <span className="size-3 rounded-sm border border-warning bg-warning/20" />
                  {t('outbound.ui.sortLegendCurrent')}
                </span>
                <span className="flex items-center gap-1.5">
                  <span className="size-3 rounded-sm border border-success bg-success/20" />
                  {t('outbound.ui.sortLegendDone')}
                </span>
                <span className="flex items-center gap-1.5">
                  <span className="size-3 rounded-sm border border-dashed bg-muted/20" />
                  {t('outbound.ui.sortLegendEmpty')}
                </span>
              </div>
            </div>
          </div>

          <div className="min-h-0 flex-1 overflow-y-auto">
            {!wave ? (
              <div className="flex h-full min-h-48 flex-col items-center justify-center gap-2 rounded-xl border border-dashed text-muted-foreground">
                <Waves className="size-8 opacity-40" />
                <p className="text-base">{t('outbound.ui.sortNoWaveGrid')}</p>
              </div>
            ) : !wallSpec ? (
              <div className="flex h-full min-h-48 flex-col items-center justify-center gap-2 rounded-xl border border-dashed text-muted-foreground">
                <Grid3X3 className="size-8 opacity-40" />
                <p className="text-base">{t('outbound.ui.sortNoWallGrid')}</p>
              </div>
            ) : (
              <div className="grid grid-cols-2 gap-2.5 sm:grid-cols-3 lg:grid-cols-4 2xl:grid-cols-5">
                {Array.from({ length: capacity }, (_, index) => {
                  const slot = slots[index]
                  if (!slot) {
                    return (
                      <div
                        key={`empty-${index}`}
                        className="flex min-h-24 flex-col items-center justify-center gap-1 rounded-lg border border-dashed bg-muted/20 text-sm text-muted-foreground"
                      >
                        <span className="grid size-7 place-items-center rounded-full border text-xs">{index + 1}</span>
                        <span>{t('outbound.ui.sortSlotEmpty')}</span>
                      </div>
                    )
                  }
                  const current = slot.slot === lastSlot
                  const skuCount = slot.lines.length
                  const statusLabel = slot.cancelled
                    ? t('outbound.ui.sortSlotCancelled')
                    : slot.complete
                      ? t('outbound.ui.sortLegendDone')
                      : current
                        ? t('outbound.ui.sortLegendCurrent')
                        : slot.sorted > 0
                          ? t('outbound.ui.sortLegendInProgress')
                          : t('outbound.ui.sortSlotNotStarted')
                  return (
                    <button
                      key={slot.order.no}
                      type="button"
                      onClick={() => setDetailSlotNo(slot.slot)}
                      className={cn(
                        'flex min-h-32 flex-col gap-1 rounded-lg border p-3 text-left transition-colors',
                        slot.cancelled && 'opacity-50',
                        slot.complete
                          ? 'border-success/40 bg-success/10 hover:bg-success/15'
                          : current
                            ? 'border-warning bg-warning/10 ring-4 ring-warning/20'
                            : 'bg-card hover:bg-muted/30',
                        current && slot.complete && 'ring-4 ring-warning/30',
                      )}
                      aria-label={t('outbound.ui.sortSlotAria', {
                        no: slot.slot,
                        order: slot.order.no,
                        sorted: slot.sorted,
                        required: slot.required,
                      })}
                    >
                      <div className="flex items-center justify-between gap-2">
                        <span
                          className={cn(
                            'grid size-7 place-items-center rounded-full border text-sm font-semibold',
                            slot.complete
                              ? 'border-success text-success-text'
                              : current
                                ? 'border-warning text-warning-text'
                                : 'text-muted-foreground',
                          )}
                        >
                          {slot.slot}
                        </span>
                        <span
                          className={cn(
                            'text-sm',
                            slot.cancelled
                              ? 'text-muted-foreground'
                              : slot.complete
                                ? 'text-success-text'
                                : current
                                  ? 'font-medium text-warning-text'
                                  : slot.sorted > 0
                                    ? 'text-primary'
                                    : 'text-muted-foreground',
                          )}
                        >
                          {statusLabel}
                        </span>
                      </div>
                      <DocNoTail value={slot.order.no} tail={4} className="text-base font-semibold" />
                      <span
                        className="truncate text-sm text-muted-foreground"
                        title={customerName(slot.order.customerId)}
                      >
                        {customerCode(slot.order.customerId)} · {customerName(slot.order.customerId)}
                      </span>
                      <div className="mt-0.5 flex items-baseline gap-1 whitespace-nowrap">
                        <span className="text-sm text-muted-foreground">{t('outbound.ui.sortSlotSorted')}</span>
                        <span className="text-2xl leading-tight font-bold tabular-nums">{slot.sorted}</span>
                        <span className="text-sm text-muted-foreground">
                          / {slot.required} {t('outbound.ui.sortSlotUnit')}
                        </span>
                      </div>
                      <span className="mt-auto truncate text-sm text-muted-foreground">
                        {slot.cancelled
                          ? t('outbound.ui.sortSlotCancelled')
                          : slot.complete
                            ? t('outbound.ui.sortSlotSkuDone', { count: skuCount })
                            : t('outbound.ui.sortSlotSkuPending', {
                                count: skuCount,
                                pending: Math.max(0, slot.required - slot.sorted),
                              })}
                      </span>
                    </button>
                  )
                })}
              </div>
            )}
          </div>
        </Panel>
      </div>

      <Dialog open={detailSlotNo !== undefined} onOpenChange={(open) => !open && setDetailSlotNo(undefined)}>
        <DialogContent className="sm:max-w-lg">
          <DialogHeader>
            <DialogTitle>{t('outbound.ui.sortSlotDetailTitle', { no: detailSlot?.slot ?? '' })}</DialogTitle>
            <DialogDescription>
              {detailSlot
                ? `${detailSlot.order.no} · ${customerCode(detailSlot.order.customerId)} ${customerName(detailSlot.order.customerId)}`
                : ''}
            </DialogDescription>
          </DialogHeader>
          {detailSlot &&
            (detailSlot.cancelled ? (
              <p className="text-sm text-muted-foreground">{t('outbound.ui.sortSlotCancelled')}</p>
            ) : (
              <div className="overflow-hidden rounded-lg border">
                <table className="w-full text-sm">
                  <thead className="bg-muted/40 text-muted-foreground">
                    <tr>
                      <th className="px-3 py-2 text-left font-medium">{t('outbound.ui.sortDetailProduct')}</th>
                      <th className="w-16 px-2 py-2 text-right font-medium">{t('outbound.ui.sortDetailRequired')}</th>
                      <th className="w-16 px-2 py-2 text-right font-medium">{t('outbound.ui.sortDetailSorted')}</th>
                      <th className="w-20 px-3 py-2 text-right font-medium">{t('outbound.ui.sortDetailPending')}</th>
                    </tr>
                  </thead>
                  <tbody className="divide-y">
                    {skuRows(detailSlot.lines).map((row) => {
                      const master = sku(row.skuCode, detailSlot.order.customerId)
                      const pending = row.qty - row.sorted
                      return (
                        <tr key={row.skuCode} className={cn(pending === 0 && 'bg-success/5')}>
                          <td className="px-3 py-2">
                            <ProductCell code={row.skuCode} barcode={master?.barcode} name={master?.name} />
                          </td>
                          <td className="px-2 py-2 text-right text-base tabular-nums">{row.qty}</td>
                          <td className="px-2 py-2 text-right text-base font-semibold tabular-nums">{row.sorted}</td>
                          <td className="px-3 py-2 text-right tabular-nums">
                            {pending === 0 ? (
                              <span className="text-success-text">{t('outbound.ui.sortLegendDone')}</span>
                            ) : (
                              <span className="text-base font-semibold text-warning-text">{pending}</span>
                            )}
                          </td>
                        </tr>
                      )
                    })}
                  </tbody>
                  <tfoot className="border-t bg-muted/20">
                    <tr>
                      <td className="px-3 py-2 text-muted-foreground">
                        {t('outbound.ui.sortDetailTotal', { count: skuRows(detailSlot.lines).length })}
                      </td>
                      <td className="px-2 py-2 text-right tabular-nums">{detailSlot.required}</td>
                      <td className="px-2 py-2 text-right font-semibold tabular-nums">{detailSlot.sorted}</td>
                      <td className="px-3 py-2 text-right font-semibold tabular-nums">
                        {detailSlot.required - detailSlot.sorted}
                      </td>
                    </tr>
                  </tfoot>
                </table>
              </div>
            ))}
          <DialogFooter>
            <Button variant="outline" onClick={() => setDetailSlotNo(undefined)}>
              {t('outbound.ui.sortSlotDetailClose')}
            </Button>
          </DialogFooter>
        </DialogContent>
      </Dialog>
    </PageContainer>
  )
}

/**
 * 格口明细按 SKU 汇总：同一 SKU 可能从多个库位/批次拣出（多条拣货份额），作业员只关心这个商品还要放几件。
 * 没放完的排前面，同状态按 SKU 编码排。
 */
function skuRows(lines: SortSlotLine[]) {
  const bySku = new Map<string, { skuCode: string; qty: number; sorted: number }>()
  lines.forEach((line) => {
    const row = bySku.get(line.skuCode) ?? { skuCode: line.skuCode, qty: 0, sorted: 0 }
    row.qty += line.qty
    row.sorted += line.sorted
    bySku.set(line.skuCode, row)
  })
  return [...bySku.values()].sort(
    (a, b) => Number(a.sorted >= a.qty) - Number(b.sorted >= b.qty) || a.skuCode.localeCompare(b.skuCode),
  )
}

/** 波次成员按格口顺序展开；已取消成员保留格口但不可分拣 */
function sortableSlots(
  wave: OutboundWave,
  db: {
    outboundOrders: OutboundOrder[]
    outboundPickTasks: Parameters<typeof orderAssignments>[0]['outboundPickTasks']
  },
): SortSlot[] {
  return wave.members.flatMap((no, index) => {
    const order = db.outboundOrders.find((o) => o.no === no)
    if (!order) return []
    const cancelled = order.status === 'CANCELLED'
    const lines = cancelled
      ? []
      : orderAssignments(db, no)
          .filter((assignment) => assignment.activeQty > 0)
          .map((assignment) => ({
            assignmentId: assignment.id,
            skuCode: assignment.line.skuCode,
            qty: assignment.activeQty,
            sorted: 0,
          }))
    return [
      {
        slot: index + 1,
        order,
        lines,
        required: lines.reduce((n, line) => n + line.qty, 0),
        sorted: 0,
        complete: false,
        cancelled,
      },
    ]
  })
}
