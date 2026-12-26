import path from "node:path";
import { describe, expect, it, vi } from "vitest";
import type { PlayChannel, PlayJobRecord } from "@kenkaiiii/gg-protocol";
import { RECIPES } from "../play-agent/recipes.js";
import {
  createPlayMail,
  jobOutcome,
  jobTitle,
  type PlayCoderControl,
  type PlayHint,
  type PlayMailTarget,
} from "./play-mail.js";

interface FakeSession extends PlayMailTarget, PlayCoderControl {
  prompts: Array<{ text: string; hint: PlayHint }>;
  finish: () => void;
  busy: boolean;
}

function fakeSession(id: string, answer = `${id} done`): FakeSession {
  let finish = (): void => {};
  const s: FakeSession = {
    id,
    busy: false,
    prompts: [],
    sessionPath: () => `/sessions/${id}.jsonl`,
    isBusy: () => s.busy,
    prompt: (text, hint) => {
      s.prompts.push({ text, hint });
      s.busy = true;
      return new Promise<void>((resolve) => {
        finish = () => {
          s.busy = false;
          resolve();
        };
      });
    },
    lastAnswer: () => answer,
    finish: () => finish(),
  };
  return s;
}

const tick = () => new Promise((r) => setTimeout(r, 0));

function channel(id: string, folders: string[], about: Record<string, string> = {}): PlayChannel {
  return {
    id,
    name: id,
    lead: { name: "Kapitan", critter: { body: "round", ears: "none", eyes: "big", tint: "sky" } },
    folders,
    about,
    jobs: [],
    watch: { ci: true, pr: true },
    projectWatch: {},
    allowSteps: [],
    createdAt: "x",
  };
}

function setup(channels: PlayChannel[]) {
  const opened: FakeSession[] = [];
  const openedFor: Array<{ channelId: string; project: string }> = [];
  const leads = new Map<string, FakeSession>();
  const leadOf = (id: string): FakeSession => {
    let lead = leads.get(id);
    if (!lead) {
      lead = fakeSession(`lead-${id}`);
      leads.set(id, lead);
    }
    return lead;
  };
  const recordJob = vi.fn(async (channelId: string, record: PlayJobRecord) => {
    channels.find((x) => x.id === channelId)?.jobs.unshift(record);
  });
  const finishJob = vi.fn(async () => {});
  let n = 0;
  const mail = createPlayMail({
    sessions: () => opened,
    channels: async () => channels,
    openCoder: async (c, project) => {
      // Every job gets a fresh session: name it by channel, project and count.
      const base = `${c.id}-${project.split("/").pop()}`;
      const count = opened.filter((s) => s.id.startsWith(`${base}#`)).length + 1;
      openedFor.push({ channelId: c.id, project });
      const s = fakeSession(`${base}#${count}`, `${base} done`);
      s.playProject = project;
      s.playChannelId = c.id;
      s.release = vi.fn();
      s.stopPlayCoder = async () => {
        if (!s.busy) return "idle";
        s.finish();
        return "cancelled";
      };
      opened.push(s);
      return s;
    },
    recordJob,
    finishJob,
    lead: async (id) => leadOf(id),
    onChange: vi.fn(),
    newId: () => `m${++n}`,
    sleep: () => tick() as Promise<void>,
  });
  return { mail, opened, openedFor, leadOf, recordJob, finishJob };
}

