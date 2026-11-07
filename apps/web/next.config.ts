import path from "node:path";
import { config as loadEnv } from "dotenv";
import type { NextConfig } from "next";

loadEnv({ path: "../../.env" });

const nextConfig: NextConfig = {
  outputFileTracingRoot: path.resolve(process.cwd(), "../../"),
  transpilePackages: [
    "@hostel/api",
    "@hostel/auth",
    "@hostel/db",
    "@hostel/i18n",
    "@hostel/ui",
  ],
};

export default nextConfig;
