import { useTranslation } from 'react-i18next'
import { useNavigate } from 'react-router'
import { DocNo } from '@/components/biz/display'
import { TagLabel } from '@/components/biz/status-badge'
import { useDb } from '@/mock/db'

/** 组波方式：按哪条波次规则生成，或手动勾选组波 */
export function WaveSource({ ruleCode }: { ruleCode?: string }) {
  const { t } = useTranslation()
  const navigate = useNavigate()
  const rule = useDb((s) => s.waveRules.find((row) => row.code === ruleCode))
  if (!ruleCode) return <TagLabel tone="gray">{t('outbound.ui.waveSourceManual')}</TagLabel>
  return (
    <span className="flex min-w-0 items-center gap-1.5">
      <TagLabel tone="blue">{t('outbound.ui.waveSourceRule')}</TagLabel>
      <DocNo onClick={() => navigate(`/wms/rules/wave/${ruleCode}/edit`)}>{rule?.name ?? ruleCode}</DocNo>
    </span>
  )
}