describe("play mail", () => {
  it("runs a job in a fresh coder session and records it", async () => {
    const web = channel("web", ["/work/app"]);
    const { mail, opened, recordJob } = setup([web]);
    expect(
      await mail.startJob("web", { project: "app", text: "Fix the login\nmore" }, "Kapitan"),
    ).toBe("Job started in app. Its coder's answer will come back to you.");
    await tick();
    expect(opened[0]?.prompts[0]).toEqual({
      text: "Fix the login\nmore",
      hint: { playMessage: { from: "Kapitan", messageId: "m1", title: "Fix the login" } },
    });
    expect(recordJob).toHaveBeenCalledWith("web", {
      project: "/work/app",
      sessionPath: "/sessions/web-app#1.jsonl",
      title: "Fix the login",
      startedAt: expect.any(String),
    });
    expect(mail.coder("web", "/work/app")).toEqual({
      running: true,
      sessionId: "web-app#1",
      sessionPath: "/sessions/web-app#1.jsonl",
      title: "Fix the login",
      queued: 0,
    });
    opened[0]?.finish();
    await tick();
    expect(mail.coder("web", "/work/app").running).toBe(false);
  });

  it("opens a fresh coder for every later job, each one recorded", async () => {
    const web = channel("web", ["/work/app"]);
    const { mail, opened, recordJob } = setup([web]);
    await mail.startJob("web", { project: "app", text: "One" }, "Kapitan");
    await tick();
    opened[0]?.finish();
    await tick();
    await mail.startJob("web", { project: "app", text: "Two" }, "Kapitan");
    await tick();
    expect(opened.map((s) => s.id)).toEqual(["web-app#1", "web-app#2"]);
    expect(opened[1]?.prompts.map((p) => p.text)).toEqual(["Two"]);
    expect(web.jobs.map((j) => j.title)).toEqual(["Two", "One"]);
    expect(recordJob).toHaveBeenCalledTimes(2);
  });

  it("always sends the coder's answer back to the captain, once it's idle", async () => {
    const web = channel("web", ["/work/app"]);
    const { mail, opened, leadOf } = setup([web]);
    const lead = leadOf("web");
    lead.busy = true;
    await mail.startJob("web", { project: "app", text: "Check CI" }, "Kapitan");
    await tick();
    opened[0]?.finish();
    await tick();
    await tick();
    expect(lead.prompts).toHaveLength(0);
    lead.busy = false;
    await tick();
    await tick();
    expect(lead.prompts[0]).toEqual({
      text: "Reply from app:\n\nweb-app done",
      hint: {
        playReply: {
          from: "app",
          messageId: "m1",
          project: "/work/app",
          sessionPath: "/sessions/web-app#1.jsonl",
        },
      },
    });
  });

  it("tells the captain when a job couldn't run", async () => {
    const web = channel("web", ["/work/app"]);
    const { mail, leadOf } = setup([web]);
    const broken = createPlayMail({
      sessions: () => [],
      channels: async () => [web],
      openCoder: async () => {
        throw new Error("no disk");
      },
      recordJob: async () => {},
      finishJob: async () => {},
      lead: async (id) => leadOf(id),
      onChange: () => {},
      sleep: () => tick() as Promise<void>,
    });
    void mail;
    await broken.startJob("web", { project: "app", text: "x" }, "Kapitan");
    await tick();
    await tick();
    expect(leadOf("web").prompts[0]?.text).toBe("Reply from app:\n\nThe job couldn't run: no disk");
  });

  it("queues one job behind a running one in the same project, and refuses more", async () => {
    const web = channel("web", ["/work/app", "/work/site"]);
    const { mail, opened } = setup([web]);
    await mail.startJob("web", { project: "app", text: "One" }, "Kapitan");
    await tick();
    expect(await mail.startJob("web", { project: "/work/app", text: "Two" }, "Kapitan")).toContain(
      "Queued in app",
    );
    expect(await mail.startJob("web", { project: "app", text: "Three" }, "Kapitan")).toContain(
      "already has a job running and one waiting",
    );
    expect(mail.coder("web", "/work/app")).toMatchObject({ queued: 1, title: "One" });
    // Another project runs at once.
    expect(await mail.startJob("web", { project: "site", text: "Four" }, "Kapitan")).toContain(
      "Job started in site",
    );
    await tick();
    expect(opened.map((s) => s.id)).toEqual(["web-app#1", "web-site#1"]);
    opened[0]?.finish();
    await tick();
    await tick();
    // The waiting job starts in a fresh session of its own.
    expect(opened.map((s) => s.id)).toEqual(["web-app#1", "web-site#1", "web-app#2"]);
    expect(opened[2]?.prompts.map((p) => p.text)).toEqual(["Two"]);
  });

  it("stops the coder and its waiting job without sending a partial reply or stopping another project", async () => {
    const { mail, opened, leadOf, finishJob } = setup([
      channel("web", ["/work/app", "/work/site"]),
    ]);
    await mail.startJob("web", { project: "app", text: "One" }, "K");
    await mail.startJob("web", { project: "app", text: "Two" }, "K");
    await mail.startJob("web", { project: "site", text: "Three" }, "K");
    await tick();
    expect(await mail.stopJob("web", "app")).toBe(
      "Stopped the coder in app. Cancelled the waiting job in app.",
    );
    await tick();
    expect(opened.map((s) => s.busy)).toEqual([false, true]);
    expect(mail.coder("web", "/work/app")).toMatchObject({ running: false, queued: 0 });
    expect(finishJob).toHaveBeenCalledWith(
      "web",
      "/sessions/web-app#1.jsonl",
      "Stopped by the captain.",
      expect.any(String),
    );
    expect(leadOf("web").prompts).toEqual([]);
    expect(await mail.stopJob("web", "app")).toContain("No job");
  });

  it("stops only this channel's work in a shared checkout, whether queued or running", async () => {
    const { mail, opened } = setup([channel("web", ["/work/app"]), channel("ops", ["/work/app"])]);
    const input = { project: "app", text: "Check" };
    await mail.startJob("web", input, "K");
    await mail.startJob("ops", input, "O");
    await tick();
    expect(await mail.stopJob("ops", "app")).toContain("Cancelled the waiting job");
    expect(opened[0]?.busy).toBe(true);
    expect(mail.coder("ops", "/work/app").queued).toBe(0);
    await mail.startJob("ops", input, "O");
    await mail.stopJob("web", "app");
    await tick();
    expect(opened.map((s) => s.id)).toEqual(["web-app#1", "ops-app#1"]);
    expect(opened[1]?.busy).toBe(true);
    expect(await mail.stopJob("web", "app")).toContain("No job");
    expect(opened[1]?.busy).toBe(true);
  });

  it("cancels delivery even while the coder is still opening", async () => {
    const { mail, opened, recordJob } = setup([channel("web", ["/work/app"])]);
    let release!: () => void;
    recordJob.mockImplementationOnce(
      () =>
        new Promise<void>((resolve) => {
          release = resolve;
        }),
    );
    await mail.startJob("web", { project: "app", text: "Check" }, "K");
    await tick();
    expect(await mail.stopJob("web", "app")).toContain("Stopped");
    release();
    await tick();
    expect(opened[0]?.prompts).toEqual([]);
    expect(opened[0]?.release).toHaveBeenCalledOnce();
    expect(mail.coder("web", "/work/app").running).toBe(false);
  });

  it("does not claim success or free the checkout when cancellation times out", async () => {
    const { mail, opened, leadOf } = setup([channel("web", ["/work/app"])]);
    await mail.startJob("web", { project: "app", text: "Check" }, "K");
    await tick();
    opened[0]!.stopPlayCoder = async () => "failed";
    expect(await mail.stopJob("web", "app")).toContain("hasn't confirmed");
    expect(mail.coder("web", "/work/app").running).toBe(true);
    opened[0]!.finish();
    await tick();
    expect(leadOf("web").prompts).toEqual([]);
  });

  it("can stop a coder running again after the original job ended", async () => {
    const { mail, opened } = setup([channel("web", ["/work/app"])]);
    await mail.startJob("web", { project: "app", text: "Check" }, "K");
    await tick();
    opened[0]!.finish();
    await tick();
    expect(mail.coder("web", "/work/app").running).toBe(false);
    const later = opened[0]!.prompt("More", { playMessage: { from: "K", messageId: "later" } });
    expect(await mail.stopJob("web", "app")).toContain("Stopped");
    await later;
  });

  it("keeps each channel's coders apart, and one job per checkout", async () => {
    const web = channel("web", ["/work/app"]);
    const ops = channel("ops", ["/work/app"]);
    const { mail, opened, leadOf } = setup([web, ops]);
    await mail.startJob("web", { project: "app", text: "One" }, "Kapitan");
    await tick();
    expect(await mail.startJob("ops", { project: "app", text: "Two" }, "Taichō")).toContain(
      "Queued in app",
    );
    expect(mail.coder("ops", "/work/app")).toMatchObject({
      running: false,
      queued: 1,
      title: "Two",
      sessionPath: null,
    });
    opened[0]?.finish();
    await tick();
    await tick();
    expect(opened.map((s) => s.id)).toEqual(["web-app#1", "ops-app#1"]);
    opened[1]?.finish();
    await tick();
    await tick();
    expect(leadOf("web").prompts[0]?.text).toBe("Reply from app:\n\nweb-app done");
    expect(leadOf("ops").prompts[0]?.text).toBe("Reply from app:\n\nops-app done");
  });

  it("finds the project by path, name, description or a folder inside one", async () => {
    const web = channel("web", ["/work/app", "/work/site", "/work/yaatuber"], {
      "/work/yaatuber": "A video editor for YouTubers.\nTauri app.",
    });
    const { mail, openedFor, opened } = setup([web]);
    await mail.startJob("web", { project: "site", text: "A" }, "K");
    await mail.startJob("web", { project: "video editor", text: "B" }, "K");
    await mail.startJob("web", { project: "/work/app/packages/ui", text: "C" }, "K");
    await tick();
    expect(openedFor.map((o) => o.project)).toEqual(["/work/site", "/work/yaatuber", "/work/app"]);
    expect(opened).toHaveLength(3);
  });

  it("never sends work outside the channel's projects", async () => {
    const web = channel("web", ["/work/app", "/work/site"]);
    const { mail, opened } = setup([web, channel("empty", [])]);
    expect(await mail.startJob("web", { project: "/etc", text: "x" }, "K")).toContain(
      `${path.resolve("/etc")} isn't one of #web's projects`,
    );
    expect(await mail.startJob("web", { project: "docs", text: "x" }, "K")).toContain(
      'No project called "docs"',
    );
    expect(await mail.startJob("empty", { project: "app", text: "x" }, "K")).toContain(
      "#empty has no projects yet",
    );
    expect(await mail.startJob("gone", { project: "app", text: "x" }, "K")).toBe(
      "This channel is gone.",
    );
    expect(opened).toHaveLength(0);
  });

  it("puts a recipe's instructions in front of the job", async () => {
    const { mail, opened } = setup([channel("web", ["/work/app"])]);
    await mail.startJob("web", { project: "app", text: "Fix it", recipe: "ci" }, "K");
    await tick();
    expect(opened[0]?.prompts[0]?.text).toBe(`${RECIPES.ci}\n\n---\n\nFix it`);
  });

  it("brings a watcher's notice to the captain as one turn", async () => {
    const { mail, leadOf } = setup([channel("web", ["/work/app"])]);
    void mail.notifyLead("web", "GG watch", "CI failed in app.");
    await tick();
    expect(leadOf("web").prompts[0]).toEqual({
      text: "CI failed in app.",
      hint: { playMessage: { from: "GG watch", messageId: "m1" } },
    });
  });

  it("uses the captain's short title, shown on the job's bubble and its coder's row", async () => {
    const { mail, opened, recordJob } = setup([channel("web", ["/work/app"])]);
    await mail.startJob(
      "web",
      {
        project: "app",
        title: "  Fix login  ",
        text: "The login redirect loops. Fix it and add a test.",
      },
      "Kapitan",
    );
    await tick();
    expect(opened[0]?.prompts[0]?.hint).toEqual({
      playMessage: { from: "Kapitan", messageId: "m1", title: "Fix login" },
    });
    expect(recordJob).toHaveBeenCalledWith("web", expect.objectContaining({ title: "Fix login" }));
    expect(mail.coder("web", "/work/app").title).toBe("Fix login");
  });

  it("records when each job ended and how it went, before the captain hears", async () => {
    const web = channel("web", ["/work/app"]);
    const { mail, opened, finishJob, leadOf } = setup([web]);
    await mail.startJob("web", { project: "app", text: "Fix it" }, "Kapitan");
    await tick();
    expect(finishJob).not.toHaveBeenCalled();
    opened[0]?.finish();
    await tick();
    await tick();
    expect(finishJob).toHaveBeenCalledWith(
      "web",
      "/sessions/web-app#1.jsonl",
      "web-app done",
      expect.any(String),
    );
    expect(leadOf("web").prompts).toHaveLength(1);
    // A job that fails after its session opened is logged as such.
    const failing = createPlayMail({
      sessions: () => [],
      channels: async () => [web],
      openCoder: async () => ({
        ...fakeSession("x"),
        prompt: async () => {
          throw new Error("model down");
        },
      }),
      recordJob: async () => {},
      finishJob,
      lead: async (id) => leadOf(id),
      onChange: () => {},
      sleep: () => tick() as Promise<void>,
    });
    await failing.startJob("web", { project: "app", text: "y" }, "Kapitan");
    await tick();
    await tick();
    expect(finishJob).toHaveBeenLastCalledWith(
      "web",
      "/sessions/x.jsonl",
      "Couldn't run: model down",
      expect.any(String),
    );
  });

  it("tells the captain what a coder did after its job ended, and corrects the work log", async () => {
    // Regression: a merge approved late went through, but its captain kept saying it hadn't.
    const web = channel("web", ["/work/app"]);
    const { mail, leadOf, finishJob } = setup([web]);
    const run = {
      cause: "answer" as const,
      channelId: "web",
      project: "/work/app",
      sessionPath: "/sessions/web-app#1.jsonl",
    };
    void mail.followUp({ ...run, outcome: "completed", answer: "**PR #27 is merged.**\n\nLive." });
    await tick();
    expect(finishJob).toHaveBeenLastCalledWith(
      "web",
      run.sessionPath,
      "PR #27 is merged.",
      expect.any(String),
    );
    const lead = leadOf("web");
    expect(lead.prompts[0]).toEqual({
      text: "Reply from app:\n\nUpdate, replacing this coder's last reply:\n\n**PR #27 is merged.**\n\nLive.",
      hint: {
        playReply: {
          from: "app",
          messageId: "m1",
          project: "/work/app",
          sessionPath: run.sessionPath,
        },
      },
    });
    lead.finish();
    // A failed run's last text is the old reply: never pass it on as news.
    void mail.followUp({ ...run, outcome: "failed", answer: "PR #27 was not merged." });
    await tick();
    await tick();
    expect(lead.prompts[1]?.text).toContain("hit an error before it finished");
    expect(lead.prompts[1]?.text).not.toContain("was not merged");
    lead.finish();
    // A background alert's news reaches the captain but leaves the job's outcome alone.
    const logged = finishJob.mock.calls.length;
    void mail.followUp({ ...run, cause: "alert", outcome: "completed", answer: "Server died." });
    await tick();
    await tick();
    expect(lead.prompts[2]?.text).toBe(
      "Reply from app:\n\nUpdate after its job ended:\n\nServer died.",
    );
    expect(finishJob).toHaveBeenCalledTimes(logged);
    lead.finish();
    await mail.followUp({ ...run, outcome: "aborted", answer: "Half" });
    expect(lead.prompts).toHaveLength(3);
    expect(finishJob).toHaveBeenLastCalledWith(
      "web",
      run.sessionPath,
      "Stopped.",
      expect.any(String),
    );
  });

  it("takes a job's outcome from the coder's first line", () => {
    expect(jobOutcome("\n**Fixed** the login redirect.\n\nDetails…")).toBe(
      "Fixed the login redirect.",
    );
    expect(jobOutcome("  ")).toBe("(no answer)");
    expect(jobOutcome("y".repeat(300))).toHaveLength(160);
  });

  it("titles a job by its first line, cut short", () => {
    expect(jobTitle("  \n")).toBe("Job");
    expect(jobTitle("Fix it\nmore")).toBe("Fix it");
    expect(jobTitle("x".repeat(100))).toHaveLength(80);
  });
});
