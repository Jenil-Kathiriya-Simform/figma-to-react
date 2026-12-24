import { createSlice, type PayloadAction } from '@reduxjs/toolkit';
import { loadThemeMode } from '../persistence';

export type ThemeMode = 'light' | 'dark' | 'system';

interface ThemeState {
  mode: ThemeMode;
}

const initialState: ThemeState = { mode: loadThemeMode() ?? 'system' };

const themeSlice = createSlice({
  name: 'theme',
  initialState,
  reducers: {
    themeModeChanged: (state, action: PayloadAction<ThemeMode>) => {
      state.mode = action.payload;
    },
  },
  selectors: {
    selectThemeMode: (state) => state.mode,
  },
});

export const { themeModeChanged } = themeSlice.actions;
export const { selectThemeMode } = themeSlice.selectors;
export const themeReducer = themeSlice.reducer;
