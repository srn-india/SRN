import { z } from 'zod';

// A link may be a path on this site ("/events") or an https:// address. Anything else
// (javascript:, data:, protocol-relative "//host") is rejected.
const linkUrl = z
  .string()
  .trim()
  .max(500, 'Link must be at most 500 characters')
  .refine(v => v === '' || (/^\/(?!\/)/.test(v)) || /^https:\/\/[^\s]+$/i.test(v), 'Link must start with / or https://')
  .transform(v => (v === '' ? null : v));

const optionalText = (max: number, label: string) =>
  z.string().trim().max(max, `${label} must be at most ${max} characters`).transform(v => (v === '' ? null : v));

const publishedAt = z
  .string()
  .refine(v => !Number.isNaN(Date.parse(v)), 'Invalid publish date')
  .transform(v => new Date(v));

const fields = {
  title: z.string().trim().min(3, 'Title must be at least 3 characters').max(160, 'Title must be at most 160 characters'),
  summary: optionalText(280, 'Summary').nullable(),
  linkUrl: linkUrl.nullable(),
  publishedAt,
  isPublished: z.boolean(),
};

export const createNewsSchema = z.object({
  body: z.object({
    title: fields.title,
    summary: fields.summary.optional(),
    linkUrl: fields.linkUrl.optional(),
    publishedAt: fields.publishedAt.optional(),
    isPublished: fields.isPublished.optional(),
  }).strict(),
});

export const updateNewsSchema = z.object({
  body: z.object({
    title: fields.title.optional(),
    summary: fields.summary.optional(),
    linkUrl: fields.linkUrl.optional(),
    publishedAt: fields.publishedAt.optional(),
    isPublished: fields.isPublished.optional(),
  }).strict().refine(b => Object.keys(b).length > 0, 'Nothing to update'),
});
