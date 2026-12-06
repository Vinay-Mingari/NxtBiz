const DEVELOPMENT_ORIGIN = 'http://localhost:5173';

export function getClientOrigins() {
  const configured = process.env.CLIENT_ORIGIN || (process.env.NODE_ENV === 'production' ? '' : DEVELOPMENT_ORIGIN);
  const origins = configured.split(',').map((origin) => origin.trim()).filter(Boolean);
  if (origins.length === 0) throw new Error('CLIENT_ORIGIN must contain at least one allowed origin');

  for (const origin of origins) {
    let parsed;
    try {
      parsed = new URL(origin);
    } catch {
      throw new Error(`CLIENT_ORIGIN contains an invalid URL: ${origin}`);
    }
    if (parsed.origin !== origin || (process.env.NODE_ENV === 'production' && parsed.protocol !== 'https:')) {
      throw new Error('CLIENT_ORIGIN entries must be exact origins; production origins must use HTTPS');
    }
  }
  return origins;
}

export function validateProductionEnvironment() {
  if (process.env.NODE_ENV !== 'production') return;
  const required = ['MONGODB_URI', 'JWT_ACCESS_SECRET', 'JWT_REFRESH_SECRET', 'CLIENT_ORIGIN'];
  const missing = required.filter((name) => !process.env[name]);
  if (missing.length) throw new Error(`Missing required production environment variables: ${missing.join(', ')}`);
  if (process.env.JWT_ACCESS_SECRET.length < 32 || process.env.JWT_REFRESH_SECRET.length < 32) {
    throw new Error('Production JWT secrets must each be at least 32 characters');
  }
  if (process.env.JWT_ACCESS_SECRET === process.env.JWT_REFRESH_SECRET) {
    throw new Error('Production access and refresh JWT secrets must be different');
  }
  getClientOrigins();
}

export function getAccessTokenSecret() {
  return process.env.JWT_ACCESS_SECRET || 'nxtbiz-local-access-development-secret';
}

export function getRefreshTokenSecret() {
  return process.env.JWT_REFRESH_SECRET || 'nxtbiz-local-refresh-development-secret';
}
