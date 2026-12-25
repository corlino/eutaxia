/** A short fingerprint of the building, so light that no longer matches its shapes is noticed. */
export function shapeMark(parts: { positions: number[] }[]): number {
  let mark = 2166136261;
  for (const { positions } of parts) for (const value of positions) mark = Math.imul(mark ^ Math.round(value * 1000), 16777619) >>> 0;
  return mark;
}
