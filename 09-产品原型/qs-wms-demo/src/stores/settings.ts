import { create } from 'zustand'
import { persist } from 'zustand/middleware'
import { isLanguage, isWmsLanguage, type Language } from '@/config/languages'
import { DEFAULT_PDA_DEVICE, pdaDevices, type PdaDeviceKey } from '@/config/pda-devices'
import { warehouses } from '@/config/warehouses'
import type { CurrencyCode, UnitSystem, Warehouse } from '@/types/wms'

export type TimeMode = 'warehouse' | 'local'
export type UnitMode = 'auto' | UnitSystem
export type CurrencyMode = 'auto' | CurrencyCode
/** 复核工作台：复核并装箱，或仅复核（整单一个包裹） */
export type VerifyPackMode = 'PACK' | 'VERIFY_ONLY'

interface SettingsState {
  language: Language
  /** PDA 单独选的语言；不选就跟后台一致 */
  pdaLanguage?: Language
  warehouseCode: string
  /** auto 跟随仓库：看哪个仓的货，就按哪个仓的币别折算 */
  currencyMode: CurrencyMode
  timeMode: TimeMode
  unitMode: UnitMode
  sidebarCollapsed: boolean
  operator: string
  /** 电脑上演示 PDA 时的模拟机型（真机上不画机框） */
  pdaDevice: PdaDeviceKey
  verifyPackMode: VerifyPackMode
  setVerifyPackMode: (v: VerifyPackMode) => void
  setLanguage: (v: Language) => void
  setWarehouse: (code: string) => void
  setPdaLanguage: (v: Language) => void
  setCurrencyMode: (v: CurrencyMode) => void
  setTimeMode: (v: TimeMode) => void
  setUnitMode: (v: UnitMode) => void
  toggleSidebar: () => void
  setPdaDevice: (v: PdaDeviceKey) => void
}

export const useSettings = create<SettingsState>()(
  persist(
    (set) => ({
      language: 'zh-CN',
      warehouseCode: warehouses[0].code,
      currencyMode: 'auto',
      timeMode: 'warehouse',
      unitMode: 'auto',
      sidebarCollapsed: false,
      operator: 'Lily Chen',
      pdaDevice: DEFAULT_PDA_DEVICE,
      verifyPackMode: 'PACK',
      setVerifyPackMode: (verifyPackMode) => set({ verifyPackMode }),
      setLanguage: (language) => set({ language }),
      setPdaLanguage: (pdaLanguage) => set({ pdaLanguage }),
      setWarehouse: (warehouseCode) => set({ warehouseCode }),
      setCurrencyMode: (currencyMode) => set({ currencyMode }),
      setTimeMode: (timeMode) => set({ timeMode }),
      setUnitMode: (unitMode) => set({ unitMode }),
      toggleSidebar: () => set((s) => ({ sidebarCollapsed: !s.sidebarCollapsed })),
      setPdaDevice: (pdaDevice) => set({ pdaDevice }),
    }),
    {
      name: 'qs-wms-demo-settings',
      onRehydrateStorage: () => (state) => {
        if (state && !warehouses.some(w => w.code === state.warehouseCode)) state.warehouseCode = warehouses[0].code
        if (state && !pdaDevices.some((d) => d.key === state.pdaDevice)) state.pdaDevice = DEFAULT_PDA_DEVICE
        if (state && !isWmsLanguage(state.language)) state.language = 'zh-CN'
        if (state?.pdaLanguage && !isLanguage(state.pdaLanguage)) state.pdaLanguage = undefined
      },
    },
  ),
)

export function useCurrentWarehouse(): Warehouse {
  const code = useSettings((s) => s.warehouseCode)
  return warehouses.find((w) => w.code === code) ?? warehouses[0]
}

/** 当前生效的单位制：auto 时跟随仓库 */
export function useUnitSystem(): UnitSystem {
  const mode = useSettings((s) => s.unitMode)
  const warehouse = useCurrentWarehouse()
  return mode === 'auto' ? warehouse.unitSystem : mode
}

/** 当前生效的折算币别：auto 时跟随仓库 */
export function useDisplayCurrency(): CurrencyCode {
  const mode = useSettings((s) => s.currencyMode)
  const warehouse = useCurrentWarehouse()
  return mode === 'auto' ? warehouse.currency : mode
}

/** 当前生效的显示时区 */
export function useDisplayTimezone(): string {
  const mode = useSettings((s) => s.timeMode)
  const warehouse = useCurrentWarehouse()
  return mode === 'warehouse' ? warehouse.timezone : Intl.DateTimeFormat().resolvedOptions().timeZone
}
