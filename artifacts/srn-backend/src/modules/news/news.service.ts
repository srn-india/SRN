import { prisma } from '../../lib/prisma';
import { AppError } from '../../utils/errors';

export const BAND_SIZE = 5;      // items shown in the home page news band
export const NEW_COUNT = 2;      // newest items that may carry the "New" badge
export const NEW_DAYS = 60;      // how long the badge lasts after publishing

const DAY = 24 * 60 * 60 * 1000;

type NewsRow = { id: string; publishedAt: Date; isPublished: boolean };

/**
 * The single source of the band rules. `live` is every published item whose publish date has
 * arrived, newest first. The first BAND_SIZE are in the band; of those, the first NEW_COUNT are
 * "new" while younger than NEW_DAYS.
 */
export const bandState = <T extends NewsRow>(live: T[], now = new Date()) =>
  live.map((item, index) => {
    const inBand = index < BAND_SIZE;
    const newUntil = new Date(item.publishedAt.getTime() + NEW_DAYS * DAY);
    const isNew = inBand && index < NEW_COUNT && newUntil > now;
    return { ...item, inBand, isNew, newUntil: isNew ? newUntil : null };
  });

const liveWhere = (now: Date) => ({ isPublished: true, publishedAt: { lte: now } });
const order = [{ publishedAt: 'desc' as const }, { createdAt: 'desc' as const }];

export const getBandNews = async (now = new Date()) => {
  const live = await prisma.news.findMany({ where: liveWhere(now), orderBy: order, take: BAND_SIZE });
  return bandState(live, now).map(({ id, title, summary, linkUrl, publishedAt, isNew }) => ({ id, title, summary, linkUrl, publishedAt, isNew }));
};

// Admin view: every item, plus where it currently stands in the band.
export const getAllNews = async (now = new Date()) => {
  const [all, live] = await Promise.all([
    prisma.news.findMany({ orderBy: order }),
    prisma.news.findMany({ where: liveWhere(now), orderBy: order, take: BAND_SIZE, select: { id: true, publishedAt: true, isPublished: true } }),
  ]);
  const state = new Map(bandState(live, now).map(s => [s.id, s]));
  return all.map(item => {
    const s = state.get(item.id);
    const status = !item.isPublished ? 'HIDDEN' : item.publishedAt > now ? 'SCHEDULED' : s ? 'IN_BAND' : 'OLDER';
    return { ...item, status, isNew: s?.isNew ?? false, newUntil: s?.newUntil ?? null };
  });
};

export const createNews = (data: { title: string; summary?: string | null; linkUrl?: string | null; publishedAt?: Date; isPublished?: boolean }) =>
  prisma.news.create({ data });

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
