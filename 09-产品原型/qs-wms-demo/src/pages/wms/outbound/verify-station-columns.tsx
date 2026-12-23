import { useMemo } from 'react'
import { useTranslation } from 'react-i18next'
import { createDataColumns } from '@/components/biz/data-table'
import { Num } from '@/components/biz/display'
import { WorkbenchProductName } from '@/components/biz/workbench'
import { cn } from '@/lib/utils'

/**
 * 复核明细的展示行：按 SKU 汇总（同一 SKU 多批次/多库位的实拣归属合成一行）。
 * 已复核含当前箱已扫；待复核＝还没复核也没扫进当前箱的件数。
 */
export interface VerifySkuRow {
  skuCode: string
  /** 本货主启用条码，主条码在前 */
  barcodes: string[]
  name?: string
  verified: number
  remaining: number
}

const pickClass =
  'cursor-pointer rounded-sm text-left underline-offset-4 hover:text-primary hover:underline focus-visible:outline-2 focus-visible:outline-primary'

/**
 * 条码大字在上、SKU 小字在下；点条码或 SKU 等同把它填进商品条码框（回车即复核一件），省去手输。
 * 多个条码时主条码大字，其余小字。
 */
export function PickableProductCode({
  barcodes,
  sku,
  onPick,
}: {
  barcodes: string[]
  sku: string
  onPick?: (code: string) => void
}) {
  const { t } = useTranslation()
  const [main, ...others] = barcodes.length ? barcodes : [sku]
  const pick = (code: string) => (event: React.MouseEvent) => {
    event.stopPropagation()
    onPick?.(code)
  }
  const title = onPick ? t('outbound.ui.stationPickHint') : undefined
  return (
    <div className="flex min-w-0 flex-col gap-0.5">
      <button
        type="button"
        title={title}
        disabled={!onPick}
        className={cn('text-xl leading-tight font-semibold tabular-nums [overflow-wrap:anywhere]', onPick && pickClass)}
        onClick={pick(main)}
      >
        {main}
      </button>
      {others.length > 0 && (
        <span className="flex flex-wrap gap-x-2 text-sm text-muted-foreground tabular-nums">
          {others.map((code) => (
            <button
              key={code}
              type="button"
              title={title}
              disabled={!onPick}
              className={cn(onPick && pickClass)}
              onClick={pick(code)}
            >
              {code}
            </button>
          ))}
        </span>
      )}
      {barcodes.length > 0 && (
        <button
          type="button"
          title={title}
          disabled={!onPick}
          className={cn('text-base leading-snug text-muted-foreground tabular-nums', onPick && pickClass)}
          onClick={pick(sku)}
        >
          {sku}
        </button>
      )}
    </div>
  )
}

/** 按单复核明细表：条码大字在前、SKU 小字、名称单列；数量只留已复核、待复核 */
export function useVerifyRowColumns(onPick?: (code: string) => void) {
  const { t } = useTranslation()
  return useMemo(() => {
    const col = createDataColumns<VerifySkuRow>()
    return col.columns([
      col.accessor('skuCode', {
        header: t('outbound.ui.stationBarcodeSku'),
        enableHiding: false,
        meta: { pin: 'left' },
        cell: ({ row }) => (
          <PickableProductCode
            barcodes={row.original.barcodes}
            sku={row.original.skuCode}
            onPick={row.original.remaining > 0 ? onPick : undefined}
          />
        ),
      }),
      col.accessor('name', {
        header: t('outbound.ui.stationProductName'),
        cell: ({ getValue }) => <WorkbenchProductName name={getValue()} />,
      }),
      col.display({
        id: 'status',
        header: t('common.status'),
        cell: ({ row }) => {
          const { verified, remaining } = row.original
          return (
            <span
              className={cn(
                'text-base font-medium',
                remaining === 0 ? 'text-success-text' : verified > 0 ? 'text-warning-text' : 'text-muted-foreground',
              )}
            >
              {remaining === 0
                ? t('outbound.ui.stationStatusDone')
                : verified > 0
                  ? t('outbound.ui.stationStatusInProgress')
                  : t('outbound.ui.stationStatusPending')}
            </span>
          )
        },
      }),
      col.display({
        id: 'progress',
        header: t('outbound.ui.stationVerifiedToVerify'),
        meta: { align: 'right' },
        cell: ({ row }) => (
          <span className="text-xl font-semibold whitespace-nowrap tabular-nums">
            <Num value={row.original.verified} />
            <span className="mx-1 text-muted-foreground">/</span>
            <Num
              value={row.original.remaining}
              className={row.original.remaining > 0 ? 'text-warning-text' : 'text-muted-foreground'}
            />
          </span>
        ),
      }),
    ])
  }, [onPick, t])
}
