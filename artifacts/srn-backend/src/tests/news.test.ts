import express, { Request, Response, NextFunction } from 'express';
import request from 'supertest';
import newsRoutes from '../modules/news/news.routes';
import { bandState, BAND_SIZE, NEW_COUNT, NEW_DAYS } from '../modules/news/news.service';
import { prisma } from '../lib/prisma';
import { generateAccessToken } from '../utils/jwt';

jest.mock('../lib/prisma', () => ({
  prisma: {
    user: { findUnique: jest.fn() },
    news: { findMany: jest.fn(), findUnique: jest.fn(), create: jest.fn(), update: jest.fn(), delete: jest.fn(), aggregate: jest.fn() },
    $transaction: jest.fn(async (ops: any[]) => Promise.all(ops)),
  },
}));
jest.mock('../lib/cache', () => ({ redis: { get: jest.fn().mockResolvedValue(null) } }));

const db = prisma as any;
const app = express();
app.use(express.json());
app.use('/api/news', newsRoutes);
app.use((err: any, _req: Request, res: Response, _next: NextFunction) => res.status(err.statusCode || 500).json({ message: err.message }));

const DAY = 86_400_000;
// Dates are relative to the real time the tests run: the endpoints compare against the real
// clock, so a fixed date here would turn "scheduled in 3 days" into the past once that day passes.
const NOW = new Date();
const item = (id: string, daysAgo: number, extra = {}) => ({ id, title: `News ${id}`, summary: null, linkUrl: null, isPublished: true, publishedAt: new Date(NOW.getTime() - daysAgo * DAY), createdAt: NOW, updatedAt: NOW, ...extra });
const token = (role: string) => generateAccessToken({ id: role.toLowerCase(), role: role as any });

beforeEach(() => {
  jest.clearAllMocks();
  db.user.findUnique.mockImplementation(async ({ where }: any) => ({ id: where.id, role: where.id === 'admin' ? 'ADMIN' : 'USER' }));
  db.news.aggregate.mockResolvedValue({ _max: { sortOrder: 7 } });
});

describe('band rules', () => {
  test('constants match the agreed design', () => {
    expect([BAND_SIZE, NEW_COUNT, NEW_DAYS]).toEqual([5, 2, 60]);
  });

  test('only the newest two items are new, and only while under 60 days old', () => {
    const live = [item('a', 1), item('b', 10), item('c', 12), item('d', 40), item('e', 50), item('f', 70), item('g', 90)];
    const state = bandState(live, NOW);
    expect(state.filter(s => s.inBand).map(s => s.id)).toEqual(['a', 'b', 'c', 'd', 'e']);
    expect(state.filter(s => s.isNew).map(s => s.id)).toEqual(['a', 'b']);
    expect(state[0].newUntil).toEqual(new Date(live[0].publishedAt.getTime() + 60 * DAY));
    expect(state[2].newUntil).toBeNull();
  });

  test('an item with its badge switched off is never new; the next item does not take its place', () => {
    const state = bandState([item('a', 1, { showBadge: false }), item('b', 2), item('c', 3)], NOW);
    expect(state.map(s => [s.id, s.isNew, s.inBand])).toEqual([['a', false, true], ['b', true, true], ['c', false, true]]);
  });

  test('showBadge is accepted on create and update, and must be true or false', async () => {
    db.news.create.mockImplementation(async ({ data }: any) => ({ id: 'n1', ...data }));
    const res = await request(app).post('/api/news').set('Authorization', `Bearer ${token('ADMIN')}`).send({ title: 'Valid title', showBadge: false });
    expect(res.status).toBe(201);
    expect(db.news.create.mock.calls[0][0].data.showBadge).toBe(false);
    const bad = await request(app).post('/api/news').set('Authorization', `Bearer ${token('ADMIN')}`).send({ title: 'Valid title', showBadge: 'no' });
    expect(bad.status).toBe(400);
  });

  test('the badge disappears exactly at 60 days, but the item stays in the band', () => {
    const [fresh, old] = bandState([item('a', 59.9), item('b', 60)], NOW);
    expect(fresh.isNew).toBe(true);
    expect(old.isNew).toBe(false);
    expect(old.inBand).toBe(true);
  });
});

describe('public band endpoint', () => {
  test('returns at most five live items with isNew flags and no admin fields', async () => {
    db.news.findMany.mockResolvedValue([item('a', 1), item('b', 70)]);
    const res = await request(app).get('/api/news');
    expect(res.status).toBe(200);
    expect(res.body.data.map((n: any) => [n.id, n.isNew])).toEqual([['a', true], ['b', false]]);
    expect(Object.keys(res.body.data[0]).sort()).toEqual(['id', 'isNew', 'linkUrl', 'publishedAt', 'summary', 'title']);
    const query = db.news.findMany.mock.calls[0][0];
    expect(query.take).toBe(5);
    expect(query.where.isPublished).toBe(true);
    expect(query.where.publishedAt.lte).toBeInstanceOf(Date);
  });
});

