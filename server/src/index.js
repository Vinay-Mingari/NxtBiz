import 'dotenv/config';
import { createApp } from './app.js';
import { connectDatabase } from './config/database.js';
import { seedDatabase } from './services/seed.js';
import { validateProductionEnvironment } from './config/environment.js';
import { closeDatabase } from './config/database.js';
import { closeOrchestrationQueue } from './services/queue.js';

async function start() {
  validateProductionEnvironment();
  await connectDatabase();
  if (!process.env.MONGODB_URI) {
    const credentials = await seedDatabase();
    console.log(`NxtBiz local seed ready: ${credentials.adminEmail}`);
  }
  const { httpServer } = createApp();
  const port = Number(process.env.PORT || 5000);
  const host = process.env.HOST || (process.env.NODE_ENV === 'production' ? '0.0.0.0' : '127.0.0.1');
  httpServer.listen(port, host, () => console.log(`NxtBiz server listening on ${host}:${port}`));
  if (!process.env.REDIS_URL) console.warn('REDIS_URL is not configured; NxtBiz will run agent orchestration synchronously.');

  let shuttingDown = false;
  const shutdown = async (signal) => {
    if (shuttingDown) return;
    shuttingDown = true;
    console.log(`NxtBiz received ${signal}; shutting down`);
    const timeout = setTimeout(() => process.exit(1), 10000);
    timeout.unref();
    try {
      await new Promise((resolve, reject) => {
        httpServer.close((error) => (error ? reject(error) : resolve()));
      });
      await closeOrchestrationQueue();
      await closeDatabase();
      clearTimeout(timeout);
      process.exit(0);
    } catch (error) {
      console.error(`NxtBiz shutdown failed: ${error.message}`);
      process.exit(1);
    }
  };
  process.once('SIGINT', () => shutdown('SIGINT'));
  process.once('SIGTERM', () => shutdown('SIGTERM'));
}

start().catch((error) => {
  console.error(`NxtBiz failed to start: ${error.message}`);
  process.exit(1);
});
