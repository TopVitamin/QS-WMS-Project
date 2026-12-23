import { useWarehouseName } from '@/hooks/use-warehouse-name'
import { Smartphone } from 'lucide-react'
import { useMemo } from 'react'
import { useTranslation } from 'react-i18next'
import { Link, useNavigate } from 'react-router'
import { DateTime, DocNo, Empty, Num } from '@/components/biz/display'
import { DueTag, useDurationText } from '@/components/biz/due-tag'
import { OpsAlertList } from '@/components/biz/ops-alert-list'
import { PageContainer, Panel, Section } from '@/components/biz/page-container'
import { StatusBadge } from '@/components/biz/status-badge'
import { Table, TableBody, TableCell, TableHead, TableHeader, TableRow } from '@/components/ui/table'
import { inboundOrderStatusMeta, outboundStatusMeta, type StatusTone } from '@/config/status'
import { useNow } from '@/hooks/use-now'
import { useDueSummary, useOpsAlerts, useOpsStages } from '@/hooks/use-ops-board'
import { formatDateTime } from '@/lib/format'
import type { DueBucket } from '@/lib/fulfillment'
import type { OpsStage } from '@/lib/ops-board'
import { toneDotClass, toneTextClass } from '@/lib/tone-styles'
import { textLink } from '@/lib/typography'
import { cn } from '@/lib/utils'
import { useDb, useLookups } from '@/mock/db'
import { useCurrentWarehouse } from '@/stores/settings'

const ORDERS = '/wms/outbound/orders'
const BUCKETS: { key: DueBucket; tone: StatusTone; to?: string }[] = [
  { key: 'STUCK', tone: 'red', to: `${ORDERS}?focus=STUCK` },
  { key: 'OVERDUE', tone: 'red', to: `${ORDERS}?focus=OVERDUE` },
  { key: 'DUE_SOON', tone: 'orange', to: `${ORDERS}?focus=DUE_SOON` },
  { key: 'WITHIN_24H', tone: 'blue', to: `${ORDERS}?focus=WITHIN_24H` },
  { key: 'LATER', tone: 'gray' },
  { key: 'UNTIMED', tone: 'gray' },
]
const QUEUE_SIZE = 8

/** 工作台：先看哪些单要超时，再看哪个环节堵着、有什么异常。所有数字都能点进对应列表 */
export function DashboardPage() {
  const { t } = useTranslation()
  const warehouse = useCurrentWarehouse()
  const now = useNow()
  const alerts = useOpsAlerts()
  const name = useWarehouseName()(warehouse.code)

  return (
    <PageContainer
      title={t('ops.board.title')}
      description={t('ops.board.localTime', {
        warehouse: `${warehouse.code} ${name}`,
        time: formatDateTime(now.toISOString(), warehouse.timezone),
      })}
    >
      <DueStrip />
      <div className="grid grid-cols-1 items-start gap-3 lg:grid-cols-3">
        <div className="flex min-w-0 flex-col gap-3 lg:col-span-2">
          <StageTable />
          <UrgentOrders />
        </div>
        <div className="flex min-w-0 flex-col gap-3">
          <Section flush title={t('ops.board.alertTitle')}>
            <div className="border-t">
              <OpsAlertList alerts={alerts} />
            </div>
          </Section>
          <RecentInbounds />
        </div>
      </div>
    </PageContainer>
  )
}

