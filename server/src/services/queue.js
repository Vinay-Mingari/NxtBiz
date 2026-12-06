import IORedis from 'ioredis';
import { Queue, Worker } from 'bullmq';
import { runOrchestration } from './automation.js';

let queue;
let worker;
let queueConnection;
let workerConnection;

export function initializeOrchestrationQueue(io) {
  if (!process.env.REDIS_URL) return null;

  const connectionOptions = {
    maxRetriesPerRequest: null,
    enableReadyCheck: false,
  };
  queueConnection = new IORedis(process.env.REDIS_URL, connectionOptions);
  workerConnection = new IORedis(process.env.REDIS_URL, connectionOptions);

  queue = new Queue('agent-orchestration', { connection: queueConnection });
  worker = new Worker(
    'agent-orchestration',
    async (job) => runOrchestration({ ...job.data, io }),
    {
      connection: workerConnection,
      concurrency: 4,
    },
  );

  queueConnection.on('error', (error) => console.error(`NxtBiz orchestration Redis error: ${error.message}`));
  workerConnection.on('error', (error) => console.error(`NxtBiz worker Redis error: ${error.message}`));
  worker.on('failed', (job, error) => console.error(`NxtBiz orchestration job ${job?.id || 'unknown'} failed: ${error.message}`));

  console.log('NxtBiz agent orchestration queue initialized');
  return queue;
}

export async function enqueueOrchestration(payload) {
  if (!queue) return null;
  return queue.add('orchestrate', payload, {
    attempts: 3,
    backoff: { type: 'exponential', delay: 1000 },
    removeOnComplete: { age: 24 * 60 * 60, count: 100 },
    removeOnFail: { age: 7 * 24 * 60 * 60, count: 100 },
  });
}

export function queueIsAvailable() {
  return Boolean(queue);
}

export async function closeOrchestrationQueue() {
  if (worker) await worker.close();
  if (queue) await queue.close();
  await Promise.all([
    queueConnection?.quit(),
    workerConnection?.quit(),
  ].filter(Boolean));
  worker = undefined;
  queue = undefined;
  queueConnection = undefined;
  workerConnection = undefined;
}
