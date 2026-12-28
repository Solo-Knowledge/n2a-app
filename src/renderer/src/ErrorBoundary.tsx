import { Component, type ErrorInfo, type ReactNode } from "react";
import { api, errorText } from "./api";
import { reportError } from "./report";

type State = { failed: boolean; openError: string | null };

/** Replaces a blank window with a screen that says what happened. It does not use `useUi`: the provider sits inside it. */
export class ErrorBoundary extends Component<{ children: ReactNode }, State> {
  state: State = { failed: false, openError: null };

  static getDerivedStateFromError(): Partial<State> {
    return { failed: true };
  }

  componentDidCatch(e: unknown, info: ErrorInfo) {
    reportError("render", e, info.componentStack);
  }

  render() {
    if (!this.state.failed) return this.props.children;
    return (
      <main className="setup">
        <h1>Giao diện gặp lỗi</h1>
        <p>Hàng chờ vẫn chạy ở nền. Lỗi đã được ghi vào log.</p>
        <div>
          <button className="primary" onClick={() => window.location.reload()}>Tải lại</button>{" "}
          <button
            onClick={() =>
              api.openLogFolder().then(
                () => this.setState({ openError: null }),
                (e: unknown) => this.setState({ openError: errorText(e) }),
              )
            }
          >
            Mở thư mục log
          </button>
        </div>
        {this.state.openError && <p role="alert">{this.state.openError}</p>}
      </main>
    );
  }
}
