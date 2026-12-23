import { useCallback, useEffect, useState } from 'react';
import type { StudyModel } from '@workspace/api-client-react';
import { DEFAULT_STUDY_MODEL, STUDY_MODEL_OPTIONS } from '@/lib/models';
import { useAuth } from '@/hooks/use-auth';
import { useBilling } from '@/hooks/use-billing';

type ProviderKey = 'gemini' | 'openai' | 'anthropic';

function providerOf(model: StudyModel): ProviderKey {
  if (model.startsWith('gpt-')) return 'openai';
  return model.startsWith('claude-') ? 'anthropic' : 'gemini';
}

function readStoredKeys(): Record<ProviderKey, boolean> {
  return {
    gemini: !!(window.localStorage.getItem('study-notebook-gemini-key') || window.localStorage.getItem('study-notebook-api-key')),
    openai: !!window.localStorage.getItem('study-notebook-openai-key'),
    anthropic: !!window.localStorage.getItem('study-notebook-anthropic-key'),
  };
}

/** Which models this person can use right now, through their own keys or their plan. */
export function useModelAccess() {
  const { user } = useAuth();
  const { status: billing } = useBilling();
  const [keys, setKeys] = useState(readStoredKeys);

  useEffect(() => {
    const checkKeys = () => setKeys(readStoredKeys());
    window.addEventListener('storage', checkKeys);
    window.addEventListener('api-keys-updated', checkKeys);
    return () => {
      window.removeEventListener('storage', checkKeys);
      window.removeEventListener('api-keys-updated', checkKeys);
    };
  }, []);

  // Signed in, but the plan hasn't loaded yet: assume Free
  const isPlanPending = Boolean(user && !billing.authenticated);
  const hasPlanAccess = isPlanPending || (billing.authenticated && (billing.remaining > 0 || !!billing.onBackup));
  const hasAccess = keys.gemini || keys.openai || keys.anthropic || hasPlanAccess;

  const isUnlocked = useCallback(
    (model: StudyModel): boolean => {
      const provider = providerOf(model);
      if (keys[provider]) return true;
      if (!hasPlanAccess) return false;
      if (!isPlanPending && !billing.serverKeysConfigured[provider]) return false;
      if (billing.plan === 'pro' && !billing.onBackup) return true;
      return billing.freeEligibleModels.includes(model);
    },
    [keys, hasPlanAccess, isPlanPending, billing],
  );

  /** The model to ask with. The choice itself is kept, so it comes back once their plan covers it again. */
  const usableModel = useCallback(
    (chosen: StudyModel): StudyModel => {
      if (isUnlocked(chosen) || isUnlocked(DEFAULT_STUDY_MODEL)) return isUnlocked(chosen) ? chosen : DEFAULT_STUDY_MODEL;
      return STUDY_MODEL_OPTIONS.find((option) => isUnlocked(option.value))?.value ?? DEFAULT_STUDY_MODEL;
    },
    [isUnlocked],
  );

  return { hasAccess, isUnlocked, usableModel, isSignedIn: billing.authenticated || !!user, isFree: billing.plan === 'free' };
}
