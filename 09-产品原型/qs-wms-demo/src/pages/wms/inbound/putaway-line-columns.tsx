import { useMemo } from 'react'
import { useTranslation } from 'react-i18next'
import { createDataColumns } from '@/components/biz/data-table'
import { BizCode, Empty, Num } from '@/components/biz/display'
import { ProductCell } from '@/components/biz/product-cell'
import { useLookups } from '@/mock/db'
import type { PutawayActualLine, PutawayOrder, PutawayPlanLine } from '@/types/inbound'

/** 应上架明细：商品成组展示，批次同时给出 WMS批次号与产品批号 */
export function usePutawayPlanColumns(customerId: string) {
  const { t } = useTranslation()
  const { sku } = useLookups()
  return useMemo(() => {
    const col = createDataColumns<PutawayPlanLine>()
    return col.columns([
      col.accessor('skuCode', {
        header: t('common.product'),
        cell: ({ getValue }) => (
          <ProductCell
            code={getValue()}
            barcode={sku(getValue(), customerId)?.barcode}
            name={sku(getValue(), customerId)?.name}
          />
        ),
      }),
      col.accessor('wmsBatchNo', {
        header: t('putaway.wmsBatchNo'),
        cell: ({ getValue }) => (getValue() ? <BizCode>{getValue()}</BizCode> : <Empty />),
      }),
      col.accessor('batchNo', {
        header: t('putaway.batchNo'),
        cell: ({ getValue }) => getValue() || <Empty />,
      }),
      col.accessor('productionDate', {
        header: t('putaway.productionDate'),
        cell: ({ getValue }) => getValue() || <Empty />,
      }),
      col.accessor('expiryDate', {
        header: t('putaway.expiryDate'),
        cell: ({ getValue }) => getValue() || <Empty />,
      }),
      col.accessor('planQty', {
        header: t('putaway.planQty'),
        meta: { align: 'right' },
        cell: ({ getValue }) => <Num value={getValue()} />,
      }),
      col.accessor('suggestedLocationCode', {
        header: t('putaway.recommendedLocation'),
        cell: ({ getValue }) => (getValue() ? <BizCode>{getValue()}</BizCode> : <Empty />),
      }),
      col.display({
        id: 'matchedRule',
        header: t('putaway.matchedRule'),
        cell: ({ row }) => {
          const line = row.original
          if (!line.matchedRuleCode) return <Empty />
          return (
            <span className="whitespace-nowrap text-xs text-muted-foreground">
              {line.matchedRuleCode} · {line.matchedRuleLineId}
            </span>
          )
        },
      }),
    ])
  }, [customerId, sku, t])
}

/**
 * 实际上架明细：商品、已上架数量、实际上架库位在前，批次追溯信息在后。
 * 上架不采集序列号，明细表不再展示 SN。
 */
export function usePutawayActualColumns(order: PutawayOrder) {
  const { t } = useTranslation()
  const { sku } = useLookups()
  return useMemo(() => {
    const planOf = (line: PutawayActualLine) => order.planLines.find((p) => p.lineNo === line.planLineNo)
    const col = createDataColumns<PutawayActualLine>()
    return col.columns([
      col.accessor('skuCode', {
        header: t('common.product'),
        cell: ({ getValue }) => (
          <ProductCell
            code={getValue()}
            barcode={sku(getValue(), order.customerId)?.barcode}
            name={sku(getValue(), order.customerId)?.name}
          />
        ),
      }),
      col.accessor('qty', {
        header: t('putaway.putawayQty'),
        meta: { align: 'right' },
        cell: ({ getValue }) => <Num value={getValue()} />,
      }),
      col.accessor('locationCode', {
        header: t('putaway.actualLocation'),
        cell: ({ getValue }) => <BizCode>{getValue()}</BizCode>,
      }),
      col.accessor((line) => planOf(line)?.wmsBatchNo, {
        id: 'wmsBatchNo',
        header: t('putaway.wmsBatchNo'),
        cell: ({ getValue }) => (getValue() ? <BizCode>{getValue()}</BizCode> : <Empty />),
      }),
      col.accessor((line) => planOf(line)?.batchNo, {
        id: 'batchNo',
        header: t('putaway.batchNo'),
        cell: ({ getValue }) => getValue() || <Empty />,
      }),
      col.accessor((line) => planOf(line)?.productionDate, {
        id: 'productionDate',
        header: t('putaway.productionDate'),
        cell: ({ getValue }) => getValue() || <Empty />,
      }),
      col.accessor((line) => planOf(line)?.expiryDate, {
        id: 'expiryDate',
        header: t('putaway.expiryDate'),
        cell: ({ getValue }) => getValue() || <Empty />,
      }),
    ])
  }, [order.customerId, order.planLines, sku, t])
}
