import '@fontsource-variable/archivo/wdth.css'
import React from 'react'
import ReactDOM from 'react-dom/client'
import App from './App'
import './index.css'

class ErrorBoundary extends React.Component<
  { children: React.ReactNode },
  { error: string | null }
> {
  constructor(props: { children: React.ReactNode }) {
    super(props)
    this.state = { error: null }
  }
  componentDidCatch(error: Error, info: React.ErrorInfo) {
    console.error('[ErrorBoundary]', error, info)
    document.getElementById('boot')?.remove()
    this.setState({ error: `${error.name}: ${error.message}` })
  }
  static getDerivedStateFromError(error: Error) {
    return { error: `${error.name}: ${error.message}` }
  }
  render() {
    if (this.state.error) {
      return (
        <div style={{
          color: '#F08072', background: '#0B0B0C', padding: '40px',
          fontFamily: 'monospace', fontSize: '14px', minHeight: '100vh',
          display: 'flex', flexDirection: 'column', gap: '12px'
        }}>
          <div style={{ color: '#F0B45A', fontSize: '18px', fontWeight: 'bold' }}>
            SkyLife hit a render error
          </div>
          <div>{this.state.error}</div>
          <div style={{ color: '#666', fontSize: '12px' }}>
            Check the DevTools Console for full stack trace.
          </div>
        </div>
      )
    }
    return this.props.children
  }
}

const rootEl = document.getElementById('root')
if (!rootEl) {
  document.body.innerHTML = '<div style="color:red;padding:20px">ERROR: #root element not found</div>'
} else {
  ReactDOM.createRoot(rootEl).render(
    <React.StrictMode>
      <ErrorBoundary>
        <App />
      </ErrorBoundary>
    </React.StrictMode>
  )
}
