"use client";

import * as React from "react";
import { FileSpreadsheet, X } from "lucide-react";
import {
  MyPollCard,
  SharedPollCard,
  isSharedPollExportable,
  type MyPollCardData,
  type SharedPollCardData,
} from "@/components/poll/poll-card";
import { Button } from "@/components/ui/button";

/** Mirror of MAX_EXPORT_POLLS (server bound); kept local to avoid importing
 *  server-only query modules into the client bundle. */
export const MAX_EXPORT_POLLS = 50;

type ExportSelection = {
  selected: Set<string>;
  exportableIds: string[];
  toggle: (id: string) => void;
  selectAll: () => void;
  clear: () => void;
};

const ExportSelectionContext = React.createContext<ExportSelection | null>(null);

function useExportSelection(): ExportSelection {
  const ctx = React.useContext(ExportSelectionContext);
  if (!ctx) {
    throw new Error("Export selection components must be inside ExportSelectionProvider");
  }
  return ctx;
}

/**
 * One selection shared by the "My Polls" and "Shared With Me" sections, so a
 * single Excel export can mix polls from both. `exportableIds` is the ordered
 * list of ids that may be selected (owned polls + granted shared polls).
 */
export function ExportSelectionProvider({
  exportableIds,
  children,
}: {
  exportableIds: string[];
  children: React.ReactNode;
}) {
  const [selected, setSelected] = React.useState<Set<string>>(new Set());
  const allowed = React.useMemo(() => new Set(exportableIds), [exportableIds]);

  const value = React.useMemo<ExportSelection>(
    () => ({
      selected,
      exportableIds,
      toggle: (id) =>
        setSelected((prev) => {
          if (!allowed.has(id)) return prev;
          const next = new Set(prev);
          if (next.has(id)) next.delete(id);
          else if (next.size < MAX_EXPORT_POLLS) next.add(id);
          return next;
        }),
      selectAll: () =>
        setSelected(new Set(exportableIds.slice(0, MAX_EXPORT_POLLS))),
      clear: () => setSelected(new Set()),
    }),
    [selected, exportableIds, allowed]
  );

  return (
    <ExportSelectionContext.Provider value={value}>
      {children}
    </ExportSelectionContext.Provider>
  );
}

/**
 * Bulk-action bar. Sticky under the 64px app header so the count and the
 * Export button stay reachable while scrolling between the two sections.
 */
export function ExportSelectionToolbar() {
  const { selected, exportableIds, selectAll, clear } = useExportSelection();
  if (exportableIds.length === 0) return null;

  const count = selected.size;
  const allSelected =
    count > 0 && count === Math.min(exportableIds.length, MAX_EXPORT_POLLS);
  // Keep the URL in the same order the polls appear on the dashboard.
  const ordered = exportableIds.filter((id) => selected.has(id));
  const exportHref = `/polls/export?ids=${encodeURIComponent(ordered.join(","))}`;

  return (
    <div
      role="toolbar"
      aria-label="Export polls to Excel"
      className="sticky top-16 z-30 -mx-2 flex flex-wrap items-center justify-between gap-3 rounded-lg border border-border bg-background/95 px-3 py-2 shadow-sm backdrop-blur supports-[backdrop-filter]:bg-background/80"
    >
      <div className="flex items-center gap-3">
        <Button
          type="button"
          size="sm"
          variant="ghost"
          onClick={allSelected ? clear : selectAll}
        >
          {allSelected ? "Clear all" : "Select all"}
        </Button>
        <p className="text-sm text-muted-foreground" aria-live="polite" role="status">
          {count === 0
            ? "Select polls to export their results"
            : `${count} selected`}
        </p>
      </div>

      <div className="flex items-center gap-2">
        {count > 0 && (
          <Button type="button" size="sm" variant="ghost" onClick={clear}>
            <X aria-hidden /> Clear
          </Button>
        )}
        {count === 0 ? (
          <Button size="sm" disabled>
            <FileSpreadsheet aria-hidden /> Export selected
          </Button>
        ) : (
          <Button asChild size="sm">
            <a
              href={exportHref}
              aria-label={`Export ${count} selected poll${count === 1 ? "" : "s"} to Excel`}
            >
              <FileSpreadsheet aria-hidden /> Export selected
            </a>
          </Button>
        )}
      </div>
    </div>
  );
}

/** "My Polls" card wired to the shared selection. Owners can always export. */
export function SelectableMyPollCard({ poll }: { poll: MyPollCardData }) {
  const { selected, toggle } = useExportSelection();
  return (
    <MyPollCard
      poll={poll}
      selectable
      selected={selected.has(poll.id)}
      onSelectedChange={() => toggle(poll.id)}
    />
  );
}

/** "Shared With Me" card wired to the shared selection (grantees only). */
export function SelectableSharedPollCard({ poll }: { poll: SharedPollCardData }) {
  const { selected, toggle } = useExportSelection();
  const exportable = isSharedPollExportable(poll);
  return (
    <SharedPollCard
      poll={poll}
      selectable={exportable}
      selected={exportable && selected.has(poll.id)}
      onSelectedChange={() => toggle(poll.id)}
    />
  );
}
