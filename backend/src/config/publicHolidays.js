/**
 * Public-holiday calendar. Parkwise has no built-in holiday dataset: dates must be supplied
 * from an authoritative calendar via PUBLIC_HOLIDAY_DATES (comma-separated YYYY-MM-DD,
 * Kuala Lumpur dates). Without it the calendar is reported as "not_configured" and every
 * cost estimate carries a public-holiday caveat instead of silently assuming a weekday.
 */
export function configuredHolidayDates(env = process.env) {
  return new Set(
    String(env.PUBLIC_HOLIDAY_DATES || '')
      .split(',')
      .map((value) => value.trim())
      .filter((value) => /^\d{4}-\d{2}-\d{2}$/.test(value) && !Number.isNaN(new Date(`${value}T00:00:00Z`).getTime()))
  );
}

export function holidayCalendarStatus(env = process.env) {
  return configuredHolidayDates(env).size ? 'configured' : 'not_configured';
}
