import { createElement, Suspense } from 'react'
import { createHashRouter, Navigate, Outlet } from 'react-router'
import { PageLoading } from '@/components/biz/page-loading'
import { RouteError } from '@/components/biz/route-error'
import { allMenuLeaves } from '@/config/menu'
import { lazyPage } from '@/lib/lazy-page'
import { wmsPageRegistry } from '@/pages/wms/registry'

// 后台和 PDA 外壳也分开：现场设备不必下载后台的顶栏、命令面板
const WmsLayout = lazyPage(() => import('@/layouts/wms-layout'), 'WmsLayout')
const PdaLayout = lazyPage(() => import('@/layouts/pda-layout'), 'PdaLayout')
// 页面一律按路由分包：首屏只加载当前页，切换菜单时再取对应 chunk
const OutboundOrderDetailPage = lazyPage(
  () => import('@/pages/wms/outbound/order-detail-page'),
  'OutboundOrderDetailPage',
)
const OutboundWaveDetailPage = lazyPage(() => import('@/pages/wms/outbound/wave-detail-page'), 'OutboundWaveDetailPage')
const OutboundMessagesPage = lazyPage(() => import('@/pages/wms/outbound/messages-page'), 'OutboundMessagesPage')
const OutboundPickTaskDetailPage = lazyPage(
  () => import('@/pages/wms/outbound/pick-task-detail-page'),
  'OutboundPickTaskDetailPage',
)
const OutboundPickEntryPage = lazyPage(() => import('@/pages/wms/outbound/pick-entry-page'), 'OutboundPickEntryPage')
const OutboundPutbackDetailPage = lazyPage(
  () => import('@/pages/wms/outbound/putback-detail-page'),
  'OutboundPutbackDetailPage',
)
const OutboundPutbackEntryPage = lazyPage(
  () => import('@/pages/wms/outbound/putback-entry-page'),
  'OutboundPutbackEntryPage',
)
const MoveDetailPage = lazyPage(() => import('@/pages/wms/inventory/move-detail-page'), 'MoveDetailPage')
const StocktakeDetailPage = lazyPage(() => import('@/pages/wms/inventory/stocktake-detail-page'), 'StocktakeDetailPage')
const WarehouseDetailPage = lazyPage(() => import('@/pages/wms/master/warehouse-detail-page'), 'WarehouseDetailPage')
const WarehouseEditPage = lazyPage(() => import('@/pages/wms/master/warehouse-edit-page'), 'WarehouseEditPage')
const ZoneCreatePage = lazyPage(() => import('@/pages/wms/master/zone-create-page'), 'ZoneCreatePage')
const ZoneDetailPage = lazyPage(() => import('@/pages/wms/master/zone-detail-page'), 'ZoneDetailPage')
const ZoneEditPage = lazyPage(() => import('@/pages/wms/master/zone-edit-page'), 'ZoneEditPage')
const LocationCreatePage = lazyPage(() => import('@/pages/wms/master/location-create-page'), 'LocationCreatePage')
const LocationDetailPage = lazyPage(() => import('@/pages/wms/master/location-detail-page'), 'LocationDetailPage')
const LocationEditPage = lazyPage(() => import('@/pages/wms/master/location-edit-page'), 'LocationEditPage')
const ContainerDetailPage = lazyPage(() => import('@/pages/wms/master/container-detail-page'), 'ContainerDetailPage')
const ContainerCreatePage = lazyPage(() => import('@/pages/wms/master/container-create-page'), 'ContainerCreatePage')
const ContainerEditPage = lazyPage(() => import('@/pages/wms/master/container-edit-page'), 'ContainerEditPage')
const CarrierDetailPage = lazyPage(() => import('@/pages/wms/master/carrier-detail-page'), 'CarrierDetailPage')
const ChannelDetailPage = lazyPage(() => import('@/pages/wms/master/channel-detail-page'), 'ChannelDetailPage')
const CustomerDetailPage = lazyPage(() => import('@/pages/wms/master/customer-detail-page'), 'CustomerDetailPage')
const SkuDetailPage = lazyPage(() => import('@/pages/wms/master/sku-detail-page'), 'SkuDetailPage')
const SkuEditPage = lazyPage(() => import('@/pages/wms/master/sku-edit-page'), 'SkuEditPage')
const InboundOrderDetailPage = lazyPage(
  () => import('@/pages/wms/inbound/inbound-order-detail-page'),
  'InboundOrderDetailPage',
)
const InboundReceiptDetailPage = lazyPage(
  () => import('@/pages/wms/inbound/inbound-receipt-detail-page'),
  'InboundReceiptDetailPage',
)
const PutawayDetailPage = lazyPage(() => import('@/pages/wms/inbound/putaway-detail-page'), 'PutawayDetailPage')
const PutawayEntryPage = lazyPage(() => import('@/pages/wms/inbound/putaway-entry-page'), 'PutawayEntryPage')
const InboundOrderReceivePage = lazyPage(
  () => import('@/pages/wms/inbound/inbound-order-receive-page'),
  'InboundOrderReceivePage',
)
const PdaHomePage = lazyPage(() => import('@/pages/pda/pda-home-page'), 'PdaHomePage')
const PdaPickPage = lazyPage(() => import('@/pages/pda/pick-page'), 'PdaPickPage')
const PdaVerifyPage = lazyPage(() => import('@/pages/pda/verify-page'), 'PdaVerifyPage')
const PdaReturnPutawayPage = lazyPage(() => import('@/pages/pda/return-putaway-page'), 'PdaReturnPutawayPage')
const PdaReceivePage = lazyPage(() => import('@/pages/pda/receive-page'), 'PdaReceivePage')
const PdaPutawayPage = lazyPage(() => import('@/pages/pda/putaway-page'), 'PdaPutawayPage')
const PdaUnclaimedPage = lazyPage(() => import('@/pages/pda/unclaimed-page'), 'PdaUnclaimedPage')
const PdaInventoryQueryPage = lazyPage(() => import('@/pages/pda/inventory-query-page'), 'PdaInventoryQueryPage')
const PdaMovePage = lazyPage(() => import('@/pages/pda/move-page'), 'PdaMovePage')
const PdaStocktakePage = lazyPage(() => import('@/pages/pda/stocktake-page'), 'PdaStocktakePage')
const PdaStocktakeStartPage = lazyPage(() => import('@/pages/pda/stocktake-start-page'), 'PdaStocktakeStartPage')
const ReturnDetailPage = lazyPage(() => import('@/pages/wms/returns/return-detail-page'), 'ReturnDetailPage')
const ReturnReceivePage = lazyPage(() => import('@/pages/wms/returns/return-receive-page'), 'ReturnReceivePage')
const PdaReturnReceivePage = lazyPage(() => import('@/pages/pda/return-receive-page'), 'PdaReturnReceivePage')
const PutawayRuleCreatePage = lazyPage(
  () => import('@/pages/wms/rules/putaway-rule-create-page'),
  'PutawayRuleCreatePage',
)
const PutawayRuleEditPage = lazyPage(() => import('@/pages/wms/rules/putaway-rule-edit-page'), 'PutawayRuleEditPage')
const PutawayRuleDetailPage = lazyPage(
  () => import('@/pages/wms/rules/putaway-rule-detail-page'),
  'PutawayRuleDetailPage',
)
const AllocationRulePage = lazyPage(() => import('@/pages/wms/rules/allocation-rule-page'), 'AllocationRulePage')
const AllocationRuleCreatePage = lazyPage(
  () => import('@/pages/wms/rules/allocation-rule-form-page'),
  'AllocationRuleCreatePage',
)
const AllocationRuleEditPage = lazyPage(
  () => import('@/pages/wms/rules/allocation-rule-form-page'),
  'AllocationRuleEditPage',
)
const WaveRuleCreatePage = lazyPage(() => import('@/pages/wms/rules/wave-rule-form-page'), 'WaveRuleCreatePage')
const WaveRuleEditPage = lazyPage(() => import('@/pages/wms/rules/wave-rule-form-page'), 'WaveRuleEditPage')

