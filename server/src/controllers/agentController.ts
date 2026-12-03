import { Request, Response } from 'express';
import { asyncHandler } from '../utils/asyncHandler';
import * as agentService from '../services/agentService';

export const getOverview = asyncHandler(async (req: Request, res: Response) => {
  res.json({ data: await agentService.getAgentOverview(req.user!.id) });
});

export const apply = asyncHandler(async (req: Request, res: Response) => {
  const data = await agentService.applyForAgent({
    userId: req.user!.id,
    businessName: req.body.businessName,
    businessPhone: req.body.businessPhone,
    location: req.body.location,
    expectedMonthlyVolume: req.body.expectedMonthlyVolume,
    note: req.body.note,
    req,
  });
  res.status(201).json({ data });
});

export const getDashboard = asyncHandler(async (req: Request, res: Response) => {
  res.json({ data: await agentService.getAgentDashboard(req.user!.id) });
});

export const getPriceList = asyncHandler(async (req: Request, res: Response) => {
  res.json({ data: await agentService.getAgentPriceList(req.user!.id) });
});
