/** Pitch trim as the pilot reads it: "neutral", "20 % nose up". */
export function trimText(trim: number): string {
  const pct = Math.round(trim * 100);
  return pct === 0 ? 'neutral' : `${Math.abs(pct)} % nose ${pct > 0 ? 'up' : 'down'}`;
}