export const router = createHashRouter([
  {
    element: (
      <Suspense fallback={<PageLoading />}>
        <Outlet />
      </Suspense>
    ),
    errorElement: <RouteError />,
    children: [
      { path: '/', element: <Navigate to="/wms/dashboard" replace /> },
      {
        path: '/wms',
        element: <WmsLayout />,
        children: [
          { index: true, element: <Navigate to="/wms/dashboard" replace /> },
          { path: 'outbound/orders/:outboundNo', element: <OutboundOrderDetailPage /> },
          { path: 'outbound/messages', element: <OutboundMessagesPage /> },
          { path: 'outbound/waves/:waveNo', element: <OutboundWaveDetailPage /> },
          { path: 'outbound/pick-tasks/:taskNo/entry', element: <OutboundPickEntryPage /> },
          { path: 'outbound/pick-tasks/:taskNo', element: <OutboundPickTaskDetailPage /> },
          { path: 'outbound/return-putaway/:putbackNo/entry', element: <OutboundPutbackEntryPage /> },
          { path: 'outbound/return-putaway/:putbackNo', element: <OutboundPutbackDetailPage /> },
          { path: 'returns/orders/:returnNo/receive', element: <ReturnReceivePage /> },
          { path: 'returns/orders/:returnNo', element: <ReturnDetailPage /> },
          { path: 'outbound/packages', element: <Navigate to="/wms/outbound/orders" replace /> },
          { path: 'outbound/handover', element: <Navigate to="/wms/outbound/orders" replace /> },
          { path: 'inventory/moves/:moveNo', element: <MoveDetailPage /> },
          { path: 'inventory/counts/:stocktakeNo', element: <StocktakeDetailPage /> },
          { path: 'master/warehouses/:code/edit', element: <WarehouseEditPage /> },
          { path: 'master/warehouses/:code', element: <WarehouseDetailPage /> },
          { path: 'master/zones/new', element: <ZoneCreatePage /> },
          { path: 'master/zones/:code/edit', element: <ZoneEditPage /> },
          { path: 'master/zones/:code', element: <ZoneDetailPage /> },
          { path: 'master/locations/new', element: <LocationCreatePage /> },
          { path: 'master/locations/:code/edit', element: <LocationEditPage /> },
          { path: 'master/containers/new', element: <ContainerCreatePage /> },
          { path: 'master/containers/:containerNo/edit', element: <ContainerEditPage /> },
          { path: 'master/containers/:containerNo', element: <ContainerDetailPage /> },
          { path: 'master/locations/:code', element: <LocationDetailPage /> },
          { path: 'master/carriers/:code', element: <CarrierDetailPage /> },
          { path: 'master/channels/:code', element: <ChannelDetailPage /> },
          { path: 'master/customers/:code', element: <CustomerDetailPage /> },
          { path: 'master/skus/:ownerCode/:skuCode/edit', element: <SkuEditPage /> },
          { path: 'master/skus/:ownerCode/:skuCode', element: <SkuDetailPage /> },
          { path: 'inbound/putaway/:putawayNo/entry', element: <PutawayEntryPage /> },
          { path: 'inbound/putaway/:putawayNo', element: <PutawayDetailPage /> },
          { path: 'inbound/orders/:inboundNo/receive', element: <InboundOrderReceivePage /> },
          { path: 'inbound/orders/:inboundNo/receipts/:receiptNo', element: <InboundReceiptDetailPage /> },
          { path: 'inbound/orders/:inboundNo', element: <InboundOrderDetailPage /> },
          { path: 'rules/putaway/new', element: <PutawayRuleCreatePage /> },
          { path: 'rules/putaway/:code/edit', element: <PutawayRuleEditPage /> },
          { path: 'rules/putaway/:code', element: <PutawayRuleDetailPage /> },
          { path: 'rules/turnover/new', element: <AllocationRuleCreatePage /> },
          { path: 'rules/turnover/:code/edit', element: <AllocationRuleEditPage /> },
          { path: 'rules/turnover', element: <AllocationRulePage /> },
          { path: 'rules/wave/new', element: <WaveRuleCreatePage /> },
          { path: 'rules/wave/:code/edit', element: <WaveRuleEditPage /> },
          ...allMenuLeaves.map((leaf) => ({
            path: leaf.path.replace('/wms/', ''),
            element: createElement(wmsPageRegistry[leaf.path]),
          })),
          { path: '*', element: <Navigate to="/wms/dashboard" replace /> },
        ],
      },
      {
        path: '/pda',
        element: <PdaLayout />,
        children: [
          { index: true, element: <PdaHomePage /> },
          { path: 'pick', element: <PdaPickPage /> },
          { path: 'verify', element: <PdaVerifyPage /> },
          { path: 'return-putaway', element: <PdaReturnPutawayPage /> },
          { path: 'return-receive', element: <PdaReturnReceivePage /> },
          { path: 'receive', element: <PdaReceivePage /> },
          { path: 'putaway', element: <PdaPutawayPage /> },
          { path: 'unclaimed', element: <PdaUnclaimedPage /> },
          { path: 'inventory', element: <PdaInventoryQueryPage /> },
          { path: 'move', element: <PdaMovePage /> },
          { path: 'stocktake', element: <PdaStocktakePage /> },
          { path: 'stocktake/start', element: <PdaStocktakeStartPage /> },
          { path: '*', element: <Navigate to="/pda" replace /> },
        ],
      },
      { path: '*', element: <Navigate to="/wms/dashboard" replace /> },
    ],
  },
])
