import { createCarrierMasters } from './carrier-masters'
import { createOutboundSeed, playOutboundSeedFlows } from './outbound-seed'
import { playInventorySeedFlows } from './inventory-seed'
import type { InventoryCount, StockMove } from '@/types/inventory'
import type { OutboundData } from '@/types/outbound'
import { createChannelMasters } from './channel-masters'
import { createCustomerMasters, customerMastersToLegacy } from './customer-masters'
import type {
  AuditLog,
  CarrierMaster,
  ChannelMaster,
  ContainerMaster,
  Customer,
  CustomerMaster,
  CurrencyCode,
  InboundOrder,
  InventoryLog,
  InventoryRecord,
  Location,
  LocationMaster,
  MasterPushMessage,
  ZoneMaster,
  Sku,
  SkuBarcode,
  SkuMaster,
  Warehouse,
  WarehouseMaster,
} from '@/types/wms'
import { createInboundDemoBundle } from './inbound-seed'
import {
  createLectureContainerSeeds,
  createLectureInboundBundle,
  createLectureInboundMessages,
  createLectureNewSkuRecords,
  createLectureSkuBarcodes,
  createLectureSkuMasters,
  createLectureSkus,
} from './inbound-lecture-seed'
import { createNewSkuSeed, createUnclaimedSeed } from './inbound-extra-seed'
import { createReturnSeed } from './return-seed'
import { createLocationMasters } from './location-masters'
import { createSkuMasters } from './sku-masters'
import { createWarehouseMasters } from './warehouse-masters'
import { createZoneMasters } from './zone-masters'
import { createContainerSeed } from './container-seed'
import { applySeedPutawayRuleRecommendations, createPutawayRules } from './seeds/putaway-rules'
import { containerIdOf } from '@/lib/container-id'
import { zoneTypeToLocationType } from '@/lib/location-master'
import type { InboundResult, NewSkuRecord, UnclaimedRecord } from '@/types/inbound'
import type { ReturnData } from '@/types/return'

/** 固定种子的伪随机数，保证每次重置后演示数据一致 */
function createRandom(seed: number) {
  let s = seed
  const next = () => {
    s = (s * 1664525 + 1013904223) % 4294967296
    return s / 4294967296
  }
  return {
    next,
    int: (min: number, max: number) => Math.floor(next() * (max - min + 1)) + min,
    pick: <T>(list: readonly T[]): T => list[Math.floor(next() * list.length)],
  }
}

const pad = (n: number, len = 4) => String(n).padStart(len, '0')

export const warehouses: Warehouse[] = [
  {
    code: 'US-LA-01',
    nameKey: 'warehouse.US-LA-01',
    countryCode: 'US',
    timezone: 'America/Los_Angeles',
    currency: 'USD',
    unitSystem: 'imperial',
    defaultReceiptMethod: 'CONTAINER',
    receivingStagingLocation: 'STAGE-IN-01',
    outboundStagingLocation: 'STAGE-OUT-01',
  },
  {
    code: 'US-NJ-01',
    nameKey: 'warehouse.US-NJ-01',
    countryCode: 'US',
    timezone: 'America/New_York',
    currency: 'USD',
    unitSystem: 'imperial',
    defaultReceiptMethod: 'CONTAINER',
    receivingStagingLocation: 'STAGE-IN-01',
    outboundStagingLocation: 'STAGE-OUT-01',
  },
  {
    code: 'DE-FRA-01',
    nameKey: 'warehouse.DE-FRA-01',
    countryCode: 'DE',
    timezone: 'Europe/Berlin',
    currency: 'EUR',
    unitSystem: 'metric',
    defaultReceiptMethod: 'LTL',
    receivingStagingLocation: 'STAGE-IN-01',
    outboundStagingLocation: 'STAGE-OUT-01',
  },
  {
    code: 'HK-WH-01',
    nameKey: 'warehouse.HK-WH-01',
    countryCode: 'HK',
    timezone: 'Asia/Hong_Kong',
    currency: 'HKD',
    unitSystem: 'metric',
    defaultReceiptMethod: 'EXPRESS',
    receivingStagingLocation: 'STAGE-IN-01',
    outboundStagingLocation: 'STAGE-OUT-01',
  },
]

