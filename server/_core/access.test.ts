import { describe, expect, it } from "vitest";
import { requireBranch, requirePermission } from "./trpc";

describe("authorization guards", () => {
  it("rejects missing, malformed, and ungranted access", () => {
    for (const access of [undefined, { authorized: false, permissions: ["inventory"], branchIds: null }, { authorized: true, permissions: [], branchIds: [] }]) {
      expect(() => requirePermission({ access } as never, "inventory")).toThrow();
    }
  });
  it("permits only explicitly assigned branches", () => {
    const ctx = { access: { authorized: true, permissions: ["inventory"], branchIds: [1] } } as never;
    expect(() => requirePermission(ctx, "inventory")).not.toThrow();
    expect(() => requireBranch(ctx, 1)).not.toThrow();
    expect(() => requireBranch(ctx, 2)).toThrow();
  });
});
