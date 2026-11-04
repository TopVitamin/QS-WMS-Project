import { useMemo, useState } from 'react'
import { useTranslation } from 'react-i18next'
import { Navigate, useNavigate } from 'react-router'
import { toast } from 'sonner'
import { createDataColumns, DataTable } from '@/components/biz/data-table'
import { BizCode, Empty, Num } from '@/components/biz/display'
import { FormField, FormGrid } from '@/components/biz/form-field'
import { FormFieldLabel } from '@/components/biz/form-field-label'
import { OptionSelect } from '@/components/biz/option-select'
import { PageContainer, Section } from '@/components/biz/page-container'
import { RowActions } from '@/components/biz/row-actions'
import { StatusBadge } from '@/components/biz/status-badge'
import { Button } from '@/components/ui/button'
import { Checkbox } from '@/components/ui/checkbox'
import { Input } from '@/components/ui/input'
import { Popover, PopoverContent, PopoverTrigger } from '@/components/ui/popover'
import { Textarea } from '@/components/ui/textarea'
import { usageStatusMeta } from '@/config/status'
import { useConfirm } from '@/hooks/use-confirm'
import { codeNameText } from '@/lib/typography'
import { useDb } from '@/mock/db'
import { useSettings } from '@/stores/settings'
import type { PutawayRuleInput, PutawayRuleLine } from '@/types/putaway-rule'
import type { CustomerMaster, UsageStatus } from '@/types/wms'
import { RuleLineDialog } from './putaway-rule-line-dialog'
import {
  copyLine,
  enabledLineCount,
  fallbackLine,
  filterSummary,
  methodShortLabel,
  nextLineId,
  nextPriority,
} from './putaway-rule-shared'

interface PutawayRuleFormPageProps {
  mode: 'create' | 'edit'
  code?: string
}

const emptyRule = (warehouseCode: string): PutawayRuleInput => ({
  code: '',
  name: '',
  warehouseCode,
  customerIds: [],
  status: 'ENABLED',
  description: '',
  lines: [],
})

