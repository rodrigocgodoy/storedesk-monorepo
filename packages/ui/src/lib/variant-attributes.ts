/**
 * Display helpers for the two variant attributes Storedesk uses: color and size.
 */

const SIZE_ORDER = ['PP', 'P', 'M', 'G', 'GG', 'XG', 'XGG']

/** Sort key: letter sizes first in clothing order, then numeric sizes. */
export function sizeRank(size: string | null): number {
  if (!size) return 0
  const letter = SIZE_ORDER.indexOf(size.toUpperCase())
  if (letter >= 0) return letter
  const numeric = Number.parseInt(size, 10)
  return Number.isNaN(numeric) ? Number.MAX_SAFE_INTEGER : numeric
}

const SWATCHES: Record<string, string> = {
  azul: '#3d5f8f',
  bege: '#d8c3a0',
  branca: '#f3f1ec',
  branco: '#f3f1ec',
  caramelo: '#a8672f',
  cinza: '#8d8d8d',
  clara: '#a9c1d9',
  cru: '#e5dccb',
  floral: 'conic-gradient(#d4707a, #e8c465, #7ba37a, #d4707a)',
  marinho: '#26335a',
  marrom: '#6b4026',
  nude: '#d9b39a',
  'off-white': '#ece7dc',
  preta: '#1c1c1c',
  preto: '#1c1c1c',
  rosa: '#e39ab0',
  tartaruga: 'conic-gradient(#3b2414, #b5782f, #3b2414)',
  verde: '#5d6b45',
  vermelha: '#b3332b',
  vermelho: '#b3332b',
  vinho: '#7a1230',
}

/** CSS background for a color name; unknown names get a neutral swatch. */
export function swatch(color: string): string {
  return SWATCHES[color.toLowerCase()] ?? 'var(--muted-foreground)'
}
