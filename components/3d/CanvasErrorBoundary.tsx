"use client"

import React from "react"
import { AlertTriangle, RotateCcw } from "lucide-react"

type CanvasErrorBoundaryProps = {
  children: React.ReactNode
}

type CanvasErrorBoundaryState = {
  error: Error | null
  resetKey: number
}

export class CanvasErrorBoundary extends React.Component<
  CanvasErrorBoundaryProps,
  CanvasErrorBoundaryState
> {
  state: CanvasErrorBoundaryState = {
    error: null,
    resetKey: 0,
  }

  static getDerivedStateFromError(
    error: Error
  ): Partial<CanvasErrorBoundaryState> {
    return { error }
  }

  componentDidCatch(error: Error) {
    console.error("3D preview crashed:", error)
  }

  private handleReset = () => {
    this.setState((current) => ({
      error: null,
      resetKey: current.resetKey + 1,
    }))
  }

  render() {
    if (this.state.error) {
      return (
        <div
          role="alert"
          className="flex h-full w-full flex-col items-center justify-center gap-3 bg-preview-background p-6 text-center text-white"
        >
          <div className="flex size-10 items-center justify-center rounded-full bg-destructive/15 text-destructive">
            <AlertTriangle aria-hidden="true" className="size-5" />
          </div>
          <div className="grid max-w-sm gap-1">
            <p className="text-sm font-semibold">3D preview unavailable</p>
            <p className="text-xs leading-5 text-white/70">
              {this.state.error.message ||
                "WebGL could not initialize or recovered from an unexpected error."}
            </p>
          </div>
          <button
            type="button"
            onClick={this.handleReset}
            className="inline-flex h-9 items-center gap-1.5 rounded-lg border border-white/15 bg-white/10 px-3.5 text-xs font-medium text-white transition-colors hover:bg-white/15 focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-white"
          >
            <RotateCcw aria-hidden="true" className="size-3.5" />
            Reload preview
          </button>
        </div>
      )
    }

    return (
      <React.Fragment key={this.state.resetKey}>
        {this.props.children}
      </React.Fragment>
    )
  }
}
