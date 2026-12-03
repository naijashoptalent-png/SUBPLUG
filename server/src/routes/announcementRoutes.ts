import { Request, Response, Router } from 'express';
import { authenticate } from '../middleware/auth';
import { asyncHandler } from '../utils/asyncHandler';
import { getActiveBanners } from '../services/announcementService';

const router = Router();
router.use(authenticate);

/** Banners for the signed-in user's audience (customers, agents or staff). */
router.get(
  '/active',
  asyncHandler(async (req: Request, res: Response) => {
    res.json({ data: await getActiveBanners(req.user!.id) });
  })
);

export default router;
