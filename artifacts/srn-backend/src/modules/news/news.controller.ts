import { Request, Response } from 'express';
import * as newsService from './news.service';
import { catchAsync } from '../../utils/catchAsync';
import { sendSuccess } from '../../utils/response';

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

export const deleteNews = catchAsync(async (req: Request, res: Response) => {
  await newsService.deleteNews(req.params.id as string);
  sendSuccess(res, null, 'News deleted');
});
