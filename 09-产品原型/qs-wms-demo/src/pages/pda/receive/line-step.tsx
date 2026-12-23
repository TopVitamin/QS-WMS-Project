import { useEffect, useRef, useState } from 'react'
import { PdaButton, PdaCard } from '@/components/pda/pda-card'
import { PdaChoiceGroup } from '@/components/pda/pda-choice-group'
import { PdaFooter, PdaHeader } from '@/components/pda/pda-header'
import { QtyStepper } from '@/components/pda/qty-stepper'
import { Input } from '@/components/ui/input'
import { Textarea } from '@/components/ui/textarea'
import { nowIso } from '@/lib/clock'
import { inboundExpiryIssue, warehouseLocalDate } from '@/lib/inventory-derive'
import { beep } from '@/lib/scan-beep'
import { completeExpiryDatePair, updateExpiryDatePair } from '@/lib/expiry-date'
import { usePdaScanListener } from '@/hooks/use-pda-scan-listener'
import {
  applyReceiveDraftChange,
  defaultReceiveDraft,
  duplicateBatchRow,
  emptyReceiveDraft,
  isBatchTracked,
  parseSerialNos,
  stripRejectOnlyTrace,
  REJECT_REASONS,
  validateInboundReceiveDraft,
  type InboundReceiveDraft,
  type ReceiveQtyField,
  type RejectReason,
} from '@/lib/inbound-receive'
import type { InboundOrderLine } from '@/types/wms'
import { nextBatchRowId, type ReceiveSessionBox } from '@/stores/pda-receive-session'
import { ReceiveContext } from './receive-shared'
import type { ReceiveFlow } from './use-receive-flow'

