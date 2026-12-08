import dotenv from 'dotenv';
dotenv.config();

import * as Sentry from '@sentry/node';
import { nodeProfilingIntegration } from '@sentry/profiling-node';

Sentry.init({
  dsn: process.env.SENTRY_DSN || '',
  // Never report from automated test runs, and tag every event with the real environment
  enabled: process.env.NODE_ENV !== 'test',
  environment: process.env.SENTRY_ENVIRONMENT || process.env.NODE_ENV || 'development',
  integrations: [
    nodeProfilingIntegration(),
  ],
  tracesSampleRate: 1.0,
  profilesSampleRate: 1.0,
});

import express, { Request, Response, NextFunction } from 'express';
import cors from 'cors';
import helmet from 'helmet';
import cookieParser from 'cookie-parser';
import rateLimit from 'express-rate-limit';

import swaggerUi from 'swagger-ui-express';
import { swaggerSpec } from './config/swagger';

// Import Routes
import authRoutes from './modules/auth/auth.routes';
import userRoutes from './modules/user/user.routes';
import adminRoutes from './modules/admin/admin.routes';
import eventsRoutes from './modules/events/events.routes';
import postsRoutes from './modules/posts/posts.routes';
import forumRoutes from './modules/forum/forum.routes';
import notificationRoutes from './modules/notification/notification.routes';
import paymentRoutes from './modules/payment/payment.routes';
import membershipRoutes from './modules/membership/membership.routes';
import complaintRoutes from './modules/complaint/complaint.routes';
import articleRoutes from './modules/article/article.routes';
import applicationRoutes from './modules/application/application.routes';
import manualPaymentRoutes from './modules/manual-payment/manual-payment.routes';
import newsRoutes from './modules/news/news.routes';
import receiptRoutes from './modules/receipts/receipts.routes';
import { sendEmail, getEmailDiagnostics } from './utils/email.service';
import { getGmailDiagnostics } from './utils/gmail.service';
import { createServer } from 'http';
import { initSocket } from './lib/socket';
import logger from './utils/logger';
import { sanitizeInput } from './middleware/sanitize';

const app = express();
app.set('trust proxy', 1);
const PORT = process.env.PORT || 3000;

// Middleware
app.use(helmet({
  contentSecurityPolicy: {
    useDefaults: true,
    directives: {
      "default-src": ["'none'"],
      "script-src": ["'self'"],
      "connect-src": ["'self'"],
      "img-src": ["'self'"],
      "style-src": ["'self'"],
      "base-uri": ["'self'"],
      "form-action": ["'self'"]
    }
  }
}));

// Custom Security Headers to satisfy OWASP ZAP
app.use((req: Request, res: Response, next: NextFunction) => {
  res.setHeader('Permissions-Policy', 'geolocation=(), microphone=(), camera=()');
  res.setHeader('Cache-Control', 'no-store, no-cache, must-revalidate, proxy-revalidate');
  res.setHeader('Pragma', 'no-cache');
  res.setHeader('Expires', '0');
  next();
});
const allowedOrigins = [
  'http://localhost:8080',
  'http://localhost:5173',
  'http://localhost:8083',
  'http://127.0.0.1:8080',
  'http://127.0.0.1:5173',
  'http://127.0.0.1:8083',
  'http://10.209.8.173:8080',
  'http://10.209.8.173:8083',
  process.env.FRONTEND_URL
].filter(Boolean) as string[];

app.use(cors({
  origin: (origin, callback) => {
    // Dynamically check if the origin is localhost, local IP or matches a Vercel preview domain for this app
    const isVercelAllowed = origin && origin.startsWith('https://srn-') && origin.endsWith('.vercel.app');
    const isLocalNetwork = origin && (origin.startsWith('http://192.168.') || origin.startsWith('http://10.'));

    if (!origin || allowedOrigins.includes(origin) || isVercelAllowed || isLocalNetwork) {
      callback(null, true);
    } else {
      console.error(`CORS Blocked: Origin "${origin}" is not in the allowed list:`, allowedOrigins);
      callback(new Error('Not allowed by CORS'));
    }
  },
  credentials: true
}));
app.use(express.json({ limit: '50mb' }));
app.use(express.urlencoded({ extended: true, limit: '50mb' }));
app.use(cookieParser());
app.use(sanitizeInput);

// Static Files
app.use('/uploads', express.static('uploads'));

// Rate Limiting
if (process.env.NODE_ENV !== 'test' && process.env.NODE_ENV !== 'development') {
  const limiter = rateLimit({
    windowMs: 15 * 60 * 1000, // 15 minutes
    max: 100, // Limit each IP to 100 requests per windowMs
    standardHeaders: 'draft-8',
    legacyHeaders: false,
    handler: (req: Request, res: Response) => {
      res.status(429).json({
        success: false,
        message: 'Too many requests, please try again later.'
      });
    }
  });
  app.use('/api', limiter);
}

