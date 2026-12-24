import { useEffect } from 'react';
import { useAppSelector } from '@/store/hooks';
import { selectThemeMode } from '@/store/slices/themeSlice';

/** Applies the selected theme as a `dark` class on <html>, following the OS when mode is 'system'. */
export function useApplyTheme(): void {
  const mode = useAppSelector(selectThemeMode);

  useEffect(() => {
    const media = window.matchMedia('(prefers-color-scheme: dark)');
    const apply = () => {
      const dark = mode === 'dark' || (mode === 'system' && media.matches);
      document.documentElement.classList.toggle('dark', dark);
      document.documentElement.style.colorScheme = dark ? 'dark' : 'light';
    };
    apply();
    if (mode !== 'system') return undefined;
    media.addEventListener('change', apply);
    return () => {
      media.removeEventListener('change', apply);
    };
  }, [mode]);
}
