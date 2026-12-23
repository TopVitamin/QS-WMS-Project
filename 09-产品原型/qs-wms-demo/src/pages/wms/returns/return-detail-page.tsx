import { EMPTY_TEXT } from '@/lib/typography'
import { useMemo, useState } from 'react'
import { useTranslation } from 'react-i18next'
import { Link, useLocation, useNavigate, useParams } from 'react-router'
import { toast } from 'sonner'
import { useShallow } from 'zustand/react/shallow'
import { createDataColumns, DataTable } from '@/components/biz/data-table'
import { BizCode, CodeName, DateTime, DocNo, Empty, Num } from '@/components/biz/display'
import { ListCell, StagedFor } from '@/components/biz/doc-cells'
import { ProductCell } from '@/components/biz/product-cell'
import { DetailTabs } from '@/components/biz/detail-tabs'
import { DescriptionItem, Descriptions } from '@/components/biz/descriptions'
import { DetailOverview, DetailTitle, PageContainer, Section } from '@/components/biz/page-container'
import { StatusBadge, TagLabel } from '@/components/biz/status-badge'
import { SummaryCard, SummaryMetrics, SummaryProgress } from '@/components/biz/summary-card'
import { Button } from '@/components/ui/button'
import { returnOrderStatusMeta, returnSourceMeta } from '@/config/status'
import {
  canConfirmReturnReceiptClose,
  canReceiveReturn,
  finalShortQty,
  returnPutawayProgress,
  returnReceiptProgress,
  sumReturnLines,
} from '@/lib/return-derive'
import { useStagingInsight } from '@/hooks/use-doc-insight'
import { useDb, useLookups } from '@/mock/db'
import { useSettings } from '@/stores/settings'
import type { PutawayOrder } from '@/types/inbound'
import {
  isReturnRejectReason,
  RETURN_REJECT_REASON_LABEL_KEYS,
  type ReturnException,
  type ReturnOrder,
  type ReturnOrderLine,
  type ReturnReceiptRecord,
} from '@/types/return'
import type { AuditLog } from '@/types/wms'
import { auditLogColumns } from '../inbound/audit-log-columns'
import { ReturnCancelDialog, ReturnReceiptCloseDialog } from './return-dialogs'

export function ReturnDetailPage() {
  const { t } = useTranslation()
  const { returnNo } = useParams<{ returnNo: string }>()
  const navigate = useNavigate()
  const location = useLocation()
  const warehouseCode = useSettings((s) => s.warehouseCode)
  const order = useDb((s) => s.returnOrders.find((o) => o.returnNo === returnNo))
  const receipts = useDb(useShallow((s) => s.returnReceipts.filter((r) => r.returnNo === returnNo)))
  const exceptions = useDb(useShallow((s) => s.returnExceptions.filter((e) => e.returnNo === returnNo)))
  const putaways = useDb(
    useShallow((s) => s.putawayOrders.filter((p) => p.sourceType === 'RETURN' && p.sourceNo === returnNo)),
  )
  const auditLogs = useDb((s) => s.auditLogs)
  const result = useDb((s) => s.returnResults.find((r) => r.returnNo === returnNo))
  const closeReceipt = useDb((s) => s.closeReturnReceipt)
  const warehouseMasters = useDb((s) => s.warehouseMasters)
  const { customerCode, customerName, sku } = useLookups()
  const listSearch = (location.state as { listSearch?: string } | null)?.listSearch
  const backTo = listSearch ? `/wms/returns/orders?${listSearch}` : '/wms/returns/orders'
  const [cancelOpen, setCancelOpen] = useState(false)
  const [closeReceiptOpen, setCloseReceiptOpen] = useState(false)
  const operator = useSettings((s) => s.operator)

  if (!order || order.warehouseCode !== warehouseCode) {
    return (
      <PageContainer title={t('return.detailTitle')}>
        <Section title={t('return.receive.notFound')}>
          <p className="text-sm text-muted-foreground">{t('return.receive.notFound')}</p>
          <Button variant="outline" asChild>
            <Link to={backTo}>{t('return.backToList')}</Link>
          </Button>
        </Section>
      </PageContainer>
    )
  }

  return (
    <>
      <ReturnDetail
        order={order}
        receipts={receipts}
        exceptions={exceptions}
        putaways={putaways}
        auditLogs={auditLogs}
        result={result}
        onCloseReceipt={() => setCloseReceiptOpen(true)}
        backTo={backTo}
        onCancel={() => setCancelOpen(true)}
        warehouseName={warehouseMasters.find((w) => w.code === order.warehouseCode)?.name}
        customerCode={customerCode}
        customerName={customerName}
        skuInfo={(code) => {
          const master = sku(code, order.customerId)
          return { name: master?.name, barcode: master?.barcode }
        }}
        navigate={navigate}
        t={t}
      />
      {cancelOpen && <ReturnCancelDialog order={order} onClose={() => setCancelOpen(false)} />}
      {closeReceiptOpen && (
        <ReturnReceiptCloseDialog
          order={order}
          onClose={() => setCloseReceiptOpen(false)}
          onConfirm={() => {
            const result = closeReceipt({ returnNo: order.returnNo, operator })
            if (!result.ok) toast.error(t(result.errorKey, result.params))
            else toast.success(t('return.detail.receiptCloseSuccess'))
            setCloseReceiptOpen(false)
          }}
        />
      )}
    </>
  )
}

