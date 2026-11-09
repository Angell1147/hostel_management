import { adminRouter } from "./routers/admin";
import { allocationsRouter } from "./routers/allocations";
import { authRouter } from "./routers/auth";
import { complaintsRouter } from "./routers/complaints";
import { dashboardRouter } from "./routers/dashboard";
import { exportsRouter } from "./routers/exports";
import { feesRouter } from "./routers/fees";
import { groupsRouter } from "./routers/groups";
import { healthRouter } from "./routers/health";
import { hostelsRouter } from "./routers/hostels";
import { marketplaceRouter } from "./routers/marketplace";
import { messRouter } from "./routers/mess";
import { noticesRouter } from "./routers/notices";
import { notificationsRouter } from "./routers/notifications";
import { offersRouter } from "./routers/offers";
import { ranklistRouter } from "./routers/ranklist";
import { reallotmentRouter } from "./routers/reallotment";
import { securityRouter } from "./routers/security";
import { settingsRouter } from "./routers/settings";
import { structureRouter } from "./routers/structure";
import { studentsRouter } from "./routers/students";
import { router } from "./trpc";

export const appRouter = router({
  health: healthRouter,
  auth: authRouter,
  hostels: hostelsRouter,
  mess: messRouter,
  fees: feesRouter,
  students: studentsRouter,
  groups: groupsRouter,
  ranklist: ranklistRouter,
  offers: offersRouter,
  structure: structureRouter,
  allocations: allocationsRouter,
  settings: settingsRouter,
  security: securityRouter,
  notices: noticesRouter,
  complaints: complaintsRouter,
  marketplace: marketplaceRouter,
  admin: adminRouter,
  reallotment: reallotmentRouter,
  notifications: notificationsRouter,
  dashboard: dashboardRouter,
  exports: exportsRouter,
});

export type AppRouter = typeof appRouter;
