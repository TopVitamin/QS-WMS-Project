import { Play, X } from 'lucide-react'
import { useMemo, useState, type ReactNode } from 'react'
import { useTranslation } from 'react-i18next'
import { Navigate, useNavigate, useParams } from 'react-router'
import { toast } from 'sonner'
import { BizCode } from '@/components/biz/display'
import { FormField, FormGrid } from '@/components/biz/form-field'
import { OptionSelect } from '@/components/biz/option-select'
import { PageContainer, Section } from '@/components/biz/page-container'
import { TagLabel } from '@/components/biz/status-badge'
import { Button } from '@/components/ui/button'
import { Checkbox } from '@/components/ui/checkbox'
import { Input } from '@/components/ui/input'
import { Popover, PopoverContent, PopoverTrigger } from '@/components/ui/popover'
import { RadioGroup, RadioGroupItem } from '@/components/ui/radio-group'
import { Textarea } from '@/components/ui/textarea'
import type { OrderComposition } from '@/lib/outbound-derive'
import { codeNameText } from '@/lib/typography'
import { validateWaveRule, WAVE_ZONES } from '@/lib/wave-rule'
import { useDb } from '@/mock/db'
import { useSettings } from '@/stores/settings'
import type { OutboundType } from '@/types/outbound'
import {
  WAVE_CONDITION_GROUPS,
  WAVE_GROUP_FIELDS,
  type WaveConditionField,
  type WaveGroupField,
  type WaveRuleConditions,
  type WaveRuleInput,
} from '@/types/wave-rule'
import { cn } from '@/lib/utils'
import { CONDITION_KEY, isConditionOn } from './wave-rule-shared'
import { WaveRuleTestSheet } from './wave-rule-test-sheet'

const OUTBOUND_TYPES: OutboundType[] = ['B2C', 'FBA', 'WHOLESALE', 'TRANSFER', 'PURCHASE_RETURN', 'OTHER']
const COMPOSITIONS: OrderComposition[] = ['SINGLE_SINGLE', 'SINGLE_MULTI', 'MULTI_MIX']

const emptyRule = (warehouseCode: string): WaveRuleInput => ({
  code: '',
  name: '',
  warehouseCode,
  priority: 50,
  status: 'ENABLED',
  conditions: { outboundTypes: ['B2C'] },
  groupBy: [],
  waveSize: 20,
  allowTail: true,
  schedule: { enabled: false, start: '08:00', end: '18:00', frequency: 'INTERVAL', intervalMinutes: 30, hourlyMinute: 0 },
  description: '',
})

export function WaveRuleCreatePage() {
  return <WaveRuleFormPage mode="create" />
}

export function WaveRuleEditPage() {
  const { code } = useParams<{ code: string }>()
  return <WaveRuleFormPage key={code} mode="edit" code={code} />
}

