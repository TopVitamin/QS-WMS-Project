export type Language = 'zh-CN' | 'zh-HK' | 'en-US' | 'es-US' | 'de-DE'

export interface LanguageOption {
  value: Language
  /** 按各自语言原文显示，不翻译 */
  label: string
  /** all：后台和 PDA 都有；pda：只译了现场作业用到的文案 */
  scope: 'all' | 'pda'
}

export const languages: LanguageOption[] = [
  { value: 'zh-CN', label: '简体中文', scope: 'all' },
  { value: 'zh-HK', label: '繁體中文', scope: 'all' },
  { value: 'en-US', label: 'English', scope: 'all' },
  { value: 'es-US', label: 'Español', scope: 'pda' },
  { value: 'de-DE', label: 'Deutsch', scope: 'pda' },
]

export const wmsLanguages = languages.filter((l) => l.scope === 'all')
export const isWmsLanguage = (v: unknown): v is Language => wmsLanguages.some((l) => l.value === v)
export const isLanguage = (v: unknown): v is Language => languages.some((l) => l.value === v)
