import type { StudyModel } from '@workspace/api-client-react';

export const DEFAULT_STUDY_MODEL: StudyModel = 'gemini-helium';

export const STUDY_MODEL_OPTIONS: Array<{ value: StudyModel; label: string; provider: string }> = [
  { value: 'gemini-3.5-flash-lite', label: 'Gemini 3.5 Flash-Lite', provider: 'Google' },
  { value: 'gemini-helium', label: 'Gemini Helium', provider: 'Google' },
  { value: 'gemini-4-neon', label: 'Gemini Neon', provider: 'Google' },
  { value: 'gemini-4-carbon', label: 'Gemini Carbon', provider: 'Google' },
  { value: 'gpt-6-luna', label: 'GPT-6 Luna', provider: 'OpenAI' },
  { value: 'gpt-6.1-sol', label: 'GPT-6.1 Sol', provider: 'OpenAI' },
  { value: 'claude-haiku-4-5', label: 'Claude Haiku 4.5', provider: 'Anthropic' },
  { value: 'claude-sonnet-5-5', label: 'Claude Sonnet 5.5', provider: 'Anthropic' },
  { value: 'claude-opus-5-5', label: 'Claude Opus 5.5', provider: 'Anthropic' },
  { value: 'claude-fable-5-1', label: 'Claude Fable 5.1', provider: 'Anthropic' },
];

export function isStudyModel(value: string | null | undefined): value is StudyModel {
  return STUDY_MODEL_OPTIONS.some(option => option.value === value);
}


