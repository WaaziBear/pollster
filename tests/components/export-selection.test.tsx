import { describe, it, expect } from "vitest";
import { render, screen, fireEvent } from "@testing-library/react";
import {
  ExportSelectionProvider,
  ExportSelectionToolbar,
  SelectableMyPollCard,
  SelectableSharedPollCard,
} from "@/components/poll/my-polls-export-grid";
import {
  isSharedPollExportable,
  type MyPollCardData,
  type SharedPollCardData,
} from "@/components/poll/poll-card";

const mine: MyPollCardData = {
  id: "mine1",
  title: "My Poll",
  description: null,
  isPublished: true,
  isPublic: false,
  hasResponded: false,
  responseStatus: "none",
  _count: { questions: 2, invites: 0, responses: 0 },
};

function shared(
  id: string,
  title: string,
  role: SharedPollCardData["role"]
): SharedPollCardData {
  return {
    id,
    title,
    description: null,
    creator: { email: "owner@example.com", name: "Owner" },
    _count: { questions: 1 },
    isPublished: true,
    isPublic: false,
    hasResponded: false,
    responseStatus: "none",
    role,
  };
}

const editorPoll = shared("ed1", "Editor Poll", "EDITOR");
const viewerPoll = shared("rv1", "Viewer Poll", "RESULTS_VIEWER");
const invitePoll = shared("inv1", "Invite Poll", null);

function renderDashboard() {
  const sharedPolls = [editorPoll, viewerPoll, invitePoll];
  const exportableIds = [
    mine.id,
    ...sharedPolls.filter(isSharedPollExportable).map((p) => p.id),
  ];
  return render(
    <ExportSelectionProvider exportableIds={exportableIds}>
      <ExportSelectionToolbar />
      <SelectableMyPollCard poll={mine} />
      {sharedPolls.map((p) => (
        <SelectableSharedPollCard key={p.id} poll={p} />
      ))}
    </ExportSelectionProvider>
  );
}

function exportLink(): HTMLAnchorElement {
  return screen.getByRole("link", { name: /export \d+ selected poll/i }) as HTMLAnchorElement;
}

function idsIn(href: string): string[] {
  return decodeURIComponent(new URL(href, "http://x").searchParams.get("ids") ?? "").split(",");
}

describe("cross-section export selection", () => {
  it("offers checkboxes on owned and GRANTED shared polls only, not invite-only ones", () => {
    renderDashboard();
    expect(screen.getByRole("checkbox", { name: /"My Poll"/ })).toBeInTheDocument();
    expect(screen.getByRole("checkbox", { name: /"Editor Poll"/ })).toBeInTheDocument();
    expect(screen.getByRole("checkbox", { name: /"Viewer Poll"/ })).toBeInTheDocument();
    expect(screen.queryByRole("checkbox", { name: /"Invite Poll"/ })).toBeNull();
  });

  it("combines owned + shared selections into one export URL", () => {
    renderDashboard();
    // Nothing selected -> disabled button, no link.
    expect(screen.getByRole("button", { name: /export selected/i })).toBeDisabled();

    fireEvent.click(screen.getByRole("checkbox", { name: /"My Poll"/ }));
    fireEvent.click(screen.getByRole("checkbox", { name: /"Viewer Poll"/ }));

    expect(screen.getByRole("status")).toHaveTextContent("2 selected");
    expect(idsIn(exportLink().getAttribute("href")!)).toEqual(["mine1", "rv1"]);
  });

  it("Select all covers both sections but skips invite-only polls", () => {
    renderDashboard();
    fireEvent.click(screen.getByRole("button", { name: "Select all" }));
    expect(screen.getByRole("status")).toHaveTextContent("3 selected");
    expect(idsIn(exportLink().getAttribute("href")!)).toEqual(["mine1", "ed1", "rv1"]);

    fireEvent.click(screen.getByRole("button", { name: "Clear all" }));
    expect(screen.getByRole("status")).toHaveTextContent(/select polls/i);
  });
});
