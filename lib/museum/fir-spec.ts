/** The Christmas fir on the forecourt, in its tub, from Advent until Epiphany. */
export const FIR = { x: 9.6, y: -0.6, z: 40.6, tub: 0.56, girth: 0.62, height: 6.2, radius: 1.75 } as const;

export function firSeason(date: Date): boolean {
  return date.getMonth() === 11 || (date.getMonth() === 0 && date.getDate() <= 6);
}
