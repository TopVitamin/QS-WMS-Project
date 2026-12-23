import type { InboundOrder, SeaContainerSize, ServiceRequest } from '@/types/inbound'
import { SALES_PLATFORMS, type OutboundOrder } from '@/types/outbound'
import type { ReturnOrder } from '@/types/return'
import type { CustomerMaster } from '@/types/wms'
import type { SeedData } from './seed'

/** 同一单号每次算出同一个数，保证刷新、升级、重置后补出来的资料不变 */
function hashOf(text: string): number {
  let h = 2166136261
  for (const ch of text) h = Math.imul(h ^ ch.charCodeAt(0), 16777619)
  return h >>> 0
}
const pickOf = <T>(list: readonly T[], seed: number): T => list[seed % list.length]
const addDays = (iso: string, days: number) => new Date(Date.parse(iso) + days * 86_400_000).toISOString()
const sumQty = (items: { qty: number }[]) => items.reduce((n, i) => n + i.qty, 0)

const CITIES: Record<string, { countryCode: string; state?: string; postalCode: string }> = {
  'Los Angeles': { countryCode: 'US', state: 'CA', postalCode: '90021' },
  Newark: { countryCode: 'US', state: 'NJ', postalCode: '07102' },
  Denver: { countryCode: 'US', state: 'CO', postalCode: '80202' },
  Seattle: { countryCode: 'US', state: 'WA', postalCode: '98101' },
  Portland: { countryCode: 'US', state: 'OR', postalCode: '97204' },
  Chicago: { countryCode: 'US', state: 'IL', postalCode: '60601' },
  Detroit: { countryCode: 'US', state: 'MI', postalCode: '48226' },
  Austin: { countryCode: 'US', state: 'TX', postalCode: '78701' },
  Miami: { countryCode: 'US', state: 'FL', postalCode: '33101' },
  'San Jose': { countryCode: 'US', state: 'CA', postalCode: '95113' },
  Boston: { countryCode: 'US', state: 'MA', postalCode: '02108' },
  Berlin: { countryCode: 'DE', postalCode: '10115' },
  Frankfurt: { countryCode: 'DE', postalCode: '60311' },
  'Hong Kong': { countryCode: 'HK', postalCode: '-' },
}
const SHOPPERS = [
  'Grace Miller',
  'Ethan Brooks',
  'Sofia Ramirez',
  'Daniel Kim',
  'Hannah Lee',
  'Marcus Reed',
  'Olivia Grant',
  'Jonas Weber',
  'Priya Nair',
  'Leo Fischer',
]
const STREETS = ['Maple Demo St', 'Oak Sample Ave', 'Harbor Demo Rd', 'Sunset Test Blvd', 'River Sample Ln']
const BUYERS = [
  { buyerCode: 'KH-2011', buyerName: 'Pacific Demo Wholesale' },
  { buyerCode: 'KH-2024', buyerName: 'Northline Sample Trading' },
  { buyerCode: 'KH-2037', buyerName: 'Bluebird Demo Retail' },
]
const FBA_SITES: Record<string, string[]> = {
  'US-LA-01': ['ONT8', 'LGB8', 'LAX9'],
  'US-NJ-01': ['EWR4', 'TEB9'],
  'DE-FRA-01': ['FRA3', 'LEJ1'],
  'HK-WH-01': ['ONT8', 'FRA3'],
}
const TRANSFER_TO: Record<string, string> = {
  'US-LA-01': 'US-NJ-01',
  'US-NJ-01': 'US-LA-01',
  'DE-FRA-01': 'HK-WH-01',
  'HK-WH-01': 'US-LA-01',
}

/** 早期种子用仓库编码拼出来的柜号、运单号，换成符合实际格式的号码 */
const realisticNo = (value: string | undefined) => {
  if (!value || !/(?:CMAU|1Z)(?:HK-WH|DE-FRA|US-NJ|US-LA)/.test(value)) return value
  const digits = String(hashOf(value)).padStart(10, '0')
  return value.startsWith('CMAU') ? `CMAU${digits.slice(0, 7)}` : `1Z999AA1${digits}`
}

function enrichInbound(order: InboundOrder): InboundOrder {
  const seed = hashOf(order.inboundNo)
  const total = order.items.reduce((n, i) => n + i.plannedQty, 0)
  const cartons = Math.max(1, Math.ceil(total / pickOf([20, 24, 30], seed)))
  const size: SeaContainerSize = total >= 800 ? '40HQ' : total >= 300 ? '40GP' : '20GP'
  const requests: ServiceRequest[] =
    seed % 3 === 0 ? [pickOf(['RELABEL', 'PHOTO', 'PALLETIZE'] as const, seed >>> 4)] : []
  const containerNo =
    realisticNo(order.containerNo) ??
    (order.arrivalMethod === 'CONTAINER' ? `TCLU${String(seed).padStart(10, '0').slice(0, 7)}` : undefined)
  return {
    ...order,
    containerNo,
    trackingNos: realisticNo(order.trackingNos),
    expectedCartons: order.expectedCartons ?? cartons,
    expectedPallets:
      order.expectedPallets ?? (order.arrivalMethod === 'EXPRESS' ? undefined : Math.max(1, Math.ceil(cartons / 16))),
    containerSize: order.containerSize ?? (order.arrivalMethod === 'CONTAINER' ? size : undefined),
    serviceRequests: order.serviceRequests ?? (requests.length ? requests : undefined),
  }
}

