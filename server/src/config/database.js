import mongoose from 'mongoose';

let memoryServer;

export async function connectDatabase() {
  let uri = process.env.MONGODB_URI;
  if (!uri) {
    if (process.env.NODE_ENV === 'production') throw new Error('MONGODB_URI is required');
    const { MongoMemoryServer } = await import('mongodb-memory-server');
    memoryServer = await MongoMemoryServer.create();
    uri = memoryServer.getUri();
    console.log('NxtBiz using an isolated in-memory MongoDB for local development');
  }
  await mongoose.connect(uri);
  console.log('NxtBiz database connected');
}

export async function closeDatabase() {
  await mongoose.disconnect();
  if (memoryServer) {
    await memoryServer.stop();
    memoryServer = undefined;
  }
}
