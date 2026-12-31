import { Router } from 'express';
import * as controller from '../controllers/webhooksController';
import { webhookLimiter } from '../middleware/rateLimit';

const router = Router();
router.post('/paystack', webhookLimiter, controller.paystackWebhook);
router.post('/flutterwave', webhookLimiter, controller.flutterwaveWebhook);
router.post('/billstack', webhookLimiter, controller.billstackWebhook);
// A browser visit or a dashboard "test URL" check: confirms the address is live, processes nothing.
router.get('/billstack', webhookLimiter, (_req, res) => {
  res.json({ status: true, message: 'BillStack webhook is live. Payment notifications must be sent with POST.' });
});

export default router;
