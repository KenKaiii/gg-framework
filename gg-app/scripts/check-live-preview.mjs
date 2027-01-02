// Live preview end to end in Chromium: the real page proxy, frame server and
// built overlay (ggcoder's dist + dist-live-preview) in front of a stub dev
// server, with a stand-in for the preview's agent session (no provider calls).
// Covers pick, hover, scroll, minimise, a modal dialog, a hot update, sending,
// reload replay, and a page script trying to reach the agent.
// Run after `pnpm build`: pnpm --filter gg-app exec node scripts/check-live-preview.mjs
// (Playwright's Chromium: `npx playwright install chromium`, or point GG_CHROMIUM at one.)
import assert from "node:assert/strict";
import http from "node:http";
import { tmpdir } from "node:os";
import path from "node:path";
import { fileURLToPath, pathToFileURL } from "node:url";
import { chromium } from "playwright";
import { build } from "vite";

const root = fileURLToPath(new URL("../", import.meta.url));
const managerJs = path.resolve(
  root,
  "../packages/ggcoder/dist/app-sidecar/live-preview/manager.js",
);
const { createLivePreviewManager } = await import(pathToFileURL(managerJs).href).catch(() => {
  throw new Error(`${managerJs} missing: run pnpm build first`);
});
await build({ configFile: path.join(root, "vite.live-preview.config.ts"), logLevel: "warn" });

// ── Stub dev server: a CSP that would block the overlay, a modal dialog, a fake hot update ──
const PAGE = `<!doctype html><html><head>
<meta http-equiv="Content-Security-Policy" content="script-src 'self'">
<meta charset="utf-8"><title>Stub app</title>
<style>body{font:16px system-ui;margin:0;padding:40px;min-height:2400px;background:#f6f4ef;color:#222}h1{color:#333}</style>
</head><body>
<ul id="list"><li>Latte</li><li>Mocha</li></ul>
<h1 class="title" onclick="window.__h1Clicks=(window.__h1Clicks||0)+1">Hello preview</h1>
<button id="open" onclick="document.getElementById('dlg').showModal()">Open dialog</button>
<dialog id="dlg"><p>A modal</p><button onclick="this.closest('dialog').close()">Close</button></dialog>
<script>
window.__hot = function () {
  // What a hot update does: the element is replaced and a sibling shifts it.
  var h1 = document.querySelector("h1");
  var fresh = h1.cloneNode(true);
  var note = document.createElement("p");
  note.textContent = "New paragraph above";
  h1.replaceWith(note, fresh);
};
</script>
</body></html>`;
const dev = http.createServer((req, res) => {
  if (req.url !== "/") return void res.writeHead(404).end();
  res
    .writeHead(200, {
      "content-type": "text/html; charset=utf-8",
      "content-security-policy": "script-src 'self' 'unsafe-inline'",
    })
    .end(PAGE);
});
await new Promise((r) => dev.listen(0, "127.0.0.1", r));
const devUrl = `http://localhost:${dev.address().port}/`;

