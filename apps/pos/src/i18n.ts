import { defaultNS, fallbackLocale, locales, resources } from '@repo/i18n'
import { setMoneyLocale } from '@repo/ui/lib/money'
import i18n from 'i18next'
import LanguageDetector from 'i18next-browser-languagedetector'
import { initReactI18next } from 'react-i18next'

i18n
  .use(LanguageDetector)
  .use(initReactI18next)
  .init({
    resources,
    fallbackLng: fallbackLocale,
    supportedLngs: [...locales],
    defaultNS,
    interpolation: { escapeValue: false },
    detection: {
      order: ['localStorage', 'navigator'],
      caches: ['localStorage'],
    },
    react: { useSuspense: false },
    initImmediate: false,
  })

const applyHtmlLang = (lng: string) => {
  document.documentElement.lang = lng
  setMoneyLocale(lng)
}
applyHtmlLang(i18n.resolvedLanguage ?? fallbackLocale)
i18n.on('languageChanged', applyHtmlLang)

export default i18n
