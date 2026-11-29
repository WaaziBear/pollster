# Per-User Poll Status Indicator — Design & Research

**Status:** Proposal — awaiting approval before any component/query code changes.
**Scope:** `C:\Users\wasee\polling-app` (Next.js App Router, React 19, Prisma + Postgres/Neon, vitest).
**Goal:** Every user can see, at a glance, what *they* have done with each poll, consistently across the dashboard cards, the respond page, and any poll list.

---

## 1. Problem & current state

A poll shows the viewer different things depending on two independent facts that the UI currently conflates:

- **Poll-global lifecycle** — is the poll a draft, published invite-only, or published via public link? (`Poll.isPublished`, `Poll.isPublic`.)
- **The viewer's own response** — have *I* answered, and did I edit my answer since? (`Response` for `(pollId, respondentId)`.)

Today:

| Surface | What it shows | Gap |
|---|---|---|
| `MyPollCard` (`src/components/poll/poll-card.tsx`) | `Published`/`Draft` badge; `Answer` vs `View / update answer` button | No per-user "answered" badge; "answered" vs "updated" not distinguished |
| `SharedPollCard` (same file) | **Either** a role badge (`Editor`/`Results viewer`) **or** an `Answered` badge — mutually exclusive | Grantees (editor / results-viewer) **never** see answered state |
| Respond page (`src/app/(app)/polls/[id]/page.tsx`) | `Draft preview` badge; `Answered` badge | No "updated" distinction |

### The known data gap

`hasResponded` is computed in `getMyPolls` and `getSharedPolls` (`src/lib/queries/polls.ts`), but the dashboard merge in `src/app/(app)/dashboard/page.tsx` **hardcodes `hasResponded: false` for granted polls**:

```ts
...grantedPolls.map((p) => ({ /* ... */ hasResponded: false, role: p.role })),
```

because `getGrantedPolls` never fetches the viewer's own `Response`. So an editor or results-viewer who *has* answered a poll still sees it as un-answered. Fixing that (query + merge) is part of this feature.

### Schema facts that shape the taxonomy

- One `Response` per `(pollId, respondentId)` — `@@unique([pollId, respondentId])`, edit-in-place.
- `Response` has **both** `submittedAt` (`@default(now())`) and `updatedAt` (`@updatedAt`). This is what lets us distinguish **Answered** from **Answer updated** — no schema change needed.
- `Poll.isPublished` = draft vs published. `Poll.isPublic` = public-link mode.
- **There is no closed/ended field.** No `closesAt`, `closedAt`, `endsAt`, or `isClosed` anywhere in the schema or code (verified). See §6 — the taxonomy reserves a slot but this feature does **not** add one.

---

## 2. State taxonomy

Three orthogonal axes. The UI composes at most **two visible badges** from them (a lifecycle badge and a per-user status badge); the viewer's *relationship* selects which badges and actions appear rather than adding a third chip.

### Axis A — Poll-global lifecycle (derived from `Poll`)

| State | Condition | Who it's meaningful to |
|---|---|---|
| **Draft** | `!isPublished` | Owner, Editor (only they can reach a draft) |
| **Published** | `isPublished && !isPublic` | Owner, Editor |
| **Public link** | `isPublished && isPublic` | Owner, Editor |
| **Closed** *(reserved — not built)* | would require a new field (§6) | Everyone |

Pure respondents (invitee / public visitor / results-viewer) only ever reach **published** polls, so the lifecycle badge is shown to owners/editors only; it carries no new information for a plain respondent.

### Axis B — Per-user response state (derived from the viewer's `Response`)

| State | Condition | Applies when |
|---|---|---|
| **Awaiting answer** | no `Response` row | viewer can submit (published poll they can answer) |
| **Answered** | `Response` exists, `updatedAt − submittedAt ≤ ε` | viewer has submitted, never edited |
| **Answer updated** | `Response` exists, `updatedAt − submittedAt > ε` | viewer edited after first submit |

`ε` (epsilon) guards against create-time microsecond skew between `submittedAt` and `@updatedAt`. **Recommended ε = 1000 ms.** Encapsulated in one pure helper (`deriveResponseStatus`) so the threshold lives in exactly one place and is unit-tested.

"Awaiting answer" is **not shown on the respond page** (the form itself is the signal there); it appears only on cards/lists.

### Axis C — Viewer relationship (selects capabilities, not a status)

