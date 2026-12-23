import { useMemo } from 'react'
import { useTranslation } from 'react-i18next'
import { Link, useLocation, useNavigate, useParams } from 'react-router'
import { DataTable } from '@/components/biz/data-table'
import { DetailTabs } from '@/components/biz/detail-tabs'
import { BizCode, CodeName, DateTime, DocNo, Empty } from '@/components/biz/display'
import { MeasureText, StagedFor } from '@/components/biz/doc-cells'
import { DescriptionItem, Descriptions } from '@/components/biz/descriptions'
import { DetailTitle, PageContainer, Panel, Section } from '@/components/biz/page-container'
import { TagLabel } from '@/components/biz/status-badge'
import { DetailSummaryBar } from '@/components/biz/summary-card'
import { Button } from '@/components/ui/button'
import { putawayOrderStatusMeta, qualityMeta } from '@/config/status'
import { useSkuOf } from '@/hooks/use-doc-insight'
import { measureGoods, putawayZones } from '@/lib/doc-insight'
import { isPutawayOrderOpen, pendingSubmitQty, planQty, skuKindCount, submittedQty } from '@/lib/putaway'
import { findContainer } from '@/mock/container-actions'
import { useDb, useLookups } from '@/mock/db'
import { useSettings } from '@/stores/settings'
import type { PutawayOrder } from '@/types/inbound'
import type { AuditLog } from '@/types/wms'
import { auditLogColumns } from './audit-log-columns'
import { usePutawayActualColumns, usePutawayPlanColumns } from './putaway-line-columns'

/**
 * 上架单详情（上架单主PRD 第四节）：版式同入库单详情——基本信息 + 上架进度双栏，明细与日志进页签。
 * 本页只读；录入落位在「Web 端上架」页或 PDA，提交后本页随库自动刷新。
 */
