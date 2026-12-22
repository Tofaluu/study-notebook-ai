import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import type { Chat } from './db';
import { createCloudSync, worthKeeping, type SyncStatus } from './sync';

const chat = (id: string, title = id): Chat => ({ id, title, createdAt: 1, updatedAt: 1, history: [], sources: [], tabs: [], activeTabId: '' });

describe('createCloudSync', () => {
  let cloud: Map<string, string>;
  let offline: boolean;
  let statuses: SyncStatus[];
  const upsert = vi.fn();
  const make = () =>
    createCloudSync(
      {
        upsert: async (chats) => {
          upsert(chats.map((c) => c.id));
          if (offline) throw new Error('offline');
          chats.forEach((c) => cloud.set(c.id, c.title));
        },
        remove: async (ids) => {
          if (offline) throw new Error('offline');
          ids.forEach((id) => cloud.delete(id));
        },
      },
      (status) => statuses.push(status),
      1000,
    );

  beforeEach(() => {
    vi.useFakeTimers();
    vi.spyOn(console, 'error').mockImplementation(() => {});
    cloud = new Map();
    offline = false;
    statuses = [];
    upsert.mockClear();
  });
  afterEach(() => {
    vi.useRealTimers();
    vi.restoreAllMocks();
  });

  it('sends only what changed', async () => {
    const sync = make();
    const [a, b] = [chat('a'), chat('b')];
    sync.loaded([a, b]);
    await sync.save([a, chat('b', 'renamed')]);
    expect(upsert.mock.calls).toEqual([[['b']]]);
  });

  it('keeps trying after a failed save, with the newest version', async () => {
    const sync = make();
    offline = true;
    await sync.save([chat('a', 'first')]);
    await sync.save([chat('a', 'second')]);
    expect(statuses).toEqual(['failed', 'failed']);
    offline = false;
    await vi.advanceTimersByTimeAsync(1000);
    expect(cloud.get('a')).toBe('second');
    expect(statuses.at(-1)).toBe('saved');
  });

  it('retries a failed delete', async () => {
    const sync = make();
    await sync.save([chat('a'), chat('b')]);
    offline = true;
    await sync.save([]);
    offline = false;
    await vi.advanceTimersByTimeAsync(1000);
    expect(cloud.size).toBe(0);
  });

  it('includes edits made while a save is on its way', async () => {
    const sync = make();
    const first = sync.save([chat('a', 'first')]);
    void sync.save([chat('a', 'second')]);
    await first;
    expect(cloud.get('a')).toBe('second');
  });
});

it('worthKeeping skips notebooks that were never touched', () => {
  expect(worthKeeping([chat('demo'), { ...chat('mine'), updatedAt: 5 }]).map((c) => c.id)).toEqual(['mine']);
});
