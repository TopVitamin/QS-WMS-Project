import type { InventoryRecord, SkuMaster } from '@/types/wms'
import type { OutboundCommand, OutboundType } from '@/types/outbound'
import { ownerCurrency } from './customer-masters'
import { applyOutboundAction, orderAssignments } from './outbound-actions'
import type { SeedData } from './seed'

const WH = 'US-LA-01'
const DAY = '2026-11-06T16:00:00.000Z'
const FLOW = '2026-11-06T18:00:00.000Z'

/**
 * 出库列表演示单，固定在 2026-11-06，排在第8讲订单之后。
 *
 * 每个货主两件商品、两个库位：靠前的库位只放少量，靠后的库位放足量。
 * 单品单件分配后落在一个库位；单品多件（10 件）会先拿光少量库位，再落到第二个库位。
 * 多数留在待处理，方便现场组波和分配；少量推进到待拣、待复核、待出库、已出库、已取消。
 */
const OWNERS: {
  id: string
  code: string
  city: string
  skuA: string
  skuB: string
}[] = [
  { id: 'SELF-001', code: 'OWNER-SELF', city: 'Hong Kong', skuA: '自营收纳盒', skuB: '自营插线板' },
  { id: 'C10028', code: 'ANKR', city: 'Los Angeles', skuA: '氮化镓充电器', skuB: '磁吸充电宝' },
  { id: 'C10031', code: 'HOMY', city: 'Los Angeles', skuA: '亚麻抱枕套', skuB: '陶瓷花盆' },
  { id: 'C10045', code: 'PETX', city: 'Newark', skuA: '自动喂食器', skuB: '折叠狗碗' },
  { id: 'C10052', code: 'GLOW', city: 'Los Angeles', skuA: '维C精华', skuB: '化妆镜' },
  { id: 'C10067', code: 'TRAK', city: 'Denver', skuA: '徒步背包', skuB: '露营灯' },
  { id: 'C10081', code: 'NOVA', city: 'Berlin', skuA: '折叠收纳箱', skuB: 'LED灯带' },
  { id: 'C10088', code: 'LUMI', city: 'Frankfurt', skuA: '台灯灯臂', skuB: '灯泡套装' },
  { id: 'C10092', code: 'AQUA', city: 'Seattle', skuA: '滤芯三支装', skuB: '水龙头转接头' },
  { id: 'C10105', code: 'PEAK', city: 'Portland', skuA: '自行车灯', skuB: '码表支架' },
  { id: 'C10116', code: 'MIRA', city: 'Chicago', skuA: '婴儿湿巾', skuB: '奶瓶刷' },
  { id: 'C10124', code: 'BOLT', city: 'Detroit', skuA: '车载充电器', skuB: '后备箱垫' },
  { id: 'C10133', code: 'NEST', city: 'Austin', skuA: '密封罐套装', skuB: '量勺组' },
  { id: 'C10142', code: 'VIVA', city: 'Miami', skuA: '运动袜三双', skuB: '束发带' },
  { id: 'C10155', code: 'ORBIT', city: 'San Jose', skuA: '手机支架', skuB: '数据线收纳' },
  { id: 'C10168', code: 'CEDAR', city: 'Boston', skuA: '香薰蜡烛', skuB: '桌旗' },
]

/** 每对里编码更小的库位只放少量，分配时先被用掉 */
const LOCATION_PAIRS: [string, string][] = [
  ['A-02-01', 'A-02-02'],
  ['A-02-03', 'A-03-01'],
  ['A-03-02', 'A-03-03'],
  ['A-04-01', 'A-04-02'],
  ['A-04-03', 'B-02-02'],
  ['E-02-01', 'E-02-02'],
  ['C-01-02', 'E-02-03'],
  ['C-01-03', 'C-02-01'],
  ['C-02-02', 'C-02-03'],
  ['C-03-01', 'C-03-02'],
  ['C-03-03', 'C-04-01'],
  ['B-04-04', 'C-04-02'],
  ['E-01-01', 'E-01-02'],
  ['A-03-04', 'A-04-04'],
  ['C-02-04', 'C-03-04'],
  ['C-04-04', 'E-01-03'],
]

const B2C_CHANNELS = ['CH-DHL-EXP', 'CH-UPS-GND', 'CH-FEDEX-HD', 'CH-DHL-ECO', 'CH-UPS-EX'] as const

