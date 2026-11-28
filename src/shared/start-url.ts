/** Only navigate to explicitly typed web addresses or an HTTPS search. */
export function startUrl(input: string): string | null {
  const value = input.trim();
  if (!value) return null;
  if (/^[a-z][a-z0-9+.-]*:/i.test(value) && !/^https?:\/\//i.test(value) && !/^[\w.-]+:\d+(?:\/|$)/.test(value)) return null;
  const explicit = /^https?:\/\//i.test(value);
  const looksLikeHost = /^(?:localhost|(?:[\w-]+\.)+[\w-]+)(?::\d+)?(?:[/?#]|$)/iu.test(value) && !/\s/.test(value);
  if (explicit || looksLikeHost) {
    try {
      const url = new URL(explicit ? value : "https://" + value);
      return url.username || url.password ? null : url.href;
    } catch { return null; }
  }
  return "https://yandex.ru/search/?text=" + encodeURIComponent(value);
}
