import { useState, useEffect } from 'react';
import { hexToHsl } from '@/lib/colors';

export interface ThemeColors {
  primary: string | null;
  background: string | null;
  foreground: string | null;
  secondaryBackground: string | null;
  secondaryForeground: string | null;
}

export type ReaderTextSize = 'compact' | 'default' | 'large';
export type ReaderFontStyle = 'editorial' | 'book' | 'clean';

export interface ReadingPrefs {
  textSize: ReaderTextSize;
  fontStyle: ReaderFontStyle;
}

export interface ThemePreset {
  id: string;
  name: string;
  mode: 'light' | 'dark';
  isNativeDefault?: boolean;
  /** Preview & applied palette; native defaults clear custom overrides and rely on index.css tokens. */
  colors: {
    primary: string;
    background: string;
    foreground: string;
    secondaryBackground: string;
    secondaryForeground: string;
  };
}

export const THEME_PRESETS: readonly ThemePreset[] = [
  {
    id: 'bone-paper',
    name: 'Bone Paper',
    mode: 'light',
    isNativeDefault: true,
    colors: {
      primary: '#126e61',
      background: '#f8f8f7',
      secondaryBackground: '#fefefe',
      foreground: '#1b1f27',
      secondaryForeground: '#595e69',
    },
  },
  {
    id: 'desk-lamp',
    name: 'Desk Lamp',
    mode: 'dark',
    isNativeDefault: true,
    colors: {
      primary: '#52c7b1',
      background: '#161618',
      secondaryBackground: '#1f2123',
      foreground: '#e9e9e7',
      secondaryForeground: '#aca9a5',
    },
  },
  {
    id: 'warm-sepia',
    name: 'Warm Sepia',
    mode: 'light',
    colors: {
      primary: '#9a4326',
      background: '#f5efe4',
      secondaryBackground: '#fbf7ef',
      foreground: '#261f17',
      secondaryForeground: '#615546',
    },
  },
  {
    id: 'sage-study',
    name: 'Sage Study',
    mode: 'light',
    colors: {
      primary: '#23634b',
      background: '#f2f5f2',
      secondaryBackground: '#fafcfa',
      foreground: '#1a241f',
      secondaryForeground: '#4b5c53',
    },
  },
  {
    id: 'midnight-slate',
    name: 'Midnight Slate',
    mode: 'dark',
    colors: {
      primary: '#6bb3e8',
      background: '#11151c',
      secondaryBackground: '#19202b',
      foreground: '#e7edf5',
      secondaryForeground: '#99a7ba',
    },
  },
];

const EMPTY_COLORS: ThemeColors = {
  primary: null,
  background: null,
  foreground: null,
  secondaryBackground: null,
  secondaryForeground: null,
};

const DEFAULT_READING_PREFS: ReadingPrefs = {
  textSize: 'default',
  fontStyle: 'editorial',
};

const STORAGE_KEY = 'study-notebook-theme-colors';
const READING_STORAGE_KEY = 'study-notebook-reading-prefs-v1';

function readStoredColors(): ThemeColors {
  if (typeof window === 'undefined') return EMPTY_COLORS;
  try {
    const saved = window.localStorage.getItem(STORAGE_KEY);
    if (!saved) return EMPTY_COLORS;
    const parsed = JSON.parse(saved) as Partial<ThemeColors>;
    return {
      primary: parsed.primary ?? null,
      background: parsed.background ?? null,
      foreground: parsed.foreground ?? null,
      secondaryBackground: parsed.secondaryBackground ?? null,
      secondaryForeground: parsed.secondaryForeground ?? null,
    };
  } catch {
    return EMPTY_COLORS;
  }
}

function readStoredReadingPrefs(): ReadingPrefs {
  if (typeof window === 'undefined') return DEFAULT_READING_PREFS;
  try {
    const saved = window.localStorage.getItem(READING_STORAGE_KEY);
    if (!saved) return DEFAULT_READING_PREFS;
    const parsed = JSON.parse(saved) as Partial<ReadingPrefs>;
    const textSize: ReaderTextSize =
      parsed.textSize === 'compact' || parsed.textSize === 'large' ? parsed.textSize : 'default';
    const fontStyle: ReaderFontStyle =
      parsed.fontStyle === 'book' || parsed.fontStyle === 'clean' ? parsed.fontStyle : 'editorial';
    return { textSize, fontStyle };
  } catch {
    return DEFAULT_READING_PREFS;
  }
}

function normalizeHex(hex: string | null | undefined): string {
  return (hex ?? '').trim().toLowerCase();
}

export function matchThemePresetId(colors: ThemeColors, resolvedMode: 'light' | 'dark'): string | null {
  const hasAnyCustom = Boolean(
    colors.primary ||
    colors.background ||
    colors.foreground ||
    colors.secondaryBackground ||
    colors.secondaryForeground,
  );
  if (!hasAnyCustom) {
    return resolvedMode === 'dark' ? 'desk-lamp' : 'bone-paper';
  }
  for (const preset of THEME_PRESETS) {
    if (preset.isNativeDefault) continue;
    if (
      normalizeHex(colors.primary) === normalizeHex(preset.colors.primary) &&
      normalizeHex(colors.background) === normalizeHex(preset.colors.background) &&
      normalizeHex(colors.secondaryBackground) === normalizeHex(preset.colors.secondaryBackground) &&
      normalizeHex(colors.foreground) === normalizeHex(preset.colors.foreground) &&
      normalizeHex(colors.secondaryForeground) === normalizeHex(preset.colors.secondaryForeground)
    ) {
      return preset.id;
    }
  }
  return null;
}

