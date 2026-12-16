import { describe, expect, it } from "vitest";
import { appRouter } from "./routers";

const context = (role: string) => ({ user: { id: 1, role, email: "staff@example.com", name: "Staff" }, access: { authorized: true, role, employeeId: 1, branchId: 1, branchIds: [1], permissions: ["employees", "deleteEmployees"], name: "Staff" }, db: {} }) as any;

describe("employee management authorization", () => {
  it("denies employee managers from creating accounts and granting privileges", async () => {
    const caller = appRouter.createCaller(context("manager"));
    await expect(caller.ops.employees.create({ name: "Example", email: "e@example.com", password: "password123", role: "barista", permissions: ["employees"], branchIds: [1], allBranches: false })).rejects.toMatchObject({ code: "FORBIDDEN" });
  });
});