describe('admin endpoints', () => {
  test.each([[undefined, 401], ['USER', 403]])('%s cannot list, create, edit or delete news', async (role, status) => {
    const auth = (r: request.Test) => (role ? r.set('Authorization', `Bearer ${token(role)}`) : r);
    expect((await auth(request(app).get('/api/news/admin'))).status).toBe(status);
    expect((await auth(request(app).post('/api/news').send({ title: 'Hello world' }))).status).toBe(status);
    expect((await auth(request(app).patch('/api/news/x').send({ isPublished: false }))).status).toBe(status);
    expect((await auth(request(app).delete('/api/news/x'))).status).toBe(status);
    expect(db.news.create).not.toHaveBeenCalled();
  });

  test('admin list shows each item\'s band status', async () => {
    const future = { ...item('s', -3) };
    db.news.findMany
      .mockResolvedValueOnce([future, item('a', 1), item('h', 2, { isPublished: false }), item('b', 3), item('c', 4), item('d', 5), item('e', 6), item('f', 7)])
      .mockResolvedValueOnce([item('a', 1), item('b', 3), item('c', 4), item('d', 5), item('e', 6)]);
    const res = await request(app).get('/api/news/admin').set('Authorization', `Bearer ${token('ADMIN')}`);
    expect(res.status).toBe(200);
    const by = Object.fromEntries(res.body.data.map((n: any) => [n.id, [n.status, n.isNew]]));
    expect(by).toEqual({ s: ['SCHEDULED', false], a: ['IN_BAND', true], h: ['HIDDEN', false], b: ['IN_BAND', true], c: ['IN_BAND', false], d: ['IN_BAND', false], e: ['IN_BAND', false], f: ['OLDER', false] });
  });

  test('creates news with trimmed fields and an optional site link', async () => {
    db.news.create.mockImplementation(async ({ data }: any) => ({ id: 'n1', ...data }));
    const res = await request(app).post('/api/news').set('Authorization', `Bearer ${token('ADMIN')}`)
      .send({ title: '  Blood donation camp held in Lucknow ', summary: '', linkUrl: '/events', publishedAt: '2026-11-30T10:00:00.000Z' });
    expect(res.status).toBe(201);
    expect(db.news.create).toHaveBeenCalledWith({ data: { title: 'Blood donation camp held in Lucknow', summary: null, linkUrl: '/events', publishedAt: new Date('2026-11-30T10:00:00.000Z'), sortOrder: 8 } }); // new items go to the top
  });

  test.each([
    ['javascript:alert(1)', 400], ['//evil.example/x', 400], ['http://insecure.example', 400], ['data:text/html,x', 400],
    ['https://srnindia.org/news/1', 201], ['/become-member', 201],
  ])('link %s → %i', async (linkUrl, status) => {
    db.news.create.mockResolvedValue({ id: 'n1' });
    const res = await request(app).post('/api/news').set('Authorization', `Bearer ${token('ADMIN')}`).send({ title: 'Valid title', linkUrl });
    expect(res.status).toBe(status);
  });

  test.each([
    [{ title: 'ab' }, /at least 3/], [{ title: 'x'.repeat(161) }, /at most 160/], [{ title: 'Valid title', summary: 'x'.repeat(281) }, /at most 280/],
    [{ title: 'Valid title', publishedAt: 'not a date' }, /Invalid publish date/], [{ title: 'Valid title', role: 'ADMIN' }, /.+/],
  ])('rejects invalid input %j', async (body, message) => {
    const res = await request(app).post('/api/news').set('Authorization', `Bearer ${token('ADMIN')}`).send(body);
    expect(res.status).toBe(400);
    expect(res.body.message).toMatch(message);
    expect(db.news.create).not.toHaveBeenCalled();
  });

  test('moves an item up or down and renumbers the order; the ends and bad input are handled', async () => {
    const admin = `Bearer ${token('ADMIN')}`;
    db.news.findMany.mockResolvedValue([{ id: 'a', sortOrder: 3 }, { id: 'b', sortOrder: 2 }, { id: 'c', sortOrder: 1 }]);
    db.news.update.mockImplementation(async ({ where, data }: any) => ({ id: where.id, ...data }));
    const up = await request(app).post('/api/news/c/move').set('Authorization', admin).send({ direction: 'up' });
    expect(up.status).toBe(200);
    expect(db.news.findMany).toHaveBeenCalledWith(expect.objectContaining({ orderBy: [{ sortOrder: 'desc' }, { publishedAt: 'desc' }, { createdAt: 'desc' }] }));
    expect(db.news.update.mock.calls.map(([q]: any) => [q.where.id, q.data.sortOrder]).sort()).toEqual([['b', 1], ['c', 2]]);

    db.news.update.mockClear();
    const top = await request(app).post('/api/news/a/move').set('Authorization', admin).send({ direction: 'up' });
    expect(top.body.data).toEqual({ moved: false });
    expect(db.news.update).not.toHaveBeenCalled();

    expect((await request(app).post('/api/news/missing/move').set('Authorization', admin).send({ direction: 'down' })).status).toBe(404);
    expect((await request(app).post('/api/news/a/move').set('Authorization', admin).send({ direction: 'sideways' })).status).toBe(400);
    expect((await request(app).post('/api/news/a/move').set('Authorization', `Bearer ${token('USER')}`).send({ direction: 'down' })).status).toBe(403);
  });

  test('hides, edits and deletes existing news; missing items are 404', async () => {
    const admin = `Bearer ${token('ADMIN')}`;
    db.news.findUnique.mockImplementation(async ({ where }: any) => (where.id === 'n1' ? item('n1', 1) : null));
    db.news.update.mockImplementation(async ({ data }: any) => ({ ...item('n1', 1), ...data }));
    const hide = await request(app).patch('/api/news/n1').set('Authorization', admin).send({ isPublished: false });
    expect(hide.status).toBe(200);
    expect(db.news.update).toHaveBeenCalledWith({ where: { id: 'n1' }, data: { isPublished: false } });
    expect((await request(app).patch('/api/news/n1').set('Authorization', admin).send({})).status).toBe(400);
    expect((await request(app).patch('/api/news/missing').set('Authorization', admin).send({ title: 'New title' })).status).toBe(404);
    expect((await request(app).delete('/api/news/missing').set('Authorization', admin)).status).toBe(404);
    expect((await request(app).delete('/api/news/n1').set('Authorization', admin)).status).toBe(200);
    expect(db.news.delete).toHaveBeenCalledWith({ where: { id: 'n1' } });
  });
});
