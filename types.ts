
// ============================================================
// EXTENSION (PHỤ THU / DOANH THU PHÁT SINH)
// ============================================================

export interface ExtensionData {
  id: string;
  customerId: string; // Mã KH

  // Financial Details
  invoice: string; 
  invoiceDate: string;
  net: number;
  vat: number;
  total: number; // Auto-calc
  locked?: boolean;

  // AMIS Fields
  amisDocNo?: string;
  amisDesc?: string;
  amisAmount?: number; // Actual collected amount for the main slip
  amisAccount?: string; // New: Công ty / Cá nhân
}

// ============================================================
// REFUND RECORD (HOÀN TIỀN THỪA)
// ============================================================
export interface RefundRecord {
  id: string;
  date: string;
  docNo: string;
  amount: number;
  desc: string;
}

// ============================================================
// CUSTOMER
// ============================================================

export interface Customer {
  id: string;
  code: string;
  name: string;
  mst: string;
  isAuthorized?: boolean;
  authorizedCode?: string;
  validityYear?: number;
}

// ============================================================
// SHIPPING LINE
// ============================================================

export interface ShippingLine {
  id: string;
  code: string; // MSC, ONE, HPL...
  name: string; // Tên hãng tàu
  mst: string;
  itemName?: string; // Tên hàng mặc định
}

// ============================================================
// BOOKING INVOICE (1 Hoá đơn duy nhất)
// ============================================================

export interface BookingInvoice {
  invoice: string;
  date: string;
  net: number;
  vat: number;
  total: number;
  hasInvoice?: boolean; // Toggle: Check if official invoice exists
  // File attachments
  fileUrl?: string;
  fileName?: string;
}

// ============================================================
// EXTENSION COST (Nhiều hoá đơn Local Charge)
// ============================================================

export interface BookingExtensionCost {
  id: string;
  invoice: string;
  date: string;
  net: number;
  vat: number;
  total: number;
  hasInvoice?: boolean;
  jobCode?: string; // ADDED
  locked?: boolean; // ADDED
  
  // Payment Info (Chi)
  amisDocNo?: string; 
  amisDesc?: string; // Added: Diễn giải chi
  amisDate?: string; // Added: Ngày chi

  // File attachments
  fileUrl?: string;
  fileName?: string;
}

// ============================================================
// BOOKING DEPOSIT
// ============================================================

export interface BookingDeposit {
  id: string;
  amount: number;
  dateOut: string;
  dateIn: string;
}

// ============================================================
// BOOKING COST DETAILS
// ============================================================

export interface BookingCostDetails {
  localCharge: BookingInvoice;
  additionalLocalCharges?: BookingExtensionCost[];
  extensionCosts: BookingExtensionCost[];
  deposits: BookingDeposit[];
  manualDemurragePaid?: number;
  demurrageNote?: string;
  mscRefundToMB?: number;
  mscNote?: string;
}

// ============================================================
// ADDITIONAL RECEIPT (THU THÊM/THU NHIỀU LẦN)
// ============================================================
export interface AdditionalReceipt {
  id: string;
  type: 'local' | 'deposit' | 'extension' | 'other';
  date: string;
  docNo: string;
  desc: string;
  amount: number;
  
  // Optional links
  extensionId?: string; // If type is extension
  tkNo?: string;
  tkCo?: string;
  account?: string;
}

// ============================================================
// JOB DATA – HOÀN CHỈNH
// ============================================================

export interface JobDepositItem {
  id: string;
  customerId: string;
  amount: number;
  dateIn: string;
  dateOut: string;
  amisDepositRefundDocNo?: string;
  amisDepositRefundDesc?: string;
  amisDepositRefundDate?: string;
  amisDepositRefundAmount?: number;
  amisDepositRefundAccount?: string;
}

export interface JobData {
  id: string;

  // General
  month: string;
  year: number; // ADDED YEAR FIELD
  jobCode: string;
  booking: string;
  consol: string;
  line: string;
  customerId: string;
  customerName: string;
  hbl: string;
  transit: string;

  // Financials
  cost: number;
  sell: number;
  profit: number;
  cont20: number;
  cont40: number;

