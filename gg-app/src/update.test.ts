// @vitest-environment jsdom
import { act, renderHook, waitFor } from "@testing-library/react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import type * as UpdateInstall from "./update-install";

const check = vi.fn();
const relaunch = vi.fn(async () => {});
const getVersion = vi.fn(async () => "0.128.0");
vi.mock("@tauri-apps/plugin-updater", () => ({ check: () => check() }));
vi.mock("@tauri-apps/plugin-process", () => ({ relaunch: () => relaunch() }));
vi.mock("@tauri-apps/api/app", () => ({ getVersion: () => getVersion() }));
vi.mock("@tauri-apps/plugin-log", () => ({ error: vi.fn(), info: vi.fn() }));
vi.mock("./sounds", () => ({ playSound: vi.fn() }));
vi.mock("./update-install", async (importOriginal) => ({
  ...(await importOriginal<typeof UpdateInstall>()),
  installUpdate: async (
    u: { downloadAndInstall: () => Promise<void> },
    onEvent: (e: { event: "Finished" }) => void,
  ) => {
    onEvent({ event: "Finished" });
    await u.downloadAndInstall();
  },
}));

const { useAppUpdate } = await import("./update");

const pending = { available: true, version: "0.133.0", downloadAndInstall: vi.fn(async () => {}) };

describe("useAppUpdate after an install relaunches", () => {
  beforeEach(() => {
    localStorage.clear();
    check.mockResolvedValue(pending);
  });
  afterEach(() => vi.clearAllMocks());

  it("says the update failed when the app came back on the old version", async () => {
    const first = renderHook(() => useAppUpdate());
    await waitFor(() => expect(first.result.current.phase).toBe("available"));
    await act(() => first.result.current.install());
    expect(relaunch).toHaveBeenCalledOnce();
    first.unmount();

    // The relaunched app is still 0.128.0: the install never landed.
    const second = renderHook(() => useAppUpdate());
    await waitFor(() => expect(second.result.current.phase).toBe("error"));
    await waitFor(() => expect(check).toHaveBeenCalledTimes(2));
    expect(second.result.current.phase).toBe("error");
    expect(second.result.current.version).toBe("0.133.0");
    expect(second.result.current.error).toContain("didn't install");
  });

  it("stays quiet when the relaunch landed on the new version", async () => {
    const first = renderHook(() => useAppUpdate());
    await waitFor(() => expect(first.result.current.phase).toBe("available"));
    await act(() => first.result.current.install());
    first.unmount();

    getVersion.mockResolvedValueOnce("0.133.0");
    check.mockResolvedValue(null);
    const second = renderHook(() => useAppUpdate());
    await waitFor(() => expect(check).toHaveBeenCalledTimes(2));
    await waitFor(() => expect(second.result.current.phase).toBe("idle"));
    expect(second.result.current.version).toBeNull();
  });
});

describe("useAppUpdate when antivirus blocks the install", () => {
  beforeEach(() => localStorage.clear());
  afterEach(() => vi.clearAllMocks());

  const blocked = () =>
    vi.fn(async () => {
      throw new Error("failed to run installer: Access is denied. (os error 5)");
    });

  it("retries once with a fresh download and relaunches when that works", async () => {
    const first = { ...pending, downloadAndInstall: blocked() };
    const second = { ...pending, downloadAndInstall: vi.fn(async () => {}) };
    check.mockResolvedValueOnce(first).mockResolvedValue(second);
    const hook = renderHook(() => useAppUpdate());
    await waitFor(() => expect(hook.result.current.phase).toBe("available"));
    await act(() => hook.result.current.install());
    expect(first.downloadAndInstall).toHaveBeenCalledOnce();
    expect(second.downloadAndInstall).toHaveBeenCalledOnce();
    expect(relaunch).toHaveBeenCalledOnce();
  });

  it("says antivirus may be the cause when the retry is blocked too", async () => {
    const stuck = { ...pending, downloadAndInstall: blocked() };
    check.mockResolvedValue(stuck);
    const hook = renderHook(() => useAppUpdate());
    await waitFor(() => expect(hook.result.current.phase).toBe("available"));
    await act(() => hook.result.current.install());
    expect(stuck.downloadAndInstall).toHaveBeenCalledTimes(2);
    expect(relaunch).not.toHaveBeenCalled();
    expect(hook.result.current.phase).toBe("error");
    expect(hook.result.current.error).toContain("antivirus");
  });

  it("shows any other failure as it is, without retrying", async () => {
    const broken = {
      ...pending,
      downloadAndInstall: vi.fn(async () => {
        throw new Error("signature verification failed");
      }),
    };
    check.mockResolvedValue(broken);
    const hook = renderHook(() => useAppUpdate());
    await waitFor(() => expect(hook.result.current.phase).toBe("available"));
    await act(() => hook.result.current.install());
    expect(broken.downloadAndInstall).toHaveBeenCalledOnce();
    expect(hook.result.current.error).toBe("signature verification failed");
  });
});
