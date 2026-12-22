import { Settings, User } from 'lucide-react';
import { useAuth } from '@/hooks/use-auth';
import { useBilling } from '@/hooks/use-billing';
import { dropUnusedPdfs } from '@/lib/pdf-files';

/** The foot of the sidebar: who is signed in, what is left on their plan, and settings. */
export function AccountBar() {
  const { user } = useAuth();
  const { status: billing, synced: billingSynced, unavailable: billingUnavailable } = useBilling();
  const displayName = user?.user_metadata?.display_name || user?.email?.split('@')[0] || 'User';

  return (
    <div className="p-4 border-t border-border/50 shrink-0 bg-background/50 flex items-center justify-between gap-2">
      {user ? (
        <div className="flex items-center gap-2 min-w-0">
          <div className="w-6 h-6 shrink-0 rounded-full bg-primary/20 text-primary flex items-center justify-center text-xs font-bold uppercase">
            {displayName.charAt(0)}
          </div>
          <span className="text-sm font-medium text-foreground truncate max-w-[96px]">
            {displayName}
          </span>
          <button
            type="button"
            onClick={() => window.dispatchEvent(new CustomEvent('open-settings', { detail: { tab: 'plan' } }))}
            title="View plan and usage"
            data-testid="sidebar-plan-pill"
            className={`inline-flex shrink-0 items-center rounded-md px-2 py-0.5 text-xs font-medium tabular-nums transition-[transform,background-color,color] duration-150 ease-out active:scale-[0.97] ${
              !billing.authenticated && !billingSynced
                ? 'bg-foreground/[0.06] text-muted-foreground hover:bg-foreground/10 hover:text-foreground'
                : billing.plan === 'pro'
                  ? billing.remaining === 0
                    ? 'bg-destructive/15 text-destructive hover:bg-destructive/25'
                    : 'bg-primary/15 text-primary hover:bg-primary/25'
                  : billing.remaining === 0
                    ? 'bg-destructive/15 text-destructive hover:bg-destructive/25'
                    : 'bg-foreground/[0.06] text-muted-foreground hover:bg-foreground/10 hover:text-foreground'
            }`}
          >
            {!billing.authenticated && !billingSynced
              ? (billingUnavailable ? 'Offline' : 'Syncing…')
              : billing.plan === 'pro'
                ? `Pro · ${billing.usagePercent ?? 0}%`
                : `Free · ${billing.remaining}`}
          </button>
        </div>
      ) : (
        <button
          type="button"
          onClick={() => window.dispatchEvent(new Event('open-auth'))}
          title="Sign in or sign up for 15 free questions"
          className="inline-flex h-8 flex-1 items-center justify-center gap-2 rounded-lg border border-border/70 bg-card/80 px-3 text-xs font-medium text-foreground transition-[transform,background-color,border-color] duration-150 ease-out hover:border-border hover:bg-card active:scale-[0.97]"
        >
          <User className="h-3.5 w-3.5 text-muted-foreground" strokeWidth={1.75} aria-hidden="true" />
          <span>Sign in</span>
        </button>
      )}

      <div className="flex items-center gap-1">
        {user && (
          <button
            onClick={async () => {
              const { supabase } = await import('@/lib/supabase');
              const { clearLocalChats } = await import('@/lib/db');
              await clearLocalChats();
              await dropUnusedPdfs([]);
              await supabase.auth.signOut();
              window.location.reload();
            }}
            className="flex h-8 w-8 items-center justify-center rounded-md text-muted-foreground transition-[transform,background-color,color] duration-150 ease-out hover:bg-foreground/5 hover:text-destructive active:scale-90"
            aria-label="Sign out"
            title="Sign out"
          >
            <svg className="w-4 h-4" xmlns="http://www.w3.org/2000/svg" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.75" strokeLinecap="round" strokeLinejoin="round"><path d="M9 21H5a2 2 0 0 1-2-2V5a2 2 0 0 1 2-2h4"></path><polyline points="16 17 21 12 16 7"></polyline><line x1="21" y1="12" x2="9" y2="12"></line></svg>
          </button>
        )}
        <button
          onClick={() => window.dispatchEvent(new Event('open-settings'))}
          className="flex h-8 w-8 items-center justify-center rounded-md text-muted-foreground transition-[transform,background-color,color] duration-150 ease-out hover:bg-foreground/5 hover:text-foreground active:scale-90"
          aria-label="Settings"
          title="Settings"
        >
          <Settings className="w-4 h-4" strokeWidth={1.75} />
        </button>
      </div>
    </div>
  );
}
