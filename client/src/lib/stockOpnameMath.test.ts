import { describe, expect, it } from "vitest";
import { calculateStockOut, sortStockOpnameItems } from "../../../shared/stockOpname";

describe("Stock Opname calculation and catalog order", () => {
  it("calculates stock out as opening plus incoming minus physical ending stock", () => {
    expect(calculateStockOut(100, 25, 87)).toBe(38);
    expect(calculateStockOut("15.4", "3.2", "16.1")).toBe(2);
  });

  it("keeps a negative result visible when ending stock exceeds available stock", () => {
    expect(calculateStockOut(5, 0, 7)).toBe(-2);
  });

  it("orders listed materials like the PDF and appends extra items alphabetically", () => {
    const items = ["Trashbag", "Tambahan Zebra", "UHT Ultra Milk", "Kopi Beans Blend", "Tambahan A"].map(name => ({ name }));
    expect(sortStockOpnameItems(items, item => item.name).map(item => item.name)).toEqual([
      "Kopi Beans Blend",
      "UHT Ultra Milk",
      "Trashbag",
      "Tambahan A",
      "Tambahan Zebra",
    ]);
  });

  it("matches case and common spelling variation in existing material names", () => {
    const items = ["Delifru Sirup Butterscotch", "diamond uht"].map(name => ({ name }));
    expect(sortStockOpnameItems(items, item => item.name).map(item => item.name)).toEqual([
      "diamond uht",
      "Delifru Sirup Butterscotch",
    ]);
  });
});
