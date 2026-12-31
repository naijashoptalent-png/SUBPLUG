import { z } from 'zod';
import {
  AGENT_STATUSES,
  AGENT_VOLUME_BANDS,
  FUNDING_STATUSES,
  HISTORY_KINDS,
  HISTORY_STATUSES,
  NETWORKS,
  SERVICE_TYPES,
  TRANSACTION_STATUSES,
} from '../config/constants';
import { PAYMENT_GATEWAY_KEYS } from '../config/paymentGateways';

export const emailSchema = z.string().trim().toLowerCase().email('Enter a valid email address').max(254);
export const phoneSchema = z
  .string()
  .trim()
  .min(10, 'Enter a valid Nigerian phone number')
  .max(20)
  .regex(/^\+?[0-9\s()-]+$/, 'Phone number can only contain digits, spaces and +()-');

export const passwordSchema = z
  .string()
  .min(10, 'Password must be at least 10 characters')
  .max(128, 'Password is too long')
  .regex(/[a-z]/, 'Password must include a lowercase letter')
  .regex(/[A-Z]/, 'Password must include an uppercase letter')
  .regex(/[0-9]/, 'Password must include a number')
  .regex(/[^A-Za-z0-9]/, 'Password must include a symbol');

export const objectIdSchema = z.string().regex(/^[a-f0-9]{24}$/i, 'Invalid identifier');
export const idempotencyHeaderSchema = z.string().regex(/^[A-Za-z0-9_-]{8,100}$/);

export const registerSchema = z
  .object({
    fullName: z.string().trim().min(2, 'Enter your full name').max(100),
    email: emailSchema,
    phone: phoneSchema,
    password: passwordSchema,
    confirmPassword: z.string(),
    referralCode: z.string().trim().max(30).optional().or(z.literal('')),
    acceptTerms: z.boolean().optional(),
  })
  .refine((data) => data.password === data.confirmPassword, {
    message: 'Passwords do not match',
    path: ['confirmPassword'],
  });

export const loginSchema = z.object({
  email: emailSchema,
  password: z.string().min(1, 'Password is required').max(128),
});

export const refreshSchema = z.object({}).passthrough();

export const forgotPasswordSchema = z.object({ email: emailSchema });
export const resetPasswordSchema = z
  .object({
    token: z.string().min(20).max(200),
    password: passwordSchema,
    confirmPassword: z.string(),
  })
  .refine((d) => d.password === d.confirmPassword, { message: 'Passwords do not match', path: ['confirmPassword'] });

export const changePasswordSchema = z
  .object({
    currentPassword: z.string().min(1),
    newPassword: passwordSchema,
    confirmPassword: z.string(),
  })
  .refine((d) => d.newPassword === d.confirmPassword, { message: 'Passwords do not match', path: ['confirmPassword'] });

export const updateProfileSchema = z
  .object({
    fullName: z.string().trim().min(2).max(100).optional(),
    phone: phoneSchema.optional(),
  })
  .refine((d) => Object.keys(d).length > 0, { message: 'No changes supplied' });

export const twoFactorCodeSchema = z.object({ code: z.string().regex(/^\d{6}$/, 'Enter the 6-digit code') });
export const twoFactorLoginSchema = z.object({
  challengeToken: z.string().min(20),
  code: z.string().regex(/^\d{6}$/, 'Enter the 6-digit code'),
});
export const twoFactorDisableSchema = z.object({
  code: z.string().regex(/^\d{6}$/, 'Enter the 6-digit code'),
  password: z.string().min(1),
});

const amountMinorSchema = z
  .number({ invalid_type_error: 'Enter a valid amount' })
  .int('Amount must be in whole kobo')
  .positive('Amount must be positive');

export const fundWalletSchema = z.object({
  amountMinor: amountMinorSchema,
  gateway: z
    .string()
    .trim()
    .toLowerCase()
    .regex(/^[a-z0-9_-]{2,30}$/, 'Choose a valid payment method')
    .optional(),
});

export const virtualAccountSchema = z.object({
  nin: z.string().trim().regex(/^[1-9]\d{10}$/, 'Enter your 11-digit NIN'),
});

export const billstackAccountSchema = z.object({
  // Only needed when the partner bank is PalmPay. Sent to BillStack, never stored.
  nin: z.string().trim().regex(/^[1-9]\d{10}$/, 'Enter your 11-digit NIN').optional(),
});

export const manualFundingSchema = z.object({
  amountMinor: amountMinorSchema,
  senderName: z.string().trim().min(2).max(100),
  senderBank: z.string().trim().min(2).max(80),
  transferReference: z.string().trim().min(3).max(100),
});

