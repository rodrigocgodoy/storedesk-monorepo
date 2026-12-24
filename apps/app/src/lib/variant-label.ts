interface VariantLike {
  variantName?: string | null
  attributes?: { color?: string | null; size?: string | null } | null
}

/**
 * One name for a variant everywhere ("Azul · M"). Built from the color and size
 * attributes when the variant has them, so the stock table, the search results
 * and the entry lines never disagree; falls back to the stored name, or ''.
 */
export function variantLabel(level: VariantLike): string {
  const fromAttributes = [level.attributes?.color, level.attributes?.size]
    .filter(Boolean)
    .join(' · ')
  return fromAttributes || level.variantName || ''
}
