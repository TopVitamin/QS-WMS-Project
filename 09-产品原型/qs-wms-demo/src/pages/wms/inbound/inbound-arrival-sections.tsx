import { useTranslation } from 'react-i18next'
import { DescriptionItem, Descriptions } from '@/components/biz/descriptions'
import { BizCode, CodeName, DateTime, Empty, Num } from '@/components/biz/display'
import { ListCell, MeasureText, ServiceTags, StagedFor } from '@/components/biz/doc-cells'
import { Section } from '@/components/biz/page-container'
import { useSkuOf, useStagingInsight } from '@/hooks/use-doc-insight'
import { measureGoods } from '@/lib/doc-insight'
import { isInboundArrivalMethod, type InboundOrder } from '@/types/inbound'

/** 入库单详情：到货信息、采购与到车（有采购资料才显示）、收货暂存与容器 */
export function InboundArrivalSections({ order }: { order: InboundOrder }) {
  const { t } = useTranslation()
  const skuOf = useSkuOf()
  const staging = useStagingInsight('INBOUND')(order.inboundNo)
  const measure = measureGoods(
    order.items.map((l) => ({ skuCode: l.skuCode, qty: l.plannedQty })),
    order.customerId,
    skuOf,
  )
  const supply = order.supply
  const code = (value?: string) => (value ? <BizCode>{value}</BizCode> : <Empty />)
  return (
    <>
      <Section title={t('insight.sectionArrival')}>
        <Descriptions columns={4}>
          <DescriptionItem label={t('inbound.arrivalMethod')}>
            {isInboundArrivalMethod(order.arrivalMethod) ? t(`enum.arrivalMethod.${order.arrivalMethod}`) : <Empty />}
          </DescriptionItem>
          <DescriptionItem label={t('inbound.eta')}>
            <DateTime value={order.etaAt} />
          </DescriptionItem>
          <DescriptionItem label={t('inbound.firstArrival')}>
            <DateTime value={order.firstArrivalAt} />
          </DescriptionItem>
          <DescriptionItem label={t('insight.containerWithSize')}>
            {order.containerNo ? (
              <span className="inline-flex items-baseline gap-1.5">
                <BizCode>{order.containerNo}</BizCode>
                <span className="text-muted-foreground">{order.containerSize}</span>
              </span>
            ) : (
              <Empty />
            )}
          </DescriptionItem>
          <DescriptionItem label={t('insight.expectedCartons')}>
            {order.expectedCartons ? <Num value={order.expectedCartons} /> : <Empty />}
          </DescriptionItem>
          <DescriptionItem label={t('insight.expectedPallets')}>
            {order.expectedPallets ? <Num value={order.expectedPallets} /> : <Empty />}
          </DescriptionItem>
          <DescriptionItem label={t('insight.weight')}>
            <MeasureText measure={measure} field="weight" />
          </DescriptionItem>
          <DescriptionItem label={t('insight.volume')}>
            <MeasureText measure={measure} field="volume" />
          </DescriptionItem>
          <DescriptionItem label={t('insight.serviceRequests')}>
            <ServiceTags value={order.serviceRequests} />
          </DescriptionItem>
          <DescriptionItem label={t('inbound.trackingNos')} multiline>
            {order.trackingNos ? <BizCode className="whitespace-pre-line">{order.trackingNos}</BizCode> : <Empty />}
          </DescriptionItem>
          <DescriptionItem label={t('insight.cartonMarks')} multiline>
            {order.cartonMarks?.length ? order.cartonMarks.join('、') : <Empty />}
          </DescriptionItem>
        </Descriptions>
      </Section>

      {supply && (
        <Section title={t('insight.sectionSupply')}>
          <Descriptions columns={4}>
            <DescriptionItem label={t('insight.supplier')}>
              <CodeName code={supply.supplierCode} name={supply.supplierName} />
            </DescriptionItem>
            <DescriptionItem label={t('insight.purchaseNo')}>{code(supply.purchaseNo)}</DescriptionItem>
            <DescriptionItem label={t('insight.receiptNoticeNo')}>{code(supply.receiptNoticeNo)}</DescriptionItem>
            <DescriptionItem label={t('insight.arrivalSeq')}>
              {t('insight.arrivalSeqValue', { seq: supply.arrivalSeq })}
            </DescriptionItem>
            <DescriptionItem label={t('insight.deliveryNoteNo')}>{code(supply.deliveryNoteNo)}</DescriptionItem>
            <DescriptionItem label={t('insight.vehicleNo')}>{code(supply.vehicleNo)}</DescriptionItem>
            <DescriptionItem label={t('insight.driver')}>
              {[supply.driverName, supply.driverPhone].filter(Boolean).join(' ') || <Empty />}
            </DescriptionItem>
          </Descriptions>
        </Section>
      )}

      {staging.stagingCodes.length > 0 && (
        <Section title={t('insight.sectionInboundStaging')}>
          <Descriptions columns={4}>
            <DescriptionItem label={t('insight.stagingLocation')}>
              <ListCell values={staging.stagingCodes} />
            </DescriptionItem>
            <DescriptionItem label={t('insight.stagingQty')}>
              {staging.stagingQty ? (
                <span>
                  <Num value={staging.stagingQty} />
                  {staging.bulkQty > 0 && (
                    <span className="ml-1.5 text-muted-foreground">
                      {t('insight.bulkInStaging', { qty: staging.bulkQty })}
                    </span>
                  )}
                </span>
              ) : (
                t('insight.noStaging')
              )}
            </DescriptionItem>
            <DescriptionItem label={t('insight.stagedFor')}>
              <StagedFor since={staging.oldestSince} />
            </DescriptionItem>
            <DescriptionItem label={t('insight.usedContainers')} multiline>
              {staging.usedContainers.length ? <BizCode>{staging.usedContainers.join('、')}</BizCode> : <Empty />}
            </DescriptionItem>
            <DescriptionItem label={t('insight.pendingContainers')} multiline>
              {staging.pendingContainers.length ? <BizCode>{staging.pendingContainers.join('、')}</BizCode> : <Empty />}
            </DescriptionItem>
            <DescriptionItem label={t('inventory.batchNo')} multiline>
              {staging.batchNos.length ? <BizCode>{staging.batchNos.join('、')}</BizCode> : <Empty />}
            </DescriptionItem>
          </Descriptions>
        </Section>
      )}
    </>
  )
}