export function playOutboundShowcaseFlows(seed: SeedData): SeedData {
  const faceQty = 6
  const bulkQty = 200
  OWNERS.forEach((owner, index) => {
    const [face, bulk] = LOCATION_PAIRS[index]
    const skuA = `${owner.code}-01`
    const skuB = `${owner.code}-02`
    ensureSku(seed, owner, skuA, owner.skuA, index * 2)
    ensureSku(seed, owner, skuB, owner.skuB, index * 2 + 1)
    addStock(seed, owner.id, skuA, face, faceQty, index)
    addStock(seed, owner.id, skuA, bulk, bulkQty, index)
    addStock(seed, owner.id, skuB, face, 2, index)
    addStock(seed, owner.id, skuB, bulk, 80, index)
  })

  let s = seed
  let seq = 0
  const atOf = () => new Date(Date.parse(DAY) + seq++ * 40_000).toISOString()
  const run = (c: OutboundCommand, at: string) => {
    const r = applyOutboundAction(s, c, 'seed', at)
    if (!r.ok) throw new Error(`outbound showcase ${c.type}: ${r.errorKey}`)
    s = { ...s, ...r.patch }
    return r.no!
  }
  const created = OWNERS.map(() => ({ singleA: '', singleB: '', multi: '' }))

  OWNERS.forEach((owner, index) => {
    const skuA = `${owner.code}-01`
    const skuB = `${owner.code}-02`
    const [face, bulk] = LOCATION_PAIRS[index]
    const channel = B2C_CHANNELS[index % B2C_CHANNELS.length]
    created[index].singleA = create(run, atOf, owner, 'B2C', [{ skuCode: skuA, qty: 1 }], channel, {
      remark: `演示单品单件：${skuA}×1，库存先落在 ${face}`,
      upstream: `${owner.code}-SS-A`,
    })
    created[index].singleB = create(
      run,
      atOf,
      owner,
      'B2C',
      [{ skuCode: skuB, qty: 1 }],
      B2C_CHANNELS[(index + 1) % B2C_CHANNELS.length],
      {
        remark: `演示单品单件：${skuB}×1，库存先落在 ${face}`,
        upstream: `${owner.code}-SS-B`,
      },
    )
    created[index].multi = create(
      run,
      atOf,
      owner,
      'B2C',
      [{ skuCode: skuA, qty: 10 }],
      B2C_CHANNELS[(index + 2) % B2C_CHANNELS.length],
      {
        remark: `演示单品多件：${skuA}×10。${face} 只有 ${faceQty} 件，其余在 ${bulk}，分配后跨两个库位`,
        upstream: `${owner.code}-SM`,
      },
    )
    const kind = index % 6
    if (kind === 0)
      create(run, atOf, owner, 'FBA', [{ skuCode: skuA, qty: 24 }], 'CH-UPS-EX', {
        remark: `演示 FBA：${skuA}×24，库位 ${face} / ${bulk}`,
        upstream: `${owner.code}-FBA`,
        recipient: 'Amazon FBA platform warehouse',
      })
    else if (kind === 1)
      create(run, atOf, owner, 'WHOLESALE', [{ skuCode: skuB, qty: 15 }], 'CH-UPS-GND', {
        remark: `演示批发：${skuB}×15，库位 ${face} / ${bulk}`,
        upstream: `${owner.code}-WS`,
        recipient: 'Local wholesale customer',
      })
    else if (kind === 2)
      create(run, atOf, owner, 'TRANSFER', [{ skuCode: skuA, qty: 8 }], 'CH-DHL-ECO', {
        remark: `演示调拨：${skuA}×8，库位 ${face} / ${bulk}`,
        upstream: `${owner.code}-TF`,
        recipient: 'Strong current warehouse (transfer-in)',
      })
    else if (kind === 3)
      create(run, atOf, owner, 'PURCHASE_RETURN', [{ skuCode: skuB, qty: 4 }], 'CH-UPS-GND', {
        remark: `演示采购退货：${skuB}×4，库位 ${face} / ${bulk}`,
        upstream: `${owner.code}-PR`,
        recipient: 'Demo supplier return dock',
        originalInboundNo: 'IB-20261002-0001',
      })
    else if (kind === 4)
      create(
        run,
        atOf,
        owner,
        'B2C',
        [
          { skuCode: skuA, qty: 2 },
          { skuCode: skuB, qty: 2 },
        ],
        channel,
        {
          remark: `演示多品：${skuA}×2 + ${skuB}×2，两件商品都在 ${face} 和 ${bulk}`,
          upstream: `${owner.code}-MX`,
        },
      )
    else
      create(run, atOf, owner, 'B2C', [{ skuCode: skuA, qty: 30 }], channel, {
        remark: `演示单品多件：${skuA}×30。${face} 只有 ${faceQty} 件，其余在 ${bulk}`,
        upstream: `${owner.code}-SM30`,
      })
  })

  const flowAt = (minute: number) => new Date(Date.parse(FLOW) + minute * 60_000).toISOString()
  const pickAll = (taskNo: string, at: string) => {
    const task = s.outboundPickTasks.find((row) => row.no === taskNo)!
    task.lines.forEach((line, i) =>
      run(
        {
          type: 'PICK',
          no: taskNo,
          lineId: line.id,
          location: line.locationCode,
          sku: line.skuCode,
          batch: line.batchNo,
          serialNos: [],
          qty: line.plannedQty,
          confirmationId: `SHOW-${taskNo}-${i}`,
        },
        at,
      ),
    )
  }
  const finishToVerify = (orderNo: string, at: string) => {
    const taskNo = run({ type: 'ALLOCATE', no: orderNo }, at)
    pickAll(taskNo, at)
    run({ type: 'FINISH_PICK', no: taskNo }, at)
  }
  const verify = (orderNo: string, at: string) => {
    const lines = orderAssignments(s, orderNo)
      .filter((row) => row.activeQty > 0)
      .map((row) => ({ assignmentId: row.id, qty: row.activeQty, serialNos: [] as string[] }))
    run(
      {
        type: 'VERIFY',
        no: orderNo,
        method: 'PACK',
        containerType: 'PACKAGE',
        containerNo: `${orderNo}-01`,
        weightKg: 0.4,
        lines,
      },
      at,
    )
  }

  // 单品多件分配后待拣，拣货任务上能看到两个库位
  ;[0, 2, 4, 6, 8, 10, 12, 14].forEach((index, n) => {
    run({ type: 'ALLOCATE', no: created[index].multi }, flowAt(n))
  })
  // 两张单品单件组一波
  run({ type: 'WAVE', orderNos: [created[11].singleA, created[11].singleB] }, flowAt(20))
  finishToVerify(created[1].singleA, flowAt(21))
  finishToVerify(created[3].singleA, flowAt(22))
  finishToVerify(created[5].singleA, flowAt(23))
  verify(created[5].singleA, flowAt(24))
  finishToVerify(created[7].singleA, flowAt(25))
  verify(created[7].singleA, flowAt(26))
  run(
    {
      type: 'SHIP',
      no: created[7].singleA,
      handover: {
        method: 'CARRIER',
        party: 'Demo carrier pickup',
        credential: `MOCK-${created[7].singleA}`,
        containerQty: 1,
        at: flowAt(27),
      },
    },
    flowAt(27),
  )
  const cancelNo = created[9].singleB
  const cancelOrder = s.outboundOrders.find((order) => order.no === cancelNo)!
  run(
    {
      type: 'CANCEL',
      no: cancelNo,
      messageId: `MSG-SHOW-CANCEL-${cancelNo}`,
      version: cancelOrder.version,
      reason: '演示：客户下单后取消',
    },
    flowAt(28),
  )

  return s
}

