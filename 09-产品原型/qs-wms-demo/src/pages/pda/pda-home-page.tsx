import { useWarehouseName } from '@/hooks/use-warehouse-name'
import dayjs from 'dayjs'
import {
  ArchiveRestore,
  ArrowRightLeft,
  ArrowUpFromLine,
  ChevronRight,
  ClipboardCheck,
  Globe,
  Monitor,
  PackageCheck,
  PackageOpen,
  PackageSearch,
  ScanSearch,
  ShoppingCart,
  Undo2,
  Warehouse,
  type LucideIcon,
} from 'lucide-react'
import { useMemo } from 'react'
import { useTranslation } from 'react-i18next'
import { Link } from 'react-router'
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from '@/components/ui/select'
import { languages, type Language } from '@/config/languages'
import type { StatusTone } from '@/config/status'
import { warehouses } from '@/config/warehouses'
import { useNow } from '@/hooks/use-now'
import { useDueSummary, useOpsStages } from '@/hooks/use-ops-board'
import { canVerifyNow } from '@/lib/outbound-verify'
import { toneSurfaceClass } from '@/lib/tone-styles'
import { cn } from '@/lib/utils'
import { useDb } from '@/mock/db'
import { openTask } from '@/mock/outbound-actions'
import { useCurrentWarehouse, useSettings } from '@/stores/settings'

type FunctionKey =
  'pick' | 'verify' | 'putback' | 'receive' | 'putaway' | 'returnReceive' | 'move' | 'count' | 'query'

/** 出库有截止时间，放最上面；颜色按分组走，只取状态色调 */
const groups: { titleKey: string; tone: StatusTone; items: [FunctionKey, string, LucideIcon, string][] }[] = [
  {
    titleKey: 'pda.outboundGroup',
    tone: 'purple',
    items: [
      ['pick', 'outbound.pdaPick.title', ShoppingCart, '/pda/pick'],
      ['verify', 'outbound.pdaVerify.title', PackageCheck, '/pda/verify'],
      ['putback', 'outbound.pdaReturn.title', ArchiveRestore, '/pda/return-putaway'],
    ],
  },
  {
    titleKey: 'pda.inboundGroup',
    tone: 'blue',
    items: [
      ['receive', 'pda.receive', PackageOpen, '/pda/receive'],
      ['putaway', 'pda.putaway', ArrowUpFromLine, '/pda/putaway'],
      ['returnReceive', 'return.pda.title', Undo2, '/pda/return-receive'],
    ],
  },
  {
    titleKey: 'pda.inventoryGroup',
    tone: 'cyan',
    items: [
      ['move', 'pda.move', ArrowRightLeft, '/pda/move'],
      ['count', 'pda.count', ClipboardCheck, '/pda/stocktake'],
      ['query', 'pda.query', ScanSearch, '/pda/inventory'],
    ],
  },
]

/** 各功能还有几张没做完；口径与点进去的列表一致，移库和查询没有待办 */
function useTodo(): Partial<Record<FunctionKey, number>> {
  const warehouse = useCurrentWarehouse()
  const stages = useOpsStages()
  const tasks = useDb((s) => s.outboundPickTasks)
  const orders = useDb((s) => s.outboundOrders)
  const counts = useDb((s) => s.inventoryCounts)
  return useMemo(() => {
    const docs = (key: string) => stages.find((s) => s.key === key)?.docs
    return {
      pick: tasks.filter((x) => x.warehouseCode === warehouse.code && openTask(x)).length,
      verify: orders.filter((o) => o.warehouseCode === warehouse.code && canVerifyNow(o)).length,
      putback: docs('putback'),
      receive: docs('receive'),
      putaway: docs('putaway'),
      returnReceive: docs('returnReceive'),
      count: counts.filter((c) => c.warehouseCode === warehouse.code && c.status === 'COUNTING').length,
    }
  }, [stages, tasks, orders, counts, warehouse.code])
}

/** 一条业务动作可能写一减一加两条流水，按作业号去重后才等于「完成的作业数」 */
function useDoneToday(): number {
  const warehouse = useCurrentWarehouse()
  const operator = useSettings((s) => s.operator)
  const logs = useDb((s) => s.inventoryLogs)
  const now = useNow(60_000)
  return useMemo(() => {
    const dayStart = dayjs(now).tz(warehouse.timezone).startOf('day')
    return new Set(
      logs
        .filter(
          (l) => l.warehouseCode === warehouse.code && l.operator === operator && dayjs(l.createdAt).isAfter(dayStart),
        )
        .map((l) => l.jobNo || l.refNo || l.id),
    ).size
  }, [logs, warehouse, operator, now])
}

