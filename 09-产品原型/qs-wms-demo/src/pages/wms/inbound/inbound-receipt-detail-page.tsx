import { useMemo } from 'react'
import { useTranslation } from 'react-i18next'
import { Link, useLocation, useNavigate, useParams } from 'react-router'
import { createDataColumns, DataTable } from '@/components/biz/data-table'
import { BizCode, CodeName, DateTime, DocNo, Empty, Num } from '@/components/biz/display'
import { DescriptionItem, Descriptions } from '@/components/biz/descriptions'
import { DetailOverview, DetailTitle, PageContainer, Panel, Section } from '@/components/biz/page-container'
import { ProductCell } from '@/components/biz/product-cell'
import { TagLabel } from '@/components/biz/status-badge'
import { SummaryCard, SummaryMetrics } from '@/components/biz/summary-card'
import { Button } from '@/components/ui/button'
import { qualityMeta } from '@/config/status'
import { receiptContainers } from '@/lib/inbound-receipt-container'
import { useDb, useLookups } from '@/mock/db'
import { useSettings } from '@/stores/settings'
import type { ReceiptRecord, ReceiptRecordLine } from '@/types/inbound'
import type { QualityType } from '@/types/wms'

interface ReceiptSerialRow {
  id: string
  lineNo: number
  skuCode: string
  containerNo?: string
  qualityType: QualityType
  serialNo: string
}

/** 收货记录详情：宽屏独立页，完整展示单头、数量汇总、收货明细与序列号 */
export function InboundReceiptDetailPage() {
  const { t } = useTranslation()
  const { inboundNo, receiptNo } = useParams<{ inboundNo: string; receiptNo: string }>()
  const navigate = useNavigate()
  const location = useLocation()
  const warehouseCode = useSettings((s) => s.warehouseCode)
  const receiptRecords = useDb((s) => s.receiptRecords)
  const warehouseMasters = useDb((s) => s.warehouseMasters)
  const { customerCode, customerName } = useLookups()
  const listSearch = (location.state as { listSearch?: string } | null)?.listSearch

  const inbounds = useDb((s) => s.inbounds)
  const record = receiptRecords.find(
    (candidate) => candidate.receiptNo === receiptNo && candidate.inboundNo === inboundNo,
  )
  const backTo = `/wms/inbound/orders/${inboundNo}?tab=receipts`

  if (!record || record.warehouseCode !== warehouseCode) {
    return (
      <PageContainer title={t('inbound.receiptDetailTitle')}>
        <Panel className="flex flex-col items-center gap-3 p-10">
          <div className="text-sm text-muted-foreground">{t('inbound.receiptNotFound')}</div>
          <Button variant="outline" asChild>
            <Link to={backTo} state={{ listSearch }}>
              {t('inbound.backToInbound')}
            </Link>
          </Button>
        </Panel>
      </PageContainer>
    )
  }

  const supply = inbounds.find((o) => o.inboundNo === record.inboundNo)?.supply
  const warehouseName = warehouseMasters.find((w) => w.code === record.warehouseCode)?.name
  const { containers, hasBulk } = receiptContainers(record)
  const containerText = [...containers, ...(hasBulk ? [t('inbound.bulkPiece')] : [])].join(t('common.listSeparator'))
  const receivedTotal = record.lines.reduce((sum, line) => sum + line.receivedQty, 0)
  const rejectedTotal = record.lines.reduce((sum, line) => sum + line.rejectedQty, 0)
  const goodTotal = record.lines.reduce((sum, line) => sum + line.goodQty, 0)
  const defectTotal = record.lines.reduce((sum, line) => sum + line.defectQty, 0)
  const serialTotal = record.lines.reduce(
    (sum, line) => sum + (line.goodSerialNos?.length ?? 0) + (line.defectSerialNos?.length ?? 0),
    0,
  )

  return (
    <PageContainer
      title={<DetailTitle title={t('inbound.receiptDetailTitle')} code={record.receiptNo} />}
      description={t('inbound.receiptLinesHint')}
      actions={
        <Button variant="outline" asChild>
          <Link to={backTo} state={{ listSearch }}>
            {t('inbound.backToInbound')}
          </Link>
        </Button>
      }
    >
      <DetailOverview
        aside={
          <SummaryCard title={t('inbound.receiptSummaryTitle')} description={t('inbound.receiptSummaryHint')}>
            <SummaryMetrics
              items={[
                { label: t('inbound.skuKinds'), value: new Set(record.lines.map((line) => line.skuCode)).size },
                { label: t('common.lineCount'), value: record.lines.length },
                {
                  label: t('inbound.workContainerNo'),
                  value: containers.length > 0 ? containers.length : t('inbound.bulkPiece'),
                },
                { label: t('inbound.receivedQty'), value: receivedTotal, tone: 'blue' },
                { label: t('inbound.rejectedQty'), value: rejectedTotal, tone: 'red', hidden: rejectedTotal === 0 },
                { label: t('inbound.goodQty'), value: goodTotal, tone: 'green' },
                { label: t('inbound.defectQty'), value: defectTotal, tone: 'orange', hidden: defectTotal === 0 },
                { label: t('inbound.serialCount'), value: serialTotal, hidden: serialTotal === 0 },
              ]}
            />
          </SummaryCard>
        }
      >
        <Section title={t('inbound.receiptInfo')}>
          <Descriptions columns={3}>
            <DescriptionItem label={t('inbound.receiptNo')}>
              <BizCode>{record.receiptNo}</BizCode>
            </DescriptionItem>
            <DescriptionItem label={t('inbound.inboundNo')}>
              <DocNo onClick={() => navigate(backTo, { state: { listSearch } })}>{record.inboundNo}</DocNo>
            </DescriptionItem>
            <DescriptionItem label={t('common.warehouse')}>
              <CodeName code={record.warehouseCode} name={warehouseName} />
            </DescriptionItem>
            <DescriptionItem label={t('common.customer')}>
              <CodeName code={customerCode(record.customerId)} name={customerName(record.customerId)} />
            </DescriptionItem>
            <DescriptionItem label={t('inbound.stagingLocation')}>
              <BizCode>{record.stagingLocationCode}</BizCode>
            </DescriptionItem>
            <DescriptionItem label={t('inbound.receiptOperator')}>{record.operator}</DescriptionItem>
            <DescriptionItem label={t('inbound.receiptTime')}>
              <DateTime value={record.receivedAt} />
            </DescriptionItem>
            <DescriptionItem label={t('insight.supplier')}>
              {supply ? <CodeName code={supply.supplierCode} name={supply.supplierName} /> : <Empty />}
            </DescriptionItem>
            <DescriptionItem label={t('insight.purchaseNo')}>
              {supply ? <BizCode>{supply.purchaseNo}</BizCode> : <Empty />}
            </DescriptionItem>
            <DescriptionItem label={t('inbound.workContainerNo')} multiline className="xl:col-span-2">
              {containerText || <Empty />}
            </DescriptionItem>
            <DescriptionItem label={t('common.remark')} multiline className="col-span-full">
              {record.remark || <Empty />}
            </DescriptionItem>
          </Descriptions>
        </Section>
      </DetailOverview>

      <ReceiptLineSection record={record} />
      <ReceiptSerialSection record={record} />
    </PageContainer>
  )
}