function ensureSku(seed: SeedData, owner: (typeof OWNERS)[number], code: string, name: string, barcodeIndex: number) {
  if (seed.skuMasters.some((row) => row.customerId === owner.id && row.code === code)) return
  const ts = '2026-11-01T08:00:00.000Z'
  const master: SkuMaster = {
    ownerCode: owner.code,
    customerId: owner.id,
    code,
    name,
    nameEn: name,
    unit: 'EA',
    status: 'ENABLED',
    primaryBarcode: `69021${String(barcodeIndex).padStart(7, '0')}`,
    upstreamSkuId: `OMS-${owner.code}-${code}`,
    productForm: 'SMALL',
    isBattery: false,
    snEnabled: false,
    batchEnabled: false,
    expiryEnabled: false,
    grossWeightKg: 0.3,
    lengthCm: 18,
    widthCm: 12,
    heightCm: 6,
    createdAt: ts,
    createdBy: 'oms-mock',
    updatedAt: ts,
    updatedBy: 'system',
  }
  seed.skuMasters.push(master)
  seed.skus.push({
    code,
    customerId: owner.id,
    name,
    barcode: master.primaryBarcode!,
    weightG: 300,
    lengthCm: 18,
    widthCm: 12,
    heightCm: 6,
    declaredValue: { amount: 12.99, currency: ownerCurrency(owner.code) },
  })
}

function addStock(
  seed: SeedData,
  customerId: string,
  skuCode: string,
  locationCode: string,
  qty: number,
  ownerIndex: number,
) {
  const row: InventoryRecord = {
    id: `INV-SHOW-${ownerIndex}-${skuCode}-${locationCode}`,
    warehouseCode: WH,
    locationCode,
    customerId,
    skuCode,
    qualityType: 'GOOD',
    onHandQty: qty,
    lockedQty: 0,
    allocatedQty: 0,
    firstInboundAt: '2026-11-01T08:00:00.000Z',
  }
  seed.inventory.push(row)
}

function create(
  run: (c: OutboundCommand, at: string) => string,
  atOf: () => string,
  owner: (typeof OWNERS)[number],
  type: OutboundType,
  items: { skuCode: string; qty: number }[],
  channelCode: string,
  extra: { remark: string; upstream: string; recipient?: string; originalInboundNo?: string },
) {
  return run(
    {
      type: 'CREATE',
      input: {
        type,
        warehouseCode: WH,
        customerId: owner.id,
        source: 'OMS',
        upstreamNo: `OMS-SHOW-${extra.upstream}`,
        messageId: `MSG-SHOW-${extra.upstream}`,
        version: 0,
        channelCode,
        recipient: extra.recipient ?? `Online shopper (${owner.city})`,
        address: `Consumer address, ${owner.city}`,
        phone: '+1-323-555-1100',
        originalInboundNo: extra.originalInboundNo,
        remark: extra.remark,
        items,
      },
    },
    atOf(),
  )
}