/** 本行录入（PDA 收货 PRD §4）：良品、不良品、拒收一屏录入；再扫同一商品良品 +1 */
export function ReceiveLineStep({ flow }: { flow: ReceiveFlow }) {
  const { nav, session, order, orderReceivable } = flow
  const boxKey = nav.param('box')
  const skuCode = nav.param('sku')
  const entry = nav.param('entry') === 'scan' ? 'scan' : 'pick'
  const box = session.boxes.find((b) => b.key === boxKey)
  const item = order?.items.find((i) => i.skuCode === skuCode)
  // 普通商品一个容器只有一行（键就是 SKU）；批次商品没带行键就是新增一批
  const tracked = isBatchTracked(skuCode ? flow.master(skuCode) : undefined)
  const rowId = nav.param('row') ?? (tracked ? undefined : skuCode)

  useEffect(() => {
    if (!order || !orderReceivable) nav.replace('order')
    else if (!box) nav.replace('container')
    else if (!item) nav.replace('box', { box: box.key })
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [order?.inboundNo, orderReceivable, box?.key, item?.skuCode])

  if (!order || !box || !item) return null
  return (
    <LineEditor
      key={`${box.key}|${item.skuCode}|${rowId ?? 'new'}|${entry}`}
      flow={flow}
      box={box}
      item={item}
      entry={entry}
      rowId={rowId}
    />
  )
}

function initialDraft(saved: InboundReceiveDraft | undefined, entry: 'scan' | 'pick', limit: number) {
  if (entry === 'pick') return { draft: saved ?? defaultReceiveDraft(limit), full: false }
  const base = saved ?? emptyReceiveDraft()
  const next = applyReceiveDraftChange(base, 'goodQty', base.goodQty + 1, limit)
  return next.ok ? { draft: next.draft, full: false } : { draft: base, full: true }
}

function LineEditor({
  flow,
  box,
  item,
  entry,
  rowId,
}: {
  flow: ReceiveFlow
  box: ReceiveSessionBox
  item: InboundOrderLine
  entry: 'scan' | 'pick'
  /** 为空表示新增一条批次行 */
  rowId?: string
}) {
  const { t, nav, session } = flow
  const limit = flow.rowLimit(item.skuCode, box, rowId)
  const master = flow.master(item.skuCode)
  const tracked = isBatchTracked(master)
  const saved = rowId ? box.lines.find((l) => l.rowId === rowId) : undefined
  const skuRows = box.lines.filter((l) => l.skuCode === item.skuCode)
  /** 第几批：已有行按本容器内顺序，新增行排在最后 */
  const rowNo = saved ? skuRows.indexOf(saved) + 1 : skuRows.length + 1
  const [init] = useState(() => initialDraft(saved, entry, limit))
  const [draft, setDraft] = useState<InboundReceiveDraft>(init.draft)
  const reasonsRef = useRef<HTMLDivElement>(null)

  useEffect(() => {
    if (init.full) flow.failScan(t('pdaReceive.fullThisTime', { sku: item.skuCode }))
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [])

  const hasReject = draft.rejectedQty > 0
  useEffect(() => {
    if (hasReject) reasonsRef.current?.scrollIntoView({ block: 'nearest', behavior: 'smooth' })
  }, [hasReject])

  const total = draft.goodQty + draft.defectQty + draft.rejectedQty
  const spare = Math.max(0, limit - total)
  const change = (field: ReceiveQtyField) => (value: number) => {
    const res = applyReceiveDraftChange(draft, field, value, limit)
    if (!res.ok) return false
    setDraft(res.draft)
    return true
  }

  /** 页面级扫码与数量框收到的扫码内容：同一商品良品 +1，其他商品先加入本容器 */
  const onScan = (code: string) => {
    const hit = flow.resolveSku(code)
    if (hit !== item.skuCode) {
      flow.failScan(hit ? t('pdaReceive.scanNextFirst') : t('pda.notInOrder'))
      return
    }
    const res = applyReceiveDraftChange(draft, 'goodQty', draft.goodQty + 1, limit)
    if (!res.ok) {
      flow.failScan(t('pdaReceive.fullThisTime', { sku: item.skuCode }))
      return
    }
    beep(true)
    setDraft(res.draft)
  }
  usePdaScanListener(onScan)

  const blocker =
    total <= 0 ? t('pdaReceive.needQty') : hasReject && !draft.rejectReason ? t('pdaReceive.needReason') : undefined

  /** 只拒收的行不进库存，不要求批次与效期 */
  const rejectOnly = draft.goodQty + draft.defectQty === 0

  const save = () => {
    const dates = master?.expiryEnabled && !rejectOnly ? completeExpiryDatePair(draft, master.shelfLifeDays) : undefined
    const savedDraft = stripRejectOnlyTrace(master?.expiryEnabled && dates ? { ...draft, ...dates } : draft)
    const err = validateInboundReceiveDraft({ ...draft, receivedQty: draft.goodQty + draft.defectQty }, limit)
    if (err) {
      flow.failScan(t(err))
      return
    }
    if (!rejectOnly && master?.batchEnabled && !draft.batchNo?.trim()) {
      flow.failScan(t('inbound.receive.batchRequired'))
      return
    }
    if (!rejectOnly && master?.expiryEnabled && !dates) {
      flow.failScan(t('inbound.receive.expiryDateOrProductionRequired'))
      return
    }
    if (
      master?.expiryEnabled &&
      savedDraft.productionDate &&
      savedDraft.expiryDate &&
      savedDraft.productionDate > savedDraft.expiryDate
    ) {
      flow.failScan(t('inbound.receive.dateOrderInvalid'))
      return
    }
    /** 效期准入在录入当场就提示，不等整单提交；提交时动作会再核对一次 */
    const admission = inboundExpiryIssue(
      rejectOnly ? undefined : savedDraft.expiryDate,
      master,
      warehouseLocalDate(flow.warehouse.timezone, new Date(nowIso())),
    )
    if (admission) {
      flow.failScan(t('inbound.receive.expiryBelowInboundDays', { sku: item.skuCode, ...admission }))
      return
    }
    if (master?.snEnabled) {
      if ((savedDraft.goodSerialNos ?? []).length !== savedDraft.goodQty || (savedDraft.defectSerialNos ?? []).length !== savedDraft.defectQty) {
        flow.failScan(t('inbound.receive.serialCount'))
        return
      }
    }
    const others = box.lines.filter((l) => l.skuCode === item.skuCode && l.rowId !== rowId)
    if (tracked && duplicateBatchRow([...others, savedDraft], master) >= 0) {
      flow.failScan(t('inbound.receive.batchRowDuplicate'))
      return
    }
    session.upsertLine(box.key, {
      ...savedDraft,
      receivedQty: savedDraft.goodQty + savedDraft.defectQty,
      skuCode: item.skuCode,
      rowId: rowId ?? nextBatchRowId(box.lines, item.skuCode),
    })
    beep(true)
    nav.returnTo('box', { box: box.key })
  }

  const remove = async () => {
    const ok = await flow.confirm({
      title: t('pdaReceive.removeLineTitle', { sku: item.skuCode, box: flow.boxLabel(box) }),
      confirmText: t('pdaReceive.removeLine'),
      variant: 'destructive',
    })
    if (!ok) return
    session.removeLine(box.key, saved!.rowId)
    nav.returnTo('box', { box: box.key })
  }

  return (
    <>
      <PdaHeader title={t('pda.receive')} onBack={() => nav.back({ step: 'box', params: { box: box.key } })} />
      <ReceiveContext flow={flow} box={box} />
      <div className="flex flex-1 flex-col gap-3 overflow-y-auto p-3">
        <PdaCard>
          <div className="flex items-start justify-between gap-2">
            <div className="font-mono text-xl font-bold">{item.skuCode}</div>
            {saved && (
              <button type="button" onClick={remove} className="min-h-8 px-1 text-sm text-destructive">
                {t('pdaReceive.removeLine')}
              </button>
            )}
          </div>
          <div className="line-clamp-2 text-base">{flow.sku(item.skuCode)?.name}</div>
          {tracked && <div className="mt-1 text-base font-semibold">{t('pdaReceive.batchRow', { n: rowNo })}</div>}
          <div className="mt-1 text-sm text-muted-foreground">
            {t('pdaReceive.planned', { planned: item.plannedQty, received: item.receivedQty })}{' '}
            <b className="text-base text-primary tabular-nums">{limit}</b>
          </div>
        </PdaCard>

        <PdaCard className="flex flex-col gap-2">
          <QtyStepper
            label={t('pdaReceive.good')}
            value={draft.goodQty}
            max={Math.max(0, limit - draft.defectQty - draft.rejectedQty)}
            onChange={change('goodQty')}
            onScanText={onScan}
          />
          <QtyStepper
            label={t('pdaReceive.defect')}
            value={draft.defectQty}
            max={draft.defectQty + draft.goodQty + spare}
            onChange={change('defectQty')}
            onScanText={onScan}
            tone="danger"
          />
          <QtyStepper
            label={t('pdaReceive.rejected')}
            value={draft.rejectedQty}
            max={draft.rejectedQty + draft.goodQty + spare}
            onChange={change('rejectedQty')}
            onScanText={onScan}
          />
        </PdaCard>

        {(master?.batchEnabled || master?.expiryEnabled || master?.snEnabled) && (
          <PdaCard className="flex flex-col gap-3">
            {rejectOnly && draft.rejectedQty > 0 && (master?.batchEnabled || master?.expiryEnabled) && (
              <p className="text-sm text-muted-foreground">{t('inbound.receive.rejectOnlyTraceHint')}</p>
            )}
            {master?.batchEnabled && (
              <label className="flex flex-col gap-1">
                <span className="text-sm text-muted-foreground">{t('inbound.batchNo')}</span>
                <Input
                  className="h-12 text-base"
                  value={draft.batchNo ?? ''}
                  placeholder={t('common.inputPlaceholder')}
                  required={!rejectOnly}
                  onChange={(e) => setDraft({ ...draft, batchNo: e.target.value })}
                />
              </label>
            )}
            {master?.expiryEnabled && (
              <div className="grid grid-cols-2 gap-2">
                <label className="flex flex-col gap-1">
                  <span className="text-sm text-muted-foreground">{t('inbound.productionDate')}</span>
                  <Input
                    className="h-12 text-base"
                    type="date"
                    value={draft.productionDate ?? ''}
                    required={!rejectOnly}
                    onChange={(e) =>
                      setDraft({ ...draft, ...updateExpiryDatePair(draft, 'productionDate', e.target.value, master.shelfLifeDays) })
                    }
                  />
                </label>
                <label className="flex flex-col gap-1">
                  <span className="text-sm text-muted-foreground">{t('inbound.expiryDate')}</span>
                  <Input
                    className="h-12 text-base"
                    type="date"
                    value={draft.expiryDate ?? ''}
                    required={!rejectOnly}
                    onChange={(e) =>
                      setDraft({ ...draft, ...updateExpiryDatePair(draft, 'expiryDate', e.target.value, master.shelfLifeDays) })
                    }
                  />
                </label>
                <p className="col-span-2 text-xs text-muted-foreground">{t('inventory.expiryDateCalculationHint')}</p>
              </div>
            )}
            {master?.snEnabled && draft.goodQty > 0 && (
              <label className="flex flex-col gap-1">
                <span className="text-sm text-muted-foreground">
                  {t('inbound.receive.goodSerialNos', { count: draft.goodQty })}
                </span>
                <Textarea
                  rows={2}
                  className="text-sm"
                  value={(draft.goodSerialNos ?? []).join('\n')}
                  placeholder={t('inbound.receive.serialPlaceholder')}
                  onChange={(e) => setDraft({ ...draft, goodSerialNos: parseSerialNos(e.target.value) })}
                />
              </label>
            )}
            {master?.snEnabled && draft.defectQty > 0 && (
              <label className="flex flex-col gap-1">
                <span className="text-sm text-muted-foreground">
                  {t('inbound.receive.defectSerialNos', { count: draft.defectQty })}
                </span>
                <Textarea
                  rows={2}
                  className="text-sm"
                  value={(draft.defectSerialNos ?? []).join('\n')}
                  placeholder={t('inbound.receive.serialPlaceholder')}
                  onChange={(e) => setDraft({ ...draft, defectSerialNos: parseSerialNos(e.target.value) })}
                />
              </label>
            )}
          </PdaCard>
        )}

        {hasReject && (
          <div ref={reasonsRef} className="flex flex-col gap-2">
            <div className="text-sm font-medium">{t('inbound.receive.rejectReasonLabel')}</div>
            <PdaChoiceGroup<RejectReason>
              options={REJECT_REASONS.map((r) => ({ value: r, label: t(`inbound.receive.rejectReason.${r}`) }))}
              value={draft.rejectReason as RejectReason | undefined}
              onChange={(v) => setDraft({ ...draft, rejectReason: v })}
            />
          </div>
        )}

        <div className="flex flex-wrap justify-between gap-x-3 text-sm text-muted-foreground">
          <span className="tabular-nums">{t('pdaReceive.total', { total, limit })}</span>
          <span>{t('pdaReceive.scanToCount')}</span>
        </div>
      </div>
      <PdaFooter hint={blocker}>
        <PdaButton variant="outline" className="w-24" onClick={() => nav.returnTo('box', { box: box.key })}>
          {t('common.back')}
        </PdaButton>
        <PdaButton className="flex-1" disabled={!!blocker} onClick={save}>
          {saved ? t('pdaReceive.saveLine') : t('pdaReceive.addToBox')}
        </PdaButton>
      </PdaFooter>
    </>
  )
}