export function useThemeCustomization() {
  const [colors, setColors] = useState<ThemeColors>(readStoredColors);
  const [readingPrefs, setReadingPrefs] = useState<ReadingPrefs>(readStoredReadingPrefs);

  // Sync across hook instances
  useEffect(() => {
    const loadSaved = () => setColors(readStoredColors());
    const loadReading = () => setReadingPrefs(readStoredReadingPrefs());

    window.addEventListener('study-notebook-theme-updated', loadSaved);
    window.addEventListener('study-notebook-reading-updated', loadReading);
    return () => {
      window.removeEventListener('study-notebook-theme-updated', loadSaved);
      window.removeEventListener('study-notebook-reading-updated', loadReading);
    };
  }, []);

  // Apply custom colors to DOM
  useEffect(() => {
    const root = document.documentElement;

    if (colors.primary) {
      root.style.setProperty('--primary', hexToHsl(colors.primary));
    } else {
      root.style.removeProperty('--primary');
    }

    if (colors.background) {
      root.style.setProperty('--background', hexToHsl(colors.background));
    } else {
      root.style.removeProperty('--background');
    }

    if (colors.foreground) {
      root.style.setProperty('--foreground', hexToHsl(colors.foreground));
    } else {
      root.style.removeProperty('--foreground');
    }

    if (colors.secondaryForeground) {
      root.style.setProperty('--muted-foreground', hexToHsl(colors.secondaryForeground));
    } else {
      root.style.removeProperty('--muted-foreground');
    }

    if (colors.secondaryBackground) {
      const hsl = hexToHsl(colors.secondaryBackground);
      root.style.setProperty('--card', hsl);
      root.style.setProperty('--muted', hsl);
      root.style.setProperty('--popover', hsl);
    } else {
      root.style.removeProperty('--card');
      root.style.removeProperty('--muted');
      root.style.removeProperty('--popover');
    }
  }, [colors]);

  // Apply reading size & font style to DOM
  useEffect(() => {
    const root = document.documentElement;
    if (readingPrefs.textSize === 'default') {
      root.removeAttribute('data-reader-size');
    } else {
      root.setAttribute('data-reader-size', readingPrefs.textSize);
    }

    if (readingPrefs.fontStyle === 'editorial') {
      root.removeAttribute('data-reader-font');
    } else {
      root.setAttribute('data-reader-font', readingPrefs.fontStyle);
    }
  }, [readingPrefs]);

  const updateColor = (key: keyof ThemeColors, hex: string | null) => {
    setColors(prev => {
      const next = { ...prev, [key]: hex };
      localStorage.setItem(STORAGE_KEY, JSON.stringify(next));
      window.dispatchEvent(new Event('study-notebook-theme-updated'));
      return next;
    });
  };

  const applyPreset = (preset: ThemePreset) => {
    if (preset.isNativeDefault) {
      setColors(EMPTY_COLORS);
      localStorage.removeItem(STORAGE_KEY);
    } else {
      const next: ThemeColors = { ...preset.colors };
      setColors(next);
      localStorage.setItem(STORAGE_KEY, JSON.stringify(next));
    }
    window.dispatchEvent(new Event('study-notebook-theme-updated'));
  };

  const resetColors = () => {
    setColors(EMPTY_COLORS);
    localStorage.removeItem(STORAGE_KEY);
    window.dispatchEvent(new Event('study-notebook-theme-updated'));
  };

  const updateReadingPref = <K extends keyof ReadingPrefs>(key: K, value: ReadingPrefs[K]) => {
    setReadingPrefs(prev => {
      const next = { ...prev, [key]: value };
      localStorage.setItem(READING_STORAGE_KEY, JSON.stringify(next));
      window.dispatchEvent(new Event('study-notebook-reading-updated'));
      return next;
    });
  };

  const resetReadingPrefs = () => {
    setReadingPrefs(DEFAULT_READING_PREFS);
    localStorage.removeItem(READING_STORAGE_KEY);
    window.dispatchEvent(new Event('study-notebook-reading-updated'));
  };

  const hasCustomTheme = Boolean(
    colors.primary ||
    colors.background ||
    colors.foreground ||
    colors.secondaryBackground ||
    colors.secondaryForeground,
  );

  const hasCustomReadingPrefs =
    readingPrefs.textSize !== 'default' || readingPrefs.fontStyle !== 'editorial';

  return {
    colors,
    readingPrefs,
    updateColor,
    applyPreset,
    resetColors,
    updateReadingPref,
    resetReadingPrefs,
    hasCustomTheme,
    hasCustomReadingPrefs,
  };
}
