// @vitest-environment jsdom
import { cleanup, fireEvent, render, screen } from "@testing-library/react";
import { afterEach, describe, expect, it, vi } from "vitest";

vi.mock("@tauri-apps/api/core", () => ({ invoke: vi.fn() }));
vi.mock("@tauri-apps/plugin-log", () => ({ error: vi.fn(), info: vi.fn() }));
vi.mock("@tauri-apps/api/webviewWindow", () => ({
  getCurrentWebviewWindow: () => ({
    label: "main",
    listen: vi.fn(() => Promise.resolve(() => {})),
  }),
}));
vi.mock("@tauri-apps/api/window", () => ({
  getCurrentWindow: () => ({ label: "main", listen: vi.fn(() => Promise.resolve(() => {})) }),
}));

import {
  applyPageStyles,
  CodePreview,
  HTML_PREVIEW_POLICY,
  HtmlPreviewFrame,
  htmlPreviewDocument,
} from "./CodePreview";
import { Markdown } from "./Markdown";
import { PlaySkinContext } from "./play-skin";

afterEach(cleanup);

const SOURCE = '<h1>Hi</h1><script>alert(1)</script><img src="https://x.test/a.png">';

function htmlCard(): React.ReactElement {
  return (
    <CodePreview
      kind="html"
      language="html"
      title="HTML preview"
      preview={(fill) => <HtmlPreviewFrame source={SOURCE} fill={fill} />}
    >
      <code className="language-html">{SOURCE}</code>
    </CodePreview>
  );
}