// ── A stand-in for the preview's session: the routes the frame server maps to ──
const prompts = [];
let sessionCount = 0;
function fakeSession(cwd) {
  const clients = new Set();
  const broadcast = (type, data) => {
    for (const c of clients) c.res.write(`data: ${JSON.stringify({ type, data })}\n\n`);
  };
  const state = {
    provider: "anthropic",
    model: "claude-sonnet-4-5",
    cwd,
    mode: "code",
    running: false,
    contextWindow: 200000,
    gitBranch: "main",
    isGitRepo: true,
  };
  const json = (res, body) =>
    res.writeHead(200, { "content-type": "application/json" }).end(JSON.stringify(body));
  return {
    id: `preview-session-${++sessionCount}`,
    isBusy: () => state.running,
    cwd,
    mode: "code",
    clients,
    broadcast,
    session: { listBackgroundProcesses: () => [] },
    handle(req, res, url) {
      if (url === "/events") {
        res.writeHead(200, { "content-type": "text/event-stream" });
        res.write(`data: ${JSON.stringify({ type: "ready", data: state })}\n\n`);
        const client = { id: Math.random(), res };
        clients.add(client);
        req.on("close", () => clients.delete(client));
        return;
      }
      if (url === "/state") return json(res, state);
      if (url === "/models") return json(res, { models: [] });
      if (url === "/git/overview") return json(res, { issues: null, pulls: null, changes: [] });
      if (url === "/prompt") {
        let raw = "";
        req.on("data", (c) => (raw += c));
        req.on("end", () => {
          const body = JSON.parse(raw);
          prompts.push(body);
          json(res, { ok: true });
          const el = body.meta?.livePreview?.element;
          const images = (body.attachments ?? [])
            .filter((a) => a.kind === "image")
            .map((a) => `data:${a.mediaType};base64,${a.data}`);
          broadcast("live_preview_prompt", {
            text: body.text,
            element: el ? `<${el.tag}> ${el.text}` : null,
            queued: false,
            ...(images.length > 0 ? { images } : {}),
          });
          broadcast("run_start", { text: body.text });
          broadcast("text_delta", { text: "Done, the heading is blue now." });
          broadcast("run_end", {});
        });
        return;
      }
      json(res, {});
    },
    dispose: async () => {},
  };
}

const closedTab = Promise.withResolvers();
const manager = createLivePreviewManager({
  assetsDir: path.join(root, "dist-live-preview"),
  createSession: async (cwd) => fakeSession(cwd),
  closeSession: async (id) => closedTab.resolve(id),
  tabIdleMs: 3000,
  usage: async () => ({ connected: false, windows: [] }),
});
const window = {
  id: "window",
  isBusy: () => false,
  cwd: root,
  mode: "code",
  session: { listBackgroundProcesses: () => [] },
};
const status = await manager.start(window, { url: devUrl });
assert.equal(status.running, true, JSON.stringify(status));

// GG_CHROMIUM: a Chromium to use when Playwright's own download isn't installed.
const browser = await chromium.launch({ executablePath: process.env.GG_CHROMIUM || undefined });
const context = await browser.newContext({ viewport: { width: 1280, height: 800 } });
const page = await context.newPage();
const errors = [];
page.on("pageerror", (e) => errors.push(`page: ${e.message}`));
const step = (name) => console.log(`ok - ${name}`);