export const customerMasters = createCustomerMasters()
export const customers: Customer[] = customerMastersToLegacy(customerMasters)

/** 汇率：1 单位外币 = x CNY（演示用固定汇率） */
export const exchangeRatesToCny: Record<CurrencyCode, number> = {
  CNY: 1,
  HKD: 0.91,
  USD: 7.12,
  EUR: 7.78,
  GBP: 9.05,
  JPY: 0.048,
}

const productNames: Record<string, string[]> = {
  'SELF-001': ['自营标准件样品', '自营大件样品'],
  C10028: [
    'USB-C Charger 65W',
    'Magnetic Power Bank 10000mAh',
    'Braided Lightning Cable 2m',
    'Wireless Earbuds Pro',
    'Car Phone Mount',
  ],
  C10031: [
    'Linen Throw Pillow Cover',
    'Ceramic Plant Pot Set',
    'LED Desk Lamp',
    'Bamboo Storage Box',
    'Blackout Curtain 52x84',
  ],
  C10045: [
    'Automatic Pet Feeder 4L',
    'Cat Scratching Post',
    'Dog Chew Toy Set',
    'Pet Grooming Brush',
    'Collapsible Dog Bowl',
  ],
  C10052: [
    'Vitamin C Serum 30ml',
    'Hair Straightener Brush',
    'Makeup Brush Set 12pcs',
    'Facial Cleansing Device',
    'LED Makeup Mirror',
  ],
  C10067: [
    'Hiking Backpack 40L',
    'Camping Lantern',
    'Trekking Poles Pair',
    'Insulated Water Bottle 1L',
    'Folding Camp Chair',
  ],
  C10073: [
    'Magnetic Building Tiles 60pcs',
    'RC Stunt Car',
    'Kids Drawing Tablet',
    'Plush Dinosaur 30cm',
    'Wooden Puzzle Set',
  ],
}

function buildSkus(): Sku[] {
  const r = createRandom(7)
  const list: Sku[] = []
  customers.forEach((c) => {
    const names = productNames[c.id]
    if (!names?.length) return
    names.forEach((name, i) => {
      const sku: Sku = {
        code: `${c.code}-${pad(i + 1, 3)}`,
        customerId: c.id,
        name,
        barcode: `69${pad(r.int(10000, 99999), 5)}${pad(r.int(100000, 999999), 6)}`,
        weightG: r.int(80, 2400),
        lengthCm: r.int(8, 60),
        widthCm: r.int(6, 40),
        heightCm: r.int(3, 30),
        declaredValue: { amount: r.int(3, 80) + 0.99, currency: 'USD' },
      }
      // 演示海外仓字段（不影响现有 seed 结构）
      if (c.code === 'ANKR' && i < 2) {
        sku.fnsku = `X00${pad(r.int(100000, 999999), 6)}`
        sku.asin = `B0${pad(r.int(10000000, 99999999), 8)}`
      }
      list.push(sku)
    })
  })
  return list
}

function buildLocations(): Location[] {
  const list: Location[] = []
  warehouses.forEach((w) => {
    list.push({ code: 'STAGE-IN-01', warehouseCode: w.code, zone: 'STAGE', type: 'STAGING' })
    list.push({ code: 'DEFECT-01', warehouseCode: w.code, zone: 'DEFECT', type: 'DEFECT' })
    /** 异常处理库位：无主货、超收等没有入账的实物统一放这里（不参与库存，也不作上架目标） */
    list.push({ code: 'EX-01-01', warehouseCode: w.code, zone: 'EXCEPTION', type: 'EXCEPTION' })
    list.push({ code: 'EX-01-02', warehouseCode: w.code, zone: 'EXCEPTION', type: 'EXCEPTION' })
    ;['A', 'B', 'C'].forEach((zone) => {
      for (let row = 1; row <= 4; row++) {
        for (let level = 1; level <= 3; level++) {
          list.push({
            code: `${zone}-${pad(row, 2)}-${pad(level, 2)}`,
            warehouseCode: w.code,
            zone,
            type: zone === 'A' ? 'PICK' : 'STORAGE',
          })
        }
      }
    })
  })
  return list
}