function WaveRuleFormPage({ mode, code }: { mode: 'create' | 'edit'; code?: string }) {
  const { t } = useTranslation()
  const navigate = useNavigate()
  const currentWarehouse = useSettings((s) => s.warehouseCode)
  const rules = useDb((s) => s.waveRules)
  const warehouseMasters = useDb((s) => s.warehouseMasters)
  const customerMasters = useDb((s) => s.customerMasters)
  const channelMasters = useDb((s) => s.channelMasters)
  const skuMasters = useDb((s) => s.skuMasters)
  const createWaveRule = useDb((s) => s.createWaveRule)
  const updateWaveRule = useDb((s) => s.updateWaveRule)

  const existing = code ? rules.find((rule) => rule.code === code) : undefined
  const [form, setForm] = useState<WaveRuleInput>(() => {
    if (!existing) return emptyRule(currentWarehouse)
    const { createdAt: _c, createdBy: _cb, updatedAt: _u, updatedBy: _ub, ...input } = existing
    return input
  })
  const [testing, setTesting] = useState(false)

  const customers = useMemo(() => customerMasters.filter((row) => row.status === 'ENABLED'), [customerMasters])
  const channels = useMemo(() => channelMasters.filter((row) => row.status === 'ENABLED'), [channelMasters])
  const skus = useMemo(
    () =>
      skuMasters.filter(
        (sku) =>
          sku.status === 'ENABLED' &&
          (!form.conditions.customerIds?.length || form.conditions.customerIds.includes(sku.customerId)),
      ),
    [form.conditions.customerIds, skuMasters],
  )

  if (mode === 'edit' && !existing) return <Navigate to="/wms/rules/wave" replace />

  const setConditions = (conditions: WaveRuleConditions) => setForm({ ...form, conditions })
  const toggleCondition = (field: WaveConditionField, on: boolean) => {
    const key = CONDITION_KEY[field]
    const next = { ...form.conditions }
    if (!on) delete next[key]
    else if (field === 'totalQty') next.totalQty = { min: 1 }
    else (next as Record<string, unknown>)[key] = []
    setConditions(next)
  }
  const toggleGroup = (field: WaveGroupField, on: boolean) =>
    setForm({
      ...form,
      groupBy: on
        ? WAVE_GROUP_FIELDS.filter((candidate) => candidate === field || form.groupBy.includes(candidate))
        : form.groupBy.filter((candidate) => candidate !== field),
    })

  const save = () => {
    const failed = validateWaveRule(form, rules, mode === 'edit' ? form.code : undefined)
    if (failed) {
      toast.error(t(failed.errorKey, failed.params))
      return
    }
    const result = mode === 'create' ? createWaveRule(form) : updateWaveRule(form.code, form)
    if (!result.ok) {
      toast.error(t(result.errorKey, result.params))
      return
    }
    toast.success(t(mode === 'create' ? 'waveRule.form.createdToast' : 'waveRule.form.savedToast', { code: form.code }))
    navigate('/wms/rules/wave')
  }

  const valueControl = (field: WaveConditionField): ReactNode => {
    const c = form.conditions
    const multi = <T extends string>(values: T[] | undefined, options: { value: T; label: string }[], key: keyof WaveRuleConditions) => (
      <MultiSelect
        value={values ?? []}
        options={options}
        placeholder={t('waveRule.form.pick')}
        onChange={(next) => setConditions({ ...c, [key]: next })}
      />
    )
    if (field === 'customer') {
      return multi(c.customerIds, customers.map((row) => ({ value: row.id, label: codeNameText(row.code, row.name) })), 'customerIds')
    }
    if (field === 'outboundType') {
      return multi(c.outboundTypes, OUTBOUND_TYPES.map((value) => ({ value, label: t(`outbound.type.${value}`) })), 'outboundTypes')
    }
    if (field === 'channel') {
      return multi(c.channelCodes, channels.map((row) => ({ value: row.code, label: codeNameText(row.code, row.name) })), 'channelCodes')
    }
    if (field === 'composition') {
      return multi(c.compositions, COMPOSITIONS.map((value) => ({ value, label: t(`outbound.composition.${value}`) })), 'compositions')
    }
    if (field === 'sku') {
      return multi(c.skuCodes, skus.map((row) => ({ value: row.code, label: codeNameText(row.code, row.name) })), 'skuCodes')
    }
    if (field === 'zone') {
      return multi(c.zones, WAVE_ZONES.map((value) => ({ value, label: t(`waveRule.zones.${value}`) })), 'zones')
    }
    const qty = c.totalQty ?? {}
    const parse = (value: string) => (value === '' ? undefined : Math.max(0, Math.floor(Number(value))))
    return (
      <div className="flex items-center gap-2">
        <Input
          type="number"
          min={0}
          className="w-24"
          placeholder={t('waveRule.form.qtyMin')}
          value={qty.min ?? ''}
          onChange={(e) => setConditions({ ...c, totalQty: { ...qty, min: parse(e.target.value) } })}
        />
        <span className="text-muted-foreground">–</span>
        <Input
          type="number"
          min={0}
          className="w-24"
          placeholder={t('waveRule.form.qtyMax')}
          value={qty.max ?? ''}
          onChange={(e) => setConditions({ ...c, totalQty: { ...qty, max: parse(e.target.value) } })}
        />
        <span className="text-sm text-muted-foreground">{t('waveRule.form.qtyUnit')}</span>
      </div>
    )
  }

  const selectedConditions = WAVE_CONDITION_GROUPS.flatMap((group) => group.fields).filter((field) =>
    isConditionOn(form.conditions, field),
  )
  const s = form.schedule

  return (
    <PageContainer
      title={
        <span className="flex flex-wrap items-center gap-2">
          {t(mode === 'create' ? 'waveRule.tabCreate' : 'waveRule.tabEdit')}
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
          <Button variant="outline" onClick={() => navigate('/wms/rules/wave')}>
            {t('waveRule.cancel')}
          </Button>
          <Button variant="outline" onClick={() => setTesting(true)}>
            <Play data-icon="inline-start" />
            {t('waveRule.testOne')}
          </Button>
          <Button onClick={save}>{t('waveRule.save')}</Button>
        </>
      }
    >
      <Section title={t('waveRule.form.sectionBase')}>
        <FormGrid columns={4}>
          <FormField label={t('waveRule.form.code')} required>
            <Input
              value={form.code}
              readOnly={mode === 'edit'}
              maxLength={40}
              className="uppercase"
              placeholder={mode === 'create' ? t('waveRule.form.codePlaceholder') : undefined}
              onChange={(e) => setForm({ ...form, code: e.target.value.toUpperCase() })}
            />
          </FormField>
          <FormField label={t('waveRule.form.name')} required>
            <Input
              value={form.name}
              maxLength={60}
              placeholder={t('waveRule.form.namePlaceholder')}
              onChange={(e) => setForm({ ...form, name: e.target.value })}
            />
          </FormField>
          <FormField label={t('waveRule.form.warehouse')} required>
            <OptionSelect
              value={form.warehouseCode}
              disabled={mode === 'edit'}
              onValueChange={(value) => setForm({ ...form, warehouseCode: value })}
              options={warehouseMasters
                .filter((warehouse) => warehouse.status === 'ENABLED')
                .map((warehouse) => ({ value: warehouse.code, label: codeNameText(warehouse.code, warehouse.name) }))}
            />
          </FormField>
          <FormField label={t('waveRule.form.priority')} required hint={t('waveRule.form.priorityHint')}>
            <Input
              type="number"
              min={1}
              max={999}
              value={Number.isNaN(form.priority) ? '' : form.priority}
              onChange={(e) => setForm({ ...form, priority: e.target.value === '' ? NaN : Number(e.target.value) })}
            />
          </FormField>
          <FormField label={t('waveRule.form.waveSize')} required hint={t('waveRule.form.waveSizeHint')}>
            <Input
              type="number"
              min={1}
              max={999}
              value={Number.isNaN(form.waveSize) ? '' : form.waveSize}
              onChange={(e) => setForm({ ...form, waveSize: e.target.value === '' ? NaN : Number(e.target.value) })}
            />
          </FormField>
          <FormField label={t('waveRule.form.allowTail')} span="full" hint={t('waveRule.form.allowTailHint')}>
            <label className="flex h-8 cursor-pointer items-center gap-2 text-sm">
              <Checkbox
                checked={form.allowTail}
                onCheckedChange={(next) => setForm({ ...form, allowTail: next === true })}
              />
              {t('waveRule.form.allowTail')}
            </label>
          </FormField>
          <FormField label={t('waveRule.form.description')} span="full">
            <Textarea
              rows={2}
              maxLength={300}
              value={form.description ?? ''}
              placeholder={t('waveRule.form.descriptionPlaceholder')}
              onChange={(e) => setForm({ ...form, description: e.target.value })}
            />
          </FormField>
        </FormGrid>
      </Section>

      <Section
        title={t('waveRule.form.conditionsTitle')}
        extra={<TagLabel tone="blue">{t('waveRule.form.allMatch')}</TagLabel>}
      >
        <p className="text-xs text-muted-foreground">{t('waveRule.form.conditionsHint')}</p>
        <div className="grid gap-4 lg:grid-cols-[240px_minmax(0,1fr)]">
          <div className="flex flex-col gap-3 lg:border-r lg:pr-4">
            <span className="text-sm font-medium">{t('waveRule.form.conditionsAvailable')}</span>
            {WAVE_CONDITION_GROUPS.map((group) => (
              <div key={group.key} className="flex flex-col gap-0.5">
                <span className="text-xs text-muted-foreground">{t(`waveRule.conditionGroups.${group.key}`)}</span>
                {group.fields.map((field) => (
                  <label
                    key={field}
                    className="flex cursor-pointer items-center gap-2 rounded px-2 py-1.5 text-sm hover:bg-muted"
                  >
                    <Checkbox
                      checked={isConditionOn(form.conditions, field)}
                      onCheckedChange={(next) => toggleCondition(field, next === true)}
                    />
                    {t(`waveRule.fields.${field}`)}
                  </label>
                ))}
              </div>
            ))}
          </div>
          <div className="flex min-w-0 flex-col gap-2">
            <span className="text-sm font-medium">{t('waveRule.form.conditionsSelected')}</span>
            {selectedConditions.length === 0 ? (
              <p className="rounded-lg border border-dashed px-4 py-6 text-center text-sm text-muted-foreground">
                {t('waveRule.form.conditionsEmpty')}
              </p>
            ) : (
              selectedConditions.map((field) => (
                <div key={field} className="flex items-center gap-3 rounded-lg border px-3 py-2">
                  <span className="w-28 shrink-0 text-sm font-medium">{t(`waveRule.fields.${field}`)}</span>
                  <div className="min-w-0 flex-1">{valueControl(field)}</div>
                  <Button variant="ghost" size="icon" className="size-7" onClick={() => toggleCondition(field, false)}>
                    <X className="size-4" />
                  </Button>
                </div>
              ))
            )}
          </div>
        </div>
      </Section>

      <Section
        title={t('waveRule.form.groupsTitle')}
        extra={<TagLabel tone="cyan">{t('waveRule.form.allSame')}</TagLabel>}
      >
        <p className="text-xs text-muted-foreground">{t('waveRule.form.groupsHint')}</p>
        <div className="grid gap-4 lg:grid-cols-[240px_minmax(0,1fr)]">
          <div className="flex flex-col gap-0.5 lg:border-r lg:pr-4">
            <span className="mb-2 text-sm font-medium">{t('waveRule.form.groupsAvailable')}</span>
            {WAVE_GROUP_FIELDS.map((field) => (
              <label
                key={field}
                className="flex cursor-pointer items-center gap-2 rounded px-2 py-1.5 text-sm hover:bg-muted"
              >
                <Checkbox
                  checked={form.groupBy.includes(field)}
                  onCheckedChange={(next) => toggleGroup(field, next === true)}
                />
                <span className="flex min-w-0 flex-col">
                  <span>{t(`waveRule.fields.${field}`)}</span>
                  <span className="text-xs text-muted-foreground">{t(`waveRule.groupNotes.${field}`)}</span>
                </span>
              </label>
            ))}
          </div>
          <div className="flex min-w-0 flex-col gap-2">
            <span className="text-sm font-medium">{t('waveRule.form.groupsSelected')}</span>
            {form.groupBy.length === 0 ? (
              <p className="rounded-lg border border-dashed px-4 py-6 text-center text-sm text-muted-foreground">
                {t('waveRule.form.groupsEmpty')}
              </p>
            ) : (
              form.groupBy.map((field, index) => (
                <div key={field} className="flex items-center gap-3 rounded-lg border px-3 py-2">
                  <span className="flex size-6 shrink-0 items-center justify-center rounded-full bg-muted text-xs tabular-nums">
                    {index + 1}
                  </span>
                  <span className="w-28 shrink-0 text-sm font-medium">{t(`waveRule.fields.${field}`)}</span>
                  <span className="min-w-0 flex-1 text-sm text-muted-foreground">
                    {t('waveRule.form.groupRow', { field: t(`waveRule.fields.${field}`) })}
                  </span>
                  <Button variant="ghost" size="icon" className="size-7" onClick={() => toggleGroup(field, false)}>
                    <X className="size-4" />
                  </Button>
                </div>
              ))
            )}
            <p className="rounded-lg bg-muted/40 px-3 py-2 text-xs leading-5 text-muted-foreground">
              {t('waveRule.form.groupExample')}
            </p>
          </div>
        </div>
      </Section>

      <div className="grid gap-4 xl:grid-cols-2">
        <Section title={t('waveRule.form.scheduleTitle')}>
          <label className="flex cursor-pointer items-center gap-2 text-sm">
            <Checkbox
              checked={s.enabled}
              onCheckedChange={(next) => setForm({ ...form, schedule: { ...s, enabled: next === true } })}
            />
            {t('waveRule.form.scheduleEnabled')}
          </label>
          <div className={cn('flex flex-col gap-3', !s.enabled && 'pointer-events-none opacity-50')}>
            <FormField label={t('waveRule.form.window')}>
              <div className="flex items-center gap-2">
                <Input
                  type="time"
                  className="w-32"
                  disabled={!s.enabled}
                  value={s.start}
                  onChange={(e) => setForm({ ...form, schedule: { ...s, start: e.target.value } })}
                />
                <span className="text-muted-foreground">–</span>
                <Input
                  type="time"
                  className="w-32"
                  disabled={!s.enabled}
                  value={s.end}
                  onChange={(e) => setForm({ ...form, schedule: { ...s, end: e.target.value } })}
                />
              </div>
            </FormField>
            <FormField label={t('waveRule.form.frequency')}>
              <RadioGroup
                value={s.frequency}
                disabled={!s.enabled}
                onValueChange={(value) =>
                  setForm({ ...form, schedule: { ...s, frequency: value as typeof s.frequency } })
                }
                className="gap-2"
              >
                <label className="flex items-center gap-2 text-sm">
                  <RadioGroupItem value="INTERVAL" />
                  {t('waveRule.form.interval')}
                  <Input
                    type="number"
                    min={5}
                    className="ml-2 h-7 w-20"
                    disabled={!s.enabled || s.frequency !== 'INTERVAL'}
                    value={s.intervalMinutes}
                    onChange={(e) => setForm({ ...form, schedule: { ...s, intervalMinutes: Number(e.target.value) } })}
                  />
                  <span className="text-muted-foreground">{t('waveRule.form.intervalUnit')}</span>
                </label>
                <label className="flex items-center gap-2 text-sm">
                  <RadioGroupItem value="HOURLY" />
                  {t('waveRule.form.hourly')}
                  <span className="ml-2 text-muted-foreground">{t('waveRule.form.hourlyPrefix')}</span>
                  <Input
                    type="number"
                    min={0}
                    max={59}
                    className="h-7 w-20"
                    disabled={!s.enabled || s.frequency !== 'HOURLY'}
                    value={s.hourlyMinute}
                    onChange={(e) => setForm({ ...form, schedule: { ...s, hourlyMinute: Number(e.target.value) } })}
                  />
                  <span className="text-muted-foreground">{t('waveRule.form.hourlySuffix')}</span>
                </label>
              </RadioGroup>
            </FormField>
          </div>
          <p className="text-xs text-muted-foreground">{t('waveRule.form.scheduleHint')}</p>
        </Section>

        <Section title={t('waveRule.form.howTitle')}>
          <ol className="flex flex-col gap-2 border-l-2 border-primary/40 pl-4 text-sm text-muted-foreground">
            {(['how1', 'how2', 'how3', 'how4'] as const).map((key, index) => (
              <li key={key}>
                <span className="mr-1 font-medium text-foreground">{index + 1}.</span>
                {t(`waveRule.form.${key}`)}
              </li>
            ))}
          </ol>
        </Section>
      </div>

      {testing && (
        <WaveRuleTestSheet
          open
          draft
          rule={form}
          warehouseCode={form.warehouseCode}
          onClose={() => setTesting(false)}
        />
      )}
    </PageContainer>
  )
}

