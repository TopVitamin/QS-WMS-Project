import { Info, Play, Plus } from 'lucide-react'
import { useCallback, useMemo, useState } from 'react'
import { useTranslation } from 'react-i18next'
import { useNavigate } from 'react-router'
import { toast } from 'sonner'
import { createDataColumns, DataTable } from '@/components/biz/data-table'
import { DateTime, DocNo, Num } from '@/components/biz/display'
import { FilterBar, FilterItem } from '@/components/biz/filter-bar'
import { OptionSelect } from '@/components/biz/option-select'
import { PageContainer, Panel } from '@/components/biz/page-container'
import { RowActions } from '@/components/biz/row-actions'
import { StatusBadge } from '@/components/biz/status-badge'
import { Button } from '@/components/ui/button'
import { Input } from '@/components/ui/input'
import { usageStatusMeta } from '@/config/status'
import { useConfirm } from '@/hooks/use-confirm'
import { FILTER_ALL } from '@/lib/master-data'
import { codeNameText } from '@/lib/typography'
import { sortRulesByPriority } from '@/lib/wave-rule'
import { useDb } from '@/mock/db'
import { useSettings } from '@/stores/settings'
import type { WaveRule } from '@/types/wave-rule'
import type { UsageStatus } from '@/types/wms'
import { useWaveRuleLabels } from './wave-rule-shared'
import { WaveRuleTestSheet } from './wave-rule-test-sheet'

interface Filters {
  warehouseCode: string
  keyword: string
  status: string
}