/** 截止分布：每张未出库的单只落在一格，各格相加等于总数 */
function DueStrip() {
  const { t } = useTranslation()
  const { total, count } = useDueSummary()
  const buckets = BUCKETS.filter((b) => b.key !== 'UNTIMED' || count.UNTIMED > 0)
  return (
    <Panel>
      <div className="flex items-center justify-between gap-3 px-4 pt-3 pb-2">
        <h2 className="text-sm font-medium">{t('ops.board.dueTitle')}</h2>
        <Link to={ORDERS} className={textLink}>
          {t('ops.board.dueTotal', { count: total })}
        </Link>
      </div>
      <div className="mx-4 flex h-1.5 gap-0.5 overflow-hidden rounded-full bg-muted" aria-hidden="true">
        {buckets.map((b) =>
          count[b.key] ? (
            <div
              key={b.key}
              className={cn('min-w-1', toneDotClass[b.tone], b.key === 'OVERDUE' && 'opacity-60')}
              style={{ flexGrow: count[b.key], flexBasis: 0 }}
            />
          ) : null,
        )}
      </div>
      <div className="grid grid-cols-2 sm:grid-cols-3 lg:auto-cols-fr lg:grid-flow-col lg:grid-cols-none">
        {buckets.map((b) => {
          const body = (
            <>
              <Num
                value={count[b.key]}
                className={cn('text-xl font-semibold', count[b.key] > 0 ? toneTextClass[b.tone] : 'text-muted-foreground')}
              />
              <span className="flex items-center gap-1.5 text-xs text-muted-foreground">
                <span
                  className={cn('size-1.5 shrink-0 rounded-full', toneDotClass[b.tone], b.key === 'OVERDUE' && 'opacity-60')}
                />
                {t(`ops.focus.${b.key}`)}
              </span>
            </>
          )
          const cell = 'flex flex-col gap-0.5 px-4 py-2.5'
          return b.to && count[b.key] > 0 ? (
            <Link key={b.key} to={b.to} className={cn(cell, 'hover:bg-row-hover focus-visible:bg-row-hover')}>
              {body}
            </Link>
          ) : (
            <div key={b.key} className={cell}>
              {body}
            </div>
          )
        })}
      </div>
    </Panel>
  )
}

function StageTable() {
  const { t } = useTranslation()
  const stages = useOpsStages()
  return (
    <Section flush title={t('ops.board.stageTitle')}>
      <div className="border-t">
        <Table>
          <TableHeader>
            <TableRow>
              <TableHead className="pl-4">{t('ops.board.stage')}</TableHead>
              <TableHead className="text-right">{t('ops.board.docs')}</TableHead>
              <TableHead className="text-right">{t('ops.board.pieces')}</TableHead>
              <TableHead className="pl-8">{t('ops.board.first')}</TableHead>
              <TableHead className="pr-4" />
            </TableRow>
          </TableHeader>
          <TableBody>
            {stages.map((s) => (
              <TableRow key={s.key} className={cn(s.docs === 0 && 'text-muted-foreground')}>
                <TableCell className="pl-4">
                  <Link to={s.to} className={textLink}>
                    {t(`ops.stage.${s.key}`)}
                  </Link>
                </TableCell>
                <TableCell className="text-right">
                  <Num value={s.docs} className={s.docs > 0 ? 'font-medium' : undefined} />
                </TableCell>
                <TableCell className="text-right">
                  <Num value={s.pieces} />
                </TableCell>
                <TableCell className="pl-8">
                  <FirstDoc stage={s} />
                </TableCell>
                <TableCell className="pr-4 text-right">
                  {s.pdaTo && s.docs > 0 && (
                    <a
                      href={`#${s.pdaTo}`}
                      target="_blank"
                      rel="noreferrer"
                      className={cn(textLink, 'inline-flex items-center gap-1')}
                    >
                      <Smartphone className="size-3.5" />
                      {t('ops.board.openPda')}
                    </a>
                  )}
                </TableCell>
              </TableRow>
            ))}
          </TableBody>
        </Table>
      </div>
    </Section>
  )
}

