import { Component, type ReactNode } from "react";
import { Button } from "@/components/ui/button";

/** Keep history and the preserved QA archive usable if reporting rendering fails.
 * Do not log the response or customer records from this recovery boundary. */
export default class CallPerformanceBoundary extends Component<
  { children: ReactNode },
  { failed: boolean }
> {
  state = { failed: false };
  static getDerivedStateFromError() {
    return { failed: true };
  }
  render() {
    if (this.state.failed)
      return (
        <section
          role="alert"
          className="rounded-xl border border-border bg-card p-4 text-card-foreground"
        >
          <h2 className="font-semibold">Performance view could not render</h2>
          <p className="mt-2 text-sm text-muted-foreground">
            No substitute counts are shown. Retry the view; preserved Call
            Quality and authorized history remain available below.
          </p>
          <Button
            variant="outline"
            className="mt-3"
            onClick={() => this.setState({ failed: false })}
          >
            Retry performance view
          </Button>
        </section>
      );
    return this.props.children;
  }
}
