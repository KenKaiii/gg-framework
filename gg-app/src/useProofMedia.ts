import { useEffect, useState } from "react";
import { proofMediaUrl } from "./agent";

// Each mounted consumer owns its URL. Cache eviction must not break a visible image or player.
export function useProofMedia(path: string | undefined, type: string, attempt = 0) {
  const [loaded, setLoaded] = useState<{
    path: string;
    url: string | null;
    attempt: number;
  } | null>(null);
  useEffect(() => {
    if (!path) {
      setLoaded(null);
      return;
    }
    let disposed = false;
    let owned: string | undefined;
    void proofMediaUrl(path, type).then(
      (url) => {
        if (disposed) return URL.revokeObjectURL?.(url);
        owned = url;
        setLoaded({ path, url, attempt });
      },
      () => {
        if (!disposed) setLoaded({ path, url: null, attempt });
      },
    );
    return () => {
      disposed = true;
      if (owned) URL.revokeObjectURL?.(owned);
    };
  }, [path, type, attempt]);
  return loaded && loaded.path === path && loaded.attempt === attempt ? loaded.url : undefined;
}
