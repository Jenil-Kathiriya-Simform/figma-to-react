import { useCallback } from 'react';
import { baseApi } from '@/services/baseApi';
import { useAppDispatch, useAppSelector } from '@/store/hooks';
import { loggedOut, selectCurrentUser, selectIsAuthenticated } from '@/store/slices/authSlice';

/** Session state and actions for components. */
export function useAuth() {
  const dispatch = useAppDispatch();
  const user = useAppSelector(selectCurrentUser);
  const isAuthenticated = useAppSelector(selectIsAuthenticated);

  const logout = useCallback(() => {
    dispatch(loggedOut());
    dispatch(baseApi.util.resetApiState());
  }, [dispatch]);

  return { user, isAuthenticated, logout };
}
