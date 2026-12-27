import { readFileSync } from "node:fs";
import { describe, expect, it } from "vitest";

const home = readFileSync(new URL("./Home.tsx", import.meta.url), "utf8");

describe("operational data synchronization", () => {
  it("does not schedule periodic query refetches", () => {
    expect(home).not.toMatch(/refetchInterval\s*:/);
  });

  it("does not claim that data is live or periodically synchronized", () => {
    expect(home).not.toMatch(/Data tersinkron otomatis setiap|Laporan stok live|> Live<|`Live ·/);
  });

  it("retains mutation invalidation and protects dirty stock drafts", () => {
    expect(home).toContain("await utils.ops.invalidate()");
    expect(home).toContain("if (dirtyItems[row.itemId]) continue");
    expect(home).toContain("if (inventoryDirty) return true".replace("if (inventoryDirty)", "if (!inventoryDirty)"));
  });
});
