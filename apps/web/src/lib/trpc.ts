"use client";

import { createTRPCReact } from "@trpc/react-query";
import type { AppRouter } from "@hostel/api";

export const trpc = createTRPCReact<AppRouter>();
