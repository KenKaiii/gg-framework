// The "Plan mode" line shown when the agent enters plan mode, in the Studio's
// text style: a mono label in bright ink, with the agent's reason beneath it.

export function PlanModeLogo({ reason }: { reason?: string }): React.ReactElement {
  return (
    <div className="plan-logo">
      <p className="plan-logo-title">
        <span className="g" aria-hidden="true">
          {"▸"}
        </span>
        Plan mode
      </p>
      {reason ? <p className="plan-logo-reason">{reason}</p> : null}
    </div>
  );
}
