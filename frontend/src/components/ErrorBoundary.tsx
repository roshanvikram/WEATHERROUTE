import { Component, type ErrorInfo, type ReactNode } from 'react'
import { ErrorBanner } from './ui'

interface State { error: Error | null }

export class ErrorBoundary extends Component<{ children: ReactNode; resetKey?: string }, State> {
  state: State = { error: null }

  static getDerivedStateFromError(error: Error): State { return { error } }

  componentDidCatch(error: Error, info: ErrorInfo) { console.error('UI error', error, info.componentStack) }

  componentDidUpdate(prev: { resetKey?: string }) {
    if (prev.resetKey !== this.props.resetKey && this.state.error) this.setState({ error: null })
  }

  render() {
    if (this.state.error)
      return (
        <div className="p-6">
          <ErrorBanner title="This view failed to render"
            message={`${this.state.error.message}. Other pages still work; try again or go back.`}
            onRetry={() => this.setState({ error: null })} />
        </div>
      )
    return this.props.children
  }
}
