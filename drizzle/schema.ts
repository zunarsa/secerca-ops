import { sql } from "drizzle-orm";
import {
  boolean,
  index,
  integer,
  numeric,
  pgEnum,
  pgTable,
  primaryKey,
  serial,
  text,
  timestamp,
  uniqueIndex,
  varchar,
} from "drizzle-orm/pg-core";

export const userRoleEnum = pgEnum("user_role", ["user", "admin"]);
export const employeeRoleEnum = pgEnum("employee_role", ["manager", "shift_lead", "barista"]);
const instant = (name: string) => timestamp(name, { withTimezone: true, mode: "date" });

export const users = pgTable("users", {
  id: serial("id").primaryKey(),
  openId: varchar("openId", { length: 64 }).notNull(),
  name: text("name"),
  email: varchar("email", { length: 320 }),
  loginMethod: varchar("loginMethod", { length: 64 }),
  role: userRoleEnum("role").default("user").notNull(),
  createdAt: instant("createdAt").defaultNow().notNull(),
  updatedAt: instant("updatedAt").defaultNow().$onUpdate(() => new Date()).notNull(),
  lastSignedIn: instant("lastSignedIn").defaultNow().notNull(),
}, table => [uniqueIndex("users_openId_unique").on(table.openId), uniqueIndex("users_email_lower_unique").on(sql`lower(${table.email})`)]);

export const branches = pgTable("branches", {
  id: serial("id").primaryKey(),
  name: varchar("name", { length: 160 }).notNull(),
  address: text("address"),
  active: boolean("active").default(true).notNull(),
  createdAt: instant("createdAt").defaultNow().notNull(),
}, table => [index("branches_active_idx").on(table.active)]);

export const employees = pgTable("employees", {
  id: serial("id").primaryKey(),
  name: varchar("name", { length: 160 }).notNull(),
  email: varchar("email", { length: 320 }).notNull(),
  phone: varchar("phone", { length: 50 }),
  branchId: integer("branchId").references(() => branches.id, { onDelete: "set null" }),
  role: employeeRoleEnum("role").default("barista").notNull(),
  permissions: text("permissions").notNull(),
  allBranches: boolean("allBranches").default(false).notNull(),
  active: boolean("active").default(true).notNull(),
  avatarUrl: text("avatarUrl"),
  createdAt: instant("createdAt").defaultNow().notNull(),
  deletedAt: instant("deletedAt"),
}, table => [
  uniqueIndex("employees_email_unique").on(table.email),
  index("employees_branch_idx").on(table.branchId),
  index("employees_active_idx").on(table.active),
  index("employees_deleted_idx").on(table.deletedAt),
]);

export const employeeBranches = pgTable("employee_branches", {
  employeeId: integer("employeeId").notNull().references(() => employees.id, { onDelete: "cascade" }),
  branchId: integer("branchId").notNull().references(() => branches.id, { onDelete: "cascade" }),
  createdAt: instant("createdAt").defaultNow().notNull(),
}, table => [
  primaryKey({ columns: [table.employeeId, table.branchId] }),
  index("employee_branches_branch_idx").on(table.branchId),
]);

export const attendance = pgTable("attendance", {
  id: serial("id").primaryKey(),
  employeeId: integer("employeeId").notNull().references(() => employees.id, { onDelete: "cascade" }),
  branchId: integer("branchId").notNull().references(() => branches.id, { onDelete: "cascade" }),
  attendanceDate: varchar("attendanceDate", { length: 10 }).notNull(),
  checkIn: instant("checkIn").defaultNow().notNull(),
  checkOut: instant("checkOut"),
  note: text("note"),
  createdAt: instant("createdAt").defaultNow().notNull(),
}, table => [
  uniqueIndex("attendance_employee_branch_date_uq").on(table.employeeId, table.branchId, table.attendanceDate),
  index("attendance_date_idx").on(table.attendanceDate),
]);

export const inventoryItems = pgTable("inventory_items", {
  id: serial("id").primaryKey(),
  name: varchar("name", { length: 160 }).notNull(),
  description: text("description"),
  unit: varchar("unit", { length: 40 }).notNull(),
  active: boolean("active").default(true).notNull(),
  createdAt: instant("createdAt").defaultNow().notNull(),
}, table => [uniqueIndex("inventory_items_name_uq").on(table.name)]);

export const stockCounts = pgTable("stock_counts", {
  id: serial("id").primaryKey(),
  branchId: integer("branchId").notNull().references(() => branches.id, { onDelete: "cascade" }),
  itemId: integer("itemId").notNull().references(() => inventoryItems.id, { onDelete: "cascade" }),
  countDate: varchar("countDate", { length: 10 }).notNull(),
  openingStock: numeric("openingStock", { precision: 14, scale: 3 }).default("0").notNull(),
  stockIn: numeric("stockIn", { precision: 14, scale: 3 }).default("0").notNull(),
  stockOut: numeric("stockOut", { precision: 14, scale: 3 }).default("0").notNull(),
  quantity: numeric("quantity", { precision: 14, scale: 3 }).notNull(),
  note: text("note"),
  createdBy: varchar("createdBy", { length: 320 }).notNull(),
  createdAt: instant("createdAt").defaultNow().notNull(),
}, table => [
  uniqueIndex("stock_counts_branch_item_date_uq").on(table.branchId, table.itemId, table.countDate),
  index("stock_counts_date_idx").on(table.countDate),
]);

