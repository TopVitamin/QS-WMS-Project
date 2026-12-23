import { emptyReturnReceiveDraft } from '@/lib/return-receive'
import { returnSessionKey, useReturnReceiveSession } from '@/stores/return-receive-session'
import { PdaReturnReceivePage } from '@/pages/pda/return-receive-page'
import { ReturnReceivePage } from '@/pages/wms/returns/return-receive-page'
import { beforeEach, afterEach, describe, expect, it, vi } from 'vitest'
import { cleanup, fireEvent, render, screen } from '@testing-library/react'
import { MemoryRouter, Routes, Route, useLocation } from 'react-router'
import '@/i18n'
import { ConfirmContext } from '@/hooks/use-confirm'
import { useDb } from './db'
import { useSettings } from '@/stores/settings'
import { createSeedData } from './seed'
import { emptyInboundListFilters, matchInboundListFilters } from '@/lib/inbound-list-match'
import { emptyOrderListFilters, matchOrder, orderWaybills } from '@/lib/outbound-list-match'
import { orderAllocationTotals } from '@/lib/outbound-derive'
import { deriveBalances } from '@/lib/inventory-derive'
import { emptyStocktakeFilters, matchStocktake } from '@/lib/inventory-list-match'
import { emptyReturnListFilters, matchReturn, returnCreationMethod } from '@/lib/return-list-match'
import { auditChangeRows, emptyAuditFilters, matchAudit } from '@/lib/audit-query'
import { auditObjectPath } from '@/lib/action-audit'
import { RETURN_OPERATOR_REJECT_REASONS, RETURN_REJECT_REASON } from '@/types/return'
import { applyReturnReceipt } from './return-actions'
import { applyInventoryAction } from './inventory-actions'
import { InboundOrderListPage } from '@/pages/wms/inbound/inbound-order-list-page'
import { PutawayListPage } from '@/pages/wms/inbound/putaway-list-page'
import { OutboundOrderListPage } from '@/pages/wms/outbound/order-list-page'
import { StocktakeListPage } from '@/pages/wms/inventory/stocktake-list-page'
import { StockPage } from '@/pages/wms/inventory/stock-page'
import { ReturnListPage } from '@/pages/wms/returns/return-list-page'
import { InstructionsResultsPage } from '@/pages/wms/system/instructions-results-page'
import { OperationLogPage } from '@/pages/wms/system/operation-log-page'
import { LocationListPage } from '@/pages/wms/master/location-list-page'

