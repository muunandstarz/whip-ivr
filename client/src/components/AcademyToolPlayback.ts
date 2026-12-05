import { TOOL_MAX_SEGMENT_SECONDS } from "@shared/academyToolsCatalog";
/** Native media events only. This records playback, never attention or presence. */
export class ToolPlaybackTracker {
  private anchor: { position: number; at: number } | null = null;
  private pending: [number, number] | null = null;
  constructor(private duration: number) {}
  reset(position?: number, at?: number) {
    this.anchor = position !== undefined && at !== undefined ? { position, at } : null;
  }
  sample(position: number, at: number, playing: boolean, seeking: boolean, rate: number): [number, number] | null {
    const previous = this.anchor;
    this.anchor = { position, at };
    if (!previous || !playing || seeking || !Number.isFinite(position) || rate <= 0 || rate > 2) return this.take();
    const elapsed = (at - previous.at) / 1000;
    const delta = position - previous.position;
    if (elapsed < 0 || elapsed > 6 || delta <= 0 || delta > elapsed * rate + 0.4 || position > this.duration + 0.1) return this.take();
    const interval: [number, number] = [previous.position, Math.min(position, this.duration)];
    if (this.pending && Math.abs(this.pending[1] - interval[0]) < 0.1 && interval[1] - this.pending[0] <= TOOL_MAX_SEGMENT_SECONDS) {
      this.pending[1] = interval[1];
    } else {
      const old = this.take();
      this.pending = interval;
      if (old) return old;
    }
    return this.pending && this.pending[1] - this.pending[0] >= 4 ? this.take() : null;
  }
  take() { const value = this.pending; this.pending = null; return value; }
}