export function PdaHomePage() {
  const { t } = useTranslation()
  const warehouse = useCurrentWarehouse()
  const { operator, setWarehouse, language, pdaLanguage, setPdaLanguage } = useSettings()
  const warehouseName = useWarehouseName()
  const todo = useTodo()
  const doneToday = useDoneToday()
  const { count: due } = useDueSummary()

  return (
    <>
      <header className="flex h-14 shrink-0 items-center gap-1 bg-primary pr-1 pl-4 text-primary-foreground">
        <div className="min-w-0 flex-1">
          <div className="truncate text-base leading-tight font-semibold">{operator}</div>
          <div className="truncate text-xs tabular-nums opacity-80">
            {t('pda.todayDone')} {doneToday}
          </div>
        </div>
        <Select value={pdaLanguage ?? language} onValueChange={(v) => setPdaLanguage(v as Language)}>
          <SelectTrigger
            aria-label={t('settings.language')}
            className="h-12! border-0 px-2 text-sm text-primary-foreground active:bg-primary-foreground/15 [&_svg]:text-primary-foreground!"
          >
            <Globe className="size-4" />
            <SelectValue />
          </SelectTrigger>
          <SelectContent>
            {languages.map((l) => (
              <SelectItem key={l.value} value={l.value} className="h-12 text-base">
                {l.label}
              </SelectItem>
            ))}
          </SelectContent>
        </Select>
        <Link
          to="/wms/dashboard"
          aria-label={t('pda.backToWms')}
          title={t('pda.backToWms')}
          className="flex size-12 shrink-0 items-center justify-center rounded-lg active:bg-primary-foreground/15"
        >
          <Monitor className="size-5" />
        </Link>
      </header>

      <div className="flex flex-1 flex-col gap-2 overflow-y-auto p-3">
        <Select value={warehouse.code} onValueChange={setWarehouse}>
          <SelectTrigger className="h-12! w-full shrink-0 border-0 bg-background px-3 text-base shadow-xs *:data-[slot=select-value]:mr-auto">
            <Warehouse className="text-primary" />
            <SelectValue />
          </SelectTrigger>
          <SelectContent>
            {warehouses.map((w) => (
              <SelectItem key={w.code} value={w.code} className="h-12 text-base">
                {w.code} · {warehouseName(w.code)}
              </SelectItem>
            ))}
          </SelectContent>
        </Select>

        {groups.map((g) => (
          <section key={g.titleKey} className="shrink-0">
            <div className="mb-1 flex min-h-5 items-center justify-between gap-2 px-1">
              <h2 className="text-sm font-medium text-muted-foreground">{t(g.titleKey)}</h2>
              {g.titleKey === 'pda.outboundGroup' && <DueNotice late={due.STUCK + due.OVERDUE} soon={due.DUE_SOON} />}
            </div>
            <div className="grid grid-cols-3 gap-2">
              {g.items.map(([key, titleKey, Icon, to]) => {
                const count = todo[key] ?? 0
                return (
                  <Link
                    key={key}
                    to={to}
                    className="relative flex min-h-20 flex-col items-center justify-center gap-1.5 rounded-xl bg-background px-1 py-2 shadow-xs active:bg-accent"
                  >
                    <span className={cn('flex size-9 items-center justify-center rounded-lg', toneSurfaceClass[g.tone])}>
                      <Icon className="size-5" />
                    </span>
                    <span className="w-full text-center text-sm leading-tight font-medium wrap-break-word hyphens-auto">{t(titleKey)}</span>
                    {count > 0 && (
                      <span className="absolute top-1.5 right-1.5 flex h-5 min-w-5 items-center justify-center rounded-full bg-destructive px-1.5 text-xs font-semibold text-primary-foreground tabular-nums">
                        {count > 99 ? '99+' : count}
                      </span>
                    )}
                  </Link>
                )
              })}
            </div>
          </section>
        ))}

        <Link
          to="/pda/unclaimed"
          className="flex min-h-12 shrink-0 items-center gap-3 rounded-xl bg-background px-3 text-sm font-medium shadow-xs active:bg-accent"
        >
          <PackageSearch className="size-5 text-muted-foreground" />
          <span className="flex-1">{t('menu.unclaimed')}</span>
          <ChevronRight className="size-4 text-muted-foreground" />
        </Link>
      </div>
    </>
  )
}

/** 出库分组标题右侧：有超时或快到期的单才显示 */
function DueNotice({ late, soon }: { late: number; soon: number }) {
  const { t } = useTranslation()
  if (late === 0 && soon === 0) return null
  return (
    <span className="flex gap-2 text-sm font-medium tabular-nums">
      {late > 0 && <span className="text-destructive">{t('ops.due.lateCount', { count: late })}</span>}
      {soon > 0 && <span className="text-warning-text">{t('ops.due.soonCount', { count: soon })}</span>}
    </span>
  )
}
