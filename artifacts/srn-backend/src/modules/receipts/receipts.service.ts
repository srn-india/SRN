import { prisma } from '../../lib/prisma';
import { AppError } from '../../utils/errors';
import { generateReceiptPdf, receiptNumberFor, ReceiptData } from '../../utils/receipt.service';

export type ReceiptKind = 'DONATION' | 'MEMBERSHIP';

type Person = { firstName: string | null; lastName: string | null; email: string | null; phone: string | null; panNumber: string | null; govIdType: string | null; govIdNumber: string | null };

export type ReceiptRow = {
  key: string;            // "manual:<id>" or "online:<id>"
  type: ReceiptKind;
  amount: number;
  date: Date;
  method: ReceiptData['method'];
  reference: string;
  receiptNumber: string;
  name: string;
  email: string | null;
  phone: string | null;
};

const fullName = (u: Person) => `${u.firstName || ''} ${u.lastName || ''}`.trim() || 'Supporter';
// Only a real PAN is printed in the receipt's PAN field (never an Aadhaar or other ID number).
const panOf = (u: Person) => u.panNumber || (u.govIdType === 'PAN' ? u.govIdNumber : null) || undefined;
const manualMethod = (p: { id: string; purpose: string | null }): ReceiptData['method'] =>
  p.id.startsWith('razorpay:') ? 'RAZORPAY' : p.purpose?.includes('[BANK TRANSFER]') ? 'Bank Transfer' : 'UPI (Manual)';

const userSelect = { firstName: true, lastName: true, email: true, phone: true, panNumber: true, govIdType: true, govIdNumber: true } as const;

/**
 * Everything a receipt can be issued for:
 * - UPI / bank (and reviewed online) payments that an admin APPROVED;
 * - successful online (Razorpay) payments that have no review record. Online donations made since
 *   reviews were introduced get one (id "razorpay:<paymentId>") and are only listed once approved.
 */
const loadRecords = async (type?: ReceiptKind) => {
  const [manual, online, reviewed] = await Promise.all([
    prisma.manualPayment.findMany({ where: { status: 'APPROVED', ...(type ? { type } : {}) }, include: { user: { select: userSelect } } }),
    prisma.payment.findMany({ where: { status: 'SUCCESS', ...(type ? { type } : {}) }, include: { user: { select: userSelect } } }),
    prisma.manualPayment.findMany({ where: { id: { startsWith: 'razorpay:' } }, select: { id: true } }),
  ]);
  const reviewedOnline = new Set(reviewed.map(r => r.id.slice('razorpay:'.length)));
  return {
    manual,
    online: online.filter(p => !reviewedOnline.has(p.id)),
  };
};

const toRow = {
  manual: (p: Awaited<ReturnType<typeof loadRecords>>['manual'][number]): ReceiptRow => ({
    key: `manual:${p.id}`, type: p.type as ReceiptKind, amount: Number(p.amount), date: p.createdAt, method: manualMethod(p),
    reference: p.utrNumber, receiptNumber: receiptNumberFor(p.utrNumber), name: fullName(p.user), email: p.user.email, phone: p.user.phone,
  }),
  online: (p: Awaited<ReturnType<typeof loadRecords>>['online'][number]): ReceiptRow => {
    const reference = p.razorpayPaymentId || p.id;
    return {
      key: `online:${p.id}`, type: p.type as ReceiptKind, amount: Number(p.amount), date: p.createdAt, method: 'RAZORPAY',
      reference, receiptNumber: receiptNumberFor(reference), name: fullName(p.user), email: p.user.email, phone: p.user.phone,
    };
  },
};

export const listReceipts = async (filters: { type?: ReceiptKind; q?: string } = {}) => {
  const { manual, online } = await loadRecords(filters.type);
  const q = filters.q?.trim().toLowerCase();
  return [...manual.map(toRow.manual), ...online.map(toRow.online)]
    .filter(r => !q || [r.name, r.email, r.phone, r.reference, r.receiptNumber].some(v => v?.toLowerCase().includes(q)))
    .sort((a, b) => b.date.getTime() - a.date.getTime());
};

/** Builds the official PDF for one listed receipt; anything not listed is not found. */
export const buildReceiptPdf = async (key: string) => {
  const [source, ...rest] = key.split(':');
  const id = rest.join(':');
  let row: ReceiptRow | undefined;
  let person: Person | undefined;
  if (source === 'manual' && id) {
    const p = await prisma.manualPayment.findFirst({ where: { id, status: 'APPROVED' }, include: { user: { select: userSelect } } });
    if (p) { row = toRow.manual(p); person = p.user; }
  } else if (source === 'online' && id) {
    const [p, review] = await Promise.all([
      prisma.payment.findFirst({ where: { id, status: 'SUCCESS' }, include: { user: { select: userSelect } } }),
      prisma.manualPayment.findUnique({ where: { id: `razorpay:${id}` }, select: { id: true } }),
    ]);
    if (p && !review) { row = toRow.online(p); person = p.user; }
  }
  if (!row || !person) throw new AppError('Receipt not found, or the payment is not approved yet', 404);

  const pdf = await generateReceiptPdf({
    userName: row.name, userPan: panOf(person), userPhone: person.phone || undefined, userEmail: person.email || undefined,
    amount: row.amount, paymentId: row.reference, type: row.type, date: row.date, method: row.method,
  });
  const safeName = row.name.replace(/[^A-Za-z0-9]+/g, '_').replace(/^_|_$/g, '') || 'Supporter';
  const day = row.date.toISOString().slice(0, 10);
  const filename = `SRN_${row.type === 'DONATION' ? 'Donation' : 'Membership'}_Receipt_${safeName}_${day}.pdf`;
  return { pdf, filename };
};