function enrichOutbound(order: OutboundOrder, owner: CustomerMaster | undefined): OutboundOrder {
  const seed = hashOf(order.no)
  const city = Object.keys(CITIES).find((name) => order.address.includes(name))
  const place = city ? CITIES[city] : undefined
  const ownerCode = owner?.code ?? order.customerId
  const base: OutboundOrder = {
    ...order,
    countryCode: order.countryCode ?? place?.countryCode,
    city: order.city ?? city,
    postalCode: order.postalCode ?? (place && place.postalCode !== '-' ? place.postalCode : undefined),
    deliveryMode: order.deliveryMode ?? 'CARRIER',
  }
  const street = `${100 + (seed % 890)} ${pickOf(STREETS, seed >>> 3)}`
  const tail = city ? [city, place?.state].filter(Boolean).join(', ') : ''
  if (order.type === 'B2C') {
    const platform = order.platform ?? pickOf(SALES_PLATFORMS, seed)
    return {
      ...base,
      platform,
      storeName: order.storeName ?? `${ownerCode} ${place?.countryCode ?? 'US'} Store`,
      recipient: /^Online shopper \((?!lecture)/.test(order.recipient) ? pickOf(SHOPPERS, seed >>> 5) : order.recipient,
      address: city && order.address.startsWith('Consumer address') ? `${street}, ${tail}` : order.address,
    }
  }
  if (order.type === 'FBA') {
    const site = order.headHaul?.destination ?? pickOf(FBA_SITES[order.warehouseCode] ?? ['ONT8'], seed)
    return {
      ...base,
      platform: order.platform ?? 'AMAZON',
      storeName: order.storeName ?? `${ownerCode} Amazon Store`,
      platformShipmentNo:
        order.platformShipmentNo ?? `FBA18${seed.toString(36).toUpperCase().padStart(7, '0').slice(0, 7)}`,
      expectedArrivalAt: order.expectedArrivalAt ?? addDays(order.createdAt, 7 + (seed % 5)),
      serviceRequests: order.serviceRequests ?? (seed % 2 ? ['RELABEL'] : undefined),
      headHaul: order.headHaul ?? { destination: site },
      recipient: order.recipient === 'Amazon FBA platform warehouse' ? `Amazon FBA ${site}` : order.recipient,
    }
  }
  if (order.type === 'TRANSFER') {
    return {
      ...base,
      expectedArrivalAt: order.expectedArrivalAt ?? addDays(order.createdAt, 10 + (seed % 6)),
      headHaul: order.headHaul ?? { destination: TRANSFER_TO[order.warehouseCode] ?? 'US-LA-01' },
      recipient:
        order.recipient === 'Strong current warehouse (transfer-in)'
          ? `QS warehouse ${TRANSFER_TO[order.warehouseCode] ?? 'US-LA-01'}`
          : order.recipient,
    }
  }
  if (order.type === 'WHOLESALE') {
    const buyer = pickOf(BUYERS, seed)
    const total = sumQty(order.items.map((i) => ({ qty: i.demandQty })))
    return {
      ...base,
      deliveryMode: order.deliveryMode ?? (seed % 2 ? 'PICKUP' : 'DELIVERY'),
      recipient: order.recipient === 'Local wholesale customer' ? buyer.buyerName : order.recipient,
      address:
        city && /^(?:Consumer address|Buyer warehouse)/.test(order.address) ? `${street}, ${tail}` : order.address,
      trade: order.trade ?? {
        ...buyer,
        salesNo: `SO-${order.no.slice(5, 9)}-${String(1000 + (seed % 9000))}`,
        shipmentSeq: 1,
        shipmentTotal: total > 30 ? 2 : 1,
        appointmentAt: addDays(order.createdAt, 2 + (seed % 3)),
      },
    }
  }
  return base
}

function enrichReturn(order: ReturnOrder, outbounds: OutboundOrder[]): ReturnOrder {
  if (order.buyerName) return order
  const original = order.originalOutboundNo ? outbounds.find((o) => o.no === order.originalOutboundNo) : undefined
  const buyerName = original?.trade?.buyerName ?? original?.recipient ?? pickOf(SHOPPERS, hashOf(order.returnNo) >>> 5)
  return { ...order, buyerName }
}

/**
 * 给单据补上游随单带来的业务资料（平台店铺、收件城市、箱数托数、柜型、货件号、客户等）。
 * 只填空缺字段和替换早期的占位收件人、占位柜号，不动单号、商品、数量、状态和库存；
 * 种子生成和旧数据升级共用。
 */
export function enrichSeedDocuments(seed: SeedData): SeedData {
  const owners = new Map(seed.customerMasters.map((c) => [c.id, c]))
  const outboundOrders = seed.outboundOrders.map((o) => enrichOutbound(o, owners.get(o.customerId)))
  return {
    ...seed,
    inbounds: seed.inbounds.map(enrichInbound),
    outboundOrders,
    returnOrders: seed.returnOrders.map((o) => enrichReturn(o, outboundOrders)),
    skuMasters: seed.skuMasters.map((m) =>
      m.netWeightKg == null && m.grossWeightKg != null
        ? { ...m, netWeightKg: Math.round(m.grossWeightKg * 900) / 1000 }
        : m,
    ),
    customerMasters: seed.customerMasters.map((c, i) =>
      c.contactName
        ? c
        : {
            ...c,
            contactName: pickOf(['林佳', '王珂', '赵一鸣', '孙悦', '何静'], i),
            contactPhone: `${c.countryCode === 'US' ? '+1 213' : '+86 755'} ${c.countryCode === 'US' ? '555' : '5550'} ${String(200 + i).padStart(4, '0')}`,
          },
    ),
  }
}
