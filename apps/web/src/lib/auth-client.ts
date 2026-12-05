"use client";

import { createAuthClient } from "better-auth/react";
import { emailOTPClient } from "better-auth/client/plugins";

// No baseURL: the auth API lives on the same origin as the app, so the client
// uses the current page's origin. This keeps a build-time NEXT_PUBLIC_* value
// (e.g. localhost) from leaking into production bundles.
export const authClient = createAuthClient({
  plugins: [emailOTPClient()],
});
