import axios from 'axios';
import Cookies from 'js-cookie';
import { setTokens, removeTokens } from './auth';

const api = axios.create({
  baseURL: process.env.NEXT_PUBLIC_API_URL || 'http://localhost:3001/api',
});

api.interceptors.request.use((config) => {
  const token = Cookies.get('accessToken');
  if (token) config.headers.Authorization = `Bearer ${token}`;
  return config;
});

// Login/register/reset answer 401 for bad input, not for an expired session.
const isPublicAuthCall = (url?: string) => !!url && url.startsWith('/auth/') && url !== '/auth/logout';

api.interceptors.response.use(
  (res) => res,
  async (error) => {
    const original = error.config;
    // Refresh at most once per request, and never for public /auth/* calls: a wrong-password login
    // is a 401 too, and refreshing + retrying it would loop until the auth throttle kicks in.
    if (error.response?.status === 401 && original && !original._retry && !isPublicAuthCall(original.url)) {
      const refreshToken = Cookies.get('refreshToken');
      if (refreshToken) {
        try {
          const res = await axios.post(
            `${process.env.NEXT_PUBLIC_API_URL || 'http://localhost:3001/api'}/auth/refresh`,
            { refreshToken },
          );
          // The API rotates refresh tokens (the old one is deleted), so keep the new one too;
          // saving only the access token logged people out on the second refresh.
          const { accessToken, refreshToken: nextRefreshToken } = res.data.data;
          setTokens(accessToken, nextRefreshToken);
          original._retry = true;
          original.headers.Authorization = `Bearer ${accessToken}`;
          return api(original);
        } catch {
          removeTokens();
        }
      }
    }
    return Promise.reject(error);
  },
);

export default api;
