import Link from "next/link";
import { Card, CardHeader, CardTitle, CardContent, CardFooter } from "@/components/ui/card";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { Checkbox } from "@/components/ui/checkbox";
import { LifecycleBadge, ResponseStatusBadge } from "@/components/poll/poll-status";
import type { ResponseStatus } from "@/lib/poll-status";
import { cn } from "@/lib/utils";

export type MyPollCardData = {
  id: string;
  title: string;
  description: string | null;
  isPublished: boolean;
  isPublic: boolean;
  hasResponded: boolean;
  responseStatus: ResponseStatus;
  _count: { questions: number; invites: number; responses: number };
};

export function MyPollCard({
  poll,
  selectable = false,
  selected = false,
  onSelectedChange,
}: {
  poll: MyPollCardData;
  /** When true, renders a selection checkbox for the bulk Excel export. */
  selectable?: boolean;
  selected?: boolean;
  onSelectedChange?: (checked: boolean) => void;
}) {
  return (
    <Card
      className={cn(
        "group flex flex-col hover:border-primary/40 hover:shadow-md",
        // Selected state is NOT color-only: a checked box + count also convey it.
        selected && "border-primary ring-2 ring-primary/40"
      )}
    >
      <CardHeader>
        <div className="flex items-start gap-2">
          {selectable && (
            <Checkbox
              checked={selected}
              onCheckedChange={(v) => onSelectedChange?.(v === true)}
              aria-label={`Select "${poll.title}" for export`}
              className="mt-1"
            />
          )}
          <div className="flex flex-1 items-start justify-between gap-2">
            <CardTitle className="line-clamp-2 font-heading">{poll.title}</CardTitle>
            <div className="flex flex-wrap justify-end gap-1.5">
              <LifecycleBadge isPublished={poll.isPublished} isPublic={poll.isPublic} />
              {/* Per-user status only once the poll is answerable (published). */}
              {poll.isPublished && <ResponseStatusBadge status={poll.responseStatus} />}
            </div>
          </div>
        </div>
        {poll.description && (
          <p className="line-clamp-2 text-sm text-muted-foreground">
            {poll.description}
          </p>
        )}
      </CardHeader>
      <CardContent className="flex flex-wrap gap-x-4 gap-y-1 text-sm text-muted-foreground">
        <span>{poll._count.questions} questions</span>
        <span>{poll._count.invites} invited</span>
        <span>{poll._count.responses} responses</span>
      </CardContent>
      <CardFooter className="mt-auto flex flex-wrap gap-2">
        <Button asChild size="sm" variant="outline">
          <Link href={`/polls/${poll.id}/edit`}>Edit</Link>
        </Button>
        <Button asChild size="sm" variant="outline">
          <Link href={`/polls/${poll.id}/invite`}>Invite</Link>
        </Button>
        {/* Owners can answer their own poll once it's published; drafts stay read-only. */}
        {poll.isPublished && (
          <Button asChild size="sm" variant="outline">
            <Link href={`/polls/${poll.id}`}>
              {poll.hasResponded ? "View / update answer" : "Answer"}
            </Link>
          </Button>
        )}
        <Button asChild size="sm">
          <Link href={`/polls/${poll.id}/results`}>Results</Link>
        </Button>
      </CardFooter>
    </Card>
  );
}

export type SharedPollCardData = {
  id: string;
  title: string;
  description: string | null;
  creator: { email: string; name: string | null };
  _count: { questions: number };
  isPublished: boolean;
  isPublic: boolean;
  hasResponded: boolean;
  responseStatus: ResponseStatus;
  // When present, the poll is shared via an access GRANT. The card surfaces the
  // grantee's capabilities (all of which are enforced server-side):
  //   EDITOR         -> Edit, Invite, Results, Answer
  //   RESULTS_VIEWER -> Results, Answer
  // When null/absent, the poll is shared via an invite and the only action is
  // Answer.
  role?: "EDITOR" | "RESULTS_VIEWER" | null;
};

