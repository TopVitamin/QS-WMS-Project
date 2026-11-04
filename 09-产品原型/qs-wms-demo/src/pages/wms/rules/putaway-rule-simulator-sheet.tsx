import { useMemo, useState } from 'react'
import { useTranslation } from 'react-i18next'
import type { TFunction } from 'i18next'
import { toast } from 'sonner'
import { BizCode, Empty, Num } from '@/components/biz/display'
import { FormField, FormGrid } from '@/components/biz/form-field'
import { OptionSelect } from '@/components/biz/option-select'
import { DetailSheet } from '@/components/biz/detail-sheet'
import { Section } from '@/components/biz/page-container'
import { TagLabel } from '@/components/biz/status-badge'
import { Button } from '@/components/ui/button'
import { Input } from '@/components/ui/input'
import type { StatusTone } from '@/config/status'
import {
  describePutawayLocation,
  evaluatePutawayRule,
  putawayContainerTypeOf,
  putawayDocTypeOfOrder,
  recommendLocationsForPutawayPlanLines,
  resolvePutawayRule,
  type PutawayRuleEngineContext,
} from '@/lib/putaway-rule-engine'
import { listOpenPutawayOrders } from '@/lib/putaway'
import { codeNameText } from '@/lib/typography'
import { useDb, useLookups } from '@/mock/db'
import type { PutawayPlanLine } from '@/types/inbound'
import type {
  PutawayDocType,
  PutawayFilterContainerType,
  PutawayLineRecommendation,
  PutawayRuleLineTrace,
  PutawaySimulationInput,
  PutawaySimulationResult,
} from '@/types/putaway-rule'
import type { QualityType } from '@/types/wms'
import { methodShortLabel, PUTAWAY_CONTAINER_TYPES, PUTAWAY_DOC_TYPES, PUTAWAY_QUALITIES } from './putaway-rule-shared'

interface PutawayRuleSimulatorSheetProps {
  open: boolean
  onClose: () => void
  defaultWarehouseCode: string
  /** 详情页/列表行指定规则时做沙盘推演，允许停用规则 */
  ruleCode?: string
}

interface OrderSimulationRow {
  line: PutawayPlanLine
  result: PutawayLineRecommendation
}

