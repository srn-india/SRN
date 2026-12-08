import { Router } from 'express';
import { protect } from '../../middleware/auth';
import { restrictTo } from '../../middleware/role';
import * as ctrl from './receipts.controller';

const router = Router();
router.use(protect, restrictTo('ADMIN'));

/**
 * @swagger
 * /api/receipts/admin:
 *   get:
 *     summary: Approved/successful donations and memberships that have a receipt (Admin only)
 *     tags: [Receipts]
 *     security:
 *       - bearerAuth: []
 *     parameters:
 *       - in: query
 *         name: type
 *         schema: { type: string, enum: [DONATION, MEMBERSHIP] }
 *       - in: query
 *         name: q
 *         schema: { type: string }
 *         description: Search by name, email, phone, transaction reference or receipt number
 */
router.get('/admin', ctrl.list);

/**
 * @swagger
 * /api/receipts/admin/{key}/pdf:
 *   get:
 *     summary: Download the official receipt PDF for one listed payment (Admin only)
 *     tags: [Receipts]
 *     security:
 *       - bearerAuth: []
 */
router.get('/admin/:key/pdf', ctrl.download);

export default router;
