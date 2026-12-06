import test, { after } from 'node:test';
import assert from 'node:assert/strict';

process.env.NODE_ENV = 'test';
process.env.MONGODB_URI ||= '';
process.env.CLIENT_ORIGIN = 'http://localhost:5173';
process.env.JWT_ACCESS_SECRET = 'test-only-access-secret-that-is-long-enough';
process.env.JWT_REFRESH_SECRET = 'test-only-refresh-secret-that-is-long-enough';

const { connectDatabase, closeDatabase } = await import('../src/config/database.js');
const { seedDatabase } = await import('../src/services/seed.js');
const { User } = await import('../src/models/index.js');
const { signAccessToken } = await import('../src/middleware/auth.js');
const { createApp } = await import('../src/app.js');
const { validateProductionEnvironment } = await import('../src/config/environment.js');

await connectDatabase();
await seedDatabase();
const { httpServer, io } = createApp();
await new Promise((resolve) => httpServer.listen(0, '127.0.0.1', resolve));
const baseUrl = `http://127.0.0.1:${httpServer.address().port}`;

after(async () => {
  await new Promise((resolve) => io.close(resolve));
  await closeDatabase();
});

test('production-facing authentication and authorization boundaries', async () => {
  const unauthenticated = await fetch(`${baseUrl}/api/customers`);
  assert.equal(unauthenticated.status, 401);

  const blockedOrigin = await fetch(`${baseUrl}/api/customers`, {
    headers: { Origin: 'https://untrusted.example' },
  });
  assert.equal(blockedOrigin.status, 403);

  const registration = await fetch(`${baseUrl}/api/auth/register`, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({
      name: 'Privilege Test',
      email: 'privilege-test@nxtbiz.local',
      password: 'a-valid-test-password',
      role: 'Admin',
    }),
  });
  assert.equal(registration.status, 201);
  const registered = await registration.json();
  assert.equal(registered.user.role, 'Employee');

  const employeeHeaders = {
    Authorization: `Bearer ${registered.accessToken}`,
    'Content-Type': 'application/json',
  };
  const privatePdf = await fetch(`${baseUrl}/pdfs/private.pdf`);
  assert.equal(privatePdf.status, 401);

  const viewer = await User.create({
    name: 'Read Only Viewer',
    email: 'viewer@nxtbiz.local',
    passwordHash: 'test-hash-not-used-for-authentication',
    role: 'Viewer',
  });
  const viewerHeaders = {
    Authorization: `Bearer ${signAccessToken(viewer)}`,
    'Content-Type': 'application/json',
  };

  const viewerRead = await fetch(`${baseUrl}/api/customers`, { headers: viewerHeaders });
  assert.equal(viewerRead.status, 200);
  const viewerWrite = await fetch(`${baseUrl}/api/customers`, {
    method: 'POST',
    headers: viewerHeaders,
    body: JSON.stringify({ name: 'Must not be created' }),
  });
  assert.equal(viewerWrite.status, 403);

  const employeeSettings = await fetch(`${baseUrl}/api/settings`, { headers: employeeHeaders });
  assert.equal(employeeSettings.status, 403);
});

test('production configuration requires strong distinct secrets and HTTPS origins', () => {
  const previous = {
    NODE_ENV: process.env.NODE_ENV,
    MONGODB_URI: process.env.MONGODB_URI,
    JWT_ACCESS_SECRET: process.env.JWT_ACCESS_SECRET,
    JWT_REFRESH_SECRET: process.env.JWT_REFRESH_SECRET,
    CLIENT_ORIGIN: process.env.CLIENT_ORIGIN,
  };
  process.env.NODE_ENV = 'production';
  process.env.MONGODB_URI = 'mongodb://localhost/nxtbiz';
  process.env.JWT_ACCESS_SECRET = 'a'.repeat(40);
  process.env.JWT_REFRESH_SECRET = 'b'.repeat(40);
  process.env.CLIENT_ORIGIN = 'http://nxtbiz.example';
  assert.throws(validateProductionEnvironment, /HTTPS/);
  process.env.CLIENT_ORIGIN = 'https://nxtbiz.example';
  assert.doesNotThrow(validateProductionEnvironment);
  Object.assign(process.env, previous);
});