  // Detailed Fees
  feeCic: number;
  feeKimberry: number;
  feePsc: number;
  feeEmc: number;
  feeOther: number;

  // Legacy (Chi Payment)
  chiPayment: number;
  chiCuoc: number;
  ngayChiCuoc: string;
  ngayChiHoan: string;

  // AMIS Fields for Payment Out (Chi Payment / Local Charge Hãng tàu)
  amisPaymentDocNo?: string;
  amisPaymentDesc?: string;
  amisPaymentDate?: string;
  amisPaymentAccount?: string;

  // AMIS Fields for Deposit Out (Chi Cược Hãng tàu - Booking)
  amisDepositOutDocNo?: string;
  amisDepositOutDesc?: string;
  amisDepositOutDate?: string;

  // AMIS Fields for Extension Payment (Chi Gia Hạn) - Now primarily used as fallback or main ref
  amisExtensionPaymentDocNo?: string;
  amisExtensionPaymentDesc?: string;
  amisExtensionPaymentDate?: string;
  amisExtensionPaymentAmount?: number; // New field to track specific payment amount

  // Payment In (Local Charge – Thu KH)
  localChargeInvoice: string;
  localChargeDate: string;
  localChargeNet: number;
  localChargeVat: number;
  localChargeTotal: number;
  bank: string;
  
  // AMIS Fields for Local Charge (Thu)
  amisLcDocNo?: string;
  amisLcDesc?: string;
  amisLcAmount?: number; // Actual collected amount for the main slip (Partial Payment 1)
  amisLcAccount?: string;

  // Payment In (Deposit - Thu)
  maKhCuocId: string;
  thuCuoc: number;
  ngayThuCuoc: string;
  ngayThuHoan: string;
  
  jobDeposits?: JobDepositItem[];

  // AMIS Fields for Deposit In (Thu Cược)
  amisDepositDocNo?: string;
  amisDepositDesc?: string;
  amisDepositAmount?: number; // Actual collected amount for the main slip
  amisDepositAccount?: string;

  // AMIS Fields for Deposit Refund (Chi Hoàn Cược - Chi cho khách của Job)
  amisDepositRefundDocNo?: string;
  amisDepositRefundDesc?: string;
  amisDepositRefundDate?: string;
  amisDepositRefundAmount?: number;
  amisDepositRefundAccount?: string;

  // AMIS Fields for Booking Deposit Refund (Thu Hoàn Cược - Thu từ hãng tàu / NCC của Booking)
  amisBookingDepositRefundDocNo?: string;
  amisBookingDepositRefundDesc?: string;
  amisBookingDepositRefundDate?: string;
  amisBookingDepositRefundAmount?: number;
  amisBookingDepositRefundAccount?: string;

  // NEW: CVHC File Info
  cvhcUrl?: string;
  cvhcFileName?: string;

  // Revenue Extensions
  extensions: ExtensionData[];

  // Chi phí theo Booking (dùng chung)
  bookingCostDetails?: BookingCostDetails;

  // Additional Receipts (Thu nhiều lần)
  additionalReceipts?: AdditionalReceipt[];

  // Refunds (Hoàn tiền thừa)
  refunds?: RefundRecord[];
}

// ============================================================
// BOOKING SUMMARY
// ============================================================

export interface BookingSummary {
  bookingId: string;
  month: string;
  year: number; // ADDED YEAR
  line: string;

  jobCount: number;
  totalCost: number;
  totalSell: number;
  totalProfit: number;
  totalCont20: number;
  totalCont40: number;

  jobs: JobData[];

  costDetails: BookingCostDetails;
}

// ============================================================
// PAYMENT REQUEST
// ============================================================

export interface PaymentRequest {
  id: string;

  lineCode: string;            // MSC, ONE, EVERGREEN...
  pod?: "HCM" | "HPH";         // Chỉ dùng cho MSC
  booking: string;             // Số booking
  amount: number;              // Số tiền
  type?: 'Local Charge' | 'Deposit' | 'Demurrage'; // Loại chi
  orderIndex?: number;         // Thứ tự lệnh đối với Gia Hạn cùng booking trong ngày (1, 2, 3...)

