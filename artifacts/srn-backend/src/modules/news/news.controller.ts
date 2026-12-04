import { Request, Response } from 'express';
import * as newsService from './news.service';
import { catchAsync } from '../../utils/catchAsync';
import { sendSuccess } from '../../utils/response';
import { uploadToSupabase } from '../../utils/upload';
import { AppError } from '../../utils/errors';

export const getBandNews = catchAsync(async (_req: Request, res: Response) => {
  sendSuccess(res, await newsService.getBandNews(), 'News fetched successfully');
});

export const getAllNews = catchAsync(async (_req: Request, res: Response) => {
  sendSuccess(res, await newsService.getAllNews(), 'All news fetched successfully');
});

export const createNews = catchAsync(async (req: Request, res: Response) => {
  sendSuccess(res, await newsService.createNews(req.body), 'News published', 201);
});

export const updateNews = catchAsync(async (req: Request, res: Response) => {
  sendSuccess(res, await newsService.updateNews(req.params.id as string, req.body), 'News updated');
});

export const moveNews = catchAsync(async (req: Request, res: Response) => {
  sendSuccess(res, await newsService.moveNews(req.params.id as string, req.body.direction), 'News order updated');
});

export const deleteNews = catchAsync(async (req: Request, res: Response) => {
  await newsService.deleteNews(req.params.id as string);
  sendSuccess(res, null, 'News deleted');
});

export const getNewsFeed = catchAsync(async (req: Request, res: Response) => {
  const requested = Math.floor(Number(req.query.page));
  const page = Number.isFinite(requested) ? Math.min(Math.max(requested, 1), 1000) : 1;
  sendSuccess(res, await newsService.getNewsFeed(page), 'News fetched successfully');
});

export const getPublicNewsItem = catchAsync(async (req: Request, res: Response) => {
  sendSuccess(res, await newsService.getPublicNewsItem(req.params.id as string), 'News item fetched successfully');
});

// Stores a picture for a news item and returns its public address, which the admin form then
// saves as imageUrl with the rest of the item.
export const uploadNewsImage = catchAsync(async (req: Request, res: Response) => {
  if (!req.file) throw new AppError('Choose an image to upload', 400);
  if (!req.file.mimetype.startsWith('image/')) throw new AppError('Only image files can be used as a news picture', 400);
  const url = await uploadToSupabase(req.file, 'complaints', 'news');
  sendSuccess(res, { url }, 'Image uploaded', 201);
});