/** Optional checkout coupon; checked against the coupon's rules at purchase time. */
const couponCodeSchema = z
  .string()
  .trim()
  .max(30)
  .regex(/^[A-Za-z0-9-]*$/, 'Coupon codes use letters, numbers and dashes')
  .optional();

export const airtimePurchaseSchema = z.object({
  network: z.enum(NETWORKS),
  phone: phoneSchema,
  amountMinor: amountMinorSchema,
  couponCode: couponCodeSchema,
});

export const dataPurchaseSchema = z.object({
  network: z.enum(NETWORKS),
  phone: phoneSchema,
  providerPlanId: z.string().trim().min(2).max(100),
  couponCode: couponCodeSchema,
});

export const electricityPurchaseSchema = z.object({
  disco: z.string().trim().toUpperCase().min(2).max(20),
  meterNumber: z.string().trim().regex(/^\d{10,13}$/, 'Meter number must be 10–13 digits'),
  meterType: z.enum(['PREPAID', 'POSTPAID']),
  amountMinor: amountMinorSchema,
  couponCode: couponCodeSchema,
});

export const cablePurchaseSchema = z.object({
  cableProvider: z.string().trim().toUpperCase().min(2).max(20),
  smartcardNumber: z.string().trim().regex(/^\d{8,12}$/, 'Smartcard number must be 8–12 digits'),
  providerPlanId: z.string().trim().min(2).max(100),
  couponCode: couponCodeSchema,
});

export const couponCheckSchema = z.object({
  code: z.string().trim().min(2).max(30),
  service: z.enum(SERVICE_TYPES),
  amountMinor: amountMinorSchema,
});

const couponFields = {
  description: z.string().trim().max(200).optional().or(z.literal('')),
  discountType: z.enum(['PERCENT', 'FIXED']),
  discountValue: z.number().int().positive(),
  maxDiscountMinor: z.number().int().positive().nullable().optional(),
  minOrderMinor: z.number().int().min(0).optional(),
  services: z.array(z.enum(SERVICE_TYPES)).max(4).optional(),
  maxRedemptions: z.number().int().positive().nullable().optional(),
  perUserLimit: z.number().int().min(1).max(100).optional(),
  startsAt: z.string().datetime().nullable().optional(),
  expiresAt: z.string().datetime().nullable().optional(),
  active: z.boolean().optional(),
};

export const couponCreateSchema = z.object({
  code: z
    .string()
    .trim()
    .min(3, 'Codes need at least 3 characters')
    .max(30)
    .regex(/^[A-Za-z0-9-]+$/, 'Use letters, numbers and dashes only'),
  ...couponFields,
});

export const couponUpdateSchema = z.object(couponFields).partial();

export const bulkPurchaseSchema = z
  .object({
    service: z.enum(['AIRTIME', 'DATA']),
    network: z.enum(NETWORKS),
    providerPlanId: z.string().trim().min(2).max(100).optional(),
    amountMinor: amountMinorSchema.optional(),
    phones: z.array(phoneSchema).min(1, 'Add at least one phone number').max(100, 'Up to 100 numbers per bulk order'),
  })
  .refine((value) => (value.service === 'DATA' ? Boolean(value.providerPlanId) : Boolean(value.amountMinor)), {
    message: 'Choose a data plan or an airtime amount',
  });

export const meterValidationSchema = z.object({
  disco: z.string().trim().toUpperCase().min(2).max(20),
  meterNumber: z.string().trim().regex(/^\d{10,13}$/, 'Meter number must be 10–13 digits'),
  meterType: z.enum(['PREPAID', 'POSTPAID']),
});

export const smartcardValidationSchema = z.object({
  cableProvider: z.string().trim().toUpperCase().min(2).max(20),
  smartcardNumber: z.string().trim().regex(/^\d{8,12}$/, 'Smartcard number must be 8–12 digits'),
});

const pagination = {
  page: z.coerce.number().int().min(1).default(1),
  limit: z.coerce.number().int().min(1).max(100).default(20),
};

export const transactionQuerySchema = z.object({
  ...pagination,
  service: z.enum(SERVICE_TYPES).optional(),
  status: z.enum(TRANSACTION_STATUSES).optional(),
  search: z.string().trim().max(100).optional(),
  from: z.string().datetime().optional(),
  to: z.string().datetime().optional(),
});

export const historyQuerySchema = z.object({
  ...pagination,
  kind: z.enum(HISTORY_KINDS).optional(),
  service: z.enum(SERVICE_TYPES).optional(),
  status: z.enum(HISTORY_STATUSES).optional(),
  search: z.string().trim().max(100).optional(),
  from: z.string().datetime().optional(),
  to: z.string().datetime().optional(),
});

