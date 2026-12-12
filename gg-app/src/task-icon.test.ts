import { describe, expect, it } from "vitest";
import { taskIconFile } from "./task-icon";

describe("taskIconFile", () => {
  it("names the tool a command runs", () => {
    expect(taskIconFile("npm run dev")).toBe(".npmrc");
    expect(taskIconFile("pnpm exec vite --port 3000")).toBe("pnpm-lock.yaml");
    expect(taskIconFile("python3 -m http.server 8000")).toBe("x.py");
    expect(taskIconFile("cargo test --workspace")).toBe("x.rs");
    expect(taskIconFile("node_modules/.bin/vite")).toBe("vite.config.ts");
  });

  it("looks past the folder change, variables and sudo in front of it", () => {
    expect(taskIconFile("cd gg-app && pnpm dev")).toBe("pnpm-lock.yaml");
    expect(taskIconFile("PORT=3000 NODE_ENV=dev npm start")).toBe(".npmrc");
    expect(taskIconFile("sudo docker compose up")).toBe("Dockerfile");
    expect(taskIconFile("export A=1; sleep 2; bun run watch")).toBe("bun.lock");
  });

  it("takes a script's own type when it is run by path", () => {
    expect(taskIconFile("./scripts/watch.sh --fast")).toBe("watch.sh");
    expect(taskIconFile("tools/Serve.PY")).toBe("serve.py");
  });

  it("has nothing for a tool it doesn't know, or an object's built-in names", () => {
    expect(taskIconFile("tail -f server.log")).toBeNull();
    expect(taskIconFile("constructor")).toBeNull();
    expect(taskIconFile("cd somewhere")).toBeNull();
    expect(taskIconFile("")).toBeNull();
  });
});