function ReceiptLineSection({ record }: { record: ReceiptRecord }) {
  const { t } = useTranslation()
  const { sku } = useLookups()
  const columns = useMemo(() => {
    const col = createDataColumns<ReceiptRecordLine>()
    return col.columns([
      col.accessor('lineNo', {
        header: t('inbound.lineNo'),
        meta: { align: 'right' },
        cell: ({ getValue }) => getValue() ?? t('common.empty'),
      }),
      col.accessor('skuCode', {
        header: t('common.product'),
        cell: ({ getValue }) => {
          const master = sku(getValue(), record.customerId)
          return <ProductCell code={getValue()} barcode={master?.barcode} name={master?.name} />
        },
      }),
      col.accessor('containerNo', {
        header: t('inbound.workContainerNo'),
        cell: ({ getValue }) => (getValue() ? <BizCode>{getValue()}</BizCode> : t('inbound.bulkPiece')),
      }),
      col.accessor('wmsBatchNo', {
        header: t('inbound.wmsBatchNo'),
        cell: ({ getValue }) => (getValue() ? <BizCode>{getValue()}</BizCode> : <Empty />),
      }),
      col.accessor('batchNo', {
        header: t('inbound.productBatchNo'),
        cell: ({ getValue }) => getValue() ?? <Empty />,
      }),
      col.accessor('productionDate', {
        header: t('inbound.productionDate'),
        cell: ({ getValue }) => getValue() ?? <Empty />,
      }),
      col.accessor('expiryDate', {
        header: t('inbound.expiryDate'),
        cell: ({ getValue }) => getValue() ?? <Empty />,
      }),
      col.accessor('receivedQty', {
        header: t('inbound.receivedQty'),
        meta: { align: 'right' },
        cell: ({ getValue }) => <Num value={getValue()} />,
      }),
      col.accessor('rejectedQty', {
        header: t('inbound.rejectedQty'),
        meta: { align: 'right' },
        cell: ({ getValue }) => <Num value={getValue()} />,
      }),
      col.accessor('rejectReason', {
        header: t('inbound.receive.rejectReasonLabel'),
        cell: ({ getValue }) => (getValue() ? t(`inbound.receive.rejectReason.${getValue()}`) : <Empty />),
      }),
      col.accessor('goodQty', {
        header: t('inbound.goodQty'),
        meta: { align: 'right' },
        cell: ({ getValue }) => <Num value={getValue()} />,
      }),
      col.accessor('defectQty', {
        header: t('inbound.defectQty'),
        meta: { align: 'right' },
        cell: ({ getValue }) => <Num value={getValue()} />,
      }),
      col.display({
        id: 'serialCount',
        header: t('inbound.serialCount'),
        meta: { align: 'right' },
        cell: ({ row }) => {
          const count = (row.original.goodSerialNos?.length ?? 0) + (row.original.defectSerialNos?.length ?? 0)
          return count > 0 ? <Num value={count} /> : <Empty />
        },
      }),
    ])
  }, [t, sku, record.customerId])

  return (
    <Section title={t('inbound.receiptLines')} flush>
      <DataTable
        data={record.lines}
        columns={columns}
        getRowId={(line) => String(line.lineNo ?? line.wmsBatchNo ?? `${line.skuCode}-${line.containerNo ?? ''}`)}
        selectable={false}
        paginate={false}
      />
    </Section>
  )
}

