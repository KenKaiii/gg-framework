import fs from "node:fs/promises";
import os from "node:os";
import path from "node:path";
import { afterEach, beforeEach, describe, expect, it } from "vitest";
import { configureAppDataDir } from "@kenkaiiii/gg-core";
import { isKnowledgeOff, projectKey, setKnowledgeOff } from "./knowledge-switch.js";

let dataDir: string;

beforeEach(async () => {
  dataDir = await fs.mkdtemp(path.join(os.tmpdir(), "knowledge-switch-"));
  configureAppDataDir(dataDir);
});

afterEach(async () => {
  configureAppDataDir(undefined);
  await fs.rm(dataDir, { recursive: true, force: true });
});

describe("knowledge switch", () => {
  it("is on by default and turns off and on per project", async () => {
    const project = path.join(dataDir, "a");
    const other = path.join(dataDir, "b");
    expect(await isKnowledgeOff(project)).toBe(false);

    await setKnowledgeOff(project, true);
    expect(await isKnowledgeOff(project)).toBe(true);
    expect(await isKnowledgeOff(path.join(project, "."))).toBe(true);
    expect(await isKnowledgeOff(other)).toBe(false);

    await setKnowledgeOff(project, false);
    expect(await isKnowledgeOff(project)).toBe(false);
  });

  it("is idempotent", async () => {
    const project = path.join(dataDir, "a");
    await setKnowledgeOff(project, true);
    await setKnowledgeOff(project, true);
    const saved = JSON.parse(await fs.readFile(path.join(dataDir, "knowledge-off.json"), "utf-8"));
    expect(saved.projects).toEqual([projectKey(project)]);
    expect(await isKnowledgeOff(project)).toBe(true);
    await setKnowledgeOff(project, false);
    await setKnowledgeOff(project, false);
    expect(await isKnowledgeOff(project)).toBe(false);
  });

  it("matches projects case-insensitively on Windows only", async () => {
    const real = Object.getOwnPropertyDescriptor(process, "platform")!;
    const project = path.join(dataDir, "MixedCase");
    try {
      Object.defineProperty(process, "platform", { ...real, value: "win32" });
      expect(projectKey(project)).toBe(path.resolve(project).toLowerCase());
      await setKnowledgeOff(project, true);
      expect(await isKnowledgeOff(project.toUpperCase())).toBe(true);
      await setKnowledgeOff(project, false);

      Object.defineProperty(process, "platform", { ...real, value: "linux" });
      expect(projectKey(project)).toBe(path.resolve(project));
      await setKnowledgeOff(project, true);
      expect(await isKnowledgeOff(project.toUpperCase())).toBe(false);
    } finally {
      Object.defineProperty(process, "platform", real);
    }
  });

  it("reads a corrupt file as on and recovers on the next write", async () => {
    const project = path.join(dataDir, "a");
    await fs.writeFile(path.join(dataDir, "knowledge-off.json"), "{not json");
    expect(await isKnowledgeOff(project)).toBe(false);
    await setKnowledgeOff(project, true);
    expect(await isKnowledgeOff(project)).toBe(true);
  });
});