export function PutawayRuleFormPage({ mode, code }: PutawayRuleFormPageProps) {
  const { t } = useTranslation()
  const navigate = useNavigate()
  const currentWarehouse = useSettings((s) => s.warehouseCode)
  const rules = useDb((s) => s.putawayRules)
  const warehouseMasters = useDb((s) => s.warehouseMasters)
  const customerMasters = useDb((s) => s.customerMasters)
  const createPutawayRule = useDb((s) => s.createPutawayRule)
  const updatePutawayRule = useDb((s) => s.updatePutawayRule)
  const { confirm } = useConfirm()

  const source = mode === 'edit' && code ? rules.find((rule) => rule.code === code) : undefined
  const [form, setForm] = useState<PutawayRuleInput>(() =>
    source
      ? {
          code: source.code,
          name: source.name,
          warehouseCode: source.warehouseCode,
          customerIds: source.customerIds,
          status: source.status,
          description: source.description ?? '',
          lines: source.lines,
        }
      : emptyRule(currentWarehouse),
  )
  const [lineDialog, setLineDialog] = useState<{
    open: boolean
    mode: 'create' | 'edit'
    index?: number
    line?: PutawayRuleLine
  }>({ open: false, mode: 'create' })

  const warehouses = useMemo(
    () => warehouseMasters.filter((warehouse) => warehouse.status === 'ENABLED'),
    [warehouseMasters],
  )
  const customers = useMemo(
    () => customerMasters.filter((customer) => customer.status === 'ENABLED'),
    [customerMasters],
  )

  if (mode === 'edit' && !source) return <Navigate to="/wms/rules/putaway" replace />

  const setLines = (lines: PutawayRuleLine[]) =>
    setForm((current) => ({ ...current, lines: [...lines].sort((a, b) => a.priority - b.priority) }))

  const changeWarehouse = async (warehouseCode: string) => {
    if (warehouseCode === form.warehouseCode) return
    const hasBindings = form.lines.some((line) => line.targetZoneCode || line.fixedLocationCode)
    if (hasBindings) {
      const ok = await confirm({
        title: t('putawayRule.form.warehouseChangeTitle'),
        description: t('putawayRule.form.warehouseChangeDesc'),
        confirmText: t('common.confirm'),
      })
      if (!ok) return
      toast.info(t('putawayRule.form.linesCleared'))
    }
    setForm({
      ...form,
      warehouseCode,
      lines: form.lines.map((line) => ({ ...line, targetZoneCode: undefined, fixedLocationCode: undefined })),
    })
  }

  const save = () => {
    const input: PutawayRuleInput = {
      ...form,
      code: form.code.trim().toUpperCase(),
      name: form.name.trim(),
      description: form.description?.trim() || undefined,
    }
    if (mode === 'create') {
      const result = createPutawayRule(input)
      if (!result.ok) {
        toast.error(t(result.errorKey, result.params))
        return
      }
      toast.success(t('putawayRule.saveSuccess'))
      navigate(`/wms/rules/putaway/${result.code}`)
      return
    }
    const result = updatePutawayRule(form.code, input)
    if (!result.ok) {
      toast.error(t(result.errorKey, result.params))
      return
    }
    toast.success(t('putawayRule.saveSuccess'))
    navigate(`/wms/rules/putaway/${form.code}`)
  }

  const saveLine = (line: PutawayRuleLine) => {
    if (lineDialog.mode === 'create') setLines([...form.lines, line])
    else if (lineDialog.index != null) {
      setLines(form.lines.map((candidate, index) => (index === lineDialog.index ? line : candidate)))
    }
    setLineDialog({ open: false, mode: 'create' })
  }

  const removeLine = async (line: PutawayRuleLine) => {
    const ok = await confirm({
      title: t('putawayRule.lines.deleteConfirmTitle'),
      description: t('putawayRule.lines.deleteConfirmDesc', { lineId: line.lineId }),
      confirmText: t('putawayRule.lines.delete'),
      variant: 'destructive',
    })
    if (!ok) return
    setLines(form.lines.filter((candidate) => candidate !== line))
  }

  const toggleLine = (line: PutawayRuleLine) => {
    const next: UsageStatus = line.status === 'ENABLED' ? 'DISABLED' : 'ENABLED'
    setLines(form.lines.map((candidate) => (candidate === line ? { ...candidate, status: next } : candidate)))
  }

  const columnHelper = createDataColumns<PutawayRuleLine>()
  const columns = columnHelper.columns([
    columnHelper.accessor('lineId', {
      header: t('putawayRule.lineDialog.lineId'),
      cell: ({ getValue }) => <BizCode>{getValue()}</BizCode>,
    }),
    columnHelper.accessor('priority', {
      header: t('putawayRule.lineDialog.priority'),
      meta: { align: 'right' },
      cell: ({ getValue }) => <Num value={getValue()} />,
    }),
    columnHelper.accessor('status', {
      header: t('putawayRule.lineDialog.status'),
      cell: ({ getValue }) => <StatusBadge meta={usageStatusMeta[getValue()]} />,
    }),
    columnHelper.display({
      id: 'filters',
      header: t('putawayRule.lineDialog.filters'),
      cell: ({ row }) => <span className="text-xs text-muted-foreground">{filterSummary(t, row.original)}</span>,
    }),
    columnHelper.accessor('method', {
      header: t('putawayRule.lineDialog.method'),
      cell: ({ getValue }) => <span className="whitespace-nowrap">{methodShortLabel(t, getValue())}</span>,
    }),
    columnHelper.display({
      id: 'zone',
      header: t('putawayRule.lineDialog.targetZone'),
      cell: ({ row }) => (row.original.targetZoneCode ? <BizCode>{row.original.targetZoneCode}</BizCode> : <Empty />),
    }),
    columnHelper.display({
      id: 'fixedLocation',
      header: t('putawayRule.lineDialog.fixedLocation'),
      cell: ({ row }) =>
        row.original.fixedLocationCode ? <BizCode>{row.original.fixedLocationCode}</BizCode> : <Empty />,
    }),
    columnHelper.accessor('remark', {
      header: t('putawayRule.lineDialog.remark'),
      cell: ({ getValue }) => {
        const value = getValue()
        return value ? (
          <span className="block max-w-48 truncate text-muted-foreground" title={value}>
            {value}
          </span>
        ) : (
          <Empty />
        )
      },
    }),
    columnHelper.display({
      id: 'actions',
      header: t('common.actions'),
      enableHiding: false,
      meta: { pin: 'right' },
      cell: ({ row }) => {
        const line = row.original
        const index = form.lines.indexOf(line)
        return (
          <RowActions
            max={3}
            actions={[
              {
                key: 'edit',
                label: t('putawayRule.lines.edit'),
                onClick: () => setLineDialog({ open: true, mode: 'edit', index, line }),
              },
              {
                key: 'copy',
                label: t('putawayRule.lines.copy'),
                onClick: () => setLines([...form.lines, copyLine(line, form.lines)]),
              },
              {
                key: 'toggle',
                label: t(line.status === 'ENABLED' ? 'putawayRule.disable' : 'putawayRule.enable'),
                onClick: () => toggleLine(line),
              },
              {
                key: 'delete',
                label: t('putawayRule.lines.delete'),
                danger: true,
                onClick: () => void removeLine(line),
              },
            ]}
          />
        )
      },
    }),
  ])

  return (
    <PageContainer
      title={
        <span className="flex flex-wrap items-center gap-2">
          {t(mode === 'create' ? 'putawayRule.createTitle' : 'putawayRule.editTitle')}
          {mode === 'edit' && (
            <>
              <span className="font-normal text-muted-foreground">·</span>
              <BizCode className="text-base">{form.code}</BizCode>
            </>
          )}
        </span>
      }
      actions={
        <>
          <Button
            variant="outline"
            onClick={() => navigate(mode === 'edit' ? `/wms/rules/putaway/${form.code}` : '/wms/rules/putaway')}
          >
            {t('putawayRule.cancel')}
          </Button>
          <Button onClick={save}>{t('putawayRule.save')}</Button>
        </>
      }
    >
      <Section title={t('putawayRule.sectionHeader')}>
        <FormGrid columns={4}>
          <FormField label={t('putawayRule.form.code')} required>
            <Input
              value={form.code}
              readOnly={mode === 'edit'}
              maxLength={64}
              placeholder={mode === 'create' ? t('putawayRule.form.codePlaceholder') : undefined}
              className="uppercase"
              onChange={(e) => setForm({ ...form, code: e.target.value.toUpperCase() })}
            />
          </FormField>
          <FormField label={t('putawayRule.form.name')} required>
            <Input
              value={form.name}
              maxLength={80}
              placeholder={t('putawayRule.form.namePlaceholder')}
              onChange={(e) => setForm({ ...form, name: e.target.value })}
            />
          </FormField>
          <FormField label={t('putawayRule.form.warehouse')} required>
            <OptionSelect
              value={form.warehouseCode}
              onValueChange={(value) => void changeWarehouse(value)}
              disabled={mode === 'edit'}
              options={warehouses.map((warehouse) => ({
                value: warehouse.code,
                label: codeNameText(warehouse.code, warehouse.name),
              }))}
            />
          </FormField>
          <div className="flex min-w-0 flex-col gap-1.5">
            <FormFieldLabel>{t('putawayRule.form.customers')}</FormFieldLabel>
            <CustomerMultiSelect
              value={form.customerIds}
              onChange={(customerIds) => setForm({ ...form, customerIds })}
              customers={customers}
              emptyLabel={t('putawayRule.form.customersPlaceholder')}
            />
          </div>
          <FormField label={t('putawayRule.form.description')} span="full">
            <Textarea
              rows={2}
              maxLength={500}
              value={form.description ?? ''}
              placeholder={t('putawayRule.form.descriptionPlaceholder')}
              onChange={(e) => setForm({ ...form, description: e.target.value })}
            />
          </FormField>
        </FormGrid>
        <p className="text-xs text-muted-foreground">{t('putawayRule.form.customersHint')}</p>
      </Section>

      <Section
        flush
        title={
          <span className="flex flex-wrap items-center gap-2">
            {t('putawayRule.lines.title')}
            <span className="text-xs font-normal text-muted-foreground">
              {t('putawayRule.columns.lineCountValue', {
                total: form.lines.length,
                enabled: enabledLineCount(form),
              })}
            </span>
          </span>
        }
        extra={
          <div className="flex items-center gap-2">
            <Button variant="outline" size="sm" onClick={() => setLines([...form.lines, fallbackLine(form.lines)])}>
              {t('putawayRule.lines.addFallback')}
            </Button>
            <Button
              size="sm"
              onClick={() =>
                setLineDialog({
                  open: true,
                  mode: 'create',
                  line: {
                    lineId: nextLineId(form.lines),
                    priority: nextPriority(form.lines),
                    status: 'ENABLED',
                    filterDocType: 'ALL',
                    filterQuality: 'ALL',
                    filterProductForm: 'ALL',
                    filterContainerType: 'ALL',
                    method: 'RECOMMEND_ZONE_EMPTY',
                  },
                })
              }
            >
              {t('putawayRule.lines.addLine')}
            </Button>
          </div>
        }
      >
        <p className="px-4 text-xs text-muted-foreground">{t('putawayRule.lines.hint')}</p>
        <DataTable
          data={form.lines}
          columns={columns}
          getRowId={(line) => line.lineId}
          selectable={false}
          showColumnSettings={false}
          paginate={false}
          emptyText={t('putawayRule.lines.empty')}
        />
      </Section>

      {lineDialog.open && lineDialog.line && (
        <RuleLineDialog
          open={lineDialog.open}
          mode={lineDialog.mode}
          line={lineDialog.line}
          warehouseCode={form.warehouseCode}
          existing={form.lines}
          onClose={() => setLineDialog({ open: false, mode: 'create' })}
          onSave={saveLine}
        />
      )}
    </PageContainer>
  )
}

