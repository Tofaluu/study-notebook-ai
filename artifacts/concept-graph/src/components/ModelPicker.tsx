import type { StudyModel } from '@workspace/api-client-react';
import { STUDY_MODEL_OPTIONS } from '@/lib/models';
import { useModelAccess } from '@/hooks/use-model-access';
import {
  Select,
  SelectContent,
  SelectGroup,
  SelectItem,
  SelectLabel,
  SelectTrigger,
  SelectValue,
} from '@/components/ui/select';

interface ModelPickerProps {
  value: StudyModel;
  onChange: (model: StudyModel) => void;
}

const PROVIDERS = ['Google', 'OpenAI', 'Anthropic'];

/** Picks the model new questions use; models unlocked via BYOK or the user's active plan are selectable. */
export function ModelPicker({ value, onChange }: ModelPickerProps) {
  const { hasAccess, isUnlocked, isSignedIn, isFree } = useModelAccess();

  if (!hasAccess) {
    return (
      <button
        type="button"
        onClick={() =>
          window.dispatchEvent(
            new CustomEvent('open-settings', {
              detail: { tab: 'plan' },
            }),
          )
        }
        className="h-7 shrink-0 whitespace-nowrap rounded-md px-2 text-xs font-medium [@media(pointer:coarse)]:h-11 [@media(pointer:coarse)]:px-3 text-foreground transition-[transform,background-color] duration-150 ease-out hover:bg-muted active:scale-95"
      >
        {isSignedIn ? 'Upgrade or add key' : 'Sign up or add key'}
      </button>
    );
  }

  return (
    <Select value={value} onValueChange={(next) => onChange(next as StudyModel)}>
      <SelectTrigger
        aria-label="Model"
        className="h-7 w-auto shrink-0 gap-1.5 rounded-md border-0 [@media(pointer:coarse)]:h-11 [@media(pointer:coarse)]:px-3 bg-transparent px-2 text-xs font-medium text-muted-foreground shadow-none transition-colors hover:bg-muted hover:text-foreground focus:ring-0"
      >
        <SelectValue placeholder="Select model" />
      </SelectTrigger>
      <SelectContent side="top" align="start">
        {PROVIDERS.map((provider, index) => (
          <SelectGroup key={provider}>
            <SelectLabel className={`text-xs text-muted-foreground ${index > 0 ? 'mt-1' : ''}`}>{provider}</SelectLabel>
            {STUDY_MODEL_OPTIONS.filter((o) => o.provider === provider).map((option) => {
              const unlocked = isUnlocked(option.value);
              const showProBadge = !unlocked && isSignedIn && isFree;
              return (
                <SelectItem
                  key={option.value}
                  value={option.value}
                  disabled={!unlocked}
                  className="focus:bg-foreground/5 focus:text-foreground cursor-pointer text-xs disabled:opacity-45 disabled:cursor-not-allowed"
                >
                  <span className="inline-flex items-center gap-2">
                    <span>{option.label}</span>
                    {showProBadge && (
                      <span className="rounded bg-primary/15 px-1.5 py-0.5 text-xs font-medium text-primary">
                        Pro
                      </span>
                    )}
                  </span>
                </SelectItem>
              );
            })}
          </SelectGroup>
        ))}
      </SelectContent>
    </Select>
  );
}
