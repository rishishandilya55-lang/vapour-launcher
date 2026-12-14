/**
 * Returns true while the seasonal Winter & Christmas event is active
 * (December 1 through January 31; ends automatically on February 1).
 */
export function isWinterSeason(date: Date = new Date()): boolean {
  const month = date.getMonth();
  return month === 11 || month === 0;
}

export const WINTER_SEASON_UNTIL_LABEL = "Feb 1";