function CustomerMultiSelect({
  value,
  onChange,
  customers,
  emptyLabel,
}: {
  value: string[]
  onChange: (value: string[]) => void
  customers: Array<Pick<CustomerMaster, 'id' | 'code' | 'name'>>
  emptyLabel: string
}) {
  const [open, setOpen] = useState(false)
  const label =
    value.length === 0
      ? emptyLabel
      : value
          .map((customerId) => {
            const customer = customers.find((candidate) => candidate.id === customerId)
            return customer ? customer.code : customerId
          })
          .join(', ')
  return (
    <Popover open={open} onOpenChange={setOpen}>
      <PopoverTrigger asChild>
        <Button type="button" variant="outline" className="w-full justify-start truncate font-normal" title={label}>
          <span className={value.length === 0 ? 'text-muted-foreground' : undefined}>{label}</span>
        </Button>
      </PopoverTrigger>
      <PopoverContent align="start" className="w-80 p-2">
        <div className="max-h-64 space-y-1 overflow-y-auto">
          {customers.map((customer) => {
            const checked = value.includes(customer.id)
            return (
              <label
                key={customer.id}
                className="flex cursor-pointer items-center gap-2 rounded px-2 py-1.5 text-sm hover:bg-muted"
              >
                <Checkbox
                  checked={checked}
                  onCheckedChange={(next) =>
                    onChange(
                      next === true
                        ? [...value, customer.id]
                        : value.filter((customerId) => customerId !== customer.id),
                    )
                  }
                />
                <span>{codeNameText(customer.code, customer.name)}</span>
              </label>
            )
          })}
        </div>
      </PopoverContent>
    </Popover>
  )
}
