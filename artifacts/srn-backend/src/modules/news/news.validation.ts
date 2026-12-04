import { z } from 'zod';

// A link may be a path on this site ("/events") or an https:// address. Anything else
// (javascript:, data:, protocol-relative "//host") is rejected.
const linkUrl = z
  .string()
  .trim()
  .max(500, 'Link must be at most 500 characters')
  .refine(v => v === '' || (/^\/(?!\/)/.test(v)) || /^https:\/\/[^\s]+$/i.test(v), 'Link must start with / or https://')
  .transform(v => (v === '' ? null : v));

// Pictures are uploaded through POST /api/news/image, which returns an https:// address.
const imageUrl = z
  .string()
  .trim()
  .max(500, 'Image address must be at most 500 characters')
  .refine(v => v === '' || /^https:\/\/[^\s]+$/i.test(v), 'Image must be an https:// address')
  .transform(v => (v === '' ? null : v));

export const CONTENT_MAX = 10000;

const optionalText = (max: number, label: string) =>
  z.string().trim().max(max, `${label} must be at most ${max} characters`).transform(v => (v === '' ? null : v));

const publishedAt = z
  .string()
  .refine(v => !Number.isNaN(Date.parse(v)), 'Invalid publish date')
  .transform(v => new Date(v));

const fields = {
  title: z.string().trim().min(3, 'Title must be at least 3 characters').max(160, 'Title must be at most 160 characters'),
  summary: optionalText(280, 'Summary').nullable(),
  content: optionalText(CONTENT_MAX, 'Details').nullable(),
  imageUrl: imageUrl.nullable(),
  linkUrl: linkUrl.nullable(),
  publishedAt,
  isPublished: z.boolean(),
  showBadge: z.boolean(),
};

export const createNewsSchema = z.object({
  body: z.object({
    title: fields.title,
    summary: fields.summary.optional(),
    content: fields.content.optional(),
    imageUrl: fields.imageUrl.optional(),
    linkUrl: fields.linkUrl.optional(),
    publishedAt: fields.publishedAt.optional(),
    isPublished: fields.isPublished.optional(),
    showBadge: fields.showBadge.optional(),
  }).strict(),
});

export const moveNewsSchema = z.object({
  body: z.object({ direction: z.enum(['up', 'down']) }).strict(),
});

export const updateNewsSchema = z.object({
  body: z.object({
    title: fields.title.optional(),
    summary: fields.summary.optional(),
    content: fields.content.optional(),
    imageUrl: fields.imageUrl.optional(),
    linkUrl: fields.linkUrl.optional(),
    publishedAt: fields.publishedAt.optional(),
    isPublished: fields.isPublished.optional(),
    showBadge: fields.showBadge.optional(),
  }).strict().refine(b => Object.keys(b).length > 0, 'Nothing to update'),
});