function MultiSelect<T extends string>({
  value,
  options,
  onChange,
  placeholder,
}: {
  value: T[]
  options: { value: T; label: string }[]
  onChange: (value: T[]) => void
  placeholder: string
}) {
  const [open, setOpen] = useState(false)
  const label = value.map((item) => options.find((option) => option.value === item)?.label ?? item).join('、')
  return (
    <Popover open={open} onOpenChange={setOpen}>
      <PopoverTrigger asChild>
        <Button type="button" variant="outline" className="w-full justify-start truncate font-normal" title={label}>
          <span className={cn('truncate', !value.length && 'text-muted-foreground')}>{label || placeholder}</span>
        </Button>
      </PopoverTrigger>
      <PopoverContent align="start" className="w-80 p-2">
        <div className="max-h-64 space-y-1 overflow-y-auto">
          {options.map((option) => (
            <label
              key={option.value}
              className="flex cursor-pointer items-center gap-2 rounded px-2 py-1.5 text-sm hover:bg-muted"
            >
              <Checkbox
                checked={value.includes(option.value)}
                onCheckedChange={(next) =>
                  onChange(next === true ? [...value, option.value] : value.filter((item) => item !== option.value))
                }
              />
              <span className="truncate">{option.label}</span>
            </label>
          ))}
        </div>
      </PopoverContent>
    </Popover>
  )
}