export function PutawayRuleSimulatorSheet({
  open,
  onClose,
  defaultWarehouseCode,
  ruleCode,
}: PutawayRuleSimulatorSheetProps) {
  const { t } = useTranslation()
  const rules = useDb((s) => s.putawayRules)
  const warehouseMasters = useDb((s) => s.warehouseMasters)
  const customerMasters = useDb((s) => s.customerMasters)
  const skuMasters = useDb((s) => s.skuMasters)
  const locations = useDb((s) => s.locations)
  const locationMasters = useDb((s) => s.locationMasters)
  const zoneMasters = useDb((s) => s.zoneMasters)
  const inventory = useDb((s) => s.inventory)
  const putawayOrders = useDb((s) => s.putawayOrders)
  const containers = useDb((s) => s.containers)
  const inbounds = useDb((s) => s.inbounds)
  const inventoryCounts = useDb((s) => s.inventoryCounts)
  const { customerName } = useLookups()

  const forcedRule = ruleCode ? rules.find((rule) => rule.code === ruleCode) : undefined
  const warehouses = useMemo(
    () => warehouseMasters.filter((warehouse) => warehouse.status === 'ENABLED'),
    [warehouseMasters],
  )
  const customers = useMemo(
    () => customerMasters.filter((customer) => customer.status === 'ENABLED'),
    [customerMasters],
  )

  const [mode, setMode] = useState<'custom' | 'order'>('custom')
  const [warehouseCode, setWarehouseCode] = useState(defaultWarehouseCode)
  const [customerId, setCustomerId] = useState('')
  const [docType, setDocType] = useState<PutawayDocType>('NORMAL_INBOUND')
  const [qualityType, setQualityType] = useState<QualityType>('GOOD')
  const [skuCode, setSkuCode] = useState('')
  const [batchNo, setBatchNo] = useState('')
  const [containerType, setContainerType] = useState<Exclude<PutawayFilterContainerType, 'ALL'>>('CARTON')
  const [orderNo, setOrderNo] = useState('')
  const [customResult, setCustomResult] = useState<PutawaySimulationResult>()
  const [orderRows, setOrderRows] = useState<OrderSimulationRow[]>()

  const engineContext: PutawayRuleEngineContext = useMemo(
    () => ({
      putawayRules: rules,
      locations,
      locationMasters,
      zoneMasters,
      inventory,
      putawayOrders,
      containers,
      skuMasters,
      inbounds,
      inventoryCounts,
    }),
    [
      containers,
      inbounds,
      inventory,
      inventoryCounts,
      locationMasters,
      locations,
      putawayOrders,
      rules,
      skuMasters,
      zoneMasters,
    ],
  )

  const skuOptions = useMemo(
    () =>
      skuMasters
        .filter((sku) => sku.customerId === customerId && sku.status === 'ENABLED')
        .map((sku) => ({
          value: sku.code,
          label: `${codeNameText(sku.code, sku.name)} · ${t(`putawayRule.productForm.${sku.productForm}`)}`,
        })),
    [customerId, skuMasters, t],
  )

  const openOrders = useMemo(() => listOpenPutawayOrders(putawayOrders, warehouseCode), [putawayOrders, warehouseCode])
  const selectedOrder = openOrders.find((order) => order.putawayNo === orderNo)

  const changeMode = (next: 'custom' | 'order') => {
    setMode(next)
    setCustomResult(undefined)
    setOrderRows(undefined)
  }

  const runCustom = () => {
    if (!customerId || !skuCode) {
      toast.error(t('putawayRule.simulator.runHint'))
      return
    }
    const input: PutawaySimulationInput = {
      warehouseCode,
      customerId,
      docType,
      qualityType,
      skuCode,
      batchNo: batchNo.trim() || undefined,
      containerType,
    }
    const rule = ruleCode ? forcedRule : resolvePutawayRule(input, rules).rule
    setCustomResult(
      evaluatePutawayRule(rule, input, engineContext, {
        allowDisabledRule: Boolean(forcedRule),
        forcedRule: Boolean(forcedRule),
      }),
    )
  }

  const runOrder = () => {
    if (!selectedOrder) {
      toast.error(t('putawayRule.simulator.orderMode.orderPlaceholder'))
      return
    }
    const results = recommendLocationsForPutawayPlanLines(
      {
        warehouseCode: selectedOrder.warehouseCode,
        customerId: selectedOrder.customerId,
        docType: putawayDocTypeOfOrder(selectedOrder, inbounds),
        containerType: putawayContainerTypeOf(selectedOrder, containers),
        ruleCode,
        lines: selectedOrder.planLines.map((line) => ({
          lineKey: String(line.lineNo),
          skuCode: line.skuCode,
          qualityType: selectedOrder.qualityType,
          batchNo: line.batchNo,
        })),
      },
      engineContext,
    )
    const byKey = new Map(results.map((result) => [result.lineKey, result]))
    setOrderRows(
      selectedOrder.planLines.map((line) => ({
        line,
        result:
          byKey.get(String(line.lineNo)) ??
          ({ lineKey: String(line.lineNo), matchType: 'NONE', traces: [] } satisfies PutawayLineRecommendation),
      })),
    )
  }

  const location = customResult?.recommendedLocationCode
    ? describePutawayLocation(customResult.recommendedLocationCode, warehouseCode, engineContext)
    : undefined
  const warehouseName = warehouses.find((warehouse) => warehouse.code === warehouseCode)?.name

  return (
    <DetailSheet
      open={open}
      onClose={onClose}
      title={t('putawayRule.simulator.title')}
      description={
        forcedRule
          ? `${warehouseName ?? warehouseCode} · ${forcedRule.code} · ${forcedRule.name}`
          : `${warehouseName ?? warehouseCode} · ${t('putawayRule.simulator.subtitle')}`
      }
    >
      <Section title={t('putawayRule.simulator.input')}>
        <div className="flex flex-wrap gap-2">
          <Button variant={mode === 'custom' ? 'default' : 'outline'} size="sm" onClick={() => changeMode('custom')}>
            {t('putawayRule.simulator.mode.custom')}
          </Button>
          <Button variant={mode === 'order' ? 'default' : 'outline'} size="sm" onClick={() => changeMode('order')}>
            {t('putawayRule.simulator.mode.order')}
          </Button>
        </div>

        {forcedRule?.status === 'DISABLED' && (
          <p className="rounded-md bg-muted px-3 py-2 text-xs text-muted-foreground">
            {t('putawayRule.simulator.disabledRule')}
          </p>
        )}

        {mode === 'custom' ? (
          <>
            <FormGrid columns={4}>
              <FormField label={t('putawayRule.simulator.warehouse')}>
                <OptionSelect
                  value={warehouseCode}
                  onValueChange={(value) => {
                    setWarehouseCode(value)
                    setOrderNo('')
                    setCustomResult(undefined)
                  }}
                  options={warehouses.map((warehouse) => ({
                    value: warehouse.code,
                    label: codeNameText(warehouse.code, warehouse.name),
                  }))}
                />
              </FormField>
              <FormField label={t('putawayRule.simulator.customer')} required>
                <OptionSelect
                  value={customerId || ''}
                  onValueChange={(value) => {
                    setCustomerId(value)
                    setSkuCode('')
                    setCustomResult(undefined)
                  }}
                  placeholder={t('putawayRule.simulator.customerPlaceholder')}
                  options={customers.map((customer) => ({
                    value: customer.id,
                    label: codeNameText(customer.code, customer.name),
                  }))}
                />
              </FormField>
              <FormField label={t('putawayRule.simulator.docType')}>
                <OptionSelect
                  value={docType}
                  onValueChange={(value) => setDocType(value as PutawayDocType)}
                  options={PUTAWAY_DOC_TYPES.map((value) => ({
                    value,
                    label: t(`putawayRule.docType.${value}`),
                  }))}
                />
              </FormField>
              <FormField label={t('putawayRule.simulator.quality')}>
                <OptionSelect
                  value={qualityType}
                  onValueChange={(value) => setQualityType(value as QualityType)}
                  options={PUTAWAY_QUALITIES.map((value) => ({
                    value,
                    label: t(`putawayRule.quality.${value}`),
                  }))}
                />
              </FormField>
              <FormField label={t('putawayRule.simulator.sku')} required span={2}>
                <OptionSelect
                  value={skuCode}
                  onValueChange={(value) => {
                    setSkuCode(value)
                    setCustomResult(undefined)
                  }}
                  placeholder={t('putawayRule.simulator.skuPlaceholder')}
                  options={skuOptions}
                />
              </FormField>
              <FormField label={t('putawayRule.simulator.batchNo')}>
                <Input
                  value={batchNo}
                  placeholder={t('putawayRule.simulator.batchPlaceholder')}
                  onChange={(e) => setBatchNo(e.target.value)}
                />
              </FormField>
              <FormField label={t('putawayRule.simulator.containerType')}>
                <OptionSelect
                  value={containerType}
                  onValueChange={(value) => setContainerType(value as Exclude<PutawayFilterContainerType, 'ALL'>)}
                  options={PUTAWAY_CONTAINER_TYPES.map((value) => ({
                    value,
                    label: t(`putawayRule.containerType.${value}`),
                  }))}
                />
              </FormField>
            </FormGrid>
            {skuOptions.length === 0 && customerId && (
              <p className="text-xs text-muted-foreground">{t('putawayRule.simulator.noSku')}</p>
            )}
            <div className="flex items-center gap-3">
              <Button onClick={runCustom} disabled={!customerId || !skuCode}>
                {t('putawayRule.simulator.run')}
              </Button>
              <span className="text-xs text-muted-foreground">{t('putawayRule.simulator.runHint')}</span>
            </div>
          </>
        ) : (
          <>
            <FormGrid columns={2}>
              <FormField label={t('putawayRule.simulator.orderMode.order')} required>
                <OptionSelect
                  value={orderNo || ''}
                  onValueChange={(value) => {
                    setOrderNo(value)
                    setOrderRows(undefined)
                  }}
                  placeholder={t('putawayRule.simulator.orderMode.orderPlaceholder')}
                  options={openOrders.map((order) => ({
                    value: order.putawayNo,
                    label: `${order.putawayNo} · ${customerName(order.customerId)} · ${
                      order.containerNo ?? t('putaway.noContainer')
                    } · ${t(`putawayRule.quality.${order.qualityType}`)} · ${order.planLines.reduce(
                      (sum, line) => sum + line.planQty,
                      0,
                    )}`,
                  }))}
                />
              </FormField>
              <div className="flex items-end">
                <Button onClick={runOrder} disabled={!selectedOrder}>
                  {t('putawayRule.simulator.run')}
                </Button>
              </div>
            </FormGrid>
            {openOrders.length === 0 && (
              <p className="text-xs text-muted-foreground">{t('putawayRule.simulator.orderMode.noOrders')}</p>
            )}
            {selectedOrder && (
              <p className="text-xs text-muted-foreground">
                {t('putawayRule.simulator.orderMode.orderMeta', {
                  customer: customerName(selectedOrder.customerId),
                  container: selectedOrder.containerNo ?? t('putaway.noContainer'),
                  qty: selectedOrder.planLines.reduce((sum, line) => sum + line.planQty, 0),
                })}
              </p>
            )}
            <p className="text-xs text-muted-foreground">{t('putawayRule.simulator.orderMode.compareHint')}</p>
          </>
        )}
      </Section>

      {mode === 'custom' && customResult && (
        <>
          <Section title={t('putawayRule.simulator.step1')}>
            {customResult.rule ? (
              <div className="flex flex-wrap items-center gap-2 text-sm">
                <BizCode>{customResult.rule.code}</BizCode>
                <span>{customResult.rule.name}</span>
                <TagLabel
                  tone={
                    customResult.matchType === 'CUSTOMER'
                      ? 'blue'
                      : customResult.matchType === 'WAREHOUSE_DEFAULT'
                        ? 'cyan'
                        : 'gray'
                  }
                >
                  {t(
                    customResult.matchType === 'CUSTOMER'
                      ? 'putawayRule.simulator.match.customer'
                      : customResult.matchType === 'WAREHOUSE_DEFAULT'
                        ? 'putawayRule.simulator.match.warehouseDefault'
                        : 'putawayRule.simulator.match.none',
                  )}
                </TagLabel>
                {forcedRule && <TagLabel tone="purple">{t('putawayRule.simulator.match.forced')}</TagLabel>}
              </div>
            ) : (
              <p className="text-sm text-muted-foreground">{t('putawayRule.simulator.noRule')}</p>
            )}
          </Section>

          <Section title={t('putawayRule.simulator.step2')}>
            {customResult.traces.length === 0 ? (
              <p className="text-sm text-muted-foreground">{t('putawayRule.simulator.noRule')}</p>
            ) : (
              <div className="overflow-x-auto">
                <table className="w-full text-sm">
                  <thead>
                    <tr className="border-b text-left text-xs text-muted-foreground">
                      <th className="py-2 pr-3 font-normal">{t('putawayRule.simulator.trace.line')}</th>
                      <th className="py-2 pr-3 font-normal">{t('putawayRule.simulator.trace.priority')}</th>
                      <th className="py-2 pr-3 font-normal">{t('putawayRule.simulator.trace.method')}</th>
                      <th className="py-2 pr-3 font-normal">{t('putawayRule.simulator.trace.filters')}</th>
                      <th className="py-2 pr-3 font-normal">{t('putawayRule.simulator.trace.detail')}</th>
                      <th className="py-2 font-normal">{t('putawayRule.simulator.trace.outcome')}</th>
                    </tr>
                  </thead>
                  <tbody>
                    {customResult.traces.map((trace) => (
                      <tr key={trace.lineId} className="border-b last:border-0">
                        <td className="py-2 pr-3">
                          <BizCode>{trace.lineId}</BizCode>
                        </td>
                        <td className="py-2 pr-3 tabular-nums">{trace.priority}</td>
                        <td className="py-2 pr-3 whitespace-nowrap">{methodShortLabel(t, trace.method)}</td>
                        <td className="py-2 pr-3 text-xs text-muted-foreground">
                          {trace.result === 'FILTER_MISMATCH' ? (
                            t('putawayRule.simulator.trace.filterFail')
                          ) : trace.result === 'NOT_EVALUATED' ? (
                            <Empty />
                          ) : (
                            t('putawayRule.simulator.trace.filterPass')
                          )}
                        </td>
                        <td className="py-2 pr-3 text-xs">{traceDetail(t, trace)}</td>
                        <td className="py-2">
                          <OutcomeBadge trace={trace} />
                        </td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>
            )}
          </Section>

          <Section title={t('putawayRule.simulator.step3')}>
            {location ? (
              <div className="space-y-2 text-sm">
                <div className="flex flex-wrap items-center gap-2">
                  <span className="text-muted-foreground">{t('putawayRule.simulator.result.location')}</span>
                  <BizCode className="text-base">{location.code}</BizCode>
                  <span className="text-muted-foreground">{t('putawayRule.simulator.result.rule')}</span>
                  <TagLabel tone="green">
                    {`${customResult.rule?.code ?? ''} · ${customResult.matchedRuleLineId ?? ''}`}
                  </TagLabel>
                </div>
                <div className="grid gap-1 text-xs text-muted-foreground sm:grid-cols-2">
                  <span>
                    {t('putawayRule.simulator.result.zone')}: {codeNameText(location.zoneCode, location.zoneName)}
                  </span>
                  <span>
                    {t('putawayRule.simulator.result.type')}:{' '}
                    {t(`putawayRule.simulator.locationType.${location.locationType}`)}
                  </span>
                  <span>
                    {t('putawayRule.simulator.result.forms')}:{' '}
                    {location.productForms.length === 0
                      ? t('putawayRule.productForm.ALL')
                      : location.productForms.map((form) => t(`putawayRule.productForm.${form}`)).join(', ')}
                  </span>
                </div>
                <div className="text-xs">
                  <div className="mb-1 text-muted-foreground">{t('putawayRule.simulator.result.inventory')}</div>
                  {location.onHand.length === 0 ? (
                    <span className="text-muted-foreground">{t('putawayRule.simulator.result.emptyInventory')}</span>
                  ) : (
                    <ul className="space-y-1">
                      {location.onHand.slice(0, 6).map((item, index) => (
                        <li key={`${item.skuCode}-${index}`} className="flex gap-2">
                          <span>{item.skuCode}</span>
                          <span className="text-muted-foreground">×</span>
                          <Num value={item.qty} />
                          {item.batchNo && <span className="text-muted-foreground">{item.batchNo}</span>}
                        </li>
                      ))}
                    </ul>
                  )}
                </div>
              </div>
            ) : (
              <p className="text-sm text-muted-foreground">{t('putawayRule.simulator.result.noRecommendation')}</p>
            )}
          </Section>
        </>
      )}

      {mode === 'order' && orderRows && (
        <Section title={t('putawayRule.simulator.step2')}>
          <div className="space-y-3">
            {orderRows.map((row) => {
              const current = row.result
              return (
                <div key={row.line.lineNo} className="rounded-lg border p-3">
                  <div className="flex flex-wrap items-center gap-2 text-sm">
                    <span className="text-muted-foreground">
                      {t('putawayRule.simulator.orderMode.lineNo')} {row.line.lineNo}
                    </span>
                    <BizCode>{row.line.skuCode}</BizCode>
                    {row.line.batchNo && <span className="text-xs text-muted-foreground">{row.line.batchNo}</span>}
                  </div>
                  <div className="mt-2 grid gap-2 text-sm sm:grid-cols-2">
                    <div>
                      <div className="text-xs text-muted-foreground">
                        {t('putawayRule.simulator.orderMode.original')}
                      </div>
                      {row.line.suggestedLocationCode ? (
                        <div className="flex flex-wrap items-center gap-2">
                          <BizCode>{row.line.suggestedLocationCode}</BizCode>
                          {row.line.matchedRuleCode && (
                            <span className="text-xs text-muted-foreground">
                              {row.line.matchedRuleCode} · {row.line.matchedRuleLineId}
                            </span>
                          )}
                        </div>
                      ) : (
                        <span className="text-xs text-muted-foreground">
                          {t('putawayRule.simulator.orderMode.originalEmpty')}
                        </span>
                      )}
                    </div>
                    <div>
                      <div className="text-xs text-muted-foreground">
                        {t('putawayRule.simulator.orderMode.current')}
                      </div>
                      {current.locationCode ? (
                        <div className="flex flex-wrap items-center gap-2">
                          <BizCode>{current.locationCode}</BizCode>
                          {current.ruleCode && (
                            <span className="text-xs text-muted-foreground">
                              {current.ruleCode} · {current.ruleLineId}
                            </span>
                          )}
                        </div>
                      ) : (
                        <span className="text-xs text-muted-foreground">
                          {t('putawayRule.simulator.orderMode.currentEmpty')}
                        </span>
                      )}
                    </div>
                  </div>
                  <ul className="mt-2 space-y-1 text-xs">
                    {current.traces.map((trace) => (
                      <li key={trace.lineId} className="flex flex-wrap items-center gap-2">
                        <BizCode>{trace.lineId}</BizCode>
                        <span className="text-muted-foreground">{methodShortLabel(t, trace.method)}</span>
                        <OutcomeBadge trace={trace} />
                        <span className="text-muted-foreground">{traceDetail(t, trace)}</span>
                      </li>
                    ))}
                  </ul>
                </div>
              )
            })}
          </div>
        </Section>
      )}
    </DetailSheet>
  )
}

function OutcomeBadge({ trace }: { trace: PutawayRuleLineTrace }) {
  const { t } = useTranslation()
  const tone: StatusTone = trace.result === 'HIT' ? 'green' : trace.result === 'NO_LOCATION' ? 'orange' : 'gray'
  return <TagLabel tone={tone}>{t(`putawayRule.simulator.outcome.${trace.result}`)}</TagLabel>
}

function traceDetail(t: TFunction, trace: PutawayRuleLineTrace): string {
  if (trace.result === 'NOT_EVALUATED') return t('putawayRule.simulator.trace.notEvaluated')
  if (trace.result === 'LINE_DISABLED') return t('putawayRule.lines.lineDisabled')
  if (trace.result === 'FILTER_MISMATCH') {
    const fields = (trace.mismatchFields ?? [])
      .map((field) => t(`putawayRule.simulator.filterFields.${field}`))
      .join(' / ')
    return t('putawayRule.simulator.reason.filterMismatch', { fields })
  }
  if (trace.result === 'HIT' && trace.locationCode) {
    return `${trace.locationCode} · ${t('putawayRule.simulator.trace.candidates', {
      count: trace.candidates.length,
    })}`
  }
  const reason = trace.reason
  if (!reason) return t('putawayRule.simulator.trace.noCandidates')
  if (reason.code === 'candidateRejected') {
    return t('putawayRule.simulator.reason.candidateRejected', {
      location: reason.locationCode ?? '',
      reason: reason.detail ? t(`putawayRule.simulator.candidate.${reason.detail}`) : '',
    })
  }
  return t(`putawayRule.simulator.reason.${reason.code}`)
}
