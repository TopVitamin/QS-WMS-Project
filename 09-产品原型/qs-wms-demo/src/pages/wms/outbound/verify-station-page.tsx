import { useSearchParams } from 'react-router'
import { OutboundVerifyStationMultiPage } from './verify-station-multi-page'
import { OutboundVerifyStationSinglePage } from './verify-station-single-page'

/**
 * 复核工作台（复核工作台前端Demo版PRD）：
 * 一单多件按出库单逐件核对；一单一件按波次进入，扫商品反查订单。
 * 两种方式共用复核记录与数量口径，通过 ?mode=single 切换。
 */
export function OutboundVerifyStationPage() {
  const [params] = useSearchParams()
  return params.get('mode') === 'single' ? <OutboundVerifyStationSinglePage /> : <OutboundVerifyStationMultiPage />
}
