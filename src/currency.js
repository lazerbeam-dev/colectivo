// Fares are stored as a plain number in the route's own currency.
// Routes without a currency are Mexican (pesos).
const CURRENCIES = {
  MXN: { en: 'pesos', es: 'pesos' },
  GTQ: { en: 'quetzales', es: 'quetzales' },
  BZD: { en: 'Belize dollars', es: 'dólares beliceños' },
}

export function currencyWord(route, lang = 'en') {
  const c = CURRENCIES[route?.currency] || CURRENCIES.MXN
  return (lang || 'en').startsWith('es') ? c.es : c.en
}

export function formatFare(amount, route, lang) {
  return `${amount} ${currencyWord(route, lang)}`
}
