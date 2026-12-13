// @vitest-environment jsdom
import { cleanup, fireEvent, render, screen } from "@testing-library/react";
import { afterEach, describe, expect, it, vi } from "vitest";

const { openUrl, openProjectPath, readChatImage, openImage } = vi.hoisted(() => ({
  openUrl: vi.fn(),
  openProjectPath: vi.fn(),
  readChatImage: vi.fn(),
  openImage: vi.fn(),
}));
vi.mock("./agent", () => ({ openProjectPath, openUrl, readChatImage, sendPrompt: vi.fn() }));
vi.mock(import("./ImageViewer"), async (original) => ({
  ...(await original()),
  openImage,
}));

import { Markdown } from "./Markdown";
import { displayStreamingMarkdown } from "./streaming-markdown";

afterEach(() => {
  cleanup();
  vi.clearAllMocks();
});

describe("markdown links", () => {
  it("renders a half-streamed link as a link that goes nowhere when clicked", () => {
    render(<Markdown>{displayStreamingMarkdown("see [the loader do")}</Markdown>);
    const link = screen.getByText("the loader do").closest("a");
    expect(link).not.toBeNull();
    // An empty href would reload the whole app window if followed.
    const click = new MouseEvent("click", { bubbles: true, cancelable: true });
    link?.dispatchEvent(click);
    expect(click.defaultPrevented).toBe(true);
    expect(openUrl).not.toHaveBeenCalled();
    expect(openProjectPath).not.toHaveBeenCalled();
  });

  it("still opens a finished external link in the browser", () => {
    render(<Markdown>{"see [docs](https://example.com/loader)"}</Markdown>);
    fireEvent.click(screen.getByText("docs"));
    expect(openUrl).toHaveBeenCalledWith("https://example.com/loader");
  });

  it.each([
    ["file:///tmp/a%20b.ts#L12", "file:///tmp/a%20b.ts#L12"],
    ["file://localhost/tmp/a.ts", "file:///tmp/a.ts"],
    ["file:///C:/project/a.ts", "C:/project/a.ts"],
    ["C:/project/a.ts:12", "C:/project/a.ts:12"],
    ["README.md:12:4", "./README.md:12:4"],
    ["src/widget.ts:30", "src/widget.ts:30"],
  ])("opens %s as a file", (url, path) => {
    render(<Markdown>{`[source](${url})`}</Markdown>);
    fireEvent.click(screen.getByText("source"));
    expect(openProjectPath).toHaveBeenCalledWith(path);
    expect(openUrl).not.toHaveBeenCalled();
  });

  it.each(["javascript:alert(1)", "data:text/html,test", "file://server/share/file"])(
    "does not launch %s",
    (url) => {
      render(<Markdown>{`[bad](${url})`}</Markdown>);
      fireEvent.click(screen.getByText("bad"));
      expect(openProjectPath).not.toHaveBeenCalled();
      expect(openUrl).not.toHaveBeenCalled();
    },
  );

  it("ignores an earlier link that finishes after a second click", async () => {
    let resolve!: (url: string) => void;
    readChatImage
      .mockReturnValueOnce(new Promise((done) => (resolve = done)))
      .mockResolvedValueOnce("new");
    render(<Markdown>{"[first](/a.png) [second](/b.png)"}</Markdown>);
    fireEvent.click(screen.getByText("first"));
    fireEvent.click(screen.getByText("second"));
    await vi.waitFor(() => expect(openImage).toHaveBeenCalledWith("new", expect.any(HTMLElement)));
    resolve("old");
    await Promise.resolve();
    expect(openImage).toHaveBeenCalledOnce();
    expect(openProjectPath).not.toHaveBeenCalled();
  });

  it("opens a linked picture in the app's viewer, not the OS", async () => {
    readChatImage.mockResolvedValue("data:image/png;base64,AAAA");
    render(<Markdown>{"here is [the dog](/p/.gg/generated/dog.png)"}</Markdown>);
    const link = screen.getByText("the dog");
    fireEvent.click(link);
    await vi.waitFor(() => expect(openImage).toHaveBeenCalled());
    expect(openImage).toHaveBeenCalledWith("data:image/png;base64,AAAA", link.closest("a"));
    expect(openProjectPath).not.toHaveBeenCalled();
  });
});
