import Cookies from 'js-cookie';

// Secure on HTTPS (production) so tokens never travel over plain HTTP; plain HTTP stays usable
// for local dev. Lax (not Strict) so following a link from an email still keeps you logged in.
function cookieOptions(expires: number): Cookies.CookieAttributes {
  const secure = typeof window !== 'undefined' && window.location.protocol === 'https:';
  return { expires, sameSite: 'lax', secure };
}

export function setAccessToken(accessToken: string) {
  Cookies.set('accessToken', accessToken, cookieOptions(1 / 96)); // 15 min
}

export function setTokens(accessToken: string, refreshToken: string) {
  setAccessToken(accessToken);
  Cookies.set('refreshToken', refreshToken, cookieOptions(7));
}

export function removeTokens() {
  Cookies.remove('accessToken');
  Cookies.remove('refreshToken');
}

export function isAuthenticated(): boolean {
  return !!Cookies.get('accessToken');
}

// Role from the access token, for showing staff-only links. Display only: the API and the
// admin layout check the role for real, so a forged cookie gains nothing.
export function currentRole(): string | null {
  const token = Cookies.get('accessToken');
  if (!token) return null;
  try {
    const payload = token.split('.')[1].replace(/-/g, '+').replace(/_/g, '/');
    const role = JSON.parse(atob(payload)).role;
    return typeof role === 'string' ? role : null;
  } catch {
    return null;
  }
}
