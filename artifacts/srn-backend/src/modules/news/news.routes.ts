import { Router } from 'express';
import * as newsController from './news.controller';
import { protect } from '../../middleware/auth';
import { restrictTo } from '../../middleware/role';
import { validate } from '../../middleware/validate';
import { upload } from '../../utils/upload';
import { createNewsSchema, moveNewsSchema, updateNewsSchema } from './news.validation';

const router = Router();
const adminOnly = [protect, restrictTo('ADMIN')];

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

/**
 * @swagger
 * /api/news/admin:
 *   get:
 *     summary: All news items with their band status (Admin only)
 *     tags: [News]
 *     security:
 *       - bearerAuth: []
 */
router.get('/admin', ...adminOnly, newsController.getAllNews);

/**
 * @swagger
 * /api/news/feed:
 *   get:
 *     summary: Published news for the News & Media page, newest first, 12 per page
 *     tags: [News]
 *     parameters:
 *       - in: query
 *         name: page
 *         schema: { type: integer, minimum: 1 }
 */
router.get('/feed', newsController.getNewsFeed);

/**
 * @swagger
 * /api/news/{id}:
 *   get:
 *     summary: One published news item with its full details
 *     tags: [News]
 */
router.get('/:id', newsController.getPublicNewsItem);

// Admin only
router.use(...adminOnly);

/**
 * @swagger
 * /api/news/image:
 *   post:
 *     summary: Upload a news picture (multipart field "image", max 5 MB) and get its address (Admin only)
 *     tags: [News]
 *     security:
 *       - bearerAuth: []
 */
router.post('/image', upload.single('image'), newsController.uploadNewsImage);
router.post('/', validate(createNewsSchema), newsController.createNews);
/**
 * @swagger
 * /api/news/{id}/move:
 *   post:
 *     summary: Move a news item one place up or down in the display order (Admin only)
 *     tags: [News]
 *     security:
 *       - bearerAuth: []
 */
router.post('/:id/move', validate(moveNewsSchema), newsController.moveNews);
router.patch('/:id', validate(updateNewsSchema), newsController.updateNews);
router.delete('/:id', newsController.deleteNews);

export default router;
