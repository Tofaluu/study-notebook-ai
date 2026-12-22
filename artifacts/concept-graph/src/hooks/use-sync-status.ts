import { useEffect, useState } from 'react';
import { saveNow, SYNC_STATUS_EVENT } from '@/lib/db';
import type { SyncStatus } from '@/lib/sync';

/** Whether the last cloud save failed. While it has, closing the page asks first. */
export function useSaveFailed(): boolean {
  const [failed, setFailed] = useState(false);

  useEffect(() => {
    const onStatus = (event: Event) => setFailed((event as CustomEvent<SyncStatus>).detail === 'failed');
    window.addEventListener(SYNC_STATUS_EVENT, onStatus);
    return () => window.removeEventListener(SYNC_STATUS_EVENT, onStatus);
  }, []);

  useEffect(() => {
    if (!failed) return;
    const warn = (event: BeforeUnloadEvent) => event.preventDefault();
    window.addEventListener('beforeunload', warn);
    window.addEventListener('online', saveNow);
    return () => {
      window.removeEventListener('beforeunload', warn);
      window.removeEventListener('online', saveNow);
    };
  }, [failed]);

  return failed;
}
