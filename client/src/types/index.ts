export type Role = 'CUSTOMER' | 'SUPPORT' | 'ADMIN';
export type ServiceType = 'AIRTIME' | 'DATA' | 'ELECTRICITY' | 'CABLE';
export type Network = 'MTN' | 'AIRTEL' | 'GLO' | '9MOBILE';
export type TransactionStatus =
  | 'CREATED'
  | 'PENDING'
  | 'PROCESSING'
  | 'SUCCESSFUL'
  | 'FAILED'
  | 'REVERSED'
  | 'REFUNDED'
  | 'REQUIRES_REVIEW';
export type FundingStatus = 'PENDING' | 'SUCCESSFUL' | 'FAILED' | 'ABANDONED' | 'REQUIRES_REVIEW';
export type LedgerType =
  | 'FUNDING_CREDIT'
  | 'PURCHASE_DEBIT'
  | 'REFUND'
  | 'ADJUSTMENT_CREDIT'
  | 'ADJUSTMENT_DEBIT'
  | 'REFERRAL_REWARD'
  | 'REVERSAL';

export interface Pagination {
  page: number;
  limit: number;
  total: number;
  pages: number;
  hasNext: boolean;
  hasPrev: boolean;
}

export interface User {
  id: string;
  fullName: string;
  email: string;
  phone: string;
  role: Role;
  status: 'ACTIVE' | 'SUSPENDED' | 'CLOSED';
  emailVerified: boolean;
  phoneVerified: boolean;
  twoFactorEnabled: boolean;
  referralCode: string;
  /** Reseller agent tier; older API responses may omit it. */
  agentStatus?: AgentStatus;
  createdAt: string;
  lastLoginAt: string | null;
}

export type AgentStatus = 'NONE' | 'PENDING' | 'APPROVED' | 'REJECTED' | 'SUSPENDED';
export type AgentVolumeBand = 'UNDER_50K' | '50K_TO_200K' | '200K_TO_1M' | 'OVER_1M';

export interface AgentApplication {
  status: AgentStatus;
  businessName: string | null;
  businessPhone: string | null;
  location: string | null;
  expectedMonthlyVolume: AgentVolumeBand | null;
  expectedMonthlyVolumeLabel: string | null;
  note: string | null;
  appliedAt: string | null;
  reviewedAt: string | null;
  approvedAt: string | null;
  decisionReason: string | null;
}

export interface AgentBenefits {
  pricingEnabled: boolean;
  applicationsOpen: boolean;
  dataDiscountPercent: number;
  cableDiscountPercent: number;
  waiveFees: boolean;
}

export interface AgentOverview {
  status: AgentStatus;
  eligible: boolean;
  application: AgentApplication | null;
  benefits: AgentBenefits;
}

export interface AgentDashboard {
  agent: { businessName: string; approvedAt: string | null };
  wallet: { balanceMinor: number; currency: string; status: string };
  today: { count: number; volumeMinor: number };
  week: { count: number; volumeMinor: number };
  month: { count: number; volumeMinor: number; savingsMinor: number };
  lifetime: { count: number; volumeMinor: number; savingsMinor: number };
  pendingCount: number;
  byService: Array<{ service: ServiceType; count: number; volumeMinor: number }>;
  daily: Array<{ date: string; volumeMinor: number; count: number }>;
  recent: Array<{
    reference: string;
    service: ServiceType;
    status: TransactionStatus;
    payableMinor: number;
    discountMinor: number;
    agentPriced: boolean;
    recipient: Recipient;
    planName: string | null;
    createdAt: string;
  }>;
  benefits: AgentBenefits;
}

export interface AgentPriceList {
  tier: 'STANDARD' | 'AGENT';
  data: DataPlan[];
  cable: Array<{ provider: string; name: string; packages: CablePackage[] }>;
  fees: {
    waived: boolean;
    airtimeServiceFeePercent: number;
    electricityFeeMinor: number;
    cableFeeMinor: number;
  };
}

