import { createCaller, createContext } from "@hostel/api";
import type { FeeDataset, GeneralDataset, MessDataset } from "@hostel/api";
import { FEE_DATASETS, GENERAL_DATASETS, MESS_DATASETS } from "@hostel/api";

export const dynamic = "force-dynamic";

function isOneOf<T extends string>(values: readonly T[], value: string | null): value is T {
  return value !== null && (values as readonly string[]).includes(value);
}

function problem(message: string, status: number) {
  return new Response(message, {
    status,
    headers: { "Content-Type": "text/plain; charset=utf-8", "Cache-Control": "no-store" },
  });
}

export async function GET(request: Request) {
  const { searchParams } = new URL(request.url);
  const type = searchParams.get("type");
  const dataset = searchParams.get("dataset");
  const month = searchParams.get("month") ?? undefined;
  const hostelId = searchParams.get("hostelId") ?? undefined;
  const messId = searchParams.get("messId") ?? undefined;
  const from = searchParams.get("from") ?? undefined;
  const to = searchParams.get("to") ?? undefined;

  try {
    const ctx = await createContext({ headers: request.headers });
    if (!ctx.session) return problem("Sign in to download exports.", 401);
    const caller = createCaller(ctx);

    if (type === "general" && isOneOf<GeneralDataset>(GENERAL_DATASETS, dataset)) {
      const file = await caller.exports.general({ dataset, hostelId, from, to });
      return download(file.filename, file.csv);
    }
    if (type === "mess" && isOneOf<MessDataset>(MESS_DATASETS, dataset)) {
      const file = await caller.exports.mess({ dataset, messId, month });
      return download(file.filename, file.csv);
    }
    if (type === "fees" && isOneOf<FeeDataset>(FEE_DATASETS, dataset)) {
      const file = await caller.exports.fees({ dataset });
      return download(file.filename, file.csv);
    }
    return problem("Unknown export type or dataset.", 400);
  } catch (error) {
    const code = (error as { code?: string }).code;
    if (code === "FORBIDDEN") return problem("You do not have access to this export.", 403);
    if (code === "UNAUTHORIZED") return problem("Sign in to download exports.", 401);
    if (code === "BAD_REQUEST") return problem("Invalid export request.", 400);
    console.error("export failed", error);
    return problem("The export could not be generated.", 500);
  }
}

function download(filename: string, csv: string) {
  return new Response(csv, {
    headers: {
      "Content-Type": "text/csv; charset=utf-8",
      "Content-Disposition": `attachment; filename="${filename}"`,
      "Cache-Control": "no-store",
    },
  });
}
