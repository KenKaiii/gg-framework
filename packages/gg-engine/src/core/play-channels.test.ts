import fs from "node:fs/promises";
import os from "node:os";
import path from "node:path";
import { afterEach, beforeEach, describe, expect, it } from "vitest";
import {
  LEAD_NAMES,
  addChannelFolder,
  allWatch,
  channelIdOfDir,
  coderThreadOf,
  createChannel,
  ensureChannelLeads,
  finishJob,
  pickLead,
  playChannelDir,
  projectWatchOf,
  readChannels,
  recordJob,
  removeChannel,
  removeChannelFolder,
  setChannelAbout,
  setChannelLeadSession,
  setChannelWatch,
  unreadProjects,
  updateChannel,
} from "./play-channels.js";
import { pickCritter } from "./play-store.js";

describe("play channels", () => {
  let tmp: string;
  let root: string;
  let project: string;
  const now = new Date("2026-12-07T00:00:00.000Z");

  beforeEach(async () => {
    tmp = await fs.mkdtemp(path.join(os.tmpdir(), "gg-play-ch-"));
    root = path.join(tmp, "play");
    project = path.join(tmp, "app");
    await fs.mkdir(project);
  });

  afterEach(async () => {
    await fs.rm(tmp, { recursive: true, force: true });
  });

  it("creates a channel with a captain, no projects and both watchers on", async () => {
    const made = await createChannel(root, { name: "Web-App" }, now, () => 0);
    expect(made).toMatchObject({
      ok: true,
      value: {
        id: "web-app",
        name: "Web-App",
        lead: { name: "Capitano" },
        folders: [],
        about: {},
        jobs: [],
        watch: { ci: true, pr: true },
        projectWatch: {},
        allowSteps: [],
        createdAt: now.toISOString(),
      },
    });
    expect(await readChannels(root)).toHaveLength(1);
  });

  it("takes one word of letters, digits and dashes, up to 10 characters", async () => {
    for (const bad of ["", "two words", "-lead", "trail-", "a--b", "x".repeat(11), "dot.s"]) {
      expect(await createChannel(root, { name: bad })).toMatchObject({ ok: false });
    }
    expect(await createChannel(root, { name: "Ops-2" })).toMatchObject({ ok: true });
    expect(await createChannel(root, { name: "ops-2" })).toMatchObject({
      ok: false,
      error: "There's already a channel called ops-2",
    });
    expect(await updateChannel(root, "ops-2", { name: "no way" })).toMatchObject({ ok: false });
  });

  it("gives each channel a captain name and face nobody else has", async () => {
    for (let i = 0; i < LEAD_NAMES.length; i++) {
      expect(await createChannel(root, { name: `c${i}` })).toMatchObject({ ok: true });
    }
    const channels = await readChannels(root);
    expect(new Set(channels.map((c) => c.lead.name)).size).toBe(LEAD_NAMES.length);
    const faces = channels.map((c) => JSON.stringify(c.lead.critter));
    expect(new Set(faces).size).toBe(faces.length);
  });

  it("reuses the least-used captain name once all are taken", () => {
    const lead = (name: string) => ({ lead: { name, critter: pickCritter(name, []) } });
    const channels = [...LEAD_NAMES.map(lead), lead("Capitano"), lead("Kapitan")];
    for (let r = 0; r < 1; r += 0.05) {
      const picked = pickLead(channels, () => r).name;
      expect(["Capitano", "Kapitan"]).not.toContain(picked);
    }
  });

  it("renames, turns watchers off and on, and removes", async () => {
    await createChannel(root, { name: "Crew" }, now);
    expect(await updateChannel(root, "crew", { name: "Team" })).toMatchObject({
      ok: true,
      value: { name: "Team", id: "crew" },
    });
    expect(await setChannelWatch(root, "crew", { ci: false })).toMatchObject({
      ok: true,
      value: { watch: { ci: false, pr: true } },
    });
    expect(await updateChannel(root, "crew", { watch: { ci: true, pr: false } })).toMatchObject({
      ok: true,
      value: { watch: { ci: true, pr: false } },
    });
    expect(await updateChannel(root, "nope", { name: "x" })).toMatchObject({ ok: false });
    expect(await removeChannel(root, "crew")).toMatchObject({ ok: true });
    expect(await readChannels(root)).toEqual([]);
  });

  it("allows a kind of risky step for good and makes it ask again", async () => {
    await createChannel(root, { name: "Crew" }, now);
    const on = await updateChannel(root, "crew", { allowSteps: { install: true, push: true } });
    expect(on.ok && on.value.allowSteps).toEqual(["push", "install"]);
    const off = await updateChannel(root, "crew", { allowSteps: { push: false, env: true } });
    expect(off.ok && off.value.allowSteps).toEqual(["install", "env"]);
    expect((await readChannels(root))[0]?.allowSteps).toEqual(["install", "env"]);
    expect(
      await updateChannel(root, "crew", {
        allowSteps: { rm: true } as unknown as { push: boolean },
      }),
    ).toMatchObject({ ok: false });
  });

  it("drops risky-step kinds it doesn't know when reading", async () => {
    await fs.mkdir(root, { recursive: true });
    await fs.writeFile(
      path.join(root, "channels.json"),
      JSON.stringify({
        schemaVersion: 1,
        channels: [{ id: "a", name: "A", allowSteps: ["deploy", "merge"], createdAt: "x" }],
      }),
    );
    expect((await readChannels(root))[0]?.allowSteps).toEqual(["merge"]);
  });

  it("keeps each project's watchers, and turns one on or off for all", async () => {
    const site = path.join(tmp, "site");
    await fs.mkdir(site);
    await createChannel(root, { name: "Crew" }, now);
    await addChannelFolder(root, "crew", project);
    const added = await addChannelFolder(root, "crew", site, { pr: false });
    expect(added).toMatchObject({
      ok: true,
      value: { projectWatch: { [site]: { ci: true, pr: false } } },
    });
    let [c] = await readChannels(root);
    expect(c && projectWatchOf(c, project)).toEqual({ ci: true, pr: true });
    expect(c && projectWatchOf(c, site)).toEqual({ ci: true, pr: false });
    expect(c && allWatch(c)).toEqual({ ci: true, pr: "mixed" });

    const one = await updateChannel(root, "crew", {
      projectWatch: { folder: project, watch: { ci: false } },
    });
    expect(one.ok && projectWatchOf(one.value, project)).toEqual({ ci: false, pr: true });
    expect(one.ok && allWatch(one.value)).toEqual({ ci: "mixed", pr: "mixed" });
    expect(
      await updateChannel(root, "crew", { projectWatch: { folder: tmp, watch: { ci: false } } }),
    ).toEqual({ ok: false, error: "Not one of its projects" });

    // All projects: the default and every project's entry.
    const all = await updateChannel(root, "crew", { watch: { pr: true } });
    expect(all.ok && allWatch(all.value)).toEqual({ ci: "mixed", pr: true });
    const off = await updateChannel(root, "crew", { watch: { ci: false } });
    expect(off.ok && allWatch(off.value)).toEqual({ ci: false, pr: true });
    expect(off.ok && off.value.watch).toEqual({ ci: false, pr: true });

    // A project taken off drops its entry; one added later starts from the default.
    await removeChannelFolder(root, "crew", site);
    [c] = await readChannels(root);
    expect(c?.projectWatch).not.toHaveProperty(site);
    await addChannelFolder(root, "crew", site);
    [c] = await readChannels(root);
    expect(c && projectWatchOf(c, site)).toEqual({ ci: false, pr: true });
  });

  it("records each job's fresh coder session and finds a channel by it", async () => {
    const site = path.join(tmp, "site");
    await fs.mkdir(site);
    await createChannel(root, { name: "Crew" }, now);
    await addChannelFolder(root, "crew", project);
    await addChannelFolder(root, "crew", site);
    const job = (p: string, s: string, title: string) => ({
      project: p,
      sessionPath: s,
      title,
      startedAt: now.toISOString(),
    });
    await recordJob(root, "crew", job(project, "/s/app-1.jsonl", "Fix login"));
    await Promise.all([
      recordJob(root, "crew", job(project, "/s/app-2.jsonl", "Add tests")),
      recordJob(root, "crew", job(site, "/s/site.jsonl", "New page")),
    ]);
    expect(await recordJob(root, "crew", job(tmp, "/s/x.jsonl", "x"))).toMatchObject({
      ok: false,
    });
    const channels = await readChannels(root);
    const jobs = channels[0]?.jobs ?? [];
    expect(jobs).toHaveLength(3);
    // Newest first, and the first job's session is still known.
    expect(jobs[2]).toMatchObject({ sessionPath: "/s/app-1.jsonl", title: "Fix login" });
    expect(coderThreadOf(channels, "/s/app-1.jsonl")).toMatchObject({ project });
    expect(coderThreadOf(channels, "/s/site.jsonl")).toMatchObject({ project: site });
    expect(coderThreadOf(channels, "/s/none.jsonl")).toBeUndefined();
    // A project taken off the list takes its jobs with it.
    const removed = await removeChannelFolder(root, "crew", site);
    expect(removed.ok && removed.value.jobs.map((j) => j.sessionPath)).toEqual([
      "/s/app-2.jsonl",
      "/s/app-1.jsonl",
    ]);
    await setChannelLeadSession(root, "crew", "/s/lead.jsonl");
    expect((await readChannels(root))[0]?.leadSessionPath).toBe("/s/lead.jsonl");
  });

  it("notes when a job ended and how it went", async () => {
    await createChannel(root, { name: "Crew" }, now);
    await addChannelFolder(root, "crew", project);
    const startedAt = now.toISOString();
    await recordJob(root, "crew", { project, sessionPath: "/s/a.jsonl", title: "A", startedAt });
    await recordJob(root, "crew", { project, sessionPath: "/s/b.jsonl", title: "B", startedAt });
    const done = await finishJob(root, "crew", "/s/a.jsonl", "Fixed it", "2026-12-08T00:00:00Z");
    expect(done.ok).toBe(true);
    const jobs = (await readChannels(root))[0]?.jobs ?? [];
    expect(jobs[1]).toEqual({
      project,
      sessionPath: "/s/a.jsonl",
      title: "A",
      startedAt,
      endedAt: "2026-12-08T00:00:00Z",
      outcome: "Fixed it",
    });
    // A job still running has neither field.
    expect(jobs[0]).not.toHaveProperty("outcome");
    expect(await finishJob(root, "crew", "/s/none.jsonl", "x", startedAt)).toEqual({
      ok: false,
      error: "Unknown job",
    });
  });

  it("reads older channels, fills in a captain, and saves it once", async () => {
    await fs.mkdir(root, { recursive: true });
    await fs.writeFile(
      path.join(root, "channels.json"),
      JSON.stringify({
        schemaVersion: 1,
        channels: [
          {
            id: "old",
            name: "Old clients",
            folders: [project],
            memberIds: ["fern"],
            threads: { fern: "/s/f.jsonl" },
            section: "Work",
            createdAt: "x",
          },
        ],
      }),
    );
    const [old] = await readChannels(root);
    expect(old).toMatchObject({
      folders: [project],
      jobs: [],
      watch: { ci: true, pr: true },
      projectWatch: {},
      allowSteps: [],
    });
    expect(LEAD_NAMES).toContain(old?.lead.name);
    expect(old).not.toHaveProperty("memberIds");
    expect(old).not.toHaveProperty("section");
    // Read twice, the same captain.
    expect((await readChannels(root))[0]?.lead).toEqual(old?.lead);
    await ensureChannelLeads(root);
    const saved = JSON.parse(await fs.readFile(path.join(root, "channels.json"), "utf-8")) as {
      channels: { lead?: unknown; memberIds?: unknown }[];
    };
    expect(saved.channels[0]?.lead).toEqual(old?.lead);
    expect(saved.channels[0]?.memberIds).toBeUndefined();
  });

  it("reads an older per-project coder map as job records", async () => {
    await fs.mkdir(root, { recursive: true });
    await fs.writeFile(
      path.join(root, "channels.json"),
      JSON.stringify({
        schemaVersion: 1,
        channels: [
          {
            id: "old",
            name: "Old",
            folders: [project],
            coders: { [project]: "/s/old.jsonl", [tmp]: "/s/gone.jsonl" },
            createdAt: "2026-01-01T00:00:00.000Z",
          },
        ],
      }),
    );
    const channels = await readChannels(root);
    expect(channels[0]?.jobs).toEqual([
      {
        project,
        sessionPath: "/s/old.jsonl",
        title: "Earlier work",
        startedAt: "2026-01-01T00:00:00.000Z",
      },
    ]);
    expect(channels[0]).not.toHaveProperty("coders");
    expect(coderThreadOf(channels, "/s/old.jsonl")).toMatchObject({ project });
  });

  it("keeps a description per project, dropped with the project or its replacement", async () => {
    const site = path.join(tmp, "site");
    await fs.mkdir(path.join(site, "docs"), { recursive: true });
    await createChannel(root, { name: "Crew" }, now);
    await addChannelFolder(root, "crew", project);
    await addChannelFolder(root, "crew", path.join(site, "docs"));
    expect(unreadProjects((await readChannels(root))[0]!)).toEqual([
      project,
      path.join(site, "docs"),
    ]);
    expect(await setChannelAbout(root, "crew", project, "  A video editor.  ")).toMatchObject({
      ok: true,
      value: { about: { [project]: "A video editor." } },
    });
    await setChannelAbout(root, "crew", path.join(site, "docs"), "Docs site.");
    expect(await setChannelAbout(root, "crew", site, "x")).toMatchObject({ ok: false });
    expect(await setChannelAbout(root, "crew", project, "x".repeat(601))).toMatchObject({
      ok: false,
    });
    // A parent folder replaces its child, and the child's description goes with it.
    expect(await addChannelFolder(root, "crew", site)).toMatchObject({
      ok: true,
      value: { folders: [project, site], about: { [project]: "A video editor." } },
    });
    expect(await removeChannelFolder(root, "crew", project)).toMatchObject({
      ok: true,
      value: { folders: [site], about: {} },
    });
    await setChannelAbout(root, "crew", site, "Site.");
    expect(await setChannelAbout(root, "crew", site, null)).toMatchObject({
      ok: true,
      value: { about: {} },
    });
  });

  it("holds up to 20 projects", async () => {
    await createChannel(root, { name: "Crew" }, now);
    for (let i = 0; i < 20; i++) {
      const dir = path.join(tmp, `p${i}`);
      await fs.mkdir(dir);
      expect(await addChannelFolder(root, "crew", dir)).toMatchObject({ ok: true });
    }
    const extra = path.join(tmp, "p20");
    await fs.mkdir(extra);
    expect(await addChannelFolder(root, "crew", extra)).toMatchObject({ ok: false });
  });

  it("knows a channel's folder", () => {
    expect(channelIdOfDir(tmp, playChannelDir(tmp, "crew"))).toBe("crew");
    expect(channelIdOfDir(tmp, path.join(tmp, "play"))).toBeNull();
    expect(channelIdOfDir(tmp, project)).toBeNull();
  });
});
