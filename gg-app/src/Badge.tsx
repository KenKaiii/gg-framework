/**
 * Small badge with a consistent shape across the app: a well with neutral
 * words. No coloured dot: the words say the state.
 */
export function Badge({
  children,
  title,
  className,
}: {
  children: React.ReactNode;
  /** Extra class, for callers that style or find a particular badge. */
  className?: string;
  /** Native tooltip, for badges worth spelling out. */
  title?: string;
}): React.ReactElement {
  return (
    <span className={className ? `badge ${className}` : "badge"} title={title}>
      {children}
    </span>
  );
}
