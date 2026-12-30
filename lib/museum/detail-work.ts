// One continuation per rendered frame. A conversion that needs another slice
// joins the back of the queue, so a large texture cannot starve terrain work.
export class DetailWork {
  private waiting: Array<(live: boolean) => void> = [];
  private closed = false;
  private deadline = 0;

  private readonly now: () => number;

  constructor(now: () => number = () => performance.now()) {
    this.now = now;
  }

  get exhausted() { return this.closed || this.now() >= this.deadline; }

  next(): Promise<boolean> {
    if (this.closed) return Promise.resolve(false);
    return new Promise(resolve => this.waiting.push(resolve));
  }

  pump(budgetMs: number): boolean {
    const resume = this.waiting.shift();
    if (!resume) return false;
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
    for (const resume of this.waiting.splice(0)) resume(false);
  }
}
