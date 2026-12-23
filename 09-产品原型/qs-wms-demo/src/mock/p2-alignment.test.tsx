import { beforeEach, afterEach, expect, it, vi } from 'vitest'
import { cleanup, fireEvent, render, screen } from '@testing-library/react'
import { MemoryRouter } from 'react-router'
import i18n from '@/i18n'
import { useDb } from './db'
import { useSettings } from '@/stores/settings'
import { createSeedData } from './seed'
import { matchSku, emptyFilters as skuFilters } from '@/lib/sku-list-match'
import { matchZone, emptyFilters as zoneFilters } from '@/lib/zone-list-match'
import { match, emptyFilters as containerFilters } from '@/lib/container-list-match'
import { ContainerStatusDialog } from '@/pages/wms/master/container-dialogs'
import { containerDisableBlockers } from '@/lib/container-derive'
import { containerIdOf } from '@/lib/container-id'
import { setContainerStatusAction } from './container-actions'
import { matchPutawayListFilters, emptyPutawayListFilters } from '@/lib/putaway-list-match'
import { matchReturn, emptyReturnListFilters } from '@/lib/return-list-match'
import { StockBalanceSheet } from '@/pages/wms/inventory/stock-balance-sheet'
import { deriveBalances, deriveSkuStocks } from '@/lib/inventory-derive'
import { StockPage } from '@/pages/wms/inventory/stock-page'
import { DashboardPage } from '@/pages/wms/dashboard/dashboard-page'
import { INBOUND_ARRIVAL_METHODS, isInboundArrivalMethod } from '@/types/inbound'
const LA = 'US-LA-01'
beforeEach(() => {
  localStorage.clear()
  useSettings.setState({ warehouseCode: LA, language: 'zh-CN' })
  useDb.getState().resetDemo()
  vi.stubGlobal(
    'ResizeObserver',
    class {
      observe() {}
      unobserve() {}
      disconnect() {}
    },
  )
  window.matchMedia = vi
    .fn()
    .mockImplementation(() => ({ matches: false, addEventListener() {}, removeEventListener() {} }))
})
afterEach(() => {
  cleanup()
  vi.unstubAllGlobals()
})
const mount = (page: React.ReactNode, url = '/') => render(<MemoryRouter initialEntries={[url]}>{page}</MemoryRouter>)
it('D07 带电、非带电及全部按商品真实属性匹配', () => {
  const row = createSeedData().skuMasters[0]
  expect(matchSku({ ...row, isBattery: true }, { ...skuFilters, isBattery: 'yes' })).toBe(true)
  expect(matchSku({ ...row, isBattery: false }, { ...skuFilters, isBattery: 'yes' })).toBe(false)
  expect(matchSku({ ...row, isBattery: false }, { ...skuFilters, isBattery: 'no' })).toBe(true)
})
it('D08 库区类型筛选排除另一类型', () => {
  const row = createSeedData().zoneMasters[0]
  expect(matchZone(row, { ...zoneFilters, zoneType: row.zoneType })).toBe(true)
  expect(matchZone(row, { ...zoneFilters, zoneType: 'DIFFERENT' })).toBe(false)
})
it('D09 容器来源筛选与真实来源一致', () => {
  const row = createSeedData().containers[0]
  expect(match(row, { ...containerFilters, source: row.source })).toBe(true)
  expect(match(row, { ...containerFilters, source: 'DIFFERENT' })).toBe(false)
})
it('D10 启停需确认，库存和未完上架引用均阻断，解除后恢复', () => {
  const s = createSeedData()
  const row = { ...s.containers[0], containerNo: 'P2-EMPTY', status: 'IDLE' as const }
  s.containers = [row]
  s.inventory = []
  s.putawayOrders = []
  s.receiptRecords = []
  s.returnReceipts = []
  s.outboundVerifications = []
  useDb.setState(s)
  const close = vi.fn()
  mount(<ContainerStatusDialog container={row} onClose={close} />)
  expect(useDb.getState().containers[0].status).toBe('IDLE')
  fireEvent.click(screen.getByRole('button', { name: '取消' }))
  expect(close).toHaveBeenCalled()
  expect(useDb.getState().containers[0].status).toBe('IDLE')
  cleanup()
  mount(<ContainerStatusDialog container={row} onClose={close} />)
  fireEvent.click(screen.getByRole('button', { name: '确定' }))
  expect(useDb.getState().containers[0].status).toBe('DISABLED')
  s.inventory = [
    {
      ...createSeedData().inventory[0],
      warehouseCode: LA,
      containerId: containerIdOf(LA, row.containerNo),
      onHandQty: 2,
    },
  ]
  row.warehouseCode = LA
  expect(containerDisableBlockers(row, s)).toEqual(
    expect.arrayContaining([expect.objectContaining({ kind: 'INVENTORY', qty: 2 })]),
  )
  expect(
    setContainerStatusAction(s, { warehouseCode: LA, containerNo: row.containerNo, status: 'DISABLED' }, 'tester').ok,
  ).toBe(false)
  cleanup()
  mount(<ContainerStatusDialog container={useDb.getState().containers[0]} onClose={close} />)
  expect(useDb.getState().containers[0].status).toBe('DISABLED')
  fireEvent.click(screen.getByRole('button', { name: '确定' }))
  expect(useDb.getState().containers[0].status).toBe('IDLE')
  cleanup()
  useDb.setState(s)
  mount(<ContainerStatusDialog container={row} onClose={close} />)
  expect(screen.queryByRole('button', { name: '确定' })).toBeNull()
  expect(screen.getByText(/2$/)).toBeTruthy()
  s.inventory = []
  s.putawayOrders = [
    { ...createSeedData().putawayOrders[0], warehouseCode: LA, containerNo: row.containerNo, status: 'PENDING' },
  ]
  expect(containerDisableBlockers(row, s).some((b) => b.kind === 'PUTAWAY')).toBe(true)
  expect(
    setContainerStatusAction(s, { warehouseCode: LA, containerNo: row.containerNo, status: 'DISABLED' }, 'tester').ok,
  ).toBe(false)
  s.putawayOrders = []
  expect(
    setContainerStatusAction(s, { warehouseCode: LA, containerNo: row.containerNo, status: 'DISABLED' }, 'tester').ok,
  ).toBe(true)
})
it('D14 来源收货记录号过滤并排除同来源其他记录', () => {
  const row = createSeedData().putawayOrders[0]
  const f = { ...emptyPutawayListFilters, receiptNo: 'rc-p2' }
  expect(matchPutawayListFilters({ ...row, receiptNo: 'RC-P2-01' }, row.warehouseCode, f)).toBe(true)
  expect(matchPutawayListFilters({ ...row, receiptNo: 'RC-OTHER' }, row.warehouseCode, f)).toBe(false)
})
it('D20 批次列表不展示生产日期及有效期至列', () => {
  mount(<StockPage />, '/?view=balance')
  expect(screen.queryByRole('columnheader', { name: '生产日期' })).toBeNull()
  expect(screen.queryByRole('columnheader', { name: '有效期至' })).toBeNull()
  cleanup()
  const s = createSeedData()
  mount(<StockBalanceSheet row={deriveBalances(s, LA, new Date())[0]} onClose={() => {}} />)
  expect(screen.getByText('生产日期')).toBeTruthy()
  expect(screen.getByText('有效期至')).toBeTruthy()
})
it('D21 数量术语与品质文案保持业务含义，过期状态正常不替换', () => {
  expect(i18n.t('inventory.available')).toBe('可接单量')
  expect(i18n.t('inventory.good')).toContain('良品')
  expect(i18n.t('inventory.available', { lng: 'en-US' })).toBe('Order-acceptance qty')
})
it('D22 零库存演示余额合法且派生可检索，无负库存或虚构预占', () => {
  const s = createSeedData()
  const row = deriveSkuStocks(s, LA).find((r) => r.skuCode === 'ZERO-DEMO-01')!
  expect(row).toMatchObject({ actual: 0, available: 0, orderReserved: 0, preoccupied: 0 })
  expect(s.inventory.every((r) => r.onHandQty >= 0)).toBe(true)
  mount(<StockPage />, '/?qty=ZERO_ACTUAL')
  expect(screen.getByText('ZERO-DEMO-01')).toBeTruthy()
  expect(s.inventory.find((r) => r.skuCode === 'ZERO-DEMO-01')).toMatchObject({
    onHandQty: 0,
    lockedQty: 0,
    allocatedQty: 0,
  })
})
it('D27 空格、换行及大小写多退货号按或匹配', () => {
  const s = createSeedData(),
    row = s.returnOrders[0],
    f = { ...emptyReturnListFilters, returnNo: 'rt-one  \n RT-TWO' }
  expect(matchReturn({ ...row, returnNo: 'RT-ONE' }, row.warehouseCode, f)).toBe(true)
  expect(matchReturn({ ...row, returnNo: 'RT-TWO' }, row.warehouseCode, f)).toBe(true)
  expect(matchReturn({ ...row, returnNo: 'RT-THREE' }, row.warehouseCode, f)).toBe(false)
})
it('D33 最新入库单按创建时间倒序仅六条，与数组插入顺序无关', () => {
  const s = createSeedData()
  const base = s.inbounds[0]
  useDb.setState({
    inbounds: Array.from({ length: 7 }, (_, i) => ({
      ...base,
      warehouseCode: LA,
      inboundNo: `P2-RECENT-${i}`,
      createdAt: `2026-10-${20 + i}T00:00:00Z`,
    })),
  })
  mount(<DashboardPage />)
  expect(screen.queryByText('P2-RECENT-0')).toBeNull()
  const links = screen.getAllByText(/P2-RECENT-/).map((e) => e.textContent)
  expect(links).toEqual([6, 5, 4, 3, 2, 1].map((i) => `P2-RECENT-${i}`))
})
it('D34 库位提示仅编码，中英文不暗示独立名称', () => {
  expect(i18n.t('inventory.stock.locationPlaceholder')).toBe('库位编码')
  expect(i18n.t('inventory.stock.locationPlaceholder', { lng: 'en-US' })).toBe('Location code')
  mount(<StockPage />, '/?view=balance')
  expect(screen.getByPlaceholderText('库位编码')).toBeTruthy()
})
it('D35 四种到货方式（国内仓加卡车）覆盖种子，拒绝 OTHER 和未知值', () => {
  expect(INBOUND_ARRIVAL_METHODS).toEqual(['CONTAINER', 'TRUCK', 'LTL', 'EXPRESS'])
  const db = useDb.getState()
  const count = db.inbounds.length
  expect(
    db.mockPushInboundInstruction({
      warehouseCode: LA,
      customerId: 'C10028',
      bizType: 'NORMAL',
      upstreamNo: 'P2-INVALID',
      skuCode: 'CABLE-01',
      plannedQty: 1,
      arrivalMethod: 'OTHER' as never,
    }).ok,
  ).toBe(false)
  expect(useDb.getState().inbounds).toHaveLength(count)
  expect(isInboundArrivalMethod('OTHER')).toBe(false)
  expect(isInboundArrivalMethod('')).toBe(false)
  expect(createSeedData().inbounds.every((o) => !o.arrivalMethod || isInboundArrivalMethod(o.arrivalMethod))).toBe(true)
})
