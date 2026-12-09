import { Component, type ReactNode } from "react";
import { markAppReady } from "./boot";

interface Props {
  children: ReactNode;
}

interface State {
  error: Error | null;
  copied: boolean;
  details: boolean;
}

/** Last-resort catch for render errors in the app shell. Without it a single
 *  render throw unmounts the whole tree and leaves a blank window. Logging is
 *  handled by the root's `onCaughtError` option (see main.tsx). */
export class AppErrorBoundary extends Component<Props, State> {
  override state: State = { error: null, copied: false, details: false };

  static getDerivedStateFromError(error: unknown): Partial<State> {
    return { error: error instanceof Error ? error : new Error(String(error)) };
  }

  // Lift the launch splash so the crash card shows.
  override componentDidCatch(): void {
    markAppReady();
  }

  private copy = (): void => {
    const { error } = this.state;
    if (!error) return;
    const text = [error.message || String(error), error.stack].filter(Boolean).join("\n\n");
    void navigator.clipboard
      ?.writeText(text)
      .then(() => this.setState({ copied: true }))
      .catch(() => {});
  };

  override render(): ReactNode {
    const { error, copied, details } = this.state;
    if (!error) return this.props.children;
    // Plain markup and the app's own keys only: whatever threw may be anywhere else.
    return (
      <div className="app-crash" data-tauri-drag-region>
        <div className="app-crash-card" role="alert">
          <span className="app-crash-mark" aria-hidden="true">
            ░▒▓ ✕ ▓▒░
          </span>
          <h1 className="app-crash-title">This window hit a problem</h1>
          <p className="app-crash-body">
            Your chats are saved. Reload to pick up where you left off.
          </p>
          <div className="app-crash-acts">
            <button type="button" className="key primary" onClick={() => window.location.reload()}>
              Reload window
            </button>
            <button type="button" className="key" onClick={this.copy}>
              {copied ? "Copied" : "Copy error"}
            </button>
          </div>
          {/* Below the centred card, in room of its own: opening it moves nothing above. */}
          <div className="app-crash-more">
            <button
              type="button"
              className="app-crash-toggle"
              aria-expanded={details}
              aria-controls="app-crash-details"
              onClick={() => this.setState({ details: !details })}
            >
              {details ? "Hide error details" : "Error details"}
            </button>
            <pre id="app-crash-details" className="app-crash-details" hidden={!details}>
              {error.message || String(error)}
            </pre>
          </div>
        </div>
      </div>
    );
  }
}
