import type http from "node:http";
import { Readable } from "node:stream";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { beforeEach, describe, expect, it, vi } from "vitest";
import type { SessionRouteContext } from "./route-context.js";

const discoverProjects = vi.fn(async (_options: Record<string, unknown>) => []);
vi.mock("@kenkaiiii/gg-engine/internal/core/project-discovery.js", () => ({
  discoverProjects: (options: Record<string, unknown>) => discoverProjects(options),
}));
vi.mock("./app-settings.js", async (importOriginal) => ({
  ...(await importOriginal<Record<string, unknown>>()),
  loadAppSettings: vi.fn(async () => ({
    projectsRoot: "/home/u/gg-projects",
    projectRoots: ["/home/u/elsewhere"],
    hiddenProjects: ["/home/u/gg-projects/old"],
  })),
}));

const { handleWorkspaceRoutes, playSessionPaths, sniffImageType, tempRoots } =
  await import("./workspace-routes.js");

function get(url: string, agentDir: string): Promise<{ status: number; body: unknown }> {
  return new Promise((resolve) => {
    let status = 0;
    const res = {
      headersSent: false,
      writeHead(code: number) {
        status = code;
        return this;
      },
      end(payload: string) {
        resolve({ status, body: JSON.parse(payload) as unknown });
      },
    };
    const ctx = { paths: { agentDir } } as unknown as SessionRouteContext;
    handleWorkspaceRoutes(
      ctx,
      {} as http.IncomingMessage,
      res as unknown as http.ServerResponse,
      url,
      "GET",
    );
  });
}

describe("GET /projects", () => {
  beforeEach(() => discoverProjects.mockClear());

  it("never lists Goal workspaces under Choose a project", async () => {
    const reply = await get("/projects", "/home/u/.gg");
    expect(reply.status).toBe(200);
    expect(discoverProjects).toHaveBeenCalledOnce();
    // Goal folders live under ~/.gg/goals; their sessions look like projects'.
    // Built with the platform's separators (backslashes on Windows).
    expect(discoverProjects.mock.calls[0]?.[0]).toMatchObject({
      projectsRoot: "/home/u/gg-projects",
      excludeRoots: [
        path.join("/home/u/.gg", "goals"),
        // Play's Lead and channel folders aren't projects.
        path.join("/home/u/.gg", "play"),
        path.join("/home/u/.gg", "worktrees"),
        // Chat's and Motion's folders have their own lists (regression: GG Chat as a project).
        path.join("/home/u/gg-projects", "GG Chat"),
        path.join("/home/u/gg-projects", "GG Motion"),
        ...tempRoots(),
      ],
    });
  });

  // Regression: hundreds of benchmark scratch dirs were listed as projects, so
  // removing one only brought up the next look-alike.
  it("never lists folders in the OS temp folder as projects", async () => {
    await get("/projects", "/home/u/.gg");
    const roots = (discoverProjects.mock.calls[0]?.[0] as { excludeRoots: string[] }).excludeRoots;
    expect(roots).toContain(path.resolve(os.tmpdir()));
    expect(roots).toContain(path.resolve(fs.realpathSync(os.tmpdir())));
  });
});

describe("Play's conversations", () => {
  it("collects every channel's coder sessions, so Code's lists skip them", async () => {
    const agentDir = fs.mkdtempSync(path.join(os.tmpdir(), "gg-play-hidden-"));
    try {
      const root = path.join(agentDir, "play");
      fs.mkdirSync(root, { recursive: true });
      fs.writeFileSync(
        path.join(root, "channels.json"),
        JSON.stringify({
          schemaVersion: 1,
          channels: [
            {
              id: "crew",
              name: "Crew",
              folders: ["/work/app", "/work/site"],
              coders: { "/work/app": "/s/app.jsonl", "/work/site": "/s/site.jsonl" },
              createdAt: "x",
            },
          ],
        }),
      );
      expect([...(await playSessionPaths(agentDir))]).toEqual([
        path.resolve("/s/app.jsonl"),
        path.resolve("/s/site.jsonl"),
      ]);
    } finally {
      fs.rmSync(agentDir, { recursive: true, force: true });
    }
  });
});

