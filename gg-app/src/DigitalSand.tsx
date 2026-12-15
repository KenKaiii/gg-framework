import { memo } from "react";
import { digitalSand } from "./digital-sand";
import "./DigitalSand.css";

export const DigitalSand = memo(function DigitalSand({ identity }: { identity: string }) {
  const grains = digitalSand(identity);
  return (
    <div className="digital-sand" aria-hidden="true" data-grains={grains}>
      <span data-grains={grains} />
    </div>
  );
});
