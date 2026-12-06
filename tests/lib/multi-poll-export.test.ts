import { describe, it, expect, vi } from "vitest";

// collectExportInputs -> imports @/lib/queries/polls -> prisma + auth-guards
// (which pull @/auth + next/navigation). Stub them so the module graph loads;
// the tests inject their OWN deps, so the real queries are never called.
vi.mock("@/lib/db", () => ({ prisma: {} }));
vi.mock("@/auth", () => ({ auth: vi.fn() }));
vi.mock("next/navigation", () => ({ redirect: vi.fn() }));

import {
  parseExportIds,
  collectExportInputs,
  MAX_EXPORT_POLLS,
  type ExportDeps,
} from "@/lib/export/multi-poll";
import { AuthorizationError } from "@/lib/auth-guards";

const viewer = { id: "u1", email: "u1@example.com" };

/** Deps where only the ids in `allowed` are accessible; everything else 403s. */
function depsFor(
  allowed: Record<string, { title: string; commentVisibility: string }>
): ExportDeps {
  return {
    getResponsesForExport: vi.fn(async (id: string) => {
      const a = allowed[id];
      if (!a) throw new AuthorizationError();
      return {
        id,
        title: a.title,
        commentVisibility: a.commentVisibility,
        questions: [],
        responses: [],
      };
    }),
    getResults: vi.fn(async (id: string) => {
      const a = allowed[id];
      if (!a) return null;
      return { id, title: a.title, description: null, responseCount: 0, questions: [] };
    }),
    getVisibleComments: vi.fn(async (id: string) => {
      const a = allowed[id];
      if (!a) return null;
      return { mode: a.commentVisibility, byQuestion: {} };
    }),
  } as unknown as ExportDeps;
}

// --- parseExportIds ---------------------------------------------------------

describe("parseExportIds", () => {
  it("splits a comma-separated string, trimming blanks", () => {
    expect(parseExportIds(" a , b ,, c ")).toEqual({ ok: true, ids: ["a", "b", "c"] });
  });

  it("de-duplicates, preserving first-seen order", () => {
    expect(parseExportIds("a,a,b,a,c")).toEqual({ ok: true, ids: ["a", "b", "c"] });
  });

  it("accepts an array (POST body)", () => {
    expect(parseExportIds(["x", "y", "x"])).toEqual({ ok: true, ids: ["x", "y"] });
  });

  it("rejects empty / missing input", () => {
    expect(parseExportIds("").ok).toBe(false);
    expect(parseExportIds("  , ,").ok).toBe(false);
    expect(parseExportIds(null).ok).toBe(false);
    expect(parseExportIds(undefined).ok).toBe(false);
    expect(parseExportIds([]).ok).toBe(false);
  });

  it("rejects more than the max", () => {
    const tooMany = Array.from({ length: MAX_EXPORT_POLLS + 1 }, (_, i) => `p${i}`);
    const res = parseExportIds(tooMany);
    expect(res.ok).toBe(false);
    if (!res.ok) expect(res.error).toContain(String(MAX_EXPORT_POLLS));
  });

  it("accepts exactly the max", () => {
    const exact = Array.from({ length: MAX_EXPORT_POLLS }, (_, i) => `p${i}`);
    expect(parseExportIds(exact).ok).toBe(true);
  });
});

// --- collectExportInputs ----------------------------------------------------

describe("collectExportInputs access filtering", () => {
  it("returns only the accessible subset and counts the skipped ids", async () => {
    const deps = depsFor({
      a: { title: "A", commentVisibility: "EVERYONE" },
      c: { title: "C", commentVisibility: "ANONYMOUS" },
    });

    const res = await collectExportInputs(["a", "b", "c"], viewer, deps);

    expect(res.requested).toBe(3);
    expect(res.allowed).toEqual(["a", "c"]);
    expect(res.skipped).toEqual(["b"]);
    expect(res.inputs).toHaveLength(2);
    // Each poll keeps its own commentVisibility.
    expect(res.inputs[0].poll.commentVisibility).toBe("EVERYONE");
    expect(res.inputs[1].poll.commentVisibility).toBe("ANONYMOUS");
  });

  it("skips ALL ids when none are accessible (empty result, no throw)", async () => {
    const deps = depsFor({});
    const res = await collectExportInputs(["x", "y"], viewer, deps);
    expect(res.inputs).toEqual([]);
    expect(res.allowed).toEqual([]);
    expect(res.skipped).toEqual(["x", "y"]);
  });

  it("skips an id whose results row is missing even if access passed", async () => {
    const deps = {
      getResponsesForExport: vi.fn(async (id: string) => ({
        id,
        title: "T",
        commentVisibility: "EDITORS",
        questions: [],
        responses: [],
      })),
      getResults: vi.fn(async () => null), // row vanished between calls
      getVisibleComments: vi.fn(async () => null),
    } as unknown as ExportDeps;

    const res = await collectExportInputs(["gone"], viewer, deps);
    expect(res.inputs).toEqual([]);
    expect(res.skipped).toEqual(["gone"]);
  });

  it("falls back to an empty EDITORS comment set when getVisibleComments is null", async () => {
    const deps = {
      getResponsesForExport: vi.fn(async (id: string) => ({
        id,
        title: "T",
        commentVisibility: "EVERYONE",
        questions: [],
        responses: [],
      })),
      getResults: vi.fn(async (id: string) => ({
        id,
        title: "T",
        description: null,
        responseCount: 0,
        questions: [],
      })),
      getVisibleComments: vi.fn(async () => null),
    } as unknown as ExportDeps;

    const res = await collectExportInputs(["a"], viewer, deps);
    expect(res.inputs).toHaveLength(1);
    expect(res.inputs[0].comments).toEqual({ mode: "EDITORS", byQuestion: {} });
  });

  it("re-throws non-authorization errors (does not swallow bugs)", async () => {
    const deps = {
      getResponsesForExport: vi.fn(async () => {
        throw new Error("db down");
      }),
      getResults: vi.fn(),
      getVisibleComments: vi.fn(),
    } as unknown as ExportDeps;

    await expect(collectExportInputs(["a"], viewer, deps)).rejects.toThrow("db down");
  });
});
