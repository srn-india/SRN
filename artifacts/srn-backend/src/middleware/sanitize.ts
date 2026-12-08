import { Request, Response, NextFunction } from 'express';
import sanitizeHtml from 'sanitize-html';

/**
 * Password fields must not be HTML-escaped or stripped (e.g. '&' -> '&amp;'),
 * otherwise valid characters in passwords fail bcrypt comparison.
 */
const SKIP_SANITIZE_KEYS = new Set([
  'password',
  'newPassword',
  'currentPassword',
  'oldPassword',
  'confirmPassword',
]);

/**
 * Recursively sanitizes string inputs to prevent XSS attacks.
 * Strips all HTML tags completely from strings.
 */
const sanitizeValue = (value: any): any => {
  if (typeof value === 'string') {
    return sanitizeHtml(value, {
      allowedTags: [],
      allowedAttributes: {},
    });
  }
  if (Array.isArray(value)) {
    return value.map(sanitizeValue);
  }
  if (value !== null && typeof value === 'object') {
    const sanitizedObj: any = {};
    for (const key in value) {
      if (Object.prototype.hasOwnProperty.call(value, key)) {
        sanitizedObj[key] = SKIP_SANITIZE_KEYS.has(key)
          ? value[key]
          : sanitizeValue(value[key]);
      }
    }
    return sanitizedObj;
  }
  return value;
};

export const sanitizeInput = (req: Request, res: Response, next: NextFunction) => {
  if (req.body) {
    req.body = sanitizeValue(req.body);
  }
  next();
};
