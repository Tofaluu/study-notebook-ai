import { useCallback, useMemo, useRef, useState } from 'react';
import type { Chat } from '@/lib/db';
import { stepInto, type Place, type Step } from '@/lib/trail';

/**
 * The pages opened one from another, ending at the one being read. Going anywhere else, such as to another tab, leaves
 * the trail and starts a new one there.
 */
export function useTrail(chat: Chat | null) {
  const [trail, setTrail] = useState<{ chatId: string; steps: Step[] } | null>(null);
  const leftAt = useRef<Place | undefined>(undefined);

  const { id: chatId, activeTabId, tabs } = chat ?? {};
  const steps = useMemo<Step[]>(() => {
    if (!activeTabId) return [];
    const isCurrent = trail?.chatId === chatId && trail?.steps.at(-1)?.tabId === activeTabId;
    const open = isCurrent ? trail!.steps.filter((step) => tabs!.some((tab) => tab.id === step.tabId)) : [];
    return open.length > 0 ? open : [{ tabId: activeTabId }];
  }, [trail, chatId, activeTabId, tabs?.map((tab) => tab.id).join()]);

  // Pages keep an old copy of their callbacks, so these read what is current
  const now = useRef({ chatId, steps });
  now.current = { chatId, steps };

  const leavePlace = useCallback((place: Place) => { leftAt.current = place; }, []);

  /** Call after opening `to` from `from`. */
  const follow = useCallback((from: string, to: string) => {
    const place = leftAt.current;
    leftAt.current = undefined;
    const { chatId: id, steps: current } = now.current;
    if (!id) return;
    const next = stepInto(current, from, to, place);
    setTrail({ chatId: id, steps: next });
    focusPage(to);
  }, []);

  const goBackTo = useCallback((index: number) => {
    const { chatId: id, steps: current } = now.current;
    if (!id) return;
    setTrail({ chatId: id, steps: current.slice(0, index + 1) });
    focusPage(current[index].tabId);
  }, []);

  const marks = useMemo(() => new Map(steps.flatMap((step) => (step.place ? [[step.tabId, { place: step.place }] as const] : []))), [steps]);

  return { steps, marks, leavePlace, follow, goBackTo };
}

/** Keyboard users carry on from the page that just opened, or from the word they left. */
function focusPage(tabId: string) {
  requestAnimationFrame(() => {
    const page = document.getElementById(`page-${tabId}`);
    const target = page?.querySelector<HTMLElement>('[data-place]') ?? page;
    target?.focus({ preventScroll: true });
  });
}
