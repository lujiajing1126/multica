// @vitest-environment jsdom

import { cleanup, fireEvent, screen, within } from "@testing-library/react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import type { AgentTask } from "@multica/core/types/agent";
import { renderWithI18n } from "../../test/i18n";
import type { TimelineItem } from "./build-timeline";

// Heavy app wrappers are mocked: ActorAvatar pulls navigation/presence
// providers, and Markdown pulls the config store + navigation. Neither is the
// subject under test — we exercise the chat-like row body and power controls.
vi.mock("../actor-avatar", () => ({
  ActorAvatar: () => <span data-testid="actor-avatar" />,
}));
vi.mock("../markdown", () => ({
  Markdown: ({ children }: { children: React.ReactNode }) => <div data-testid="markdown">{children}</div>,
}));
vi.mock("@multica/core/api", () => ({
  api: {
    getAgent: vi.fn().mockResolvedValue(null),
    listRuntimes: vi.fn().mockResolvedValue([]),
  },
}));

import { AgentTranscriptDialog } from "./agent-transcript-dialog";

const task: AgentTask = {
  id: "task-1",
  agent_id: "agent-1",
  runtime_id: "",
  issue_id: "issue-1",
  status: "completed",
  priority: 0,
  dispatched_at: null,
  started_at: "2026-06-08T08:00:00Z",
  completed_at: "2026-06-08T08:01:00Z",
  result: null,
  error: null,
  created_at: "2026-06-08T08:00:00Z",
  relative_work_dir: "repo/sub",
};

const items: TimelineItem[] = [
  { seq: 1, type: "thinking", content: "Let me check the build config first" },
  { seq: 2, type: "tool_use", tool: "Bash", input: { command: "npm run build" } },
  { seq: 3, type: "tool_result", tool: "Bash", output: "compiled successfully" },
  { seq: 4, type: "text", content: "Done, the build passes." },
  { seq: 5, type: "error", content: "a non-fatal warning" },
];

function renderDialog() {
  return renderWithI18n(
    <AgentTranscriptDialog
      open
      onOpenChange={() => {}}
      task={task}
      items={items}
      agentName="Codex"
    />,
  );
}

beforeEach(() => {
  vi.clearAllMocks();
});

afterEach(() => cleanup());

describe("AgentTranscriptDialog", () => {
  it("renders each timeline item as a chat-like row", async () => {
    renderDialog();

    // One wrapper per displayed item, each carrying its seq for the timeline bar.
    expect(document.querySelectorAll("[data-seq]")).toHaveLength(items.length);

    // Thinking preview + tool name are visible; text renders through Markdown.
    // Scope the tool name to its row — the timeline bar tooltips also label
    // their segments "Bash", so a document-wide query would be ambiguous.
    expect(await screen.findByText(/Let me check the build config first/)).toBeInTheDocument();
    const toolRow = document.querySelector('[data-seq="2"]') as HTMLElement;
    expect(within(toolRow).getByText("Bash")).toBeInTheDocument();
    expect(screen.getByText("Done, the build passes.")).toBeInTheDocument();
  });

  it("keeps tool input collapsed until the row is expanded", () => {
    renderDialog();

    // The summary (the command) shows, but the serialized JSON does not.
    expect(screen.getByText("npm run build")).toBeInTheDocument();
    expect(screen.queryByText(/"command"/)).not.toBeInTheDocument();

    fireEvent.click(screen.getByText("npm run build"));
    expect(screen.getByText(/"command": "npm run build"/)).toBeInTheDocument();
  });

  it("labels tool results from the agents namespace", () => {
    renderDialog();
    // transcript.tool_result_named = "{{tool}} result: "
    expect(screen.getByText(/Bash result:/)).toBeInTheDocument();
  });

  it("keeps the power controls (filter, sort, copy, workdir)", () => {
    renderDialog();
    expect(screen.getByText("Filter")).toBeInTheDocument();
    expect(screen.getByText("Copy all")).toBeInTheDocument();
    expect(screen.getByRole("group", { name: "Sort" })).toBeInTheDocument();
    expect(screen.getByText("repo/sub")).toBeInTheDocument();
  });
});