export type CouponState = 'LIVE' | 'PAUSED' | 'EXPIRED' | 'SCHEDULED' | 'USED_UP';

export interface Coupon {
  id: string;
  code: string;
  description: string | null;
  discountType: 'PERCENT' | 'FIXED';
  /** Percent for PERCENT, kobo for FIXED. */
  discountValue: number;
  maxDiscountMinor: number | null;
  minOrderMinor: number;
  services: ServiceType[];
  maxRedemptions: number | null;
  perUserLimit: number;
  startsAt: string | null;
  expiresAt: string | null;
  active: boolean;
  state: CouponState;
  redeemedCount: number;
  discountGivenMinor: number;
  createdAt: string;
}

export interface CouponRedemption {
  id: string;
  status: 'APPLIED' | 'RELEASED';
  releaseReason: string | null;
  service: ServiceType;
  orderMinor: number;
  discountMinor: number;
  customer: { id: string; fullName: string; email: string | null };
  transaction: { reference: string; status: TransactionStatus; payableMinor: number } | null;
  createdAt: string;
}

export interface CouponPreview {
  code: string;
  description: string | null;
  discountMinor: number;
  payableMinor: number;
}

export type BulkItemOutcome = 'WAITING' | 'SUCCESSFUL' | 'IN_PROGRESS' | 'FAILED';

export interface BulkOrder {
  reference: string;
  service: 'AIRTIME' | 'DATA';
  network: string;
  planName: string | null;
  amountMinor: number | null;
  unitPriceMinor: number;
  estimatedTotalMinor: number;
  chargedMinor: number;
  status: 'QUEUED' | 'PROCESSING' | 'COMPLETED';
  counts: { total: number; successful: number; inProgress: number; failed: number; waiting: number };
  items: Array<{
    phone: string;
    outcome: BulkItemOutcome;
    transactionReference: string | null;
    transactionStatus: TransactionStatus | null;
    error: string | null;
  }>;
  createdAt: string;
  completedAt: string | null;
}

export interface BulkOrderSummary {
  reference: string;
  service: 'AIRTIME' | 'DATA';
  network: string;
  planName: string | null;
  amountMinor: number | null;
  count: number;
  estimatedTotalMinor: number;
  status: BulkOrder['status'];
  createdAt: string;
  completedAt: string | null;
}

export type AnnouncementAudience ='ALL' | 'CUSTOMERS' | 'AGENTS' | 'STAFF';
export type AnnouncementTone = 'INFO' | 'SUCCESS' | 'WARNING' | 'CRITICAL';

export interface Announcement {
  id: string;
  title: string;
  body: string;
  audience: AnnouncementAudience;
  tone: AnnouncementTone;
  link: string | null;
  linkLabel: string | null;
  sendInApp: boolean;
  showBanner: boolean;
  bannerEndsAt: string | null;
  sendEmail: boolean;
  status: 'ACTIVE' | 'ENDED';
  inAppRecipients: number;
  email: { status: 'NONE' | 'QUEUED' | 'SENDING' | 'DONE'; total: number; sent: number };
  createdByName: string | null;
  createdAt: string;
  endedAt: string | null;
}

export interface ActiveBanner {
  id: string;
  title: string;
  body: string;
  tone: AnnouncementTone;
  link: string | null;
  linkLabel: string | null;
  createdAt: string;
}

export type ReferralStatus = 'PENDING' | 'QUALIFIED' | 'REWARDED' | 'REJECTED';

export interface ReferralPerson {
  id: string;
  fullName: string;
  email: string | null;
  phone: string | null;
  referralCode: string | null;
  accountStatus: string | null;
  joinedAt: string | null;
}

export interface AdminReferral {
  id: string;
  code: string;
  status: ReferralStatus;
  statusReason: string | null;
  rewardMinor: number;
  referrer: ReferralPerson;
  referred: ReferralPerson;
  qualifyingTransaction: {
    reference: string;
    service: ServiceType;
    payableMinor: number;
    status: TransactionStatus;
    createdAt: string;
  } | null;
  createdAt: string;
  qualifiedAt: string | null;
  rewardedAt: string | null;
}

