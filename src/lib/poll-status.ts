import type { BadgeProps } from "@/components/ui/badge";

/**
 * Per-user response state for a poll, derived from the viewer's own Response.
 * Kept separate from poll-global lifecycle (draft/published/public).
 *
 *   none     -> viewer has no Response yet ("Awaiting answer")
 *   answered -> Response exists, never edited since first submit
 *   updated  -> Response was edited after first submit
 *
 * See docs/poll-status-indicator.md for the full taxonomy.
 */
export type ResponseStatus = "none" | "answered" | "updated";

/**
 * Skew guard. On first submit, `submittedAt` (@default(now())) and `updatedAt`
 * (@updatedAt) are written in the same transaction and can differ by a few
 * microseconds. Only treat a response as "updated" once the gap exceeds this
 * threshold, so a freshly-created response never reads as edited.
 */
export const UPDATED_EPSILON_MS = 1000;

/** Single source of truth for none/answered/updated classification. */
export function deriveResponseStatus(
  response: { submittedAt: Date; updatedAt: Date } | null | undefined
): ResponseStatus {
  if (!response) return "none";
  const delta = response.updatedAt.getTime() - response.submittedAt.getTime();
  return delta > UPDATED_EPSILON_MS ? "updated" : "answered";
}

type BadgeVariant = NonNullable<BadgeProps["variant"]>;

/** Label + badge variant + screen-reader text per concrete response state. */
export const RESPONSE_STATUS_META: Record<
  ResponseStatus,
  { label: string; variant: BadgeVariant; ariaLabel: string }
> = {
  none: {
    label: "Awaiting answer",
    variant: "outline",
    ariaLabel: "Your status: awaiting your answer",
  },
  answered: {
    label: "Answered",
    variant: "success",
    ariaLabel: "Your status: answered",
  },
  updated: {
    // Same green token as "answered"; distinguished by label + icon, never
    // by colour alone (accessibility — see docs/poll-status-indicator.md §7).
    label: "Updated",
    variant: "success",
    ariaLabel: "Your status: answer updated",
  },
};
