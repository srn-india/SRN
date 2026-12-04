import express from 'express';
import request from 'supertest';
import { prisma } from '../lib/prisma';
import { supabase } from '../lib/supabase';
import routes from '../modules/manual-payment/manual-payment.routes';

jest.mock('../lib/prisma', () => ({ prisma: {
  user: { findUnique: jest.fn(), findFirst: jest.fn(), create: jest.fn(), update: jest.fn() },
  manualPayment: { create: jest.fn(), deleteMany: jest.fn().mockResolvedValue({ count: 0 }) },
} }));
const storageUpload = jest.fn();
jest.mock('../lib/supabase', () => ({ supabase: { storage: { from: jest.fn(() => ({
  upload: storageUpload,
  getPublicUrl: (name: string) => ({ data: { publicUrl: `https://cdn.example.com/avatars/${name}` } }),
})) } } }));
jest.mock('../lib/cache', () => ({ redis: { get: jest.fn().mockResolvedValue(null) } }));
jest.mock('../utils/email.service', () => ({ sendEmail: jest.fn().mockResolvedValue({}) }));
jest.mock('../utils/receipt.service', () => ({ generateReceiptPdf: jest.fn() }));
jest.mock('../modules/membership/membership.service', () => ({}));
jest.mock('../modules/membership/idcard.service', () => ({}));

const db = prisma as any;
const app = express();
app.use(express.json({ limit: '10mb' }));
app.use('/api/manual-payments', routes);

// A 1x1 PNG
const PNG = 'data:image/png;base64,iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAQAAAC1HAwCAAAAC0lEQVR42mNkYAAAAAYAAjCB0C8AAAAASUVORK5CYII=';
const guest = { amount: 101, type: 'MEMBERSHIP', utrNumber: 'UTR123456', firstName: 'Test', lastName: 'Member', phone: '9876543210', email: 'new.member@example.com' };

beforeEach(() => {
  jest.clearAllMocks();
  storageUpload.mockResolvedValue({ data: {}, error: null });
  db.user.findUnique.mockResolvedValue(null);
  db.user.findFirst.mockResolvedValue(null);
  db.user.create.mockImplementation(async ({ data }: any) => ({ id: 'new-user', ...data }));
  db.user.update.mockImplementation(async ({ data }: any) => ({ id: 'existing', ...data }));
  db.manualPayment.create.mockImplementation(async ({ data }: any) => ({ id: 'mp-1', ...data, user: { firstName: 'Test', lastName: 'Member', email: 'new.member@example.com' } }));
});

test('a guest membership stores the uploaded ID photo and saves its address on the new member', async () => {
  const res = await request(app).post('/api/manual-payments/submit').send({ ...guest, profilePicture: PNG });
  expect(res.status).toBe(200);
  expect(supabase.storage.from).toHaveBeenCalledWith('avatars');
  const [path, buffer, options] = storageUpload.mock.calls[0];
  expect(path).toMatch(/^members\/.+\.png$/);
  expect(Buffer.isBuffer(buffer)).toBe(true);
  expect(options).toMatchObject({ contentType: 'image/png' });
  const avatar = db.user.create.mock.calls[0][0].data.avatar;
  expect(avatar).toMatch(/^https:\/\/cdn\.example\.com\/avatars\/members\/.+\.png$/);
});

test('a returning guest gets the new photo; without one, the old photo is kept', async () => {
  db.user.findUnique.mockResolvedValue({ id: 'existing', firstName: 'Old', avatar: 'https://cdn.example.com/old.jpg' });
  await request(app).post('/api/manual-payments/submit').send({ ...guest, profilePicture: PNG });
  expect(db.user.update.mock.calls[0][0].data.avatar).toMatch(/^https:\/\/cdn\.example\.com\/avatars\/members\//);

  await request(app).post('/api/manual-payments/submit').send(guest);
  expect(db.user.update.mock.calls[1][0].data.avatar).toBe('https://cdn.example.com/old.jpg');
});

test('an already stored https address is kept without uploading again', async () => {
  await request(app).post('/api/manual-payments/submit').send({ ...guest, profilePicture: 'https://cdn.example.com/avatars/a.jpg' });
  expect(storageUpload).not.toHaveBeenCalled();
  expect(db.user.create.mock.calls[0][0].data.avatar).toBe('https://cdn.example.com/avatars/a.jpg');
});

test.each(['javascript:alert(1)', 'data:text/html;base64,PHNjcmlwdD4=', 'not a picture'])('unsafe or invalid photo values are not saved (%s)', async value => {
  const res = await request(app).post('/api/manual-payments/submit').send({ ...guest, profilePicture: value });
  expect(res.body.message).toBe('Payment submitted for verification');
  expect(res.status).toBe(200);
  expect(storageUpload).not.toHaveBeenCalled();
  expect(db.user.create.mock.calls[0][0].data.avatar).toBeNull();
});

test('a storage failure does not block the membership submission', async () => {
  storageUpload.mockResolvedValue({ data: null, error: { message: 'bucket unavailable' } });
  const res = await request(app).post('/api/manual-payments/submit').send({ ...guest, profilePicture: PNG });
  expect(res.status).toBe(200);
  expect(db.user.create.mock.calls[0][0].data.avatar).toBeNull();
  expect(db.manualPayment.create).toHaveBeenCalled();
});