/** 该环节最该先处理的一张：出库看离截止多久，其余看等了多久 */
function FirstDoc({ stage }: { stage: OpsStage }) {
  const { t } = useTranslation()
  const now = useNow().getTime()
  const duration = useDurationText()
  if (!stage.first) return <Empty />
  const at = Date.parse(stage.first.at)
  const late = stage.first.kind === 'due' && at < now
  const text =
    stage.first.kind === 'wait'
      ? t('ops.board.waited', { time: duration(now - at) })
      : t(late ? 'ops.due.overdue' : 'ops.due.left', { time: duration(at - now) })
  return (
    <Link to={stage.first.to} title={stage.first.no} className={cn('tabular-nums hover:underline', late && 'text-destructive')}>
      {text}
    </Link>
  )
}

function UrgentOrders() {
  const { t } = useTranslation()
  const navigate = useNavigate()
  const { queue } = useDueSummary()
  const { customerName } = useLookups()
  return (
    <Section
      flush
      title={t('ops.board.queueTitle')}
      extra={
        <Link to={ORDERS} className={textLink}>
          {t('dashboard.viewAll')}
        </Link>
      }
    >
      <div className="border-t">
        <Table>
          <TableHeader>
            <TableRow>
              <TableHead className="pl-4">{t('outbound.ui.no')}</TableHead>
              <TableHead>{t('ops.due.column')}</TableHead>
              <TableHead>{t('ops.board.current')}</TableHead>
              <TableHead className="text-right">{t('ops.board.pieces')}</TableHead>
              <TableHead className="pr-4">{t('outbound.ui.owner')}</TableHead>
            </TableRow>
          </TableHeader>
          <TableBody>
            {queue.slice(0, QUEUE_SIZE).map((o) => (
              <TableRow key={o.no}>
                <TableCell className="pl-4">
                  <DocNo onClick={() => navigate(`${ORDERS}/${o.no}`)}>{o.no}</DocNo>
                </TableCell>
                <TableCell>
                  <DueTag order={o} />
                </TableCell>
                <TableCell>
                  <StatusBadge meta={outboundStatusMeta[o.status]} />
                </TableCell>
                <TableCell className="text-right">
                  <Num value={o.items.reduce((n, i) => n + i.demandQty, 0)} />
                </TableCell>
                <TableCell className="max-w-56 truncate pr-4 text-muted-foreground">{customerName(o.customerId)}</TableCell>
              </TableRow>
            ))}
          </TableBody>
        </Table>
        {queue.length === 0 && (
          <p className="py-6 text-center text-sm text-muted-foreground">{t('ops.board.queueEmpty')}</p>
        )}
      </div>
    </Section>
  )
}

function RecentInbounds() {
  const { t } = useTranslation()
  const navigate = useNavigate()
  const warehouse = useCurrentWarehouse()
  const inbounds = useDb((s) => s.inbounds)
  const recent = useMemo(
    () =>
      inbounds
        .filter((o) => o.warehouseCode === warehouse.code)
        .sort((a, b) => b.createdAt.localeCompare(a.createdAt) || b.inboundNo.localeCompare(a.inboundNo))
        .slice(0, 6),
    [inbounds, warehouse.code],
  )
  return (
    <Section
      flush
      title={t('dashboard.recentInbounds')}
      extra={
        <Link to="/wms/inbound/orders" className={textLink}>
          {t('dashboard.viewAll')}
        </Link>
      }
    >
      <div className="divide-y border-t">
        {recent.map((o) => (
          <div key={o.inboundNo} className="flex flex-col gap-1 px-4 py-2 text-sm">
            <div className="flex items-center justify-between gap-3">
              <DocNo onClick={() => navigate(`/wms/inbound/orders/${o.inboundNo}`)}>{o.inboundNo}</DocNo>
              <StatusBadge meta={inboundOrderStatusMeta[o.status]} />
            </div>
            <div className="flex items-center justify-between gap-3 text-xs text-muted-foreground">
              <span>
                {o.items.length} SKU · <Num value={o.items.reduce((n, i) => n + i.plannedQty, 0)} />
              </span>
              <DateTime value={o.createdAt} pattern="MM-DD HH:mm" />
            </div>
          </div>
        ))}
      </div>
    </Section>
  )
}
