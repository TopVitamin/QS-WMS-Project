import { beforeEach, expect, it, vi } from 'vitest'

const KEY = 'qs-wms-demo-db'

beforeEach(() => {
  localStorage.clear()
  vi.resetModules()
})

const load = async () => (await import('./db')).useDb

it('本地没有数据时用种子', async () => {
  expect((await load()).getState().outboundOrders.length).toBeGreaterThan(0)
})

it('本地有同版本数据时原样沿用，不重造种子', async () => {
  const first = await load()
  first.setState({})
  const saved = JSON.parse(localStorage.getItem(KEY)!)
  saved.state.outboundOrders = saved.state.outboundOrders.slice(0, 1)
  localStorage.setItem(KEY, JSON.stringify(saved))
  vi.resetModules()
  const state = (await load()).getState()
  expect(state.outboundOrders).toHaveLength(1)
  expect(state.inventory.length).toBeGreaterThan(0)
})

it.each([
  ['内容截断', (v: number) => `{"state":{"outboundOrders":[,"version":${v}}`],
  ['缺少业务数据', (v: number) => `{"state":{},"version":${v}}`],
])('本地数据损坏（%s）时换回种子，不白屏', async (_name, broken) => {
  await load().then((db) => db.setState({}))
  const version = JSON.parse(localStorage.getItem(KEY)!).version as number
  localStorage.setItem(KEY, broken(version))
  vi.resetModules()
  const state = (await load()).getState()
  expect(state.outboundOrders.length).toBeGreaterThan(0)
  expect(state.inventory.length).toBeGreaterThan(0)
})
