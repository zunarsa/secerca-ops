import { expect, it } from "vitest";
import { appRouter } from "./routers";

it("mounts auth and operations and blocks anonymous access", async () => {
  const caller = appRouter.createCaller({ user: null } as never);
  await expect(caller.ops.branches.list()).rejects.toMatchObject({ code: "UNAUTHORIZED" });
  await expect(caller.auth.me()).resolves.toBeNull();
});