export const dailyTransactions = pgTable("daily_transactions", {
  id: serial("id").primaryKey(),
  branchId: integer("branchId").notNull().references(() => branches.id, { onDelete: "cascade" }),
  transactionDate: varchar("transactionDate", { length: 10 }).notNull(),
  version: integer("version").default(1).notNull(),
  cash: numeric("cash", { precision: 14, scale: 2 }).default("0").notNull(),
  qris: numeric("qris", { precision: 14, scale: 2 }).default("0").notNull(),
  ovo: numeric("ovo", { precision: 14, scale: 2 }).default("0").notNull(),
  shopeePay: numeric("shopeePay", { precision: 14, scale: 2 }).default("0").notNull(),
  gopay: numeric("gopay", { precision: 14, scale: 2 }).default("0").notNull(),
  orderCount: integer("orderCount").default(0).notNull(),
  note: text("note"),
  createdBy: varchar("createdBy", { length: 320 }).notNull(),
  createdAt: instant("createdAt").defaultNow().notNull(),
}, table => [
  uniqueIndex("daily_transactions_branch_date_uq").on(table.branchId, table.transactionDate),
  index("daily_transactions_date_idx").on(table.transactionDate),
]);

export const expenses = pgTable("expenses", {
  id: serial("id").primaryKey(),
  branchId: integer("branchId").references(() => branches.id, { onDelete: "set null" }),
  expenseDate: varchar("expenseDate", { length: 10 }).notNull(),
  category: varchar("category", { length: 120 }).notNull(),
  description: text("description").notNull(),
  amount: numeric("amount", { precision: 14, scale: 2 }).notNull(),
  vendor: varchar("vendor", { length: 180 }),
  receiptKey: varchar("receiptKey", { length: 512 }),
  receiptName: varchar("receiptName", { length: 255 }),
  createdBy: varchar("createdBy", { length: 320 }).notNull(),
  createdAt: instant("createdAt").defaultNow().notNull(),
}, table => [
  index("expenses_branch_date_idx").on(table.branchId, table.expenseDate),
  index("expenses_date_idx").on(table.expenseDate),
]);

export const activity = pgTable("activity", {
  id: serial("id").primaryKey(),
  branchId: integer("branchId").references(() => branches.id, { onDelete: "set null" }),
  actor: varchar("actor", { length: 180 }).notNull(),
  action: varchar("action", { length: 100 }).notNull(),
  detail: text("detail").notNull(),
  createdAt: instant("createdAt").defaultNow().notNull(),
}, table => [index("activity_branch_time_idx").on(table.branchId, table.createdAt)]);

export const localCredentials = pgTable("local_credentials", {
  userId: integer("userId").primaryKey().references(() => users.id, { onDelete: "cascade" }),
  passwordHash: varchar("passwordHash", { length: 256 }).notNull(),
  createdAt: instant("createdAt").defaultNow().notNull(),
  updatedAt: instant("updatedAt").defaultNow().$onUpdate(() => new Date()).notNull(),
});

export const localSessions = pgTable("local_sessions", {
  tokenHash: varchar("tokenHash", { length: 64 }).primaryKey(),
  userId: integer("userId").notNull().references(() => users.id, { onDelete: "cascade" }),
  expiresAt: instant("expiresAt").notNull(),
  createdAt: instant("createdAt").defaultNow().notNull(),
}, table => [
  index("local_sessions_user_idx").on(table.userId),
  index("local_sessions_expiry_idx").on(table.expiresAt),
]);

export const localLoginAttempts = pgTable("local_login_attempts", {
  attemptKey: varchar("attemptKey", { length: 64 }).primaryKey(),
  failures: integer("failures").default(0).notNull(),
  windowStartedAt: instant("windowStartedAt").notNull(),
  lockedUntil: instant("lockedUntil"),
  updatedAt: instant("updatedAt").defaultNow().$onUpdate(() => new Date()).notNull(),
});

/** Penomoran nota per tanggal+cabang. Menjamin {seq} unik walau upload bersamaan. */
export const receiptSequence = pgTable("receipt_sequence", {
  expenseDate: varchar("expenseDate", { length: 10 }).notNull(),
  // 0 = pengeluaran umum tanpa cabang; sengaja tanpa FK agar penanda itu valid.
  branchId: integer("branchId").notNull(),
  lastSeq: integer("lastSeq").default(0).notNull(),
  updatedAt: instant("updatedAt").defaultNow().$onUpdate(() => new Date()).notNull(),
}, table => [primaryKey({ columns: [table.expenseDate, table.branchId] })]);

export type User = typeof users.$inferSelect;
export type InsertUser = typeof users.$inferInsert;
export type Branch = typeof branches.$inferSelect;
export type Employee = typeof employees.$inferSelect;
