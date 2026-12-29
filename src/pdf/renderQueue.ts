/** Rejection reason for a request that was cancelled before its job started. */
export class RenderCancelled extends Error {
  constructor() {
    super('Render cancelled');
    this.name = 'RenderCancelled';
  }
}

export type QueuedRequest<T> = { promise: Promise<T>; cancel: () => void };

type Job<T> = {
  key: string;
  run: () => Promise<T>;
  promise: Promise<T>;
  resolve: (value: T) => void;
  reject: (reason: unknown) => void;
  holders: number;
  priority: number;
  order: number;
  started: boolean;
};

/**
 * Runs expensive jobs one at a time, most important first.
 *
 * Page renders all go through one native queue anyway. Ordering them here
 * means the page the user is looking at is rendered before pages that were
 * only scrolled past, and renders nobody is waiting for any more never start.
 *
 * - Requests with the same key share one job, so a file is never rendered
 *   (or read) while another render of it is still writing.
 * - Higher priority first; among equals the most recent request first.
 * - Cancelling the last request for a job that has not started removes it.
 */
export class RenderQueue<T> {
  private readonly jobs = new Map<string, Job<T>>();
  private waiting: Job<T>[] = [];
  private running = false;
  private scheduled = false;
  private counter = 0;

  /** True while a job for this key is waiting or running. */
  has(key: string): boolean {
    return this.jobs.has(key);
  }

  request(key: string, run: () => Promise<T>, priority = 0): QueuedRequest<T> {
    let job = this.jobs.get(key);
    if (job) {
      job.priority = Math.max(job.priority, priority);
      job.order = ++this.counter;
    } else {
      let resolve!: (value: T) => void;
      let reject!: (reason: unknown) => void;
      const promise = new Promise<T>((res, rej) => {
        resolve = res;
        reject = rej;
      });
      // Callers that cancelled no longer listen; keep that from being reported
      // as an unhandled rejection.
      promise.catch(() => undefined);
      job = { key, run, promise, resolve, reject, holders: 0, priority, order: ++this.counter, started: false };
      this.jobs.set(key, job);
      this.waiting.push(job);
      this.schedule();
    }
    job.holders += 1;

    const target = job;
    let cancelled = false;
    return {
      promise: target.promise,
      cancel: () => {
        if (cancelled) return;
        cancelled = true;
        target.holders -= 1;
        if (target.holders > 0 || target.started) return;
        this.drop(target);
      },
    };
  }

  /** Drops every job that has not started. The running one finishes. */
  clear(): void {
    for (const job of [...this.waiting]) this.drop(job);
  }

  private drop(job: Job<T>): void {
    if (this.jobs.get(job.key) === job) this.jobs.delete(job.key);
    this.waiting = this.waiting.filter((other) => other !== job);
    job.reject(new RenderCancelled());
  }

  // Starting on a microtask lets a burst of requests made in one go (a screen
  // of pages mounting) be ordered before the first one starts.
  private schedule(): void {
    if (this.scheduled || this.running) return;
    this.scheduled = true;
    Promise.resolve().then(() => {
      this.scheduled = false;
      this.pump();
    });
  }

  private pump(): void {
    if (this.running || this.waiting.length === 0) return;
    let next = this.waiting[0];
    for (const job of this.waiting) {
      if (job.priority > next.priority || (job.priority === next.priority && job.order > next.order)) next = job;
    }
    this.waiting = this.waiting.filter((job) => job !== next);
    next.started = true;
    this.running = true;

    const done = () => {
      if (this.jobs.get(next.key) === next) this.jobs.delete(next.key);
      this.running = false;
      this.pump();
    };
    let work: Promise<T>;
    try {
      work = next.run();
    } catch (error) {
      work = Promise.reject(error);
    }
    work.then(
      (value) => {
        next.resolve(value);
        done();
      },
      (error) => {
        next.reject(error);
        done();
      },
    );
  }
}
