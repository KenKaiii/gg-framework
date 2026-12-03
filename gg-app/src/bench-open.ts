import { useEffect, useRef } from "react";
import { sessionKey } from "./session-marks";
import type { ModeRow, SidebarProject, SidebarSession } from "./useWindowSessions";

/**
 * Dev-only session-open benchmark (VITE_GG_BENCH_OPEN=<targets.json> with
 * `tauri dev`). It opens each saved target through the sidebar click handler
 * and logs `[bench-open]` lines: click → row highlighted, session ready, and
 * transcript painted. Release builds never enable it.
 */
export const BENCH_OPEN_ENABLED = Boolean(
  import.meta.env.DEV && import.meta.env.VITE_GG_BENCH_OPEN,
);

export interface BenchOpenTarget {
  id: string;
  mode: "code" | "chat" | "motion" | "goal";
  tier: string;
  chatAgent: string;
  cwd: string;
  sessionPath: string;
}

type Phase = "highlight" | "ready" | "painted";
interface Run {
  target: BenchOpenTarget;
  round: number;
  t0: number;
  marks: Partial<Record<Phase, number>>;
  done: () => void;
}
let run: Run | null = null;

/** Record a phase of the open being benchmarked; a no-op otherwise. */
export function benchOpenMark(phase: Phase): void {
  if (!run || run.marks[phase] !== undefined) return;
  run.marks[phase] = performance.now() - run.t0;
  if (phase === "painted") run.done();
}

const ROUNDS = 3;
const TIMEOUT_MS = 30_000;
const sleep = (ms: number) => new Promise<void>((resolve) => setTimeout(resolve, ms));
const twoFrames = () =>
  new Promise<void>((resolve) =>
    requestAnimationFrame(() => requestAnimationFrame(() => resolve())),
  );

function sidebarRowFor(t: BenchOpenTarget): { session: SidebarSession; project: SidebarProject } {
  const session: SidebarSession = {
    key: t.mode === "goal" ? t.cwd : t.sessionPath,
    title: t.id,
    path: t.sessionPath,
    status: "ok",
    windowLabel: null,
    here: false,
    mode: t.mode === "goal" ? "code" : t.mode,
    when: "",
    ...(t.mode === "chat" ? { chatAgent: t.chatAgent as SidebarSession["chatAgent"] } : {}),
    ...(t.mode === "goal" ? { goal: true } : {}),
  };
  return { session, project: { name: t.id, path: t.cwd, sessions: [session], busy: false } };
}

async function report(line: string): Promise<void> {
  console.info(line);
  await fetch("/__gg-bench-open/log", { method: "POST", body: line }).catch(() => {});
}

/**
 * Drives the benchmark from App: `open` is the sidebar's onSession handler.
 * Highlight is when the sidebar lists the target as this window's own row and
 * it has painted; painted is two frames after the transcript is hydrated.
 */
export function useBenchOpen(args: {
  open: (session: SidebarSession, project: SidebarProject) => void;
  projects: readonly SidebarProject[];
  modeRows: readonly ModeRow[];
  hydrated: boolean;
}): void {
  const openRef = useRef(args.open);
  useEffect(() => {
    openRef.current = args.open;
  });
  const { projects, modeRows, hydrated } = args;

  useEffect(() => {
    if (!BENCH_OPEN_ENABLED || !run || run.marks.highlight !== undefined) return;
    const key = sessionKey(run.target.sessionPath);
    const rows = [...projects.flatMap((p) => p.sessions), ...modeRows.map((r) => r.session)];
    const lit = rows.some((s) => s.here && s.path !== null && sessionKey(s.path) === key);
    if (lit) void twoFrames().then(() => benchOpenMark("highlight"));
  }, [projects, modeRows]);

  useEffect(() => {
    if (!BENCH_OPEN_ENABLED || !run || !hydrated || run.marks.ready === undefined) return;
    void twoFrames().then(() => benchOpenMark("painted"));
  }, [hydrated]);

  useEffect(() => {
    if (!BENCH_OPEN_ENABLED) return;
    let cancelled = false;
    void (async () => {
      const label = String(import.meta.env.VITE_GG_BENCH_LABEL ?? "app");
      const res = await fetch("/__gg-bench-open/targets").catch(() => null);
      if (!res?.ok) return report("[bench-open] error no targets served");
      const { targets } = (await res.json()) as { targets: BenchOpenTarget[] };
      // Let the first screen, sidebar lists and daemon settle first.
      await sleep(5000);
      await report(`[bench-open] start label=${label} targets=${targets.length} rounds=${ROUNDS}`);
      for (let round = 1; round <= ROUNDS && !cancelled; round++) {
        for (const target of targets) {
          if (cancelled) return;
          const { session, project } = sidebarRowFor(target);
          const finished = new Promise<void>((resolve) => {
            run = { target, round, t0: performance.now(), marks: {}, done: resolve };
          });
          openRef.current(session, project);
          const timedOut = await Promise.race([
            finished.then(() => false),
            sleep(TIMEOUT_MS).then(() => true),
          ]);
          // The highlight can trail the transcript; give it a moment to land.
          for (let i = 0; i < 20 && run?.marks.highlight === undefined; i++) await sleep(50);
          const m = run?.marks ?? {};
          const fmt = (v: number | undefined) => (v === undefined ? "na" : v.toFixed(1));
          await report(
            `[bench-open] label=${label} id=${target.id} mode=${target.mode} round=${round} ` +
              `highlight=${fmt(m.highlight)} ready=${fmt(m.ready)} painted=${fmt(m.painted)}` +
              (timedOut ? " timeout=1" : ""),
          );
          run = null;
          await sleep(1200);
        }
      }
      await report(`[bench-open] end label=${label}`);
    })();
    return () => {
      cancelled = true;
    };
  }, []);
}