| Relationship | Source | Badge today | Keep |
|---|---|---|---|
| **Owner** | `poll.creatorId === user.id` | implicit (the "My Polls" section) | implicit |
| **Editor** | `PollAccess.role === EDITOR` | `Editor` (default/teal) | keep |
| **Results viewer** | `PollAccess.role === RESULTS_VIEWER` | `Results viewer` (secondary) | keep |
| **Invitee** | non-revoked `Invite` | none (section conveys it) | keep none |
| **Public-link visitor** | `isPublic`, reached via link | none | keep none |

The change is that the role badge and the per-user status badge become **composable** (shown together), instead of the current either/or.

---

## 3. State → label → variant → icon mapping

Icons are **Lucide** (`lucide-react`, already the project's icon set — `Inbox`, `PlusCircle` are in use). All colors are existing semantic tokens from `src/app/globals.css` (each already AA-tuned with a matching `-foreground` in both light and dark — see §5).

### Per-user response status badge (`ResponseStatusBadge`)

| State | Label | Badge variant | Token | Lucide icon | `aria-label` |
|---|---|---|---|---|---|
| Awaiting answer | `Awaiting answer` | `outline` | `--foreground` on transparent | `CircleDashed` | `Your status: awaiting your answer` |
| Answered | `Answered` | `success` | `--success` | `CheckCircle2` | `Your status: answered` |
| Answer updated | `Updated` | `success` | `--success` | `PencilLine` | `Your status: answer updated` |

- Answered vs Updated share the green `success` token but differ by **label + icon**, so they are distinguishable without relying on color (both are also distinct from any lifecycle badge). A tooltip/`title` adds the relative timestamp (e.g. "Updated 2h ago") as *supplementary* detail, never the sole signal.
- "Awaiting answer" is deliberately **neutral** (`outline`), not orange. The orange `cta` token stays reserved for the actual **Answer** button (already the case), so the badge doesn't compete with the call-to-action.

### Lifecycle badge (`LifecycleBadge`, owner/editor surfaces only)

| State | Label | Badge variant | Lucide icon |
|---|---|---|---|
| Draft | `Draft` | `secondary` | `PencilRuler` |
| Published | `Published` | `default` (teal) | `Megaphone` |
| Public link | `Public` | `default` (teal) | `Globe` |
| Closed *(reserved)* | `Closed` | `secondary` + muted | `Lock` |

**One intentional change to call out:** `MyPollCard` currently renders `Published` with the green `success` variant. Because the per-user **Answered/Updated** badge is also green, an owner who answered their own published poll would show *two* green badges meaning different things. Recommendation: move the **Published** lifecycle badge to the teal `default` variant and reserve green exclusively for "you answered". Net semantic: **teal = the poll is live, green = your action is complete, grey = draft/awaiting.** (If you'd rather not touch the lifecycle color, the fallback is to keep `success` and rely on icon+label to disambiguate — the two greens still read differently, just less cleanly. Flagged for your call.)

Labels are a fixed, shared vocabulary used identically on all three surfaces: **Draft · Published · Public · Awaiting answer · Answered · Updated** (plus reserved **Closed**).

---

## 4. Where each state surfaces

| Surface | Lifecycle badge | Response-status badge | Relationship badge | Notes |
|---|---|---|---|---|
| **`MyPollCard`** (owner) | yes (Draft / Published / Public) | yes, when published (Awaiting / Answered / Updated) | implicit (My Polls) | Draft → no status badge (owner can't answer a draft). Button label stays `Answer` / `View / update answer`. |
| **`SharedPollCard`** (grantee/invitee) | editors only (Draft / Published / Public) | **yes for everyone with answer access** — the fix (editors & results-viewers included) | Editor / Results viewer (unchanged) | Role + status now shown **together** in a small badge row. |
| **Respond page** header (`polls/[id]`) | `Draft preview` when previewing a draft (unchanged) | Answered / Updated (adds "Updated") | n/a | No "Awaiting" badge here — the form is the prompt. |
| **Any future poll list** | same `LifecycleBadge` | same `ResponseStatusBadge` | same role badge | Single source of truth reused, so a new list is consistent by construction. |

Placement convention (consistent across surfaces): **lifecycle + status badges sit top-right of the card header**, in a `flex flex-wrap gap-1.5` row, right-aligned, after the title — matching the existing header layout in both card components and the respond-page header.

---

## 5. Data / query changes required

All server-side, in `src/lib/queries/polls.ts` + the dashboard merge, plus one new pure helper. **No schema/migration.**

### 5.1 New pure helper — `src/lib/poll-status.ts`

```ts
export type ResponseStatus = "none" | "answered" | "updated";

const UPDATED_EPSILON_MS = 1000;

export function deriveResponseStatus(
  response: { submittedAt: Date; updatedAt: Date } | null | undefined
): ResponseStatus {
  if (!response) return "none";
  const delta = response.updatedAt.getTime() - response.submittedAt.getTime();
  return delta > UPDATED_EPSILON_MS ? "updated" : "answered";
}
```

Label/variant/icon maps for `ResponseStatus` and lifecycle live here too (pure data, no JSX) so the components and the tests share one source of truth. **Unit-test target:** `tests/lib/poll-status.test.ts` (none / answered / updated incl. boundary at ε).

### 5.2 `getGrantedPolls` — fetch the viewer's response (the core fix)

- Add `isPublic` to the selected poll fields (needed for the lifecycle badge).
- Add the viewer's own response to the `poll.select`:
  ```ts
  responses: {
    where: { respondentId: userId },
    select: { submittedAt: true, updatedAt: true },
  },
  ```
- Extend `GrantedPoll` with `isPublic: boolean`, `hasResponded: boolean`, `responseStatus: ResponseStatus`, computed via `deriveResponseStatus(poll.responses[0])`.
- The existing EDITOR-outranks-RESULTS_VIEWER de-dup loop is preserved; response fields come from the poll, so de-dup is unaffected.

### 5.3 `getMyPolls` & `getSharedPolls` — enable the "Updated" state

- Change the `responses` select from `{ id: true }` to `{ submittedAt: true, updatedAt: true }`.
- Keep `hasResponded = responses.length > 0`; add `responseStatus = deriveResponseStatus(responses[0])`.

### 5.4 Dashboard merge — stop hardcoding `false`

In `src/app/(app)/dashboard/page.tsx`, the granted-poll branch becomes:

```ts
...grantedPolls.map((p) => ({
  id: p.id,
  title: p.title,
  description: p.description,
  creator: p.creator,
  _count: p._count,
  isPublished: p.isPublished,
  isPublic: p.isPublic,
  hasResponded: p.hasResponded,      // was hardcoded false
  responseStatus: p.responseStatus,  // new
  role: p.role,
})),
```

and the invite branch passes through `isPublished`, `isPublic`, and `responseStatus` the same way.

### 5.5 Card prop types

- `MyPollCardData`: add `isPublic: boolean`, `responseStatus: ResponseStatus`.
- `SharedPollCardData`: add `isPublished: boolean`, `isPublic: boolean`, `responseStatus: ResponseStatus`.
- Respond page: derive `responseStatus` from `existingResponse` (already loaded by `getPollForRespondent`) — may need `submittedAt`/`updatedAt` added to that response's `select`/`include` (currently it includes answers but should expose the two timestamps).

### 5.6 New presentational components — `src/components/poll/poll-status.tsx`

`ResponseStatusBadge({ status })` and `LifecycleBadge({ isPublished, isPublic })`, both thin wrappers over the existing `Badge` with a Lucide icon (`aria-hidden`) + label + `aria-label`. Used by both card components and the respond page.

---

## 6. The "Closed/Ended" question

**Decision: do not add it in this feature.** There is no field today, and "closed" is a product decision with submission-gating consequences (it must block `canAccessPoll`/`submitResponseAction`, not just render a badge). The taxonomy and the badge maps **reserve** the state (`Closed` label, `Lock` icon, muted variant) so adding it later is additive.

When you do want it, the cheapest forward-compatible shape is:

- `Poll.closesAt DateTime?` (deadline-based auto-close), optionally plus a manual `Poll.isClosed Boolean @default(false)`.
- A poll is "closed" when `isClosed || (closesAt && closesAt < now)`.
- Submission gate: `canAccessPoll` / `getPollForRespondent` must refuse new/edited submissions once closed (owner/editor preview still allowed).
- UI: `Closed` lifecycle badge; the per-user status badge still shows your last answer (Answered/Updated); the Answer button becomes disabled with a "Poll closed" hint.

This is noted as a **follow-up**, not part of the current plan.

---

## 7. Accessibility notes (and skill guidance applied)

- **Never color-only.** Every state carries a **text label and an icon**, so meaning survives without color. Applied from **ui-ux-pro-max** ("Accessibility: Color is not the only indicator") and **design-system › states-and-variants** ("Never rely on color alone — use icons, text, or patterns"). The two green states (Answered / Updated) are separated by label + icon, not hue.
- **Contrast ≥ 4.5:1 (text), ≥ 3:1 (icon/UI).** All badge colors use the semantic tokens in `globals.css`, which were already deepened for WCAG-AA with matching `-foreground` pairs (`--success`/`--success-foreground`, `--secondary`, `--primary`, `--cta`) in **both** `:root` and `.dark`. From **ui-ux-pro-max** ("Icon Contrast: 4.5:1 for small elements, 3:1 for larger glyphs"; "Text contrast ≥4.5:1 both light and dark") and **design-system › states-and-variants** contrast table.
- **Light + dark parity.** Because badges consume semantic tokens (never literal hex), they adapt automatically; `.dark` overrides exist for every token used. From **design-system › token-architecture** ("dark mode overrides") and the project **MASTER.md** checklist ("Light mode contrast 4.5:1", both-theme delivery).
- **Icons: vector, one consistent set.** Lucide only — no emoji as status icons. From **ui-ux-pro-max** ("No Emoji as Structural Icons", "consistent icon family") and **MASTER.md** anti-patterns ("Emojis as icons — use SVG"; "icons from consistent icon set").
- **ARIA.** Each badge sets `aria-label` with the full human meaning (e.g. "Your status: answer updated"); the icon is `aria-hidden`. The timestamp tooltip is supplementary. From **design-system › states-and-variants** ("ARIA states") + **ui-ux-pro-max** accessibility checklist.
- **Motion.** Badges are static (no layout-shifting hovers); `prefers-reduced-motion` is already globally honored in `globals.css`. From **MASTER.md** ("Instant state changes" avoided / reduced-motion respected) and **ui-ux-pro-max** ("Stable Interaction States").
- **Density.** Badge row uses the system's `--space-xs`/`gap-1.5` at density 7/10 — tight, scannable, matching the existing header rhythm.

> Note: the `ui-ux-pro-max` and `design-system` CLI scripts are not installed on this host and Python is not on PATH, so per the skill's own prerequisites I relied on the skills' written guidance (SKILL.md + the `states-and-variants`, `token-architecture`, `component-specs` references) and the project's `design-system/polling-app/MASTER.md`, cited inline above.

---

## 8. Implementation plan (for approval)

1. **`src/lib/poll-status.ts`** — `deriveResponseStatus` + label/variant/icon maps for response status and lifecycle (pure, no JSX).
2. **`src/components/poll/poll-status.tsx`** — `ResponseStatusBadge` + `LifecycleBadge` presentational components.
3. **`src/lib/queries/polls.ts`** — `getGrantedPolls` fetches the viewer's response (+`isPublic`); `getMyPolls`/`getSharedPolls` select `submittedAt`/`updatedAt` and compute `responseStatus`; `getPollForRespondent`'s existing-response load exposes the two timestamps.
4. **`src/app/(app)/dashboard/page.tsx`** — stop hardcoding `hasResponded: false`; pass through `hasResponded`, `responseStatus`, `isPublished`, `isPublic` for both branches.
5. **`src/components/poll/poll-card.tsx`** — `MyPollCard` + `SharedPollCard` render `LifecycleBadge` (owner/editor) and `ResponseStatusBadge` together; recolor `Published` lifecycle badge to teal `default` (the §3 call-out).
6. **`src/app/(app)/polls/[id]/page.tsx`** — respond-page header uses `ResponseStatusBadge` (adds the "Updated" state).
7. **Tests** — `tests/lib/poll-status.test.ts` for `deriveResponseStatus` (none / answered / updated + ε boundary).
8. **Verify** — `tsc --noEmit`, `next lint`, and `vitest run tests/lib/poll-status.test.ts` (targeted; no full `next build` given tight host memory). Then hand over the git commands — you push to `main` yourself.

### Open questions before coding
- **Published badge recolor** (§3): move `Published` to teal `default` (recommended), or keep it green and lean on icon+label?
- **Lucide icon picks** (§3): `CircleDashed` / `CheckCircle2` / `PencilLine` and `PencilRuler` / `Megaphone` / `Globe` — approve or swap any?
- **"Awaiting answer" on `MyPollCard`**: show it for the owner's own unanswered published poll, or keep the owner card status-only-once-answered? (Recommended: show it — consistent with shared cards.)