describe("POST /workspace/add-dir", () => {
  function post(
    ctx: SessionRouteContext,
    body: unknown,
    url = "/workspace/add-dir",
  ): Promise<{ status: number; body: Record<string, unknown> }> {
    return new Promise((resolve) => {
      let status = 0;
      const res = {
        headersSent: false,
        writeHead(code: number) {
          status = code;
          return this;
        },
        end(payload: string) {
          resolve({ status, body: JSON.parse(payload) as Record<string, unknown> });
        },
      };
      const req = Readable.from([
        Buffer.from(JSON.stringify(body)),
      ]) as unknown as http.IncomingMessage;
      handleWorkspaceRoutes(ctx, req, res as unknown as http.ServerResponse, url, "POST");
    });
  }

  type AddResult = { ok: true; root: string } | { ok: false; error: string };
  function ctxFor(
    mode: string,
    addDirectory = vi.fn(async (_dir: string): Promise<AddResult> => ({
      ok: true,
      root: "/w/sdk",
    })),
  ) {
    const broadcast = vi.fn();
    const ctx = {
      mode,
      session: { addDirectory, getAdditionalRoots: () => ["/w/sdk"] },
      broadcast,
      footerExtras: () => ({ additionalRoots: ["/w/sdk"] }),
    } as unknown as SessionRouteContext;
    return { ctx, addDirectory, broadcast };
  }

  it("adds the folder in Code and Chat windows and refreshes the header", async () => {
    for (const mode of ["code", "chat"]) {
      const { ctx, addDirectory, broadcast } = ctxFor(mode);
      const reply = await post(ctx, { path: "/w/sdk" });
      expect(reply).toEqual({ status: 200, body: { root: "/w/sdk", additionalRoots: ["/w/sdk"] } });
      expect(addDirectory).toHaveBeenCalledWith("/w/sdk");
      expect(broadcast).toHaveBeenCalledWith("extras", { additionalRoots: ["/w/sdk"] });
    }
  });

  it("passes on why a folder can't be added", async () => {
    const { ctx, broadcast } = ctxFor(
      "code",
      vi.fn(async (): Promise<AddResult> => ({ ok: false, error: "Already in the workspace: /w" })),
    );
    expect(await post(ctx, { path: "/w" })).toEqual({
      status: 400,
      body: { error: "Already in the workspace: /w" },
    });
    expect(broadcast).not.toHaveBeenCalled();
  });

  it("refuses Motion windows and a missing path", async () => {
    const { ctx, addDirectory } = ctxFor("motion");
    expect((await post(ctx, { path: "/w/sdk" })).status).toBe(403);
    expect((await post(ctxFor("code").ctx, {})).status).toBe(400);
    expect(addDirectory).not.toHaveBeenCalled();
  });

  it("removes an added folder and refreshes the header", async () => {
    const removeDirectory = vi.fn(async (): Promise<AddResult> => ({ ok: true, root: "/w/sdk" }));
    const broadcast = vi.fn();
    const ctx = {
      mode: "chat",
      session: { removeDirectory, getAdditionalRoots: () => [] },
      broadcast,
      footerExtras: () => ({ additionalRoots: [] }),
    } as unknown as SessionRouteContext;
    const reply = await post(ctx, { path: "/w/sdk" }, "/workspace/remove-dir");
    expect(reply).toEqual({ status: 200, body: { root: "/w/sdk", additionalRoots: [] } });
    expect(removeDirectory).toHaveBeenCalledWith("/w/sdk");
    expect(broadcast).toHaveBeenCalledWith("extras", { additionalRoots: [] });
  });
});

