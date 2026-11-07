import { toNextJsHandler } from "better-auth/next-js";
import { auth } from "@hostel/auth";

export const { GET, POST } = toNextJsHandler(auth);
