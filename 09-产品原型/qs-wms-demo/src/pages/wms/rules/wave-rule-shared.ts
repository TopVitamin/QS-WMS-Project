import { useCallback } from 'react'
import { useTranslation } from 'react-i18next'
import type { WaveGroupPart } from '@/lib/wave-rule'
import { EMPTY_TEXT } from '@/lib/typography'
import { useDb } from '@/mock/db'
import type { WaveConditionField, WaveGroupField, WaveRuleConditions, WaveRuleSchedule } from '@/types/wave-rule'

/** 条件字段 ↔ conditions 上的键 */
export const CONDITION_KEY = {
  customer: 'customerIds',
  outboundType: 'outboundTypes',
  channel: 'channelCodes',
  composition: 'compositions',
  sku: 'skuCodes',
  totalQty: 'totalQty',
  zone: 'zones',
} as const satisfies Record<WaveConditionField, keyof WaveRuleConditions>

export const isConditionOn = (conditions: WaveRuleConditions, field: WaveConditionField) =>
  conditions[CONDITION_KEY[field]] !== undefined

/** 规则列表、编辑页和测试抽屉共用的取值文案 */
export function useWaveRuleLabels() {
  const { t } = useTranslation()
  const customerMasters = useDb((s) => s.customerMasters)
  const channelMasters = useDb((s) => s.channelMasters)

  const customerText = useCallback(
    (id: string) => customerMasters.find((row) => row.id === id)?.code ?? id,
    [customerMasters],
  )
  const channelText = useCallback(
    (code: string) => channelMasters.find((row) => row.code === code)?.name ?? (code || EMPTY_TEXT),
    [channelMasters],
  )

  const valueText = useCallback(
    (field: WaveGroupField | 'sku', value: string) => {
      if (field === 'customer') return customerText(value)
      if (field === 'outboundType') return t(`outbound.type.${value}`)
      if (field === 'channel') return channelText(value)
      if (field === 'composition') return t(`outbound.composition.${value}`)
      if (field === 'zone') return t(`waveRule.zones.${value}`)
      return value
    },
    [channelText, customerText, t],
  )

  /** 每个已选条件一行：「物流渠道：DHL Express」 */
  const conditionLines = useCallback(
    (conditions: WaveRuleConditions) => {
      const lines: { field: WaveConditionField; text: string }[] = []
      const list = (field: WaveConditionField, values: string[] | undefined) => {
        if (!values) return
        const mapField = field === 'sku' ? 'sku' : (field as WaveGroupField)
        lines.push({ field, text: values.map((value) => valueText(mapField, value)).join('、') })
      }
      list('customer', conditions.customerIds)
      list('outboundType', conditions.outboundTypes)
      list('channel', conditions.channelCodes)
      list('composition', conditions.compositions)
      list('sku', conditions.skuCodes)
      if (conditions.totalQty) {
        const { min, max } = conditions.totalQty
        lines.push({
          field: 'totalQty',
          text:
            min !== undefined && max !== undefined
              ? t('waveRule.values.qtyRange', { min, max })
              : min !== undefined
                ? t('waveRule.values.qtyMin', { min })
                : t('waveRule.values.qtyMax', { max }),
        })
      }
      list('zone', conditions.zones)
      return lines
    },
    [t, valueText],
  )

  const groupPartsText = useCallback(
    (parts: WaveGroupPart[]) =>
      parts.length ? parts.map((part) => valueText(part.field, part.value)).join(' / ') : t('waveRule.values.noGroup'),
    [t, valueText],
  )

  const groupByText = useCallback(
    (fields: WaveGroupField[]) =>
      fields.length ? fields.map((field) => t(`waveRule.fields.${field}`)).join(' + ') : t('waveRule.values.noGroup'),
    [t],
  )

  const scheduleText = useCallback(
    (schedule: WaveRuleSchedule) => {
      if (!schedule.enabled) return t('waveRule.values.manual')
      return schedule.frequency === 'INTERVAL'
        ? t('waveRule.values.interval', { start: schedule.start, end: schedule.end, count: schedule.intervalMinutes })
        : t('waveRule.values.hourly', { start: schedule.start, end: schedule.end, count: schedule.hourlyMinute })
    },
    [t],
  )

  return { customerText, channelText, valueText, conditionLines, groupPartsText, groupByText, scheduleText }
}
