import { createSlice } from '@reduxjs/toolkit';
import { authApi } from '@/services/authApi';
import type { User } from '@/types/auth';
import { loadSession } from '../persistence';

export interface AuthState {
  user: User | null;
  token: string | null;
}

const initialState: AuthState = loadSession() ?? { user: null, token: null };

const authSlice = createSlice({
  name: 'auth',
  initialState,
  reducers: {
    loggedOut: () => ({ user: null, token: null }),
  },
  extraReducers: (builder) => {
    builder.addMatcher(authApi.endpoints.login.matchFulfilled, (_state, { payload }) => ({
      user: payload.user,
      token: payload.token,
    }));
  },
  selectors: {
    selectCurrentUser: (state) => state.user,
    selectIsAuthenticated: (state) => state.token !== null,
    selectToken: (state) => state.token,
  },
});

export const { loggedOut } = authSlice.actions;
export const { selectCurrentUser, selectIsAuthenticated, selectToken } = authSlice.selectors;
export const authReducer = authSlice.reducer;