describe("GET /image", () => {
  type ImageReply = { mediaType: string; data: string; error?: string };
  function getImage(cwd: string, url: string): Promise<{ status: number; body: ImageReply }> {
    return new Promise((resolve) => {
      let status = 0;
      const res = {
        headersSent: false,
        writeHead(code: number) {
          status = code;
          return this;
        },
        end(payload: string) {
          resolve({ status, body: JSON.parse(payload) as ImageReply });
        },
      };
      const ctx = { cwd, host: "127.0.0.1" } as unknown as SessionRouteContext;
      handleWorkspaceRoutes(
        ctx,
        {} as http.IncomingMessage,
        res as unknown as http.ServerResponse,
        url,
        "GET",
      );
    });
  }

  async function png(width: number, height: number): Promise<Buffer> {
    const sharp = (await import("sharp")).default;
    return sharp({
      create: { width, height, channels: 3, background: { r: 200, g: 40, b: 40 } },
    })
      .png()
      .toBuffer();
  }

  it("sends a reply's image, resolved against the session folder", async () => {
    const cwd = fs.mkdtempSync(path.join(os.tmpdir(), "gg-image-"));
    try {
      fs.mkdirSync(path.join(cwd, "out"));
      fs.writeFileSync(path.join(cwd, "out", "shot.png"), await png(40, 20));
      for (const p of ["out/shot.png", "out/shot.png:12", path.join(cwd, "out", "shot.png")]) {
        const reply = await getImage(cwd, `/image?path=${encodeURIComponent(p)}`);
        expect(reply.status, p).toBe(200);
        expect(reply.body.mediaType).toBe("image/png");
        expect(Buffer.from(reply.body.data, "base64").subarray(0, 4).toString("latin1")).toBe(
          "\x89PNG",
        );
      }
    } finally {
      fs.rmSync(cwd, { recursive: true, force: true });
    }
  });

  it("downscales a large image before it goes to the phone", async () => {
    const cwd = fs.mkdtempSync(path.join(os.tmpdir(), "gg-image-"));
    try {
      fs.writeFileSync(path.join(cwd, "wide.png"), await png(3200, 400));
      const reply = await getImage(cwd, "/image?path=wide.png");
      expect(reply.status).toBe(200);
      const sharp = (await import("sharp")).default;
      const meta = await sharp(Buffer.from(reply.body.data, "base64")).metadata();
      expect(meta.width).toBeLessThanOrEqual(1568);
    } finally {
      fs.rmSync(cwd, { recursive: true, force: true });
    }
  });

  it("refuses what isn't a local raster image", async () => {
    const cwd = fs.mkdtempSync(path.join(os.tmpdir(), "gg-image-"));
    try {
      fs.writeFileSync(path.join(cwd, "fake.png"), "<svg xmlns='http://www.w3.org/2000/svg'/>");
      expect((await getImage(cwd, "/image?path=fake.png")).status).toBe(415);
      expect((await getImage(cwd, "/image?path=missing.png")).status).toBe(404);
      expect((await getImage(cwd, "/image?path=.")).status).toBe(400);
      expect((await getImage(cwd, "/image")).status).toBe(400);
      const web = encodeURIComponent("https://example.com/a.png");
      expect((await getImage(cwd, `/image?path=${web}`)).status).toBe(400);
    } finally {
      fs.rmSync(cwd, { recursive: true, force: true });
    }
  });

  it("knows image types by their bytes", () => {
    expect(sniffImageType(Buffer.from("GIF89a...."))).toBe("image/gif");
    expect(sniffImageType(Buffer.from([0xff, 0xd8, 0xff, 0xe0]))).toBe("image/jpeg");
    expect(sniffImageType(Buffer.from("RIFF\0\0\0\0WEBPVP8 "))).toBe("image/webp");
    expect(sniffImageType(Buffer.from("BM\0\0"))).toBe("image/bmp");
    expect(sniffImageType(Buffer.from("<svg"))).toBeNull();
  });
});
