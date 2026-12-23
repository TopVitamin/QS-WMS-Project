import { useMemo } from 'react'
import { useTranslation } from 'react-i18next'
import { useDb } from '@/mock/db'
import type { AllocationRule, AllocationRuleInput } from '@/types/allocation-rule'

type RuleLike = Pick<AllocationRule, 'customerIds' | 'batch' | 'location'>

/** 出库分配规则列表/测试共用的文案拼装，避免页面里各写一套策略名称 */
export function useAllocationRuleLabels() {
  const { t } = useTranslation()
  const customerMasters = useDb((s) => s.customerMasters)
  const customerCode = useMemo(
    () => new Map(customerMasters.map((customer) => [customer.id, customer.code])),
    [customerMasters],
  )

  const ownerText = (rule: RuleLike) => {
    if (!rule.customerIds?.length) return t('allocationRule.values.allOwners')
    return rule.customerIds.map((id) => customerCode.get(id) ?? id).join(t('common.listSeparator'))
  }

  const batchText = (rule: RuleLike) =>
    [
      t(`allocationRule.batchStrategies.${rule.batch.defaultStrategy}`),
      t(`allocationRule.policies.${rule.batch.specifiedPolicy}`),
      rule.batch.allowNearExpiry ? t('allocationRule.values.nearAllowed') : t('allocationRule.values.nearBlocked'),
    ].join(' · ')

  const locationText = (rule: RuleLike) =>
    [
      rule.location.allowedTypes.map((type) => t(`allocationRule.locationTypes.${type}`)).join(' + '),
      rule.location.strategies.map((strategy) => t(`allocationRule.locationStrategies.${strategy}`)).join(' → ') ||
        t('allocationRule.values.routeLast'),
      rule.location.packageMatch ? t('allocationRule.fields.packageMatch') : '',
      t('allocationRule.values.routeLast'),
    ]
      .filter(Boolean)
      .join(' · ')

  return { ownerText, batchText, locationText }
}

export type AllocationRuleDraft = AllocationRuleInput
