import { useEffect, useState } from 'react'
import { pdaToast as toast } from '@/lib/pda-toast'
import { PdaButton, PdaListItem, PdaSection } from '@/components/pda/pda-card'
import { PdaFooter, PdaHeader } from '@/components/pda/pda-header'
import { ScanInput, type ScanMessage } from '@/components/pda/scan-input'
import { lineUnreceivedQty } from '@/lib/inbound-derive'
import { isBatchTracked, receiveBatchLabel } from '@/lib/inbound-receive'
import { beep } from '@/lib/scan-beep'
import { useDb } from '@/mock/db'
import { QtyTriple, ReceiveContext } from './receive-shared'
import type { ReceiveFlow } from './use-receive-flow'

/** 容器作业（PDA 收货 PRD §3、§5）：在当前容器里逐个扫商品；新增容器、提交收货 */
export function ReceiveBoxStep({ flow }: { flow: ReceiveFlow }) {
  const { t, nav, session, order, orderReceivable, isNewSkuInOrder } = flow
  const releaseEmptyContainer = useDb((s) => s.releaseEmptyContainer)
  const [message, setMessage] = useState<ScanMessage>()
  const boxKey = nav.param('box')
  const box = session.boxes.find((b) => b.key === boxKey)

  useEffect(() => {
    if (!order || !orderReceivable) nav.replace('order')
    else if (!box) nav.replace('container')
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [order?.inboundNo, orderReceivable, box?.key])

  if (!order || !box) return null
  const openItems = order.items.filter((i) => lineUnreceivedQty(i) > 0)
  const hasSessionLines = flow.lineCount > 0
  /** 本容器已录商品（按首次录入顺序），同一商品的批次行排在一起 */
  const boxSkus = [...new Set(box.lines.map((l) => l.skuCode))]

  const rowsOf = (skuCode: string) => box.lines.filter((l) => l.skuCode === skuCode)

  /**
   * 新品先阻断并自动进入量方屏（PDA 新品量方 PRD §3），量方完成回到容器作业。
   * `row` 为空：普通商品打开它在本容器的唯一一行，批次商品新增一条批次行。
   */
  const openLine = (skuCode: string, entry: 'scan' | 'pick', row?: string) => {
    if (isNewSkuInOrder(skuCode)) {
      beep(false)
      nav.go('measure', { box: box.key, sku: skuCode })
      return
    }
    nav.go('line', { box: box.key, sku: skuCode, entry, row })
  }

  const onScan = (code: string) => {
    const skuCode = flow.resolveSku(code)
    if (!skuCode) {
      setMessage({ tone: 'error', text: t('pda.notInOrder') })
      return false
    }
    const rows = rowsOf(skuCode)
    if (rows.length === 0 && flow.thisRemain(skuCode, box.key) <= 0) {
      setMessage({ tone: 'error', text: t('pdaReceive.fullThisTime', { sku: skuCode }) })
      return false
    }
    // 批次商品已有批次行：不猜扫的是哪一批，让作业员点选批次或添加批次
    if (rows.length > 0 && isBatchTracked(flow.master(skuCode))) {
      setMessage({ tone: 'info', text: t('pdaReceive.pickBatch', { sku: skuCode, count: rows.length }) })
      return true
    }
    openLine(skuCode, 'scan', rows[0]?.rowId)
    return true
  }

  /** 新增容器、提交收货前：校验并暂存当前容器（PDA 收货 PRD §5.1） */
  const stashCurrent = () => {
    if (box.lines.length === 0) return true
    const invalid = flow.validateBoxes([box])
    if (invalid) {
      void flow.notice(
        t('pdaReceive.blockedTitle'),
        t('pdaReceive.lineInvalid', { box: flow.boxLabel(box), sku: invalid.skuCode, reason: t(invalid.errorKey) }),
      )
      return false
    }
    session.stashBox(box.key)
    return true
  }

  const addContainer = () => {
    if (box.lines.length === 0) {
      if (box.containerNo && !box.bulkPiece)
        releaseEmptyContainer({
          warehouseCode: order.warehouseCode,
          containerNo: box.containerNo,
          inboundNo: order.inboundNo,
        })
      session.dropEmptyBox(box.key)
      nav.returnTo('container')
      return
    }
    if (!stashCurrent()) return
    toast.success(t('pdaReceive.stashed', { box: flow.boxLabel(box) }))
    nav.returnTo('container')
  }

  const submit = () => {
    if (!stashCurrent()) return
    nav.go('submit')
  }

  return (
    <>
      <PdaHeader title={t('pda.receive')} onBack={() => nav.back({ step: 'container' })} />
      <ReceiveContext flow={flow} box={box} />
      <div className="flex flex-1 flex-col gap-3 overflow-y-auto p-3">
        <ScanInput
          label={t('pdaReceive.promptSku')}
          onScan={onScan}
          message={message}
          candidates={openItems
            .filter((i) => flow.thisRemain(i.skuCode) > 0 || rowsOf(i.skuCode).length > 0)
            .map((i) => ({ value: flow.sku(i.skuCode)?.barcode ?? i.skuCode, label: i.skuCode }))}
        />

        {box.lines.length > 0 && (
          <PdaSection title={t('pdaReceive.boxLines', { count: box.lines.length })}>
            {boxSkus.map((skuCode) => {
              const rows = rowsOf(skuCode)
              const config = flow.master(skuCode)
              const tracked = isBatchTracked(config)
              return (
                <div key={skuCode} className="flex flex-col gap-2">
                  {rows.map((l, i) => (
                    <PdaListItem key={l.rowId} chevron onClick={() => openLine(skuCode, 'pick', l.rowId)}>
                      <div className="font-mono text-base font-semibold">{skuCode}</div>
                      <div className="line-clamp-2 text-sm">{flow.sku(skuCode)?.name}</div>
                      {tracked && (
                        <div className="text-sm font-medium">
                          {t('pdaReceive.batchRow', { n: i + 1 })} ·{' '}
                          {l.goodQty + l.defectQty === 0
                            ? t('pdaReceive.rejectOnlyRow')
                            : (receiveBatchLabel(l, config) ?? t('pdaReceive.batchPending'))}
                        </div>
                      )}
                      <QtyTriple lines={[l]} />
                    </PdaListItem>
                  ))}
                  {tracked && (
                    <PdaButton
                      variant="outline"
                      className="h-11"
                      disabled={flow.rowLimit(skuCode, box) <= 0}
                      onClick={() => openLine(skuCode, 'pick')}
                    >
                      {t('pdaReceive.addBatch', { sku: skuCode })}
                    </PdaButton>
                  )}
                </div>
              )
            })}
          </PdaSection>
        )}

        <PdaSection title={t('pdaReceive.remainTitle')}>
          {openItems.map((i) => {
            const remain = flow.thisRemain(i.skuCode)
            return (
              <PdaListItem
                key={i.skuCode}
                onClick={() => {
                  const rows = rowsOf(i.skuCode)
                  if (remain <= 0 && rows.length === 0) {
                    flow.failScan(t('pdaReceive.fullThisTime', { sku: i.skuCode }))
                    return
                  }
                  // 批次商品点待收明细：新增一条批次行；普通商品打开本容器的那一行
                  openLine(i.skuCode, 'pick', isBatchTracked(flow.master(i.skuCode)) ? undefined : rows[0]?.rowId)
                }}
              >
                <div className="flex items-center gap-3">
                  <div className="min-w-0 flex-1">
                    <div className="font-mono text-base font-semibold">{i.skuCode}</div>
                    <div className="line-clamp-2 text-sm">{flow.sku(i.skuCode)?.name}</div>
                  </div>
                  <div className="shrink-0 text-right text-base font-semibold text-primary tabular-nums">
                    {t('pdaReceive.thisRemain', { count: remain })}
                  </div>
                </div>
              </PdaListItem>
            )
          })}
        </PdaSection>
      </div>
      <PdaFooter hint={hasSessionLines ? undefined : t('pdaReceive.boxEmptyHint')}>
        <PdaButton variant="outline" className="flex-1" onClick={addContainer}>
          {t('pdaReceive.addContainer')}
        </PdaButton>
        <PdaButton className="flex-1" disabled={!hasSessionLines} onClick={submit}>
          {t('pdaReceive.submitReceipt')}
        </PdaButton>
      </PdaFooter>
    </>
  )
}