export function PutawayDetailPage() {
  const { t } = useTranslation()
  const { putawayNo } = useParams<{ putawayNo: string }>()
  const navigate = useNavigate()
  const location = useLocation()
  const warehouseCode = useSettings((s) => s.warehouseCode)
  const putawayOrders = useDb((s) => s.putawayOrders)
  const auditLogs = useDb((s) => s.auditLogs)
  const warehouseMasters = useDb((s) => s.warehouseMasters)
  const containers = useDb((s) => s.containers)
  const locations = useDb((s) => s.locations)
  const inbounds = useDb((s) => s.inbounds)
  const skuOf = useSkuOf()
  const { customerCode, customerName } = useLookups()

  const order = putawayOrders.find((p) => p.putawayNo === putawayNo)
  const listSearch = (location.state as { listSearch?: string } | null)?.listSearch

  if (!order || order.warehouseCode !== warehouseCode) {
    return (
      <PageContainer title={t('putaway.detailTitle')}>
        <Panel className="flex flex-col items-center gap-3 p-10">
          <div className="text-sm text-muted-foreground">{t('putaway.notFound')}</div>
          <Button variant="outline" asChild>
            <Link to="/wms/inbound/putaway">{t('putaway.backToList')}</Link>
          </Button>
        </Panel>
      </PageContainer>
    )
  }

  const open = isPutawayOrderOpen(order)
  const planTotal = planQty(order)
  const submitted = submittedQty(order)
  const warehouseName = warehouseMasters.find((w) => w.code === order.warehouseCode)?.name
  const container = order.containerNo ? findContainer(containers, order.warehouseCode, order.containerNo) : undefined
  const zones = putawayZones(order, locations)
  const supply = inbounds.find((o) => o.inboundNo === order.sourceNo)?.supply
  const measure = measureGoods(
    order.planLines.map((l) => ({ skuCode: l.skuCode, qty: l.planQty })),
    order.customerId,
    skuOf,
  )
  const logs = auditLogs.filter((l) => l.refType === 'PUTAWAY' && l.refNo === order.putawayNo)

  return (
    <PageContainer
      title={
        <DetailTitle
          title={t('putaway.detailTitle')}
          code={order.putawayNo}
          status={putawayOrderStatusMeta[order.status]}
        />
      }
      actions={
        <>
          <Button variant="outline" asChild>
            <Link to={listSearch ? `/wms/inbound/putaway?${listSearch}` : '/wms/inbound/putaway'}>
              {t('putaway.backToList')}
            </Link>
          </Button>
          {open && (
            <Button variant="outline" asChild>
              <Link to={`/wms/inbound/putaway/${order.putawayNo}/entry`} state={{ listSearch }}>
                {t('putaway.entry.action')}
              </Link>
            </Button>
          )}
          {open && (
            <Button
              variant="outline"
              onClick={() => navigate('/pda/putaway', { state: { putawayNo: order.putawayNo } })}
            >
              {t('putaway.openPda')}
            </Button>
          )}
        </>
      }
    >
      <DetailSummaryBar
        label={t('inbound.putawayProgress')}
        tone="green"
        done={submitted}
        total={planTotal}
        pct={planTotal > 0 ? Math.round((submitted / planTotal) * 100) : null}
        metrics={[
          { label: t('inbound.skuCount'), value: skuKindCount(order) },
          { label: t('common.lineCount'), value: order.planLines.length },
          { label: t('inventory.quality'), value: <TagLabel meta={qualityMeta[order.qualityType]} /> },
        ]}
      />

      <Section title={t('putaway.sectionBasic')}>
        <Descriptions columns={4}>
          <DescriptionItem label={t('inventory.quality')}>
            <TagLabel meta={qualityMeta[order.qualityType]} />
          </DescriptionItem>
          <DescriptionItem label={t('putaway.sourceType')}>
            {t(`enum.putawaySource.${order.sourceType}`)}
          </DescriptionItem>
          <DescriptionItem label={t('putaway.sourceNo')}>
            {order.sourceType === 'INBOUND' ? (
              <DocNo onClick={() => navigate(`/wms/inbound/orders/${order.sourceNo}`)}>{order.sourceNo}</DocNo>
            ) : (
              <DocNo onClick={() => navigate(`/wms/returns/orders/${order.sourceNo}`)}>{order.sourceNo}</DocNo>
            )}
          </DescriptionItem>
          <DescriptionItem label={t('common.customer')}>
            <CodeName code={customerCode(order.customerId)} name={customerName(order.customerId)} />
          </DescriptionItem>
          <DescriptionItem label={t('common.warehouse')}>
            <CodeName code={order.warehouseCode} name={warehouseName} />
          </DescriptionItem>
          <DescriptionItem label={t('putaway.receiptNo')}>
            <BizCode>{order.receiptNo}</BizCode>
          </DescriptionItem>
          <DescriptionItem label={t('inbound.workContainerNo')}>
            {order.containerNo ? (
              <DocNo onClick={() => navigate(`/wms/master/containers/${encodeURIComponent(order.containerNo!)}`)}>
                {order.containerNo}
              </DocNo>
            ) : (
              t('putaway.noContainer')
            )}
          </DescriptionItem>
          <DescriptionItem label={t('insight.containerType')}>
            {container ? t(`enum.containerType.${container.containerType}`) : <Empty />}
          </DescriptionItem>
          <DescriptionItem label={t('insight.parentContainer')}>
            {container?.parentContainerNo ? <BizCode>{container.parentContainerNo}</BizCode> : <Empty />}
          </DescriptionItem>
          <DescriptionItem label={t('insight.moveFrom')}>
            <BizCode>{order.stagingLocationCode}</BizCode>
          </DescriptionItem>
          <DescriptionItem label={t('insight.targetZone')}>
            {zones.length ? <BizCode>{zones.join('、')}</BizCode> : <Empty />}
          </DescriptionItem>
          <DescriptionItem label={t('insight.waited')}>
            <StagedFor since={open ? order.createdAt : undefined} />
          </DescriptionItem>
          <DescriptionItem label={t('insight.weight')}>
            <MeasureText measure={measure} field="weight" />
          </DescriptionItem>
          <DescriptionItem label={t('insight.volume')}>
            <MeasureText measure={measure} field="volume" />
          </DescriptionItem>
          <DescriptionItem label={t('insight.supplier')}>
            {supply ? <CodeName code={supply.supplierCode} name={supply.supplierName} /> : <Empty />}
          </DescriptionItem>
          <DescriptionItem label={t('insight.purchaseNo')}>
            {supply ? <BizCode>{supply.purchaseNo}</BizCode> : <Empty />}
          </DescriptionItem>
          <DescriptionItem label={t('common.createdAt')}>
            <DateTime value={order.createdAt} />
          </DescriptionItem>
          <DescriptionItem label={t('putaway.submittedBy')}>{order.submittedBy ?? <Empty />}</DescriptionItem>
          <DescriptionItem label={t('putaway.submittedAt')}>
            <DateTime value={order.submittedAt} />
          </DescriptionItem>
          <DescriptionItem label={t('putaway.remark')} className="col-span-full" multiline>
            {order.remark || <Empty />}
          </DescriptionItem>
        </Descriptions>
      </Section>

      <PutawayDetailTabs order={order} logs={logs} />
    </PageContainer>
  )
}

function PutawayDetailTabs({ order, logs }: { order: PutawayOrder; logs: AuditLog[] }) {
  const { t } = useTranslation()
  const planColumns = usePutawayPlanColumns(order.customerId)
  const actualColumns = usePutawayActualColumns(order)
  const logColumns = useMemo(() => auditLogColumns(t), [t])
  /** 应上架明细只保留还没提交上架的行；整单提交后清空，历史数量看实际上架明细 */
  const pendingPlanLines = order.planLines.filter((line) => pendingSubmitQty(order, line.lineNo) > 0)

  return (
    <DetailTabs
      param="tab"
      items={[
        {
          value: 'plan',
          label: t('inbound.putawayPlanTab'),
          count: pendingPlanLines.length,
          content: (
            <DataTable
              data={pendingPlanLines}
              columns={planColumns}
              getRowId={(line) => String(line.lineNo)}
              selectable={false}
              paginate={false}
              emptyText={t('putaway.planCleared')}
            />
          ),
        },
        {
          value: 'actual',
          label: t('inbound.putawayActualTab'),
          count: order.actualLines.length,
          content: (
            <DataTable
              data={order.actualLines}
              columns={actualColumns}
              getRowId={(line) => String(line.lineNo)}
              selectable={false}
              paginate={false}
              emptyText={t('putaway.noActualLines')}
            />
          ),
        },
        {
          value: 'logs',
          label: t('inbound.tabs.logs'),
          count: logs.length,
          content: (
            <DataTable
              data={logs}
              columns={logColumns}
              getRowId={(l) => l.id}
              selectable={false}
              emptyText={t('inbound.tabs.empty.logs')}
            />
          ),
        },
      ]}
    />
  )
}
