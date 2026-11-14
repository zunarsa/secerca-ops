import { describe, expect, it } from "vitest";
import { escapeCsvCell } from "./exportCsv";

describe("escapeCsvCell", () => {
  it.each(["=1+1", "+SUM(A1:A2)", "-1+1", "@CMD", "\t=1+1"])("neutralizes spreadsheet formula prefix %s", value => {
    expect(escapeCsvCell(value)).toBe(`"'${value.replace(/"/g, '""')}"`);
  });

  it("preserves ordinary text and numeric values while quoting cells", () => {
    expect(escapeCsvCell("teal, coffee")).toBe('"teal, coffee"');
    expect(escapeCsvCell(-1)).toBe('"-1"');
  });
});
