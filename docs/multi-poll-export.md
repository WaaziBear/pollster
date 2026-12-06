# Multi-poll Excel export

Let a user select several polls and download **one** `.xlsx` containing all of
their results. Extends the single-poll export without forking its logic.

## What exists today (reused, not duplicated)

- Route `src/app/(app)/polls/[id]/results/export/route.ts` — GET, streams one
  poll's workbook.
- `getResponsesForExport(pollId, viewer)` in `src/lib/queries/polls.ts` —
  enforces `requireResultsAccess` (owner / EDITOR / RESULTS_VIEWER, throws
  `AuthorizationError`) and returns poll (`title`, `commentVisibility`),
  questions in display order, and responses (values, comment, ranked picks).
- `buildResultsWorkbook(input)` in `src/lib/export/results-workbook.ts` — pure
  exceljs builder. Emits a **Summary** sheet (aggregates) + a **Responses**
  sheet (raw per-respondent). Honors `commentVisibility`: `ANONYMOUS` omits all
  per-respondent comment columns and strips Summary comment attribution.

## Design decisions

### 1. Workbook shape — two sheets per poll + an Index

The brief suggested "one sheet per poll". I kept **two sheets per poll**
(Summary + Responses, exactly what single-poll emits) plus a leading **Index**
sheet, because:

- It reuses the proven renderer verbatim — no second layout, no divergence
  between single- and multi-poll output.
- Summary is a narrow 1–3 column block; the Responses raw table is wide (one
  column per question + optional comment columns). Stacking both on one sheet
  forces conflicting column widths and reads poorly in Excel.
- The **Index** sheet delivers what "one sheet per poll" was really after: a
  one-screen overview (per poll: #, title, question count, response count,
  comment-visibility mode, and the exact names of its two sheets), plus an
  export summary line (`N exported · M skipped (no access) · K requested`).

So for `N` polls the workbook has `1 + 2N` sheets.

### Sheet-name safety

Excel sheet names: **max 31 chars**, and none of `: \ / ? * [ ]` (also no
leading/trailing apostrophe), and must be **unique (case-insensitive)**.

- `sanitizeSheetName(raw)` — replaces every illegal char with a space,
  collapses whitespace, strips wrapping apostrophes, clamps to 31, falls back
  to `"Poll"` when empty.
- `uniqueSheetName(base, used)` — returns a `≤31`-char name unique against a
  running `Set`, appending ` (2)`, ` (3)`… and truncating the base to make room.
- Per poll at position `n`: Summary = `"{n}. {title}"`, Responses =
  `"{n}. {title} (data)"`, both sanitized/clamped/deduped. The numeric prefix
  groups each poll's two sheets and disambiguates identical titles.

### 2. Access control (per id, server-side, no leaks)

`requireResultsAccess` runs for **every** requested id via
`getResponsesForExport` (which throws `AuthorizationError` for both "no access"
and "doesn't exist" — indistinguishable to the caller). Ids the viewer can't
access are **silently skipped** and counted; they're never echoed back, so the
endpoint can't probe which ids are real.

- Some allowed, some denied → export the allowed subset; record skipped count.
- **None** allowed → `403` (no body detail).
- Each poll keeps **its own** `commentVisibility` — one ANONYMOUS poll in the
  set does not relax another EVERYONE poll, and vice-versa.

### 3. Route / API

New route `src/app/(app)/polls/export/route.ts` (`runtime = "nodejs"`):

- **GET** `?ids=a,b,c` — convenient for a download link / anchor.
- **POST** `{ "ids": ["a","b","c"] }` — for larger selections.
- `parseExportIds(input, max)` validates: trims, drops blanks, **dedupes**,
  rejects empty (`400`), rejects `> MAX_EXPORT_POLLS` (50) (`400`).
- `collectExportInputs(ids, viewer, deps?)` gathers per-poll inputs with access
  filtering (deps are injectable for unit tests — no Prisma needed).
- Reuses **one** `ExcelJS.Workbook`: `buildMultiPollWorkbook(inputs)` calls the
  refactored `addResultsSheets(wb, input, names)` per poll, which **adds**
  sheets to the passed-in workbook. `buildResultsWorkbook` becomes a thin
  wrapper over `addResultsSheets` so single-poll output and its tests are
  unchanged.
- Response headers: `Content-Disposition` filename `pollster-results-N-polls.xlsx`,
  plus `X-Pollster-Exported` / `X-Pollster-Skipped` for fetch-based callers.

### 4. Selection UI

Checkboxes on the dashboard cards in **both** sections, with one selection
shared across them so a single export can mix owned and shared polls:

- **My Polls**: every card is selectable (owners always have results access).
- **Shared With Me**: only polls the viewer holds a **grant** on (EDITOR or
  RESULTS_VIEWER) are selectable. Invite-only shares have no results access, so
  they get no checkbox rather than a choice that would be silently skipped. The
  rule lives in `isSharedPollExportable` (`poll-card.tsx`, server-safe) and the
  route still re-checks every id.

`ExportSelectionProvider` (client, `my-polls-export-grid.tsx`) wraps both
sections and holds the selection; `ExportSelectionToolbar` is one bulk-action
bar (`Select all` / `Clear` / `Export selected`) that is sticky under the app
header, so it stays reachable while scrolling from one section to the other.
`SelectableMyPollCard` / `SelectableSharedPollCard` connect the existing cards
(which gained optional `selectable` / `selected` / `onSelectedChange` props).
The export URL lists ids in dashboard order, owned polls first.

Design-system alignment (`design-system/polling-app/MASTER.md`, Micro-interactions,
teal primary / orange CTA, Plus Jakarta Sans) and `ui-ux-pro-max` multi-select
guidance:

- **Not color-only**: selection is shown by the checked checkbox, a count in an
  `aria-live` region, **and** a `ring-2 ring-primary/40` border on the card.
- **Keyboard**: Radix `Checkbox` is focusable with a visible focus ring; the
  toolbar buttons are standard buttons; `Export selected` is a real disabled
  `<button>` when nothing is selected (not an inert link).
- **Labels**: each checkbox has `aria-label="Select \"<title>\" for export"`.
- Client-side cap mirrors `MAX_EXPORT_POLLS`.

## Tests

- `tests/lib/results-workbook.test.ts` (extended): `buildMultiPollWorkbook`
  emits Index + `2N` sheets; per-poll commentVisibility respected independently
  in one workbook; `sanitizeSheetName` / `uniqueSheetName` (illegal chars, 31
  cap, dedupe).
- `tests/lib/multi-poll-export.test.ts` (new): `parseExportIds` (empty, dedupe,
  max, string vs array) and `collectExportInputs` with injected deps — allowed
  subset, all-denied (empty result), invalid/missing ids skipped.

## Verify

`tsc --noEmit`, `next lint`, targeted `vitest run` on the two files. Skip a full
`next build` (memory-tight host).
