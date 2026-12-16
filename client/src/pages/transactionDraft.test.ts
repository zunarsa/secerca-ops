import { describe, expect, it } from "vitest";
import { refreshDraft, editDraft, emptyDraft } from "./transactionDraft";

describe("transaction draft", () => {
  it("preserves the edited snapshot and values during background refresh", () => {
    const initial = refreshDraft(emptyDraft(), { version: 1, cash: "10" });
    const edited = editDraft(initial, "cash", "20");
    expect(refreshDraft(edited, { version: 2, cash: "30" })).toEqual(edited);
    expect(refreshDraft(emptyDraft(), { version: 2, cash: "30" }).expectedVersion).toBe(2);
  });
});
