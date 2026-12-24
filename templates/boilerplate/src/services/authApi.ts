import type { LoginRequest, LoginResponse, User } from '@/types/auth';
import { baseApi } from './baseApi';

export const authApi = baseApi.injectEndpoints({
  endpoints: (build) => ({
    login: build.mutation<LoginResponse, LoginRequest>({
      query: (body) => ({ url: '/auth/login', method: 'POST', body }),
      invalidatesTags: ['CurrentUser'],
    }),
    getCurrentUser: build.query<User, undefined>({
      query: () => '/auth/me',
      providesTags: ['CurrentUser'],
    }),
  }),
});

export const { useLoginMutation, useGetCurrentUserQuery } = authApi;