  // ------------------------------------------
  // INVOICE (HÓA ĐƠN)
  // ------------------------------------------
  invoiceFileName: string;     // INV_xxx.pdf
  invoicePath: string;         // E:/ServerData/Uploads/UNC/xxx.pdf
  invoiceUrl?: string;         // URL xem file qua HTTP
  invoiceBlobUrl?: string;     // Blob dùng khi chưa reload trang

  // ------------------------------------------
  // UNC (ỦY NHIỆM CHI)
  // ------------------------------------------
  uncFileName?: string;         
  uncPath?: string;             // Đường dẫn ổ E
  uncUrl?: string;              // URL xem UNC qua server
  uncBlobUrl?: string;          // Blob local

  // Status
  status: "pending" | "completed";
  
  // NEW: Toggle state for Order Creation
  isOrderCreated?: boolean;

  createdAt: string;
  completedAt?: string;
}

// ============================================================
// SALARY RECORD
// ============================================================
export interface SalaryRecord {
  id: string;
  month: string;
  year: number;
  amount: number;
  note?: string;
}

// ============================================================
// INVESTMENT RECORD (ĐẦU TƯ SINH LỜI)
// ============================================================
export type InvestmentTerm = '1_week' | '2_weeks' | '3_weeks' | '1_month' | '2_months';

export type InvestmentStatus = 'pending' | 'interest_received' | 'withdrawn';

export interface InvestmentRecord {
  id: string;
  depositDate: string; // YYYY-MM-DD
  amount: number;
  term: InvestmentTerm;
  collectionDate: string; // YYYY-MM-DD
  expectedProfit: number;
  status: InvestmentStatus;
  note?: string;
  parentId?: string;
  createdAt?: string;
}

// ============================================================
// SETTLEMENT RECORD (QUYẾT TOÁN HOÁ ĐƠN)
// ============================================================
export type SettlementStatus = 'unsettled' | 'settled';

export interface SettlementRecord {
  id: string;
  content: string;
  amount: number;
  date: string; // YYYY-MM-DD
  pdfFileName?: string;
  pdfUrl?: string;
  status: SettlementStatus;
  employee: string;
  createdAt?: string;
}

// ============================================================
// TASK PLANNER RECORD (KẾ HOẠCH CÔNG VIỆC)
// ============================================================
export type TaskPriority = 'low' | 'medium' | 'high';
export type TaskStatus = 'upcoming' | 'completed';

export interface TaskRecord {
  id: string;
  title: string;
  description?: string;
  date: string; // YYYY-MM-DD
  endDate?: string; // YYYY-MM-DD (optional multi-day)
  time?: string; // HH:mm
  priority: TaskPriority;
  status: TaskStatus;
  category?: string;
  assignee?: string;
  completedAt?: string;
  createdAt: string;
}

// ============================================================
// DISBURSEMENT RECORD (GIẢI NGÂN / TÀI KHOẢN THẤU CHI)
// ============================================================
export type DisbursementStatus = 'pending' | 'returned';

export interface DisbursementRecord {
  id: string;
  startDate: string; // YYYY-MM-DD (Ngày bắt đầu)
  booking: string; // Số Booking
  amount: number; // Số tiền (VND)
  interestRate: number; // Lãi suất (%/năm), mặc định 9.0
  endDate?: string; // YYYY-MM-DD (Ngày kết thúc)
  monthlyInterest: number; // Lãi hàng tháng (VND)
  status: DisbursementStatus; // 'pending' = Chưa chuyển | 'returned' = Đã chuyển lại TK Thấu chi
  note?: string;
  createdAt?: string;
}

// ============================================================
// YEARLY PROFIT CONFIG
// ============================================================
export interface YearlyConfig {
  year: number;
  exchangeRate: number;
  tax: number;
  note?: string; // Added Note
}

// ============================================================
// BANK TRANSACTION
// ============================================================
export interface BankTransaction {
    id: string;
    date: string; // YYYY-MM-DD
    amount: number;
    invoice: string;
    desc: string;
    originalId?: string; // Link to Job ID or Custom Receipt ID
    type?: string;
    jobMonth?: string;
    jobYear?: number;
    bankType?: 'TCB' | 'MB';
}

