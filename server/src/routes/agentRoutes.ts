import { Router } from 'express';
import { authenticate } from '../middleware/auth';
import { contactLimiter } from '../middleware/rateLimit';
import { validate } from '../middleware/validate';
import { agentApplicationSchema } from '../validators/schemas';
import * as controller from '../controllers/agentController';

const router = Router();
router.use(authenticate);

router.get('/', controller.getOverview);
router.post('/apply', contactLimiter, validate({ body: agentApplicationSchema }), controller.apply);
router.get('/dashboard', controller.getDashboard);
router.get('/price-list', controller.getPriceList);

export default router;
