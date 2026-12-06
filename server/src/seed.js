import 'dotenv/config';
import mongoose from 'mongoose';
import { connectDatabase } from './config/database.js';
import { seedDatabase } from './services/seed.js';

async function seed() {
  await connectDatabase();
  const credentials = await seedDatabase();
  console.log(`NxtBiz seed completed: ${credentials.adminEmail}`);
  await mongoose.disconnect();
}

seed().catch((error) => { console.error(error); process.exit(1); });
