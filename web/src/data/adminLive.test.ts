import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

type Handler = () => void;
const subscriptions: { filter: unknown; handler: Handler }[] = [];
const removed: unknown[] = [];

vi.mock('../lib/supabase', () => ({
  supabase: {
    channel: (name: string) => {
      const channel = {
        name,
        on: (_type: string, filter: unknown, handler: Handler) => {
          subscriptions.push({ filter, handler });
          return channel;
        },
        subscribe: () => channel,
      };
      return channel;
    },
    removeChannel: (channel: unknown) => {
      removed.push(channel);
      return Promise.resolve('ok');
    },
  },
}));

const { watchAdminOrders } = await import('./adminLive');

// Vitest runs in Node, so stand in for the bits of `document` the watcher uses.
const doc = Object.assign(new EventTarget(), { visibilityState: 'visible' as DocumentVisibilityState });
const becomeVisible = () => {
  doc.visibilityState = 'visible';
  doc.dispatchEvent(new Event('visibilitychange'));
};
const orderChanged = () => subscriptions.forEach((s) => s.handler());

describe('watchAdminOrders', () => {
  beforeEach(() => {
    vi.useFakeTimers();
    vi.stubGlobal('document', doc);
    subscriptions.length = 0;
    removed.length = 0;
  });
  afterEach(() => {
    vi.useRealTimers();
    vi.unstubAllGlobals();
  });

  it('listens to new and changed orders, not deleted ones', () => {
    const stop = watchAdminOrders(() => {});
    expect(subscriptions.map((s) => s.filter)).toEqual([
      { event: 'INSERT', schema: 'public', table: 'orders' },
      { event: 'UPDATE', schema: 'public', table: 'orders' },
    ]);
    stop();
  });

  it('reloads once after a burst of order changes', () => {
    const onChange = vi.fn();
    const stop = watchAdminOrders(onChange);
    orderChanged();
    orderChanged();
    orderChanged();
    expect(onChange).not.toHaveBeenCalled();
    vi.advanceTimersByTime(500);
    expect(onChange).toHaveBeenCalledTimes(1);
    stop();
  });

  it('reloads when the tab becomes visible again', () => {
    const onChange = vi.fn();
    const stop = watchAdminOrders(onChange);
    becomeVisible();
    vi.advanceTimersByTime(500);
    expect(onChange).toHaveBeenCalledTimes(1);
    stop();
  });

  it('does not reload when the tab is hidden', () => {
    const onChange = vi.fn();
    const stop = watchAdminOrders(onChange);
    doc.visibilityState = 'hidden';
    doc.dispatchEvent(new Event('visibilitychange'));
    vi.advanceTimersByTime(500);
    expect(onChange).not.toHaveBeenCalled();
    stop();
  });

  it('stops listening and drops a pending reload when stopped', () => {
    const onChange = vi.fn();
    const stop = watchAdminOrders(onChange);
    orderChanged();
    stop();
    becomeVisible();
    vi.advanceTimersByTime(500);
    expect(onChange).not.toHaveBeenCalled();
    expect(removed).toHaveLength(1);
  });
});
