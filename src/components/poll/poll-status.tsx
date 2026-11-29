import {
  CircleDashed,
  CheckCircle2,
  PencilLine,
  PencilRuler,
  Megaphone,
  Globe,
  type LucideIcon,
} from "lucide-react";
import { Badge } from "@/components/ui/badge";
import { type ResponseStatus, RESPONSE_STATUS_META } from "@/lib/poll-status";

const RESPONSE_ICON: Record<ResponseStatus, LucideIcon> = {
  none: CircleDashed,
  answered: CheckCircle2,
  updated: PencilLine,
};

/**
 * Per-user response status chip (Awaiting answer / Answered / Updated).
 * Icon + text + aria-label so the state never relies on colour alone.
 */
export function ResponseStatusBadge({ status }: { status: ResponseStatus }) {
  const meta = RESPONSE_STATUS_META[status];
  const Icon = RESPONSE_ICON[status];
  return (
    <Badge variant={meta.variant} aria-label={meta.ariaLabel} className="gap-1">
      <Icon className="h-3 w-3" aria-hidden />
      {meta.label}
    </Badge>
  );
}

/**
 * Poll-global lifecycle chip (Draft / Published / Public link). Only meaningful
 * to owners/editors — a plain respondent only ever reaches published polls.
 * Published/Public use the teal `default` variant so green is reserved for the
 * per-user "answered" state.
 */
export function LifecycleBadge({
  isPublished,
  isPublic,
}: {
  isPublished: boolean;
  isPublic: boolean;
}) {
  if (!isPublished) {
    return (
      <Badge variant="secondary" aria-label="Poll status: draft" className="gap-1">
        <PencilRuler className="h-3 w-3" aria-hidden />
        Draft
      </Badge>
    );
  }
  if (isPublic) {
    return (
      <Badge
        variant="default"
        aria-label="Poll status: published with public link"
        className="gap-1"
      >
        <Globe className="h-3 w-3" aria-hidden />
        Public
      </Badge>
    );
  }
  return (
    <Badge variant="default" aria-label="Poll status: published" className="gap-1">
      <Megaphone className="h-3 w-3" aria-hidden />
      Published
    </Badge>
  );
}
