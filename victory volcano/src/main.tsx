import React from "react";
import ReactDOM from "react-dom/client";
import { installStorage } from "./lib/storage";
// App.jsx is the legacy JS component (allowJs), migrated to TS incrementally.
import VictoryVolcano from "./App.jsx";

// Install the window.storage persistence seam before the app reads from it.
installStorage();

// App-wide error boundary: a single component error shows a friendly recovery screen
// instead of a blank white page (which is what "the site crashed" looked like).
class ErrorBoundary extends React.Component<
  { children: React.ReactNode },
  { error: Error | null }
> {
  constructor(props: { children: React.ReactNode }) {
    super(props);
    this.state = { error: null };
  }
  static getDerivedStateFromError(error: Error) {
    return { error };
  }
  componentDidCatch(error: Error, info: React.ErrorInfo) {
    console.error("Victory Volcano crashed:", error, info);
  }
  render() {
    if (this.state.error) {
      return (
        <div style={{ minHeight: "100vh", display: "flex", alignItems: "center", justifyContent: "center", fontFamily: "Poppins, system-ui, sans-serif", background: "#fdf8f4", padding: 24, textAlign: "center" }}>
          <div style={{ maxWidth: 460 }}>
            <div style={{ fontSize: 48, marginBottom: 12 }}>🌋</div>
            <h1 style={{ fontSize: 22, fontWeight: 800, color: "#24242d", margin: "0 0 8px" }}>Something went wrong</h1>
            <p style={{ color: "#777", fontSize: 14, lineHeight: 1.6, margin: "0 0 20px" }}>
              The page hit an unexpected error. Reloading usually fixes it — your data is safe.
            </p>
            <button onClick={() => window.location.reload()}
              style={{ background: "#e73835", color: "#fff", border: "none", borderRadius: 11, padding: "12px 24px", fontSize: 15, fontWeight: 700, fontFamily: "inherit", cursor: "pointer" }}>
              Reload
            </button>
            <pre style={{ marginTop: 20, fontSize: 11, color: "#aaa", whiteSpace: "pre-wrap", wordBreak: "break-word" }}>{String(this.state.error?.message || this.state.error)}</pre>
          </div>
        </div>
      );
    }
    return this.props.children;
  }
}

ReactDOM.createRoot(document.getElementById("root") as HTMLElement).render(
  <React.StrictMode>
    <ErrorBoundary>
      <VictoryVolcano />
    </ErrorBoundary>
  </React.StrictMode>,
);
