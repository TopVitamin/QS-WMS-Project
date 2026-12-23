import { useTranslation } from 'react-i18next'
import { useNavigate } from 'react-router'
import { DescriptionItem, Descriptions } from '@/components/biz/descriptions'
import { BizCode, CodeName, DateTime, DocNo, Empty, Num } from '@/components/biz/display'
import { ListCell, MeasureText, PackedText, ServiceTags, StagedFor } from '@/components/biz/doc-cells'
import { Section } from '@/components/biz/page-container'
import { TagLabel } from '@/components/biz/status-badge'
import { useOutboundInsight, useSkuOf } from '@/hooks/use-doc-insight'
import { measureGoods } from '@/lib/doc-insight'
import { formatGrossWeight } from '@/lib/unit'
import { useUnitSystem } from '@/stores/settings'
import type { OutboundOrder } from '@/types/outbound'

/** 出库单详情：客户与提货、平台信息、头程与装柜按单据类型出现；暂存与装箱每张单都有 */
export function OrderInsightSections({ order }: { order: OutboundOrder }) {
  const { t } = useTranslation()
  const navigate = useNavigate()
  const unit = useUnitSystem()
  const skuOf = useSkuOf()
  const insight = useOutboundInsight()(order)
  const measure = measureGoods(
    order.items.map((l) => ({ skuCode: l.skuCode, qty: l.demandQty })),
    order.customerId,
    skuOf,
  )
  const { trade, headHaul } = order
  const isPurchaseReturn = order.type === 'PURCHASE_RETURN'
  const code = (value?: string) => (value ? <BizCode>{value}</BizCode> : <Empty />)
  const loaded = order.status === 'SHIPPED' ? insight.loadUnits : 0
  return (
    <>
      {trade && (
        <Section title={t('insight.sectionTrade')}>
          <Descriptions columns={4}>
            <DescriptionItem label={t(isPurchaseReturn ? 'insight.supplier' : 'insight.buyer')}>
              <CodeName code={trade.buyerCode} name={trade.buyerName} />
            </DescriptionItem>
            <DescriptionItem label={t(isPurchaseReturn ? 'insight.purchaseReturnNo' : 'insight.salesNo')}>
              {code(trade.salesNo)}
            </DescriptionItem>
            <DescriptionItem label={t('insight.shipment')}>
              {trade.shipmentTotal ? (
                t('insight.shipmentValue', { seq: trade.shipmentSeq, total: trade.shipmentTotal })
              ) : (
                <Empty />
              )}
            </DescriptionItem>
            <DescriptionItem label={t('insight.deliveryMode')}>
              {order.deliveryMode ? t(`insight.delivery.${order.deliveryMode}`) : <Empty />}
            </DescriptionItem>
            <DescriptionItem label={t('insight.appointment')}>
              <DateTime value={trade.appointmentAt} />
            </DescriptionItem>
            <DescriptionItem label={t('insight.pickupPerson')}>
              {[trade.pickupPerson, trade.pickupPhone].filter(Boolean).join(' ') || <Empty />}
            </DescriptionItem>
            <DescriptionItem label={t('insight.vehicleNo')}>{code(trade.vehicleNo)}</DescriptionItem>
            <DescriptionItem label={t('insight.receiptSigned')}>
              {trade.receiptSignedAt ? (
                <DateTime value={trade.receiptSignedAt} />
              ) : order.status === 'SHIPPED' ? (
                <TagLabel tone="orange">{t('insight.receiptPending')}</TagLabel>
              ) : (
                <Empty />
              )}
            </DescriptionItem>
          </Descriptions>
        </Section>
      )}

      {(order.platform || order.platformShipmentNo) && (
        <Section title={t('insight.sectionPlatform')}>
          <Descriptions columns={4}>
            <DescriptionItem label={t('insight.platform')}>
              {order.platform ? t(`insight.platformName.${order.platform}`) : <Empty />}
            </DescriptionItem>
            <DescriptionItem label={t('insight.store')}>{order.storeName || <Empty />}</DescriptionItem>
            {order.type === 'FBA' && (
              <DescriptionItem label={t('insight.platformShipmentNo')}>
                {code(order.platformShipmentNo)}
              </DescriptionItem>
            )}
            <DescriptionItem label={t('insight.country')}>{order.countryCode || <Empty />}</DescriptionItem>
            <DescriptionItem label={t('insight.city')}>{order.city || <Empty />}</DescriptionItem>
            <DescriptionItem label={t('insight.postalCode')}>{order.postalCode || <Empty />}</DescriptionItem>
          </Descriptions>
        </Section>
      )}

      {headHaul && (
        <Section title={t('insight.sectionHeadHaul')}>
          <Descriptions columns={4}>
            <DescriptionItem label={t('insight.headHaulDestination')}>{code(headHaul.destination)}</DescriptionItem>
            <DescriptionItem label={t('insight.expectedArrival')}>
              <DateTime value={order.expectedArrivalAt} pattern="YYYY-MM-DD" />
            </DescriptionItem>
            {!trade && (
              <DescriptionItem label={t('insight.deliveryMode')}>
                {order.deliveryMode ? t(`insight.delivery.${order.deliveryMode}`) : <Empty />}
              </DescriptionItem>
            )}
            <DescriptionItem label={t('insight.containerSize')}>{headHaul.containerSize || <Empty />}</DescriptionItem>
            <DescriptionItem label={t('insight.containerWithSize')}>{code(headHaul.containerNo)}</DescriptionItem>
            <DescriptionItem label={t('insight.loadingAt')}>
              <DateTime value={headHaul.loadingAt} />
            </DescriptionItem>
            <DescriptionItem label={t('insight.loadedContainers')}>
              {t('insight.loadedValue', { loaded, waiting: insight.loadUnits - loaded })}
            </DescriptionItem>
          </Descriptions>
        </Section>
      )}

      <Section title={t('insight.sectionOutboundStaging')}>
        <Descriptions columns={4}>
          <DescriptionItem label={t('insight.outboundStaging')}>
            <ListCell values={insight.stagingCodes} />
          </DescriptionItem>
          <DescriptionItem label={t('insight.stagedFor')}>
            <StagedFor since={insight.stagedSince} />
          </DescriptionItem>
          <DescriptionItem label={t('insight.pickedUnverified')}>
            <Num value={insight.pickedUnverified} />
          </DescriptionItem>
          <DescriptionItem label={t('insight.verifiedUnshipped')}>
            <Num value={insight.verifiedUnshipped} />
          </DescriptionItem>
          <DescriptionItem label={t('insight.packed')}>
            <PackedText packages={insight.packages} boxes={insight.boxes} pallets={insight.pallets} />
          </DescriptionItem>
          <DescriptionItem label={t('insight.weight')}>
            <MeasureText measure={measure} field="weight" />
          </DescriptionItem>
          <DescriptionItem label={t('insight.volume')}>
            <MeasureText measure={measure} field="volume" />
          </DescriptionItem>
          <DescriptionItem label={t('insight.actualWeight')}>
            {insight.actualWeightKg ? formatGrossWeight(insight.actualWeightKg, unit) : <Empty />}
          </DescriptionItem>
          <DescriptionItem label={t('insight.serviceRequests')}>
            <ServiceTags value={order.serviceRequests} />
          </DescriptionItem>
          <DescriptionItem label={t('insight.taskNo')}>
            {insight.taskNos.length ? (
              <span className="flex flex-col items-start">
                {insight.taskNos.map((no) => (
                  <DocNo key={no} onClick={() => navigate(`/wms/outbound/pick-tasks/${no}`)}>
                    {no}
                  </DocNo>
                ))}
              </span>
            ) : (
              <Empty />
            )}
          </DescriptionItem>
          <DescriptionItem label={t('insight.picker')}>{insight.pickers.join('、') || <Empty />}</DescriptionItem>
          <DescriptionItem label={t('insight.checker')}>{insight.checkers.join('、') || <Empty />}</DescriptionItem>
          <DescriptionItem label={t('insight.verifiedAt')}>
            <DateTime value={insight.verifiedAt} />
          </DescriptionItem>
        </Descriptions>
      </Section>
    </>
  )
}
