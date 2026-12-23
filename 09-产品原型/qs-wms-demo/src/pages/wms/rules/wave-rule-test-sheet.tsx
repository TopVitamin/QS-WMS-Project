import { ChevronRight } from 'lucide-react'
import { Fragment, useMemo, useState } from 'react'
import { useTranslation } from 'react-i18next'
import { useNavigate } from 'react-router'
import { createDataColumns, DataTable } from '@/components/biz/data-table'
import { BizCode, DocNo, Num } from '@/components/biz/display'
import { DetailSheet } from '@/components/biz/detail-sheet'
import { OptionSelect } from '@/components/biz/option-select'
import { Section } from '@/components/biz/page-container'
import { TagLabel } from '@/components/biz/status-badge'
import { Button } from '@/components/ui/button'
import {
  simulateWaveRules,
  type SimulatedGroup,
  type SimulatedWave,
  type UnwavedOrder,
  type WaveRuleRunStat,
  type WaveSimulationInput,
  waveExecutionOf,
} from '@/lib/wave-rule'
import { useDb } from '@/mock/db'
import { cn } from '@/lib/utils'
import { useWaveRuleLabels } from './wave-rule-shared'

type TestRule = WaveSimulationInput['rules'][number] & { name: string }
type Scope = 'LECTURE' | 'ALL'

interface WaveRuleTestSheetProps {
  open: boolean
  onClose: () => void
  warehouseCode: string
  /** 指定规则时只测这一条（可以是编辑中的草稿）；不传则按优先级跑本仓全部启用规则 */
  rule?: TestRule
  draft?: boolean
  /** 出库单列表「按规则组波」：先预览，确认后按预览结果生成波次；orderNos 为空表示本仓全部待处理单 */
  run?: { orderNos?: string[]; onConfirm: (waves: SimulatedWave[]) => void }
}

