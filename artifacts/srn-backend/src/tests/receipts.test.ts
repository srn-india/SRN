import express, { NextFunction, Request, Response } from 'express';
import request from 'supertest';
import { prisma } from '../lib/prisma';
import { generateReceiptPdf } from '../utils/receipt.service';
import receiptRoutes from '../modules/receipts/receipts.routes';
import { generateAccessToken } from '../utils/jwt';

jest.mock('../lib/prisma', () => ({ prisma: {
  user: { findUnique: jest.fn() },
  manualPayment: { findMany: jest.fn(), findFirst: jest.fn(), findUnique: jest.fn() },
  payment: { findMany: jest.fn(), findFirst: jest.fn() },
} }));
jest.mock('../lib/cache', () => ({ redis: { get: jest.fn().mockResolvedValue(null) } }));
jest.mock('../utils/receipt.service', () => ({
  ...jest.requireActual('../utils/receipt.service'),
  generateReceiptPdf: jest.fn(async () => Buffer.from('%PDF-1.4 test')),
}));

const db = prisma as any;
const app = express();
app.use(express.json());
app.use('/api/receipts', receiptRoutes);
app.use((err: any, _req: Request, res: Response, _next: NextFunction) => res.status(err.statusCode || 500).json({ message: err.message }));
const token = (role: string) => generateAccessToken({ id: role.toLowerCase(), role: role as any });
const admin = `Bearer ${token('ADMIN')}`;

const person = (first: string, extra = {}) => ({ firstName: first, lastName: 'Kumar', email: `${first.toLowerCase()}@example.com`, phone: '9000000001', panNumber: null, govIdType: null, govIdNumber: null, ...extra });
const upiDonation = { id: 'mp-don', type: 'DONATION', amount: 51000, createdAt: new Date('2026-12-05T10:00:00Z'), utrNumber: '426812345678', purpose: '[UPI] Campaign: General', user: person('Asha', { panNumber: 'ABCDE1234F' }) };
const bankMembership = { id: 'mp-mem', type: 'MEMBERSHIP', amount: 101, createdAt: new Date('2026-12-06T10:00:00Z'), utrNumber: 'CBIN000111', purpose: '[BANK TRANSFER] [ACTIVE MEMBERSHIP]', user: person('Ravi', { govIdType: 'AADHAAR', govIdNumber: '654367882213' }) };
const onlineMembership = { id: 'pay-1', type: 'MEMBERSHIP', amount: 999, createdAt: new Date('2026-12-07T10:00:00Z'), razorpayPaymentId: 'pay_ABC123', user: person('Meena') };
const reviewedOnlineDonation = { id: 'pay-2', type: 'DONATION', amount: 5100, createdAt: new Date('2026-12-04T10:00:00Z'), razorpayPaymentId: 'pay_DEF456', user: person('Old') };

beforeEach(() => {
  jest.clearAllMocks();
  db.user.findUnique.mockImplementation(async ({ where }: any) => ({ id: where.id, role: where.id === 'admin' ? 'ADMIN' : 'USER' }));
  db.manualPayment.findMany.mockImplementation(async ({ where }: any) => (where.id ? [{ id: 'razorpay:pay-2' }] : [upiDonation, bankMembership].filter(p => !where.type || p.type === where.type)));
  db.payment.findMany.mockImplementation(async ({ where }: any) => [onlineMembership, reviewedOnlineDonation].filter(p => !where.type || p.type === where.type));
});

test('lists approved and successful payments newest first; online payments with a review record are not listed twice', async () => {
  const res = await request(app).get('/api/receipts/admin').set('Authorization', admin);
  expect(res.status).toBe(200);
  expect(res.body.data.map((r: any) => [r.key, r.type, r.amount, r.method])).toEqual([
    ['online:pay-1', 'MEMBERSHIP', 999, 'RAZORPAY'],
    ['manual:mp-mem', 'MEMBERSHIP', 101, 'Bank Transfer'],
    ['manual:mp-don', 'DONATION', 51000, 'UPI (Manual)'],
  ]);
  expect(db.manualPayment.findMany).toHaveBeenCalledWith(expect.objectContaining({ where: { status: 'APPROVED' } }));
  expect(db.payment.findMany).toHaveBeenCalledWith(expect.objectContaining({ where: { status: 'SUCCESS' } }));
  expect(res.body.data[2]).toMatchObject({ name: 'Asha Kumar', email: 'asha@example.com', reference: '426812345678', receiptNumber: 'SRN/REC/2026-27/12345678' });
});

test('filters by type and searches by name, email, phone or reference', async () => {
  const donations = await request(app).get('/api/receipts/admin?type=donation').set('Authorization', admin);
  expect(donations.body.data.map((r: any) => r.key)).toEqual(['manual:mp-don']);
  const byRef = await request(app).get('/api/receipts/admin?q=pay_abc').set('Authorization', admin);
  expect(byRef.body.data.map((r: any) => r.key)).toEqual(['online:pay-1']);
  expect((await request(app).get('/api/receipts/admin?type=other').set('Authorization', admin)).status).toBe(400);
});

test('downloads the official PDF with a clear file name; only a real PAN is printed', async () => {
  db.manualPayment.findFirst.mockResolvedValue(bankMembership);
  const res = await request(app).get('/api/receipts/admin/manual:mp-mem/pdf').set('Authorization', admin);
  expect(res.status).toBe(200);
  expect(res.headers['content-type']).toBe('application/pdf');
  expect(res.headers['content-disposition']).toBe('attachment; filename="SRN_Membership_Receipt_Ravi_Kumar_2026-12-06.pdf"');
  expect(db.manualPayment.findFirst).toHaveBeenCalledWith(expect.objectContaining({ where: { id: 'mp-mem', status: 'APPROVED' } }));
  expect(generateReceiptPdf).toHaveBeenCalledWith(expect.objectContaining({ type: 'MEMBERSHIP', amount: 101, paymentId: 'CBIN000111', method: 'Bank Transfer', userPan: undefined }));
});

test('online receipts download; reviewed online payments, unapproved and unknown ones are 404', async () => {
  db.payment.findFirst.mockResolvedValue(onlineMembership);
  db.manualPayment.findUnique.mockResolvedValue(null);
  const ok = await request(app).get('/api/receipts/admin/online:pay-1/pdf').set('Authorization', admin);
  expect(ok.status).toBe(200);
  expect(generateReceiptPdf).toHaveBeenCalledWith(expect.objectContaining({ paymentId: 'pay_ABC123', method: 'RAZORPAY' }));

  db.manualPayment.findUnique.mockResolvedValue({ id: 'razorpay:pay-1' });
  expect((await request(app).get('/api/receipts/admin/online:pay-1/pdf').set('Authorization', admin)).status).toBe(404);
  db.manualPayment.findFirst.mockResolvedValue(null); // pending or rejected
  expect((await request(app).get('/api/receipts/admin/manual:pending-one/pdf').set('Authorization', admin)).status).toBe(404);
  expect((await request(app).get('/api/receipts/admin/nonsense/pdf').set('Authorization', admin)).status).toBe(404);
});

test.each([['no token', undefined, 401], ['USER', `Bearer ${token('USER')}`, 403]])('%s cannot list or download receipts', async (_who, auth, status) => {
  const list = request(app).get('/api/receipts/admin');
  const pdf = request(app).get('/api/receipts/admin/manual:mp-don/pdf');
  expect((await (auth ? list.set('Authorization', auth) : list)).status).toBe(status);
  expect((await (auth ? pdf.set('Authorization', auth) : pdf)).status).toBe(status);
  expect(generateReceiptPdf).not.toHaveBeenCalled();
});
