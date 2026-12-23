import { useTranslation } from 'react-i18next'
import { Empty, Num } from '@/components/biz/display'

/** 已用／上限；没设上限只显示已用 */
export function Usage({ used, limit, digits = 0 }: { used: number; limit?: number; digits?: number }) {
  const { t } = useTranslation()
  if (!used && !limit) return <Empty />
  return (
    <span className="tabular-nums" title={limit ? undefined : t('insight.noLimit')}>
      <Num value={Number(used.toFixed(digits))} />
      {limit ? (
        <>
          {' '}
          / <Num value={limit} />
        </>
      ) : null}
    </span>
  )
}
