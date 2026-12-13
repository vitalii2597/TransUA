// Fails the boot instead of running with an unsafe config. A missing JWT secret used to fall
// back to a string that is public in this repo, which would let anyone mint an ADMIN token.
const isDeployed = (env: NodeJS.ProcessEnv) =>
  env.NODE_ENV === 'production' || !!env.RAILWAY_ENVIRONMENT_NAME || !!env.RAILWAY_ENVIRONMENT;

export function assertSafeEnv(env: NodeJS.ProcessEnv = process.env): void {
  const problems: string[] = [];
  for (const key of ['JWT_ACCESS_SECRET', 'JWT_REFRESH_SECRET']) {
    const value = env[key];
    if (!value) {
      problems.push(`${key} is not set`);
    } else if (isDeployed(env) && (value.length < 32 || value.startsWith('change-me'))) {
      problems.push(`${key} is too weak for a deployed server (need 32+ random characters)`);
    }
  }
  if (env.JWT_ACCESS_SECRET && env.JWT_ACCESS_SECRET === env.JWT_REFRESH_SECRET) {
    problems.push('JWT_ACCESS_SECRET and JWT_REFRESH_SECRET must be different');
  }
  if (isDeployed(env)) {
    // Local/e2e-only switches; on a server they disable rate limits or print live reset links to logs.
    for (const key of ['THROTTLE_DISABLED', 'MAIL_LOG_TO_CONSOLE']) {
      if (env[key] === 'true') problems.push(`${key}=true is not allowed on a deployed server`);
    }
  }
  const hops = env.TRUST_PROXY_HOPS?.trim();
  if (hops && !/^\d{1,2}$/.test(hops)) {
    // A typo would silently mean 0: behind a proxy every client would then share one rate-limit bucket.
    problems.push('TRUST_PROXY_HOPS must be a whole number of proxies (e.g. 1), or empty');
  }
  if (problems.length > 0) {
    throw new Error(`Unsafe configuration, refusing to start:\n- ${problems.join('\n- ')}`);
  }
}

// How many reverse proxies sit in front of the API (Express `trust proxy`). TRUST_PROXY_HOPS wins
// when set (e.g. 1 behind nginx); otherwise 1 on Railway (its edge proxy) and 0 everywhere else, so
// a local copy reached directly doesn't take the client's word for its IP via X-Forwarded-For.
export function trustProxyHops(env: NodeJS.ProcessEnv = process.env): number {
  const raw = env.TRUST_PROXY_HOPS?.trim();
  if (raw && /^\d{1,2}$/.test(raw)) return Number(raw);
  return env.RAILWAY_ENVIRONMENT_NAME || env.RAILWAY_ENVIRONMENT ? 1 : 0;
}
