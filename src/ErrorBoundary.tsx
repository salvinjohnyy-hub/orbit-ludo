import { Component, type ErrorInfo, type ReactNode } from 'react'

type State = { error: Error | null }

// If something in the app crashes, show the reason instead of a white screen.
export default class ErrorBoundary extends Component<{ children: ReactNode }, State> {
  state: State = { error: null }

  static getDerivedStateFromError(error: Error): State {
    return { error }
  }

  componentDidCatch(error: Error, info: ErrorInfo) {
    console.error('Orbit Ludo crashed:', error, info.componentStack)
  }

  render() {
    if (!this.state.error) return this.props.children

    return (
      <div style={{ maxWidth: 520, margin: '40px auto', padding: 20, fontFamily: 'system-ui, sans-serif' }}>
        <h2 style={{ marginTop: 0 }}>Oops, something went wrong</h2>
        <p>
          Please reload the page. If it keeps happening, send this text to
          Salu:
        </p>
        <pre
          style={{
            whiteSpace: 'pre-wrap',
            wordBreak: 'break-word',
            background: '#f3f4fa',
            padding: 12,
            borderRadius: 10,
            fontSize: 13
          }}
        >
          {String(this.state.error.stack || this.state.error.message).slice(0, 900)}
        </pre>
        <button
          type="button"
          onClick={() => window.location.reload()}
          style={{ padding: '10px 18px', borderRadius: 10, border: 0, background: '#6c5ce7', color: '#fff', fontWeight: 700 }}
        >
          Reload
        </button>
      </div>
    )
  }
}
