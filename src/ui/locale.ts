export function tr(en: string, ru: string): string {
  return /^ru(?:[-_]|$)/i.test(chrome.i18n.getUILanguage()) ? ru : en;
}
export function countRu(n: number, forms: readonly [string, string, string]): string {
  const last = n % 10, lastTwo = n % 100;
  return n + " " + forms[lastTwo >= 11 && lastTwo <= 14 ? 2 : last === 1 ? 0 : last >= 2 && last <= 4 ? 1 : 2];
}
