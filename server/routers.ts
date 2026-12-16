import { router, protectedProcedure } from "./_core/trpc";
import { authRouter } from "./auth";
import { attendanceRouter, branchesRouter, dashboardRouter, transactionsRouter } from "./ops-basic";
import { inventoryRouter } from "./ops-inventory";
import { expensesRouter } from "./ops-expenses";
import { accountRouter, employeesRouter } from "./ops-employees";

export const appRouter = router({
  auth: authRouter,
  ops: router({
    access: protectedProcedure.query(({ ctx }) => ({ ...ctx.access, email: ctx.user.email || "" })),
    branches: branchesRouter,
    attendance: attendanceRouter,
    dashboard: dashboardRouter,
    transactions: transactionsRouter,
    inventory: inventoryRouter,
    expenses: expensesRouter,
    employees: employeesRouter,
    account: accountRouter,
  }),
});
export type AppRouter = typeof appRouter;