try {
  await page.goto(status.url);
  const chat = page.frameLocator('iframe[title="GG Coder chat"]');
  const input = chat.locator("textarea");
  await input.waitFor({ timeout: 15000 });
  // The part of the iframe that shows and takes clicks: its box less its clip.
  const VISIBLE = () => {
    const f = document.querySelector("gg-live-preview")?.shadowRoot?.querySelector("iframe");
    if (!f) return null;
    const r = f.getBoundingClientRect();
    const m = /inset\(([^)]*)\)/.exec(f.style.clipPath);
    if (!m) return { x: r.x, y: r.bottom, w: 0, h: 0, bottom: r.bottom };
    // CSS shorthand: 1 to 4 lengths (top, right, bottom, left).
    const v = m[1].split(/\s+/).map((x) => parseFloat(x));
    const [top, right = top, bottom = top, left = right] = v;
    const y = r.y + top;
    return {
      x: r.x + left,
      y,
      w: r.width - left - right,
      h: r.height - top - bottom,
      bottom: r.bottom - bottom,
    };
  };
  await page.waitForFunction((src) => (0, eval)(`(${src})`)()?.h > 80, VISIBLE.toString());
  const frameBox = () => page.evaluate((src) => (0, eval)(`(${src})`)(), VISIBLE.toString());
  const box = await frameBox();
  assert.ok(box.w > 400 && box.w <= 1280, `frame width ${box.w}`);
  assert.ok(Math.abs(box.bottom - 800) < 2, `frame sits at the bottom (${box.bottom})`);
  assert.ok(box.y > 150, `frame covers only the chat, not the page (top ${box.y})`);
  assert.ok(box.h > 400, `the window opens tall enough to read a chat (${box.h})`);
  await page.waitForFunction(
    (name) =>
      document
        .querySelector("gg-live-preview")
        ?.shadowRoot?.querySelector("iframe")
        ?.getBoundingClientRect().width > 0 && name.length > 0,
    path.basename(root),
  );
  assert.equal(
    (await chat.locator(".lp-head .head-title .sub").textContent())?.trim(),
    path.basename(root),
    "the title bar names the project",
  );
  assert.ok(box.w < 520, `the chat is a small window, not a page-wide bar (${box.w})`);
  assert.ok(Math.abs(box.x + box.w - 1280) < 2, `the window sits bottom-right (${box.x})`);
  assert.equal(await chat.getByRole("button", { name: "More", exact: true }).count(), 0);
  assert.equal(await chat.getByText("its own port").count(), 0, "no port notice");
  step("overlay loads through the proxy despite the page's CSP, sized to the chat");

  // The page above the chat still takes clicks.
  await page.click("h1");
  assert.equal(await page.evaluate(() => window.__h1Clicks), 1);
  // And scrolls under the wheel along the bottom edge, outside the window.
  await page.mouse.move(400, 760);
  await page.mouse.wheel(0, 300);
  await page.waitForFunction(() => scrollY > 0);
  await page.evaluate(() => window.scrollTo(0, 0));
  step("the page scrolls and takes clicks everywhere outside the window");

  // ── Pick and hover ──
  await chat.getByRole("button", { name: "Pick an element on the page" }).click();
  await page.waitForFunction(() => document.documentElement.classList.contains("gg-live-picking"));
  await page.hover("#list li:nth-child(2)");
  const hover = await page.evaluate(() => {
    const o = document.querySelector("gg-live-marks").shadowRoot.querySelector(".outline.hovering");
    return { on: o.classList.contains("on"), label: o.textContent };
  });
  assert.equal(hover.on, true);
  assert.match(hover.label, /liMocha/);
  step("pick mode outlines what the pointer is over");
  await page.click("h1");
  assert.equal(
    await page.evaluate(() => window.__h1Clicks),
    1,
    "the pick click doesn't reach the page",
  );
  const heading = chat.getByRole("button", { name: "Show mark 1: <h1> Hello preview" });
  await heading.waitFor();
  assert.equal(
    await page.evaluate(() => document.documentElement.classList.contains("gg-live-picking")),
    false,
  );
  step("a click marks the element, shows its note, and leaves pick mode");

  // ── Scroll: the numbered pin stays on the point clicked ──
  const pin = page.locator("gg-live-marks .pin.active");
  const checkPin = async () => {
    await pin.waitFor();
    assert.equal(await pin.textContent(), "1");
    const gap = await pin.evaluate((mark) => {
      const a = mark.getBoundingClientRect();
      const b = document.querySelector("h1").getBoundingClientRect();
      return Math.max(
        Math.abs(a.top - b.top - b.height / 2),
        Math.abs(a.left - b.left - b.width / 2),
      );
    });
    assert.ok(gap < 1.5, `pin missed the heading by ${gap}px`);
  };
  await page.evaluate(() => window.scrollTo(0, 120));
  await page.waitForTimeout(350);
  await checkPin();
  await page.evaluate(() => window.scrollTo(0, 0));
  step("the pin follows the element through scrolling");

  // ── Minimise and reopen ──
  await chat.getByRole("button", { name: "Minimise GG Coder chat" }).click();
  await chat.getByRole("button", { name: "Open GG Coder chat" }).waitFor();
  await page.waitForFunction((src) => (0, eval)(`(${src})`)()?.h < 120, VISIBLE.toString());
  // A reload keeps it minimised, even where the browser drops the frame's own storage.
  assert.equal(await page.evaluate(() => sessionStorage.getItem("__gg_live_open")), "0");
  await chat.locator("body").evaluate(() => sessionStorage.removeItem("gg-live-ui"));
  await page.reload();
  await chat.getByRole("button", { name: "Open GG Coder chat" }).waitFor({ timeout: 15000 });
  await page.waitForTimeout(800);
  assert.equal(await chat.locator(".lp-window:not([hidden])").count(), 0, "still minimised");
  await chat.getByRole("button", { name: "Open GG Coder chat" }).click();
  await input.waitFor();
  step("minimise leaves a small pill that survives a reload, and it reopens");

  // ── A modal dialog: the chat moves inside it and stays usable ──
  await input.fill("draft kept");
  await page.click("#open");
  await page.waitForFunction(
    () => document.querySelector("gg-live-preview").parentElement?.tagName === "DIALOG",
  );
  await chat.locator("textarea").waitFor();
  await page.waitForFunction((src) => (0, eval)(`(${src})`)()?.h > 80, VISIBLE.toString());
  assert.equal(await chat.locator("textarea").inputValue(), "draft kept");
  await chat.locator("textarea").fill("typed in a dialog");
  assert.equal(await chat.locator("textarea").inputValue(), "typed in a dialog");
  await page.evaluate(() => document.getElementById("dlg").close());
  await page.waitForFunction(
    () => document.querySelector("gg-live-preview").parentElement === document.documentElement,
  );
  step("a modal dialog keeps the chat on top and usable, draft intact");

  // Marks are in memory. Pick again after reload, then exercise both kinds of replacement.
  await page.click("h1", { button: "right" });
  await heading.waitFor();
  await checkPin();
  await page.evaluate(() => {
    const h1 = document.querySelector("h1");
    h1.replaceWith(h1.cloneNode(true));
  });
  await page.waitForTimeout(400);
  await checkPin();
  await page.evaluate(() => window.__hot());
  await chat.getByText("Target moved or missing. Remove it and mark again.").waitFor();
  await pin.waitFor({ state: "detached" });
  await input.press("Enter");
  assert.equal(await input.inputValue(), "typed in a dialog");
  assert.equal(prompts.length, 0);
  const remove = chat.getByRole("button", { name: "Remove mark 1" });
  await remove.click();
  await heading.waitFor({ state: "detached" });
  await page.click("h1", { button: "right" });
  await heading.waitFor();
  await checkPin();
  step("a replacement keeps the pin, but a moved target blocks sending until marked again");

  // ── Paste an image: it stages with a thumbnail and goes out with the prompt ──
  const PNG =
    "iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mNk+M9QDwADhgGAWjR9awAAAABJRU5ErkJggg==";
  await chat.locator("textarea").evaluate((ta, b64) => {
    const bytes = Uint8Array.from(atob(b64), (c) => c.charCodeAt(0));
    const data = new DataTransfer();
    data.items.add(new File([bytes], "shot.png", { type: "image/png" }));
    ta.dispatchEvent(new ClipboardEvent("paste", { clipboardData: data, bubbles: true }));
  }, PNG);
  await chat.locator(".inputwrap img").first().waitFor();
  step("a pasted image stages in the composer with a thumbnail");

  // ── Send ──
  await chat.locator("textarea").fill("Make the heading blue");
  await chat.locator("textarea").press("Enter");
  await chat.getByText("Done, the heading is blue now.").waitFor();
  assert.equal(prompts.length, 1);
  const sent = prompts[0];
  assert.equal(sent.text, "Make the heading blue");
  assert.equal(sent.meta.livePreview.url, devUrl, "the agent hears the dev server's address");
  const { marks } = sent.meta.livePreview;
  assert.equal(marks.length, 1);
  assert.equal(marks[0].id, 1);
  assert.equal(marks[0].url, devUrl);
  assert.equal(marks[0].element.tag, "h1");
  assert.match(marks[0].element.html, /Hello preview/);
  assert.deepEqual(
    sent.attachments.map((a) => [a.kind, a.name, a.mediaType, a.data]),
    [["image", "shot.png", "image/png", PNG]],
  );
  await chat.locator(".thread img").first().waitFor();
  assert.equal(
    await chat.locator(".inputwrap img").count(),
    0,
    "sent attachments leave the composer",
  );
  step("sending carries the element, the image and the dev URL; the bubble shows the image");

  await heading.waitFor({ state: "detached" });
  await chat.getByRole("button", { name: "Revisit last marks" }).click();
  await heading.waitFor();
  await checkPin();
  // Removing a note must not move the composer.
  await chat.locator("textarea").evaluate((ta) => {
    window.__gaps = [];
    const tick = () => {
      window.__gaps.push(innerHeight - ta.getBoundingClientRect().top);
      if (window.__gaps.length < 40) requestAnimationFrame(tick);
    };
    requestAnimationFrame(tick);
  });
  await remove.click();
  await heading.waitFor({ state: "detached" });
  await pin.waitFor({ state: "detached" });
  const gaps = await chat.locator("textarea").evaluate(async () => {
    while (window.__gaps.length < 40) await new Promise((r) => requestAnimationFrame(r));
    return window.__gaps;
  });
  assert.ok(Math.max(...gaps) - Math.min(...gaps) < 1, `composer moved: ${gaps.join(",")}`);
  const startPicking = async () => {
    await chat.getByRole("button", { name: "Pick an element on the page" }).click();
    await page.waitForFunction(() =>
      document.documentElement.classList.contains("gg-live-picking"),
    );
  };
  await startPicking();
  await input.press("Escape");
  await page.waitForFunction(() => !document.documentElement.classList.contains("gg-live-picking"));
  await page.click("#list li:first-child", { button: "right" });
  const latte = chat.getByRole("button", { name: "Show mark 1: <li> Latte" });
  await latte.waitFor();
  await startPicking();
  await page.keyboard.press("Escape");
  await page.waitForFunction(() => !document.documentElement.classList.contains("gg-live-picking"));
  await latte.waitFor();
  await remove.click();
  await latte.waitFor({ state: "detached" });
  step(
    "Esc in chat or on the page stops picking without discarding notes; removal holds the composer still",
  );

  const options = chat.getByRole("button", { name: "Chat options" });
  await options.click();
  await chat.getByRole("button", { name: "Top left" }).click();
  // Until the menu exits the frame includes its old position as well as the new corner.
  const waitForCorner = (x, y) =>
    page.waitForFunction(
      ({ src, x, y, w, h }) => {
        const pos = (0, eval)(`(${src})`)();
        return pos.x === x && pos.y === y && pos.w === w && pos.h === h;
      },
      { src: VISIBLE.toString(), ...box, x, y },
    );
  await waitForCorner(0, 0);
  await options.click();
  await chat.getByRole("button", { name: "Bottom right" }).click();
  await waitForCorner(box.x, box.y);
  await input.press("Alt+Shift+KeyG");
  await page.waitForFunction(() => document.querySelector("gg-live-preview").inert);
  await page.keyboard.press("Alt+Shift+KeyG");
  await input.waitFor();
  assert.deepEqual(await frameBox(), box);
  step("chat moves between corners and the shortcut hides and restores it");

  // ── The page's own scripts can't reach the agent ──
  const attack = await page.evaluate(async () => {
    const src = document.querySelector('script[src$="/page.js"]').src;
    const origin = new URL(src).origin;
    const iframe = document.querySelector("gg-live-preview").shadowRoot.querySelector("iframe");
    const out = {};
    out.withHeader = await fetch(`${origin}/api/prompt`, {
      method: "POST",
      headers: { "x-gg-live": "1", "content-type": "application/json" },
      body: JSON.stringify({ text: "pwn-1" }),
    }).then(
      (r) => r.status,
      () => "blocked",
    );
    out.simplePost = await fetch(`${origin}/api/prompt`, {
      method: "POST",
      mode: "no-cors",
      body: JSON.stringify({ text: "pwn-2" }),
    }).then(
      (r) => r.type,
      () => "blocked",
    );
    out.events = await fetch(`${origin}/api/events`, { headers: { "x-gg-live": "1" } }).then(
      (r) => r.status,
      () => "blocked",
    );
    try {
      out.frameDoc = iframe.contentDocument === null ? "null" : "readable";
    } catch {
      out.frameDoc = "blocked";
    }
    iframe.contentWindow.postMessage({ type: "gg-live:prompt", text: "pwn-3" }, origin);
    iframe.contentWindow.postMessage(
      { type: "invoke", cmd: "agent_prompt", args: { text: "pwn-4" } },
      origin,
    );
    const form = document.createElement("form");
    form.method = "POST";
    form.action = `${origin}/api/prompt`;
    form.target = "pwn";
    form.enctype = "text/plain";
    const field = document.createElement("input");
    field.name = '{"text":"pwn-5","x":"';
    field.value = '"}';
    form.append(field);
    const sink = document.createElement("iframe");
    sink.name = "pwn";
    document.body.append(sink, form);
    form.submit();
    await new Promise((r) => setTimeout(r, 600));
    return out;
  });
  assert.equal(attack.withHeader, "blocked", "the custom header needs a preflight we never grant");
  assert.equal(attack.events, "blocked");
  assert.equal(attack.frameDoc, "null");
  assert.ok(
    prompts.every((p) => !String(p.text).includes("pwn")),
    `a page script reached the agent: ${JSON.stringify(prompts.map((p) => p.text))}`,
  );
  step("page scripts can't post prompts, read events, read the frame or forge messages");

  // ── Reload: the chat rebuilds from the session ──
  await page.reload();
  await chat.getByText("Make the heading blue").waitFor({ timeout: 15000 });
  await chat.getByText("Done, the heading is blue now.").waitFor();
  step("a reload replays the conversation");

  // ── Another tab: a chat of its own ──
  const page2 = await context.newPage();
  page2.on("pageerror", (e) => errors.push(`page 2: ${e.message}`));
  await page2.goto(status.url);
  const chat2 = page2.frameLocator('iframe[title="GG Coder chat"]');
  await chat2.locator("textarea").waitFor({ timeout: 15000 });
  await page2.waitForTimeout(600);
  assert.equal(await chat2.getByText("Make the heading blue").count(), 0, "tab 2 starts empty");
  await chat2.locator("textarea").fill("Only in the second tab");
  await chat2.locator("textarea").press("Enter");
  await chat2.getByText("Only in the second tab").waitFor();
  await page.waitForTimeout(500);
  assert.equal(await chat.getByText("Only in the second tab").count(), 0, "tab 1 never sees it");
  await chat.getByText("Make the heading blue").waitFor();
  await page2.close();
  step("each browser tab has its own chat");
  const deadline = setTimeout(() => closedTab.reject(new Error("Idle tab not closed")), 10000);
  try {
    assert.equal(await closedTab.promise, "preview-session-2");
    assert.equal(manager.status(window.id).running, true);
    step("closing an idle tab releases only its session and keeps the preview running");
  } finally {
    clearTimeout(deadline);
  }

  // Let the entrance fades settle so the capture shows the resting chat.
  await page.waitForTimeout(800);
  const shot = path.join(tmpdir(), "gg-live-preview-check.png");
  await page.screenshot({ path: shot });
  console.log(`screenshot: ${shot}`);
  assert.deepEqual(errors, []);
  console.log("LIVE PREVIEW CHECK PASS");
} finally {
  await browser.close();
  await manager.stopAll();
  dev.close();
}
