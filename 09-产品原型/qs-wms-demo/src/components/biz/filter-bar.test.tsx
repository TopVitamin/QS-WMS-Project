import { afterEach, describe, expect, it, vi } from 'vitest'
import { cleanup, fireEvent, render, screen } from '@testing-library/react'
import '@/i18n'
import { FilterBar, FilterItem } from '@/components/biz/filter-bar'

afterEach(cleanup)

function renderBar(advanced?: React.ReactNode) {
  const onSearch = vi.fn()
  const onReset = vi.fn()
  render(
    <FilterBar columns={6} onSearch={onSearch} onReset={onReset} advanced={advanced}>
      <FilterItem label="入库单号">
        <input aria-label="入库单号" />
      </FilterItem>
    </FilterBar>,
  )
  return { onSearch, onReset }
}

describe('FilterBar', () => {
  it('查询走 submit，重置不清空筛选以外的状态', () => {
    const { onSearch, onReset } = renderBar()
    fireEvent.click(screen.getByRole('button', { name: '查询' }))
    expect(onSearch).toHaveBeenCalledTimes(1)
    fireEvent.click(screen.getByRole('button', { name: '重置' }))
    expect(onReset).toHaveBeenCalledTimes(1)
  })

  it('没有 advanced 时不出现展开', () => {
    renderBar()
    expect(screen.queryByRole('button', { name: /展开|收起/ })).toBeNull()
  })

  it('展开后显示 advanced 条件并同步 aria-expanded', () => {
    renderBar(
      <FilterItem label="柜号">
        <input aria-label="柜号" />
      </FilterItem>,
    )
    const toggle = screen.getByRole('button', { name: '展开' })
    expect(toggle.getAttribute('aria-expanded')).toBe('false')
    expect(screen.queryByLabelText('柜号')).toBeNull()

    fireEvent.click(toggle)
    expect(toggle.getAttribute('aria-expanded')).toBe('true')
    expect(toggle.textContent).toContain('收起')
    expect(screen.getByLabelText('柜号')).toBeTruthy()

    fireEvent.click(toggle)
    expect(toggle.getAttribute('aria-expanded')).toBe('false')
    expect(screen.queryByLabelText('柜号')).toBeNull()
  })
})