function ReceiptSerialSection({ record }: { record: ReceiptRecord }) {
  const { t } = useTranslation()
  const { sku } = useLookups()
  const rows = useMemo<ReceiptSerialRow[]>(
    () =>
      record.lines.flatMap((line) => {
        const lineNo = line.lineNo ?? 0
        return [
          ...(line.goodSerialNos ?? []).map((serialNo, index) => ({
            id: `${lineNo}-GOOD-${index}-${serialNo}`,
            lineNo,
            skuCode: line.skuCode,
            containerNo: line.containerNo,
            qualityType: 'GOOD' as QualityType,
            serialNo,
          })),
          ...(line.defectSerialNos ?? []).map((serialNo, index) => ({
            id: `${lineNo}-DEFECTIVE-${index}-${serialNo}`,
            lineNo,
            skuCode: line.skuCode,
            containerNo: line.containerNo,
            qualityType: 'DEFECTIVE' as QualityType,
            serialNo,
          })),
        ]
      }),
    [record.lines],
  )

  const columns = useMemo(() => {
    const col = createDataColumns<ReceiptSerialRow>()
    return col.columns([
      col.accessor('lineNo', {
        header: t('inbound.lineNo'),
        meta: { align: 'right' },
        cell: ({ getValue }) => <Num value={getValue()} />,
      }),
      col.accessor('skuCode', {
        header: t('common.sku'),
        cell: ({ getValue }) => {
          const master = sku(getValue(), record.customerId)
          return <ProductCell code={getValue()} barcode={master?.barcode} name={master?.name} />
        },
      }),
      col.accessor('containerNo', {
        header: t('inbound.workContainerNo'),
        cell: ({ getValue }) => (getValue() ? <BizCode>{getValue()}</BizCode> : t('inbound.bulkPiece')),
      }),
      col.accessor('qualityType', {
        header: t('inventory.quality'),
        cell: ({ getValue }) => <TagLabel meta={qualityMeta[getValue()]} />,
      }),
      col.accessor('serialNo', {
        header: t('putaway.serialNo'),
        cell: ({ getValue }) => <BizCode>{getValue()}</BizCode>,
      }),
    ])
  }, [sku, t, record.customerId])

  if (rows.length === 0) return null

  return (
    <Section title={t('inbound.serialDetails')} flush>
      <DataTable
        data={rows}
        columns={columns}
        getRowId={(row) => row.id}
        selectable={false}
        showColumnSettings={false}
        paginate={false}
      />
    </Section>
  )
}
