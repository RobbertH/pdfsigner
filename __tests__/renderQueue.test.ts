import { RenderCancelled, RenderQueue } from '@/pdf/renderQueue';

type Deferred<T> = { promise: Promise<T>; resolve: (value: T) => void; reject: (reason: unknown) => void };

function deferred<T>(): Deferred<T> {
  let resolve!: (value: T) => void;
  let reject!: (reason: unknown) => void;
  const promise = new Promise<T>((res, rej) => {
    resolve = res;
    reject = rej;
  });
  return { promise, resolve, reject };
}

/** Lets queued microtasks (and the promise chains they start) run. */
const flush = async () => {
  for (let i = 0; i < 10; i++) await Promise.resolve();
};

/** A job that records when it starts and finishes when told to. */
function tracker() {
  const started: string[] = [];
  const pending = new Map<string, Deferred<string>>();
  const job = (key: string) => () => {
    started.push(key);
    const d = deferred<string>();
    pending.set(key, d);
    return d.promise;
  };
  const finish = (key: string) => pending.get(key)!.resolve(`done ${key}`);
  return { started, job, finish };
}

describe('RenderQueue', () => {
  it('runs one job at a time', async () => {
    const queue = new RenderQueue<string>();
    const { started, job, finish } = tracker();
    const a = queue.request('a', job('a'));
    const b = queue.request('b', job('b'));
    await flush();
    expect(started).toHaveLength(1);
    finish(started[0]);
    await flush();
    expect(started).toHaveLength(2);
    finish(started[1]);
    await expect(a.promise).resolves.toBe('done a');
    await expect(b.promise).resolves.toBe('done b');
  });

  it('starts with the highest priority, and the newest request among equals', async () => {
    const queue = new RenderQueue<string>();
    const { started, job, finish } = tracker();
    queue.request('old', job('old'));
    queue.request('new', job('new'));
    queue.request('important', job('important'), 5);
    await flush();
    expect(started).toEqual(['important']);
    finish('important');
    await flush();
    expect(started).toEqual(['important', 'new']);
    finish('new');
    await flush();
    expect(started).toEqual(['important', 'new', 'old']);
  });

  it('shares one job between requests for the same key', async () => {
    const queue = new RenderQueue<string>();
    const { started, job, finish } = tracker();
    const first = queue.request('a', job('a'));
    const second = queue.request('a', job('a'));
    expect(queue.has('a')).toBe(true);
    await flush();
    expect(started).toEqual(['a']);
    // Still the same job while it is running.
    const third = queue.request('a', job('a'));
    finish('a');
    await expect(first.promise).resolves.toBe('done a');
    await expect(second.promise).resolves.toBe('done a');
    await expect(third.promise).resolves.toBe('done a');
    expect(started).toEqual(['a']);
    expect(queue.has('a')).toBe(false);
  });

  it('raises the priority of a waiting job when it is requested again', async () => {
    const queue = new RenderQueue<string>();
    const { started, job, finish } = tracker();
    queue.request('running', job('running'));
    await flush();
    queue.request('a', job('a'));
    queue.request('b', job('b'), 1);
    queue.request('a', job('a'), 2);
    finish('running');
    await flush();
    expect(started).toEqual(['running', 'a']);
  });

  it('drops a job nobody waits for any more', async () => {
    const queue = new RenderQueue<string>();
    const { started, job, finish } = tracker();
    queue.request('running', job('running'));
    await flush();
    const dropped = queue.request('dropped', job('dropped'));
    const kept = queue.request('kept', job('kept'));
    dropped.cancel();
    dropped.cancel(); // Cancelling twice is harmless.
    await expect(dropped.promise).rejects.toBeInstanceOf(RenderCancelled);
    expect(queue.has('dropped')).toBe(false);
    finish('running');
    await flush();
    finish('kept');
    await expect(kept.promise).resolves.toBe('done kept');
    expect(started).toEqual(['running', 'kept']);
  });

  it('keeps a job while another request still wants it', async () => {
    const queue = new RenderQueue<string>();
    const { started, job, finish } = tracker();
    queue.request('running', job('running'));
    await flush();
    const first = queue.request('a', job('a'));
    const second = queue.request('a', job('a'));
    first.cancel();
    finish('running');
    await flush();
    finish('a');
    await expect(second.promise).resolves.toBe('done a');
    expect(started).toEqual(['running', 'a']);
  });

  it('lets a running job finish when it is cancelled', async () => {
    const queue = new RenderQueue<string>();
    const { started, job, finish } = tracker();
    const a = queue.request('a', job('a'));
    await flush();
    a.cancel();
    expect(queue.has('a')).toBe(true);
    // A new request for the same key joins the job that is still running.
    const again = queue.request('a', job('a'));
    finish('a');
    await expect(again.promise).resolves.toBe('done a');
    expect(started).toEqual(['a']);
  });

  it('clears everything that has not started', async () => {
    const queue = new RenderQueue<string>();
    const { started, job, finish } = tracker();
    const running = queue.request('running', job('running'));
    await flush();
    const waiting = queue.request('waiting', job('waiting'));
    queue.clear();
    await expect(waiting.promise).rejects.toBeInstanceOf(RenderCancelled);
    finish('running');
    await expect(running.promise).resolves.toBe('done running');
    await flush();
    expect(started).toEqual(['running']);
  });

  it('carries on after a job fails, whether it rejects or throws', async () => {
    const queue = new RenderQueue<string>();
    const rejected = queue.request('rejects', () => Promise.reject(new Error('no')));
    const thrown = queue.request('throws', () => {
      throw new Error('boom');
    });
    const fine = queue.request('fine', () => Promise.resolve('ok'), -1);
    await expect(rejected.promise).rejects.toThrow('no');
    await expect(thrown.promise).rejects.toThrow('boom');
    await expect(fine.promise).resolves.toBe('ok');
    expect(queue.has('rejects')).toBe(false);
  });
});
