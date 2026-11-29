import React from "react";
import { renderToStaticMarkup } from "react-dom/server";
import { describe, expect, it, vi } from "vitest";

vi.mock("../ui/dialog", () => ({
  Dialog: ({ children }: { children: React.ReactNode }) => <div>{children}</div>,
  DialogContent: ({ children }: { children: React.ReactNode }) => <div>{children}</div>,
  DialogTitle: ({ children }: { children: React.ReactNode }) => <h2>{children}</h2>,
  DialogDescription: ({ children }: { children: React.ReactNode }) => <p>{children}</p>,
}));
import ShareSheet from "./ShareSheet";
import { readShare } from "../../domain/links";

const props = (photo: boolean) => ({
  share: { ...readShare("Pruning roses", "https://example.com/roses"), photo, at: 1 },
  photo: null,
  tasks: [],
  captureProject: "Kingston",
  canSave: true,
  onSave: () => true,
  onApplyMany: () => true,
  onPhotoTask: () => {},
  onScanBill: () => {},
  onClose: () => {},
});

describe("share sheet", () => {
  it("offers Task · Idea · Note with the link on its own line, and saves only on tap", () => {
    const html = renderToStaticMarkup(<ShareSheet {...props(false)} />);
    expect(html).toContain("Nothing is saved until you tap Save");
    expect(html).toContain("example.com");
    expect(html).toContain(">Idea<");
    expect(html).toContain(">Note<");
    expect(html).toContain("Save task");
    expect(html).toContain("Capturing to Kingston");
  });
  it("a shared photo asks Task photo or Scan bill", () => {
    const html = renderToStaticMarkup(<ShareSheet {...props(true)} />);
    expect(html).toContain("Task photo");
    expect(html).toContain("Scan bill");
  });
});
