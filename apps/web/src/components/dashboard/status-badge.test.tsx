import { render, screen } from "@testing-library/react";
import { describe, expect, it } from "vitest";
import type { JobStatus } from "@/lib/contracts";
import { messages } from "@/lib/messages";
import { StatusBadge } from "./status-badge";

describe("StatusBadge", () => {
  it.each([
    ["QUEUED", messages.jobStatusQueued],
    ["RUNNING", messages.jobStatusRunning],
    ["DONE", messages.jobStatusDone],
    ["FAILED", messages.jobStatusFailed],
    ["EXPIRED", messages.jobStatusExpired],
  ] as const)("renders the %s label", (status, label) => {
    render(<StatusBadge status={status} />);

    expect(screen.getByText(label)).toBeInTheDocument();
  });

  it("falls back to the unknown label for unexpected runtime values", () => {
    render(<StatusBadge status={"UNKNOWN" as JobStatus} />);

    expect(screen.getByText(messages.jobStatusUnknown)).toBeInTheDocument();
  });
});
