import { spawn } from "node:child_process";
import { appendFile, readFile, rm, writeFile } from "node:fs/promises";
import type { Page } from "playwright";
import type { RecordedFrame, ReelEvent } from "./browser-capture.js";

// Encoder spike (Playwright 1.65, chromium-headless-shell 159, macOS arm64): MediaRecorder
// encodes H.264 mp4 and <video> decodes H.264 baseline/high but not HEVC (so simctl records
// with --codec=h264). WebCodecs is absent. Order: mp4 first, WebM only if a build lacks it,
// then a system ffmpeg (when present) turns WebM into mp4 for phones and Telegram.
export const ENCODER_MIME_ORDER = [
  'video/mp4;codecs="avc1.42E01E"',
  "video/mp4",
  "video/webm;codecs=vp9",
  "video/webm;codecs=vp8",
  "video/webm",
] as const;

export const REEL_FPS = 30;
export const IDLE_CAP_MS = 600;
export const NOTE_HOLD_MS = 1000;
export const TAIL_MS = 1000;
export const INTRO_MS = 1800;
export const OUTRO_MS = 2200;
export const CAPTION_MS = 3000;
export const RIPPLE_MS = 600;
export const CURSOR_MOVE_MS = 450;
export const ZOOM_SCALE = 1.3;
const ZOOM_IN_MS = 350;
const ZOOM_HOLD_MS = 1100;
const ZOOM_OUT_MS = 400;
const MAX_EDGE = 1280;

export type SlideTone = "neutral" | "pass" | "fail" | "partial";
export interface ReelSlide {
  title: string;
  lines?: string[];
  tone?: SlideTone;
}

export type ReelSource =
  | { kind: "frames"; frames: RecordedFrame[] }
  /** A phone or desktop clip; `width`/`height` are in the same units as event coordinates. */
  | { kind: "video"; path: string; durationMs: number; width: number; height: number };

export interface ReelInput {
  source: ReelSource;
  events: ReelEvent[];
  startedAt: number;
  stoppedAt: number;
  intro?: ReelSlide;
  outro?: ReelSlide;
}

/** One output frame: what the player draws, all in canvas pixels. */
export interface DrawState {
  /** Source frame index (frames source). */
  f?: number;
  /** Ms into the clip (video source). */
  v?: number;
  slide?: "intro" | "outro";
  cursor?: [number, number];
  ripple?: [number, number, number];
  caption?: string;
  zoom?: [number, number, number];
  /** Where the source picture sits on the canvas: x, y, w, h. */
  box?: [number, number, number, number];
}

export interface ReelCue {
  start: number;
  end: number;
  text: string;
}

export interface ReelPlan {
  width: number;
  height: number;
  durationMs: number;
  states: DrawState[];
  cues: ReelCue[];
  intro?: ReelSlide;
  outro?: ReelSlide;
  posterIndex: number;
}

interface Segment {
  frame: number;
  srcStart: number;
  srcEnd: number;
  outStart: number;
  outDur: number;
  /** Source times of notes inside the segment; each adds a hold where it lands. */
  holds: number[];
}

const even = (n: number): number => Math.max(2, Math.round(n / 2) * 2);
const ease = (x: number): number => {
  const c = Math.min(1, Math.max(0, x));
  return c < 0.5 ? 2 * c * c : 1 - (-2 * c + 2) ** 2 / 2;
};

/**
 * Source frames to output time: each frame shows as long as it was on screen,
 * but an idle stretch is cut to IDLE_CAP_MS and every note holds NOTE_HOLD_MS.
 */
export function buildSegments(
  frames: Pick<RecordedFrame, "t">[],
  events: ReelEvent[],
  stoppedAt: number,
): Segment[] {
  const segs: Segment[] = [];
  let out = 0;
  for (let i = 0; i < frames.length; i++) {
    const srcStart = i === 0 ? Math.min(frames[0]!.t, ...events.map((e) => e.t)) : frames[i]!.t;
    const last = i === frames.length - 1;
    const srcEnd = last ? Math.max(stoppedAt, frames[i]!.t) : frames[i + 1]!.t;
    const span = Math.max(0, srcEnd - srcStart);
    const holds = events
      .filter(
        (e) => e.kind === "note" && e.t >= srcStart && (e.t < srcEnd || (last && e.t <= srcEnd)),
      )
      .map((e) => e.t);
    const shown = last ? Math.min(span, IDLE_CAP_MS) + TAIL_MS : Math.min(span, IDLE_CAP_MS);
    const outDur = shown + holds.length * NOTE_HOLD_MS;
    segs.push({ frame: i, srcStart, srcEnd, outStart: out, outDur, holds });
    out += outDur;
  }
  return segs;
}