export const ledgerQuerySchema = z.object({
  ...pagination,
  type: z.string().optional(),
  direction: z.enum(['CREDIT', 'DEBIT']).optional(),
});

export const paginationQuerySchema = z.object({ ...pagination });

export const supportTicketSchema = z.object({
  subject: z.string().trim().min(5, 'Subject is too short').max(150),
  category: z.enum(['TRANSACTION_DISPUTE', 'WALLET', 'ACCOUNT', 'OTHER']),
  message: z.string().trim().min(20, 'Please describe your issue in at least 20 characters').max(4000),
  transactionReference: z.string().trim().max(100).optional(),
});

export const ticketMessageSchema = z.object({
  body: z.string().trim().min(2, 'Message is too short').max(4000),
});

export const supportQuerySchema = z.object({
  ...pagination,
  status: z.enum(['OPEN', 'IN_PROGRESS', 'RESOLVED', 'CLOSED']).optional(),
  search: z.string().trim().max(100).optional(),
});

export const frontendContactSchema = z.object({
  fullName: z.string().trim().min(2).max(100),
  email: emailSchema,
  phone: phoneSchema.optional().or(z.literal('')),
  subject: z.string().trim().min(5).max(150),
  message: z.string().trim().min(20).max(4000),
});

export const adminUsersQuerySchema = z.object({
  ...pagination,
  search: z.string().trim().max(100).optional(),
  status: z.enum(['ACTIVE', 'SUSPENDED', 'CLOSED']).optional(),
  role: z.enum(['CUSTOMER', 'SUPPORT', 'ADMIN']).optional(),
});

export const adminUserStatusSchema = z.object({
  status: z.enum(['ACTIVE', 'SUSPENDED']),
  reason: z.string().trim().min(5, 'Provide a reason').max(300),
});

export const adminWalletAdjustSchema = z.object({
  userId: objectIdSchema,
  amountMinor: amountMinorSchema,
  direction: z.enum(['CREDIT', 'DEBIT']),
  reason: z.string().trim().min(10, 'Provide a detailed reason').max(300),
  idempotencyKey: z.string().regex(/^[A-Za-z0-9_-]{8,100}$/),
});

export const adminRejectReviewSchema = z.object({
  reason: z.string().trim().min(10).max(300),
});

export const announcementSchema = z.object({
  title: z.string().trim().min(3, 'Title is too short').max(120),
  body: z.string().trim().min(5, 'Message is too short').max(2000),
  audience: z.enum(['ALL', 'CUSTOMERS', 'AGENTS', 'STAFF']),
  tone: z.enum(['INFO', 'SUCCESS', 'WARNING', 'CRITICAL']).default('INFO'),
  link: z.string().trim().max(300).optional().or(z.literal('')),
  linkLabel: z.string().trim().max(40).optional().or(z.literal('')),
  sendInApp: z.boolean().default(true),
  showBanner: z.boolean().default(false),
  bannerEndsAt: z.string().datetime().optional().or(z.literal('')),
  sendEmail: z.boolean().default(false),
});

export const adminReferralsQuerySchema = z.object({
  ...pagination,
  status: z.enum(['PENDING', 'QUALIFIED', 'REWARDED', 'REJECTED']).optional(),
  search: z.string().trim().max(100).optional(),
  referrerId: objectIdSchema.optional(),
});

export const adminReferrersQuerySchema = z.object({
  ...pagination,
  search: z.string().trim().max(100).optional(),
});

export const adminRefundSchema = z.object({
  reason: z.string().trim().min(5, 'Give a reason of at least 5 characters').max(300),
  confirmNotDelivered: z.boolean().optional(),
});

export const adminFundingQuerySchema = z.object({
  ...pagination,
  status: z.enum(FUNDING_STATUSES).optional(),
  search: z.string().trim().max(100).optional(),
  userId: z.string().trim().max(30).optional(),
});

export const adminAuditQuerySchema = z.object({
  ...pagination,
  action: z.string().trim().max(100).optional(),
  actorId: z.string().trim().max(30).optional(),
  entityType: z.string().trim().max(50).optional(),
  from: z.string().datetime().optional(),
  to: z.string().datetime().optional(),
});

export const adminPlansQuerySchema = z.object({
  ...pagination,
  service: z.enum(SERVICE_TYPES).optional(),
  network: z.string().trim().max(30).optional(),
  search: z.string().trim().max(100).optional(),
});

