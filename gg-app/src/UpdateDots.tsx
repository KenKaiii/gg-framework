/** The logo's row of dots, as many lit as the download has done. */
export const UPDATE_DOTS = 10;

export function UpdateDots({ percent }: { readonly percent: number }): React.ReactElement {
  const p = Math.max(0, Math.min(100, percent));
  const lit = Math.floor((p / 100) * UPDATE_DOTS);
  return (
    <span className="update-dots" aria-hidden="true">
      {Array.from({ length: UPDATE_DOTS }, (_, i) => (
        <i key={i} data-on={i < lit || undefined} data-next={(i === lit && p < 100) || undefined} />
      ))}
    </span>
  );
}
