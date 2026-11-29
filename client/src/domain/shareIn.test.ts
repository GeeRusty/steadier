import { describe, expect, it } from "vitest";
import { emptyWorkspace } from "../../../server/steadier/validation";
import { normaliseLink, readShare, wordingFromLink } from "./links";
import { parsePendingShare, saveShare, shareExtra, shareFromQuery } from "./shareIn";
import { validateWorkspace } from "./transfer";
import type { Project, Workspace } from "./types";
import { emptyProjectCompass } from "./compass";
import { emptyProjectSchedule } from "./time";

const STAMP = "2026-11-29T18:00:00+10:30";

describe("links kept with a share", () => {
  it("keeps https links, drops tracking extras and anything that looks secret", () => {
    expect(normaliseLink("https://www.youtube.com/watch?v=abc123&si=xyz&utm_source=x")).toBe("https://www.youtube.com/watch?v=abc123");
    expect(normaliseLink("https://example.com/reset?token=sekret&page=2")).toBe("https://example.com/reset?page=2");
    expect(normaliseLink("https://example.com/cb#access_token=abc")).toBe("https://example.com/cb");
    expect(normaliseLink("http://example.com/")).toBeNull();
    expect(normaliseLink("https://user:pw@example.com/")).toBeNull();
    expect(normaliseLink("https://localhost/x")).toBeNull();
    expect(normaliseLink("https://192.168.1.2/")).toBeNull();
  });

  it("takes the link out of the shared text and keeps the page title as the wording", () => {
    const s = readShare("Weekly deals at Bunnings", "Check this https://www.bunnings.com.au/2026-11-30/weekly-deals?utm_campaign=x");
    expect(s.wording).toBe("Weekly deals at Bunnings");
    expect(s.link).toEqual({ url: "https://www.bunnings.com.au/2026-11-30/weekly-deals", title: "Weekly deals at Bunnings" });
    expect(shareExtra(s)).toBe("Check this");
  });

  it("with no title, uses the text, then the site and the end of the address", () => {
    expect(readShare("", "https://example.com/garden/how-to-prune-roses").wording).toBe("how to prune roses (example.com)");
    expect(wordingFromLink("https://www.abc.net.au/")).toBe("abc.net.au");
    expect(readShare("", "Ring Dave about the gutters").link).toBeNull();
  });

  it("reads the share from the address once, and a kept share expires", () => {
    const now = 1_800_000_000_000;
    const q = shareFromQuery("?share=1&title=Roses&text=https%3A%2F%2Fexample.com%2Froses", now)!;
    expect(q).toMatchObject({ wording: "Roses", photo: false });
    expect(shareFromQuery("?open=board", now)).toBeNull();
    expect(parsePendingShare(JSON.stringify(q), now + 60_000)!.link!.url).toBe("https://example.com/roses");
    expect(parsePendingShare(JSON.stringify(q), now + 31 * 60_000)).toBeNull();
  });
});

describe("saving a confirmed share", () => {
  const link = { url: "https://example.com/roses", title: "Roses" };
  const base = (): Workspace => emptyWorkspace();

  it("a task lands not ready, with its link, and survives a reload", () => {
    const r = saveShare(base(), { kind: "task", wording: "Prune the roses", link, extra: "", stamp: STAMP, day: "2026-11-29" })!;
    const t = r.workspace.tasks[0];
    expect(t).toMatchObject({ title: "Prune the roses", state: "inbox", link });
    expect(t.schedule.date).toBeNull();
    expect(t.history[0].text).toBe("Shared into Steadier.");
    expect(validateWorkspace(JSON.parse(JSON.stringify(r.workspace))).tasks[0].link).toEqual(link);
  });

  it("during a capture session the task goes to that project", () => {
    const project: Project = { id: "p1", title: "Kingston", purpose: "", outcome: "", role: "support", pattern: "timely", status: "active", milestones: [], progress: [], schedule: emptyProjectSchedule(), compass: emptyProjectCompass(), createdAt: STAMP, updatedAt: STAMP };
    const w = { ...base(), projects: [project], captureSession: { projectId: "p1", startedAt: STAMP } } as Workspace;
    const t = saveShare(w, { kind: "task", wording: "Shack gutter guard", link, extra: "", stamp: STAMP, day: "2026-11-29" })!.workspace.tasks[0];
    expect(t.projectId).toBe("p1");
  });

  it("an idea and a note keep the link too", () => {
    const idea = saveShare(base(), { kind: "idea", wording: "Roses", link, extra: "a quote", stamp: STAMP, day: "2026-11-29" })!.workspace;
    expect(idea.frontOfMind!.items[0]).toMatchObject({ text: "Roses", notes: "a quote", link });
    const note = saveShare(base(), { kind: "note", wording: "Roses", link, extra: "a quote", stamp: STAMP, day: "2026-11-29" })!.workspace;
    expect(note.dailyLog![0]).toMatchObject({ text: "Roses\n\na quote", date: "2026-11-29", link });
    const back = validateWorkspace(JSON.parse(JSON.stringify({ ...idea, dailyLog: note.dailyLog })));
    expect(back.frontOfMind!.items[0].link).toEqual(link);
    expect(back.dailyLog![0].link).toEqual(link);
  });

  it("refuses a stored link that isn't tidy", () => {
    const r = saveShare(base(), { kind: "task", wording: "x", link, extra: "", stamp: STAMP, day: "2026-11-29" })!.workspace;
    const broken = JSON.parse(JSON.stringify(r));
    broken.tasks[0].link.url = "javascript:alert(1)";
    expect(() => validateWorkspace(broken)).toThrow(/tidy https/);
  });
});
