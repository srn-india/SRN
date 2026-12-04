import { prisma } from '../../lib/prisma';
import { AppError } from '../../utils/errors';

export const BAND_SIZE = 5;      // items shown in the home page news band
export const NEW_COUNT = 2;      // newest items that may carry the "New" badge
export const NEW_DAYS = 60;      // how long the badge lasts after publishing

const DAY = 24 * 60 * 60 * 1000;

type NewsRow = { id: string; publishedAt: Date; isPublished: boolean; showBadge?: boolean };

/**
 * The single source of the band rules. `live` is every published item whose publish date has
 * arrived, in the admin's order (top first). The first BAND_SIZE are in the band; of those, the first NEW_COUNT are
 * "new" while younger than NEW_DAYS, unless the item's badge is switched off (showBadge false).
 */
export const bandState = <T extends NewsRow>(live: T[], now = new Date()) =>
  live.map((item, index) => {
    const inBand = index < BAND_SIZE;
    const newUntil = new Date(item.publishedAt.getTime() + NEW_DAYS * DAY);
    const isNew = inBand && index < NEW_COUNT && newUntil > now && item.showBadge !== false;
    return { ...item, inBand, isNew, newUntil: isNew ? newUntil : null };
  });

const liveWhere = (now: Date) => ({ isPublished: true, publishedAt: { lte: now } });
// The admin sets the order with the up/down arrows (higher sortOrder first); the date only
// breaks ties, e.g. for items saved before the order existed.
const order = [{ sortOrder: 'desc' as const }, { publishedAt: 'desc' as const }, { createdAt: 'desc' as const }];

export const getBandNews = async (now = new Date()) => {
  const live = await prisma.news.findMany({ where: liveWhere(now), orderBy: order, take: BAND_SIZE });
  return bandState(live, now).map(({ id, title, summary, linkUrl, publishedAt, isNew }) => ({ id, title, summary, linkUrl, publishedAt, isNew }));
};

// Admin view: every item, plus where it currently stands in the band.
export const getAllNews = async (now = new Date()) => {
  const [all, live] = await Promise.all([
    prisma.news.findMany({ orderBy: order }),
    prisma.news.findMany({ where: liveWhere(now), orderBy: order, take: BAND_SIZE, select: { id: true, publishedAt: true, isPublished: true, showBadge: true } }),
  ]);
  const state = new Map(bandState(live, now).map(s => [s.id, s]));
  return all.map(item => {
    const s = state.get(item.id);
    const status = !item.isPublished ? 'HIDDEN' : item.publishedAt > now ? 'SCHEDULED' : s ? 'IN_BAND' : 'OLDER';
    return { ...item, status, isNew: s?.isNew ?? false, newUntil: s?.newUntil ?? null };
  });
};

export const FEED_PAGE_SIZE = 12; // items per page on the News & Media page
export const EXCERPT_LENGTH = 220;

const excerptOf = (text: string | null) => {
  if (!text) return null;
  const flat = text.replace(/\s+/g, ' ').trim();
  return flat.length > EXCERPT_LENGTH ? `${flat.slice(0, EXCERPT_LENGTH).trimEnd()}…` : flat;
};

const feedSelect = { id: true, title: true, summary: true, content: true, imageUrl: true, linkUrl: true, publishedAt: true, showBadge: true } as const;

// News & Media page: every live item, newest first, one page at a time. The full details are
// cut down to a short excerpt here; the detail endpoint returns them whole.
export const getNewsFeed = async (page = 1, now = new Date()) => {
  const where = liveWhere(now);
  const [rows, total] = await Promise.all([
    prisma.news.findMany({ where, orderBy: order, skip: (page - 1) * FEED_PAGE_SIZE, take: FEED_PAGE_SIZE, select: feedSelect }),
    prisma.news.count({ where }),
  ]);
  const items = rows.map(({ content, ...rest }) => ({ ...rest, excerpt: excerptOf(content), hasDetails: !!content }));
  return { items, page, pageSize: FEED_PAGE_SIZE, total, totalPages: Math.max(1, Math.ceil(total / FEED_PAGE_SIZE)) };
};

// One live item for its detail page. Hidden and scheduled items are not found.
export const getPublicNewsItem = async (id: string, now = new Date()) => {
  const item = await prisma.news.findFirst({ where: { id, ...liveWhere(now) }, select: feedSelect });
  if (!item) throw new AppError('News item not found', 404);
  return item;
};

// A new item goes to the top of the list.
export const createNews = async (data: { title: string; summary?: string | null; content?: string | null; imageUrl?: string | null; linkUrl?: string | null; publishedAt?: Date; isPublished?: boolean; showBadge?: boolean }) => {
  const { _max } = await prisma.news.aggregate({ _max: { sortOrder: true } });
  return prisma.news.create({ data: { ...data, sortOrder: (_max.sortOrder ?? 0) + 1 } });
};

// Moves one item a place up or down in the admin's order (across every item, hidden and
// scheduled ones included), then renumbers the list so the order stays clean.
export const moveNews = async (id: string, direction: 'up' | 'down') => {
  const all = await prisma.news.findMany({ orderBy: order, select: { id: true, sortOrder: true } });
  const index = all.findIndex(n => n.id === id);
  if (index === -1) throw new AppError('News item not found', 404);
  const target = direction === 'up' ? index - 1 : index + 1;
  if (target < 0 || target >= all.length) return { moved: false };
  [all[index], all[target]] = [all[target], all[index]];
  const updates = all
    .map((n, i) => ({ id: n.id, sortOrder: all.length - i, changed: n.sortOrder !== all.length - i }))
    .filter(n => n.changed)
    .map(n => prisma.news.update({ where: { id: n.id }, data: { sortOrder: n.sortOrder } }));
  await prisma.$transaction(updates);
  return { moved: true };
};

export const updateNews = async (id: string, data: Record<string, unknown>) => {
  const existing = await prisma.news.findUnique({ where: { id } });
  if (!existing) throw new AppError('News item not found', 404);
  return prisma.news.update({ where: { id }, data });
};

export const deleteNews = async (id: string) => {
  const existing = await prisma.news.findUnique({ where: { id } });
  if (!existing) throw new AppError('News item not found', 404);
  await prisma.news.delete({ where: { id } });
};
