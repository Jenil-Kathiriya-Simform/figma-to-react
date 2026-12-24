import { configureStore } from '@reduxjs/toolkit';
import { setupListeners } from '@reduxjs/toolkit/query';
import { baseApi } from '@/services/baseApi';
import { persistAppState } from './persistence';
import { authReducer } from './slices/authSlice';
import { themeReducer } from './slices/themeSlice';

/**
 * Global store. Holds only state shared across the app (session, theme) plus the
 * RTK Query cache. Form, popup and other UI state stays local to components.
 */
export const store = configureStore({
  reducer: {
    auth: authReducer,
    theme: themeReducer,
    [baseApi.reducerPath]: baseApi.reducer,
  },
  middleware: (getDefaultMiddleware) => getDefaultMiddleware().concat(baseApi.middleware),
});

setupListeners(store.dispatch);
store.subscribe(() => {
  persistAppState(store.getState());
});

export type RootState = ReturnType<typeof store.getState>;
export type AppDispatch = typeof store.dispatch;