describe("CodePreview", () => {
  it("runs no scripts and fetches nothing: sandboxed, with a closed CSP", () => {
    render(htmlCard());
    const frame = screen.getByTitle("HTML preview") as HTMLIFrameElement;
    expect(frame.getAttribute("sandbox")).toBe("allow-same-origin");
    expect(frame.getAttribute("sandbox")).not.toContain("allow-scripts");
    expect(frame.getAttribute("referrerpolicy")).toBe("no-referrer");
    const doc = frame.getAttribute("srcdoc") ?? "";
    expect(doc).toContain(
      `<meta http-equiv="Content-Security-Policy" content="${HTML_PREVIEW_POLICY}">`,
    );
    // The policy comes before the reply's HTML, so it governs all of it.
    expect(doc.indexOf("Content-Security-Policy")).toBeLessThan(doc.indexOf("<h1>Hi</h1>"));
    expect(HTML_PREVIEW_POLICY).toContain("default-src 'none'");
    expect(HTML_PREVIEW_POLICY).not.toMatch(/script-src|connect-src|https?:/);
    expect(frame.getAttribute("src")).toBeNull();
  });

  it("keeps the HTML view switch and icon actions below both views", () => {
    render(htmlCard());
    const card = screen.getByRole("region", { name: "HTML code" });
    const foot = card.lastElementChild!;
    expect(card.querySelector(".code-lang")).toBeNull();
    expect(card.firstElementChild?.contains(screen.getByTitle("HTML preview"))).toBe(true);
    expect(foot.contains(screen.getByRole("tab", { name: "Preview" }))).toBe(true);
    const copy = screen.getByRole("button", { name: "Copy code" });
    expect(foot.contains(copy)).toBe(true);
    expect(copy.textContent).toBe("");
    expect(foot.contains(screen.getByRole("button", { name: "Expand preview" }))).toBe(true);
    fireEvent.click(screen.getByRole("tab", { name: "Code" }));
    expect(card.lastElementChild).toBe(foot);
    expect(foot.contains(screen.getByRole("button", { name: "Wrap lines" }))).toBe(true);
  });

  it("switches to the code, and expands to a large view", () => {
    const { container } = render(htmlCard());
    expect(screen.queryByRole("button", { name: "Wrap lines" })).toBeNull();
    fireEvent.click(screen.getByRole("tab", { name: "Code" }));
    expect(container.querySelector(".code-block pre")?.textContent).toBe(SOURCE);
    expect(screen.getByRole("button", { name: "Wrap lines" })).toBeTruthy();
    expect(screen.queryByTitle("HTML preview")).toBeNull();
    fireEvent.click(screen.getByRole("button", { name: "Expand preview" }));
    const dialog = screen.getByRole("dialog", { name: "HTML preview" });
    expect(dialog.querySelector("iframe")?.getAttribute("sandbox")).toBe("allow-same-origin");
  });

  it("sizes the frame to its page once loaded", () => {
    render(htmlCard());
    const frame = screen.getByTitle("HTML preview") as HTMLIFrameElement;
    const root = frame.contentDocument?.documentElement;
    expect(root).toBeTruthy();
    vi.spyOn(root!, "getBoundingClientRect").mockReturnValue({ height: 287.4 } as DOMRect);
    fireEvent.load(frame);
    expect(frame.style.getPropertyValue("--code-preview-height")).toBe("288px");
  });

  it("measures responsive artwork without a temporary scrollbar and restores scrolling", () => {
    render(<HtmlPreviewFrame source="<svg />" />);
    const frame = screen.getByTitle("HTML preview") as HTMLIFrameElement;
    const root = frame.contentDocument!.documentElement;
    root.style.overflowY = "auto";
    const width = frame.contentWindow!.innerWidth;
    vi.spyOn(root, "getBoundingClientRect").mockImplementation(() =>
      root.style.overflowY === "hidden"
        ? new DOMRect(0, 0, width, 288)
        : new DOMRect(0, 0, width - 8, 285),
    );
    fireEvent.load(frame);
    expect(frame.style.getPropertyValue("--code-preview-height")).toBe("288px");
    expect(root.style.overflowY).toBe("auto");
  });

  it("opens again at the height it measured, without growing from 160px", () => {
    const source = "<p>remembered</p>";
    const first = render(<HtmlPreviewFrame source={source} />);
    const frame = screen.getByTitle("HTML preview") as HTMLIFrameElement;
    vi.spyOn(frame.contentDocument!.documentElement, "getBoundingClientRect").mockReturnValue({
      height: 300,
    } as DOMRect);
    fireEvent.load(frame);
    first.unmount();
    render(<HtmlPreviewFrame source={source} />);
    const again = screen.getByTitle("HTML preview") as HTMLIFrameElement;
    expect(again.style.getPropertyValue("--code-preview-height")).toBe("300px");
  });

  it("applies the page's styles through CSSOM, which the app's inherited policy can't block", () => {
    const host = document.createElement("iframe");
    document.body.append(host);
    const page = host.contentDocument!;
    // jsdom has no adoptedStyleSheets; WebKit and Chromium do.
    Object.defineProperty(page, "adoptedStyleSheets", { value: [], writable: true });
    page.body.innerHTML =
      '<style media="print">p{color:red}</style><style>.c{padding:4px}</style><p class="c" style="color: blue">x</p>';
    applyPageStyles(page);
    expect(page.querySelectorAll("style")).toHaveLength(0);
    const sheets = page.adoptedStyleSheets;
    expect(sheets.map((s) => s.cssRules[0]?.cssText)).toEqual([
      "p { color: red; }",
      ".c { padding: 4px; }",
    ]);
    expect(sheets[0]!.media.mediaText).toBe("print");
    expect(page.querySelector("p")!.style.color).toBe("blue");
    host.remove();
  });

  it("wraps the reply's HTML in a full document", () => {
    expect(htmlPreviewDocument("<p>x</p>")).toMatch(
      /^<!doctype html>.*<body><p>x<\/p><\/body><\/html>$/,
    );
  });
});

describe("html fences in Markdown", () => {
  const md = "```html\n<p>Hello</p>\n```";

  it("preview in Play", () => {
    render(
      <PlaySkinContext.Provider
        value={{
          tint: "sky",
          agent: {
            name: "Lead",
            critter: { body: "wide", ears: "cat", eyes: "normal", tint: "grey" },
          },
          faces: {},
          channel: false,
        }}
      >
        <Markdown>{md}</Markdown>
      </PlaySkinContext.Provider>,
    );
    expect(screen.getByTitle("HTML preview")).toBeTruthy();
  });

  it("preview in every chat, not only Play", () => {
    render(<Markdown>{md}</Markdown>);
    expect(screen.getByTitle("HTML preview")).toBeTruthy();
  });

  it("stay code while the fence is still open", () => {
    const { container } = render(<Markdown>{"```html\n<p>Hello</p>"}</Markdown>);
    expect(screen.queryByTitle("HTML preview")).toBeNull();
    expect(container.querySelector(".code-block pre")?.textContent).toContain("<p>Hello</p>");
  });
});
