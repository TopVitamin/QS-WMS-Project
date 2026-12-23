import i18n from 'i18next'
import { initReactI18next } from 'react-i18next'
import type { Language } from '@/config/languages'
import { useSettings } from '@/stores/settings'
import type { LocaleTree } from './zh-hant'

/** 平铺的 `a.b.c` 键还原成嵌套对象，与中英文语言包同一结构 */
function nest(flat: Record<string, string>): LocaleTree {
  const root: LocaleTree = {}
  for (const [path, text] of Object.entries(flat)) {
    const keys = path.split('.')
    const leaf = keys.pop()!
    let node = root
    for (const key of keys) node = (node[key] ??= {}) as LocaleTree
    node[leaf] = text
  }
  return root
}

/** 每种语言单独分包，只下载正在用的那份 */
const loaders: Record<Language, () => Promise<LocaleTree>> = {
  'zh-CN': async () => (await import('./locales/zh-CN')).default,
  'zh-HK': async () => {
    const [zh, hant] = await Promise.all([import('./locales/zh-CN'), import('./zh-hant')])
    return hant.convertTree(zh.default)
  },
  'en-US': async () => (await import('./locales/en-US')).default,
  'es-US': async () => nest((await import('./locales/pda-es')).pdaEs),
  'de-DE': async () => nest((await import('./locales/pda-de')).pdaDe),
}
/** 只译了现场文案的语言，缺的部分用英文补 */
const needsEnglish: Language[] = ['es-US', 'de-DE']

void i18n.use(initReactI18next).init({
  resources: {},
  fallbackLng: 'en-US',
  interpolation: { escapeValue: false },
})

export async function loadLanguage(language: Language): Promise<void> {
  const wanted = needsEnglish.includes(language) ? [language, 'en-US' as const] : [language]
  await Promise.all(
    wanted
      .filter((l) => !i18n.hasResourceBundle(l, 'translation'))
      .map(async (l) => i18n.addResourceBundle(l, 'translation', await loaders[l]())),
  )
}

/** 后台和 PDA 是两类人在用：PDA 可以单独选语言，不带着后台一起变 */
export type Surface = 'wms' | 'pda'
let surface: Surface = window.location.hash.startsWith('#/pda') ? 'pda' : 'wms'

function wantedLanguage(): Language {
  const { language, pdaLanguage } = useSettings.getState()
  return surface === 'pda' ? (pdaLanguage ?? language) : language
}

export async function applyLanguage(): Promise<void> {
  const language = wantedLanguage()
  await loadLanguage(language)
  // 加载期间又换了语言，以最后一次为准
  if (language !== wantedLanguage()) return
  if (i18n.language !== language) await i18n.changeLanguage(language)
  document.documentElement.lang = language
}

export function setLanguageSurface(next: Surface): void {
  if (surface === next) return
  surface = next
  void applyLanguage()
}

useSettings.subscribe((state, prev) => {
  if (state.language !== prev.language || state.pdaLanguage !== prev.pdaLanguage) void applyLanguage()
})

export default i18n
