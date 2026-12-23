import { describe, expect, it } from 'vitest'
import { createWarehouseMasters } from '@/mock/warehouse-masters'
import { warehouses } from './warehouses'

describe('作业端仓库配置', () => {
  it('与基础资料五仓保持同一组编码、时区、币别和默认收货方式', () => {
    const masters = createWarehouseMasters()
    expect(warehouses.map((w) => w.code).sort()).toEqual(masters.map((w) => w.code).sort())

    for (const warehouse of warehouses) {
      const master = masters.find((item) => item.code === warehouse.code)
      expect(master, warehouse.code).toBeTruthy()
      expect(warehouse.kind).toBe(master?.kind)
      expect(warehouse.timezone).toBe(master?.timezone)
      expect(warehouse.currency).toBe(master?.currency)
      expect(warehouse.unitSystem).toBe(master?.unitSystem)
      expect(warehouse.defaultReceiptMethod).toBe(master?.defaultReceiptMethod)
      expect(warehouse.receivingStagingLocation).toBe(master?.receivingStagingLocation)
      expect(warehouse.outboundStagingLocation).toBe(master?.outboundStagingLocation)
    }
  })
})