export function WaveRuleTestSheet({ open, onClose, warehouseCode, rule, draft, run }: WaveRuleTestSheetProps) {
  const { t } = useTranslation()
  const navigate = useNavigate()
  const orders = useDb((s) => s.outboundOrders)
  const outboundWaves = useDb((s) => s.outboundWaves)
  const savedRules = useDb((s) => s.waveRules)
  const { groupPartsText } = useWaveRuleLabels()
  const [scope, setScope] = useState<Scope>('LECTURE')

  const rules: TestRule[] = useMemo(
    () =>
      rule ? [rule] : savedRules.filter((row) => row.warehouseCode === warehouseCode && row.status === 'ENABLED'),
    [rule, savedRules, warehouseCode],
  )
  const ruleName = (code: string) => rules.find((row) => row.code === code)?.name ?? code

  const result = useMemo(
    () =>
      simulateWaveRules({
        orders,
        rules,
        warehouseCode,
        scopeOrderNos: run
          ? run.orderNos && new Set(run.orderNos)
          : scope === 'LECTURE'
            ? new Set(orders.filter((order) => order.no.startsWith('OB-20261105-')).map((order) => order.no))
            : undefined,
        assignedOrderNos: new Set(
          outboundWaves.filter((wave) => wave.status !== 'CANCELLED').flatMap((wave) => wave.members),
        ),
      }),
    [orders, outboundWaves, rules, run, scope, warehouseCode],
  )

  const ruleCell = (code: string) => (
    <div className="flex min-w-0 flex-col">
      <span className="truncate">{ruleName(code)}</span>
      <BizCode className="text-xs text-muted-foreground">{code}</BizCode>
    </div>
  )
  const orderLinks = (nos: string[]) => (
    <div className="flex flex-wrap gap-x-2 gap-y-1">
      {nos.map((no) => (
        <DocNo key={no} onClick={() => navigate(`/wms/outbound/orders/${no}`)}>
          {no}
        </DocNo>
      ))}
    </div>
  )

  const groupColumns = (() => {
    const col = createDataColumns<SimulatedGroup>()
    return col.columns([
      col.accessor('groupNo', {
        header: t('waveRule.test.groupColumns.group'),
        enableHiding: false,
        cell: ({ getValue }) => <BizCode>{`G${String(getValue()).padStart(2, '0')}`}</BizCode>,
      }),
      ...(rule
        ? []
        : [
            col.accessor('ruleCode', {
              header: t('waveRule.test.groupColumns.rule'),
              cell: ({ getValue }) => ruleCell(getValue()),
            }),
          ]),
      col.accessor((group) => groupPartsText(group.groupParts), {
        id: 'key',
        header: t('waveRule.test.groupColumns.key'),
      }),
      col.accessor('orderCount', {
        header: t('waveRule.test.groupColumns.orders'),
        meta: { align: 'right' },
        cell: ({ getValue }) => <Num value={getValue()} />,
      }),
      col.display({
        id: 'waves',
        header: t('waveRule.test.groupColumns.waves'),
        cell: ({ row }) => {
          const group = row.original
          const parts = group.waveIds.map((id) => {
            const wave = result.waves.find((candidate) => candidate.id === id)!
            return t('waveRule.test.waveLabel', {
              id,
              count: wave.orders.length,
              tail: wave.tail ? t('waveRule.test.tailMark') : '',
            })
          })
          return (
            <div className="flex flex-col">
              {parts.length > 0 && <span>{parts.join('；')}</span>}
              {group.leftover > 0 && (
                <span className="text-warning-text">{t('waveRule.test.leftover', { count: group.leftover })}</span>
              )}
            </div>
          )
        },
      }),
    ])
  })()

  const waveColumns = (() => {
    const col = createDataColumns<SimulatedWave>()
    return col.columns([
      col.accessor('id', {
        header: t('waveRule.test.waveColumns.id'),
        enableHiding: false,
        cell: ({ getValue }) => <BizCode>{getValue()}</BizCode>,
      }),
      ...(rule
        ? []
        : [
            col.accessor('ruleCode', {
              header: t('waveRule.test.waveColumns.rule'),
              cell: ({ getValue }) => ruleCell(getValue()),
            }),
          ]),
      col.accessor((wave) => groupPartsText(wave.groupParts), {
        id: 'key',
        header: t('waveRule.test.waveColumns.key'),
        cell: ({ getValue }) => <span className="text-muted-foreground">{getValue()}</span>,
      }),
      col.accessor((wave) => wave.orders.map((order) => order.no), {
        id: 'orders',
        header: t('waveRule.test.waveColumns.orders'),
        cell: ({ getValue }) => orderLinks(getValue()),
      }),
      col.accessor('totalQty', {
        header: t('waveRule.test.waveColumns.qty'),
        meta: { align: 'right' },
        cell: ({ getValue }) => <Num value={getValue()} />,
      }),
      col.accessor('tail', {
        header: t('waveRule.test.waveColumns.kind'),
        cell: ({ getValue }) => (
          <TagLabel tone={getValue() ? 'orange' : 'green'}>
            {t(getValue() ? 'waveRule.test.tail' : 'waveRule.test.full')}
          </TagLabel>
        ),
      }),
      col.accessor((wave) => waveExecutionOf(wave), {
        id: 'execution',
        header: t('waveRule.test.waveColumns.execution'),
        cell: ({ getValue }) => (
          <TagLabel tone={getValue() === 'WAVE' ? 'blue' : 'gray'}>
            {t(`waveRule.test.execution.${getValue()}`)}
          </TagLabel>
        ),
      }),
    ])
  })()

  const unwavedColumns = (() => {
    const col = createDataColumns<UnwavedOrder>()
    return col.columns([
      col.accessor((row) => row.order.no, {
        id: 'order',
        header: t('waveRule.test.unwavedColumns.order'),
        enableHiding: false,
        cell: ({ getValue }) => orderLinks([getValue()]),
      }),
      col.accessor('reason', {
        header: t('waveRule.test.unwavedColumns.reason'),
        cell: ({ getValue }) => (
          <TagLabel tone={getValue() === 'NOT_FULL' ? 'orange' : 'gray'}>
            {t(`waveRule.test.reasons.${getValue()}`)}
          </TagLabel>
        ),
      }),
      col.display({
        id: 'detail',
        header: t('waveRule.test.unwavedColumns.detail'),
        cell: ({ row }) => {
          const entry = row.original
          return (
            <span className="text-muted-foreground">
              {entry.reason === 'NOT_FULL'
                ? t('waveRule.test.notFullDetail', {
                    rule: ruleName(entry.ruleCode!),
                    count: entry.groupCount,
                    size: entry.waveSize,
                  })
                : t('waveRule.test.noMatchDetail')}
            </span>
          )
        },
      }),
    ])
  })()

  const logColumns = (() => {
    const col = createDataColumns<WaveRuleRunStat>()
    const num = (key: 'priority' | 'matched' | 'skipped' | 'groups' | 'waves' | 'waveOrders' | 'leftover') =>
      col.accessor(key, {
        header: t(`waveRule.test.logColumns.${key}`),
        meta: { align: 'right' },
        cell: ({ getValue }) => <Num value={getValue()} />,
      })
    return col.columns([
      col.accessor('ruleCode', {
        header: t('waveRule.test.logColumns.rule'),
        enableHiding: false,
        cell: ({ getValue }) => ruleCell(getValue()),
      }),
      num('priority'),
      num('matched'),
      num('skipped'),
      num('groups'),
      num('waves'),
      num('waveOrders'),
      num('leftover'),
    ])
  })()

  const steps = [
    { label: t('waveRule.test.stepPool'), value: t('waveRule.test.unitOrder', { count: result.pool.length }) },
    { label: t('waveRule.test.stepMatched'), value: t('waveRule.test.unitOrder', { count: result.matchedCount }) },
    { label: t('waveRule.test.stepGroups'), value: t('waveRule.test.unitGroup', { count: result.groups.length }) },
    { label: t('waveRule.test.stepWaves'), value: t('waveRule.test.unitGroup', { count: result.waves.length }) },
  ]

  return (
    <DetailSheet
      open={open}
      onClose={onClose}
      title={
        <>
          {t(run ? 'waveRule.test.titleRun' : rule ? 'waveRule.test.titleOne' : 'waveRule.test.titleAll')}
          {rule && <span className="font-normal text-muted-foreground">· {rule.name || rule.code}</span>}
          {draft && <TagLabel tone="orange">{t('waveRule.test.draft')}</TagLabel>}
        </>
      }
      description={t(
        run
          ? run.orderNos
            ? 'waveRule.test.descRunSelected'
            : 'waveRule.test.descRunAll'
          : rule
            ? 'waveRule.test.descOne'
            : 'waveRule.test.descAll',
        { count: run?.orderNos?.length ?? 0 },
      )}
    >
      {run && (
        <div className="flex items-center justify-between gap-3 rounded-lg border border-primary/30 bg-primary/5 px-3 py-2">
          <span className="text-sm">{t('waveRule.test.runNote')}</span>
          <Button size="sm" disabled={!result.waves.length} onClick={() => run.onConfirm(result.waves)}>
            {t('waveRule.test.confirmRun')}
          </Button>
        </div>
      )}
      <div className={cn('flex flex-wrap items-end gap-4', run && 'hidden')}>
        <label className="flex min-w-64 flex-col gap-1">
          <span className="text-xs text-muted-foreground">{t('waveRule.test.scope')}</span>
          <OptionSelect
            value={scope}
            onValueChange={(value) => setScope(value as Scope)}
            options={[
              { value: 'LECTURE', label: t('waveRule.test.scopeLecture') },
              { value: 'ALL', label: t('waveRule.test.scopeAll') },
            ]}
          />
        </label>
        {result.alreadyAssigned > 0 && (
          <span className="pb-2 text-xs text-muted-foreground">
            {t('waveRule.test.alreadyAssigned', { count: result.alreadyAssigned })}
          </span>
        )}
      </div>

      <div className="flex flex-wrap items-center gap-2 rounded-lg border bg-muted/20 p-3">
        {steps.map((step, index) => (
          <Fragment key={step.label}>
            <div className="flex min-w-28 flex-1 flex-col items-center gap-0.5 text-center">
              <span className="text-xs text-muted-foreground">
                {index + 1}. {step.label}
              </span>
              <span className="text-lg font-semibold tabular-nums">{step.value}</span>
            </div>
            {index < steps.length - 1 && <ChevronRight className="size-4 shrink-0 text-muted-foreground" />}
          </Fragment>
        ))}
      </div>
      {!run && <p className="text-xs text-muted-foreground">{t('waveRule.test.note')}</p>}

      <Section title={t('waveRule.test.groupsTitle')} flush>
        <DataTable
          data={result.groups}
          columns={groupColumns}
          getRowId={(group) => String(group.groupNo)}
          selectable={false}
          paginate={false}
          showColumnSettings={false}
          emptyText={t('waveRule.test.noGroups')}
        />
      </Section>

      {result.waves.length > 0 && (
        <Section title={t('waveRule.test.wavesTitle')} extra={<Num value={result.waves.length} />} flush>
          <DataTable
            data={result.waves}
            columns={waveColumns}
            getRowId={(wave) => wave.id}
            selectable={false}
            paginate={false}
            showColumnSettings={false}
          />
        </Section>
      )}

      <Section title={t('waveRule.test.unwavedTitle')} extra={<Num value={result.unwaved.length} />} flush>
        <DataTable
          data={result.unwaved}
          columns={unwavedColumns}
          getRowId={(entry) => entry.order.no}
          selectable={false}
          paginate={false}
          showColumnSettings={false}
          emptyText={t('waveRule.test.noUnwaved')}
        />
      </Section>

      {!rule && (
        <Section title={t('waveRule.test.logTitle')} flush>
          <DataTable
            data={result.stats}
            columns={logColumns}
            getRowId={(stat) => stat.ruleCode}
            selectable={false}
            paginate={false}
            showColumnSettings={false}
          />
        </Section>
      )}
    </DetailSheet>
  )
}