export interface SeedData extends OutboundData, ReturnData {
  warehouses: Warehouse[]
  warehouseMasters: WarehouseMaster[]
  zoneMasters: ZoneMaster[]
  locationMasters: LocationMaster[]
  /** 上架规则（业务规则 → 上架规则） */
  putawayRules: import('@/types/putaway-rule').PutawayRule[]
  carrierMasters: CarrierMaster[]
  channelMasters: ChannelMaster[]
  customerMasters: CustomerMaster[]
  customers: Customer[]
  skus: Sku[]
  skuMasters: SkuMaster[]
  skuBarcodes: SkuBarcode[]
  locations: Location[]
  inbounds: InboundOrder[]
  receiptRecords: import('@/types/inbound').ReceiptRecord[]
  putawayOrders: import('@/types/inbound').PutawayOrder[]
  inboundExceptions: import('@/types/inbound').InboundException[]
  inboundMessages: import('@/types/inbound').InboundMessage[]
  inboundResults: import('@/types/inbound').InboundResult[]
  newSkuRecords: NewSkuRecord[]
  unclaimedRecords: UnclaimedRecord[]
  /** 仓库级SN身份，与批次库位数量独立 */
  serialStocks?: import('@/lib/serial-stock').SerialStock[]
  inventory: InventoryRecord[]
  inventoryLogs: InventoryLog[]
  /** 盘点单 */
  inventoryCounts: InventoryCount[]
  /** 移库作业 */
  stockMoves: StockMove[]
  auditLogs: AuditLog[]
  masterMessages: MasterPushMessage[]
  containers: ContainerMaster[]
}