export interface AdminReferrer {
  id: string;
  fullName: string;
  email: string | null;
  phone: string | null;
  referralCode: string | null;
  accountStatus: string | null;
  total: number;
  rewarded: number;
  pending: number;
  rejected: number;
  earnedMinor: number;
  lastReferralAt: string;
}

export interface ReferralProgrammeSummary {
  settings: { enabled: boolean; rewardMinor: number; qualifyingPurchaseMinor: number; maxReferralsPerUser: number };
  totalReferrals: number;
  referrers: number;
  pending: number;
  rewarded: number;
  rejected: number;
  paidOutMinor: number;
  ledgerPaidOutMinor: number;
}

export interface AdminAgent {
  id: string;
  fullName: string;
  email: string;
  phone: string;
  accountStatus: 'ACTIVE' | 'SUSPENDED' | 'CLOSED';
  application: AgentApplication | null;
  last30Days: { count: number; volumeMinor: number };
}

export interface Wallet {
  id: string;
  balanceMinor: number;
  currency: string;
  status: 'ACTIVE' | 'FROZEN' | 'CLOSED';
  updatedAt: string;
}

export interface WalletOverview {
  wallet: Wallet;
  lifetimeCreditsMinor: number;
  lifetimeDebitsMinor: number;
  activity: Array<{ date: string; creditsMinor: number; debitsMinor: number }>;
}

export interface VirtualAccount {
  status: 'ACTIVE' | 'PENDING';
  accountNumber?: string;
  bankName?: string;
  reference?: string;
  createdAt?: string;
}

/** Customer's BillStack reserved account. */
export interface BillstackAccount {
  status: 'ACTIVE' | 'PENDING';
  accountNumber?: string;
  accountName?: string;
  bankName?: string;
  createdAt?: string;
}

export interface LedgerEntry {
  id: string;
  type: LedgerType;
  direction: 'CREDIT' | 'DEBIT';
  amountMinor: number;
  balanceAfterMinor: number;
  currency: string;
  reference: string;
  description: string;
  fundingId?: string | null;
  transaction?: { reference: string; service: ServiceType; status: TransactionStatus } | null;
  createdAt: string;
}

export interface Funding {
  _id?: string;
  reference: string;
  userId?: string;
  amountMinor: number;
  currency?: string;
  status: FundingStatus;
  gateway: string;
  gatewayReference?: string | null;
  gatewayPayload?: Record<string, unknown> | null;
  isSandbox: boolean;
  authorizationUrl?: string | null;
  paidAt?: string | null;
  verifiedAt?: string | null;
  creditedAt?: string | null;
  failureReason?: string | null;
  reviewReason?: string | null;
  createdAt?: string;
  updatedAt?: string;
}

export interface FundingInit {
  reference: string;
  amountMinor: number;
  status: FundingStatus;
  authorizationUrl: string | null;
  gateway: string;
  isSandbox: boolean;
  duplicate: boolean;
}

export interface NetworkInfo {
  code: string;
  name: string;
}

export interface DataPlan {
  id: string;
  providerPlanId: string;
  network: string;
  name: string;
  dataVolume: string | null;
  validity: string | null;
  category: string;
  categoryLabel: string;
  /** What the signed-in caller pays (the agent price for approved agents). */
  priceMinor: number;
  /** Present only for agents: the regular customer price, for comparison. */
  standardPriceMinor?: number;
  isSandbox: boolean;
  available: boolean;
}

export interface ElectricityProvider {
  code: string;
  name: string;
  isSandbox: boolean;
}

export interface CableProvider {
  code: string;
  name: string;
  isSandbox: boolean;
}

export interface CablePackage {
  id: string;
  providerPlanId: string;
  network: string;
  name: string;
  validity: string | null;
  priceMinor: number;
  /** Present only for agents: the regular customer price, for comparison. */
  standardPriceMinor?: number;
  isSandbox: boolean;
}

