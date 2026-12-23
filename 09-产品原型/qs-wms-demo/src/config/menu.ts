import type { LucideIcon } from 'lucide-react'
import {
  Boxes,
  Database,
  LayoutDashboard,
  PackageCheck,
  PackageOpen,
  Settings2,
  SlidersHorizontal,
  Undo2,
} from 'lucide-react'

export interface MenuLeaf {
  path: string
  /** i18n key */
  titleKey: string
}

export interface MenuGroup {
  key: string
  titleKey: string
  icon: LucideIcon
  children: MenuLeaf[]
}

export const wmsMenu: MenuGroup[] = [
  {
    key: 'dashboard',
    titleKey: 'menu.dashboard',
    icon: LayoutDashboard,
    children: [{ path: '/wms/dashboard', titleKey: 'menu.dashboard' }],
  },
  {
    key: 'inbound',
    titleKey: 'menu.inbound',
    icon: PackageOpen,
    children: [
      { path: '/wms/inbound/orders', titleKey: 'menu.inboundOrders' },
      { path: '/wms/inbound/putaway', titleKey: 'menu.putawayTasks' },
      { path: '/wms/inbound/new-sku', titleKey: 'menu.newSku' },
      { path: '/wms/inbound/unclaimed', titleKey: 'menu.unclaimed' },
    ],
  },
  {
    key: 'returns',
    titleKey: 'menu.returns',
    icon: Undo2,
    children: [{ path: '/wms/returns/orders', titleKey: 'menu.returnOrders' }],
  },
  {
    key: 'outbound',
    titleKey: 'menu.outbound',
    icon: PackageCheck,
    children: [
      { path: '/wms/outbound/orders', titleKey: 'menu.outboundOrders' },
      { path: '/wms/outbound/waves', titleKey: 'menu.outboundWaves' },
      { path: '/wms/outbound/pick-tasks', titleKey: 'menu.pickTasks' },
      { path: '/wms/outbound/secondary-sort', titleKey: 'menu.secondarySort' },
      { path: '/wms/outbound/verify-station', titleKey: 'menu.verifyStation' },
      { path: '/wms/outbound/return-putaway', titleKey: 'menu.outboundPutbacks' },
    ],
  },
  {
    key: 'inventory',
    titleKey: 'menu.inventory',
    icon: Boxes,
    children: [
      { path: '/wms/inventory/stock', titleKey: 'menu.stock' },
      { path: '/wms/inventory/logs', titleKey: 'menu.inventoryLogs' },
      { path: '/wms/inventory/moves', titleKey: 'menu.moves' },
      { path: '/wms/inventory/counts', titleKey: 'menu.counts' },
    ],
  },
  {
    key: 'businessRules',
    titleKey: 'menu.businessRules',
    icon: SlidersHorizontal,
    children: [
      { path: '/wms/rules/putaway', titleKey: 'menu.putawayRules' },
      { path: '/wms/rules/turnover', titleKey: 'menu.allocationRules' },
      { path: '/wms/rules/wave', titleKey: 'menu.waveRules' },
    ],
  },
  {
    key: 'master',
    titleKey: 'menu.master',
    icon: Database,
    children: [
      { path: '/wms/master/warehouses', titleKey: 'menu.warehouses' },
      { path: '/wms/master/zones', titleKey: 'menu.zones' },
      { path: '/wms/master/locations', titleKey: 'menu.locations' },
      { path: '/wms/master/containers', titleKey: 'menu.containers' },
      { path: '/wms/master/skus', titleKey: 'menu.skus' },
      { path: '/wms/master/customers', titleKey: 'menu.customers' },
      { path: '/wms/master/carriers', titleKey: 'menu.carriers' },
      { path: '/wms/master/channels', titleKey: 'menu.channels' },
    ],
  },
  {
    key: 'system',
    titleKey: 'menu.system',
    icon: Settings2,
    children: [
      { path: '/wms/system/logs', titleKey: 'menu.operationLogs' },
    ],
  },
  {
    key: 'systemIntegration',
    titleKey: 'menu.systemIntegration',
    icon: Settings2,
    children: [{ path: '/wms/system/instructions-results', titleKey: 'menu.instructionsResults' }],
  },
]

export const allMenuLeaves: MenuLeaf[] = wmsMenu.flatMap((g) => g.children)

export function findMenuLeaf(path: string): MenuLeaf | undefined {
  return allMenuLeaves.find((m) => path === m.path || path.startsWith(`${m.path}/`))
}

export function findMenuGroup(path: string): MenuGroup | undefined {
  return wmsMenu.find((g) => g.children.some((c) => path === c.path || path.startsWith(`${c.path}/`)))
}
