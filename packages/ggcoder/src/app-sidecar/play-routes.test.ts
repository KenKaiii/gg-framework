import fs from "node:fs/promises";
import http from "node:http";
import os from "node:os";
import path from "node:path";
import type { AddressInfo } from "node:net";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { playRoot } from "@kenkaiiii/gg-engine/internal/core/play-store.js";
import {
  addChannelFolder,
  readChannels,
  recordJob,
  setChannelLeadSession,
  setChannelAbout,
} from "@kenkaiiii/gg-engine/internal/core/play-channels.js";
import type { PlayMemorySnapshot, PlayState } from "@kenkaiiii/gg-protocol";
import { CaptainMemoryStore } from "../play-agent/captain-memory.js";
import type { PlayCoderMail } from "./play-mail.js";
import {
  buildPlayState,
  describeChannel,
  handlePlayRoutes,
  type PlayLiveSession,
  type PlayRoutesDeps,
} from "./play-routes.js";

const QUESTION = { id: "push", question: "Push to main?", kind: "confirm" as const };

describe("play routes", () => {
  let tmp: string;
  let project: string;
  let server: http.Server;
  let base: string;
  let live: PlayLiveSession[];
  let deps: PlayRoutesDeps;
  let coders: Record<string, Partial<PlayCoderMail>>;

  beforeEach(async () => {
    tmp = await fs.mkdtemp(path.join(os.tmpdir(), "gg-play-routes-"));
    project = path.join(tmp, "app");
    await fs.mkdir(project);
    live = [];
    coders = {};
    deps = {
      agentDir: tmp,
      sessions: () => live,
      mail: {
        coder: (channelId, project) => ({
          running: false,
          sessionId: null,
          sessionPath: null,
          title: null,
          queued: 0,
          ...coders[`${channelId}:${project}`],
        }),
      },
      changed: vi.fn(),
    };
    server = http.createServer((req, res) => {
      if (!handlePlayRoutes(deps, req, res, req.url ?? "/", req.method ?? "GET")) {
        res.writeHead(418).end();
      }
    });
    await new Promise<void>((r) => server.listen(0, "127.0.0.1", r));
    base = `http://127.0.0.1:${(server.address() as AddressInfo).port}`;
  });

  afterEach(async () => {
    await new Promise((r) => server.close(r));
    await fs.rm(tmp, { recursive: true, force: true });
  });

  const call = (method: string, url: string, body?: unknown) =>
    fetch(`${base}${url}`, {
      method,
      ...(body === undefined ? {} : { body: JSON.stringify(body) }),
    });

  it("leaves other routes alone", async () => {
    expect((await call("GET", "/checklist")).status).toBe(418);
  });

  it("answers a Play session's question, and only a Play session's", async () => {
    const answerAsk = vi.fn(() => true);
    live.push(
      {
        id: "lead",
        sessionPath: () => undefined,
        isBusy: () => true,
        awaitsUser: () => true,
        playChannelId: "crew",
        playProject: null,
        openAsks: () => [],
        answerAsk,
      },
      {
        id: "plain",
        sessionPath: () => undefined,
        isBusy: () => false,
        awaitsUser: () => false,
        playChannelId: null,
        playProject: null,
        openAsks: () => [],
        answerAsk,
      },
    );
    const ok = await call("POST", "/play/answer", {
      sessionId: "lead",
      askId: "a1",
      answers: { push: "Yes", bad: 3 },
    });
    expect(ok.status).toBe(200);
    expect(answerAsk).toHaveBeenCalledWith("a1", { push: "Yes" });
    expect((await call("POST", "/play/answer", { sessionId: "plain", askId: "a1" })).status).toBe(
      404,
    );
    answerAsk.mockReturnValueOnce(false);
    expect((await call("POST", "/play/answer", { sessionId: "lead", askId: "a2" })).status).toBe(
      409,
    );
  });

  it("reads a channel's projects as they're added, and shows them as reading", async () => {
    const reads: Array<[string, string[]]> = [];
    deps.readProjects = vi.fn((id: string, folders: readonly string[]) => {
      reads.push([id, [...folders]]);
    });
    deps.projectsChanged = vi.fn();
    const site = path.join(tmp, "site");
    await fs.mkdir(site);
    await call("POST", "/play/channels", { name: "Crew" });
    expect(reads).toEqual([]);
    expect((await call("POST", "/play/channels/crew/folders", { path: project })).status).toBe(200);
    expect(reads).toEqual([["crew", [project]]]);
    expect((await buildPlayState(deps)).channels[0]?.reading).toEqual([project]);
    await setChannelAbout(playRoot(tmp), "crew", project, "The app.");
    expect(
      (await call("POST", "/play/channels/crew/folders", { path: site, watch: { ci: false } }))
        .status,
    ).toBe(200);
    expect(reads[1]).toEqual(["crew", [site]]);
    expect((await buildPlayState(deps)).channels[0]?.projectWatch).toEqual({
      [site]: { ci: false, pr: true },
    });
    // One project's watchers; a folder that isn't one of its projects is refused.
    expect(
      (
        await call("PATCH", "/play/channels/crew", {
          projectWatch: { folder: project, watch: { pr: false } },
        })
      ).status,
    ).toBe(200);
    expect((await buildPlayState(deps)).channels[0]?.projectWatch[project]).toEqual({
      ci: true,
      pr: false,
    });
    expect(
      (
        await call("PATCH", "/play/channels/crew", {
          projectWatch: { folder: tmp, watch: { pr: false } },
        })
      ).status,
    ).toBe(400);
    expect(
      (await call("PATCH", "/play/channels/crew", { projectWatch: { watch: { pr: false } } }))
        .status,
    ).toBe(400);
    expect((await call("POST", "/play/channels/crew/folders", { path: site })).status).toBe(400);
    expect((await call("POST", "/play/channels/nope/folders", { path: site })).status).toBe(404);
    // A project in a reader shows as reading even when it has a description.
    deps.readingFor = () => [project];
    expect((await buildPlayState(deps)).channels[0]?.reading).toEqual([project, site]);
    deps.readingFor = () => [];
    await call("DELETE", "/play/channels/crew/folders", { path: site });
    expect(deps.projectsChanged).toHaveBeenLastCalledWith("crew");
    expect((await buildPlayState(deps)).channels[0]).toMatchObject({
      folders: [project],
      about: { [project]: "The app." },
      reading: [],
    });
  });

  it("edits and refreshes a project's description", async () => {
    deps.readProjects = vi.fn();
    deps.projectsChanged = vi.fn();
    await call("POST", "/play/channels", { name: "Crew" });
    await addChannelFolder(playRoot(tmp), "crew", project);
    const set = await call("PUT", "/play/channels/crew/about", {
      folder: project,
      text: " A video editor. ",
    });
    expect(set.status).toBe(200);
    expect((await readChannels(playRoot(tmp)))[0]?.about).toEqual({ [project]: "A video editor." });
    expect(deps.projectsChanged).toHaveBeenCalledWith("crew");
    expect(
      (await call("PUT", "/play/channels/crew/about", { folder: project, text: " " })).status,
    ).toBe(400);
    expect(
      (await call("PUT", "/play/channels/crew/about", { folder: "/elsewhere", text: "x" })).status,
    ).toBe(400);
    expect(
      (await call("PUT", "/play/channels/nope/about", { folder: project, text: "x" })).status,
    ).toBe(404);
    expect(
      (
        await call("PUT", "/play/channels/crew/about", {
          folder: project,
          text: "x".repeat(601),
        })
      ).status,
    ).toBe(400);
    const refreshed = await call("POST", "/play/channels/crew/about/refresh", { folder: project });
    expect(refreshed.status).toBe(200);
    expect(deps.readProjects).toHaveBeenLastCalledWith("crew", [project]);
    expect((await call("POST", "/play/channels/crew/about", { folder: project })).status).toBe(404);
  });

  it("lists the channel's projects with each coder's state for the captain", async () => {
    await call("POST", "/play/channels", { name: "Crew" });
    const site = path.join(tmp, "site");
    await fs.mkdir(site);
    await addChannelFolder(playRoot(tmp), "crew", project);
    await addChannelFolder(playRoot(tmp), "crew", site);
    await setChannelAbout(playRoot(tmp), "crew", project, "A video editor.\nTauri.");
    coders[`crew:${project}`] = { running: true, sessionId: "s1", title: "Fix export" };
    coders[`crew:${site}`] = { queued: 1, title: "Add page" };
    let state = await buildPlayState(deps);
    let text = describeChannel(state.channels[0]!);
    expect(text).toContain(
      `- app (${project}): A video editor.\n  coder: working (on "Fix export")`,
    );
    expect(text).toContain(`- site (${site})\n  coder: a job waiting (on "Add page")`);
    coders = {};
    state = await buildPlayState(deps);
    text = describeChannel(state.channels[0]!);
    expect(text).toContain(`- site (${site})\n  coder: no job`);
  });

  it("creates a named channel with a captain, renames it, flips its watchers and removes it", async () => {
    const made = await call("POST", "/play/channels", { name: "Crew" });
    expect(made.status).toBe(200);
    expect(
      ((await made.json()) as { channel: { lead: { name: string } } }).channel.lead.name,
    ).toBeTruthy();
    expect((await call("POST", "/play/channels", { name: "two words" })).status).toBe(400);
    expect((await call("POST", "/play/channels", { name: "x".repeat(11) })).status).toBe(400);
    const patched = await call("PATCH", "/play/channels/crew", {
      name: "Room",
      watch: { ci: false, pr: "nope" },
    });
    expect(patched.status).toBe(200);
    expect((await call("PATCH", "/play/channels/nope", { name: "x" })).status).toBe(404);
    expect((await call("PATCH", "/play/channels/crew", { name: "a b" })).status).toBe(400);
    // Allowing a kind of risky step for good; unknown kinds and non-booleans are refused.
    expect(
      (await call("PATCH", "/play/channels/crew", { allowSteps: { install: true, push: true } }))
        .status,
    ).toBe(200);
    expect(
      (await call("PATCH", "/play/channels/crew", { allowSteps: { push: false } })).status,
    ).toBe(200);
    expect(
      (await call("PATCH", "/play/channels/crew", { allowSteps: { deploy: true } })).status,
    ).toBe(400);
    expect(
      (await call("PATCH", "/play/channels/crew", { allowSteps: { push: "yes" } })).status,
    ).toBe(400);
    let state = (await (await call("GET", "/play")).json()) as PlayState;
    expect(state).toEqual({
      channels: [
        expect.objectContaining({
          id: "crew",
          name: "Room",
          folders: [],
          coders: [],
          watch: { ci: false, pr: true },
          allowSteps: ["install"],
          dir: path.join(tmp, "play", "channels", "crew"),
          status: "idle",
          reading: [],
        }),
      ],
      requests: [],
    });
    expect((await call("DELETE", "/play/channels/crew")).status).toBe(200);
    expect((await call("DELETE", "/play/channels/crew")).status).toBe(404);
    state = await buildPlayState(deps);
    expect(state.channels).toEqual([]);
    expect(deps.changed).toHaveBeenCalledTimes(5);
  });

  it("ranks a channel by its latest real activity even without a live captain", async () => {
    await call("POST", "/play/channels", { name: "Crew" });
    const root = playRoot(tmp);
    const captain = path.join(tmp, "captain.jsonl");
    await setChannelLeadSession(root, "crew", captain);
    const state = async () => (await buildPlayState(deps)).channels[0]!;
    const created = Date.parse((await state()).createdAt);
    expect((await state()).lastActiveMs).toBe(created);
    await addChannelFolder(root, "crew", project);
    await recordJob(root, "crew", {
      project,
      sessionPath: path.join(tmp, "job.jsonl"),
      title: "Test",
      startedAt: new Date(created + 1000).toISOString(),
      endedAt: new Date(created + 2000).toISOString(),
    });
    expect((await state()).lastActiveMs).toBe(created + 2000);
    await fs.writeFile(captain, "");
    const later = new Date(created + 10000);
    await fs.utimes(captain, later, later);
    expect((await state()).lastActiveMs).toBe((await fs.stat(captain)).mtimeMs);
  });

  it("lists only live coders, with their status and the channel's questions", async () => {
    const site = path.join(tmp, "site");
    await fs.mkdir(site);
    await call("POST", "/play/channels", { name: "Crew" });
    await addChannelFolder(playRoot(tmp), "crew", project);
    await addChannelFolder(playRoot(tmp), "crew", site);
    const t = path.join(tmp, "t.jsonl");
    await recordJob(playRoot(tmp), "crew", {
      project,
      sessionPath: t,
      title: "Fix login",
      startedAt: "x",
    });
    coders[`crew:${project}`] = {
      running: true,
      sessionId: "t1",
      sessionPath: t,
      title: "Fix login",
    };
    live.push(
      {
        id: "t1",
        sessionPath: () => path.join(tmp, "t.jsonl"),
        isBusy: () => true,
        awaitsUser: () => true,
        playChannelId: "crew",
        playProject: project,
        openAsks: () => [{ id: "a2", questions: [QUESTION] }],
        answerAsk: () => true,
      },
      {
        id: "c1",
        sessionPath: () => undefined,
        isBusy: () => false,
        awaitsUser: () => true,
        playChannelId: "crew",
        playProject: null,
        openAsks: () => [{ id: "a1", questions: [QUESTION] }],
        answerAsk: () => true,
      },
    );
    let state = await buildPlayState(deps);
    expect(state.channels[0]?.coders).toEqual([
      { project, sessionPath: t, title: "Fix login", status: "asking", queued: 0 },
    ]);
    expect(state.channels[0]?.status).toBe("asking");
    // The job records stay on disk, never in the broadcast state.
    expect(state.channels[0]).not.toHaveProperty("jobs");
    expect(state.requests).toEqual([
      {
        sessionId: "t1",
        channelId: "crew",
        project,
        sessionPath: t,
        askId: "a2",
        questions: [QUESTION],
      },
      {
        sessionId: "c1",
        channelId: "crew",
        project: null,
        sessionPath: null,
        askId: "a1",
        questions: [QUESTION],
      },
    ]);
    // A finished job's coder leaves the list; one opening shows before it has a session.
    live = [];
    coders = { [`crew:${site}`]: { running: true, title: "New page" } };
    state = await buildPlayState(deps);
    expect(state.channels[0]?.coders).toEqual([
      { project: site, sessionPath: null, title: "New page", status: "working", queued: 0 },
    ]);
    expect(state.channels[0]?.status).toBe("working");
  });

  // Regression: a coder approved after its question's deadline ran on, gone from the sidebar.
  it("keeps a coder whose job ended while its session still runs or asks", async () => {
    await call("POST", "/play/channels", { name: "Crew" });
    await addChannelFolder(playRoot(tmp), "crew", project);
    const t = path.join(tmp, "t.jsonl");
    await recordJob(playRoot(tmp), "crew", {
      project,
      sessionPath: t,
      title: "Install deps",
      startedAt: "x",
    });
    let busy = false;
    let asks: { id: string; questions: (typeof QUESTION)[] }[] = [
      { id: "a1", questions: [QUESTION] },
    ];
    live.push({
      id: "t1",
      sessionPath: () => t,
      isBusy: () => busy,
      // Past its deadline the question is still open, but no longer awaited.
      awaitsUser: () => false,
      playChannelId: "crew",
      playProject: project,
      openAsks: () => asks,
      answerAsk: () => true,
    });
    const coder = { project, sessionPath: t, title: "Install deps", queued: 0 };
    let state = await buildPlayState(deps);
    expect(state.channels[0]?.coders).toEqual([{ ...coder, status: "asking" }]);
    expect(state.requests[0]?.project).toBe(project);
    // Approved late: the coder runs on outside its job.
    asks = [];
    busy = true;
    state = await buildPlayState(deps);
    expect(state.channels[0]?.coders).toEqual([{ ...coder, status: "working" }]);
    expect(state.channels[0]?.status).toBe("working");
    busy = false;
    state = await buildPlayState(deps);
    expect(state.channels[0]?.coders).toEqual([]);
  });

  it("lists a channel's memory with the shared facts, deletes entries and drops it with the channel", async () => {
    const store = new CaptainMemoryStore({ dir: path.join(tmp, "play", "memory") });
    deps.memory = store;
    deps.memoryChanged = vi.fn();
    await call("POST", "/play/channels", { name: "Crew" });
    await store.remember({ channelId: "crew" }, { text: "Never push to main", kind: "rule" });
    await store.remember({ channelId: "crew" }, { text: "Uses pnpm", kind: "fact" });
    await store.remember("shared", { text: "Name is Ken", kind: "fact" });
    const got = await call("GET", "/play/channels/crew/memory");
    expect(got.status).toBe(200);
    const snap = (await got.json()) as PlayMemorySnapshot;
    expect(snap).toMatchObject({ channelMax: 80, sharedMax: 20 });
    expect(snap.channel.map((m) => m.id)).toEqual(["m1", "m2"]);
    expect(snap.shared.map((m) => m.text)).toEqual(["Name is Ken"]);
    expect((await call("GET", "/play/channels/nope/memory")).status).toBe(404);

    expect((await call("DELETE", "/play/channels/crew/memory/m2")).status).toBe(200);
    expect(deps.memoryChanged).toHaveBeenLastCalledWith(
      { channelId: "crew", shared: false },
      expect.objectContaining({ id: "m2", text: "Uses pnpm" }),
    );
    expect((await call("DELETE", "/play/channels/crew/memory/s1")).status).toBe(200);
    expect(deps.memoryChanged).toHaveBeenLastCalledWith(
      { channelId: "crew", shared: true },
      expect.objectContaining({ id: "s1" }),
    );
    expect((await call("DELETE", "/play/channels/crew/memory/m9")).status).toBe(404);
    expect((await store.snapshot("crew")).channel.map((m) => m.id)).toEqual(["m1"]);

    // A new channel with the same name starts with nothing.
    expect((await call("DELETE", "/play/channels/crew")).status).toBe(200);
    await call("POST", "/play/channels", { name: "Crew" });
    expect((await store.snapshot("crew")).channel).toEqual([]);
  });

  it("deletes a channel before any memory was saved", async () => {
    deps.memory = new CaptainMemoryStore({ dir: path.join(tmp, "play", "memory") });
    await call("POST", "/play/channels", { name: "Fresh" });
    expect((await call("DELETE", "/play/channels/fresh")).status).toBe(200);
  });

  it("has no lead, teammate or worker routes", async () => {
    for (const [method, url] of [
      ["POST", "/play/lead"],
      ["POST", "/play/teammates"],
      ["POST", "/play/workers"],
      ["PATCH", "/play/teammates/fern"],
    ] as const) {
      expect((await call(method, url, {})).status).toBe(404);
    }
  });
});
