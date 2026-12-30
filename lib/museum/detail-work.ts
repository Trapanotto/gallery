// One continuation per rendered frame or slow-frame fallback. A job that needs another slice
// joins the back of the queue, so a large texture cannot starve terrain work.
export class DetailWork {
  private waiting: Array<(live: boolean) => void> = [];
  private closed = false;
  private deadline = 0;
  private timer?: ReturnType<typeof setTimeout>;

  private readonly now: () => number;

  constructor(now: () => number = () => performance.now()) {
    this.now = now;
  }

  get exhausted() { return this.closed || this.now() >= this.deadline; }

  next(): Promise<boolean> {
    if (this.closed) return Promise.resolve(false);
    return new Promise(resolve => {
      this.waiting.push(resolve);
      this.scheduleFallback();
    });
  }

  // GPU-bound browsers can go seconds between animation frames. A short
  // timer job lets CPU conversions progress while the GPU is busy.
  private scheduleFallback() {
    if (this.timer !== undefined || !this.waiting.length) return;
    this.timer = setTimeout(() => {
      this.timer = undefined;
      if (typeof document === 'undefined' || !document.hidden) this.pump(1);
      // Hidden tabs resume via the first visible frame, without timer polling.
    }, 64);
  }

  pump(budgetMs: number): boolean {
    const resume = this.waiting.shift();
    if (!resume) return false;
    clearTimeout(this.timer);
    this.timer = undefined;
    this.scheduleFallback();
    this.deadline = this.now() + budgetMs;
    resume(true);
    return true;
  }

  async chunks(count: number, size: number, fill: (start: number, end: number) => void) {
    for (let start = 0; start < count; start += size) {
      if ((start === 0 || this.exhausted) && !await this.next()) return false;
      fill(start, Math.min(count, start + size));
    }
    return true;
  }

  dispose() {
    this.closed = true;
    clearTimeout(this.timer);
    for (const resume of this.waiting.splice(0)) resume(false);
  }
}
