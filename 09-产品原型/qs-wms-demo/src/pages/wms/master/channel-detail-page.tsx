import { useState } from 'react'
import { useTranslation } from 'react-i18next'
import { Navigate, useNavigate, useParams } from 'react-router'
import { BizCode, CodeName, Empty } from '@/components/biz/display'
import { DescriptionItem, Descriptions } from '@/components/biz/descriptions'
import { MasterAuditPanel } from '@/components/biz/master-audit-panel'
import { MasterDetailActions } from '@/components/biz/master-detail-actions'
import { DetailTitle, PageContainer, Section } from '@/components/biz/page-container'
import { usageStatusMeta } from '@/config/status'
import { useChannelMasterStatusToggle } from '@/hooks/use-channel-master-status'
import { carrierDetailPath } from '@/lib/carrier-master'
import { useDb } from '@/mock/db'
import { ChannelFormDialog } from './channel-form-dialog'

/** 物流渠道详情：基础资料统一走独立详情页（与承运商、仓库一致），列表点编码进入。 */
export function ChannelDetailPage() {
  const { t } = useTranslation()
  const navigate = useNavigate()
  const { code } = useParams<{ code: string }>()
  const channel = useDb((s) => s.channelMasters.find((c) => c.code === code))
  const carriers = useDb((s) => s.carrierMasters)
  const toggle = useChannelMasterStatusToggle()
  const [editOpen, setEditOpen] = useState(false)

  if (!code || !channel) return <Navigate to="/wms/master/channels" replace />

  const carrier = carriers.find((c) => c.code === channel.carrierCode)
  const enabled = channel.status === 'ENABLED'

  return (
    <PageContainer
      title={
        <DetailTitle
          title={t('masterChannel.viewTitle')}
          code={channel.code}
          status={usageStatusMeta[channel.status]}
        />
      }
      actions={
        <MasterDetailActions
          scope="masterChannel"
          backTo="/wms/master/channels"
          enabled={enabled}
          onToggle={(next) => toggle(channel.code, next)}
          onEdit={() => setEditOpen(true)}
        />
      }
    >
      <Section title={t('common.basicInfo')}>
        <Descriptions columns={4}>
          <DescriptionItem label={t('masterChannel.code')}>
            <BizCode>{channel.code}</BizCode>
          </DescriptionItem>
          <DescriptionItem label={t('masterChannel.name')}>{channel.name}</DescriptionItem>
          <DescriptionItem label={t('masterChannel.carrierCode')}>
            <CodeName
              code={channel.carrierCode}
              name={carrier?.name}
              onClick={carrier ? () => navigate(carrierDetailPath(channel.carrierCode)) : undefined}
            />
          </DescriptionItem>
          <DescriptionItem label={t('masterChannel.channelType')}>
            {t(`masterChannel.types.${channel.channelType}`)}
          </DescriptionItem>
          <DescriptionItem label={t('masterChannel.integrationMode')}>
            {t(`masterChannel.integrationModes.${channel.integrationMode}`)}
          </DescriptionItem>
          <DescriptionItem label={t('masterChannel.externalProductCode')}>
            {channel.externalProductCode ? <BizCode>{channel.externalProductCode}</BizCode> : <Empty />}
          </DescriptionItem>
          <DescriptionItem label={t('masterChannel.remark')} className="col-span-full xl:col-span-3">
            {channel.remark || <Empty />}
          </DescriptionItem>
        </Descriptions>
      </Section>

      <MasterAuditPanel scope="masterChannel" updatedBy={channel.updatedBy} updatedAt={channel.updatedAt} />

      <ChannelFormDialog open={editOpen} mode="edit" channelCode={channel.code} onOpenChange={setEditOpen} />
    </PageContainer>
  )
}
