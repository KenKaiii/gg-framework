import { renderToStaticMarkup } from "react-dom/server";
import { describe, expect, it } from "vitest";
import { CHANGELOG } from "./changelog";
import { formatReleaseDate, releaseText, splitHeadline, WhatsNewWindow } from "./WhatsNewWindow";

describe("releaseText", () => {
  it("renders explicit and known specifics as themed inline highlights", () => {
    const html = renderToStaticMarkup(
      <>{releaseText("Turn on `Autopilot` for GPT-5.6 and save 90 MB.")}</>,
    );

    expect(html).not.toContain("`");
    expect(html.match(/class="whatsnew-highlight"/g)).toHaveLength(3);
    expect(html).toContain(">Autopilot</strong>");
    expect(html).toContain(">GPT-5.6</strong>");
    expect(html).toContain(">90 MB</strong>");
  });

  it("features the latest release before separating the update history", () => {
    const html = renderToStaticMarkup(<WhatsNewWindow />);
    const latestIndex = html.indexOf("whatsnew-section latest");
    const historyIndex = html.indexOf("Previous updates");

    expect(latestIndex).toBeGreaterThan(-1);
    expect(html.match(/whatsnew-section latest/g)).toHaveLength(1);
    expect(html).toContain('class="badge"');
    expect(historyIndex).toBeGreaterThan(latestIndex);
  });

  it("leads the header with the latest version and folds older releases", () => {
    const html = renderToStaticMarkup(<WhatsNewWindow />);
    const latest = CHANGELOG[0]!;

    expect(html).toContain(`Version ${latest.version} · ${formatReleaseDate(latest.date)}`);
    expect(html.match(/<details/g)?.length).toBeGreaterThan(0);
    expect(html).not.toContain("<details open");
    expect(html.indexOf("<details")).toBeGreaterThan(html.indexOf("whatsnew-section latest"));
  });
});

describe("splitHeadline", () => {
  it("splits at the first sentence end", () => {
    expect(splitHeadline("Scrolling works. It stays put! Really.")).toEqual([
      "Scrolling works.",
      "It stays put! Really.",
    ]);
  });

  it("never splits inside backticks or after an abbreviation", () => {
    expect(splitHeadline("Use `v1. now` e.g. this one. Then more.")).toEqual([
      "Use `v1. now` e.g. this one.",
      "Then more.",
    ]);
  });

  it("keeps a one-sentence bullet whole", () => {
    expect(splitHeadline("GPT-5.6 is here.")).toEqual(["GPT-5.6 is here.", ""]);
  });
});
