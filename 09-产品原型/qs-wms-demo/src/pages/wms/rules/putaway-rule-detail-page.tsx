import { useMemo, useState } from 'react'
import { useTranslation } from 'react-i18next'
import { Link, useNavigate, useParams } from 'react-router'
import { toast } from 'sonner'
import { createDataColumns, DataTable } from '@/components/biz/data-table'
import { BizCode, CodeName, Empty, Num } from '@/components/biz/display'
import { DescriptionItem, Descriptions } from '@/components/biz/descriptions'
import { MasterAuditPanel } from '@/components/biz/master-audit-panel'
import { DetailTitle, PageContainer, Panel, Section } from '@/components/biz/page-container'
import { StatusBadge, TagLabel } from '@/components/biz/status-badge'
import { Button } from '@/components/ui/button'
import { usageStatusMeta } from '@/config/status'
import { useConfirm } from '@/hooks/use-confirm'
import { codeNameText } from '@/lib/typography'
import { useDb } from '@/mock/db'
import type { PutawayRuleLine } from '@/types/putaway-rule'
import type { UsageStatus } from '@/types/wms'
import { PutawayRuleSimulatorSheet } from './putaway-rule-simulator-sheet'
import { enabledLineCount, filterSummary, methodLabel } from './putaway-rule-shared'

