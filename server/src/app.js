import 'express-async-errors';
import express from 'express';
import cors from 'cors';
import helmet from 'helmet';
import compression from 'compression';
import cookieParser from 'cookie-parser';
import morgan from 'morgan';
import fs from 'fs';
import path from 'path';
import { fileURLToPath } from 'url';
import { Server } from 'socket.io';
import { createServer } from 'http';
import authRouter from './routes/auth.js';
import { createApiRouter } from './routes/api.js';
import { initializeOrchestrationQueue } from './services/queue.js';
import { getClientOrigins } from './config/environment.js';
import { authenticate, verifyAccessToken } from './middleware/auth.js';

const here = path.dirname(fileURLToPath(import.meta.url));
const clientBuildDir = path.resolve(here, '../../client/dist');
const clientIndex = path.join(clientBuildDir, 'index.html');

export function createApp() {
  if (process.env.NODE_ENV === 'production' && !fs.existsSync(clientIndex)) {
    throw new Error('Production client build is missing; build client before starting the server');
  }
  const app = express();
  const httpServer = createServer(app);
  const allowedOrigins = getClientOrigins();
  const corsOptions = {
    origin(origin, callback) {
      if (!origin || allowedOrigins.includes(origin)) return callback(null, true);
      const error = new Error('Origin is not allowed by CORS');
      error.status = 403;
      callback(error);
    },
    credentials: true,
  };
  const io = new Server(httpServer, {
    cors: corsOptions,
  });
  io.use((socket, next) => {
    try {
      const accessCookie = (socket.handshake.headers.cookie || '')
        .split(';')
        .map((part) => part.trim())
        .find((part) => part.startsWith('nxtbiz_access='));
      const token = accessCookie?.slice('nxtbiz_access='.length)
        ? decodeURIComponent(accessCookie.slice('nxtbiz_access='.length))
        : socket.handshake.auth?.token;
      if (!token) return next(new Error('Authentication required'));
      socket.data.auth = verifyAccessToken(token);
      next();
    } catch {
      next(new Error('Invalid or expired access token'));
    }
  });
  initializeOrchestrationQueue(io);

  app.use(helmet({ crossOriginResourcePolicy: { policy: 'cross-origin' } }));
  app.use(cors(corsOptions));
  app.use(compression());
  app.use(express.json({ limit: '2mb' }));
  app.use(cookieParser());
  app.use(morgan(process.env.NODE_ENV === 'production' ? 'combined' : 'dev'));
  app.use('/api', (_req, res, next) => {
    res.set('Cache-Control', 'no-store');
    next();
  });
  app.use('/api', (req, res, next) => {
    if (['GET', 'HEAD', 'OPTIONS'].includes(req.method) || !req.headers.origin) return next();
    if (allowedOrigins.includes(req.headers.origin)) return next();
    res.status(403).json({ message: 'Origin is not allowed' });
  });
  app.use('/pdfs', authenticate, (_req, res, next) => {
    res.set('Cache-Control', 'private, no-store');
    next();
  }, express.static(path.resolve(here, '../storage/pdfs')));
  app.get('/health', (_req, res) => res.json({ status: 'ok', service: 'NxtBiz' }));
  app.use('/api/auth', authRouter);
  app.use('/api', createApiRouter(io));
  app.use('/api', (_req, res) => res.status(404).json({ message: 'API route not found' }));
  if (process.env.NODE_ENV === 'production') {
    app.use(express.static(clientBuildDir, { index: false }));
    app.get('*', (_req, res, next) => {
      res.sendFile(clientIndex, (error) => { if (error) next(error); });
    });
  }

  app.use((error, _req, res, _next) => {
    if (error?.name === 'ZodError') return res.status(400).json({ message: 'Validation failed', issues: error.issues });
    if (error?.name === 'CastError') return res.status(400).json({ message: 'Invalid resource identifier' });
    if (error?.code === 11000) return res.status(409).json({ message: 'A record with that value already exists' });
    const status = error.statusCode || error.status || 500;
    if (process.env.NODE_ENV !== 'production' && status >= 500) console.error(error);
    res.status(status).json({ message: status < 500 ? error.message : 'Internal server error' });
  });

  return { app, httpServer, io };
}
