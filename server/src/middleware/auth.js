import jwt from 'jsonwebtoken';
import crypto from 'crypto';
import { getAccessTokenSecret, getRefreshTokenSecret } from '../config/environment.js';

export function signAccessToken(user) {
  return jwt.sign({ sub: user._id.toString(), role: user.role }, getAccessTokenSecret(), {
    expiresIn: process.env.ACCESS_TOKEN_EXPIRES_IN || '15m',
  });
}

export function signRefreshToken(user) {
  return jwt.sign({ sub: user._id.toString() }, getRefreshTokenSecret(), {
    expiresIn: process.env.REFRESH_TOKEN_EXPIRES_IN || '7d',
  });
}

export function hashRefreshToken(token) {
  return crypto.createHash('sha256').update(token).digest('hex');
}

export function authenticate(req, res, next) {
  const bearer = req.headers.authorization?.startsWith('Bearer ')
    ? req.headers.authorization.slice(7)
    : null;
  const token = bearer || req.cookies?.nxtbiz_access;
  if (!token) return res.status(401).json({ message: 'Authentication required' });
  try {
    req.auth = jwt.verify(token, getAccessTokenSecret());
    next();
  } catch {
    res.status(401).json({ message: 'Invalid or expired access token' });
  }
}

export function verifyAccessToken(token) {
  return jwt.verify(token, getAccessTokenSecret());
}

export function authorize(...roles) {
  return (req, res, next) => {
    if (!req.auth) return res.status(401).json({ message: 'Authentication required' });
    if (!roles.includes(req.auth.role)) return res.status(403).json({ message: 'Insufficient permissions' });
    next();
  };
}
