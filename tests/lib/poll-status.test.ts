import { describe, it, expect } from "vitest";
import {
  deriveResponseStatus,
  UPDATED_EPSILON_MS,
  RESPONSE_STATUS_META,
} from "@/lib/poll-status";

describe("deriveResponseStatus", () => {
  it("returns 'none' when there is no response", () => {
    expect(deriveResponseStatus(null)).toBe("none");
    expect(deriveResponseStatus(undefined)).toBe("none");
  });

  it("returns 'answered' when submittedAt and updatedAt are identical", () => {
    const t = new Date("2026-01-01T12:00:00.000Z");
    expect(deriveResponseStatus({ submittedAt: t, updatedAt: t })).toBe(
      "answered"
    );
  });

  it("treats sub-threshold create skew as 'answered', not 'updated'", () => {
    const submittedAt = new Date("2026-01-01T12:00:00.000Z");
    const updatedAt = new Date(submittedAt.getTime() + UPDATED_EPSILON_MS); // == threshold, not strictly greater
    expect(deriveResponseStatus({ submittedAt, updatedAt })).toBe("answered");
  });

  it("returns 'updated' once the gap exceeds the epsilon", () => {
    const submittedAt = new Date("2026-01-01T12:00:00.000Z");
    const updatedAt = new Date(submittedAt.getTime() + UPDATED_EPSILON_MS + 1);
    expect(deriveResponseStatus({ submittedAt, updatedAt })).toBe("updated");
  });

  it("returns 'updated' for a clearly later edit", () => {
    const submittedAt = new Date("2026-01-01T12:00:00.000Z");
    const updatedAt = new Date("2026-01-02T09:30:00.000Z");
    expect(deriveResponseStatus({ submittedAt, updatedAt })).toBe("updated");
  });
});

describe("RESPONSE_STATUS_META", () => {
  it("pairs every state with a label, a variant, and a screen-reader label", () => {
    for (const status of ["none", "answered", "updated"] as const) {
      const meta = RESPONSE_STATUS_META[status];
      expect(meta.label.length).toBeGreaterThan(0);
      expect(meta.variant.length).toBeGreaterThan(0);
      expect(meta.ariaLabel.length).toBeGreaterThan(0);
    }
  });

  it("distinguishes answered and updated by label (not colour alone)", () => {
    // Both use the same green token; the label must differ so the state is
    // never conveyed by colour only.
    expect(RESPONSE_STATUS_META.answered.variant).toBe(
      RESPONSE_STATUS_META.updated.variant
    );
    expect(RESPONSE_STATUS_META.answered.label).not.toBe(
      RESPONSE_STATUS_META.updated.label
    );
  });
});
