import { describe, expect, it } from "vitest";
import { isValidDateRange, monthDateRange, monthLabel } from "./dashboardDateRange";

describe("dashboard date ranges", () => {
  it("uses the first and last calendar days of a month", () => {
    expect(monthDateRange("2026-10")).toEqual({ startDate: "2026-10-01", endDate: "2026-10-31" });
  });

  it("handles leap years and short months", () => {
    expect(monthDateRange("2024-02")).toEqual({ startDate: "2024-02-01", endDate: "2024-02-29" });
    expect(monthDateRange("2025-02")).toEqual({ startDate: "2025-02-01", endDate: "2025-02-28" });
  });

  it("rejects invalid month keys", () => {
    expect(() => monthDateRange("2026-13")).toThrow(RangeError);
    expect(() => monthDateRange("2026-2")).toThrow(RangeError);
  });

  it("validates custom date ranges and keeps start on or before end", () => {
    expect(isValidDateRange("2026-04-01", "2026-04-30")).toBe(true);
    expect(isValidDateRange("2026-02-30", "2026-03-01")).toBe(false);
    expect(isValidDateRange("2026-04-02", "2026-04-01")).toBe(false);
  });

  it("labels a selected calendar month in Indonesian", () => {
    expect(monthLabel("2026-10")).toBe("Oktober 2026");
  });
});