/** Output time (before the intro) a source moment lands at. */
export function sourceToOut(segs: Segment[], t: number): number {
  if (!segs.length) return 0;
  const seg = segs.find((s, i) => t < s.srcEnd || i === segs.length - 1) ?? segs[0]!;
  const into = Math.min(Math.max(0, t - seg.srcStart), IDLE_CAP_MS);
  const holdsBefore = seg.holds.filter((h) => h < t).length;
  return seg.outStart + into + holdsBefore * NOTE_HOLD_MS;
}

/** Plan every output frame: picture, cursor, ripples, captions, zoom and slides. */
export function planReel(input: ReelInput): ReelPlan {
  const { source } = input;
  const events = [...input.events].sort((a, b) => a.t - b.t);
  const frameMs = 1000 / REEL_FPS;

  // Source size and the canvas it scales into.
  const srcW = source.kind === "video" ? source.width : (source.frames[0]?.width ?? 1280);
  const srcH = source.kind === "video" ? source.height : (source.frames[0]?.height ?? 800);
  const maxScale = source.kind === "video" ? 2 : 1;
  const scale = Math.min(maxScale, MAX_EDGE / Math.max(srcW, srcH));
  const width = even(srcW * scale);
  const height = even(srcH * scale);
  const fit = (w: number, h: number): [number, number, number, number] => {
    const s = Math.min(width / w, height / h);
    return [(width - w * s) / 2, (height - h * s) / 2, w * s, h * s];
  };

  const segs =
    source.kind === "frames" ? buildSegments(source.frames, events, input.stoppedAt) : [];
  const bodyMs =
    source.kind === "frames"
      ? segs.reduce((n, s) => n + s.outDur, 0)
      : Math.max(
          0,
          Math.min(source.durationMs, input.stoppedAt - input.startedAt) || source.durationMs,
        );
  const introMs = input.intro ? INTRO_MS : 0;
  const outroMs = input.outro ? OUTRO_MS : 0;
  const toOut = (t: number): number =>
    introMs +
    (source.kind === "frames"
      ? sourceToOut(segs, t)
      : Math.min(bodyMs, Math.max(0, t - input.startedAt)));
  const frameSizeAt = (t: number): [number, number] => {
    if (source.kind === "video") return [source.width, source.height];
    let pick = source.frames[0];
    for (const f of source.frames) if (f.t <= t) pick = f;
    return [pick?.width ?? srcW, pick?.height ?? srcH];
  };
  const toCanvas = (t: number, x: number, y: number): [number, number] => {
    const [w, h] = frameSizeAt(t);
    const [bx, by, bw] = fit(w, h);
    const s = bw / w;
    return [bx + x * s, by + y * s];
  };

  const clicks = events
    .filter((e): e is Extract<ReelEvent, { kind: "click" }> => e.kind === "click")
    .map((e) => ({ at: toOut(e.t), pos: toCanvas(e.t, e.x, e.y) }));
  const notes = events.filter((e): e is Extract<ReelEvent, { kind: "note" }> => e.kind === "note");
  const cues: ReelCue[] = notes.map((n, i) => {
    const start = toOut(n.t);
    const next = notes[i + 1] ? toOut(notes[i + 1]!.t) : Infinity;
    return { start, end: Math.min(start + CAPTION_MS, next, introMs + bodyMs), text: n.text };
  });

  const durationMs = introMs + bodyMs + outroMs;
  const count = Math.max(1, Math.ceil(durationMs / frameMs));
  const states: DrawState[] = [];
  const home: [number, number] = [width * 0.62, height * 0.58];
  let center: [number, number] | undefined;
  let segIdx = 0;
  for (let i = 0; i < count; i++) {
    const T = i * frameMs;
    if (T < introMs) {
      states.push({ slide: "intro" });
      continue;
    }
    if (T >= introMs + bodyMs) {
      states.push({ slide: "outro" });
      continue;
    }
    const st: DrawState = {};
    const body = T - introMs;
    if (source.kind === "frames") {
      while (segIdx < segs.length - 1 && body >= segs[segIdx]!.outStart + segs[segIdx]!.outDur)
        segIdx++;
      const seg = segs[segIdx];
      if (seg) {
        st.f = seg.frame;
        const fr = source.frames[seg.frame]!;
        st.box = fit(fr.width, fr.height);
      }
    } else {
      st.v = Math.round(body);
      st.box = fit(source.width, source.height);
    }

    if (clicks.length) {
      const k = clicks.findIndex((c) => T <= c.at);
      const prev = k === -1 ? clicks.at(-1)!.pos : k === 0 ? home : clicks[k - 1]!.pos;
      if (k === -1) st.cursor = prev;
      else {
        const next = clicks[k]!;
        const p = ease((T - (next.at - CURSOR_MOVE_MS)) / CURSOR_MOVE_MS);
        st.cursor = [prev[0] + (next.pos[0] - prev[0]) * p, prev[1] + (next.pos[1] - prev[1]) * p];
      }
      const hit = [...clicks].reverse().find((c) => T >= c.at && T < c.at + RIPPLE_MS);
      if (hit) st.ripple = [hit.pos[0], hit.pos[1], (T - hit.at) / RIPPLE_MS];

      let env = 0;
      let target: [number, number] | undefined;
      for (const c of clicks) {
        const d = T - c.at;
        const e =
          d < -ZOOM_IN_MS
            ? 0
            : d < 0
              ? ease((d + ZOOM_IN_MS) / ZOOM_IN_MS)
              : d < ZOOM_HOLD_MS
                ? 1
                : 1 - ease((d - ZOOM_HOLD_MS) / ZOOM_OUT_MS);
        if (e > 0 && e >= env) {
          env = e;
          target = c.pos;
        }
      }
      if (target) {
        // Glide between nearby clicks instead of jumping while zoomed in.
        center = center
          ? [center[0] + (target[0] - center[0]) * 0.2, center[1] + (target[1] - center[1]) * 0.2]
          : target;
        if (env > 0.001) st.zoom = [1 + (ZOOM_SCALE - 1) * env, center[0], center[1]];
      } else center = undefined;
    }

    const cue = cues.find((c) => T >= c.start && T < c.end);
    if (cue) st.caption = cue.text;
    states.push(st);
  }
  let posterIndex = states.length - 1;
  while (posterIndex > 0 && states[posterIndex]!.slide) posterIndex--;
  return {
    width,
    height,
    durationMs,
    states,
    cues,
    intro: input.intro,
    outro: input.outro,
    posterIndex,
  };
}

