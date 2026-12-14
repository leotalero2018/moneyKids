/**
 * How the home screen greets a kid: the first name, capitalized. Parents often
 * type the full name in lowercase ("leon talero"); "Hola, Leon" reads better.
 * Accents cannot be guessed, so the parent's spelling is kept otherwise.
 */
export function greetingName(name: string, locale?: string): string {
  const first = name.trim().split(/\s+/)[0] ?? '';
  return first.charAt(0).toLocaleUpperCase(locale) + first.slice(1);
}

/** A full name for display: each word capitalized ("leon talero" → "Leon Talero"). */
export function displayName(name: string, locale?: string): string {
  return name.trim().split(/\s+/)
    .map((w) => w.charAt(0).toLocaleUpperCase(locale) + w.slice(1))
    .join(' ');
}
