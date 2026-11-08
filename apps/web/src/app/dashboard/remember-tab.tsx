"use client";

import { useEffect } from "react";
import { DASHBOARD_TAB_COOKIE } from "./tabs";

// Remembers the last opened dashboard tab for the next visit (D-130).
export function RememberTab({ tab }: { tab: string }) {
  useEffect(() => {
    document.cookie = `${DASHBOARD_TAB_COOKIE}=${tab}; path=/; max-age=${60 * 60 * 24 * 365}; samesite=lax`;
  }, [tab]);
  return null;
}
