import { execFile } from "node:child_process";
import os from "node:os";
import path from "node:path";
import { promisify } from "node:util";

function stableVersion(value: unknown): string | null {
  return typeof value === "string"
    ? (/^v?(\d{1,8}\.\d{1,8}\.\d{1,8})$/.exec(value)?.[1] ?? null)
    : null;
}

async function readClient() {
  const cwd = os.homedir();
  const paths = process.env.PATH?.split(path.delimiter).filter((p) => path.isAbsolute(p));
  const { stdout, stderr } = await promisify(execFile)("ollama", ["--version"], {
    cwd,
    windowsHide: true,
    timeout: 2500,
    killSignal: "SIGKILL",
    maxBuffer: 16384,
    // Avoid contacting a configured remote server just to read the client version.
    env: {
      PATH: paths?.join(path.delimiter),
      HOME: cwd,
      USERPROFILE: cwd,
      SystemRoot: process.env.SystemRoot,
      OLLAMA_HOST: "127.0.0.1:1",
    },
  });
  return `${stdout}\n${stderr}`;
}

export async function probeOllama(read = readClient) {
  try {
    const text = await read();
    const client = /^(?:Warning: )?client version is (.+)$/im.exec(text);
    const version = stableVersion((client ?? /^ollama version is (.+)$/im.exec(text))?.[1]?.trim());
    return { installed: version, probeFailed: !version };
  } catch (error) {
    return { installed: null, probeFailed: (error as NodeJS.ErrnoException)?.code !== "ENOENT" };
  }
}

export async function latestOllama(request = fetch): Promise<string | null> {
  try {
    const response = await request("https://api.github.com/repos/ollama/ollama/releases/latest", {
      signal: AbortSignal.timeout(4000),
      redirect: "error",
      headers: { Accept: "application/vnd.github+json" },
    });
    if (!response.ok) return null;
    const release = (await response.json()) as {
      draft?: boolean;
      prerelease?: boolean;
      tag_name?: unknown;
    };
    return release.draft || release.prerelease ? null : stableVersion(release.tag_name);
  } catch {
    return null;
  }
}

export function ollamaUpdate(installed: string | null, latest: string | null) {
  if (!installed || !latest) return null;
  return latest.localeCompare(installed, "en", { numeric: true }) > 0 ? latest : null;
}
