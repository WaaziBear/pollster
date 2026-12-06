import type { SessionUser } from "@/lib/auth-guards";
import { AuthorizationError } from "@/lib/auth-guards";
import {
  getResponsesForExport,
  getResults,
  getVisibleComments,
} from "@/lib/queries/polls";
import type {
  BuildResultsWorkbookInput,
  CommentsInput,
} from "@/lib/export/results-workbook";

/** Upper bound on polls per export request (URL length + workbook size sanity). */
export const MAX_EXPORT_POLLS = 50;

export type ParseIdsResult =
  | { ok: true; ids: string[] }
  | { ok: false; error: string };

/**
 * Validate the requested poll ids from a GET query string (comma-separated) or
 * a POST body array. Trims, drops blanks, DEDUPES (preserving first-seen
 * order), and bounds the count.
 */
export function parseExportIds(
  input: unknown,
  max: number = MAX_EXPORT_POLLS
): ParseIdsResult {
  let raw: string[];
  if (typeof input === "string") {
    raw = input.split(",");
  } else if (Array.isArray(input)) {
    raw = input.map((v) => (typeof v === "string" ? v : String(v)));
  } else {
    return { ok: false, error: "No poll ids provided." };
  }

  const seen = new Set<string>();
  const ids: string[] = [];
  for (const r of raw) {
    const id = r.trim();
    if (!id || seen.has(id)) continue;
    seen.add(id);
    ids.push(id);
  }

  if (ids.length === 0) return { ok: false, error: "No poll ids provided." };
  if (ids.length > max) return { ok: false, error: `Too many polls (max ${max}).` };
  return { ok: true, ids };
}

/** Injectable data layer so collection logic is unit-testable without Prisma. */
export type ExportDeps = {
  getResponsesForExport: typeof getResponsesForExport;
  getResults: typeof getResults;
  getVisibleComments: typeof getVisibleComments;
};

const defaultDeps: ExportDeps = {
  getResponsesForExport,
  getResults,
  getVisibleComments,
};

export type CollectedExport = {
  inputs: BuildResultsWorkbookInput[];
  requested: number;
  allowed: string[];
  skipped: string[];
};

/**
 * For each requested id, enforce results access and gather its per-poll export
 * input. Ids the viewer cannot access OR that don't exist are SILENTLY SKIPPED
 * and counted — never echoed back — so the endpoint can't be used to probe
 * which ids are real. Each poll keeps its OWN commentVisibility.
 */
export async function collectExportInputs(
  ids: string[],
  viewer: SessionUser,
  deps: ExportDeps = defaultDeps
): Promise<CollectedExport> {
  const inputs: BuildResultsWorkbookInput[] = [];
  const allowed: string[] = [];
  const skipped: string[] = [];

  for (const id of ids) {
    try {
      // Throws AuthorizationError for "no access" AND "does not exist" alike.
      const data = await deps.getResponsesForExport(id, viewer);
      const results = await deps.getResults(id);
      if (!results) {
        skipped.push(id);
        continue;
      }
      const comments: CommentsInput =
        (await deps.getVisibleComments(id, viewer)) ?? {
          mode: "EDITORS",
          byQuestion: {},
        };

      inputs.push({
        poll: { title: results.title, commentVisibility: data.commentVisibility },
        results,
        comments,
        responses: data.responses,
      });
      allowed.push(id);
    } catch (e) {
      if (e instanceof AuthorizationError) {
        skipped.push(id);
        continue;
      }
      throw e;
    }
  }

  return { inputs, requested: ids.length, allowed, skipped };
}