export interface ServiceSummary {
  key: ServiceType;
  name: string;
  enabled: boolean;
  description: string;
  networks?: NetworkInfo[];
  planners?: unknown;
  planCount?: number;
  providers?: Array<{ code: string; name: string; isSandbox: boolean }>;
}

export interface AirtimeQuote {
  network: string;
  faceValueMinor: number;
  discountPercent: number;
  discountMinor: number;
  feeMinor: number;
  payableMinor: number;
  isSandbox: boolean;
}

export interface Recipient {
  phone?: string;
  network?: string;
  disco?: string;
  meterNumber?: string;
  meterType?: string;
  cableProvider?: string;
  smartcardNumber?: string;
  customerName?: string;
  customerAddress?: string;
}

export interface Transaction {
  id: string;
  reference: string;
  userId?: string;
  service: ServiceType;
  amountMinor: number;
  payableMinor: number;
  feeMinor: number;
  discountMinor: number;
  costMinor?: number;
  marginMinor?: number;
  currency: string;
  status: TransactionStatus;
  paymentMethod: string;
  /** Admin-only operational data; omitted from customer responses. */
  provider?: string;
  providerReference?: string | null;
  providerStatus: string | null;
  providerPayload?: unknown;
  /** Admin-only: whether the order was handed to the VTU provider. */
  sentToProvider?: boolean;
  reviewReason: string | null;
  recipient: Recipient;
  plan: {
    code?: string;
    name?: string;
    dataVolume?: string;
    validity?: string;
  } | null;
  fulfillment: {
    token: string | null;
    units: string | null;
    customerName: string | null;
    customerAddress: string | null;
  };
  failureReason: string | null;
  refundedAt: string | null;
  refundedAmountMinor: number | null;
  createdAt: string;
  updatedAt: string;
  completedAt: string | null;
  statusHistory: Array<{ status: TransactionStatus; at: string; note?: string }>;
  isSandbox: boolean;
  metadata?: Record<string, unknown>;
  duplicate?: boolean;
  heldForReview?: boolean;
}

export type HistoryKind = 'PURCHASE' | 'FUNDING';

/** A wallet top-up as it appears in the combined transaction history. */
export interface FundingActivity {
  kind: 'FUNDING';
  id: string;
  /** Staff responses only. */
  userId?: string;
  /** Staff responses only: the gateway's own reference. */
  gatewayReference?: string | null;
  reference: string;
  amountMinor: number;
  currency: string;
  status: FundingStatus;
  gateway: string;
  isSandbox: boolean;
  /** The customer's own bank reference, for manual transfers only. */
  transferReference: string | null;
  authorizationUrl: string | null;
  paidAt: string | null;
  creditedAt: string | null;
  createdAt: string;
}

export type PurchaseActivity = Transaction & { kind: 'PURCHASE' };
export type HistoryItem = PurchaseActivity | FundingActivity;

export interface DashboardSummary {
  wallet: Wallet;
  recentTransactions: Transaction[];
  statusCounts: { successful: number; pending: number; failed: number };
  monthlyActivity: Array<{ date: string; amountMinor: number }>;
  provider: { isSandbox: boolean };
}

export interface NotificationItem {
  _id: string;
  type: 'SYSTEM' | 'TRANSACTION' | 'FUNDING' | 'SECURITY' | 'REFERRAL' | 'SUPPORT' | 'REFUND';
  title: string;
  body: string;
  link?: string | null;
  readAt: string | null;
  createdAt: string;
}

export interface SupportMessage {
  _id?: string;
  authorId: string;
  authorRole: Role;
  authorName: string;
  body: string;
  createdAt: string;
}

export interface SupportTicket {
  _id: string;
  reference: string;
  userId: string | { _id: string; fullName: string; email: string };
  subject: string;
  category: 'TRANSACTION_DISPUTE' | 'WALLET' | 'ACCOUNT' | 'OTHER';
  status: 'OPEN' | 'IN_PROGRESS' | 'RESOLVED' | 'CLOSED';
  priority?: 'NORMAL' | 'HIGH';
  transactionReference?: string | null;
  messages?: SupportMessage[];
  lastMessageAt: string;
  createdAt: string;
}

