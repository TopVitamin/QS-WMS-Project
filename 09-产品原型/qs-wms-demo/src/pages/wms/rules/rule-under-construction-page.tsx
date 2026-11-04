import { ArrowRight, Construction } from 'lucide-react'
import { useTranslation } from 'react-i18next'
import { useLocation, useNavigate } from 'react-router'
import { PageContainer, Panel } from '@/components/biz/page-container'
import { Button } from '@/components/ui/button'
import { findMenuLeaf } from '@/config/menu'

export function RuleUnderConstructionPage({ kind }: { kind: 'turnover' | 'wave' | 'replenishment' }) {
  const { t } = useTranslation()
  const navigate = useNavigate()
  const location = useLocation()
  const leaf = findMenuLeaf(location.pathname)

  return (
    <PageContainer title={leaf ? t(leaf.titleKey) : t('putawayRule.underConstruction.title')}>
      <Panel className="flex flex-col items-center justify-center gap-3 px-6 py-24 text-center">
        <div className="flex size-14 items-center justify-center rounded-full bg-muted">
          <Construction className="size-7 text-muted-foreground" />
        </div>
        <div className="text-base font-medium">{t('putawayRule.underConstruction.title')}</div>
        <p className="max-w-md text-sm text-muted-foreground">{t('putawayRule.underConstruction.desc')}</p>
        <div className="mt-2 max-w-lg rounded-lg border bg-muted/40 px-4 py-3 text-left text-sm">
          <div className="text-xs text-muted-foreground">{t('putawayRule.underConstruction.plan')}</div>
          <p className="mt-1">{t(`putawayRule.underConstruction.${kind}Desc`)}</p>
        </div>
        <Button className="mt-2" onClick={() => navigate('/wms/rules/putaway')}>
          {t('putawayRule.underConstruction.goPutaway')}
          <ArrowRight data-icon="inline-end" />
        </Button>
      </Panel>
    </PageContainer>
  )
}

export function TurnoverRulePage() {
  return <RuleUnderConstructionPage kind="turnover" />
}

export function WaveRulePage() {
  return <RuleUnderConstructionPage kind="wave" />
}

export function ReplenishmentRulePage() {
  return <RuleUnderConstructionPage kind="replenishment" />
}