const vttTime = (ms: number): string => {
  const t = Math.max(0, Math.round(ms));
  const h = Math.floor(t / 3_600_000);
  const m = Math.floor((t % 3_600_000) / 60_000);
  const s = Math.floor((t % 60_000) / 1000);
  const pad = (n: number, w = 2) => String(n).padStart(w, "0");
  return `${pad(h)}:${pad(m)}:${pad(s)}.${pad(t % 1000, 3)}`;
};

export function toWebVtt(cues: ReelCue[]): string {
  const body = cues
    .map(
      (c, i) =>
        `${i + 1}\n${vttTime(c.start)} --> ${vttTime(c.end)}\n${c.text.replace(/\n+/g, " ")}`,
    )
    .join("\n\n");
  return `WEBVTT\n\n${body}${body ? "\n" : ""}`;
}

// Runs in the scratch page; self-contained, gets the plan from window.__ggPlan.
const PLAYER_SOURCE = String.raw`(async () => {
  const plan = window.__ggPlan;
  let mime = window.__ggMime;
  const W = plan.width, H = plan.height, frameMs = 1000 / ${REEL_FPS};
  const c = document.createElement("canvas"); c.width = W; c.height = H; document.body.appendChild(c);
  const g = c.getContext("2d");
  const u = Math.max(0.6, Math.min(W, H) / 720);
  const bitmaps = new Map();
  const load = (i) => {
    if (!bitmaps.has(i)) bitmaps.set(i, fetch("/f/" + i).then((r) => r.blob()).then((b) => createImageBitmap(b)).catch(() => null));
    return bitmaps.get(i);
  };
  let video = null;
  if (plan.video) {
    video = document.createElement("video"); video.muted = true; video.playsInline = true; video.src = "/v";
    await new Promise((ok, no) => { video.onloadeddata = ok; video.onerror = () => no(new Error("This clip can't be decoded (" + (video.error && video.error.message) + ")")); });
  }
  const wrap = (text, max) => {
    const words = String(text).split(/\s+/); const out = []; let line = "";
    for (const w of words) { const t = line ? line + " " + w : w; if (g.measureText(t).width > max && line) { out.push(line); line = w; } else line = t; }
    if (line) out.push(line); return out.slice(0, 3);
  };
  const tones = { pass: ["#2ea043", "PASS"], fail: ["#f85149", "FAIL"], partial: ["#d29922", "PARTIAL"], neutral: ["#58a6ff", ""] };
  const slide = (s) => {
    g.fillStyle = "#0b0d12"; g.fillRect(0, 0, W, H);
    if (!s) return;
    const tone = tones[s.tone || "neutral"] || tones.neutral;
    let y = H * 0.32;
    if (tone[1]) {
      g.font = "700 " + Math.round(18 * u) + "px system-ui, sans-serif";
      const bw = g.measureText(tone[1]).width + 28 * u;
      g.fillStyle = tone[0]; g.beginPath(); g.roundRect(W / 2 - bw / 2, y - 26 * u, bw, 36 * u, 18 * u); g.fill();
      g.fillStyle = "#fff"; g.textAlign = "center"; g.textBaseline = "middle"; g.fillText(tone[1], W / 2, y - 8 * u);
      y += 44 * u;
    }
    g.textAlign = "center"; g.textBaseline = "alphabetic"; g.fillStyle = "#f0f3f6";
    g.font = "600 " + Math.round(44 * u) + "px system-ui, sans-serif";
    for (const l of wrap(s.title, W * 0.84)) { g.fillText(l, W / 2, y); y += 54 * u; }
    y += 10 * u; g.fillStyle = "#9da7b3"; g.font = Math.round(24 * u) + "px system-ui, sans-serif";
    for (const line of (s.lines || []).slice(0, 6)) for (const l of wrap(line, W * 0.8)) { g.fillText(l, W / 2, y); y += 34 * u; }
  };
  const cursor = (x, y) => {
    g.save(); g.translate(x, y); g.scale(u, u);
    g.beginPath(); g.moveTo(0, 0); g.lineTo(0, 22); g.lineTo(6, 16.5); g.lineTo(10, 25); g.lineTo(13.5, 23.5); g.lineTo(9.5, 15); g.lineTo(17, 15); g.closePath();
    g.fillStyle = "#fff"; g.strokeStyle = "#111"; g.lineWidth = 1.6; g.fill(); g.stroke(); g.restore();
  };
  const caption = (text) => {
    g.font = "500 " + Math.round(20 * u) + "px system-ui, sans-serif"; g.textAlign = "center"; g.textBaseline = "middle";
    const lines = wrap(text, W * 0.8); const lh = 28 * u;
    const w = Math.max(...lines.map((l) => g.measureText(l).width)) + 36 * u, h = lines.length * lh + 18 * u;
    const y = H - h - 24 * u;
    g.fillStyle = "rgba(10,12,16,0.82)"; g.beginPath(); g.roundRect(W / 2 - w / 2, y, w, h, 12 * u); g.fill();
    g.fillStyle = "#fff"; lines.forEach((l, i) => g.fillText(l, W / 2, y + 9 * u + lh * (i + 0.5)));
  };
  const draw = async (s) => {
    if (s.slide) { slide(s.slide === "intro" ? plan.intro : plan.outro); if (video && !video.paused) video.pause(); return; }
    g.fillStyle = "#000"; g.fillRect(0, 0, W, H);
    g.save();
    if (s.zoom) { g.translate(s.zoom[1], s.zoom[2]); g.scale(s.zoom[0], s.zoom[0]); g.translate(-s.zoom[1], -s.zoom[2]); }
    if (s.f !== undefined) {
      for (let k = 1; k <= 45; k++) if (s.f + k < plan.frameCount) load(s.f + k);
      const bm = await load(s.f);
      if (bm && s.box) g.drawImage(bm, s.box[0], s.box[1], s.box[2], s.box[3]);
    } else if (video && s.v !== undefined) {
      if (Math.abs(video.currentTime * 1000 - s.v) > 300) { video.currentTime = s.v / 1000; await new Promise((r) => (video.onseeked = r)); }
      if (video.paused && !video.ended) await video.play();
      if (s.box) g.drawImage(video, s.box[0], s.box[1], s.box[2], s.box[3]);
    }
    if (s.ripple) {
      const [x, y, p] = s.ripple;
      g.beginPath(); g.arc(x, y, (8 + 30 * p) * u, 0, Math.PI * 2);
      g.strokeStyle = "rgba(88,166,255," + (1 - p) + ")"; g.lineWidth = 3 * u; g.stroke();
      g.fillStyle = "rgba(88,166,255," + 0.25 * (1 - p) + ")"; g.fill();
    }
    if (s.cursor) cursor(s.cursor[0], s.cursor[1]);
    g.restore();
    if (s.caption) caption(s.caption);
  };
  // Frames of the first state are ready before the clock starts.
  if (plan.frameCount) await Promise.all(Array.from({ length: Math.min(30, plan.frameCount) }, (_, i) => load(i)));
  const stream = c.captureStream(${REEL_FPS});
  // The canvas supplies only pixels. Route the clip's audio to the encoder, not the speakers.
  if (video && video.captureStream().getAudioTracks().length) {
    video.muted = false;
    const audio = new AudioContext();
    const destination = audio.createMediaStreamDestination();
    audio.createMediaElementSource(video).connect(destination);
    await audio.resume();
    stream.addTrack(destination.stream.getAudioTracks()[0]);
    const av = 'video/mp4;codecs="avc1.42E01E,mp4a.40.2"';
    if (mime.startsWith("video/mp4")) mime = MediaRecorder.isTypeSupported(av) ? av : "video/mp4";
  }
  await draw(plan.states[0]);
  const rec = new MediaRecorder(stream, { mimeType: mime, videoBitsPerSecond: 4_000_000 });
  let sending = Promise.resolve();
  rec.ondataavailable = (e) => {
    if (!e.data.size) return;
    sending = sending.then(async () => {
      const buf = new Uint8Array(await e.data.arrayBuffer());
      let s = ""; for (let i = 0; i < buf.length; i += 0x8000) s += String.fromCharCode.apply(null, buf.subarray(i, i + 0x8000));
      await window.__ggReelChunk(btoa(s));
    });
  };
  const stopped = new Promise((r) => (rec.onstop = r));
  rec.start(1000);
  let poster = null;
  const t0 = performance.now();
  for (let i = 0; i < plan.states.length; i++) {
    const due = t0 + i * frameMs;
    const wait = due - performance.now();
    if (wait > 1) await new Promise((r) => setTimeout(r, wait));
    await draw(plan.states[i]);
    if (i === plan.posterIndex) poster = c.toDataURL("image/jpeg", 0.85);
    if (i % 2 === 0) bitmaps.forEach((v, k) => { if (k < plan.states[i].f - 2) { bitmaps.delete(k); v.then((b) => b && b.close()); } });
  }
  await new Promise((r) => setTimeout(r, frameMs * 2));
  rec.stop(); await stopped; await sending;
  return poster;
})()`;

