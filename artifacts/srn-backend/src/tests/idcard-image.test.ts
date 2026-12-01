import { createCanvas, loadImage } from 'canvas';
import { prisma } from '../lib/prisma';
import { supabase } from '../lib/supabase';
import { generateAndUploadIdCard } from '../modules/membership/idcard.service';
import { getAllMemberships } from '../modules/membership/membership.service';
import { generateIdCard } from '../modules/membership/membership.controller';

jest.mock('../lib/prisma', () => ({ prisma: { membership: { findUnique: jest.fn(), findFirst: jest.fn(), findMany: jest.fn(), count: jest.fn() } } }));
jest.mock('../lib/supabase', () => ({ supabase: { storage: { from: jest.fn() } } }));

const STABLE_URL = 'https://example.com/id-cards/m1.png?download=SRN_ID_Card_Asha.png';
const upload = jest.fn();
const db = prisma as any;
const member = (avatar: string | null) => ({ id: 'm1-test', status: 'ACTIVE', user: { firstName: 'Asha', lastName: 'Rao', phone: '9876543210', avatar } });
const redPng = () => { const c = createCanvas(8, 8); const ctx = c.getContext('2d'); ctx.fillStyle = '#ff0000'; ctx.fillRect(0, 0, 8, 8); return c.toBuffer('image/png'); };

// Pixel at the centre of the circular photo slot on the uploaded card.
const photoCentre = async () => {
  const card = await loadImage(upload.mock.calls[0][1] as Buffer);
  const c = createCanvas(card.width, card.height);
  const ctx = c.getContext('2d');
  ctx.drawImage(card, 0, 0);
  return ctx.getImageData(Math.round(card.width * 0.84), Math.round(card.height * 0.43), 1, 1).data;
};

beforeEach(() => {
  upload.mockReset().mockResolvedValue({ error: null });
  (supabase.storage.from as jest.Mock).mockReturnValue({ upload, getPublicUrl: () => ({ data: { publicUrl: STABLE_URL } }) });
});

describe('ID card photo rendering', () => {
  test.each(['image/png', 'image/jpeg'])('draws a %s base64 data URL avatar onto the card', async mime => {
    const png = redPng();
    const bytes = mime === 'image/png' ? png : (await (async () => { const c = createCanvas(8, 8); const ctx = c.getContext('2d'); ctx.drawImage(await loadImage(png), 0, 0); return c.toBuffer('image/jpeg'); })());
    db.membership.findUnique.mockResolvedValue(member(`data:${mime};base64,${bytes.toString('base64')}`));
    expect(await generateAndUploadIdCard('m1-test')).not.toBeNull();
    const [r, g, b] = await photoCentre();
    expect(r).toBeGreaterThan(200);
    expect(g).toBeLessThan(60);
    expect(b).toBeLessThan(60);
  });

  test.each([
    ['corrupted base64 image', 'data:image/png;base64,bm90LWFuLWltYWdl'],
    ['unsupported SVG data URL', 'data:image/svg+xml;base64,PHN2Zy8+'],
  ])('%s still produces a card without a photo instead of failing', async (_label, avatar) => {
    db.membership.findUnique.mockResolvedValue(member(avatar));
    expect(await generateAndUploadIdCard('m1-test')).not.toBeNull();
    expect(upload).toHaveBeenCalledTimes(1);
    const [r, g, b] = await photoCentre();
    expect(r > 200 && g < 60 && b < 60).toBe(false);
  });
});

describe('ID card caching', () => {
  test('overwrites the stable path with max-age=0 and returns a cache-busted URL', async () => {
    db.membership.findUnique.mockResolvedValue(member(null));
    const url = await generateAndUploadIdCard('m1-test');
    expect(upload).toHaveBeenCalledWith('m1-test.png', expect.any(Buffer), expect.objectContaining({ upsert: true, cacheControl: '0', contentType: 'image/png' }));
    expect(url).toMatch(new RegExp(`^${STABLE_URL.replace(/[.?]/g, '\\$&')}&v=\\d+$`));
  });

  test('storage upload failure is reported as null, not thrown', async () => {
    db.membership.findUnique.mockResolvedValue(member(null));
    upload.mockResolvedValue({ error: { message: 'bucket unavailable' } });
    await expect(generateAndUploadIdCard('m1-test')).resolves.toBeNull();
  });

  test('member download redirect bypasses previously cached card copies', async () => {
    db.membership.findFirst.mockResolvedValue({ id: 'm1', user: { firstName: 'Asha', lastName: 'Rao' } });
    const fetchSpy = jest.spyOn(global, 'fetch').mockResolvedValue({ ok: true } as Response);
    const res: any = {};
    // catchAsync does not return its promise, so wait for the redirect itself.
    await new Promise<void>((resolve, reject) => {
      res.redirect = jest.fn(() => resolve());
      generateIdCard({ user: { id: 'u1' } } as any, res, reject);
    });
    expect(fetchSpy).toHaveBeenCalledWith(STABLE_URL, { method: 'HEAD' });
    expect(res.redirect).toHaveBeenCalledWith(expect.stringMatching(/&v=\d+$/));
  });
});

describe('Manage Memberships listing', () => {
  test('includes the member avatar so the admin image editor shows the current photo after refresh', async () => {
    db.membership.findMany.mockResolvedValue([{ id: 'm1', user: { id: 'u1', avatar: 'https://example.com/a.png', postApplications: [] } }]);
    db.membership.count.mockResolvedValue(1);
    const result = await getAllMemberships(1, 10);
    expect(db.membership.findMany.mock.calls[0][0].include.user.select.avatar).toBe(true);
    expect(result.memberships[0].user?.avatar).toBe('https://example.com/a.png');
  });
});
