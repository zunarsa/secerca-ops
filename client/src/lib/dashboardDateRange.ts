export type DashboardDateRange = { startDate: string; endDate: string };

export function isValidCalendarDate(value: string): boolean {
  if (!/^\d{4}-\d{2}-\d{2}$/.test(value)) return false;
  const parsed = new Date(`${value}T00:00:00.000Z`);
  return Number.isFinite(parsed.getTime()) && parsed.toISOString().slice(0, 10) === value;
}

export function isValidDateRange(startDate: string, endDate: string): boolean {
  return isValidCalendarDate(startDate) && isValidCalendarDate(endDate) && startDate <= endDate;
}

export function monthDateRange(month: string): DashboardDateRange {
  if (!/^\d{4}-\d{2}$/.test(month) || !isValidCalendarDate(`${month}-01`)) {
    throw new RangeError("Bulan harus memakai format YYYY-MM yang valid.");
  }
  const lastDay = new Date(`${month}-01T00:00:00.000Z`);
  lastDay.setUTCMonth(lastDay.getUTCMonth() + 1, 0);
  return { startDate: `${month}-01`, endDate: lastDay.toISOString().slice(0, 10) };
}

export function monthLabel(month: string): string {
  if (!/^\d{4}-\d{2}$/.test(month) || !isValidCalendarDate(`${month}-01`)) {
    throw new RangeError("Bulan harus memakai format YYYY-MM yang valid.");
  }
  return new Intl.DateTimeFormat("id-ID", { month: "long", year: "numeric", timeZone: "UTC" })
    .format(new Date(`${month}-01T00:00:00.000Z`));
}
