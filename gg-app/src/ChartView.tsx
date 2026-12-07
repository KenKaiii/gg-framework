import { useMemo } from "react";
import { ChatChart } from "./ChatChart";
import { CodeBlock } from "./CodeBlock";
import { CodePreview } from "./CodePreview";
import { DRAWN_CHART_TYPES, parseChart } from "./chat-chart";

/**
 * A finished chart fence, loaded on demand: drawn when it can be, with Preview
 * and Code tabs. A ```chart that can't be drawn says why above its code; a fence
 * merely named like a type (```line) that isn't a chart stays code.
 */
export default function ChartView({
  language,
  source,
  children,
}: {
  readonly language: string;
  readonly source: string;
  /** The fence's highlighted `<code>` element. */
  readonly children?: React.ReactNode;
}): React.ReactElement {
  const parsed = useMemo(() => parseChart(source, language), [source, language]);
  const code = <CodeBlock>{children}</CodeBlock>;
  if (!parsed.ok) {
    if (language !== "chart") return code;
    return (
      <>
        <p className="code-note" role="note">
          Couldn't draw this chart. {parsed.error}
        </p>
        {code}
      </>
    );
  }
  const { spec } = parsed;
  if (!DRAWN_CHART_TYPES.has(spec.type)) {
    return (
      <>
        <p className="code-note" role="note">
          Can't draw {spec.type} charts yet, so here is the data.
        </p>
        {code}
      </>
    );
  }
  return (
    <CodePreview
      kind="chart"
      language="chart"
      title={spec.title || "Chart"}
      preview={(fill) => <ChatChart spec={spec} fill={fill} />}
    >
      {children}
    </CodePreview>
  );
}