export function PutawayRuleDetailPage() {
  const { t } = useTranslation()
  const navigate = useNavigate()
  const { code } = useParams<{ code: string }>()
  const rule = useDb((s) => (code ? s.putawayRules.find((candidate) => candidate.code === code) : undefined))
  const warehouseMasters = useDb((s) => s.warehouseMasters)
  const customerMasters = useDb((s) => s.customerMasters)
  const setPutawayRuleStatus = useDb((s) => s.setPutawayRuleStatus)
  const { confirm } = useConfirm()
  const [simulatorOpen, setSimulatorOpen] = useState(false)

  const columns = useMemo(() => {
    const col = createDataColumns<PutawayRuleLine>()
    return col.columns([
      col.accessor('lineId', {
        header: t('putawayRule.lineDialog.lineId'),
        cell: ({ getValue }) => <BizCode>{getValue()}</BizCode>,
      }),
      col.accessor('priority', {
        header: t('putawayRule.lineDialog.priority'),
        meta: { align: 'right' },
        cell: ({ getValue }) => <Num value={getValue()} />,
      }),
      col.accessor('status', {
        header: t('putawayRule.lineDialog.status'),
        cell: ({ getValue }) => <StatusBadge meta={usageStatusMeta[getValue()]} />,
      }),
      col.display({
        id: 'filters',
        header: t('putawayRule.lineDialog.filters'),
        cell: ({ row }) => <span className="text-xs text-muted-foreground">{filterSummary(t, row.original)}</span>,
      }),
      col.accessor('method', {
        header: t('putawayRule.lineDialog.method'),
        cell: ({ getValue }) => <span className="whitespace-nowrap">{methodLabel(t, getValue())}</span>,
      }),
      col.display({
        id: 'zone',
        header: t('putawayRule.lineDialog.targetZone'),
        cell: ({ row }) => (row.original.targetZoneCode ? <BizCode>{row.original.targetZoneCode}</BizCode> : <Empty />),
      }),
      col.display({
        id: 'fixedLocation',
        header: t('putawayRule.lineDialog.fixedLocation'),
        cell: ({ row }) =>
          row.original.fixedLocationCode ? <BizCode>{row.original.fixedLocationCode}</BizCode> : <Empty />,
      }),
      col.accessor('remark', {
        header: t('putawayRule.lineDialog.remark'),
        cell: ({ getValue }) =>
          getValue() ? (
            <span className="block max-w-56 truncate text-muted-foreground" title={getValue()}>
              {getValue()}
            </span>
          ) : (
            <Empty />
          ),
      }),
    ])
  }, [t])

  if (!rule) {
    return (
      <PageContainer title={t('putawayRule.detailTitle')}>
        <Panel className="flex flex-col items-center gap-3 p-10">
          <div className="text-sm text-muted-foreground">{t('putawayRule.errors.notFound')}</div>
          <Button variant="outline" asChild>
            <Link to="/wms/rules/putaway">{t('putawayRule.backToList')}</Link>
          </Button>
        </Panel>
      </PageContainer>
    )
  }

  const warehouseName = warehouseMasters.find((warehouse) => warehouse.code === rule.warehouseCode)?.name

  const toggleStatus = async () => {
    const next: UsageStatus = rule.status === 'ENABLED' ? 'DISABLED' : 'ENABLED'
    const ok = await confirm({
      title: t(next === 'ENABLED' ? 'putawayRule.confirm.enableTitle' : 'putawayRule.confirm.disableTitle'),
      description: t(next === 'ENABLED' ? 'putawayRule.confirm.enableDesc' : 'putawayRule.confirm.disableDesc', {
        code: rule.code,
      }),
      confirmText: t(next === 'ENABLED' ? 'putawayRule.confirm.confirmEnable' : 'putawayRule.confirm.confirmDisable'),
      variant: next === 'DISABLED' ? 'destructive' : 'default',
    })
    if (!ok) return
    const result = setPutawayRuleStatus(rule.code, next)
    if (!result.ok) {
      toast.error(t(result.errorKey, result.params))
      return
    }
    toast.success(
      t(next === 'ENABLED' ? 'putawayRule.confirm.enabledToast' : 'putawayRule.confirm.disabledToast', {
        code: rule.code,
      }),
    )
  }

  return (
    <PageContainer
      title={
        <DetailTitle title={t('putawayRule.detailTitle')} code={rule.code} status={usageStatusMeta[rule.status]} />
      }
      actions={
        <>
          <Button variant="outline" asChild>
            <Link to="/wms/rules/putaway">{t('putawayRule.backToList')}</Link>
          </Button>
          <Button variant="outline" onClick={() => setSimulatorOpen(true)}>
            {t('putawayRule.simulate')}
          </Button>
          <Button variant="outline" onClick={() => navigate(`/wms/rules/putaway/${rule.code}/edit`)}>
            {t('putawayRule.edit')}
          </Button>
          <Button variant={rule.status === 'ENABLED' ? 'outline' : 'default'} onClick={() => void toggleStatus()}>
            {t(rule.status === 'ENABLED' ? 'putawayRule.disable' : 'putawayRule.enable')}
          </Button>
        </>
      }
    >
      <Section title={t('putawayRule.detail.headerTitle')}>
        <Descriptions columns={4}>
          <DescriptionItem label={t('putawayRule.form.code')}>
            <BizCode>{rule.code}</BizCode>
          </DescriptionItem>
          <DescriptionItem label={t('putawayRule.form.name')}>{rule.name}</DescriptionItem>
          <DescriptionItem label={t('putawayRule.form.warehouse')}>
            <CodeName code={rule.warehouseCode} name={warehouseName} />
          </DescriptionItem>
          <DescriptionItem label={t('putawayRule.detail.customers')}>
            {rule.customerIds.length === 0 ? (
              <TagLabel tone="blue">{t('putawayRule.columns.defaultScope')}</TagLabel>
            ) : (
              <span className="flex flex-wrap gap-1">
                {rule.customerIds.map((customerId) => {
                  const customer = customerMasters.find((candidate) => candidate.id === customerId)
                  return (
                    <TagLabel key={customerId} tone="cyan">
                      {customer ? codeNameText(customer.code, customer.name) : customerId}
                    </TagLabel>
                  )
                })}
              </span>
            )}
          </DescriptionItem>
          <DescriptionItem label={t('putawayRule.detail.lineCount')}>
            {t('putawayRule.columns.lineCountValue', {
              total: rule.lines.length,
              enabled: enabledLineCount(rule),
            })}
          </DescriptionItem>
          <DescriptionItem label={t('putawayRule.description')} className="col-span-full xl:col-span-3" multiline>
            {rule.description || <Empty />}
          </DescriptionItem>
        </Descriptions>
      </Section>

      <Section title={t('putawayRule.detail.linesTitle')} flush>
        <DataTable
          data={rule.lines}
          columns={columns}
          getRowId={(line) => line.lineId}
          selectable={false}
          showColumnSettings={false}
          paginate={false}
          emptyText={t('putawayRule.detail.noLines')}
        />
      </Section>

      <MasterAuditPanel scope="putawayRule" updatedBy={rule.updatedBy} updatedAt={rule.updatedAt} />

      {simulatorOpen && (
        <PutawayRuleSimulatorSheet
          open={simulatorOpen}
          ruleCode={rule.code}
          defaultWarehouseCode={rule.warehouseCode}
          onClose={() => setSimulatorOpen(false)}
        />
      )}
    </PageContainer>
  )
}