function ReturnDetail({
  order,
  receipts,
  exceptions,
  putaways,
  auditLogs,
  result,
  onCloseReceipt,
  backTo,
  onCancel,
  warehouseName,
  customerCode,
  customerName,
  skuInfo,
  navigate,
  t,
}: {
  order: ReturnOrder
  receipts: ReturnReceiptRecord[]
  exceptions: ReturnException[]
  putaways: PutawayOrder[]
  auditLogs: AuditLog[]
  result?: { status: 'SENT' | 'FAILED'; attempts: number }
  onCloseReceipt: () => void
  backTo: string
  onCancel: () => void
  warehouseName?: string
  customerCode: (id: string) => string
  customerName: (id: string) => string
  skuInfo: (code: string) => { name?: string; barcode?: string }
  navigate: ReturnType<typeof useNavigate>
  t: (key: string, opts?: Record<string, unknown>) => string
}) {
  const logs = auditLogs.filter(
    (l) =>
      (l.refType === 'RETURN' && l.refNo === order.returnNo) ||
      (l.refType === 'PUTAWAY' && putaways.some((p) => p.putawayNo === l.refNo)),
  )
  const lineColumns = useMemo(() => {
    const col = createDataColumns<ReturnOrderLine>()
    return col.columns([
      col.accessor('lineNo', { header: t('inbound.lineNo'), meta: { align: 'right' } }),
      ...(order.sourceType === 'DELIVERY_FAILED'
        ? [
            col.accessor('originalPackageNo', {
              header: t('return.originalPackageNo'),
              cell: ({ getValue }) => (getValue() ? <BizCode>{getValue()}</BizCode> : <Empty />),
            }),
          ]
        : []),
      col.accessor('skuCode', {
        header: t('common.sku'),
        cell: ({ getValue }) => {
          const master = skuInfo(getValue())
          return <ProductCell code={getValue()} barcode={master.barcode} name={master.name} />
        },
      }),
      col.accessor('plannedQty', {
        header: t('return.columns.plannedQty'),
        meta: { align: 'right' },
        cell: ({ getValue }) => <Num value={getValue()} />,
      }),
      col.accessor('receivedQty', {
        header: t('return.columns.receivedQty'),
        meta: { align: 'right' },
        cell: ({ getValue }) => <Num value={getValue()} />,
      }),
      col.accessor('rejectedQty', {
        header: t('return.columns.rejectedQty'),
        meta: { align: 'right' },
        cell: ({ getValue }) => <Num value={getValue()} />,
      }),
      col.accessor('goodQty', {
        header: t('inbound.lineReceivedGoodQty'),
        meta: { align: 'right' },
        cell: ({ getValue }) => <Num value={getValue()} />,
      }),
      col.accessor('defectQty', {
        header: t('inbound.lineReceivedDefectQty'),
        meta: { align: 'right' },
        cell: ({ getValue }) => <Num value={getValue()} />,
      }),
      col.accessor('putawayQty', {
        header: t('return.columns.putawayQty'),
        meta: { align: 'right' },
        cell: ({ getValue }) => <Num value={getValue()} />,
      }),
    ])
  }, [order.sourceType, skuInfo, t])

  const receiptColumns = useMemo(() => {
    const col = createDataColumns<ReturnReceiptRecord>()
    return col.columns([
      col.accessor('receiptNo', {
        header: t('return.columns.receiptNo'),
        cell: ({ getValue }) => <BizCode>{getValue()}</BizCode>,
      }),
      col.accessor('lines', {
        header: t('common.sku'),
        cell: ({ getValue }) => <Num value={getValue().length} />,
      }),
      col.accessor('receivedAt', {
        header: t('return.columns.receivedAt'),
        cell: ({ getValue }) => <DateTime value={getValue()} />,
      }),
      col.accessor('operator', { header: t('common.operator') }),
      col.accessor('stagingLocationCode', {
        header: t('inventory.location'),
        cell: ({ getValue }) => <BizCode>{getValue()}</BizCode>,
      }),
    ])
  }, [t])

  const putawayColumns = useMemo(() => {
    const col = createDataColumns<PutawayOrder>()
    return col.columns([
      col.accessor('putawayNo', {
        header: t('putaway.putawayNo'),
        cell: ({ getValue }) => (
          <DocNo onClick={() => navigate(`/wms/inbound/putaway/${getValue()}`)}>{getValue()}</DocNo>
        ),
      }),
      col.accessor('qualityType', {
        header: t('inventory.quality'),
        cell: ({ row }) => <TagLabel>{t(`enum.quality.${row.original.qualityType}`)}</TagLabel>,
      }),
      col.accessor('containerNo', {
        header: t('inbound.workContainerNo'),
        cell: ({ getValue }) => (getValue() ? <BizCode>{getValue()}</BizCode> : t('putaway.noContainer')),
      }),
      col.accessor((p) => p.planLines.reduce((n, l) => n + l.planQty, 0), {
        id: 'qty',
        header: t('putaway.planQty'),
        meta: { align: 'right' },
        cell: ({ getValue }) => <Num value={getValue()} />,
      }),
      col.accessor('status', {
        header: t('common.status'),
        cell: ({ row }) => (
          <StatusBadge
            meta={{
              tone: row.original.status === 'COMPLETED' ? 'green' : 'orange',
              labelKey: `status.putawayOrder.${row.original.status}`,
            }}
          />
        ),
      }),
      col.accessor('createdAt', {
        header: t('common.createdAt'),
        cell: ({ getValue }) => <DateTime value={getValue()} />,
      }),
    ])
  }, [navigate, t])

  const exceptionColumns = useMemo(() => {
    const col = createDataColumns<ReturnException>()
    return col.columns([
      col.accessor('exceptionNo', {
        header: t('return.columns.exceptionNo'),
        cell: ({ getValue }) => <BizCode>{getValue()}</BizCode>,
      }),
      col.accessor('skuCode', {
        header: t('common.sku'),
        cell: ({ getValue }) => {
          const master = skuInfo(getValue())
          return <ProductCell code={getValue()} barcode={master.barcode} name={master.name} />
        },
      }),
      col.accessor('qty', {
        header: t('return.columns.rejectedQty'),
        meta: { align: 'right' },
        cell: ({ getValue }) => <Num value={getValue()} />,
      }),
      col.accessor('rejectNote', {
        header: t('alignment.rejectNote'),
        cell: ({ getValue }) => getValue() || <Empty />,
      }),
      col.accessor('reason', {
        header: t('return.columns.reason'),
        cell: ({ getValue }) => {
          const reason = getValue()
          if (!reason) return <Empty />
          return isReturnRejectReason(reason) ? t(RETURN_REJECT_REASON_LABEL_KEYS[reason]) : reason
        },
      }),
      col.accessor('receiptNo', {
        header: t('return.columns.receiptNo'),
        cell: ({ getValue }) => <BizCode>{getValue()}</BizCode>,
      }),
    ])
  }, [skuInfo, t])

  const staging = useStagingInsight('RETURN')(order.returnNo)
  const totalPlanned = sumReturnLines(order, (l) => l.plannedQty)
  const totalReceived = sumReturnLines(order, (l) => l.receivedQty)
  const totalRejected = sumReturnLines(order, (l) => l.rejectedQty)
  const totalPutaway = sumReturnLines(order, (l) => l.putawayQty)
  const totalFinalShort = finalShortQty(order)

  return (
    <PageContainer
      title={
        <DetailTitle
          title={t('return.detailTitle')}
          code={order.returnNo}
          status={returnOrderStatusMeta[order.status]}
        />
      }
      actions={
        <>
          <Button variant="outline" asChild>
            <Link to={backTo}>{t('return.backToList')}</Link>
          </Button>
          {canReceiveReturn(order) && (
            <Button variant="outline" asChild>
              <Link to={`/wms/returns/orders/${order.returnNo}/receive`}>{t('return.receive.action')}</Link>
            </Button>
          )}
          {canReceiveReturn(order) && (
            <Button variant="outline" onClick={() => navigate(`/pda/return-receive?no=${order.returnNo}`)}>
              {t('return.receive.openPda')}
            </Button>
          )}
          {canConfirmReturnReceiptClose(order) && (
            <Button variant="outline" onClick={onCloseReceipt}>
              {t('return.detail.receiptClose')}
            </Button>
          )}
          {result?.status === 'FAILED' && (
            <Button variant="outline" asChild>
              <Link to={`/wms/system/instructions-results?returnNo=${encodeURIComponent(order.returnNo)}`}>
                {t('inbound.upstream.retry')}
              </Link>
            </Button>
          )}
          {totalReceived === 0 && order.status !== 'CANCELLED' && order.status !== 'COMPLETED' && (
            <Button variant="outline" onClick={onCancel}>
              {t('return.cancel.action')}
            </Button>
          )}
        </>
      }
    >
      <DetailOverview
        aside={
          <SummaryCard title={t('return.detail.progress')}>
            <SummaryProgress label={t('return.detail.receiptProgress')} {...returnReceiptProgress(order)} />
            <SummaryProgress
              label={t('return.detail.putawayProgress')}
              tone="green"
              {...returnPutawayProgress(order)}
            />
            <SummaryMetrics
              items={[
                { label: t('return.columns.plannedQty'), value: totalPlanned },
                { label: t('return.columns.receivedQty'), value: totalReceived, tone: 'blue' },
                {
                  label: t('return.columns.rejectedQty'),
                  value: totalRejected,
                  tone: 'red',
                  hidden: totalRejected === 0,
                },
                { label: t('return.columns.putawayQty'), value: totalPutaway, tone: 'green' },
                ...(totalFinalShort !== undefined
                  ? [{ label: t('return.detail.finalShortQty'), value: totalFinalShort, tone: 'orange' as const }]
                  : []),
              ]}
            />
          </SummaryCard>
        }
      >
        <Section title={t('return.detail.basic')}>
          <Descriptions columns={3}>
            <DescriptionItem label={t('alignment.creationMethod')}>
              {t(
                `alignment.method${order.creationMethod ?? (order.sourceType === 'DELIVERY_FAILED' ? 'DELIVERY_FAILED' : 'FORECAST')}`,
              )}
            </DescriptionItem>
            <DescriptionItem label={t('alignment.returnReason')}>{order.returnReason ?? EMPTY_TEXT}</DescriptionItem>
            <DescriptionItem label={t('return.sourceType')}>
              <TagLabel meta={returnSourceMeta[order.sourceType]} />
            </DescriptionItem>
            <DescriptionItem label={t('common.customer')}>
              <CodeName code={customerCode(order.customerId)} name={customerName(order.customerId)} />
            </DescriptionItem>
            <DescriptionItem label={t('insight.returnBuyer')}>{order.buyerName || <Empty />}</DescriptionItem>
            <DescriptionItem label={t('common.warehouse')}>
              <CodeName code={order.warehouseCode} name={warehouseName} />
            </DescriptionItem>
            <DescriptionItem label={t('return.upstreamNo')}>
              <BizCode>{order.upstreamNo}</BizCode>
            </DescriptionItem>
            <DescriptionItem label={t('return.originalOutboundNo')}>
              {order.originalOutboundNo ? <BizCode>{order.originalOutboundNo}</BizCode> : <Empty />}
            </DescriptionItem>
            <DescriptionItem label={t('alignment.originalSalesNo')}>
              {order.originalSalesNo ? <BizCode>{order.originalSalesNo}</BizCode> : <Empty />}
            </DescriptionItem>
            <DescriptionItem label={t('return.forecast.platformReturnNo')}>
              {order.platformReturnNo ? <BizCode>{order.platformReturnNo}</BizCode> : <Empty />}
            </DescriptionItem>
            <DescriptionItem label={t('return.trackingNo')}>
              {order.trackingNo ? <BizCode>{order.trackingNo}</BizCode> : <Empty />}
            </DescriptionItem>
            <DescriptionItem label={t('alignment.originalTrackingNo')}>
              {order.originalTrackingNo ? <BizCode>{order.originalTrackingNo}</BizCode> : <Empty />}
            </DescriptionItem>
            <DescriptionItem label={t('return.detail.receiptClosedBy')}>
              {order.receiveClosedBy || <Empty />}
            </DescriptionItem>
            <DescriptionItem label={t('return.detail.receiptClosedAt')}>
              <DateTime value={order.receiveClosedAt} />
            </DescriptionItem>
            <DescriptionItem label={t('return.detail.createdAt')}>
              <DateTime value={order.createdAt} />
            </DescriptionItem>
            <DescriptionItem label={t('return.detail.completedAt')}>
              <DateTime value={order.completedAt} />
            </DescriptionItem>
            <DescriptionItem label={t('return.detail.result')}>
              {result ? (
                <span className="inline-flex items-center gap-2">
                  <StatusBadge
                    meta={{
                      tone: result.status === 'SENT' ? 'green' : 'red',
                      labelKey: `inbound.upstream.resultStatuses.${result.status}`,
                    }}
                  />
                  <span className="text-xs text-muted-foreground">
                    {t('inbound.upstream.attempts', { count: result.attempts })}
                  </span>
                </span>
              ) : (
                <Empty />
              )}
            </DescriptionItem>
            <DescriptionItem label={t('return.detail.remark')}>{order.remark || <Empty />}</DescriptionItem>
          </Descriptions>
        </Section>
      </DetailOverview>

      {staging.stagingCodes.length > 0 && (
        <Section title={t('insight.sectionInboundStaging')}>
          <Descriptions columns={4}>
            <DescriptionItem label={t('insight.returnStaging')}>
              <ListCell values={staging.stagingCodes} />
            </DescriptionItem>
            <DescriptionItem label={t('insight.stagingQty')}>
              {staging.stagingQty ? <Num value={staging.stagingQty} /> : t('insight.noStaging')}
            </DescriptionItem>
            <DescriptionItem label={t('insight.stagedFor')}>
              <StagedFor since={staging.oldestSince} />
            </DescriptionItem>
            <DescriptionItem label={t('insight.goodDefect')}>
              <Num value={sumReturnLines(order, (l) => l.goodQty)} /> /{' '}
              <Num value={sumReturnLines(order, (l) => l.defectQty)} />
            </DescriptionItem>
            <DescriptionItem label={t('insight.usedContainers')} multiline>
              {staging.usedContainers.length ? <BizCode>{staging.usedContainers.join('、')}</BizCode> : <Empty />}
            </DescriptionItem>
            <DescriptionItem label={t('insight.pendingContainers')} multiline>
              {staging.pendingContainers.length ? <BizCode>{staging.pendingContainers.join('、')}</BizCode> : <Empty />}
            </DescriptionItem>
          </Descriptions>
        </Section>
      )}

      <DetailTabs
        param="tab"
        items={[
          {
            value: 'items',
            label: t('return.tabs.items'),
            count: order.items.length,
            content: (
              <DataTable
                data={order.items}
                columns={lineColumns}
                getRowId={(l) => String(l.lineNo)}
                selectable={false}
              />
            ),
          },
          {
            value: 'receipts',
            label: t('return.tabs.receipts'),
            count: receipts.length,
            content: (
              <DataTable
                data={receipts}
                columns={receiptColumns}
                getRowId={(r) => r.receiptNo}
                selectable={false}
                emptyText={t('return.tabs.empty.receipts')}
              />
            ),
          },
          {
            value: 'putaway',
            label: t('return.tabs.putaway'),
            count: putaways.length,
            content: (
              <DataTable
                data={putaways}
                columns={putawayColumns}
                getRowId={(p) => p.putawayNo}
                selectable={false}
                emptyText={t('return.tabs.empty.putaway')}
              />
            ),
          },
          {
            value: 'exceptions',
            label: t('return.tabs.exceptions'),
            count: exceptions.length,
            content: (
              <DataTable
                data={exceptions}
                columns={exceptionColumns}
                getRowId={(e) => e.exceptionNo}
                selectable={false}
                emptyText={t('return.tabs.empty.exceptions')}
              />
            ),
          },
          {
            value: 'logs',
            label: t('return.tabs.logs'),
            count: logs.length,
            content: (
              <DataTable
                data={logs}
                columns={auditLogColumns(t, { withPutawayNo: true })}
                getRowId={(l) => l.id}
                selectable={false}
                emptyText={t('return.tabs.empty.logs')}
              />
            ),
          },
        ]}
      />
    </PageContainer>
  )
}
