import { Request, Response } from 'express';
import { catchAsync } from '../../utils/catchAsync';
import { sendSuccess } from '../../utils/response';
import { AppError } from '../../utils/errors';
import * as service from './receipts.service';

export const list = catchAsync(async (req: Request, res: Response) => {
  const type = req.query.type ? String(req.query.type).toUpperCase() : undefined;
  if (type && type !== 'DONATION' && type !== 'MEMBERSHIP') throw new AppError('type must be DONATION or MEMBERSHIP', 400);
  const q = req.query.q ? String(req.query.q).slice(0, 100) : undefined;
  sendSuccess(res, await service.listReceipts({ type: type as service.ReceiptKind | undefined, q }), 'Receipts fetched successfully');
});

export const download = catchAsync(async (req: Request, res: Response) => {
  const { pdf, filename } = await service.buildReceiptPdf(String(req.params.key));
  res.setHeader('Content-Type', 'application/pdf');
  res.setHeader('Content-Disposition', `attachment; filename="${filename}"`);
  res.setHeader('Cache-Control', 'no-store');
  res.send(pdf);
});
