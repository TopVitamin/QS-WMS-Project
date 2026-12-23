import { expect, it } from 'vitest'
import { wmsPageRegistry } from '@/pages/wms/registry'
import { allMenuLeaves } from './menu'

it('菜单里的每一项都有能用的页面', () => {
  expect(allMenuLeaves.filter((m) => !wmsPageRegistry[m.path])).toEqual([])
})
