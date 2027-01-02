import { lazy, Suspense, useState } from "react";
import { Icon } from "./Icon";
import { Skeleton } from "./Skeleton";
import type { ShareReviewSource } from "./agent";
const ShareReview = lazy(() => import("./ShareReview").then((m) => ({ default: m.ShareReview })));
export function ShareReviewButton({
  source,
  withIcon,
}: {
  source: ShareReviewSource;
  withIcon?: boolean;
}) {
  const [open, setOpen] = useState(false);
  return (
    <>
      <button className="key key-sm" type="button" onClick={() => setOpen(true)}>
        {withIcon && <Icon name="plane" size={13} />}
        Share review
      </button>
      {open && (
        <Suspense
          fallback={
            <span role="status" aria-label="Opening review">
              <Skeleton width="3em" />
            </span>
          }
        >
          <ShareReview
            key={JSON.stringify(source)}
            source={source}
            onClose={() => setOpen(false)}
          />
        </Suspense>
      )}
    </>
  );
}
