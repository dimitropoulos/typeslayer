export const WORKING_DAYS = 5;

/** The hours in a week that nobody, and nothing, has to wait anymore */
export const savedHours = ({
  before,
  after,
  checksPerDay,
}: {
  before: number;
  after: number;
  checksPerDay: number;
}) => {
  const hours =
    (Math.max(0, before - after) * checksPerDay * WORKING_DAYS) / 3600;
  // a few hours need a decimal, and hundreds of them don't
  return hours < 10 ? Math.round(hours * 10) / 10 : Math.round(hours);
};
