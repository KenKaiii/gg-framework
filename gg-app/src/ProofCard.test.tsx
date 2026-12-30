// @vitest-environment jsdom
import { afterEach, describe, expect, it, vi } from "vitest";
import { cleanup, fireEvent, render, screen, waitFor } from "@testing-library/react";
import { openProjectPath, proofMediaUrl, type Proof } from "./agent";
import { forgetChoices } from "./remembered-toggle";
import { ProofCard } from "./ProofCard";
import { VideoCard } from "./VideoCard";
import {
  clipLength,
  mergeProofRows,
  proofState,
  upsertProof,
  videosFromDetails,
} from "./proof-items";
import type { Item } from "./transcript-item";

vi.mock("./agent", () => ({
  openProjectPath: vi.fn(),
  proofMediaUrl: vi.fn(async (path: string) => `blob:${path}`),
  saveChatImage: vi.fn(),
}));

afterEach(() => {
  cleanup();
  vi.clearAllMocks();
  forgetChoices();
});

const proof = (over: Partial<Proof> = {}): Proof => ({
  id: "p1",
  title: "Login works",
  stage: "pass",
  target: "web",
  createdAt: "2026-12-08T00:00:00Z",
  updatedAt: "2026-12-08T00:01:00Z",
  cwd: "/proj",
  plan: ["Open login", "Sign in"],
  steps: [
    { title: "Open login", status: "pass", detail: "Form shows", evidence: [0] },
    { title: "Sign in", status: "pass", evidence: [1] },
  ],
  evidence: [
    { kind: "image", path: "/proj/.gg/proof/p1/media/shot.png", mediaType: "image/png" },
    {
      kind: "video",
      path: "/proj/.gg/proof/p1/media/video.mp4",
      mediaType: "video/mp4",
      poster: "/proj/.gg/proof/p1/media/video.jpg",
      durationMs: 12_400,
      width: 1280,
      height: 800,
    },
  ],
  reportPath: "/proj/.gg/proof/p1/report.html",
  ...over,
});

describe("ProofCard", () => {
  it("shows the verdict, steps and evidence, and opens the report", async () => {
    render(<ProofCard proof={proof({ summary: "Signed in." })} />);
    expect(screen.getByRole("group", { name: "Proof: Login works, Passed" })).toBeTruthy();
    const toggle = screen.getByRole("button", { name: /Passed.*2 captures/ });
    expect(toggle.getAttribute("aria-expanded")).toBe("false");
    expect(screen.queryByText("Form shows")).toBeNull();
    expect(proofMediaUrl).not.toHaveBeenCalled();
    expect(screen.getByRole("button", { name: "Open report" })).toBeTruthy();
    fireEvent.click(toggle);
    expect(toggle.getAttribute("aria-expanded")).toBe("true");
    expect(screen.getByText("Signed in.")).toBeTruthy();
    expect(screen.getByText("Form shows")).toBeTruthy();
    expect(screen.getByText(/2\/2 steps · 2 captures/)).toBeTruthy();
    expect(await screen.findByRole("button", { name: "Open shot.png" })).toBeTruthy();
    expect(screen.getByRole("button", { name: "Play video.mp4, 0:12" })).toBeTruthy();
    fireEvent.click(screen.getByRole("button", { name: "Open report" }));
    expect(openProjectPath).toHaveBeenCalledWith("/proj/.gg/proof/p1/report.html");
  });

  it("keeps live and partial checks visible and folds the steps only on pass", () => {
    const { rerender } = render(<ProofCard proof={proof({ stage: "running", evidence: [] })} />);
    expect(screen.getByText("Form shows")).toBeTruthy();
    rerender(<ProofCard proof={proof({ stage: "partial", evidence: [] })} />);
    expect(screen.getByText("Form shows")).toBeTruthy();
    rerender(<ProofCard proof={proof()} />);
    expect(screen.queryByText("Form shows")).toBeNull();
    expect(screen.getByText("Login works")).toBeTruthy();
  });

  it("says how many steps failed", () => {
    render(
      <ProofCard
        proof={proof({
          stage: "fail",
          steps: [
            { title: "Open login", status: "pass" },
            { title: "Sign in", status: "fail", detail: "500 from /login" },
          ],
          evidence: [],
        })}
      />,
    );
    expect(screen.getByText(/1 of 2 failed/)).toBeTruthy();
    expect(screen.getByText(", failed")).toBeTruthy();
  });
});

describe("VideoCard", () => {
  it("retries a failed media read and plays the clip without muting its sound", async () => {
    vi.mocked(proofMediaUrl).mockRejectedValueOnce(new Error("busy"));
    const video = { ...proof().evidence[1]!, poster: undefined };
    const { container } = render(<VideoCard video={video} />);
    const play = () => fireEvent.click(screen.getByRole("button", { name: /Play video/ }));
    play();
    expect(await screen.findByText(/Couldn't load/)).toBeTruthy();
    play();
    await waitFor(() => expect(container.querySelector("video")?.muted).toBe(false));
    expect(screen.queryByText(/Couldn't load/)).toBeNull();
  });

  it("holds the clip's shape, then loads and plays it on click", async () => {
    const { container } = render(<VideoCard video={proof().evidence[1]!} />);
    const fig = container.querySelector("figure")!;
    expect(fig.style.getPropertyValue("--vw")).toBe("1280");
    expect(fig.hasAttribute("data-sized")).toBe(true);
    fireEvent.click(screen.getByRole("button", { name: /Play video\.mp4/ }));
    await waitFor(() => expect(container.querySelector("video")).toBeTruthy());
    expect(proofMediaUrl).toHaveBeenCalledWith("/proj/.gg/proof/p1/media/video.mp4", "video/mp4");
    expect(container.querySelector("video")!.getAttribute("src")).toBe(
      "blob:/proj/.gg/proof/p1/media/video.mp4",
    );
  });
});

describe("proof items", () => {
  it("keeps one card per Proof, updated in place", () => {
    const a = upsertProof([], proof({ stage: "plan" }));
    const b = upsertProof(a, proof({ stage: "pass" }));
    expect(b).toHaveLength(1);
    expect(b[0]!.id).toBe(a[0]!.id);
    expect((b[0] as Extract<Item, { kind: "proof" }>).proof.stage).toBe("pass");
    const restored = mergeProofRows([
      { kind: "proof", id: 1, proof: proof({ stage: "plan" }) },
      { kind: "info", id: 2, text: "x" } as Item,
      { kind: "proof", id: 3, proof: proof({ stage: "fail" }) },
    ]);
    expect(restored.map((r) => r.id)).toEqual([1, 2]);
    expect((restored[0] as Extract<Item, { kind: "proof" }>).proof.stage).toBe("fail");
  });

  it("words states and clip lengths", () => {
    expect(proofState(proof({ stage: "plan" }))).toEqual({ word: "Planned", detail: "2 checks" });
    expect(clipLength(65_000)).toBe("1:05");
    expect(clipLength(undefined)).toBeNull();
    expect(
      videosFromDetails({ videos: [{ path: "/a.mp4", mediaType: "video/mp4" }, { bad: 1 }] }),
    ).toEqual([{ kind: "video", path: "/a.mp4", mediaType: "video/mp4" }]);
  });
});
