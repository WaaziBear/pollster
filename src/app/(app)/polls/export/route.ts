import { NextResponse } from "next/server";
import { getSessionUser } from "@/lib/auth-guards";
import { buildMultiPollWorkbook } from "@/lib/export/results-workbook";
import {
  parseExportIds,
  collectExportInputs,
  MAX_EXPORT_POLLS,
} from "@/lib/export/multi-poll";

// exceljs writes an XLSX buffer server-side; requires the Node.js runtime.
export const runtime = "nodejs";

/**
 * Shared handler for GET (?ids=a,b,c) and POST ({ ids: [...] }). Streams a
 * single .xlsx with one Summary + Responses sheet per accessible poll, plus an
 * Index sheet. Inaccessible/unknown ids are silently skipped (counted on the
 * Index); 403 only when NONE are accessible.
 */
async function buildExportResponse(idsInput: unknown): Promise<NextResponse> {
  const user = await getSessionUser();
  if (!user) {
    return new NextResponse("Unauthorized", { status: 401 });
  }

  const parsed = parseExportIds(idsInput, MAX_EXPORT_POLLS);
  if (!parsed.ok) {
    return new NextResponse(parsed.error, { status: 400 });
  }

  const { inputs, requested, skipped } = await collectExportInputs(
    parsed.ids,
    user
  );

  // None accessible — don't reveal which ids were real vs. forbidden.
  if (inputs.length === 0) {
    return new NextResponse("No accessible polls", { status: 403 });
  }

  const workbook = buildMultiPollWorkbook(inputs, {
    includeIndex: true,
    meta: { requested, skipped: skipped.length },
  });
  const buffer = await workbook.xlsx.writeBuffer();

  return new NextResponse(buffer, {
    status: 200,
    headers: {
      "Content-Type":
        "application/vnd.openxmlformats-officedocument.spreadsheetml.sheet",
      "Content-Disposition": `attachment; filename="pollster-results-${inputs.length}-polls.xlsx"`,
      // Surfaced for fetch-based callers; a plain <a download> ignores these.
      "X-Pollster-Exported": String(inputs.length),
      "X-Pollster-Skipped": String(skipped.length),
    },
  });
}

export async function GET(req: Request) {
  const ids = new URL(req.url).searchParams.get("ids");
  return buildExportResponse(ids);
}

export async function POST(req: Request) {
  let body: unknown;
  try {
    body = await req.json();
  } catch {
    return new NextResponse("Invalid JSON body", { status: 400 });
  }
  const ids =
    body && typeof body === "object" && "ids" in body
      ? (body as { ids: unknown }).ids
      : null;
  return buildExportResponse(ids);
}
