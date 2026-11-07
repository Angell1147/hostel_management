import { appRouter } from "./root";
import { createCallerFactory } from "./trpc";

export { appRouter, type AppRouter } from "./root";
export { createContext } from "./context";
export { type Context, type Role } from "./trpc";

export const createCaller = createCallerFactory(appRouter);
export { runScheduledVacate } from "./lib/reallotment";