/**
 * A shared poll is exportable only when the viewer holds a GRANT (EDITOR or
 * RESULTS_VIEWER): those are the roles requireResultsAccess allows. Invite-only
 * shared polls have no results access, so they get no export checkbox. The
 * export route re-checks every id server-side regardless.
 */
export function isSharedPollExportable(poll: Pick<SharedPollCardData, "role">): boolean {
  return poll.role === "EDITOR" || poll.role === "RESULTS_VIEWER";
}

export function SharedPollCard({
  poll,
  selectable = false,
  selected = false,
  onSelectedChange,
}: {
  poll: SharedPollCardData;
  /** When true, renders a selection checkbox for the bulk Excel export.
   *  Only grantees (EDITOR / RESULTS_VIEWER) have results access. */
  selectable?: boolean;
  selected?: boolean;
  onSelectedChange?: (checked: boolean) => void;
}) {
  return (
    <Card
      className={cn(
        "group flex flex-col hover:border-primary/40 hover:shadow-md",
        selected && "border-primary ring-2 ring-primary/40"
      )}
    >
      <CardHeader>
        <div className="flex items-start gap-2">
          {selectable && (
            <Checkbox
              checked={selected}
              onCheckedChange={(v) => onSelectedChange?.(v === true)}
              aria-label={`Select "${poll.title}" for export`}
              className="mt-1"
            />
          )}
          <div className="flex flex-1 items-start justify-between gap-2">
          <CardTitle className="line-clamp-2 font-heading">{poll.title}</CardTitle>
          <div className="flex flex-wrap justify-end gap-1.5">
            {/* Relationship (grantees only; invitees are conveyed by the section). */}
            {poll.role && (
              <Badge variant={poll.role === "EDITOR" ? "default" : "secondary"}>
                {poll.role === "EDITOR" ? "Editor" : "Results viewer"}
              </Badge>
            )}
            {/* Lifecycle for grantees, who may land on a draft (no publish filter). */}
            {poll.role && (
              <LifecycleBadge isPublished={poll.isPublished} isPublic={poll.isPublic} />
            )}
            {/* Per-user status for everyone who can answer (published polls). */}
            {poll.isPublished && <ResponseStatusBadge status={poll.responseStatus} />}
          </div>
          </div>
        </div>
        <p className="text-sm text-muted-foreground">
          from {poll.creator.name ?? poll.creator.email}
        </p>
        {poll.description && (
          <p className="line-clamp-2 text-sm text-muted-foreground">
            {poll.description}
          </p>
        )}
      </CardHeader>
      <CardContent className="text-sm text-muted-foreground">
        {poll._count.questions} questions
      </CardContent>
      <CardFooter className="mt-auto flex flex-wrap gap-2">
        {/* Editors manage content, manage invites, and view results —
            matching their server-side capabilities. */}
        {poll.role === "EDITOR" && (
          <>
            <Button asChild size="sm" variant="outline">
              <Link href={`/polls/${poll.id}/edit`}>Edit</Link>
            </Button>
            <Button asChild size="sm" variant="outline">
              <Link href={`/polls/${poll.id}/invite`}>Invite</Link>
            </Button>
            <Button asChild size="sm" variant="outline">
              <Link href={`/polls/${poll.id}/results`}>Results</Link>
            </Button>
          </>
        )}
        {/* Results viewers can only view results. */}
        {poll.role === "RESULTS_VIEWER" && (
          <Button asChild size="sm" variant="outline">
            <Link href={`/polls/${poll.id}/results`}>Results</Link>
          </Button>
        )}
        {/* Answer action for everyone with access: invitees, editors, and
            results-viewers. Unanswered invitees keep the orange CTA emphasis;
            grantees get a secondary action. The label is now response-aware
            for everyone (grantee response state is tracked), and a grantee on
            a draft sees "Preview" since it can't be answered yet. */}
        <Button
          asChild
          size="sm"
          variant={!poll.role && !poll.hasResponded ? "cta" : "outline"}
        >
          <Link href={`/polls/${poll.id}`}>
            {!poll.isPublished
              ? "Preview"
              : poll.hasResponded
                ? "View / edit answer"
                : "Answer poll"}
          </Link>
        </Button>
      </CardFooter>
    </Card>
  );
}