// ============================================================
// USER ACCOUNT & AUTH
// ============================================================

export interface UserAccount {
  username: string;
  pass: string;
  role: "Admin" | "Docs" | "sales" | "admin" | "Cus"; // Extended for NFC
  allowedProfileIds?: string[]; // For NFC Sales role
  avatar?: string;
  displayName?: string;
}

export interface OnlineUser {
  username: string;
  role: string;
  avatar?: string;
  displayName?: string;
  lastSeen: number;
  loginTime?: string;
}

// ============================================================
// HEADER MESSAGES & NOTIFICATIONS
// ============================================================

export interface HeaderMessage {
  id: string;
  timestamp: string;
  username: string;
  carrier: string;
  booking: string;
  jobCode?: string;
  isRead?: boolean;
}

export interface HeaderNotification {
  id: string;
  timestamp: string;
  username: string;
  booking: string;
  isRead: boolean;
}

// ============================================================
// Alias for NFC Page compatibility
export type AuthUser = UserAccount;

// ============================================================
// NFC CARD SYSTEM (WEB PROFILE)
// ============================================================

export interface SocialLink {
  id: string;
  platform: 'facebook' | 'twitter' | 'instagram' | 'linkedin' | 'youtube' | 'tiktok' | 'github' | 'website' | 'zalo' | 'email' | 'phone' | 'map' | 'other';
  url: string;
  label: string;
  iconUrl?: string;
  qrImageUrl?: string;
}

export interface Project {
  id: string;
  name: string;
  url: string;
  description: string;
  imageUrl?: string;
  detailImageUrls?: string[];
}

export interface WebNfcProfile {
  id: string;
  slug: string;
  name: string;
  title: string;
  bio: string;
  
  // Bilingual Content
  headerTitleVi?: string;
  footerRoleVi?: string;
  titleEn?: string;
  bioEn?: string;
  headerTitleEn?: string;
  footerRoleEn?: string;

  // Contact
  phoneNumber?: string;
  zaloNumber?: string;

  // Images
  avatarUrl: string;
  coverUrl: string;
  mainQrUrl?: string;

  // Lists
  socialLinks: SocialLink[];
  projects: Project[];
  securityItems?: SecurityItem[];

  // System
  visits: number;
  interactions: number;
  lastActive: string;
  status: 'active' | 'inactive';
  fullUrl: string;
}

export interface SecurityItem {
  id: string;
  name: string;
  account: string;
  pass: string;
}

// ============================================================
// INITIAL JOB (DEFAULT OBJECT)
// ============================================================

export const INITIAL_JOB: JobData = {
  id: '',

  month: '1',
  year: new Date().getFullYear(), // Default current year
  jobCode: '',
  booking: '',
  consol: '',
  line: '',
  customerId: '',
  customerName: '',
  hbl: '',
  transit: 'HCM',

  cost: 0,
  sell: 0,
  profit: 0,
  cont20: 0,
  cont40: 0,

  feeCic: 0,
  feeKimberry: 0,
  feePsc: 0,
  feeEmc: 0,
  feeOther: 0,

  chiPayment: 0,
  chiCuoc: 0,
  ngayChiCuoc: '',
  ngayChiHoan: '',

  localChargeInvoice: '',
  localChargeDate: '',
  localChargeNet: 0,
  localChargeVat: 0,
  localChargeTotal: 0,
  bank: '',

  maKhCuocId: '',
  thuCuoc: 0,
  ngayThuCuoc: '',
  ngayThuHoan: '',

  extensions: [],
  additionalReceipts: [],
  refunds: []
};

// ============================================================
// API KEY MANAGEMENT
// ============================================================
export interface ApiKeyItem {
  id: string;
  name: string;
  key: string;
  provider: 'gemini' | 'openai' | 'anthropic' | 'other';
  notes?: string;
  isActive?: boolean;
  createdAt: string;
  lastUsed?: string;
}

// ============================================================
// MISC TYPES (STUBS)
// ============================================================
export type DebitNoteData = any;
export type EmailMessage = any;
export type EmailConfig = any;
export type PhieuInvOrder = any;
export type AuthorizationData = any;
export type LongHoangOrder = any;
