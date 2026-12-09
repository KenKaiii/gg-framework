/**
 * Small badge with a consistent shape across the app: a well with neutral
 * words. No coloured dot: the words say the state.
 */
export function Badge({
  children,
  title,
  className,
  tone,
}: {
  children: React.ReactNode;
  /** Extra class, for callers that style or find a particular badge. */
  className?: string;
  /** Native tooltip, for badges worth spelling out. */
  title?: string;
  /** How bad it is: the words take the app's one hue when it breaks, half of it when risky. */
  tone?: "breaks" | "risky" | "tidy";
}): React.ReactElement {
  return (
    <span className={className ? `badge ${className}` : "badge"} title={title} data-tone={tone}>
      {children}
    </span>
  );
}
