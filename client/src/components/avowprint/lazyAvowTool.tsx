import React, { Component, lazy, Suspense, type ComponentType, type ReactNode } from "react";

class AvowToolErrorBoundary extends Component<{ label: string; children: ReactNode }, { failed: boolean }> {
  state = { failed: false };

  static getDerivedStateFromError() { return { failed: true }; }

  render() {
    if (this.state.failed) return <div role="alert" className="rounded-lg border border-border bg-card p-4 text-sm text-card-foreground">
      <p>{this.props.label} could not open.</p>
      <p className="mt-2">This page was not reloaded and no action was retried. Save any available draft edits before manually refreshing the page to load the latest code.</p>
    </div>;
    return this.props.children;
  }
}

/** Call only at module scope: a deferred tool must not remount on editor updates. */
export function lazyAvowTool<T extends ComponentType<any>>(label: string, load: () => Promise<{ default: T }>): ComponentType<React.ComponentProps<T>> {
  // React.lazy preserves the loaded component's props; the cast only bridges
  // React's generic PropsWithoutRef typing, not a different component contract.
  const Tool = lazy(load) as ComponentType<React.ComponentProps<T>>;
  return function DeferredAvowTool(props: React.ComponentProps<T>) {
    return <AvowToolErrorBoundary label={label}>
      <Suspense fallback={<p role="status" className="p-4 text-sm text-muted-foreground">Opening {label.toLowerCase()}…</p>}>
        <Tool {...props} />
      </Suspense>
    </AvowToolErrorBoundary>;
  };
}