// Basic Route
app.get('/', (req: Request, res: Response) => {
  res.json({ success: true, message: 'SRN Backend API is running' });
});

// Swagger Documentation
app.use('/api/docs', swaggerUi.serve, swaggerUi.setup(swaggerSpec));

// ── Mail diagnostic endpoints (admin-secret protected, no auth token needed) ──
app.get('/api/admin/mail-status', (req: Request, res: Response) => {
  const secret = process.env.ADMIN_SECRET || 'srn-admin-test-2026';
  if (req.headers['x-admin-secret'] !== secret) {
    return res.status(403).json({ success: false, message: 'Forbidden' });
  }
  res.json({
    success: true,
    diagnostics: getGmailDiagnostics(),
  });
});

app.get('/api/admin/test-smtp', async (req: Request, res: Response) => {
  const secret = process.env.ADMIN_SECRET || 'srn-admin-test-2026';
  if (req.headers['x-admin-secret'] !== secret) {
    return res.status(403).json({ success: false, message: 'Forbidden' });
  }
  const to = (req.query.to as string) || process.env.EMAIL_USER || 'srnindia.admin@gmail.com';
  const diag = getGmailDiagnostics();
  const emailDiag = getEmailDiagnostics();
  try {
    const startTime = Date.now();
    const info = await sendEmail(
      to,
      '✅ SRN Email Diagnostic Test',
      `<h2>SRN Email Service Test</h2>
       <p>This is a diagnostic email sent from the deployed Render backend.</p>
       <p><b>Time:</b> ${new Date().toISOString()}</p>
       <p><b>Resend Configured:</b> ${emailDiag.hasResendApiKey ? 'YES' : 'NO'}</p>
       <p><b>Gmail OAuth API Configured:</b> ${diag.isConfigured ? 'YES' : 'NO'}</p>
       <p><b>EMAIL_HOST:</b> ${process.env.EMAIL_HOST || '(not set)'}</p>`,
      'SRN Email test succeeded'
    );
    const duration = Date.now() - startTime;
    res.json({ success: true, message: 'Test email sent successfully', durationMs: duration, to, diagnostics: diag, emailDiagnostics: emailDiag, info });
  } catch (err: any) {
    res.status(500).json({ success: false, message: 'Email dispatch failed', diagnostics: diag, emailDiagnostics: emailDiag, error: err.message });
  }
});


// Route Middleware
app.use('/api/auth', authRoutes);
app.use('/api/users', userRoutes);
app.use('/api/admin', adminRoutes);
app.use('/api/events', eventsRoutes);
app.use('/api/posts', postsRoutes);
app.use('/api/forum', forumRoutes);
app.use('/api/notifications', notificationRoutes);
app.use('/api/payments', paymentRoutes);
app.use('/api/memberships', membershipRoutes);
app.use('/api/admin', adminRoutes);
app.use('/api/complaints', complaintRoutes);
app.use('/api/articles', articleRoutes);
app.use('/api/applications', applicationRoutes);
app.use('/api/manual-payments', manualPaymentRoutes);
app.use('/api/news', newsRoutes);
app.use('/api/receipts', receiptRoutes);

Sentry.setupExpressErrorHandler(app, {
  // "Record not found" (Prisma P2025) is a normal 404 for the client, not a server bug
  shouldHandleError: (err: any) => {
    if (err?.code === 'P2025') return false;
    const status = Number(err?.statusCode ?? err?.status ?? 500);
    return status >= 500;
  },
});

// Error Handling Middleware
app.use((err: any, req: Request, res: Response, next: NextFunction) => {
  if (err.isOperational) {
    return res.status(err.statusCode || 400).json({
      success: false,
      message: err.message
    });
  }

  logger.error(err.stack || err.message);

  if (err.code === 'P2025') {
    return res.status(404).json({
      success: false,
      message: 'Record not found',
      error: process.env.NODE_ENV === 'development' ? err : {}
    });
  }

  res.status(err.statusCode || 500).json({
    success: false,
    message: err.message || 'Internal Server Error',
    error: process.env.NODE_ENV === 'development' ? err : {}
  });
});

const httpServer = createServer(app);
initSocket(httpServer);

if (process.env.NODE_ENV !== 'test' && !process.env.VERCEL) {
  const port = typeof PORT === 'string' ? parseInt(PORT, 10) : PORT;
  httpServer.listen(port, '0.0.0.0', () => {
    console.log(`[BOOT] Server successfully bound to 0.0.0.0 on port ${port}`);
    logger.info(`Server is running on port ${port}`);
  });
}

export default app;
