"use client";

import * as React from "react";
import { FileSpreadsheet, X } from "lucide-react";
import { MyPollCard, type MyPollCardData } from "@/components/poll/poll-card";
import { Button } from "@/components/ui/button";

/** Mirror of MAX_EXPORT_POLLS (server bound); kept local to avoid importing
 *  server-only query modules into the client bundle. */
const MAX_EXPORT_POLLS = 50;

/**
 * Client wrapper over the "My Polls" grid that adds multi-select + a bulk
 * "Export selected" action. Owners always have results access, so a selection
 * here never skips server-side.
 */
export function MyPollsExportGrid({ polls }: { polls: MyPollCardData[] }) {
  const [selected, setSelected] = React.useState<Set<string>>(new Set());

  const toggle = (id: string) =>
    setSelected((prev) => {
      const next = new Set(prev);
      if (next.has(id)) next.delete(id);
      else if (next.size < MAX_EXPORT_POLLS) next.add(id);
      return next;
    });

  const count = selected.size;
  const selectableCount = Math.min(polls.length, MAX_EXPORT_POLLS);
  const allSelected = count > 0 && count === selectableCount;

  const selectAll = () =>
    setSelected(
      allSelected
        ? new Set()
        : new Set(polls.slice(0, MAX_EXPORT_POLLS).map((p) => p.id))
    );
  const clear = () => setSelected(new Set());

  const exportHref = `/polls/export?ids=${encodeURIComponent(
    Array.from(selected).join(",")
  )}`;

  return (
    <div className="space-y-4">
      <div className="flex flex-wrap items-center justify-between gap-3">
        <div className="flex items-center gap-3">
          <Button type="button" size="sm" variant="ghost" onClick={selectAll}>
            {allSelected ? "Clear all" : "Select all"}
          </Button>
          <p className="text-sm text-muted-foreground" aria-live="polite" role="status">
            {count === 0 ? "No polls selected" : `${count} selected`}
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

      <div className="grid gap-4 sm:grid-cols-2 lg:grid-cols-3">
        {polls.map((p) => (
          <MyPollCard
            key={p.id}
            poll={p}
            selectable
            selected={selected.has(p.id)}
            onSelectedChange={() => toggle(p.id)}
          />
        ))}
      </div>
    </div>
  );
}
