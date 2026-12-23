import { useTranslation } from 'react-i18next'
import { BizCode, Empty, Num } from '@/components/biz/display'
import { useDurationText } from '@/components/biz/due-tag'
import { TagLabel } from '@/components/biz/status-badge'
import { useNow } from '@/hooks/use-now'
import type { GoodsMeasure } from '@/lib/doc-insight'
import { formatNumber } from '@/lib/format'
import { toneTextClass } from '@/lib/tone-styles'
import { formatGrossWeight } from '@/lib/unit'
import { cn } from '@/lib/utils'
import { useUnitSystem } from '@/stores/settings'
import type { ServiceRequest } from '@/types/inbound'

/** 「商品 × 数量」：第一种商品直接写出来，多种时后面带种数，悬停看全部 */
export function GoodsCell({
  lines,
  nameOf,
  className,
}: {
  lines: { skuCode: string; qty: number }[]
  nameOf?: (skuCode: string) => string | undefined
  className?: string
}) {
  const { t } = useTranslation()
  if (!lines.length) return <Empty />
  const merged = new Map<string, number>()
  lines.forEach((l) => merged.set(l.skuCode, (merged.get(l.skuCode) ?? 0) + l.qty))
  const rows = [...merged]
  const [code, qty] = rows[0]
  const name = nameOf?.(code)
  return (
    <span
      className={cn('inline-flex max-w-72 items-baseline gap-1.5', className)}
      title={rows.map(([c, q]) => `${c}${nameOf?.(c) ? ` ${nameOf(c)}` : ''} × ${q}`).join('\n')}
    >
      <BizCode className="shrink-0">{code}</BizCode>
      {name && name !== code && <span className="truncate text-muted-foreground">{name}</span>}
      <span className="shrink-0">
        × <Num value={qty} />
      </span>
      {rows.length > 1 && (
        <span className="shrink-0 text-muted-foreground">{t('insight.goodsMore', { count: rows.length })}</span>
      )}
    </span>
  )
}

/** 多个编码只露第一个，后面写总数，悬停看全部 */
export function ListCell({ values, className }: { values: string[]; className?: string }) {
  const { t } = useTranslation()
  if (!values.length) return <Empty />
  return (
    <span className={cn('inline-flex items-baseline gap-1.5', className)} title={values.join('\n')}>
      <BizCode>{values[0]}</BizCode>
      {values.length > 1 && (
        <span className="text-muted-foreground">{t('insight.listMore', { count: values.length })}</span>
      )}
    </span>
  )
}

const M3_TO_FT3 = 35.3147

/** 毛重、体积合计：按商品仓内规格估算；有商品没维护规格时标出「不完整」 */
export function MeasureText({ measure, field }: { measure?: GoodsMeasure; field: 'weight' | 'volume' }) {
  const { t, i18n } = useTranslation()
  const unit = useUnitSystem()
  if (!measure) return <Empty />
  const volume = unit === 'metric' ? measure.volumeM3 : measure.volumeM3 * M3_TO_FT3
  const text =
    field === 'weight'
      ? formatGrossWeight(measure.weightKg, unit)
      : `${formatNumber(Math.round(volume * 1000) / 1000, i18n.language)} ${unit === 'metric' ? 'm³' : 'ft³'}`
  return (
    <span className="tabular-nums" title={t(measure.partial ? 'insight.measurePartial' : 'insight.measureHint')}>
      {text}
      {measure.partial && <span className={toneTextClass.orange}> *</span>}
    </span>
  )
}

/** 从某个时刻到现在放了多久，只显示时长 */
export function StagedFor({ since }: { since?: string }) {
  const now = useNow(60_000).getTime()
  const duration = useDurationText()
  if (!since) return <Empty />
  return <span className="tabular-nums">{duration(Math.max(0, now - Date.parse(since)))}</span>
}

/** 上游随单带来的增值服务要求 */
export function ServiceTags({ value }: { value?: ServiceRequest[] }) {
  const { t } = useTranslation()
  if (!value?.length) return <Empty />
  return (
    <span className="inline-flex gap-1" title={t('insight.serviceHint')}>
      {value.map((v) => (
        <TagLabel key={v} tone="purple">
          {t(`insight.service.${v}`)}
        </TagLabel>
      ))}
    </span>
  )
}

/** 包裹、箱、托各几个，没有的不写 */
export function PackedText({ packages, boxes, pallets }: { packages: number; boxes: number; pallets: number }) {
  const { t } = useTranslation()
  const parts = [
    packages && t('insight.packages', { count: packages }),
    boxes && t('insight.boxes', { count: boxes }),
    pallets && t('insight.pallets', { count: pallets }),
  ].filter(Boolean)
  return parts.length ? <span className="tabular-nums">{parts.join(' · ')}</span> : <Empty />
}
