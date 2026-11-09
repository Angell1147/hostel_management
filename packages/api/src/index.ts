import { appRouter } from "./root";
import { createCallerFactory } from "./trpc";

export { appRouter, type AppRouter } from "./root";
export { createContext } from "./context";
export { type Context, type Role } from "./trpc";
export {
  FEE_DATASETS,
  GENERAL_DATASETS,
  MESS_DATASETS,
  type FeeDataset,
  type GeneralDataset,
  type MessDataset,
} from "./routers/exports";

export const createCaller = createCallerFactory(appRouter);
export { runScheduledVacate } from "./lib/reallotment";
