import { publicProcedure, router } from "../trpc";

export const healthRouter = router({
  check: publicProcedure.query(() => ({
    ok: true,
    service: "hostel-api",
    time: new Date().toISOString(),
  })),
});
