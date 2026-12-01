import { Router } from 'express';
import * as newsController from './news.controller';
import { protect } from '../../middleware/auth';
import { restrictTo } from '../../middleware/role';
import { validate } from '../../middleware/validate';
import { createNewsSchema, updateNewsSchema } from './news.validation';

const router = Router();

/**
 * @swagger
 * /api/news:
 *   get:
 *     summary: Latest news for the home page band (up to 5, newest first, with isNew flags)
 *     tags: [News]
 *     responses:
 *       200:
 *         description: News items
 */
router.get('/', newsController.getBandNews);

// Admin only
router.use(protect, restrictTo('ADMIN'));

/**
 * @swagger
 * /api/news/admin:
 *   get:
 *     summary: All news items with their band status (Admin only)
 *     tags: [News]
 *     security:
 *       - bearerAuth: []
 */
router.get('/admin', newsController.getAllNews);
router.post('/', validate(createNewsSchema), newsController.createNews);
router.patch('/:id', validate(updateNewsSchema), newsController.updateNews);
router.delete('/:id', newsController.deleteNews);

export default router;
