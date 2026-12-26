import { and, eq, gt, isNull, sql } from "drizzle-orm";
import { users, localSessions, employees, employeeBranches, type User } from "../../drizzle/schema";
import { LOCAL_SESSION_COOKIE_NAME } from "../../shared/const";
import { fresh, getDb } from "../db";
import { readCookie } from "./cookies";
import { hashSessionToken } from "./password";
import { getRuntimeEnv } from "./runtimeEnv";

export const permissions = ["dashboard", "attendance", "inventory", "transactions", "expenses", "branches", "employees", "deleteEmployees"] as const;
export type Access = { authorized: boolean; employeeId: number | null; branchId: number | null; branchIds: number[] | null; permissions: string[]; role: string; name: string; avatarUrl: string | null };
export type Context = { req: Request; resHeaders: Headers; ipAddress: string; user: User | null; sessionTokenHash?: string; db: ReturnType<typeof getDb>; env: Record<string, unknown>; access: Access };
const denied = (): Access => ({ authorized: false, employeeId: null, branchId: null, branchIds: [], permissions: [], role: "user", name: "", avatarUrl: null });
export async function createContext({ req, resHeaders, ipAddress }: { req: Request; resHeaders: Headers; ipAddress: string }): Promise<Context> {
  const db = getDb(); const env = getRuntimeEnv();
  const base = { req, resHeaders, ipAddress, db, env, user: null, access: denied() };
  const token = readCookie(req, LOCAL_SESSION_COOKIE_NAME);
  if (!token || !/^[a-f0-9]{64}$/.test(token)) return base;
  const sessionTokenHash = hashSessionToken(token);
  const [row] = await db.select({ user: users }).from(localSessions).innerJoin(users, eq(users.id, localSessions.userId)).where(and(eq(localSessions.tokenHash, sessionTokenHash), gt(localSessions.expiresAt, new Date()), fresh)).limit(1);
  if (!row) return base;
  const user = row.user;
  if (user.role === "admin") {
    const [self] = user.email ? await db.select({ avatarUrl: employees.avatarUrl }).from(employees).where(and(sql`lower(${employees.email}) = ${user.email.trim().toLowerCase()}`, isNull(employees.deletedAt), fresh)).limit(1) : [];
    return { ...base, user, sessionTokenHash, access: { authorized: true, employeeId: null, branchId: null, branchIds: null, permissions: [...permissions], role: "admin", name: user.name || user.email || "", avatarUrl: self?.avatarUrl ?? null } };
  }
  if (!user.email) return { ...base, user, sessionTokenHash };
  const matches = await db.select().from(employees).where(and(sql`lower(${employees.email}) = ${user.email.trim().toLowerCase()}`, eq(employees.active, true), isNull(employees.deletedAt), fresh)).limit(2);
  if (matches.length !== 1) return { ...base, user, sessionTokenHash };
  const employee = matches[0];
  let granted: string[] = [];
  try { const parsed: unknown = JSON.parse(employee.permissions); if (Array.isArray(parsed) && parsed.every(p => typeof p === "string" && permissions.includes(p as typeof permissions[number]))) granted = parsed; } catch { /* malformed grants deny */ }
  const branches = await db.select({ id: employeeBranches.branchId }).from(employeeBranches).where(and(eq(employeeBranches.employeeId, employee.id), fresh));
  const ids = [...new Set([...branches.map(b => b.id), ...(employee.branchId ? [employee.branchId] : [])])];
  return { ...base, user, sessionTokenHash, access: { authorized: true, employeeId: employee.id, branchId: employee.branchId, branchIds: employee.allBranches ? null : ids, permissions: granted, role: employee.role, name: employee.name, avatarUrl: employee.avatarUrl ?? null } };
}
