import { useTranslation } from 'react-i18next'
import { useDb } from '@/mock/db'
import { defaultWarehouseNames } from '@/mock/warehouse-masters'

/** 仓库显示名：没改过名的仓按界面语言显示；在基础资料里改过名的，任何语言都显示改后的名字 */
export function useWarehouseName(): (code: string) => string {
  const { t } = useTranslation()
  const masters = useDb((s) => s.warehouseMasters)
  return (code) => {
    const name = masters.find((w) => w.code === code)?.name
    return name && name !== defaultWarehouseNames[code] ? name : t(`warehouse.${code}`, { defaultValue: name ?? code })
  }
}
