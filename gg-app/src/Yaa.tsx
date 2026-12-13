import { useEffect, useState } from "react";
import { useHomeBackgroundEnabled } from "./home-background";
import "./Yaa.css";

// Sprite order from Yaatuber's GGLOL ink-yaa painter (drawnYaa and figure).
const poses = [
  "wave",
  "panik",
  "derp",
  "smug",
  "kalm",
  "chad",
  "nerd",
  "doomer",
  "monk",
  "soyjak",
] as const;
type Pose = (typeof poses)[number];

export function Yaa({ pose }: { pose: Pose }): React.ReactElement {
  const animate = useHomeBackgroundEnabled();
  return (
    <span
      key={pose}
      className="yaa"
      aria-hidden="true"
      data-pose={pose}
      data-animate={animate || undefined}
      style={{ backgroundPositionX: `${(100 * poses.indexOf(pose)) / (poses.length - 1)}%` }}
    />
  );
}

let nextPose = Math.floor(Math.random() * poses.length);

export function HomeYaa(): React.ReactElement {
  const [index] = useState(() => nextPose);
  // Advance only on a committed visit, not when plan usage or activity refreshes.
  useEffect(() => {
    nextPose = (index + 1) % poses.length;
  }, [index]);
  return <Yaa pose={poses[index]!} />;
}
