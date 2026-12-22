import { describe, expect, it } from 'vitest';
import type { Chat } from './db';
import { applyChanges, createChangeTracker, takeIn } from './shared-notebooks';

const chat = (id: string, over: Partial<Chat> = {}): Chat => ({
  id, title: id, createdAt: 1, updatedAt: 1, history: [], sources: [], activeTabId: 'chat',
  tabs: [{ id: 'chat', type: 'chat', title: 'Chat' }], ...over,
});
const ids = (chats: Chat[]) => chats.map(({ id }) => id);

describe('two tabs on one set of notebooks', () => {
  it('keeps a notebook made in each', () => {
    const demo = chat('demo');
    const [a, b] = [createChangeTracker(), createChangeTracker()];
    a.reset([demo]);
    b.reset([demo]);
    let stored = applyChanges([demo], a.take([chat('alpha'), demo]));
    stored = applyChanges(stored, b.take([chat('beta'), demo]));
    expect(ids(stored)).toEqual(['beta', 'alpha', 'demo']);
  });

  it('does not bring back a notebook the other tab deleted', () => {
    const [one, two] = [chat('one'), chat('two')];
    const tracker = createChangeTracker();
    tracker.reset([one, two]);
    expect(ids(applyChanges([two], tracker.take([one, { ...two, title: 'renamed' }])))).toEqual(['two']);
  });

  it('sends a failed save again', () => {
    const tracker = createChangeTracker();
    tracker.reset([chat('old')]);
    const next = [chat('new')];
    const changes = tracker.take(next);
    tracker.putBack(changes);
    expect(tracker.take(next)).toEqual(changes);
    expect(tracker.take(next)).toEqual({ changed: [], removed: [] });
  });
});

describe('takeIn', () => {
  const page = { id: 'c', type: 'concept', title: 'C' } as Chat['tabs'][number];
  const mine = chat('n', { updatedAt: 5, activeTabId: 'c', tabs: [...chat('n').tabs, page] });
  const state = { chats: [mine], activeChatId: 'n' };

  it('takes newer content but stays on the page being read', () => {
    const [taken] = takeIn(state, { changed: [{ ...mine, title: 'renamed', updatedAt: 6, activeTabId: 'chat' }], removed: [] }).chats;
    expect(taken).toMatchObject({ title: 'renamed', activeTabId: 'c' });
  });

  it('ignores an older copy, and moves on when the open notebook is deleted', () => {
    expect(takeIn(state, { changed: [{ ...mine, title: 'old', updatedAt: 4 }], removed: [] }).chats[0].title).toBe('n');
    expect(takeIn(state, { changed: [chat('other')], removed: ['n'] })).toMatchObject({ activeChatId: 'other' });
  });
});