export function createSeedData(): SeedData {
  const customerMasters = createCustomerMasters()
  const customersList = customerMastersToLegacy(customerMasters)
  const baseSkus = buildSkus()
  const { skuMasters, skuBarcodes } = createSkuMasters(customers, baseSkus)
  /** 第7讲演示商品单独维护，避免被旧 skus 投影覆盖掉批次、SN、电池等仓内属性 */
  const lectureSkus = createLectureSkus()
  const skus = [...baseSkus, ...lectureSkus]
  skuMasters.push(...createLectureSkuMasters())
  skuBarcodes.push(...createLectureSkuBarcodes())
  const zoneMasters = createZoneMasters()
  const locationMasters = createLocationMasters()
  const putawayRules = createPutawayRules()
  const locations = buildLocations()
  /** 主数据样例货位同步投影到作业库位，保证“资料里能看到的货位”也能被上架/盘点引用 */
  locationMasters.forEach((m) => {
    if (!locations.some((l) => l.warehouseCode === m.warehouseCode && l.code === m.code)) {
      locations.push({
        code: m.code,
        warehouseCode: m.warehouseCode,
        zone: m.zoneCode,
        type: zoneTypeToLocationType(m.zoneType),
        status: m.status,
      })
    }
  })
  const inventory: InventoryRecord[] = []
  const inventoryLogs: InventoryLog[] = []
  const inboundBundle = createInboundDemoBundle()
  const lectureBundle = createLectureInboundBundle()
  const allInboundBundle = {
    inbounds: [...inboundBundle.inbounds, ...lectureBundle.inbounds],
    receiptRecords: [...inboundBundle.receiptRecords, ...lectureBundle.receiptRecords],
    putawayOrders: [...inboundBundle.putawayOrders, ...lectureBundle.putawayOrders],
    inboundExceptions: [...inboundBundle.inboundExceptions, ...lectureBundle.inboundExceptions],
  }
  const inbounds: InboundOrder[] = [...allInboundBundle.inbounds]
  const receiptRecords = allInboundBundle.receiptRecords.map((receipt) => ({
    ...receipt,
    lines: receipt.lines.map((line) => ({
      ...line,
      containerId: line.containerId ?? containerIdOf(receipt.warehouseCode, line.containerNo),
    })),
  }))
  const putawayOrders = allInboundBundle.putawayOrders.map((order) => ({
    ...order,
    containerId: order.containerId ?? containerIdOf(order.warehouseCode, order.containerNo),
  }))
  const inboundExceptions = [...allInboundBundle.inboundExceptions]
  const inboundMessages: import('@/types/inbound').InboundMessage[] = createLectureInboundMessages()
  const inboundResults: InboundResult[] = inbounds
    .filter((o) => o.status === 'COMPLETED')
    .map((o) => ({
      inboundNo: o.inboundNo,
      upstreamNo: o.upstreamNo,
      status: 'SENT' as const,
      attempts: 1,
      items: o.items.map((l) => ({
        skuCode: l.skuCode,
        receivedQty: l.receivedQty,
        rejectedQty: l.rejectedQty,
        putawayQty: l.putawayQty,
      })),
      at: o.completedAt ?? o.updatedAt,
    }))
  const newSkuRecords = [...createNewSkuSeed(), ...createLectureNewSkuRecords()]
  const unclaimedRecords = createUnclaimedSeed()
  const auditLogs: AuditLog[] = []

  // 库存按子记录推导：已提交上架单 → 目标库位；已收未上架余量 → 收货暂存库位（不良品品质锁定）
  const inventoryIndex = new Map<string, number>()
  const addInventory = (row: {
    warehouseCode: string
    locationCode: string
    customerId: string
    skuCode: string
    qualityType: InventoryRecord['qualityType']
    qty: number
    lockedQty: number
    at: string
    containerId?: string
    batchNo?: string
    productionDate?: string
    expiryDate?: string
    /** SN 商品随落位带上序列号，出库按件拣货时才对得上实物 */
    serialNos?: string[]
  }) => {
    if (row.qty <= 0) return
    const key = [
      row.warehouseCode,
      row.locationCode,
      row.customerId,
      row.skuCode,
      row.qualityType,
      row.containerId ?? '',
      row.batchNo ?? '',
      row.productionDate ?? '',
      row.expiryDate ?? '',
    ].join('::')
    const idx = inventoryIndex.get(key)
    if (idx !== undefined) {
      const prev = inventory[idx]
      inventory[idx] = {
        ...prev,
        onHandQty: prev.onHandQty + row.qty,
        lockedQty: prev.lockedQty + row.lockedQty,
        ...(row.serialNos?.length ? { serialNos: [...(prev.serialNos ?? []), ...row.serialNos] } : {}),
      }
      return
    }
    inventoryIndex.set(key, inventory.length)
    inventory.push({
      id: `INV-SEED-${inventory.length + 1}`,
      warehouseCode: row.warehouseCode,
      locationCode: row.locationCode,
      containerId: row.containerId,
      customerId: row.customerId,
      skuCode: row.skuCode,
      qualityType: row.qualityType,
      batchNo: row.batchNo,
      productionDate: row.productionDate,
      expiryDate: row.expiryDate,
      onHandQty: row.qty,
      lockedQty: row.lockedQty,
      firstInboundAt: row.at,
      ...(row.serialNos?.length ? { serialNos: [...row.serialNos] } : {}),
    })
  }

  putawayOrders
    .filter((p) => p.status === 'COMPLETED')
    .forEach((p) => {
      p.actualLines
        .filter((a) => a.submitted)
        .forEach((a) => {
          addInventory({
            warehouseCode: p.warehouseCode,
            locationCode: a.locationCode,
            containerId: p.containerId ?? containerIdOf(p.warehouseCode, p.containerNo),
            customerId: p.customerId,
            skuCode: a.skuCode,
            qualityType: p.qualityType,
            batchNo: p.planLines.find((l) => l.lineNo === a.planLineNo)?.batchNo,
            productionDate: p.planLines.find((l) => l.lineNo === a.planLineNo)?.productionDate,
            expiryDate: p.planLines.find((l) => l.lineNo === a.planLineNo)?.expiryDate,
            qty: a.qty,
            lockedQty: p.qualityType === 'DEFECTIVE' ? a.qty : 0,
            at: p.submittedAt ?? p.createdAt,
            serialNos: a.serialNos,
          })
        })
    })

  receiptRecords.forEach((receipt) => {
    const stagingCode = receipt.stagingLocationCode
    const receiptPutaways = putawayOrders.filter((p) => p.receiptNo === receipt.receiptNo)
    receipt.lines.forEach((line) => {
      const containerId = line.containerId ?? containerIdOf(receipt.warehouseCode, line.containerNo)
      ;(['GOOD', 'DEFECTIVE'] as const).forEach((qualityType) => {
        const qty = qualityType === 'GOOD' ? line.goodQty : line.defectQty
        const done = receiptPutaways
          .filter(
            (p) =>
              (p.containerId ?? containerIdOf(p.warehouseCode, p.containerNo)) === containerId &&
              p.qualityType === qualityType,
          )
          .flatMap((p) =>
            p.actualLines.filter((a) => {
              const plan = p.planLines.find((candidate) => candidate.lineNo === a.planLineNo)
              return (
                a.submitted &&
                a.skuCode === line.skuCode &&
                plan?.batchNo === line.batchNo &&
                plan?.productionDate === line.productionDate &&
                plan?.expiryDate === line.expiryDate
              )
            }),
          )
          .reduce((n, a) => n + a.qty, 0)
        const left = Math.max(0, qty - done)
        addInventory({
          warehouseCode: receipt.warehouseCode,
          locationCode: stagingCode,
          customerId: receipt.customerId,
          skuCode: line.skuCode,
          qualityType,
          qty: left,
          lockedQty: qualityType === 'DEFECTIVE' ? left : 0,
          at: receipt.receivedAt,
          containerId,
          batchNo: line.batchNo,
          productionDate: line.productionDate,
          expiryDate: line.expiryDate,
          /** SN 商品已收未上架时，序列号也要留在暂存库存上，上架提交才跟着移到目标位 */
          serialNos: qualityType === 'GOOD' ? line.goodSerialNos : line.defectSerialNos,
        })
      })
    })
  })

  const containerLocations = new Map<string, Set<string>>()
  const completedContainerIds = new Set<string>()
  putawayOrders.forEach((order) => {
    const containerId = order.containerId ?? containerIdOf(order.warehouseCode, order.containerNo)
    if (!containerId) return
    if (order.status !== 'COMPLETED') return
    completedContainerIds.add(containerId)
    const locationsForContainer = containerLocations.get(containerId) ?? new Set<string>()
    order.actualLines.filter((line) => line.submitted).forEach((line) => locationsForContainer.add(line.locationCode))
    containerLocations.set(containerId, locationsForContainer)
  })
  const splitContainerIds = new Set(
    [...containerLocations]
      .filter(
        ([id, locationsForContainer]) =>
          completedContainerIds.has(id) &&
          putawayOrders
            .filter((order) => (order.containerId ?? containerIdOf(order.warehouseCode, order.containerNo)) === id)
            .every((order) => order.status === 'COMPLETED') &&
          locationsForContainer.size > 1,
      )
      .map(([id]) => id),
  )
  if (splitContainerIds.size) {
    inventory.forEach((row) => {
      if (row.containerId && splitContainerIds.has(row.containerId)) row.containerId = undefined
    })
  }

  inbounds.sort((a, b) => b.createdAt.localeCompare(a.createdAt))

  // 少量历史审计记录，便于详情页演示
  inbounds
    .filter((o) => o.status === 'COMPLETED')
    .slice(0, 3)
    .forEach((o) => {
      auditLogs.push({
        id: `AUD-SEED-${o.inboundNo}-PUT`,
        refType: 'INBOUND',
        refNo: o.inboundNo,
        action: 'PUTAWAY',
        actionName: '上架',
        module: 'INBOUND',
        result: 'SUCCESS',
        terminal: 'SYSTEM',
        warehouseCode: o.warehouseCode,
        customerId: o.customerId,
        operator: 'system',
        detail: o.items.map((i) => `${i.skuCode}×${i.putawayQty}`).join(', '),
        createdAt: o.updatedAt,
      })
    })

  const beforeOutbound: SeedData = {
    ...createOutboundSeed(
      inventory,
      locations,
      skuMasters,
      warehouses.map((w) => w.code),
    ),
    warehouses,
    warehouseMasters: createWarehouseMasters(),
    zoneMasters,
    locationMasters,
    putawayRules,
    carrierMasters: createCarrierMasters(),
    channelMasters: createChannelMasters(),
    customerMasters,
    customers: customersList,
    skus,
    skuMasters,
    skuBarcodes,
    locations,
    inbounds,
    receiptRecords,
    putawayOrders,
    inboundExceptions,
    inboundMessages,
    inboundResults,
    returnMessages: [],
    returnOrders: [],
    returnReceipts: [],
    returnExceptions: [],
    returnResults: [],
    newSkuRecords,
    unclaimedRecords,
    inventory,
    inventoryLogs,
    inventoryCounts: [],
    stockMoves: [],
    auditLogs,
    masterMessages: [],
    /** 先放入空闲/停用/已释放容器样例，再由收货和上架记录回放生成作业容器 */
    containers: createLectureContainerSeeds(),
  }
  beforeOutbound.containers = createContainerSeed(beforeOutbound)
  const withOutbound = playOutboundSeedFlows(beforeOutbound)
  withOutbound.returnOrders = createReturnSeed(withOutbound)
  // 已完成退货样例：供系统集成“回传结果”和退货详情首屏演示，不依赖用户先手动走完整条链。
  const completedReturnNo = 'RT-20261020-0001'
  const completedReturnAt = '2026-10-20T10:00:00.000Z'
  const completedReturn: ReturnData['returnOrders'][number] = {
    returnNo: completedReturnNo,
    warehouseCode: 'US-LA-01',
    customerId: 'C10028',
    sourceType: 'CUSTOMER',
    upstreamNo: 'OMS-RT-20261020-0001',
    creationMethod: 'FORECAST',
    trackingNo: '1Z999AA10123456704',
    returnReason: '客户尺码不合适',
    status: 'COMPLETED',
    items: [
      {
        lineNo: 1,
        skuCode: 'CABLE-01',
        plannedQty: 2,
        receivedQty: 2,
        goodQty: 2,
        defectQty: 0,
        rejectedQty: 0,
        putawayQty: 2,
        status: 'COMPLETED',
      },
    ],
    receiveClosedBy: 'Lily Chen',
    receiveClosedAt: completedReturnAt,
    createdAt: '2026-10-20T08:00:00.000Z',
    updatedAt: completedReturnAt,
    completedAt: completedReturnAt,
  }
  withOutbound.returnOrders.push(completedReturn)
  withOutbound.returnReceipts.push({
    receiptNo: 'RR-20261020-0001',
    returnNo: completedReturnNo,
    warehouseCode: 'US-LA-01',
    customerId: 'C10028',
    stagingLocationCode: 'STAGE-IN-01',
    operator: 'Lily Chen',
    receivedAt: completedReturnAt,
    lines: [
      {
        lineNo: 1,
        returnLineNo: 1,
        skuCode: 'CABLE-01',
        receivedQty: 2,
        rejectedQty: 0,
        goodQty: 2,
        defectQty: 0,
      },
    ],
  })
  withOutbound.returnResults.push({
    sequence: 1,
    returnNo: completedReturnNo,
    upstreamNo: completedReturn.upstreamNo,
    sourceType: 'CUSTOMER',
    sourceAssociationNo: completedReturn.upstreamNo,
    status: 'SENT',
    attempts: 1,
    items: [
      {
        skuCode: 'CABLE-01',
        plannedQty: 2,
        receivedQty: 2,
        goodQty: 2,
        defectQty: 0,
        rejectedQty: 0,
        shortQty: 0,
        putawayQty: 2,
      },
    ],
    at: completedReturnAt,
  })
  withOutbound.returnMessages = withOutbound.returnOrders.map((order, index) => ({
    id: `RMSG-20261019-${String(index + 1).padStart(4, '0')}`,
    at: order.createdAt,
    action: order.sourceType === 'DELIVERY_FAILED' ? 'DELIVERY_FAILED' : 'CREATE',
    status: 'ACCEPTED',
    warehouseCode: order.warehouseCode,
    customerId: order.customerId,
    upstreamNo: order.upstreamNo,
    returnNo: order.returnNo,
  }))
  const seeded = playInventorySeedFlows(withOutbound)
  const completedReturnPutaway: SeedData['putawayOrders'][number] = {
    putawayNo: 'PA-20261020-0001',
    sourceType: 'RETURN',
    sourceNo: completedReturnNo,
    warehouseCode: 'US-LA-01',
    customerId: 'C10028',
    receiptNo: 'RR-20261020-0001',
    stagingLocationCode: 'STAGE-IN-01',
    qualityType: 'GOOD',
    status: 'COMPLETED',
    planLines: [
      {
        lineNo: 1,
        receiptLineNo: 1,
        skuCode: 'CABLE-01',
        planQty: 2,
        suggestedLocationCode: 'A-01-01',
      },
    ],
    actualLines: [
      {
        lineNo: 1,
        planLineNo: 1,
        locationCode: 'A-01-01',
        skuCode: 'CABLE-01',
        qty: 2,
        submitted: true,
      },
    ],
    createdAt: completedReturnAt,
    submittedAt: completedReturnAt,
    submittedBy: 'Lily Chen',
  }
  // 零库存演示：0件期初余额，无预占、无作业，不伪造收发或调整流水。
  const zeroOwner = seeded.customerMasters.find((c) => c.id === 'C10031')!
  const zeroMaster = {
    ...seeded.skuMasters.find((m) => m.customerId === zeroOwner.id)!,
    code: 'ZERO-DEMO-01',
    name: '零库存演示商品',
    primaryBarcode: 'ZERO-DEMO-01',
    snEnabled: false,
    batchEnabled: false,
    expiryEnabled: false,
  }
  seeded.skuMasters.push(zeroMaster)
  seeded.skus.push({
    ...seeded.skus[0],
    customerId: zeroOwner.id,
    code: zeroMaster.code,
    name: zeroMaster.name,
    barcode: zeroMaster.primaryBarcode,
  })
  seeded.inventory.push({
    id: 'INV-ZERO-DEMO-01',
    warehouseCode: 'US-LA-01',
    customerId: zeroOwner.id,
    skuCode: zeroMaster.code,
    locationCode: 'B-01-02',
    qualityType: 'GOOD',
    onHandQty: 0,
    lockedQty: 0,
    allocatedQty: 0,
    firstInboundAt: '',
  })
  const allPutawayOrders = [...seeded.putawayOrders, completedReturnPutaway]
  const containers = createContainerSeed({ ...seeded, putawayOrders: allPutawayOrders })
  const seededPutawayOrders = applySeedPutawayRuleRecommendations(allPutawayOrders, {
    putawayRules,
    locations: seeded.locations,
    locationMasters: seeded.locationMasters,
    zoneMasters: seeded.zoneMasters,
    inventory: seeded.inventory,
    putawayOrders: allPutawayOrders,
    skuMasters: seeded.skuMasters,
    containers,
    inbounds: seeded.inbounds,
    inventoryCounts: seeded.inventoryCounts,
  })
  return {
    ...seeded,
    putawayRules,
    putawayOrders: seededPutawayOrders,
    inventoryLogs: seeded.inventoryLogs.map((l) => (l.level === 'SKU' ? { ...l, qualityType: 'GOOD' as const } : l)),
    containers,
  }
}