export interface ReferralSummary {
  enabled: boolean;
  code: string;
  rewardMinor: number;
  qualifyingPurchaseMinor: number;
  totals: { referrals: number; pending: number; rewarded: number; earnedMinor: number };
  referrals: Array<{
    id: string;
    referredName: string;
    status: 'PENDING' | 'QUALIFIED' | 'REWARDED' | 'REJECTED';
    rewardMinor: number | null;
    createdAt: string;
    rewardedAt: string | null;
  }>;
}

export interface PaymentMethod {
  key: string;
  name: string;
  isSandbox: boolean;
}

export interface PublicSettings {
  branding: {
    name: string;
    tagline: string;
    primaryColor: string;
    supportEmail: string;
    supportPhone: string;
    /** Public footer text describing the services offered. */
    footerDescription?: string;
    /** Registered company that owns the brand, e.g. "Example Technologies Limited". */
    companyName?: string;
    /** CAC registration number, e.g. "RC 1234567". */
    rcNumber?: string;
    /** Optional extra permit or licence number. */
    licenceNumber?: string;
  };
  support: { email: string; phone: string; whatsapp: string; hours: string };
  maintenance: { enabled: boolean; message: string };
  referralsEnabled: boolean;
  environment: {
    vtuSandbox: boolean;
    paymentSandbox: boolean;
    paymentGateway: string;
    paymentMethods: PaymentMethod[];
    /** False when not configured, or paused by an admin. */
    virtualAccountEnabled?: boolean;
    /** BillStack reserved accounts: false when not configured, or paused by an admin. */
    billstackEnabled?: boolean;
    /** The partner bank asks for the customer's NIN (PalmPay). */
    billstackNeedsNin?: boolean;
  };
}

export interface ManualFundingSettings {
  enabled: boolean;
  bankName: string;
  accountName: string;
  accountNumber: string;
  instructions: string;
}

export interface AdminOverview {
  periodDays: number;
  users: { total: number; new: number };
  transactions: {
    total: number;
    successful: number;
    failed: number;
    pending: number;
    successRate: number | null;
    statuses: Record<string, number>;
  };
  funding: { totalMinor: number; count: number; reviewCount: number };
  revenue: { grossMarginMinor: number; transactionVolumeMinor: number };
  services: Array<{ service: ServiceType; count: number; volumeMinor: number; successful: number }>;
  daily: Array<{ _id: string; count: number; volumeMinor: number; revenueMinor: number; successful: number; failed: number }>;
  providers: Array<{
    key: string;
    name: string;
    kind: 'VTU' | 'PAYMENT';
    health: 'HEALTHY' | 'DEGRADED' | 'DOWN' | 'UNKNOWN';
    enabled: boolean;
    isSandbox: boolean;
    lastCheckedAt: string | null;
    lastBalanceMinor?: number | null;
    lastBalanceCheckedAt?: string | null;
    lastError: string | null;
  }>;
}

export interface AdminUser {
  _id: string;
  fullName: string;
  email: string;
  phone: string;
  role: Role;
  status: 'ACTIVE' | 'SUSPENDED' | 'CLOSED';
  emailVerifiedAt: string | null;
  referralCode: string;
  lastLoginAt: string | null;
  createdAt: string;
}

export interface AdminUserDetail {
  user: User & {
    suspensionReason?: string | null;
    twoFactorEnabled?: boolean;
    lockedUntil?: string | null;
    failedLoginAttempts?: number;
  };
  wallet: { balanceMinor: number; status: string; currency: string } | null;
  transactionCounts: Record<string, number>;
  recentTransactions: Array<{
    reference: string;
    service: ServiceType;
    status: TransactionStatus;
    payableMinor: number;
    createdAt: string;
  }>;
  recentFundings: Array<{ reference: string; amountMinor: number; status: FundingStatus; createdAt: string }>;
}