/** 波次规则列表：按优先级从高到低排，就是系统执行的顺序 */
export function WaveRulePage() {
  const { t } = useTranslation()
  const navigate = useNavigate()
  const currentWarehouse = useSettings((s) => s.warehouseCode)
  const rules = useDb((s) => s.waveRules)
  const warehouseMasters = useDb((s) => s.warehouseMasters)
  const setWaveRuleStatus = useDb((s) => s.setWaveRuleStatus)
  const { confirm } = useConfirm()
  const { conditionLines, groupByText, scheduleText } = useWaveRuleLabels()

  const emptyFilters: Filters = { warehouseCode: currentWarehouse, keyword: '', status: FILTER_ALL }
  const [draft, setDraft] = useState<Filters>(emptyFilters)
  const [filters, setFilters] = useState<Filters>(emptyFilters)
  const [tester, setTester] = useState<{ open: boolean; ruleCode?: string }>({ open: false })

  const filtered = useMemo(
    () =>
      sortRulesByPriority(
        rules.filter((rule) => {
          if (filters.warehouseCode !== FILTER_ALL && rule.warehouseCode !== filters.warehouseCode) return false
          const keyword = filters.keyword.trim().toLowerCase()
          if (keyword && !rule.code.toLowerCase().includes(keyword) && !rule.name.toLowerCase().includes(keyword)) {
            return false
          }
          if (filters.status !== FILTER_ALL && rule.status !== filters.status) return false
          return true
        }),
      ),
    [filters, rules],
  )

  const toggleStatus = useCallback(
    async (rule: WaveRule) => {
      const next: UsageStatus = rule.status === 'ENABLED' ? 'DISABLED' : 'ENABLED'
      const ok = await confirm({
        title: t(next === 'ENABLED' ? 'waveRule.confirm.enableTitle' : 'waveRule.confirm.disableTitle'),
        description: t(next === 'ENABLED' ? 'waveRule.confirm.enableDesc' : 'waveRule.confirm.disableDesc', {
          code: rule.code,
        }),
        confirmText: t(next === 'ENABLED' ? 'waveRule.confirm.confirmEnable' : 'waveRule.confirm.confirmDisable'),
        variant: next === 'DISABLED' ? 'destructive' : 'default',
      })
      if (!ok) return
      const result = setWaveRuleStatus(rule.code, next)
      if (!result.ok) {
        toast.error(t(result.errorKey, result.params))
        return
      }
      toast.success(
        t(next === 'ENABLED' ? 'waveRule.confirm.enabledToast' : 'waveRule.confirm.disabledToast', { code: rule.code }),
      )
    },
    [confirm, setWaveRuleStatus, t],
  )

  const columns = useMemo(() => {
    const col = createDataColumns<WaveRule>()
    return col.columns([
      col.accessor('priority', {
        header: t('waveRule.columns.priority'),
        enableHiding: false,
        meta: { pin: 'left', align: 'right' },
        cell: ({ getValue }) => <Num value={getValue()} className="font-medium" />,
      }),
      col.accessor('code', {
        header: t('waveRule.columns.code'),
        cell: ({ getValue }) => (
          <DocNo onClick={() => navigate(`/wms/rules/wave/${getValue()}/edit`)}>{getValue()}</DocNo>
        ),
      }),
      col.accessor('name', {
        header: t('waveRule.columns.name'),
        cell: ({ getValue }) => (
          <span className="block max-w-56 truncate" title={getValue()}>
            {getValue()}
          </span>
        ),
      }),
      col.display({
        id: 'conditions',
        header: t('waveRule.columns.conditions'),
        cell: ({ row }) => {
          const lines = conditionLines(row.original.conditions)
          if (!lines.length) return <span className="text-muted-foreground">{t('waveRule.values.unlimited')}</span>
          const text = lines.map((line) => line.text).join(' / ')
          return (
            <span className="block max-w-80 truncate text-muted-foreground" title={text}>
              {text}
            </span>
          )
        },
      }),
      col.accessor((rule) => groupByText(rule.groupBy), {
        id: 'groupBy',
        header: t('waveRule.columns.groupBy'),
        cell: ({ getValue }) => <span className="whitespace-nowrap">{getValue()}</span>,
      }),
      col.display({
        id: 'waveSize',
        header: t('waveRule.columns.waveSize'),
        cell: ({ row }) => (
          <div className="flex flex-col whitespace-nowrap">
            <span className="tabular-nums">{t('waveRule.values.waveSize', { count: row.original.waveSize })}</span>
            <span className="text-xs text-muted-foreground">
              {t(row.original.allowTail ? 'waveRule.values.tail' : 'waveRule.values.noTail')}
            </span>
          </div>
        ),
      }),
      col.accessor((rule) => scheduleText(rule.schedule), {
        id: 'schedule',
        header: t('waveRule.columns.schedule'),
        cell: ({ getValue }) => <span className="whitespace-nowrap text-muted-foreground">{getValue()}</span>,
      }),
      col.accessor('status', {
        header: t('waveRule.columns.status'),
        cell: ({ getValue }) => <StatusBadge meta={usageStatusMeta[getValue()]} />,
      }),
      col.accessor('updatedBy', {
        header: t('waveRule.columns.updatedBy'),
        cell: ({ getValue }) => <span className="text-muted-foreground">{getValue()}</span>,
      }),
      col.accessor('updatedAt', {
        header: t('waveRule.columns.updatedAt'),
        enableSorting: true,
        sortFn: 'datetime',
        cell: ({ getValue }) => <DateTime value={getValue()} />,
      }),
      col.display({
        id: 'actions',
        header: t('waveRule.columns.actions'),
        enableHiding: false,
        meta: { pin: 'right' },
        cell: ({ row }) => {
          const rule = row.original
          return (
            <RowActions
              max={3}
              actions={[
                { key: 'edit', label: t('waveRule.edit'), onClick: () => navigate(`/wms/rules/wave/${rule.code}/edit`) },
                { key: 'test', label: t('waveRule.testOne'), onClick: () => setTester({ open: true, ruleCode: rule.code }) },
                {
                  key: 'toggle',
                  label: t(rule.status === 'ENABLED' ? 'waveRule.disable' : 'waveRule.enable'),
                  danger: rule.status === 'ENABLED',
                  onClick: () => void toggleStatus(rule),
                },
              ]}
            />
          )
        },
      }),
    ])
  }, [conditionLines, groupByText, navigate, scheduleText, t, toggleStatus])

  const testRule = tester.ruleCode ? rules.find((rule) => rule.code === tester.ruleCode) : undefined

  return (
    <PageContainer
      fill
      title={t('waveRule.title')}
      description={t('waveRule.intro')}
      actions={
        <>
          <Button variant="outline" onClick={() => setTester({ open: true })}>
            <Play data-icon="inline-start" />
            {t('waveRule.testAll')}
          </Button>
          <Button onClick={() => navigate('/wms/rules/wave/new')}>
            <Plus data-icon="inline-start" />
            {t('waveRule.create')}
          </Button>
        </>
      }
    >
      <Panel className="p-4">
        <FilterBar
          columns={6}
          onSearch={() => setFilters(draft)}
          onReset={() => {
            setDraft(emptyFilters)
            setFilters(emptyFilters)
          }}
        >
          <FilterItem label={t('waveRule.filters.warehouse')}>
            <OptionSelect
              allOption
              value={draft.warehouseCode}
              onValueChange={(value) => setDraft({ ...draft, warehouseCode: value })}
              options={warehouseMasters
                .filter((warehouse) => warehouse.status === 'ENABLED')
                .map((warehouse) => ({ value: warehouse.code, label: codeNameText(warehouse.code, warehouse.name) }))}
            />
          </FilterItem>
          <FilterItem label={t('waveRule.filters.keyword')}>
            <Input
              value={draft.keyword}
              placeholder={t('waveRule.filters.keywordPlaceholder')}
              onChange={(e) => setDraft({ ...draft, keyword: e.target.value })}
            />
          </FilterItem>
          <FilterItem label={t('waveRule.filters.status')}>
            <OptionSelect
              allOption
              value={draft.status}
              onValueChange={(value) => setDraft({ ...draft, status: value })}
              options={[
                { value: 'ENABLED', label: t('status.usage.ENABLED') },
                { value: 'DISABLED', label: t('status.usage.DISABLED') },
              ]}
            />
          </FilterItem>
        </FilterBar>
      </Panel>

      <Panel className="flex min-h-0 flex-1 flex-col overflow-hidden">
        <div className="flex items-center gap-2 border-b px-4 py-2.5 text-xs text-muted-foreground">
          <Info className="size-3.5 shrink-0" />
          {t('waveRule.listHint')}
        </div>
        <DataTable
          className="flex-1"
          data={filtered}
          columns={columns}
          getRowId={(rule) => rule.code}
          selectable={false}
          emptyText={t('waveRule.listEmpty')}
        />
      </Panel>

      {tester.open && (
        <WaveRuleTestSheet
          open
          rule={testRule}
          warehouseCode={testRule?.warehouseCode ?? (filters.warehouseCode !== FILTER_ALL ? filters.warehouseCode : currentWarehouse)}
          onClose={() => setTester({ open: false })}
        />
      )}
    </PageContainer>
  )
}