export const adminPlanUpdateSchema = z
  .object({
    enabled: z.boolean().optional(),
    sellingPriceMinor: z.number().int().positive().optional(),
    name: z.string().trim().min(2).max(150).optional(),
  })
  .refine((d) => Object.keys(d).length > 0, { message: 'No changes supplied' });

export const adminSettingsSchema = z.object({
  key: z.string().trim().min(2).max(50),
  value: z.record(z.unknown()),
  confirm: z.string().max(50).optional(),
});

export const providerRouteSwitchSchema = z.object({
  service: z.enum(['AIRTIME', 'DATA']),
  provider: z.enum(['sme', 'maskawasub']),
});

export const sandboxOutcomeSchema = z.object({
  outcome: z.enum(['success', 'failed']),
});

export const adminSupportReplySchema = z.object({
  body: z.string().trim().min(2).max(4000),
  status: z.enum(['OPEN', 'IN_PROGRESS', 'RESOLVED', 'CLOSED']).optional(),
});

export const adminTransactionQuerySchema = transactionQuerySchema.extend({
  userId: z.string().trim().max(30).optional(),
  provider: z.string().trim().max(50).optional(),
});

export const adminHistoryQuerySchema = historyQuerySchema.extend({
  userId: z.string().trim().max(30).optional(),
  provider: z.string().trim().max(50).optional(),
});

export const agentApplicationSchema = z.object({
  businessName: z.string().trim().min(2, 'Enter your business or trading name').max(100),
  businessPhone: z
    .string()
    .trim()
    .max(20)
    .regex(/^(\+?[0-9\s()-]{10,20})?$/, 'Enter a valid phone number')
    .optional()
    .or(z.literal('')),
  location: z.string().trim().min(2, 'Enter your city and state').max(100),
  expectedMonthlyVolume: z.enum(AGENT_VOLUME_BANDS),
  note: z.string().trim().max(500).optional().or(z.literal('')),
  acceptTerms: z.literal(true, { errorMap: () => ({ message: 'Accept the agent terms to continue' }) }),
});

export const adminAgentsQuerySchema = z.object({
  ...pagination,
  status: z.enum(AGENT_STATUSES).optional(),
  search: z.string().trim().max(100).optional(),
});

export const adminAgentReviewSchema = z.object({
  action: z.enum(['APPROVE', 'REJECT', 'SUSPEND', 'REINSTATE']),
  reason: z.string().trim().max(300).optional(),
});

/** Branding is public, so keep it short and free of markup. */
export const brandingSettingSchema = z
  .object({
    name: z.string().trim().min(2).max(60),
    tagline: z.string().trim().max(120),
    primaryColor: z.string().trim().regex(/^#[0-9a-fA-F]{6}$/, 'Use a hex colour such as #0f766e'),
    supportEmail: z.string().trim().max(254),
    supportPhone: z.string().trim().max(30),
    footerDescription: z.string().trim().max(600, 'Keep the footer description under 600 characters'),
    companyName: z.string().trim().max(120),
    rcNumber: z
      .string()
      .trim()
      .max(30)
      .regex(/^[A-Za-z0-9 ./-]*$/, 'RC numbers use letters, numbers, spaces, dots, dashes and slashes'),
    licenceNumber: z
      .string()
      .trim()
      .max(60)
      .regex(/^[A-Za-z0-9 ./&()-]*$/, 'Licence numbers use letters, numbers and / & . - ( )'),
  })
  .partial()
  .refine((value) => !Object.values(value).some((v) => typeof v === 'string' && /[<>]/.test(v)), {
    message: 'Branding text cannot contain < or >',
  });

export const fundingMethodsSettingSchema = z
  .object({
    blockedGateways: z.array(z.enum(PAYMENT_GATEWAY_KEYS)).max(10),
    virtualAccountEnabled: z.boolean(),
    billstackEnabled: z.boolean(),
  })
  .partial()
  .strict();

export const agentPricingSettingSchema = z
  .object({
    enabled: z.boolean(),
    applicationsOpen: z.boolean(),
    dataDiscountPercent: z.number().min(0).max(50),
    cableDiscountPercent: z.number().min(0).max(50),
    waiveFees: z.boolean(),
  })
  .partial()
  .strict();

export const referenceParamSchema = z.object({
  reference: z.string().trim().min(5).max(100),
});

export const idParamSchema = z.object({ id: objectIdSchema });
export const ticketParamSchema = z.object({ id: objectIdSchema });

export const overviewQuerySchema = z.object({
  days: z.coerce.number().int().min(1).max(365).default(30),
});
