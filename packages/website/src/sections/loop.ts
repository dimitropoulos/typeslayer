export const WORKING_DAYS = 250;

/** The hours in a year that somebody, or something, waits for no reason */
export const wastedHours = ({
  before,
  after,
  checksPerDay,
}: {
  before: number;
  after: number;
  checksPerDay: number;
}) =>
  Math.round(
    (Math.max(0, before - after) * checksPerDay * WORKING_DAYS) / 3600,
  );
