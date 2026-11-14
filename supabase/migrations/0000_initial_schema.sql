CREATE TYPE "public"."employee_role" AS ENUM('manager', 'shift_lead', 'barista');--> statement-breakpoint
CREATE TYPE "public"."user_role" AS ENUM('user', 'admin');--> statement-breakpoint
CREATE TABLE "activity" (
	"id" serial PRIMARY KEY NOT NULL,
	"branchId" integer,
	"actor" varchar(180) NOT NULL,
	"action" varchar(100) NOT NULL,
	"detail" text NOT NULL,
	"createdAt" timestamp with time zone DEFAULT now() NOT NULL
);
--> statement-breakpoint
CREATE TABLE "attendance" (
	"id" serial PRIMARY KEY NOT NULL,
	"employeeId" integer NOT NULL,
	"branchId" integer NOT NULL,
	"attendanceDate" varchar(10) NOT NULL,
	"checkIn" timestamp with time zone DEFAULT now() NOT NULL,
	"checkOut" timestamp with time zone,
	"note" text,
	"createdAt" timestamp with time zone DEFAULT now() NOT NULL
);
--> statement-breakpoint
CREATE TABLE "branches" (
	"id" serial PRIMARY KEY NOT NULL,
	"name" varchar(160) NOT NULL,
	"address" text,
	"active" boolean DEFAULT true NOT NULL,
	"createdAt" timestamp with time zone DEFAULT now() NOT NULL
);
--> statement-breakpoint
CREATE TABLE "daily_transactions" (
	"id" serial PRIMARY KEY NOT NULL,
	"branchId" integer NOT NULL,
	"transactionDate" varchar(10) NOT NULL,
	"cash" numeric(14, 2) DEFAULT '0' NOT NULL,
	"qris" numeric(14, 2) DEFAULT '0' NOT NULL,
	"ovo" numeric(14, 2) DEFAULT '0' NOT NULL,
	"shopeePay" numeric(14, 2) DEFAULT '0' NOT NULL,
	"gopay" numeric(14, 2) DEFAULT '0' NOT NULL,
	"orderCount" integer DEFAULT 0 NOT NULL,
	"note" text,
	"createdBy" varchar(320) NOT NULL,
	"createdAt" timestamp with time zone DEFAULT now() NOT NULL
);
--> statement-breakpoint
CREATE TABLE "employee_branches" (
	"employeeId" integer NOT NULL,
	"branchId" integer NOT NULL,
	"createdAt" timestamp with time zone DEFAULT now() NOT NULL,
	CONSTRAINT "employee_branches_employeeId_branchId_pk" PRIMARY KEY("employeeId","branchId")
);
--> statement-breakpoint
CREATE TABLE "employees" (
	"id" serial PRIMARY KEY NOT NULL,
	"name" varchar(160) NOT NULL,
	"email" varchar(320) NOT NULL,
	"phone" varchar(50),
	"branchId" integer,
	"role" "employee_role" DEFAULT 'barista' NOT NULL,
	"permissions" text NOT NULL,
	"allBranches" boolean DEFAULT false NOT NULL,
	"active" boolean DEFAULT true NOT NULL,
	"createdAt" timestamp with time zone DEFAULT now() NOT NULL,
	"deletedAt" timestamp with time zone
);
--> statement-breakpoint
CREATE TABLE "expenses" (
	"id" serial PRIMARY KEY NOT NULL,
	"branchId" integer,
	"expenseDate" varchar(10) NOT NULL,
	"category" varchar(120) NOT NULL,
	"description" text NOT NULL,
	"amount" numeric(14, 2) NOT NULL,
	"vendor" varchar(180),
	"receiptKey" varchar(512),
	"receiptName" varchar(255),
	"createdBy" varchar(320) NOT NULL,
	"createdAt" timestamp with time zone DEFAULT now() NOT NULL
);
--> statement-breakpoint
CREATE TABLE "inventory_items" (
	"id" serial PRIMARY KEY NOT NULL,
	"name" varchar(160) NOT NULL,
	"description" text,
	"unit" varchar(40) NOT NULL,
	"active" boolean DEFAULT true NOT NULL,
	"createdAt" timestamp with time zone DEFAULT now() NOT NULL
);
--> statement-breakpoint
CREATE TABLE "local_credentials" (
	"userId" integer PRIMARY KEY NOT NULL,
	"passwordHash" varchar(256) NOT NULL,
	"createdAt" timestamp with time zone DEFAULT now() NOT NULL,
	"updatedAt" timestamp with time zone DEFAULT now() NOT NULL
);
--> statement-breakpoint
CREATE TABLE "local_login_attempts" (
	"attemptKey" varchar(64) PRIMARY KEY NOT NULL,
	"failures" integer DEFAULT 0 NOT NULL,
	"windowStartedAt" timestamp with time zone NOT NULL,
	"lockedUntil" timestamp with time zone,
	"updatedAt" timestamp with time zone DEFAULT now() NOT NULL
);
--> statement-breakpoint
CREATE TABLE "local_sessions" (
	"tokenHash" varchar(64) PRIMARY KEY NOT NULL,
	"userId" integer NOT NULL,
	"expiresAt" timestamp with time zone NOT NULL,
	"createdAt" timestamp with time zone DEFAULT now() NOT NULL
);
--> statement-breakpoint
CREATE TABLE "stock_counts" (
	"id" serial PRIMARY KEY NOT NULL,
	"branchId" integer NOT NULL,
	"itemId" integer NOT NULL,
	"countDate" varchar(10) NOT NULL,
	"openingStock" numeric(14, 3) DEFAULT '0' NOT NULL,
	"stockIn" numeric(14, 3) DEFAULT '0' NOT NULL,
	"stockOut" numeric(14, 3) DEFAULT '0' NOT NULL,
	"quantity" numeric(14, 3) NOT NULL,
	"note" text,
	"createdBy" varchar(320) NOT NULL,
	"createdAt" timestamp with time zone DEFAULT now() NOT NULL
);
--> statement-breakpoint
CREATE TABLE "users" (
	"id" serial PRIMARY KEY NOT NULL,
	"openId" varchar(64) NOT NULL,
	"name" text,
	"email" varchar(320),
	"loginMethod" varchar(64),
	"role" "user_role" DEFAULT 'user' NOT NULL,
	"createdAt" timestamp with time zone DEFAULT now() NOT NULL,
	"updatedAt" timestamp with time zone DEFAULT now() NOT NULL,
	"lastSignedIn" timestamp with time zone DEFAULT now() NOT NULL
);
--> statement-breakpoint
ALTER TABLE "activity" ADD CONSTRAINT "activity_branchId_branches_id_fk" FOREIGN KEY ("branchId") REFERENCES "public"."branches"("id") ON DELETE set null ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "attendance" ADD CONSTRAINT "attendance_employeeId_employees_id_fk" FOREIGN KEY ("employeeId") REFERENCES "public"."employees"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "attendance" ADD CONSTRAINT "attendance_branchId_branches_id_fk" FOREIGN KEY ("branchId") REFERENCES "public"."branches"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "daily_transactions" ADD CONSTRAINT "daily_transactions_branchId_branches_id_fk" FOREIGN KEY ("branchId") REFERENCES "public"."branches"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "employee_branches" ADD CONSTRAINT "employee_branches_employeeId_employees_id_fk" FOREIGN KEY ("employeeId") REFERENCES "public"."employees"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "employee_branches" ADD CONSTRAINT "employee_branches_branchId_branches_id_fk" FOREIGN KEY ("branchId") REFERENCES "public"."branches"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "employees" ADD CONSTRAINT "employees_branchId_branches_id_fk" FOREIGN KEY ("branchId") REFERENCES "public"."branches"("id") ON DELETE set null ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "expenses" ADD CONSTRAINT "expenses_branchId_branches_id_fk" FOREIGN KEY ("branchId") REFERENCES "public"."branches"("id") ON DELETE set null ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "local_credentials" ADD CONSTRAINT "local_credentials_userId_users_id_fk" FOREIGN KEY ("userId") REFERENCES "public"."users"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "local_sessions" ADD CONSTRAINT "local_sessions_userId_users_id_fk" FOREIGN KEY ("userId") REFERENCES "public"."users"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "stock_counts" ADD CONSTRAINT "stock_counts_branchId_branches_id_fk" FOREIGN KEY ("branchId") REFERENCES "public"."branches"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "stock_counts" ADD CONSTRAINT "stock_counts_itemId_inventory_items_id_fk" FOREIGN KEY ("itemId") REFERENCES "public"."inventory_items"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
CREATE INDEX "activity_branch_time_idx" ON "activity" USING btree ("branchId","createdAt");--> statement-breakpoint
CREATE UNIQUE INDEX "attendance_employee_branch_date_uq" ON "attendance" USING btree ("employeeId","branchId","attendanceDate");--> statement-breakpoint
CREATE INDEX "attendance_date_idx" ON "attendance" USING btree ("attendanceDate");--> statement-breakpoint
CREATE INDEX "branches_active_idx" ON "branches" USING btree ("active");--> statement-breakpoint
CREATE UNIQUE INDEX "daily_transactions_branch_date_uq" ON "daily_transactions" USING btree ("branchId","transactionDate");--> statement-breakpoint
CREATE INDEX "daily_transactions_date_idx" ON "daily_transactions" USING btree ("transactionDate");--> statement-breakpoint
CREATE INDEX "employee_branches_branch_idx" ON "employee_branches" USING btree ("branchId");--> statement-breakpoint
CREATE UNIQUE INDEX "employees_email_unique" ON "employees" USING btree ("email");--> statement-breakpoint
CREATE INDEX "employees_branch_idx" ON "employees" USING btree ("branchId");--> statement-breakpoint
CREATE INDEX "employees_active_idx" ON "employees" USING btree ("active");--> statement-breakpoint
CREATE INDEX "employees_deleted_idx" ON "employees" USING btree ("deletedAt");--> statement-breakpoint
CREATE INDEX "expenses_branch_date_idx" ON "expenses" USING btree ("branchId","expenseDate");--> statement-breakpoint
CREATE INDEX "expenses_date_idx" ON "expenses" USING btree ("expenseDate");--> statement-breakpoint
CREATE UNIQUE INDEX "inventory_items_name_uq" ON "inventory_items" USING btree ("name");--> statement-breakpoint
CREATE INDEX "local_sessions_user_idx" ON "local_sessions" USING btree ("userId");--> statement-breakpoint
CREATE INDEX "local_sessions_expiry_idx" ON "local_sessions" USING btree ("expiresAt");--> statement-breakpoint
CREATE UNIQUE INDEX "stock_counts_branch_item_date_uq" ON "stock_counts" USING btree ("branchId","itemId","countDate");--> statement-breakpoint
CREATE INDEX "stock_counts_date_idx" ON "stock_counts" USING btree ("countDate");--> statement-breakpoint
CREATE UNIQUE INDEX "users_openId_unique" ON "users" USING btree ("openId");