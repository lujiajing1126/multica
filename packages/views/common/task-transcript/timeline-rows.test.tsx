// @vitest-environment jsdom

import { cleanup, fireEvent, render, screen } from "@testing-library/react";
import { afterEach, describe, expect, it } from "vitest";
import { ToolCallRow, ToolResultRow, ThinkingRow, ErrorRow, ItemRow } from "./timeline-rows";
import type { TimelineItem } from "./build-timeline";

// The shared rows are i18n-free; callers inject the result label.
const label = (tool?: string) => (tool ? `${tool} result: ` : "result: ");

afterEach(() => cleanup());

describe("timeline-rows", () => {
  it("ToolCallRow renders the tool name and keeps the input collapsed until clicked", () => {
    const item: TimelineItem = { seq: 1, type: "tool_use", tool: "Bash", input: { command: "ls" } };
    render(<ToolCallRow item={item} />);

    expect(screen.getByText("Bash")).toBeInTheDocument();
    // The serialized input JSON is not mounted while the row is collapsed.
    expect(screen.queryByText(/"command"/)).not.toBeInTheDocument();

    fireEvent.click(screen.getByRole("button"));
    expect(screen.getByText(/"command": "ls"/)).toBeInTheDocument();
  });

  it("ToolCallRow redacts secrets in the expanded input JSON", () => {
    const item: TimelineItem = {
      seq: 1,
      type: "tool_use",
      tool: "Bash",
      // command is the summary (no secret); the secret lives in a non-summary field.
      input: { command: "deploy", apiKey: "sk-ABCDEFGHIJKLMNOPQRSTUVWXYZ" },
    };
    render(<ToolCallRow item={item} />);
    fireEvent.click(screen.getByRole("button"));

    expect(screen.getByText(/\[REDACTED API KEY\]/)).toBeInTheDocument();
    expect(screen.queryByText(/sk-ABCDEFGHIJKLMNOPQRSTUVWXYZ/)).not.toBeInTheDocument();
  });

  it("ToolResultRow shows the injected label + preview and reveals the full output on expand", () => {
    const output = "BEGIN_" + "x".repeat(200) + "_FINISH";
    render(<ToolResultRow item={{ seq: 2, type: "tool_result", tool: "Bash", output }} formatResultLabel={label} />);

    expect(screen.getByText(/Bash result:/)).toBeInTheDocument();
    // The truncated preview omits the tail; full output only after expanding.
    expect(screen.queryByText(/_FINISH/)).not.toBeInTheDocument();

    fireEvent.click(screen.getByRole("button"));
    expect(screen.getByText(/_FINISH/)).toBeInTheDocument();
  });

  it("ToolResultRow renders nothing when the output is empty", () => {
    const { container } = render(
      <ToolResultRow item={{ seq: 2, type: "tool_result", tool: "Bash", output: "" }} formatResultLabel={label} />,
    );
    expect(container).toBeEmptyDOMElement();
  });

  it("ThinkingRow shows a preview and reveals the full reasoning on expand", () => {
    const content = "THINK_" + "y".repeat(200) + "_END";
    render(<ThinkingRow item={{ seq: 3, type: "thinking", content }} />);

    expect(screen.getByText(/THINK_/)).toBeInTheDocument();
    expect(screen.queryByText(/_END/)).not.toBeInTheDocument();

    fireEvent.click(screen.getByRole("button"));
    expect(screen.getByText(/_END/)).toBeInTheDocument();
  });

  it("ErrorRow always shows its content", () => {
    render(<ErrorRow item={{ seq: 4, type: "error", content: "boom failure" }} />);
    expect(screen.getByText("boom failure")).toBeInTheDocument();
  });

  it("ItemRow dispatches by type and renders nothing for text", () => {
    const { container, rerender } = render(
      <ItemRow item={{ seq: 5, type: "text", content: "hi" }} formatResultLabel={label} />,
    );
    expect(container).toBeEmptyDOMElement();

    rerender(
      <ItemRow item={{ seq: 6, type: "tool_use", tool: "Read", input: { file_path: "a/b/c.ts" } }} formatResultLabel={label} />,
    );
    expect(screen.getByText("Read")).toBeInTheDocument();
  });
});
