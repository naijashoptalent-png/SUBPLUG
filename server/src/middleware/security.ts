import cors, { CorsOptions } from 'cors';
import helmet from 'helmet';
import hpp from 'hpp';
import compression from 'compression';
import { Express } from 'express';
import { isAllowedOrigin, isProduction } from '../config/env';
import { AppError } from '../utils/AppError';

const corsOptions: CorsOptions = {
  origin(origin, callback) {
    if (!origin || isAllowedOrigin(origin)) return callback(null, true);
    return callback(new AppError(403, 'CORS_ORIGIN_DENIED', 'This origin is not allowed to access the API'));
  },
  credentials: true,
  methods: ['GET', 'POST', 'PUT', 'PATCH', 'DELETE', 'OPTIONS'],
  allowedHeaders: ['Content-Type', 'Authorization', 'X-CSRF-Token', 'Idempotency-Key', 'X-Request-Id', 'X-SubPlug-Client'],
  exposedHeaders: ['X-Request-Id', 'RateLimit', 'RateLimit-Policy'],
  maxAge: 600,
};

export function applySecurity(app: Express): void {
  app.disable('x-powered-by');
  app.use(
    helmet({
      contentSecurityPolicy: false, // API serves JSON; CSP is configured on the static frontend
      crossOriginResourcePolicy: { policy: 'cross-origin' },
      hsts: isProduction ? { maxAge: 31536000, includeSubDomains: true, preload: true } : false,
      referrerPolicy: { policy: 'no-referrer' },
    })
  );
  // Payment webhooks are server-to-server calls, not browser requests. The
  // browser origin check must never turn away a provider's notification;
  // each webhook proves itself with its signature instead.
  const corsMiddleware = cors(corsOptions);
  app.use((req, res, next) => (req.path.startsWith('/api/v1/webhooks/') ? next() : corsMiddleware(req, res, next)));
  app.options('*', cors(corsOptions));
  app.use(hpp());
  app.use(compression());
}
