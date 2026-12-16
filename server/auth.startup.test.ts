import { describe, expect, it, vi } from "vitest";

// Workers prohibit secure random generation during module evaluation.
vi.mock("node:crypto", async importOriginal => {
  const crypto = await importOriginal<typeof import("node:crypto")>();
  return { ...crypto, randomBytes: () => { throw new Error("randomBytes called during module initialization"); } };
});

describe("Workers startup", () => {
  it("imports the authentication router without generating random bytes", async () => {
    await expect(import("./auth")).resolves.toHaveProperty("authRouter");
  });
});
