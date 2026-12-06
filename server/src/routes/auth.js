import { Router } from 'express';
import bcrypt from 'bcryptjs';
import jwt from 'jsonwebtoken';
import { z } from 'zod';
import { User } from '../models/index.js';
import { authenticate, signAccessToken, signRefreshToken, hashRefreshToken } from '../middleware/auth.js';
import { getRefreshTokenSecret } from '../config/environment.js';
import rateLimit from 'express-rate-limit';

const router = Router();
const credentialsSchema = z.object({
  name: z.string().min(2).optional(),
  email: z.string().email(),
  password: z.string().min(12),
});
const loginSchema = z.object({ email: z.string().email(), password: z.string().min(1) });
const authenticationLimiter = rateLimit({
  windowMs: 15 * 60 * 1000,
  limit: 10,
  standardHeaders: true,
  legacyHeaders: false,
  message: { message: 'Too many authentication attempts. Try again later.' },
});

function cookies(res, accessToken, refreshToken) {
  const secure = process.env.NODE_ENV === 'production';
  const sameSite = secure ? 'none' : 'lax';
  res.cookie('nxtbiz_access', accessToken, { httpOnly: true, secure, sameSite, maxAge: 15 * 60 * 1000 });
  res.cookie('nxtbiz_refresh', refreshToken, { httpOnly: true, secure, sameSite, maxAge: 7 * 24 * 60 * 60 * 1000 });
}

router.post('/register', authenticationLimiter, async (req, res, next) => {
  try {
    const data = credentialsSchema.parse(req.body);
    if (await User.findOne({ email: data.email.toLowerCase() })) return res.status(409).json({ message: 'Email already registered' });
    const user = await User.create({
      name: data.name || data.email.split('@')[0],
      email: data.email,
      passwordHash: await bcrypt.hash(data.password, 12),
      role: 'Employee',
    });
    const accessToken = signAccessToken(user);
    const refreshToken = signRefreshToken(user);
    user.refreshTokenHash = hashRefreshToken(refreshToken);
    user.lastLoginAt = new Date();
    await user.save();
    cookies(res, accessToken, refreshToken);
    res.status(201).json({ user: { id: user._id, name: user.name, email: user.email, role: user.role }, accessToken });
  } catch (error) { next(error); }
});

router.post('/login', authenticationLimiter, async (req, res, next) => {
  try {
    const data = loginSchema.parse(req.body);
    const user = await User.findOne({ email: data.email.toLowerCase(), active: true });
    if (!user || !(await bcrypt.compare(data.password, user.passwordHash))) return res.status(401).json({ message: 'Invalid credentials' });
    const accessToken = signAccessToken(user);
    const refreshToken = signRefreshToken(user);
    user.refreshTokenHash = hashRefreshToken(refreshToken);
    user.lastLoginAt = new Date();
    await user.save();
    cookies(res, accessToken, refreshToken);
    res.json({ user: { id: user._id, name: user.name, email: user.email, role: user.role }, accessToken });
  } catch (error) { next(error); }
});

router.post('/refresh', authenticationLimiter, async (req, res, next) => {
  try {
    const token = req.cookies?.nxtbiz_refresh;
    if (!token) return res.status(401).json({ message: 'Refresh token required' });
    const payload = jwt.verify(token, getRefreshTokenSecret());
    const refreshToken = signRefreshToken({ _id: payload.sub });
    const user = await User.findOneAndUpdate(
      { _id: payload.sub, active: true, refreshTokenHash: hashRefreshToken(token) },
      { refreshTokenHash: hashRefreshToken(refreshToken) },
      { new: true },
    );
    if (!user) return res.status(401).json({ message: 'Invalid refresh token' });
    const accessToken = signAccessToken(user);
    cookies(res, accessToken, refreshToken);
    res.json({ accessToken });
  } catch (error) {
    if (error instanceof jwt.JsonWebTokenError || error instanceof jwt.TokenExpiredError) {
      return res.status(401).json({ message: 'Invalid or expired refresh token' });
    }
    next(error);
  }
});

router.post('/logout', authenticate, async (req, res) => {
  const user = await User.findById(req.auth.sub);
  if (user) { user.refreshTokenHash = undefined; await user.save(); }
  const secure = process.env.NODE_ENV === 'production';
  const cookieOptions = { httpOnly: true, secure, sameSite: secure ? 'none' : 'lax' };
  res.clearCookie('nxtbiz_access', cookieOptions);
  res.clearCookie('nxtbiz_refresh', cookieOptions);
  res.json({ message: 'Logged out' });
});

export default router;
