const LOCALES: Record<string, string> = {
  'pt-BR': 'pt-BR',
  en: 'en-US',
  es: 'es-ES',
}

const formatterFor = (language: string) =>
  new Intl.NumberFormat(LOCALES[language] ?? 'pt-BR', {
    style: 'currency',
    currency: 'BRL',
    currencyDisplay: 'narrowSymbol',
    useGrouping: 'always',
  })

let formatter = formatterFor('pt-BR')

/** Follows the screen language. Each app calls it from its i18n setup. */
export function setMoneyLocale(language: string): void {
  formatter = formatterFor(language)
}

/** Integer cents as reais, written the way the screen language writes money. */
export function formatCents(cents: number): string {
  if (!Number.isInteger(cents)) {
    throw new RangeError('formatCents expects an integer')
  }
  return formatter.format(cents / 100)
}