export interface AdminPlan {
  id: string;
  service: ServiceType;
  network: string | null;
  name: string;
  providerPlanId: string;
  category?: string | null;
  categoryLabel?: string | null;
  costMinor: number;
  sellingPriceMinor: number;
  enabled: boolean;
  isSandbox: boolean;
  syncedAt: string;
  metadata?: Record<string, unknown>;
}

/** Raw plan document returned by the admin catalogue endpoint. */
export interface AdminPlanRaw extends Omit<AdminPlan, 'id'> {
  _id: string;
}

export interface ProviderInfo {
  key: string;
  name: string;
  kind: 'VTU' | 'PAYMENT';
  adapter?: string;
  enabled: boolean;
  isSandbox: boolean;
  health: 'HEALTHY' | 'DEGRADED' | 'DOWN' | 'UNKNOWN';
  lastCheckedAt: string | null;
  lastBalanceMinor?: number | null;
  lastBalanceCheckedAt?: string | null;
  lastError: string | null;
  errorCount?: number;
}

export type ServiceRouteKey = 'AIRTIME' | 'DATA' | 'ELECTRICITY' | 'CABLE';
export type SwitchableProviderKey = 'sme' | 'maskawasub';

export interface ProviderRouteOption {
  key: SwitchableProviderKey;
  name: string;
  configured: boolean;
  purchasable: boolean;
  reason?: string;
}

export interface ProviderServiceRoute {
  service: ServiceRouteKey;
  current: string;
  toggleable: boolean;
  fixed: boolean;
  purchasable: boolean;
  options: ProviderRouteOption[];
}

export interface ProviderRouteSwitchResult {
  service: 'AIRTIME' | 'DATA';
  provider: SwitchableProviderKey;
  previous: SwitchableProviderKey;
  changed: boolean;
  purchasable: boolean;
  routes: Partial<Record<ServiceRouteKey, string>>;
  serviceRoutes: ProviderServiceRoute[];
  sync: {
    counts: Record<string, number>;
    providers: Array<{ provider: string; services: string[]; errors: string[] }>;
  } | null;
}

export interface AuditLog {
  _id: string;
  actorId?: string | null;
  actorName?: string | null;
  actorRole?: string | null;
  action: string;
  entityType?: string | null;
  entityId?: string | null;
  metadata?: Record<string, unknown>;
  ip?: string | null;
  createdAt: string;
}

export interface SystemSettings {
  branding: PublicSettings['branding'];
  support: PublicSettings['support'];
  manualFunding: ManualFundingSettings;
  maintenance: { enabled: boolean; message: string; allowAdmins: boolean };
  registration: { enabled: boolean; requirePhoneVerification: boolean; allowReferrals: boolean };
  limits: Record<string, number>;
  discounts: { airtimePercent: Record<string, number>; serviceFeePercent: number };
  pricing: { dataMarkupPercent: number; cableMarkupPercent: number; electricityFeeMinor: number; cableFeeMinor: number; preserveManualPlanPricing: boolean };
  providerRouting: { airtimeProvider: string; dataProvider: string };
  referrals: { enabled: boolean; rewardMinor: number; qualifyingPurchaseMinor: number; maxReferralsPerUser: number };
  notifications: { emailOnPurchase: boolean; emailOnFunding: boolean; smsOnPurchase: boolean };
  fundingMethods: { blockedGateways: string[]; virtualAccountEnabled: boolean; billstackEnabled?: boolean };
  agentPricing: {
    enabled: boolean;
    applicationsOpen: boolean;
    dataDiscountPercent: number;
    cableDiscountPercent: number;
    waiveFees: boolean;
  };
}

export interface ReconciliationResult {
  checked: number;
  discrepancies: Array<{ userId: string; recordedMinor: number; computedMinor: number; differenceMinor: number }>;
  snapshot: {
    walletCount: number;
    ledgerCount: number;
    pendingTransactions: number;
    transactionsInReview: number;
    fundingsInReview: number;
    environment: { nodeEnv: string; mongoTransactions: boolean };
  };
}