export interface ReelOutput {
  path: string;
  poster: string;
  vtt: string;
  durationMs: number;
  mediaType: string;
  width: number;
  height: number;
}

export interface RenderOptions {
  /** A fresh page sized to the plan, in a context the agent never sees. */
  newPage: (width: number, height: number) => Promise<Page>;
  /** Output file without extension; .mp4/.webm, .jpg and .vtt are added. */
  outBase: string;
  findFfmpeg?: () => Promise<string | undefined>;
}

const ORIGIN = "http://gg-reel.local";

/** Draw the plan on a canvas in a scratch page and encode it with MediaRecorder. */
export async function renderReel(input: ReelInput, opts: RenderOptions): Promise<ReelOutput> {
  const plan = planReel(input);
  const page = await opts.newPage(plan.width, plan.height);
  const frames = input.source.kind === "frames" ? input.source.frames : [];
  const videoPath = input.source.kind === "video" ? input.source.path : undefined;
  try {
    await page.route(`${ORIGIN}/**`, async (route) => {
      const url = new URL(route.request().url());
      if (url.pathname === "/")
        return route.fulfill({
          contentType: "text/html",
          body: "<!doctype html><body style=margin:0;background:#000></body>",
        });
      if (url.pathname.startsWith("/f/")) {
        const f = frames[Number(url.pathname.slice(3))];
        if (!f) return route.fulfill({ status: 404 });
        return route.fulfill({
          contentType: "image/jpeg",
          body: await readFile(f.file).catch(() => Buffer.alloc(0)),
        });
      }
      if (url.pathname === "/v" && videoPath)
        return route.fulfill({ contentType: "video/mp4", body: await readFile(videoPath) });
      return route.fulfill({ status: 404 });
    });
    await page.goto(`${ORIGIN}/`);
    const mime = await page.evaluate(
      (order) => order.find((m) => MediaRecorder.isTypeSupported(m)) ?? null,
      [...ENCODER_MIME_ORDER],
    );
    if (!mime) throw new Error("This browser can't encode video (no MediaRecorder format).");
    const ext = mime.startsWith("video/mp4") ? "mp4" : "webm";
    const encoded = `${opts.outBase}.${ext}`;
    await writeFile(encoded, Buffer.alloc(0));
    await page.exposeFunction("__ggReelChunk", (b64: string) =>
      appendFile(encoded, Buffer.from(b64, "base64")),
    );
    await page.evaluate(
      ([p, m]) => {
        const w = window as unknown as Record<string, unknown>;
        w.__ggPlan = p;
        w.__ggMime = m;
      },
      [{ ...plan, frameCount: frames.length, video: Boolean(videoPath) }, mime] as const,
    );
    const posterUrl = (await page.evaluate(PLAYER_SOURCE)) as string | null;
    const poster = `${opts.outBase}.jpg`;
    if (posterUrl) await writeFile(poster, Buffer.from(posterUrl.split(",")[1] ?? "", "base64"));
    const vtt = `${opts.outBase}.vtt`;
    await writeFile(vtt, toWebVtt(plan.cues));
    let outPath = encoded;
    let mediaType = ext === "mp4" ? "video/mp4" : "video/webm";
    if (ext === "webm") {
      const ffmpeg = await (opts.findFfmpeg ?? findFfmpeg)();
      const mp4 = `${opts.outBase}.mp4`;
      if (ffmpeg && (await transcode(ffmpeg, encoded, mp4))) {
        await rm(encoded, { force: true });
        outPath = mp4;
        mediaType = "video/mp4";
      }
    }
    return {
      path: outPath,
      poster,
      vtt,
      durationMs: Math.round(plan.durationMs),
      mediaType,
      width: plan.width,
      height: plan.height,
    };
  } finally {
    await page.close().catch(() => {});
  }
}

export function findFfmpeg(): Promise<string | undefined> {
  return new Promise((resolve) => {
    const child = spawn("ffmpeg", ["-version"], { stdio: "ignore", windowsHide: true });
    child.on("error", () => resolve(undefined));
    child.on("close", (code) => resolve(code === 0 ? "ffmpeg" : undefined));
  });
}

function transcode(ffmpeg: string, from: string, to: string): Promise<boolean> {
  return new Promise((resolve) => {
    const child = spawn(
      ffmpeg,
      [
        "-y",
        "-v",
        "error",
        "-i",
        from,
        "-c:v",
        "libx264",
        "-pix_fmt",
        "yuv420p",
        "-movflags",
        "+faststart",
        to,
      ],
      { stdio: "ignore", windowsHide: true },
    );
    child.on("error", () => resolve(false));
    child.on("close", (code) => resolve(code === 0));
  });
}