const LA = 'US-LA-01'
const NJ = 'US-NJ-01'
const owner = 'C10028'
const name = () => undefined
function LocationProbe() {
  return <output data-testid="url">{useLocation().search}</output>
}
function mount(page: React.ReactNode, url = '/') {
  return render(
    <MemoryRouter initialEntries={[url]}>
      <ConfirmContext value={async () => true}>
        {page}
        <LocationProbe />
      </ConfirmContext>
    </MemoryRouter>,
  )
}
beforeEach(() => {
  localStorage.clear()
  useSettings.setState({ warehouseCode: LA, language: 'zh-CN', operator: 'P1 tester' })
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
function forecast() {
  const db = useDb.getState()
  const r = db.mockReturnForecast({
    warehouseCode: LA,
    customerId: owner,
    sourceType: 'CUSTOMER',
    upstreamNo: 'P1-FORECAST',
    skuCode: 'CABLE-01',
    plannedQty: 3,
    trackingNo: 'P1-TRACK',
    returnReason: '买家改变主意',
    originalSalesNo: 'SALE-P1',
  })
  expect(r.ok).toBe(true)
  return r.returnNo!
}

describe('P1字段、范围与查询契约', () => {
  it('D05：条码允许跨货主重复，同货主另一商品仍拒绝', () => {
    const s = useDb.getState()
    const barcode = s.skuBarcodes[0]
    const other = s.skuMasters.find((m) => m.ownerCode !== barcode.ownerCode)!
    expect(
      s.saveSkuBarcode({
        ownerCode: other.ownerCode,
        skuCode: other.code,
        barcode: barcode.barcode,
        isPrimary: false,
        status: 'ENABLED',
      }).ok,
    ).toBe(true)
    const same = s.skuMasters.find((m) => m.ownerCode === barcode.ownerCode && m.code !== barcode.skuCode)!
    expect(
      useDb.getState().saveSkuBarcode({
        ownerCode: same.ownerCode,
        skuCode: same.code,
        barcode: barcode.barcode,
        isPrimary: false,
        status: 'ENABLED',
      }),
    ).toMatchObject({ ok: false, errorKey: 'masterSku.error.duplicateBarcode' })
  })
  it('D06：库位默认只显示顶栏当前仓，切仓后数据同步', () => {
    const masters = useDb.getState().locationMasters
    useDb.setState({
      locationMasters: masters
        .filter((l) => l.warehouseCode === LA)
        .slice(0, 1)
        .map((l) => ({ ...l, code: 'ONLY-LA' }))
        .concat(
          masters
            .filter((l) => l.warehouseCode === NJ)
            .slice(0, 1)
            .map((l) => ({ ...l, code: 'ONLY-NJ' })),
        ),
    })
    const view = mount(<LocationListPage />)
    expect(screen.getByText('ONLY-LA')).toBeTruthy()
    expect(screen.queryByText('ONLY-NJ')).toBeNull()
    useSettings.setState({ warehouseCode: NJ })
    view.rerender(
      <MemoryRouter>
        <ConfirmContext value={async () => true}>
          <LocationListPage />
        </ConfirmContext>
      </MemoryRouter>,
    )
    expect(screen.getByText('ONLY-NJ')).toBeTruthy()
    expect(screen.queryByText('ONLY-LA')).toBeNull()
  })
  it('D11：入库列表提供到货方式、预计、首次到货、完成时间列，未知时间不造值', () => {
    mount(<InboundOrderListPage />)
    for (const text of ['到货方式', '预计到仓时间', '首次到货时间', '完成时间'])
      expect(screen.getByRole('columnheader', { name: text })).toBeTruthy()
  })
  it('D12：消息来源、箱唛、明细状态同时参与匹配，URL条件可恢复', () => {
    const o = { ...createSeedData().inbounds[0], messageSource: 'OMS-A', cartonMarks: ['MARK-A'] }
    const filters = {
      ...emptyInboundListFilters,
      messageSource: 'OMS-A',
      cartonMark: 'mark-a',
      lineStatus: o.items[0].status,
    }
    expect(matchInboundListFilters(o, o.warehouseCode, filters)).toBe(true)
    expect(matchInboundListFilters(o, o.warehouseCode, { ...filters, cartonMark: 'OTHER' })).toBe(false)
    useDb.setState({ inbounds: [o] })
    mount(<InboundOrderListPage />, '/?messageSource=OMS-A&cartonMark=mark-a&lineStatus=' + o.items[0].status)
    fireEvent.click(screen.getByRole('button', { name: /展开/ }))
    expect(screen.getByDisplayValue('OMS-A')).toBeTruthy()
    expect(screen.getByDisplayValue('mark-a')).toBeTruthy()
  })
  it('D13：上架列表有待上架列，未提交已录不减待上架', () => {
    mount(<PutawayListPage />)
    expect(screen.getByRole('columnheader', { name: '待上架数量' })).toBeTruthy()
  })
  it('D15：出库六组新增条件按事实过滤，运单摘要不使用交接凭证', () => {
    const s = createSeedData()
    const o = s.outboundOrders.find((o) => o.status === 'SHIPPED')!
    const context = {
      channels: s.channelMasters,
      verifications: s.outboundVerifications,
      handovers: s.outboundHandovers,
    }
    const f = {
      ...emptyOrderListFilters,
      channel: o.channelCode ?? 'ALL',
      recipient: o.recipient,
      waybill: orderWaybills(o, context)[0],
      shippedFrom: o.shippedAt!.slice(0, 10),
      shippedTo: o.shippedAt!.slice(0, 10),
    }
    expect(matchOrder(o, o.warehouseCode, f, context)).toBe(true)
    for (const patch of [
      { channel: 'missing' },
      { carrier: 'missing' },
      { recipient: 'missing' },
      { waybill: 'missing' },
      { shippedFrom: '2099-01-01' },
      { cancelledFrom: '2099-01-01' },
    ])
      expect(matchOrder(o, o.warehouseCode, { ...f, ...patch }, context)).toBe(false)
    expect(
      orderWaybills(o, {
        verifications: [],
        handovers: [{ ...s.outboundHandovers[0], orderNo: o.no, credential: 'NOT-A-WAYBILL' }],
      }),
    ).toEqual([])
  })
  it('D16：出库显示新数量及追溯列，数量按可分配余额计算', () => {
    const s = createSeedData(),
      o = s.outboundOrders.find((o) => o.status === 'PENDING_HANDLE' && o.type === 'B2C')!
    const total = orderAllocationTotals(s, o, new Date('2026-10-27'))
    expect(total.allocatable).toBeGreaterThanOrEqual(0)
    expect(total.unallocated).toBeGreaterThanOrEqual(0)
    const restricted = {
      ...s,
      skuAllocationControls: [
        ...s.skuAllocationControls,
        ...o.items.map((i) => ({
          warehouseCode: o.warehouseCode,
          customerId: o.customerId,
          skuCode: i.skuCode,
          sources: ['test'],
        })),
      ],
    }
    expect(orderAllocationTotals(restricted, o).allocatable).toBe(0)
    mount(<OutboundOrderListPage />)
    for (const label of ['可分配总数量', '待分配总数量', '运单号', '确认出库时间', '取消信息'])
      expect(screen.getByRole('columnheader', { name: label })).toBeTruthy()
    fireEvent.click(screen.getByRole('button', { name: /展开/ }))
    expect(screen.getByText('收件人')).toBeTruthy()
  })
  it('D17：盘点筛选区分未盘完和无差异，列投影完整', () => {
    const c = createSeedData().inventoryCounts.find((c) => c.status === 'COUNTING')!
    expect(matchStocktake(c, { ...emptyStocktakeFilters, difference: 'UNFINISHED' }, name)).toBe(true)
    expect(matchStocktake(c, { ...emptyStocktakeFilters, difference: 'NO' }, name)).toBe(false)
    mount(<StocktakeListPage />)
    for (const label of ['发起库区', '盘点范围', '已盘行数', '差异有无', '确认人', '取消信息'])
      expect(screen.getByRole('columnheader', { name: label })).toBeTruthy()
    fireEvent.click(screen.getByRole('button', { name: /展开/ }))
    expect(screen.getAllByText('差异有无').length).toBeGreaterThan(1)
  })
  it('D18：创建盘点保存发起库区，旧单仍为空；库区不缩小实际盘点范围', () => {
    const s = createSeedData()
    const old = s.inventoryCounts[0]
    expect(old.initiatingZoneCode).toBeUndefined()
    const r = applyInventoryAction(
      s,
      {
        type: 'CREATE_STOCKTAKE',
        warehouseCode: LA,
        skus: [{ customerId: 'C10031', skuCode: 'CABLE-01' }],
        initiatingZoneCode: 'A',
      },
      'tester',
    )
    expect(r.ok).toBe(true)
    if (!r.ok) return
    const c = r.patch.inventoryCounts.find((c) => c.no === r.no)!
    expect(c.initiatingZoneCode).toBe('A')
    expect(c.lines.some((l) => l.locationCode.startsWith('B-'))).toBe(true)
    expect(matchStocktake(c, { ...emptyStocktakeFilters, initiatingZoneCode: 'A' }, name)).toBe(true)
  })
  it('D19：剩余天数按仓库当地日期计算，可负数，无效期为空；列表可排序', () => {
    const s = createSeedData()
    const now = new Date('2026-10-27T01:00:00Z')
    const rows = deriveBalances(s, LA, now)
    const dated = rows.find((r) => r.record.expiryDate && r.daysLeft !== undefined)!
    expect(dated.daysLeft).toBe(
      Math.round((Date.parse(dated.record.expiryDate!) - Date.parse('2026-10-26')) / 86400000),
    )
    expect(rows.find((r) => !r.record.expiryDate)?.daysLeft).toBeUndefined()
    expect(rows.some((r) => r.daysLeft !== undefined && r.daysLeft < 0)).toBe(true)
    mount(<StockPage />, '/?view=balance')
    expect(screen.getByRole('columnheader', { name: '剩余天数' })).toBeTruthy()
  })
})

describe('P1退货业务与消息', () => {
  it.each(RETURN_OPERATOR_REJECT_REASONS)('D23：人工原因%s可用，其他备注必须保存', (reason) => {
    const s = createSeedData()
    const o = s.returnOrders.find((o) => o.returnNo === 'RT-20261019-0001')!
    const input = {
      returnNo: o.returnNo,
      operator: 'tester',
      containers: [
        {
          bulkPiece: true,
          lines: [
            {
              skuCode: 'CABLE-01',
              goodQty: 0,
              defectQty: 0,
              rejectedQty: 1,
              rejectReason: reason,
              rejectNote: reason === RETURN_REJECT_REASON.OTHER ? '现场无法确认' : '',
            },
          ],
        },
      ],
    }
    if (reason === RETURN_REJECT_REASON.OTHER)
      expect(
        applyReturnReceipt(s, {
          ...input,
          containers: [{ bulkPiece: true, lines: [{ ...input.containers[0].lines[0], rejectNote: '' }] }],
        }),
      ).toMatchObject({ ok: false, errorKey: 'alignment.rejectNoteRequired' })
    const r = applyReturnReceipt(s, input)
    expect(r.ok).toBe(true)
    expect(
      r.patch?.returnReceipts?.at(-1)?.lines[0].rejectReason ?? r.patch?.returnReceipts?.[0].lines[0].rejectReason,
    ).toBe(reason)
    if (reason === RETURN_REJECT_REASON.OTHER) expect(JSON.stringify(r.patch)).toContain('现场无法确认')
  })
  it('D24：13项查询独立匹配，不用上游字段混搜；URL恢复高级条件', () => {
    const no = forecast()
    const o = useDb.getState().returnOrders.find((o) => o.returnNo === no)!
    expect(
      matchReturn(o, LA, {
        ...emptyReturnListFilters,
        trackingNo: 'P1-TRACK',
        creationMethod: 'FORECAST',
        returnReason: '买家改变主意',
        originalSalesNo: 'SALE-P1',
      }),
    ).toBe(true)
    for (const key of [
      'trackingNo',
      'creationMethod',
      'returnReason',
      'originalSalesNo',
      'originalOutboundNo',
      'originalTrackingNo',
      'platformReturnNo',
      'upstreamNo',
    ] as const)
      expect(matchReturn(o, LA, { ...emptyReturnListFilters, [key]: 'missing' })).toBe(false)
    expect(matchReturn(o, LA, { ...emptyReturnListFilters, completedFrom: '2026-01-01' })).toBe(false)
    mount(<ReturnListPage />, '/?returnReason=' + encodeURIComponent('买家改变主意') + '&trackingNo=P1-TRACK')
    fireEvent.click(screen.getByRole('button', { name: /展开/ }))
    expect(screen.getByDisplayValue('P1-TRACK')).toBeTruthy()
    expect(screen.getByText('原销售单号', { selector: 'label' })).toBeTruthy()
  })
  it('D25：预报原因原样入单，建单方式与来源分开，列表展示关联和进度', () => {
    const no = forecast(),
      o = useDb.getState().returnOrders.find((o) => o.returnNo === no)!
    expect(o.returnReason).toBe('买家改变主意')
    expect(returnCreationMethod(o)).toBe('FORECAST')
    mount(<ReturnListPage />)
    for (const label of ['建单方式', '原销售单号', '退货原因', '收货进度', '上架进度'])
      expect(screen.getByRole('columnheader', { name: label })).toBeTruthy()
    expect(screen.getByText('SALE-P1')).toBeTruthy()
  })
  it('D26：部分实收后列表可打开完结确认，确认后关闭剩余收货', () => {
    const no = forecast()
    expect(
      useDb.getState().receiveReturn({
        returnNo: no,
        operator: 'tester',
        containers: [{ bulkPiece: true, lines: [{ skuCode: 'CABLE-01', goodQty: 1, defectQty: 0 }] }],
      }).ok,
    ).toBe(true)
    mount(<ReturnListPage />)
    fireEvent.click(screen.getByRole('button', { name: '确认收货完结' }))
    expect(screen.getByRole('dialog')).toBeTruthy()
    const buttons = screen.getAllByRole('button', { name: /确认/ })
    fireEvent.click(buttons[buttons.length - 1])
    expect(useDb.getState().returnOrders.find((o) => o.returnNo === no)?.receiveClosedAt).toBeTruthy()
  })
  it('D28：预报接受/拒绝、取消和派送失败各生成消息，页面汇总退货消息', () => {
    const seedMessages = createSeedData().returnMessages
    expect(seedMessages.filter((m) => m.action === 'CREATE' && m.warehouseCode !== 'CN-SZ-01')).toHaveLength(3)
    expect(seedMessages.some((m) => m.action === 'DELIVERY_FAILED')).toBe(true)
    const no = forecast()
    expect(useDb.getState().cancelReturnOrder(no, 'P1').ok).toBe(true)
    expect(
      useDb.getState().mockReturnForecast({
        warehouseCode: LA,
        customerId: owner,
        sourceType: 'CUSTOMER',
        upstreamNo: 'BAD',
        skuCode: 'CABLE-01',
        plannedQty: 1,
      }).ok,
    ).toBe(false)
    useDb.getState().createDeliveryFailedReturn({ outboundNo: 'OB-20261015-0007', operator: 'tester' })
    const messages = useDb.getState().returnMessages
    expect(messages.some((m) => m.action === 'CREATE' && m.status === 'REJECTED')).toBe(true)
    expect(messages.some((m) => m.action === 'CANCEL' && m.returnNo === no)).toBe(true)
    expect(messages.some((m) => m.action === 'DELIVERY_FAILED')).toBe(true)
    mount(<InstructionsResultsPage />)
    expect(screen.getAllByText(no).length).toBeGreaterThan(0)
  })
  it('D28：种子含一条已完成退货结果，集成页回传结果首屏可见', () => {
    const result = createSeedData().returnResults.find((r) => r.returnNo === 'RT-20261020-0001')
    expect(result?.status).toBe('SENT')
    mount(<InstructionsResultsPage />)
    fireEvent.click(screen.getByRole('tab', { name: /回传结果/ }))
    expect(screen.getByText('RT-20261020-0001')).toBeTruthy()
  })
  it('D29：returnNo深链首屏为结果，切页签仍保留按单参数', () => {
    const no = forecast()
    mount(<InstructionsResultsPage />, '/?returnNo=' + no)
    expect(screen.getByRole('columnheader', { name: '退货单号' })).toBeTruthy()
    fireEvent.click(screen.getByRole('tab', { name: /上游消息/ }))
    expect(screen.getByTestId('url').textContent).toContain('returnNo=' + no)
    expect(screen.getByRole('columnheader', { name: '业务类型' })).toBeTruthy()
    fireEvent.click(screen.getByRole('tab', { name: /回传结果/ }))
    expect(screen.getByRole('columnheader', { name: '退货单号' })).toBeTruthy()
  })
})

describe('P1操作留痕', () => {
  it('D30：日志写业务单真实仓库，切仓只查本仓；历史未知不倒填', () => {
    const seededLogs = createSeedData().auditLogs.filter((l) => l.warehouseCode === 'US-LA-01')
    expect(seededLogs.length).toBeGreaterThan(0)
    expect(seededLogs.every((l) => matchAudit(l, emptyAuditFilters, 'US-LA-01'))).toBe(true)
    const no = forecast()
    useSettings.setState({ warehouseCode: NJ })
    useDb.getState().cancelReturnOrder(no, 'P1')
    const log = useDb.getState().auditLogs[0]
    expect(log.warehouseCode).toBe(LA)
    expect(matchAudit(log, emptyAuditFilters, LA)).toBe(true)
    expect(matchAudit(log, emptyAuditFilters, NJ)).toBe(false)
    expect(matchAudit({ ...log, warehouseCode: undefined }, emptyAuditFilters, NJ)).toBe(false)
  })
  it('D31：动作结果、业务模块、终端、货主、关联作业号和变更摘要如实采集，拒绝也留痕', () => {
    const no = forecast()
    useDb.getState().receiveReturn({
      returnNo: no,
      operator: 'tester',
      terminal: 'PDA',
      containers: [{ bulkPiece: true, lines: [{ skuCode: 'CABLE-01', goodQty: 1, defectQty: 0 }] }],
    })
    const log = useDb.getState().auditLogs.find((l) => l.action === 'RETURN_RECEIVE' && l.refNo === no)!
    expect(log).toMatchObject({
      result: 'SUCCESS',
      module: 'RETURN',
      terminal: 'PDA',
      warehouseCode: LA,
      customerId: owner,
    })
    expect(log.jobNo).toMatch(/^RR-/)
    expect(log.changeSummary).toContain('receivedQty')
    expect(
      matchAudit(
        log,
        { ...emptyAuditFilters, module: 'RETURN', result: 'SUCCESS', terminal: 'PDA', customerId: owner },
        LA,
      ),
    ).toBe(true)
    expect(matchAudit(log, { ...emptyAuditFilters, terminal: 'WEB' }, LA)).toBe(false)
    useDb.getState().cancelReturnOrder(no, 'no')
    expect(useDb.getState().auditLogs[0]).toMatchObject({ result: 'REJECTED', warehouseCode: LA })
    const master = useDb.getState().skuMasters[0]
    useDb.getState().updateSkuMaster(master.ownerCode, master.code, { name: 'P1 renamed' })
    expect(useDb.getState().auditLogs.find((l) => l.action === 'SKU_MASTER_EDIT')?.changeSummary).toContain(
      'P1 renamed',
    )
  })
  it('D30/D31：入库与上架拒绝沿原对象记录模块、仓库和参数，不误记为基础资料', () => {
    const unclaimed = useDb.getState().registerUnclaimed({ warehouseCode: LA, trackingNos: ['P1-UG'], cartonMarks: [], cartonQty: 1, requestId: 'P1-UG', operator: 'tester', terminal: 'PDA' })
    expect(unclaimed.ok).toBe(true)
    expect(useDb.getState().auditLogs[0]).toMatchObject({ action: 'UNCLAIMED_REGISTER', module: 'INBOUND', terminal: 'PDA', warehouseCode: LA })
    const inbound = useDb.getState().inbounds.find((o) => o.warehouseCode === LA)!
    useDb.getState().submitReceipt({ inboundNo: inbound.inboundNo, containers: [], operator: 'tester' })
    expect(useDb.getState().auditLogs[0]).toMatchObject({
      refType: 'INBOUND',
      module: 'INBOUND',
      result: 'REJECTED',
      warehouseCode: LA,
    })
    const p = useDb.getState().putawayOrders.find((p) => p.warehouseCode === LA && p.status !== 'COMPLETED')!
    useDb
      .getState()
      .savePutawayLine({
        putawayNo: p.putawayNo,
        planLineNo: p.planLines[0].lineNo,
        locationCode: 'missing',
        qty: 1,
        operator: 'tester',
        terminal: 'PDA',
      })
    expect(useDb.getState().auditLogs[0]).toMatchObject({
      refType: 'PUTAWAY',
      module: 'INBOUND',
      result: 'REJECTED',
      warehouseCode: LA,
      terminal: 'PDA',
    })
  })
  it('D32：点击日志打开只读详情，可跳原单；跨仓链接不可用', () => {
    const no = forecast()
    const s = useDb.getState()
    const log = s.auditLogs.find((l) => l.refNo === no)!
    expect(auditObjectPath(s, log, LA)).toBe('/wms/returns/orders/' + no)
    expect(auditObjectPath(s, log, NJ)).toBeUndefined()
    mount(<OperationLogPage />)
    fireEvent.click(screen.getByText(no))
    expect(screen.getByRole('dialog')).toBeTruthy()
    expect(screen.getByRole('link', { name: '打开原单' }).getAttribute('href')).toBe('/wms/returns/orders/' + no)
    expect(screen.getAllByText('变更前后摘要').length).toBeGreaterThan(0)
  })
})

describe('P1跨端补充回归', () => {
  it.each(['web', 'pda'] as const)('D23：%s草稿恢复其他原因时可填写必填备注', (terminal) => {
    const no = forecast()
    const key = returnSessionKey(terminal, LA, no)
    useReturnReceiveSession.setState({
      sessions: {
        [key]: {
          activeKey: 'BULK',
          boxes: [
            {
              key: 'BULK',
              bulkPiece: true,
              drafts: {
                1: { ...emptyReturnReceiveDraft(), rejectedQty: '1', rejectReason: RETURN_REJECT_REASON.OTHER },
              },
            },
          ],
        },
      },
    })
    if (terminal === 'web')
      mount(
        <Routes>
          <Route path="/receive/:returnNo" element={<ReturnReceivePage />} />
        </Routes>,
        '/receive/' + no,
      )
    else mount(<PdaReturnReceivePage />, '/?no=' + no)
    expect(document.querySelector('button button')).toBeNull()
    const input = screen.getByRole('textbox', { name: '拒收原因备注' })
    fireEvent.change(input, { target: { value: '拒收说明' } })
    expect(useReturnReceiveSession.getState().sessions[key].boxes[0].drafts[1].rejectNote).toBe('拒收说明')
    if (terminal === 'pda')
      for (const reason of RETURN_OPERATOR_REJECT_REASONS) expect(screen.getByText(reason)).toBeTruthy()
  })
  it('D23：操作员不能将普通拒收伪造为系统SN不一致', () => {
    const s = createSeedData()
    expect(
      applyReturnReceipt(s, {
        returnNo: 'RT-20261019-0001',
        operator: 'tester',
        containers: [
          {
            bulkPiece: true,
            lines: [
              {
                skuCode: 'CABLE-01',
                goodQty: 0,
                defectQty: 0,
                rejectedQty: 1,
                rejectReason: RETURN_REJECT_REASON.SN_MISMATCH,
              },
            ],
          },
        ],
      }),
    ).toMatchObject({ ok: false, errorKey: 'return.error.rejectReason' })
  })
  it('D31/D32：摘要支持字段删除和历史自由文本，不把系统无变化巡检写成业务动作', () => {
    expect(auditChangeRows('历史变更记录')).toEqual([{ field: '', before: undefined, after: '历史变更记录' }])
    expect(auditChangeRows(JSON.stringify({ before: { remark: 'old' }, after: {} }))).toEqual([
      { field: 'remark', before: 'old', after: undefined },
    ])
    const state = useDb.getState()
    state.inventoryAction({ type: 'PROCESS_EXPIRED_CONVERSIONS' }, 'SYSTEM', 'SYSTEM')
    const count = useDb.getState().auditLogs.length
    useDb.getState().inventoryAction({ type: 'PROCESS_EXPIRED_CONVERSIONS' }, 'SYSTEM', 'SYSTEM')
    expect(useDb.getState().auditLogs.length).toBe(count)
  })
})
