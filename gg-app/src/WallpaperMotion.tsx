import { useLayoutEffect, useRef, useState, useSyncExternalStore } from "react";
import { readWallpaperMotion, subscribeWallpaperMotion } from "./appearance";
import { useMotionLevel } from "./window-motion";

const IDLE_MS = 60_000;

function watchResize(notify: () => void): () => void {
  const observer = new MutationObserver(notify);
  observer.observe(document.documentElement, { attributeFilter: ["data-resizing"] });
  return () => observer.disconnect();
}

function resizing(): boolean {
  return document.documentElement.hasAttribute("data-resizing");
}

function watchIdle(setIdle: (idle: boolean) => void): () => void {
  const inputs = ["pointermove", "pointerdown", "keydown", "wheel"];
  let last = performance.now();
  let timer = window.setTimeout(check, IDLE_MS);
  function check(): void {
    const remaining = IDLE_MS - (performance.now() - last);
    if (remaining > 0) timer = window.setTimeout(check, remaining);
    else {
      timer = 0;
      setIdle(true);
    }
  }
  function wake(): void {
    last = performance.now();
    if (timer) return;
    setIdle(false);
    timer = window.setTimeout(check, IDLE_MS);
  }
  for (const event of inputs)
    window.addEventListener(event, wake, { passive: true, capture: true });
  return () => {
    window.clearTimeout(timer);
    for (const event of inputs) window.removeEventListener(event, wake, true);
  };
}

export function WallpaperMotion(): React.ReactElement | null {
  const scene = useSyncExternalStore(subscribeWallpaperMotion, readWallpaperMotion);
  const level = useMotionLevel();
  const [idle, setIdle] = useState(false);
  const active = level === "full" && scene !== null;
  useLayoutEffect(() => {
    setIdle(false);
    if (active) return watchIdle(setIdle);
  }, [active]);
  useLayoutEffect(() => {
    const root = document.documentElement;
    root.toggleAttribute("data-wallpaper-idle", idle);
    return () => root.removeAttribute("data-wallpaper-idle");
  }, [idle]);
  if (!scene || scene === "drift" || level === "off") return null;
  return <Loop key={scene} src={scene} playing={active && !idle} />;
}

function Loop({ src, playing }: { src: string; playing: boolean }): React.ReactElement {
  const holding = useSyncExternalStore(watchResize, resizing);
  const ref = useRef<HTMLVideoElement>(null);
  const [ready, setReady] = useState(false);
  useLayoutEffect(() => {
    const video = ref.current!;
    if (!playing || holding) {
      if (!video.paused) video.pause();
      return;
    }
    const controller = new AbortController();
    let frame: number | undefined;
    async function play(): Promise<void> {
      // WebKit needs seekable media; the packaged app's custom scheme doesn't serve ranges.
      if (!video.src) {
        const response = await fetch(src, { signal: controller.signal });
        if (!response.ok) return;
        const blob = await response.blob();
        if (controller.signal.aborted) return;
        video.src = URL.createObjectURL(blob);
      }
      // Playback can start before the compositor has a picture to show.
      frame = video.requestVideoFrameCallback?.(() => setReady(true));
      await video.play();
      if (frame === undefined && !controller.signal.aborted) setReady(true);
    }
    // Let a superseded preview unmount before fetching its clip.
    const start = window.setTimeout(() => {
      void play().catch(() => {
        if (!controller.signal.aborted) setReady(false);
      });
    }, 80);
    return () => {
      window.clearTimeout(start);
      if (frame !== undefined) video.cancelVideoFrameCallback(frame);
      controller.abort();
    };
  }, [src, playing, holding]);
  useLayoutEffect(() => {
    const video = ref.current!;
    return () => {
      if (!video.src) return;
      const url = video.src;
      video.pause();
      video.removeAttribute("src");
      video.load();
      URL.revokeObjectURL(url);
    };
  }, []);
  return (
    <div className="scene-live" aria-hidden="true" style={{ opacity: ready ? 1 : 0 }}>
      <video
        ref={ref}
        muted
        loop
        playsInline
        disablePictureInPicture
        preload="none"
        onError={() => setReady(false)}
      />
    </div>
  );
}
