
import React, { useState, useEffect, useCallback, useRef, lazy, Suspense } from 'react';
import { Sidebar } from './components/Sidebar';
import { Header } from './components/Header';
import { LoginPage } from './components/LoginPage';
import { ExportModal } from './components/ExportModal';
import SyncBookingModal from './components/SyncBookingModal';
import { QuickReceiveModal } from './components/QuickReceiveModal';
import { generateNextDocNo } from './utils';
import { Menu, Ship, AlertTriangle, X, Loader2, Wallet, Plus, RefreshCw } from 'lucide-react';
import { useNotification } from './contexts/NotificationContext';
import axios from 'axios';
import { removeUserHeartbeat, registerUserHeartbeat, setUserAvatar, getUserAvatar } from './utils/userAvatar';

import { JobData, Customer, ShippingLine, UserAccount, PaymentRequest, SalaryRecord, InvestmentRecord, SettlementRecord, TaskRecord, DisbursementRecord, WebNfcProfile, YearlyConfig, INITIAL_JOB, HeaderMessage, HeaderNotification } from './types';
import { MOCK_DATA, MOCK_CUSTOMERS, MOCK_SHIPPING_LINES, BASE_URL_PREFIX } from './constants';

// Lazy-load heavy post-login pages so LoginPage renders immediately on mobile without parsing 8MB+ of PDF/Excel libs
const JobEntry = lazy(() => import('./pages/JobEntry').then(m => ({ default: m.JobEntry })));
const Reports = lazy(() => import('./pages/Reports').then(m => ({ default: m.Reports })));
const BookingList = lazy(() => import('./pages/BookingList').then(m => ({ default: m.BookingList })));
const DemurrageList = lazy(() => import('./pages/DemurrageList').then(m => ({ default: m.DemurrageList })));
const AmisExport = lazy(() => import('./pages/AmisExport').then(m => ({ default: m.AmisExport })));
const DataManagement = lazy(() => import('./pages/DataManagement').then(m => ({ default: m.DataManagement })));
const SystemPage = lazy(() => import('./pages/SystemPage').then(m => ({ default: m.SystemPage })));
const LookupPage = lazy(() => import('./pages/LookupPage').then(m => ({ default: m.LookupPage })));
const PaymentPage = lazy(() => import('./pages/PaymentPage').then(m => ({ default: m.PaymentPage })));
const CVHCPage = lazy(() => import('./pages/CVHCPage').then(m => ({ default: m.CVHCPage })));
const AutoDebitNote = lazy(() => import('./pages/AutoDebitNote').then(m => ({ default: m.AutoDebitNote })));
const SalaryPage = lazy(() => import('./pages/SalaryPage').then(m => ({ default: m.SalaryPage })));
const InvestmentPage = lazy(() => import('./pages/InvestmentPage').then(m => ({ default: m.InvestmentPage })));
const SettlementPage = lazy(() => import('./pages/SettlementPage').then(m => ({ default: m.SettlementPage })));
const ToolAI = lazy(() => import('./pages/ToolAI').then(m => ({ default: m.ToolAI })));
const NFCPage = lazy(() => import('./pages/NFCPage').then(m => ({ default: m.NFCPage })));
const BankPage = lazy(() => import('./pages/BankPage').then(m => ({ default: m.BankPage })));
const YearlyProfitPage = lazy(() => import('./pages/YearlyProfitPage').then(m => ({ default: m.YearlyProfitPage })));
const DebtManagement = lazy(() => import('./pages/DebtManagement').then(m => ({ default: m.DebtManagement })));
const ApiKeysPage = lazy(() => import('./pages/ApiKeysPage').then(m => ({ default: m.ApiKeysPage })));
const TaskPlannerPage = lazy(() => import('./pages/TaskPlannerPage').then(m => ({ default: m.TaskPlannerPage })));
const DisbursementPage = lazy(() => import('./pages/DisbursementPage').then(m => ({ default: m.DisbursementPage })));

// Safe storage helpers to prevent iOS Safari QuotaExceededError / Private Mode SecurityError crashes
const safeStorageSet = (key: string, value: string, useSession = false) => {
  try {
    (useSession ? sessionStorage : localStorage).setItem(key, value);
  } catch (err) {
    console.warn(`Storage write skipped for "${key}":`, err);
  }
};

const safeStorageGet = (key: string, useSession = false): string | null => {
  try {
    return (useSession ? sessionStorage : localStorage).getItem(key);
  } catch {
    return null;
  }
};

const safeStorageRemove = (key: string, useSession = false) => {
  try {
    (useSession ? sessionStorage : localStorage).removeItem(key);
  } catch {}
};

// --- SECURITY CONFIGURATION ---
const DEFAULT_USERS: UserAccount[] = [
  { 
    username: 'KimberryAdmin', 
    pass: 'Jwckim@123#', 
    role: 'Admin',
    avatar: 'https://i.pinimg.com/1200x/ab/6c/ca/ab6cca0e9729b971bf5fb0e4ee78fdc1.jpg' 
  },
  { 
    username: 'Dockimberry', 
    pass: 'Kimberry@123', 
    role: 'Docs',
    avatar: 'https://i.pinimg.com/736x/88/dd/b4/88ddb4d5b2a7556fda455dcb871614c2.jpg' 
  },
  { 
    username: 'CushcmLH', 
    pass: 'Jwckim@689', 
    role: 'Cus',
    avatar: 'https://i.pinimg.com/1200x/a8/6b/a2/a86ba221bd2b387f29a02542c9e1434c.jpg' 
  }
];

const AUTH_CHANNEL_NAME = 'kimberry_auth_channel';
const INVESTMENTS_CONFIG_YEAR = 9998;
const SETTLEMENTS_CONFIG_YEAR = 9997;
const TASKS_CONFIG_YEAR = 9996;
const DISBURSEMENTS_CONFIG_YEAR = 9995;

const parseBackupListFromServer = <T,>(
  configs: any,
  sentinelYear: number,
  topLevelList: any
): T[] | null => {
  if (Array.isArray(configs)) {
    const entry = configs.find((c: any) => c && c.year === sentinelYear);
    if (entry && typeof entry.note === 'string') {
      try {
        const parsed = JSON.parse(entry.note);
        if (Array.isArray(parsed)) return parsed as T[];
      } catch {
        // Fall through to top-level array
      }
    }
  }
  if (Array.isArray(topLevelList)) {
    return topLevelList as T[];
  }
  return null;
};

const upsertSentinelConfig = (
  configs: YearlyConfig[],
  sentinelYear: number,
  items: any[]
): YearlyConfig[] => {
  const serialized = JSON.stringify(items);
  const exists = configs.some((c) => c.year === sentinelYear);
  if (exists) {
    return configs.map((c) =>
      c.year === sentinelYear ? { ...c, note: serialized } : c
    );
  }
  return [...configs, { year: sentinelYear, exchangeRate: 23500, tax: 0, note: serialized }];
};

interface SyncCvhcChoiceModalProps {
  isOpen: boolean;
  onClose: () => void;
  onSelect: (mode: 'all' | 'missing') => void;
}

const SyncCvhcChoiceModal: React.FC<SyncCvhcChoiceModalProps> = ({ isOpen, onClose, onSelect }) => {
  if (!isOpen) return null;
  return (
    <div className="fixed inset-0 bg-slate-900/60 backdrop-blur-sm z-[100] flex items-center justify-center p-4">
      <div className="bg-white rounded-2xl shadow-2xl w-full max-w-md p-6 animate-in zoom-in-95">
        <h3 className="text-xl font-bold text-slate-800 mb-4">Đồng bộ CVHC</h3>
        <p className="text-slate-600 mb-6">Vui lòng chọn chế độ đồng bộ:</p>
        <div className="space-y-3">
          <button 
            onClick={() => onSelect('all')}
            className="w-full py-3 px-4 bg-blue-600 hover:bg-blue-700 text-white rounded-xl font-bold transition-colors flex items-center justify-center gap-2"
          >
            <RefreshCw className="w-5 h-5" /> Load lại toàn bộ
          </button>
          <button 
            onClick={() => onSelect('missing')}
            className="w-full py-3 px-4 bg-teal-600 hover:bg-teal-700 text-white rounded-xl font-bold transition-colors flex items-center justify-center gap-2"
          >
            <Plus className="w-5 h-5" /> Load những job chưa có
          </button>
          <button 
            onClick={onClose}
            className="w-full py-3 px-4 bg-slate-100 hover:bg-slate-200 text-slate-600 rounded-xl font-bold transition-colors"
          >
            Hủy
          </button>
        </div>
      </div>
    </div>
  );
};

const App: React.FC = () => {
  const { alert, confirm } = useNotification();

  // Track server availability
  const [isServerAvailable, setIsServerAvailable] = useState(true);

  // --- AUTH STATE ---
  const [isAuthenticated, setIsAuthenticated] = useState<boolean>(false);
  const [currentUser, setCurrentUser] = useState<UserAccount | null>(null);
  const [loginError, setLoginError] = useState('');
  const [sessionError, setSessionError] = useState('');

  // --- APP STATE ---
  const [currentPage, setCurrentPage] = useState<'entry' | 'reports' | 'debt' | 'booking' | 'demurrage' | 'amis-thu' | 'amis-chi' | 'amis-ban' | 'amis-mua' | 'data-lines' | 'data-customers' | 'system' | 'lookup' | 'payment' | 'cvhc' | 'debit-note' | 'salary' | 'investment' | 'settlement' | 'tasks' | 'disbursement' | 'tool-ai' | 'nfc' | 'bank-tcb' | 'bank-mb' | 'yearly-profit' | 'api-keys'>(() => {
      try {
          const savedUserStr = localStorage.getItem('kb_user') || sessionStorage.getItem('kb_user');
          if (savedUserStr) {
              const u = JSON.parse(savedUserStr);
              // Force check role from DEFAULT_USERS
              const defaultU = DEFAULT_USERS.find(d => d.username === u.username);
              const role = defaultU ? defaultU.role : u.role;
              if (role === 'Docs') return 'payment';
              if (role === 'Cus') return 'lookup';
          }
      } catch {}
      return 'entry';
  });

  const [isMobileMenuOpen, setIsMobileMenuOpen] = useState(false);

  const [targetBookingId, setTargetBookingId] = useState<string | null>(null);
  const [targetJobId, setTargetJobId] = useState<string | null>(null);
  
  // --- PENDING REQUESTS STATE (Admin Only) ---
  const [pendingRequests, setPendingRequests] = useState<any[]>([]);
  
  // --- DATA INTEGRITY WARNING ---
  const [dataMismatchWarning, setDataMismatchWarning] = useState(false);
  
  // --- SYNC STATUS ---
  const [isInitialSyncDone, setIsInitialSyncDone] = useState(false);

  // --- SYNC CVHC CHOICE ---
  const [isSyncCvhcChoiceOpen, setIsSyncCvhcChoiceOpen] = useState(false);
  const [syncCvhcMode, setSyncCvhcMode] = useState<'all' | 'missing'>('missing');

  // --- OTHER RECEIPT MODAL ---
  const [isOtherReceiptOpen, setIsOtherReceiptOpen] = useState(false);
  const [otherReceiptJob, setOtherReceiptJob] = useState<JobData>(INITIAL_JOB);

  const handleAddOtherReceipt = () => {
    const customDocNos = customReceipts.map(r => r.docNo).filter(Boolean);
    const nextDocNo = generateNextDocNo(jobs, 'NTTK', 5, customDocNos);
    const dummyJob = { 
        ...INITIAL_JOB, 
        id: `rcpt-${Date.now()}`, 
        jobCode: 'THU-KHAC', 
        localChargeDate: new Date().toISOString().split('T')[0], 
        amisLcDocNo: nextDocNo, 
        amisLcDesc: 'Thu tiền khác' 
    };
    setOtherReceiptJob(dummyJob);
    setIsOtherReceiptOpen(true);
  };

  const handleSaveOtherReceipt = (updatedJob: JobData) => {
    const foundCust = customers.find(c => c.id === updatedJob.customerId);
    const finalObjCode = foundCust ? foundCust.code : updatedJob.customerId;
    const originalReceipt = customReceipts.find(r => r.id === updatedJob.id);

    const newReceipt = { 
        ...originalReceipt,
        id: updatedJob.id, 
        type: 'other', 
        date: updatedJob.localChargeDate, 
        docNo: updatedJob.amisLcDocNo, 
        desc: updatedJob.amisLcDesc,
        amount: updatedJob.amisLcAmount || updatedJob.localChargeTotal || 0,
        objCode: finalObjCode,
        objName: foundCust ? foundCust.name : updatedJob.customerName,
        additionalReceipts: updatedJob.additionalReceipts
    };
    
    let nextReceipts = [...customReceipts];
    const idx = nextReceipts.findIndex(r => r.id === newReceipt.id);
    if (idx >= 0) nextReceipts[idx] = newReceipt;
    else nextReceipts.push(newReceipt);
    
    setCustomReceipts(nextReceipts);
    setIsOtherReceiptOpen(false);
  };

  // --- TRACKING CHANGES ---
  const [modifiedJobIds, setModifiedJobIds] = useState<Set<string>>(() => {
      try {
          const saved = localStorage.getItem('kb_modified_job_ids');
          return saved ? new Set(JSON.parse(saved)) : new Set();
      } catch {
          return new Set();
      }
  });

  const [modifiedPaymentIds, setModifiedPaymentIds] = useState<Set<string>>(() => {
      try {
          const saved = localStorage.getItem('kb_modified_payment_ids');
          return saved ? new Set(JSON.parse(saved)) : new Set();
      } catch {
          return new Set();
      }
  });

  // Local Blacklist for "Deleted" requests
  const [localDeletedIds, setLocalDeletedIds] = useState<Set<string>>(() => {
      try {
          const saved = localStorage.getItem('kb_deleted_reqs');
          return saved ? new Set(JSON.parse(saved)) : new Set();
      } catch {
          return new Set();
      }
  });

  const [deletedJobIds, setDeletedJobIds] = useState<Set<string>>(() => {
      try {
          const saved = localStorage.getItem('kb_deleted_job_ids');
          return saved ? new Set(JSON.parse(saved)) : new Set();
      } catch {
          return new Set();
      }
  });

  const [deletedPaymentIds, setDeletedPaymentIds] = useState<Set<string>>(() => {
      try {
          const saved = localStorage.getItem('kb_deleted_payment_ids');
          return saved ? new Set(JSON.parse(saved)) : new Set();
      } catch {
          return new Set();
      }
  });

  const [deletedCustomReceiptIds, setDeletedCustomReceiptIds] = useState<Set<string>>(() => {
      try {
          const saved = localStorage.getItem('kb_deleted_custom_receipts');
          return saved ? new Set(JSON.parse(saved)) : new Set();
      } catch {
          return new Set();
      }
  });

  // --- LOCKED IDs STATE (Global Sync) ---
  const [lockedIds, setLockedIds] = useState<Set<string>>(() => {
      try {
          const saved = localStorage.getItem('kb_locked_ids');
          return saved ? new Set(JSON.parse(saved)) : new Set();
      } catch {
          return new Set();
      }
  });

  // Persist tracking states
  useEffect(() => {
      safeStorageSet('kb_deleted_reqs', JSON.stringify(Array.from(localDeletedIds)));
  }, [localDeletedIds]);

  useEffect(() => {
      safeStorageSet('kb_deleted_job_ids', JSON.stringify(Array.from(deletedJobIds)));
  }, [deletedJobIds]);

  useEffect(() => {
      safeStorageSet('kb_deleted_payment_ids', JSON.stringify(Array.from(deletedPaymentIds)));
  }, [deletedPaymentIds]);

  useEffect(() => {
      safeStorageSet('kb_deleted_custom_receipts', JSON.stringify(Array.from(deletedCustomReceiptIds).map(String)));
  }, [deletedCustomReceiptIds]);

  useEffect(() => {
      safeStorageSet('kb_modified_job_ids', JSON.stringify(Array.from(modifiedJobIds)));
  }, [modifiedJobIds]);

  useEffect(() => {
      safeStorageSet('kb_modified_payment_ids', JSON.stringify(Array.from(modifiedPaymentIds)));
  }, [modifiedPaymentIds]);

  useEffect(() => {
      safeStorageSet('kb_locked_ids', JSON.stringify(Array.from(lockedIds)));
  }, [lockedIds]);

  // Helper: Sanitize Data (CORRECTED TO REMOVE DUPLICATES)
  const sanitizeData = (data: JobData[]): JobData[] => {
    // Use Map to keep the LAST entry for each ID, effectively deduplicating
    const uniqueMap = new Map<string, JobData>();
    
    data.forEach(job => {
        if (job.id) {
            // Default year to 2025 if missing (Data Migration)
            if (!job.year) {
                job.year = 2025;
            }
            // Auto-migrate legacy erroneous booking deposit refund (NTTK) recorded in job's amisDepositRefundDocNo
            if (job.amisDepositRefundDocNo && job.amisDepositRefundDocNo.startsWith('NTTK')) {
                if (!job.amisBookingDepositRefundDocNo) {
                    job.amisBookingDepositRefundDocNo = job.amisDepositRefundDocNo;
                    job.amisBookingDepositRefundDesc = job.amisDepositRefundDesc;
                    job.amisBookingDepositRefundDate = job.amisDepositRefundDate;
                    job.amisBookingDepositRefundAmount = job.amisDepositRefundAmount;
                    job.amisBookingDepositRefundAccount = job.amisDepositRefundAccount;
                }
                job.amisDepositRefundDocNo = '';
                job.amisDepositRefundDesc = '';
                job.amisDepositRefundDate = '';
                job.amisDepositRefundAmount = 0;
            }
            uniqueMap.set(job.id, job);
        }
    });

    return Array.from(uniqueMap.values());
  };

  // --- HEADER MESSAGES & NOTIFICATIONS ---
  const [headerMessages, setHeaderMessages] = useState<HeaderMessage[]>(() => {
    try {
      const saved = localStorage.getItem('kb_header_messages');
      return saved ? JSON.parse(saved) : [];
    } catch {
      return [];
    }
  });

  const [headerNotifications, setHeaderNotifications] = useState<HeaderNotification[]>(() => {
    try {
      const saved = localStorage.getItem('kb_header_notifications');
      return saved ? JSON.parse(saved) : [];
    } catch {
      return [];
    }
  });

  const [headerUpdates, setHeaderUpdates] = useState<HeaderMessage[]>(() => {
    try {
      const saved = localStorage.getItem('kb_header_updates');
      return saved ? JSON.parse(saved) : [];
    } catch {
      return [];
    }
  });

  const [isExportModalOpen, setIsExportModalOpen] = useState(false);
  const [isSyncBookingModalOpen, setIsSyncBookingModalOpen] = useState(false);

  // --- AI AUTO UPLOAD STATE ---
  const folderInputRef = useRef<HTMLInputElement>(null);
  const [isAutoUploading, setIsAutoUploading] = useState(false);
  const [autoUploadProgress, setAutoUploadProgress] = useState('');

  const BACKEND_URL = "https://api.kimberry.id.vn";

  useEffect(() => {
    safeStorageSet('kb_header_messages', JSON.stringify(headerMessages));
  }, [headerMessages]);

  useEffect(() => {
    safeStorageSet('kb_header_notifications', JSON.stringify(headerNotifications));
  }, [headerNotifications]);

  useEffect(() => {
    safeStorageSet('kb_header_updates', JSON.stringify(headerUpdates));
  }, [headerUpdates]);

  const lastSavedHeaderData = useRef<string>("");

  useEffect(() => {
    if (!isServerAvailable || !isInitialSyncDone) return;
    
    const currentDataString = JSON.stringify({
      messages: headerMessages,
      notifications: headerNotifications,
      updates: headerUpdates
    });

    if (currentDataString === lastSavedHeaderData.current) return;

    const timeoutId = setTimeout(() => {
      lastSavedHeaderData.current = currentDataString;
      fetch(`${BACKEND_URL}/header-data`, {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: currentDataString
      }).catch(e => console.warn("Header Backup failed", e));
    }, 1000);
    return () => clearTimeout(timeoutId);
  }, [headerMessages, headerNotifications, headerUpdates, isServerAvailable, isInitialSyncDone]);

  const addHeaderMessage = (username: string, carrier: string, booking: string, jobCode?: string) => {
    const newMessage: HeaderMessage = {
      id: Date.now().toString(),
      timestamp: new Date().toISOString(),
      username,
      carrier,
      booking,
      jobCode,
      isRead: false
    };
    setHeaderMessages(prev => [newMessage, ...prev].slice(0, 20)); // Keep last 20
  };

  const addHeaderNotification = (username: string, booking: string) => {
    const newNotification: HeaderNotification = {
      id: Date.now().toString(),
      timestamp: new Date().toISOString(),
      username,
      booking,
      isRead: false
    };
    setHeaderNotifications(prev => [newNotification, ...prev].slice(0, 20)); // Keep last 20
  };

  const addHeaderUpdate = (username: string, carrier: string, booking: string, action: string = 'Updated', jobCode?: string) => {
    const newUpdate: HeaderMessage = {
      id: Date.now().toString(),
      timestamp: new Date().toISOString(),
      username,
      carrier,
      booking,
      jobCode,
      isRead: false
    };
    // Use the booking field to store the action if needed, or just keep it simple
    setHeaderUpdates(prev => [newUpdate, ...prev].slice(0, 20));
  };

  const markNotificationsAsRead = () => {
    setHeaderNotifications(prev => prev.map(n => ({ ...n, isRead: true })));
  };

  const markMessagesAsRead = () => {
    setHeaderMessages(prev => prev.map(m => ({ ...m, isRead: true })));
  };

  const markUpdatesAsRead = () => {
    setHeaderUpdates(prev => prev.map(u => ({ ...u, isRead: true })));
  };

  const handleSyncCvhc = async () => {
    setIsSyncCvhcChoiceOpen(true);
  };

  const handleSyncFileName = async () => {
    setIsAutoUploading(true);
    setAutoUploadProgress('Đang quét tất cả booking có file INV...');
    let successCount = 0;
    
    // Create deep copy of jobs to modify
    let updatedJobs = [...jobs];
    let hasChanges = false;

    // Group jobs by bookingId
    const uniqueBookings = Array.from(new Set(updatedJobs.filter(j => j.booking).map(j => j.booking)));

    for (const bookingId of uniqueBookings) {
      const bJobs = updatedJobs.filter(j => j.booking === bookingId);
      if (bJobs.length === 0) continue;
      
      const firstJob = bJobs[0];
      if (!firstJob.bookingCostDetails) continue;
      
      const details = firstJob.bookingCostDetails;
      // We will check localCharge, additionalLocalCharges, extensionCosts
      let changesInBooking = false;
      const invoicesToProcess: { type: string, obj: any, refList?: any[] }[] = [];

      if (details.localCharge?.fileUrl && details.localCharge?.fileName?.startsWith('INV_')) {
          invoicesToProcess.push({ type: 'MAIN', obj: details.localCharge });
      }

      (details.additionalLocalCharges || []).forEach(lc => {
          if (lc.fileUrl && lc.fileName?.startsWith('INV_')) {
              invoicesToProcess.push({ type: 'ADDITIONAL', obj: lc, refList: details.additionalLocalCharges });
          }
      });

      (details.extensionCosts || []).forEach(ext => {
          if (ext.fileUrl && ext.fileName?.startsWith('INV_')) {
              invoicesToProcess.push({ type: 'EXTENSION', obj: ext, refList: details.extensionCosts });
          }
      });

      if (invoicesToProcess.length === 0) continue;

      for (const item of invoicesToProcess) {
          setAutoUploadProgress(`Đang xử lý ${item.obj.fileName} của booking ${bookingId}...`);
          try {
              // Extract original info
              const oldUrl = item.obj.fileUrl;
              
              // Target folder: Invoice/YYYY.MM based on job
              const jobYear = firstJob.year || new Date().getFullYear();
              const jobMonth = firstJob.month.padStart(2, '0');
              const folderPath = `Invoice/${jobYear}.${jobMonth}`;
              
              const safeLine = String(firstJob.line || 'UNK').replace(/[^a-zA-Z0-9]/g, '');
              const safeBooking = String(bookingId || 'UNK').replace(/[^a-zA-Z0-9]/g, '');
              const safeInvoice = String(item.obj.invoice || 'UNK').replace(/[^a-zA-Z0-9]/g, '');
              const [iyear, imonth, iday] = item.obj.date?.split('-') || ['YYYY', 'MM', 'DD'];
              const ext = oldUrl.split('.').pop() || 'pdf';
              
              const newFileName = `${safeLine}.${safeBooking}.${safeInvoice}.${iday}.${imonth}.${iyear}.${ext}`;
              
              // Skip if already correct
              if (item.obj.fileName === newFileName) continue;
              
              // Fetch file blob
              const tf = oldUrl.startsWith('http') ? oldUrl : `${BACKEND_URL}${oldUrl.startsWith('/')?'': '/'}${oldUrl}`;
              const resp = await fetch(tf);
              if (!resp.ok) throw new Error("Could not download file: " + tf);
              const blob = await resp.blob();
              const fileToUpload = new File([blob], newFileName, { type: blob.type });

              const formData = new FormData();
              formData.append("folderPath", folderPath);
              formData.append("fileName", newFileName);
              formData.append("file", fileToUpload);

              const uploadRes = await axios.post(`${BACKEND_URL}/upload-file`, formData);
              if (uploadRes.data?.success) {
                  const newFileUrl = `${BACKEND_URL}/uploads/${folderPath}/${newFileName}`;
                  
                  // Update object
                  item.obj.fileName = newFileName;
                  item.obj.fileUrl = newFileUrl;
                  changesInBooking = true;
                  successCount++;
              }
          } catch (e) {
              console.error("Failed syncing file for booking", bookingId, e);
          }
      }

      if (changesInBooking) {
          hasChanges = true;
          // Apply to all jobs in this booking
          bJobs.forEach(job => {
              if (job.bookingCostDetails) {
                 job.bookingCostDetails = JSON.parse(JSON.stringify(details));
              }
          });
      }
    }

    if (hasChanges) {
      setAutoUploadProgress('Đang lưu thay đổi...');
      setJobs(updatedJobs);
      
      // Collect the modified job IDs to queue them for synchronization
      const modifiedIds = new Set(modifiedJobIds);
      uniqueBookings.forEach(bookingId => {
          const bJobs = updatedJobs.filter(j => j.booking === bookingId);
          bJobs.forEach(job => modifiedIds.add(job.id));
      });
      setModifiedJobIds(modifiedIds);
    }
    
    setIsAutoUploading(false);
    setAutoUploadProgress('');
    alert(`Hoàn tất đồng bộ! Đã đổi tên và chuyển thành công ${successCount} file.`);
  };

  const handleAutoUploadFolder = async (e: React.ChangeEvent<HTMLInputElement>) => {
    const files = e.target.files;
    if (!files || files.length === 0) return;

    setIsAutoUploading(true);
    let successCount = 0;
    const fileList: File[] = Array.from(files);
    
    // Target jobs that are completed (have ngayThuHoan)
    // Mode 'missing' only targets jobs without cvhcUrl
    // Mode 'all' targets all jobs with ngayThuHoan
    const targetList = jobs.filter(j => {
        if (!j.ngayThuHoan) return false;
        if (syncCvhcMode === 'missing') {
            const hasCvhc = j.cvhcUrl && !j.cvhcUrl.includes('/files/inv/');
            return !hasCvhc;
        }
        return true;
    }); 

    for (let i = 0; i < targetList.length; i++) {
        const job = targetList[i];
        const searchKey = job.jobCode.trim().toLowerCase();
        if (!searchKey) continue;

        // Find file containing job code
        const matchedFile = fileList.find(f => f.name.toLowerCase().includes(searchKey));
        
        if (matchedFile) {
            setAutoUploadProgress(`Đang upload cho Job ${job.jobCode}...`);
            
            try {
                const safeJobCode = String(job.jobCode).replace(/[^a-zA-Z0-9-_]/g, '');
                const ext = matchedFile.name.split('.').pop();
                const fileName = `CVHC_BL_${safeJobCode}_AUTO_${Date.now()}.${ext}`;

                const formData = new FormData();
                formData.append("fileName", fileName);
                formData.append("file", matchedFile);

                const res = await axios.post(`${BACKEND_URL}/upload-cvhc`, formData, {
                    headers: { 'Content-Type': 'multipart/form-data' }
                });

                if (res.data && res.data.success) {
                    let uploadedUrl = res.data.cvhcUrl;
                    if (uploadedUrl && !uploadedUrl.startsWith('http')) {
                        uploadedUrl = `${BACKEND_URL}${uploadedUrl.startsWith('/') ? '' : '/'}${uploadedUrl}`;
                    }

                    const updatedJob = { 
                        ...job, 
                        cvhcUrl: uploadedUrl,
                        cvhcFileName: res.data.fileName || fileName
                    };
                    handleEditJob(updatedJob);
                    successCount++;
                }
            } catch (err) {
                console.error(`Failed to upload for job ${job.jobCode}`, err);
            }
        }
    }

    alert(`Hoàn tất quét thư mục! Đã cập nhật CVHC cho ${successCount} Job.`, "Thành công");
    setIsAutoUploading(false);
    setAutoUploadProgress('');
    if (folderInputRef.current) folderInputRef.current.value = '';
  };

  const handleSyncBooking = async () => {
    setIsSyncBookingModalOpen(true);
  };

  const handleExport = () => {
    setIsExportModalOpen(true);
  };

  // --- MAIN DATA STATE ---
  const [jobs, setJobs] = useState<JobData[]>(() => {
    try {
      const saved = safeStorageGet('logistics_jobs_v2');
      const parsed = saved ? JSON.parse(saved) : null;
      return Array.isArray(parsed) ? sanitizeData(parsed) : sanitizeData(MOCK_DATA);
    } catch {
      return sanitizeData(MOCK_DATA);
    }
  });

  const [customers, setCustomers] = useState<Customer[]>(() => {
    try {
      const saved = safeStorageGet('logistics_customers_v1');
      const parsed = saved ? JSON.parse(saved) : null;
      return Array.isArray(parsed) ? parsed : MOCK_CUSTOMERS;
    } catch {
      return MOCK_CUSTOMERS;
    }
  });

  const [lines, setLines] = useState<ShippingLine[]>(() => {
    try {
      const saved = safeStorageGet('logistics_lines_v1');
      const parsed = saved ? JSON.parse(saved) : null;
      return Array.isArray(parsed) ? parsed : MOCK_SHIPPING_LINES;
    } catch {
      return MOCK_SHIPPING_LINES;
    }
  });

  const [paymentRequests, setPaymentRequests] = useState<PaymentRequest[]>(() => {
    try {
        const saved = localStorage.getItem('payment_requests_v1');
        return saved ? JSON.parse(saved) : [];
    } catch {
        return [];
    }
  });

  // --- SALARY STATE ---
  const [salaries, setSalaries] = useState<SalaryRecord[]>(() => {
      try {
          const saved = localStorage.getItem('kb_salaries');
          return saved ? JSON.parse(saved) : [];
      } catch {
          return [];
      }
  });

  // --- INVESTMENT STATE (ĐẦU TƯ SINH LỜI - CHỈ ĐỒNG BỘ TỪ SERVER BACKUP, KHÔNG LƯU LOCAL) ---
  const [investments, setInvestments] = useState<InvestmentRecord[]>([]);

  // --- SETTLEMENT STATE (QUYẾT TOÁN HOÁ ĐƠN - CHỈ ĐỒNG BỘ TỪ SERVER BACKUP, KHÔNG LƯU LOCAL) ---
  const [settlements, setSettlements] = useState<SettlementRecord[]>([]);

  // --- TASK PLANNER STATE (KẾ HOẠCH CÔNG VIỆC) ---
  const [tasks, setTasks] = useState<TaskRecord[]>(() => {
      try {
          const saved = localStorage.getItem('kb_tasks');
          const parsed = saved ? JSON.parse(saved) : [];
          return Array.isArray(parsed) ? parsed : [];
      } catch {
          return [];
      }
  });

  // --- DISBURSEMENT STATE (GIẢI NGÂN / TÀI KHOẢN THẤU CHI) ---
  const [disbursements, setDisbursements] = useState<DisbursementRecord[]>(() => {
      try {
          const saved = localStorage.getItem('kb_disbursements');
          const parsed = saved ? JSON.parse(saved) : [];
          return Array.isArray(parsed) ? parsed : [];
      } catch {
          return [];
      }
  });

  // --- YEARLY CONFIG STATE (PROFIT PAGE) ---
  const [yearlyConfigs, setYearlyConfigs] = useState<YearlyConfig[]>(() => {
      try {
          const saved = localStorage.getItem('kb_yearly_configs');
          const parsed = saved ? JSON.parse(saved) : [];
          return Array.isArray(parsed)
              ? parsed.filter((c: any) => c?.year !== INVESTMENTS_CONFIG_YEAR && c?.year !== SETTLEMENTS_CONFIG_YEAR && c?.year !== TASKS_CONFIG_YEAR && c?.year !== DISBURSEMENTS_CONFIG_YEAR)
              : [];
      } catch {
          return [];
      }
  });

  // --- NFC STATE ---
  const [nfcProfiles, setNfcProfiles] = useState<WebNfcProfile[]>(() => {
      try {
          const saved = localStorage.getItem('kb_nfc_profiles');
          return saved ? JSON.parse(saved) : [];
      } catch {
          return [];
      }
  });

  // --- AMIS CUSTOM RECEIPTS (THU KHÁC) ---
  const [customReceipts, setCustomReceipts] = useState<any[]>(() => {
      try {
          const saved = localStorage.getItem('amis_custom_receipts');
          let list = saved ? JSON.parse(saved) : [];
          const savedDel = localStorage.getItem('kb_deleted_custom_receipts');
          if (savedDel) {
              const delSet = new Set(JSON.parse(savedDel).map((x: any) => String(x).trim()));
              list = list.filter((r: any) => !delSet.has(String(r.id).trim()));
          }
          return list;
      } catch {
          return [];
      }
  });

  const [systemPopupContent, setSystemPopupContent] = useState<string>('');
  const [showSystemPopup, setShowSystemPopup] = useState<boolean>(false);
  const [hasShownPopup, setHasShownPopup] = useState<boolean>(false);

  const [users, setUsers] = useState<UserAccount[]>(() => {
    try {
      const saved = safeStorageGet('logistics_users_v1');
      if (saved) {
          const localUsers = JSON.parse(saved);
          if (Array.isArray(localUsers)) {
            const updatedUsers = [...localUsers];
            DEFAULT_USERS.forEach(defUser => {
                const existing = updatedUsers.find(u => u.username === defUser.username);
                if (!existing) {
                    updatedUsers.push(defUser);
                } else {
                    existing.role = defUser.role; // force role sync
                }
            });
            return updatedUsers;
          }
      }
    } catch {}
    return DEFAULT_USERS;
  });

  // Persist users to localStorage whenever updated
  useEffect(() => {
    try {
      localStorage.setItem('logistics_users_v1', JSON.stringify(users));
    } catch (err) {
      console.warn("Failed to save users to localStorage", err);
    }
  }, [users]);

  // Handler to update avatar for a user and sync to auth/session
  const handleUpdateUserAvatar = (username: string, avatarUrl: string) => {
    setUserAvatar(username, avatarUrl);
    setUsers(prev => prev.map(u => u.username === username ? { ...u, avatar: avatarUrl } : u));
    if (currentUser && currentUser.username === username) {
      const updated = { ...currentUser, avatar: avatarUrl };
      setCurrentUser(updated);
      try {
        if (localStorage.getItem('kb_user')) {
          localStorage.setItem('kb_user', JSON.stringify(updated));
        } else if (sessionStorage.getItem('kb_user')) {
          sessionStorage.setItem('kb_user', JSON.stringify(updated));
        }
      } catch {}
    }
  };

  // --- INTEGRITY CHECK LOGIC ---
  useEffect(() => {
      const checkIntegrity = async () => {
          // Only check if user is Admin and server is available
          if (currentUser && currentUser.role === 'Admin' && isServerAvailable) {
              try {
                  const res = await fetch(`${BACKEND_URL}/history/latest`);
                  
                  // Handle non-200 responses (e.g., 404 from live server lacking endpoint)
                  if (!res.ok) return; 
                  
                  // Handle HTML responses (e.g., 404 page)
                  const contentType = res.headers.get("content-type");
                  if (!contentType || !contentType.includes("application/json")) return;

                  const result = await res.json();
                  if (result.found && result.data && Array.isArray(result.data.jobs)) {
                      // Check for missing data: History has it, but Live doesn't
                      const histJobs = result.data.jobs;
                      const currentJobIds = new Set(jobs.map(j => j.id));
                      const missingCount = histJobs.filter((j: JobData) => !currentJobIds.has(j.id)).length;
                      
                      if (missingCount > 0) {
                          setDataMismatchWarning(true);
                      } else {
                          setDataMismatchWarning(false);
                      }
                  }
              } catch (e) {
                  // Silent fail for integrity check to avoid console noise
              }
          }
      };
      
      // Delay check slightly to ensure data loaded
      const timeout = setTimeout(checkIntegrity, 3000);
      return () => clearTimeout(timeout);
  }, [currentUser, isServerAvailable, jobs]); // Re-run if jobs change significantly or user changes

  // --- JOB HANDLERS WITH TRACKING ---
  const handleAddJob = (job: JobData) => {
      // Use functional update to ensure batch updates work correctly in loops
      setJobs(prevJobs => [job, ...prevJobs]);
      setModifiedJobIds(prev => new Set(prev).add(job.id));
      
      // Add header message
      if (currentUser) {
        addHeaderMessage(currentUser.username, job.line, job.booking, job.jobCode);
        addHeaderUpdate(currentUser.username, job.line, job.booking, 'Created', job.jobCode);
      }
  };

  const handleEditJob = (jobOrJobs: JobData | JobData[]) => {
      const updatedList = Array.isArray(jobOrJobs) ? jobOrJobs : [jobOrJobs];
      const updatedMap = new Map(updatedList.map(j => [j.id, j]));
      setJobs(prev => prev.map(x => updatedMap.has(x.id) ? updatedMap.get(x.id)! : x));
      setModifiedJobIds(prev => {
          const next = new Set(prev);
          updatedList.forEach(j => next.add(j.id));
          return next;
      });

      if (currentUser) {
        updatedList.forEach(job => {
            addHeaderUpdate(currentUser.username, job.line, job.booking, 'Updated', job.jobCode);
        });
      }
  };

  const handleDeleteJob = (id: string) => {
      const idStr = String(id).trim();
      setJobs(prev => prev.filter(x => String(x.id).trim() !== idStr));
      setDeletedJobIds(prev => new Set(prev).add(idStr));
      setModifiedJobIds(prev => {
          const newSet = new Set(prev);
          newSet.delete(idStr);
          return newSet;
      });
  };

  const handleDeleteCustomReceipt = (id: string | number) => {
      const idStr = String(id).trim();
      setCustomReceipts(prev => prev.filter(r => String(r.id).trim() !== idStr));
      setDeletedCustomReceiptIds(prev => {
          const next = new Set(prev);
          next.add(idStr);
          return next;
      });
  };

  const handleUnlinkCustomReceiptFromJob = (receiptId: string, jobId: string, jobCode: string) => {
      const targetReceiptId = String(receiptId).trim();
      const targetJobId = String(jobId).trim();
      const normJobCode = String(jobCode || '').trim().toLowerCase();
      setCustomReceipts(prev => prev.map(r => {
          if (String(r.id).trim() !== targetReceiptId) return r;
          const existingExcluded: string[] = Array.isArray(r.excludedJobIds) ? r.excludedJobIds : [];
          const nextExcluded = existingExcluded.includes(targetJobId) ? existingExcluded : [...existingExcluded, targetJobId];
          const nextJobCodes = Array.isArray(r.jobCodes)
              ? r.jobCodes.filter((c: any) => String(c).trim().toLowerCase() !== normJobCode)
              : r.jobCodes;
          const nextJobIds = Array.isArray(r.jobIds)
              ? r.jobIds.filter((id: any) => String(id).trim() !== targetJobId)
              : r.jobIds;
          return {
              ...r,
              excludedJobIds: nextExcluded,
              ...(Array.isArray(r.jobCodes) ? { jobCodes: nextJobCodes } : {}),
              ...(Array.isArray(r.jobIds) ? { jobIds: nextJobIds } : {})
          };
      }));
  };

  // --- PAYMENT HANDLERS WITH TRACKING ---
  const handleUpdatePaymentRequests = (newRequests: PaymentRequest[]) => {
      // Detect deletions for Admin
      if (currentUser?.role === 'Admin' && newRequests.length < paymentRequests.length) {
          paymentRequests.forEach(oldReq => {
              if (!newRequests.find(n => n.id === oldReq.id)) {
                  setDeletedPaymentIds(prev => new Set(prev).add(oldReq.id));
              }
          });
      }

      const currentMap = new Map<string, PaymentRequest>(paymentRequests.map(r => [r.id, r]));
      const changedIds = new Set<string>();
      
      newRequests.forEach(req => {
          const current = currentMap.get(req.id);
          if (!current || JSON.stringify(current) !== JSON.stringify(req)) {
              changedIds.add(req.id);
              
              // Check if UNC was just uploaded (status changed to completed)
              if (current && current.status !== 'completed' && req.status === 'completed' && req.uncUrl) {
                if (currentUser) {
                  addHeaderNotification(currentUser.username, req.booking);
                }
              }
          }
      });

      setPaymentRequests(newRequests);
      
      setModifiedPaymentIds(prev => {
          const next = new Set(prev);
          changedIds.forEach(id => next.add(id));
          return next;
      });
  };

  // --- SALARY HANDLERS ---
  const handleUpdateSalaries = (newSalaries: SalaryRecord[]) => {
      setSalaries(newSalaries);
  };

  // --- INVESTMENT HANDLERS ---
  const handleUpdateInvestments = (newInvestments: InvestmentRecord[]) => {
      setInvestments(newInvestments);
      setYearlyConfigs(prev => upsertSentinelConfig(prev, INVESTMENTS_CONFIG_YEAR, newInvestments));
  };

  // --- SETTLEMENT HANDLERS ---
  const handleUpdateSettlements = (newSettlements: SettlementRecord[]) => {
      setSettlements(newSettlements);
      setYearlyConfigs(prev => upsertSentinelConfig(prev, SETTLEMENTS_CONFIG_YEAR, newSettlements));
  };

  // --- TASK PLANNER HANDLERS ---
  const handleUpdateTasks = (newTasks: TaskRecord[]) => {
      setTasks(newTasks);
      safeStorageSet('kb_tasks', JSON.stringify(newTasks));
      setYearlyConfigs(prev => upsertSentinelConfig(prev, TASKS_CONFIG_YEAR, newTasks));
  };

  // --- DISBURSEMENT HANDLERS ---
  const handleUpdateDisbursements = (newDisbursements: DisbursementRecord[]) => {
      setDisbursements(newDisbursements);
      safeStorageSet('kb_disbursements', JSON.stringify(newDisbursements));
      setYearlyConfigs(prev => upsertSentinelConfig(prev, DISBURSEMENTS_CONFIG_YEAR, newDisbursements));
  };

  // --- YEARLY CONFIG HANDLERS ---
  const handleUpdateYearlyConfig = (config: YearlyConfig) => {
      setYearlyConfigs(prev => {
          const exists = prev.some(c => c.year === config.year);
          if (exists) {
              return prev.map(c => c.year === config.year ? config : c);
          }
          return [...prev, config];
      });
  };

  // --- NFC HANDLERS ---
  const handleAddNfcProfile = (profileData: Omit<WebNfcProfile, 'id' | 'visits' | 'interactions' | 'lastActive' | 'status' | 'fullUrl'>) => {
      const newProfile: WebNfcProfile = {
          ...profileData,
          id: Date.now().toString(),
          visits: 0,
          interactions: 0,
          lastActive: new Date().toISOString(),
          status: 'active',
          fullUrl: `${BASE_URL_PREFIX}${profileData.slug}`
      };
      setNfcProfiles(prev => [...prev, newProfile]);
  };

  const handleUpdateNfcProfile = (id: string, updates: Partial<WebNfcProfile>) => {
      setNfcProfiles(prev => prev.map(p => p.id === id ? { ...p, ...updates } : p));
  };

  const handleDeleteNfcProfile = async (id: string) => {
      if (await confirm("Are you sure you want to delete this profile?", "Confirm Delete")) {
          setNfcProfiles(prev => prev.filter(p => p.id !== id));
      }
  };

  // --- BANK HANDLERS ---
  const handleBankTCBAdd = (item: any) => {
      const newJob: JobData = {
          ...INITIAL_JOB,
          id: item.id,
          localChargeDate: item.date,
          localChargeTotal: item.amount,
          localChargeInvoice: item.invoice,
          amisLcDesc: item.desc,
          bank: 'TCB Bank',
          jobCode: 'TCB-' + Date.now(), // Temp code
          year: new Date().getFullYear(),
          month: (new Date().getMonth() + 1).toString()
      };
      handleAddJob(newJob);
  };
  const handleBankTCBEdit = (item: any) => {
      const job = jobs.find(j => j.id === item.id);
      if (job) {
          handleEditJob({
              ...job,
              localChargeDate: item.date,
              localChargeTotal: item.amount,
              localChargeInvoice: item.invoice,
              amisLcDesc: item.desc,
              bank: 'TCB Bank'
          });
      } else {
          // If not a job, check custom receipts (for TCB mixed items)
          const receiptIndex = customReceipts.findIndex(r => r.id === item.id);
          if (receiptIndex !== -1) {
              setCustomReceipts(prev => prev.map(r => r.id === item.id ? { ...r, ...item } : r));
          }
      }
  };
  const handleBankTCBDelete = (id: string) => {
      const targetId = String(id).trim();
      const job = jobs.find(j => String(j.id).trim() === targetId);
      if (job) {
          if (job.jobCode.startsWith('TCB-')) {
              handleDeleteJob(targetId);
          } else {
              handleEditJob({ ...job, bank: '' });
          }
      } else {
          // If not a job, delete from custom receipts
          handleDeleteCustomReceipt(targetId);
      }
  };

  const handleBankMBAdd = (item: any) => {
      let desc = item.desc || '';
      // Automatically append (LH MB) if missing to ensure it matches the filter
      if (!desc.includes('(LH MB)')) {
          desc = `${desc} (LH MB)`.trim();
      }
      const newReceipt = {
          id: item.id,
          date: item.date,
          amount: item.amount,
          invoice: item.invoice,
          desc: desc,
          docNo: '', 
          type: 'other'
      };
      setCustomReceipts(prev => [...prev, newReceipt]);
  };
  const handleBankMBEdit = (item: any) => {
      setCustomReceipts(prev => prev.map(r => String(r.id).trim() === String(item.id).trim() ? { ...r, ...item } : r));
  };
  const handleBankMBDelete = (id: string) => {
      handleDeleteCustomReceipt(id);
  };

  // --- DATA SYNC FUNCTIONS ---
  const handleUpdateCustomer = (updatedCustomer: Customer) => {
      setCustomers(prev => prev.map(c => c.id === updatedCustomer.id ? updatedCustomer : c));
      
      setJobs(prevJobs => prevJobs.map(job => {
          if (job.customerId === updatedCustomer.id) {
              setModifiedJobIds(prev => new Set(prev).add(job.id));
              return { ...job, customerName: updatedCustomer.name };
          }
          return job;
      }));
  };

  const handleUpdateLine = (updatedLine: ShippingLine) => {
      setLines(prev => prev.map(l => l.id === updatedLine.id ? updatedLine : l));
  };

  // --- API FUNCTIONS ---

  const sendPendingToServer = async (directPayload?: any) => {
    if (!currentUser || !currentUser.username) {
        alert("Lỗi: Không tìm thấy thông tin người dùng. Vui lòng đăng nhập lại.", "Lỗi");
        return;
    }
    
    let payload = directPayload;

    if (!payload) {
        const jobsToSend = jobs.filter(j => modifiedJobIds.has(j.id));
        const paymentsToSend = paymentRequests.filter(p => modifiedPaymentIds.has(p.id));

        const hasChanges = jobsToSend.length > 0 || paymentsToSend.length > 0;
        
        if (!hasChanges) {
            alert("Không có thay đổi nào mới (Job hoặc Thanh toán) để gửi đi.", "Thông báo");
            return;
        }

        payload = {
            user: currentUser.username, 
            timestamp: new Date().toISOString(),
            jobs: jobsToSend, 
            paymentRequests: paymentsToSend,
            customers: [...customers],
            lines: [...lines],
            customReceipts: [...customReceipts],
            salaries: [...salaries], 
            investments: [...investments],
            settlements: [...settlements],
            tasks: [...tasks],
            disbursements: [...disbursements],
            yearlyConfigs: [...yearlyConfigs],
            lockedIds: Array.from(lockedIds) 
        };
    }
    
    if (!isServerAvailable) {
        alert("Không thể kết nối với máy chủ (Chế độ Offline). Vui lòng thử lại sau.", "Thông báo");
        return;
    }

    try {
      const controller = new AbortController();
      const timeoutId = setTimeout(() => controller.abort(), 10000); 

      const response = await fetch(`${BACKEND_URL}/pending`, {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify(payload),
        signal: controller.signal
      });
      clearTimeout(timeoutId);

      if (response.ok) {
          if (!directPayload) {
              const msgParts = [];
              if (payload.jobs?.length > 0) msgParts.push(`${payload.jobs.length} Job`);
              if (payload.paymentRequests?.length > 0) msgParts.push(`${payload.paymentRequests.length} Thanh toán`);
              
              alert(`Đã gửi thành công: ${msgParts.join(', ')}!`, "Thành công");
              
              setModifiedJobIds(new Set());
              setModifiedPaymentIds(new Set());
          } 
      } else {
          throw new Error(`Server returned ${response.status}`);
      }

    } catch (err) {
      console.error("Gửi pending thất bại:", err);
      if (!directPayload) {
          alert("Gửi thất bại: Có lỗi khi kết nối đến máy chủ.", "Lỗi");
      }
    }
  };

  // --- FORCE BACKUP TO CONFIRM MISMATCH ---
  const handleConfirmMismatch = async () => {
      // Force sync current data to server to resolve mismatch
      await autoBackup();
      setDataMismatchWarning(false);
      alert("Đã xác nhận dữ liệu hiện tại là chính xác!", "Thành công");
  };

  const handleToggleLock = (docNo: string | string[]) => {
      const newSet = new Set(lockedIds);
      
      if (Array.isArray(docNo)) {
          docNo.forEach(id => newSet.add(id));
      } else {
          if (newSet.has(docNo)) newSet.delete(docNo);
          else newSet.add(docNo);
      }
      
      setLockedIds(newSet);
  };

  const handleRejectRequest = async (requestId: string) => {
      setPendingRequests(prev => prev.filter(r => r.id !== requestId));
      setLocalDeletedIds(prev => new Set(prev).add(requestId));

      if (!isServerAvailable) return;
      
      try {
          const encodedId = encodeURIComponent(requestId);
          await fetch(`${BACKEND_URL}/pending/${encodedId}`, { 
              method: 'DELETE',
              headers: { 'Content-Type': 'application/json' }
          });
      } catch (e) {
          console.warn(`Background delete for ${requestId} failed.`);
      }
  };

  const handleApproveRequest = async (requestId: string, incomingData: any) => {
      const mergeArrays = (current: any[], incoming: any[]) => {
          if (!incoming) return current;
          const map = new Map(current.map(i => [i.id, i]));
          incoming.forEach(i => map.set(i.id, i));
          return Array.from(map.values());
      };

      const incJobs = Array.isArray(incomingData.jobs) ? incomingData.jobs : (incomingData.data?.jobs || incomingData.payload?.jobs || []);
      const incPayments = Array.isArray(incomingData.paymentRequests) ? incomingData.paymentRequests : (incomingData.data?.paymentRequests || incomingData.payload?.paymentRequests || []);
      const incCustomers = Array.isArray(incomingData.customers) ? incomingData.customers : (incomingData.data?.customers || incomingData.payload?.customers || []);
      const incLines = Array.isArray(incomingData.lines) ? incomingData.lines : (incomingData.data?.lines || incomingData.payload?.lines || []);
      const incReceipts = Array.isArray(incomingData.customReceipts) ? incomingData.customReceipts : (incomingData.data?.customReceipts || incomingData.payload?.customReceipts || []);
      const incSalaries = Array.isArray(incomingData.salaries) ? incomingData.salaries : (incomingData.data?.salaries || incomingData.payload?.salaries || []);
      const incInvestments = Array.isArray(incomingData.investments) ? incomingData.investments : (incomingData.data?.investments || incomingData.payload?.investments || []);
      const incSettlements = Array.isArray(incomingData.settlements) ? incomingData.settlements : (incomingData.data?.settlements || incomingData.payload?.settlements || []);
      const incTasks = Array.isArray(incomingData.tasks) ? incomingData.tasks : (incomingData.data?.tasks || incomingData.payload?.tasks || []);
      const incDisbursements = Array.isArray(incomingData.disbursements) ? incomingData.disbursements : (incomingData.data?.disbursements || incomingData.payload?.disbursements || []);
      const incConfigs = Array.isArray(incomingData.yearlyConfigs) ? incomingData.yearlyConfigs : (incomingData.data?.yearlyConfigs || incomingData.payload?.yearlyConfigs || []);

      setJobs(prev => sanitizeData(mergeArrays(prev, incJobs)));
      setPaymentRequests(prev => mergeArrays(prev, incPayments));
      setCustomers(prev => mergeArrays(prev, incCustomers));
      setLines(prev => mergeArrays(prev, incLines));
      setCustomReceipts(prev => mergeArrays(prev, incReceipts));
      setSalaries(prev => mergeArrays(prev, incSalaries));
      if (incInvestments.length > 0) setInvestments(prev => mergeArrays(prev, incInvestments));
      if (incSettlements.length > 0) setSettlements(prev => mergeArrays(prev, incSettlements));
      if (incTasks.length > 0) {
          setTasks(prev => {
              const merged = mergeArrays(prev, incTasks);
              safeStorageSet('kb_tasks', JSON.stringify(merged));
              return merged;
          });
      }
      if (incDisbursements.length > 0) {
          setDisbursements(prev => {
              const merged = mergeArrays(prev, incDisbursements);
              safeStorageSet('kb_disbursements', JSON.stringify(merged));
              return merged;
          });
      }
      setYearlyConfigs(prev => {
          const newConfigs = [...prev];
          incConfigs.forEach((c: YearlyConfig) => {
              const idx = newConfigs.findIndex(x => x.year === c.year);
              if (idx >= 0) newConfigs[idx] = c;
              else newConfigs.push(c);
          });
          return newConfigs;
      });

      await handleRejectRequest(requestId);
  };

  const fetchPendingRequests = async () => {
    if (!currentUser || currentUser.role !== "Admin" || !isServerAvailable) return;
    try {
        const res = await fetch(`${BACKEND_URL}/pending`);
        if (res.ok) {
            const data = await res.json();
            const validData = (Array.isArray(data) ? data : []).filter(item => item && typeof item === 'object' && item.id);
            
            const serverIdSet = new Set(validData.map(d => d.id));
            setLocalDeletedIds(prev => {
                const next = new Set(prev);
                let changed = false;
                prev.forEach(id => {
                    if (!serverIdSet.has(id)) {
                        next.delete(id);
                        changed = true;
                    }
                });
                return changed ? next : prev;
            });

            // Filter out items already processed/deleted locally
            const activeRequests = validData.filter(item => !localDeletedIds.has(item.id));
            
            const manualReviewRequests: any[] = [];

            // AUTO APPROVE HANDLING
            for (const req of activeRequests) {
                const realData = req.data || req.payload || req;
                if (realData.autoApprove) {
                    // Automatically approve and merge!
                    await handleApproveRequest(req.id, realData);
                } else {
                    manualReviewRequests.push(req);
                }
            }

            setPendingRequests(manualReviewRequests);
        }
    } catch (e) {
        console.warn("Failed to fetch pending requests", e);
    }
  };

  useEffect(() => {
    const fetchServerData = async () => {
      try {
        const controller = new AbortController();
        const timeoutId = setTimeout(() => controller.abort(), 5000); 

        // Fetch BOTH general data and NFC data
        const [dataRes, nfcRes, headerRes] = await Promise.all([
            fetch(`${BACKEND_URL}/data`, { signal: controller.signal }),
            fetch(`${BACKEND_URL}/nfc`, { signal: controller.signal }),
            fetch(`${BACKEND_URL}/header-data`, { signal: controller.signal }).catch(() => null)
        ]);
        
        clearTimeout(timeoutId);

        if (!dataRes.ok) throw new Error("Server response not OK");

        const data = await dataRes.json();
        console.log("SERVER DATA LOADED:", data);

        if (headerRes && headerRes.ok) {
            const headerData = await headerRes.json();
            const currentDataString = JSON.stringify({
              messages: headerData.messages || [],
              notifications: headerData.notifications || [],
              updates: headerData.updates || []
            });
            lastSavedHeaderData.current = currentDataString;

            if (headerData.messages) setHeaderMessages(headerData.messages);
            if (headerData.notifications) setHeaderNotifications(headerData.notifications);
            if (headerData.updates) setHeaderUpdates(headerData.updates);
        }

        if (nfcRes && nfcRes.ok) {
            const nfcData = await nfcRes.json();
            if (Array.isArray(nfcData) && nfcData.length > 0) {
                setNfcProfiles(nfcData);
            }
        }

        if (data.jobs && Array.isArray(data.jobs) && data.jobs.length > 0) setJobs(sanitizeData(data.jobs));
        if (data.paymentRequests && Array.isArray(data.paymentRequests)) setPaymentRequests(data.paymentRequests);
        if (data.customers && Array.isArray(data.customers)) setCustomers(data.customers);
        if (data.lines && Array.isArray(data.lines)) setLines(data.lines);
        
        if (data.lockedIds && Array.isArray(data.lockedIds)) {
            setLockedIds(new Set(data.lockedIds));
        }
        
        if (data.processedRequestIds && Array.isArray(data.processedRequestIds)) {
            setLocalDeletedIds(prev => {
                const next = new Set(prev);
                data.processedRequestIds.forEach((id: string) => next.add(id));
                return next;
            });
        }
        
        if (data.deletedCustomReceiptIds && Array.isArray(data.deletedCustomReceiptIds)) {
            setDeletedCustomReceiptIds(prev => {
                const next = new Set(prev);
                data.deletedCustomReceiptIds.forEach((id: any) => next.add(String(id).trim()));
                return next;
            });
        }

        if (data.customReceipts && Array.isArray(data.customReceipts)) {
            let localSavedDeleted: string[] = [];
            try {
                const s = localStorage.getItem('kb_deleted_custom_receipts');
                if (s) localSavedDeleted = JSON.parse(s).map((x: any) => String(x).trim());
            } catch {}
            const allDeletedIds = new Set<string>([
                ...(data.deletedCustomReceiptIds || []).map((x: any) => String(x).trim()),
                ...Array.from(deletedCustomReceiptIds).map((x: any) => String(x).trim()),
                ...localSavedDeleted
            ]);
            setCustomReceipts(data.customReceipts.filter((r: any) => !allDeletedIds.has(String(r.id).trim())));
        }

        if (data.salaries && Array.isArray(data.salaries)) {
            setSalaries(data.salaries);
        }

        const serverInvestments = parseBackupListFromServer<InvestmentRecord>(
            data.yearlyConfigs,
            INVESTMENTS_CONFIG_YEAR,
            data.investments
        );
        const serverSettlements = parseBackupListFromServer<SettlementRecord>(
            data.yearlyConfigs,
            SETTLEMENTS_CONFIG_YEAR,
            data.settlements
        );
        const serverTasks = parseBackupListFromServer<TaskRecord>(
            data.yearlyConfigs,
            TASKS_CONFIG_YEAR,
            data.tasks
        );
        const serverDisbursements = parseBackupListFromServer<DisbursementRecord>(
            data.yearlyConfigs,
            DISBURSEMENTS_CONFIG_YEAR,
            data.disbursements
        );

        let resolvedInvestments = serverInvestments || [];
        let resolvedSettlements = serverSettlements || [];
        let resolvedTasks: TaskRecord[] | null = serverTasks;
        let resolvedDisbursements: DisbursementRecord[] | null = serverDisbursements;
        let migratedLocalToBackup = false;

        // One-time migration if user had unsynced local records before backup sync was enabled
        try {
            if (serverInvestments === null) {
                const legacyInvRaw = localStorage.getItem('kb_investments');
                if (legacyInvRaw) {
                    const parsed = JSON.parse(legacyInvRaw);
                    if (Array.isArray(parsed) && parsed.length > 0) {
                        resolvedInvestments = parsed;
                        migratedLocalToBackup = true;
                    }
                }
            }
            localStorage.removeItem('kb_investments');
        } catch {}

        try {
            if (serverSettlements === null) {
                const legacyStlRaw = localStorage.getItem('kb_settlements');
                if (legacyStlRaw) {
                    const parsed = JSON.parse(legacyStlRaw);
                    if (Array.isArray(parsed) && parsed.length > 0) {
                        resolvedSettlements = parsed;
                        migratedLocalToBackup = true;
                    }
                }
            }
            localStorage.removeItem('kb_settlements');
        } catch {}

        if (resolvedTasks !== null) {
            setTasks(resolvedTasks);
            safeStorageSet('kb_tasks', JSON.stringify(resolvedTasks));
        }

        if (resolvedDisbursements !== null) {
            setDisbursements(resolvedDisbursements);
            safeStorageSet('kb_disbursements', JSON.stringify(resolvedDisbursements));
        }

        setInvestments(resolvedInvestments);
        setSettlements(resolvedSettlements);

        if (data.yearlyConfigs && Array.isArray(data.yearlyConfigs)) {
            let nextConfigs: YearlyConfig[] = data.yearlyConfigs;
            if (migratedLocalToBackup) {
                nextConfigs = upsertSentinelConfig(nextConfigs, INVESTMENTS_CONFIG_YEAR, resolvedInvestments);
                nextConfigs = upsertSentinelConfig(nextConfigs, SETTLEMENTS_CONFIG_YEAR, resolvedSettlements);
            }
            setYearlyConfigs(nextConfigs);
            const popupConfig = nextConfigs.find((c: any) => c.year === 9999);
            if (popupConfig && popupConfig.note !== undefined) {
                setSystemPopupContent(popupConfig.note);
            }
        } else if (migratedLocalToBackup) {
            setYearlyConfigs(prev => {
                let next = upsertSentinelConfig(prev, INVESTMENTS_CONFIG_YEAR, resolvedInvestments);
                next = upsertSentinelConfig(next, SETTLEMENTS_CONFIG_YEAR, resolvedSettlements);
                return next;
            });
        }

        setIsInitialSyncDone(true);
        setIsServerAvailable(true);

      } catch (err) {
        console.warn("Server unavailable (Offline Mode): Using local data.");
        setIsServerAvailable(false);
        // Even if server is down, we consider initial "sync" attempt done to allow local usage
        setIsInitialSyncDone(true); 
      }
    };

    fetchServerData();
  }, []);

  useEffect(() => {
    try {
      const savedUserStr = safeStorageGet('kb_user') || safeStorageGet('kb_user', true);
      if (savedUserStr) {
        const user = JSON.parse(savedUserStr);
        if (user && typeof user === 'object' && user.username) {
          const defaultUser = DEFAULT_USERS.find(u => u.username === user.username);
          if (defaultUser) {
              user.role = defaultUser.role; // sync role
          }
          setIsAuthenticated(true);
          setCurrentUser(user);
          
          if (user.role === 'Docs') {
              setCurrentPage('payment');
          } else if (user.role === 'Cus') {
              setCurrentPage('lookup');
          }
        }
      }
    } catch {
      safeStorageRemove('kb_user');
      safeStorageRemove('kb_user', true);
    }
  }, []);

  useEffect(() => {
    if (!isAuthenticated || !currentUser) return;
    if (typeof BroadcastChannel === 'undefined') return;
    let channel: BroadcastChannel | null = null;
    try {
      channel = new BroadcastChannel(AUTH_CHANNEL_NAME);
      channel.onmessage = (event) => {
        if (event.data?.type === 'LOGIN_SUCCESS' && event.data?.username === currentUser.username) {
          handleLogout(true);
        }
      };
    } catch (err) {
      console.warn('BroadcastChannel unavailable:', err);
    }

    return () => {
      try { channel?.close(); } catch {}
    };
  }, [isAuthenticated, currentUser]);

  // Register real-time cross-machine heartbeat & cleanup on tab close
  useEffect(() => {
    if (!currentUser || !currentUser.username) return;
    registerUserHeartbeat(currentUser);

    const interval = setInterval(() => {
      registerUserHeartbeat(currentUser);
    }, 15000);

    const handleBeforeUnload = () => {
      removeUserHeartbeat(currentUser.username);
    };
    window.addEventListener('beforeunload', handleBeforeUnload);

    return () => {
      clearInterval(interval);
      window.removeEventListener('beforeunload', handleBeforeUnload);
    };
  }, [currentUser]);

  useEffect(() => {
    if (isAuthenticated && systemPopupContent && !hasShownPopup) {
      setShowSystemPopup(true);
      setHasShownPopup(true);
    }
  }, [isAuthenticated, systemPopupContent, hasShownPopup]);

  const handleLogin = (username: string, pass: string, remember: boolean) => {
    setLoginError('');
    const user = users.find(u => u.username === username && u.pass === pass);

    if (user) {
      const userData = user;
      setIsAuthenticated(true);
      setCurrentUser(userData);
      setSessionError('');
      
      safeStorageSet('kb_user', JSON.stringify(userData), !remember);
      
      if (remember) safeStorageRemove('kb_user', true);
      else safeStorageRemove('kb_user');

      if (user.role === 'Docs') {
          setCurrentPage('payment');
      } else if (user.role === 'Cus') {
          setCurrentPage('lookup');
      } else {
          setCurrentPage('entry');
      }
    } else {
      setLoginError("Thông tin đăng nhập không đúng");
    }
  };

  const handleLogout = useCallback((forced = false) => {
    if (currentUser?.username) {
      removeUserHeartbeat(currentUser.username);
    }
    setIsAuthenticated(false);
    setCurrentUser(null);
    safeStorageRemove('kb_user', true);
    safeStorageRemove('kb_user');
    
    setSessionError(forced ? "Tài khoản đã được đăng nhập nơi khác." : "");
  }, [currentUser]);

  const isCusPaymentAccount = (user: UserAccount | null | undefined) =>
    Boolean(user && user.role === 'Cus' && (user.username || '').trim().toLowerCase() === 'cushcmlh');

  // --- GENERAL AUTO BACKUP ---
  const autoBackup = async () => {
    // Allow Admin (full), Docs (paymentRequests only), and CushcmLH (paymentRequests only). Other Cus accounts cannot save.
    const canSyncPaymentOnly = currentUser?.role === 'Docs' || isCusPaymentAccount(currentUser);
    if (!currentUser || (currentUser.role !== 'Admin' && !canSyncPaymentOnly)) return;
    if (!isServerAvailable || !isInitialSyncDone) return; 

    try {
      const data: any = {
        role: currentUser.role === 'Admin' ? 'Admin' : 'Docs', // VITAL: Pass 'Docs' for payment-only sync so remote server only merges paymentRequests
        username: currentUser.username,
        timestamp: new Date().toISOString(),
        version: "2.4",
      };

      // Only include specific fields based on role
      if (currentUser.role === 'Admin') {
          data.jobs = jobs;
          data.customers = customers;
          data.lines = lines;
          data.lockedIds = Array.from(lockedIds);
          data.processedRequestIds = Array.from(localDeletedIds);
          data.deletedJobIds = Array.from(deletedJobIds);
          data.deletedPaymentIds = Array.from(deletedPaymentIds);
          data.customReceipts = customReceipts;
          data.deletedCustomReceiptIds = Array.from(deletedCustomReceiptIds);
          data.salaries = salaries;
          data.investments = investments;
          data.settlements = settlements;
          data.tasks = tasks;
          data.disbursements = disbursements;
          let syncedYearlyConfigs = upsertSentinelConfig(yearlyConfigs, INVESTMENTS_CONFIG_YEAR, investments);
          syncedYearlyConfigs = upsertSentinelConfig(syncedYearlyConfigs, SETTLEMENTS_CONFIG_YEAR, settlements);
          syncedYearlyConfigs = upsertSentinelConfig(syncedYearlyConfigs, TASKS_CONFIG_YEAR, tasks);
          syncedYearlyConfigs = upsertSentinelConfig(syncedYearlyConfigs, DISBURSEMENTS_CONFIG_YEAR, disbursements);
          data.yearlyConfigs = syncedYearlyConfigs;
          data.paymentRequests = paymentRequests;
      } else if (canSyncPaymentOnly) {
          // Docs & CushcmLH only update paymentRequests
          data.paymentRequests = paymentRequests;
      }

      const controller = new AbortController();
      const timeoutId = setTimeout(() => controller.abort(), 5000);

      const res = await fetch(`${BACKEND_URL}/data/save`, {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify(data),
        signal: controller.signal
      });
      clearTimeout(timeoutId);
      
      const responseData = await res.json();
      
      // CRITICAL FIX: If server says we are stale (e.g. attempting to save deleted item), RELOAD.
      if (responseData.requireReload) {
          console.warn("⚠️ Data conflict detected (Stale/Deleted data). Forcing reload from server...");
          // Wait slightly to let server finish current writes, then fetch
          setTimeout(() => {
              // Re-fetch logic (copying fetchServerData logic here or calling it if extracted)
              // Since fetchServerData is defined inside useEffect, we trigger a page reload or state reset
              window.location.reload(); 
          }, 1000);
      } else {
          console.log("AUTO BACKUP SUCCESS");
          // Clear deleted IDs once server has processed them
          if (deletedJobIds.size > 0) setDeletedJobIds(new Set());
          if (deletedPaymentIds.size > 0) setDeletedPaymentIds(new Set());
      }

    } catch (err) {
      console.warn("AUTO BACKUP FAILED (Offline Mode)", err);
    }
  };

  // --- NFC AUTO BACKUP ---
  useEffect(() => {
      if (!isServerAvailable || nfcProfiles.length === 0 || currentUser?.role !== 'Admin') return;
      
      // Debounce NFC save
      const timeoutId = setTimeout(() => {
          fetch(`${BACKEND_URL}/nfc/save`, {
              method: "POST",
              headers: { "Content-Type": "application/json" },
              body: JSON.stringify(nfcProfiles)
          }).catch(e => console.warn("NFC Backup failed", e));
      }, 1000); 

      return () => clearTimeout(timeoutId);
  }, [nfcProfiles, isServerAvailable]);

  useEffect(() => { 
    const canAutoBackup = currentUser && (currentUser.role === 'Admin' || currentUser.role === 'Docs' || isCusPaymentAccount(currentUser));
    if (!isServerAvailable || !canAutoBackup) return;
    
    const delay = currentUser?.role === 'Admin' ? 0 : 500;
    const timeoutId = setTimeout(() => {
        autoBackup();
    }, delay); 

    return () => clearTimeout(timeoutId);
  }, [jobs, paymentRequests, customers, lines, lockedIds, customReceipts, deletedCustomReceiptIds, localDeletedIds, salaries, investments, settlements, tasks, disbursements, yearlyConfigs, systemPopupContent, isServerAvailable, currentUser]);

  // Guard for role Cus (CSKH): strictly confined to Tra cứu, Debit note, Tool AI (+ Thanh toán for CushcmLH)
  useEffect(() => {
    if (currentUser?.role === 'Cus') {
      const allowedPages = isCusPaymentAccount(currentUser)
        ? ['lookup', 'payment', 'debit-note', 'tool-ai']
        : ['lookup', 'debit-note', 'tool-ai'];
      if (!allowedPages.includes(currentPage)) {
        setCurrentPage('lookup');
      }
    }
  }, [currentUser, currentPage]);

  useEffect(() => { safeStorageSet("logistics_jobs_v2", JSON.stringify(jobs)); }, [jobs]);
  useEffect(() => { safeStorageSet("payment_requests_v1", JSON.stringify(paymentRequests)); }, [paymentRequests]);
  useEffect(() => { safeStorageSet("logistics_customers_v1", JSON.stringify(customers)); }, [customers]);
  useEffect(() => { safeStorageSet("logistics_lines_v1", JSON.stringify(lines)); }, [lines]);
  useEffect(() => { safeStorageSet("logistics_users_v1", JSON.stringify(users)); }, [users]);
  useEffect(() => { safeStorageSet('amis_custom_receipts', JSON.stringify(customReceipts)); }, [customReceipts]);
  useEffect(() => { safeStorageSet('kb_salaries', JSON.stringify(salaries)); }, [salaries]);
  useEffect(() => { safeStorageSet('kb_nfc_profiles', JSON.stringify(nfcProfiles)); }, [nfcProfiles]);
  useEffect(() => {
    const localOnlyConfigs = yearlyConfigs.filter(
      (c) => c.year !== INVESTMENTS_CONFIG_YEAR && c.year !== SETTLEMENTS_CONFIG_YEAR && c.year !== TASKS_CONFIG_YEAR && c.year !== DISBURSEMENTS_CONFIG_YEAR
    );
    safeStorageSet('kb_yearly_configs', JSON.stringify(localOnlyConfigs));
  }, [yearlyConfigs]);

  // FAST REALTIME PAYMENT SYNC:
  // Fetches latest payment requests from server (checking lightweight endpoint first)
  // and updates local state without triggering redundant re-renders or feedback loops.
  const fetchLatestPaymentRequests = useCallback(async () => {
    if (!isServerAvailable) return;
    try {
      // 1. Try lightweight endpoint first
      let res = await fetch(`${BACKEND_URL}/payment-requests`).catch(() => null);
      if (!res || !res.ok) {
        res = await fetch(`${BACKEND_URL}/api/payment-requests`).catch(() => null);
      }
      if (res && res.ok) {
        const json = await res.json();
        const incoming = json.paymentRequests;
        if (Array.isArray(incoming)) {
          setPaymentRequests(prev => {
            if (JSON.stringify(prev) === JSON.stringify(incoming)) return prev;
            console.log("⚡ Real-time paymentRequests updated:", incoming.length);
            return incoming;
          });
          return;
        }
      }

      // 2. Fallback to /data
      let dataRes = await fetch(`${BACKEND_URL}/data`).catch(() => null);
      if (!dataRes || !dataRes.ok) {
        dataRes = await fetch(`${BACKEND_URL}/api/data`).catch(() => null);
      }
      if (dataRes && dataRes.ok) {
        const serverData = await dataRes.json();
        if (Array.isArray(serverData.paymentRequests)) {
          setPaymentRequests(prev => {
            if (JSON.stringify(prev) === JSON.stringify(serverData.paymentRequests)) return prev;
            console.log("⚡ Real-time paymentRequests updated via /data:", serverData.paymentRequests.length);
            return serverData.paymentRequests;
          });
        }
      }
    } catch (err) {
      console.warn("fetchLatestPaymentRequests error", err);
    }
  }, [isServerAvailable]);

  // AUTO POLLING & VISIBILITY:
  // Ensures Admin sees payment requests created by Docs in real-time even if SSE is temporarily reconnecting
  useEffect(() => {
      if (!isServerAvailable || !currentUser) return;

      if (currentUser.role === 'Admin') {
          fetchPendingRequests();
      }

      // Poll interval: 3 seconds if on payment page, 10 seconds everywhere else for Admin
      const pollTime = currentPage === 'payment' ? 3000 : (currentUser.role === 'Admin' ? 10000 : 30000);
      const interval = setInterval(() => {
          fetchLatestPaymentRequests();
          if (currentUser.role === 'Admin') {
              fetchPendingRequests();
          }
      }, pollTime);

      // Instant refresh on tab/window visibility return (e.g. switching back to this tab)
      const handleVisibilityChange = () => {
          if (document.visibilityState === 'visible') {
              fetchLatestPaymentRequests();
              if (currentUser.role === 'Admin') fetchPendingRequests();
          }
      };
      document.addEventListener('visibilitychange', handleVisibilityChange);

      return () => {
          clearInterval(interval);
          document.removeEventListener('visibilitychange', handleVisibilityChange);
      };
  }, [currentUser, isServerAvailable, currentPage, fetchLatestPaymentRequests]); 

  // --- REALTIME SSE LISTENER ---
  useEffect(() => {
    if (!isServerAvailable || !isAuthenticated) return;

    let eventSource: EventSource | null = null;
    let reconnectTimeout: NodeJS.Timeout | null = null;
    let isDisposed = false;

    const setupSSE = () => {
      if (isDisposed) return;
      if (eventSource) {
        try { eventSource.close(); } catch {}
      }

      eventSource = new EventSource(`${BACKEND_URL}/events`);

      eventSource.onopen = () => {
        console.log("🟢 SSE Connected successfully");
      };

      // Dedicated instant event for payment requests created/updated
      eventSource.addEventListener('payment-updated', (event: any) => {
        try {
          const data = JSON.parse(event.data);
          if (Array.isArray(data.paymentRequests)) {
            console.log("⚡ Realtime payment-updated received:", data.paymentRequests.length);
            setPaymentRequests(prev => {
              if (JSON.stringify(prev) === JSON.stringify(data.paymentRequests)) return prev;
              return data.paymentRequests;
            });
          }
        } catch (err) {
          console.warn("Failed to parse payment-updated event", err);
        }
      });

      // Realtime event for active user presence across different computers
      eventSource.addEventListener('presence-updated', (event: any) => {
        try {
          const data = JSON.parse(event.data);
          if (Array.isArray(data.onlineUsers)) {
            window.dispatchEvent(new CustomEvent('kb_online_users_updated', { detail: data.onlineUsers }));
          }
        } catch (err) {
          console.warn("Failed to parse presence-updated event", err);
        }
      });

      eventSource.addEventListener('data-updated', (event: any) => {
        try {
          const data = JSON.parse(event.data);
          console.log("Realtime Update Received:", data);
          
          if (currentUser?.role === 'Admin') {
            fetchPendingRequests();
          }

          // Immediately update payment requests
          fetchLatestPaymentRequests();
          
          const isDifferentUser = !data.source || String(data.source).toLowerCase() !== String(currentUser?.role || '').toLowerCase();
          if ((data.type === 'FULL_SYNC' || data.type === 'DOCS_SYNC') && isDifferentUser) {
              fetch(`${BACKEND_URL}/data`)
                .then(res => res.json())
                .then(serverData => {
                    if (data.type === 'FULL_SYNC') {
                        if (serverData.jobs) setJobs(sanitizeData(serverData.jobs));
                        if (serverData.customers) setCustomers(serverData.customers);
                        if (serverData.lines) setLines(serverData.lines);
                        if (serverData.customReceipts) {
                            let localSavedDeleted: string[] = [];
                            try {
                                const s = localStorage.getItem('kb_deleted_custom_receipts');
                                if (s) localSavedDeleted = JSON.parse(s).map((x: any) => String(x).trim());
                            } catch {}
                            const allDeletedIds = new Set<string>([
                                ...(serverData.deletedCustomReceiptIds || []).map((x: any) => String(x).trim()),
                                ...Array.from(deletedCustomReceiptIds).map((x: any) => String(x).trim()),
                                ...localSavedDeleted
                            ]);
                            setCustomReceipts(serverData.customReceipts.filter((r: any) => !allDeletedIds.has(String(r.id).trim())));
                        }
                        if (serverData.salaries) setSalaries(serverData.salaries);
                        const syncedInvestments = parseBackupListFromServer<InvestmentRecord>(
                            serverData.yearlyConfigs,
                            INVESTMENTS_CONFIG_YEAR,
                            serverData.investments
                        );
                        if (syncedInvestments !== null) setInvestments(syncedInvestments);
                        const syncedSettlements = parseBackupListFromServer<SettlementRecord>(
                            serverData.yearlyConfigs,
                            SETTLEMENTS_CONFIG_YEAR,
                            serverData.settlements
                        );
                        if (syncedSettlements !== null) setSettlements(syncedSettlements);
                        const syncedTasks = parseBackupListFromServer<TaskRecord>(
                            serverData.yearlyConfigs,
                            TASKS_CONFIG_YEAR,
                            serverData.tasks
                        );
                        if (syncedTasks !== null) {
                            setTasks(syncedTasks);
                            safeStorageSet('kb_tasks', JSON.stringify(syncedTasks));
                        }
                        const syncedDisbursements = parseBackupListFromServer<DisbursementRecord>(
                            serverData.yearlyConfigs,
                            DISBURSEMENTS_CONFIG_YEAR,
                            serverData.disbursements
                        );
                        if (syncedDisbursements !== null) {
                            setDisbursements(syncedDisbursements);
                            safeStorageSet('kb_disbursements', JSON.stringify(syncedDisbursements));
                        }
                        if (serverData.yearlyConfigs) {
                            setYearlyConfigs(serverData.yearlyConfigs);
                            const popupConfig = serverData.yearlyConfigs.find((c: any) => c.year === 9999);
                            if (popupConfig && popupConfig.note !== undefined) {
                                setSystemPopupContent(popupConfig.note);
                            }
                        }
                    }
                    
                    if (serverData.paymentRequests) {
                      setPaymentRequests(prev => {
                        if (JSON.stringify(prev) === JSON.stringify(serverData.paymentRequests)) return prev;
                        return serverData.paymentRequests;
                      });
                    }
                })
                .catch(err => console.warn("Failed to re-fetch after sync", err));
          }
        } catch (e) {
          console.warn("Failed to handle data-updated event", e);
        }
      });

      eventSource.addEventListener('header-updated', (event: any) => {
        fetch(`${BACKEND_URL}/header-data`)
          .then(res => res.json())
          .then(headerData => {
              const currentDataString = JSON.stringify({
                messages: headerData.messages || [],
                notifications: headerData.notifications || [],
                updates: headerData.updates || []
              });
              lastSavedHeaderData.current = currentDataString;

              if (headerData.messages) setHeaderMessages(headerData.messages);
              if (headerData.notifications) setHeaderNotifications(headerData.notifications);
              if (headerData.updates) setHeaderUpdates(headerData.updates);
          })
          .catch(err => console.warn("Failed to re-fetch header data", err));
      });

      eventSource.addEventListener('lock', (event: any) => {
        // Handle remote lock
      });

      eventSource.addEventListener('unlock', (event: any) => {
        // Handle remote unlock
      });

      eventSource.onerror = (err) => {
        console.warn("⚠️ SSE Connection interrupted. Auto-reconnecting in 3s...", err);
        try { eventSource?.close(); } catch {}
        if (!isDisposed && !reconnectTimeout) {
          reconnectTimeout = setTimeout(() => {
            reconnectTimeout = null;
            setupSSE();
          }, 3000);
        }
      };
    };

    setupSSE();

    return () => {
      isDisposed = true;
      if (reconnectTimeout) clearTimeout(reconnectTimeout);
      try { eventSource?.close(); } catch {}
    };
  }, [isAuthenticated, isServerAvailable, currentUser, fetchLatestPaymentRequests]);

  if (!isAuthenticated)
    return <LoginPage onLogin={handleLogin} error={sessionError || loginError} />;

  const handleNavigatePage = (page: any) => {
    if (currentUser?.role === 'Cus') {
      const allowedPages = isCusPaymentAccount(currentUser)
        ? ['lookup', 'payment', 'debit-note', 'tool-ai']
        : ['lookup', 'debit-note', 'tool-ai'];
      if (!allowedPages.includes(page)) {
        setCurrentPage('lookup');
        return;
      }
    } else if (currentUser?.role === 'Docs') {
      const allowedPages = ['payment', 'lookup'];
      if (!allowedPages.includes(page)) {
        setCurrentPage('payment');
        return;
      }
    }
    setCurrentPage(page);
  };

  return (
    <div className="flex w-full h-[100dvh] overflow-hidden bg-slate-50">
      <input 
          type="file" 
          ref={folderInputRef} 
          onChange={handleAutoUploadFolder} 
          className="hidden" 
          {...({ webkitdirectory: "", directory: "" } as any)} 
      />
      <Sidebar
        currentPage={currentPage}
        onNavigate={handleNavigatePage}
        currentUser={currentUser}
        onLogout={() => handleLogout(false)}
        onSendPending={() => sendPendingToServer()}
        isOpen={isMobileMenuOpen}
        onClose={() => setIsMobileMenuOpen(false)}
      />

      <div className="flex-1 md:ml-[280px] flex flex-col h-full overflow-hidden relative">
        <Header 
          currentUser={currentUser} 
          onLogout={() => handleLogout(false)}
          onMobileMenuToggle={() => setIsMobileMenuOpen(true)}
          onNavigate={handleNavigatePage}
          messages={headerMessages}
          notifications={headerNotifications}
          updates={headerUpdates}
          pendingPayments={paymentRequests.filter(r => r.status === 'pending')}
          onMarkNotificationsRead={markNotificationsAsRead}
          onMarkMessagesRead={markMessagesAsRead}
          onMarkUpdatesRead={markUpdatesAsRead}
          onExport={handleExport}
          onSyncBooking={handleSyncBooking}
          onSyncCvhc={handleSyncCvhc}
          onSyncFileName={handleSyncFileName}
          onAddOtherReceipt={handleAddOtherReceipt}
        />

        {/* AI Auto Upload Progress Overlay */}
        {isAutoUploading && (
          <div className="fixed inset-0 bg-slate-900/40 backdrop-blur-sm z-[100] flex items-center justify-center">
            <div className="bg-white p-6 rounded-2xl shadow-2xl flex flex-col items-center gap-4 max-w-sm w-full mx-4 animate-in zoom-in-95">
              <div className="relative">
                <div className="w-16 h-16 border-4 border-indigo-100 border-t-indigo-600 rounded-full animate-spin"></div>
                <Loader2 className="w-8 h-8 text-indigo-600 absolute inset-0 m-auto animate-pulse" />
              </div>
              <div className="text-center">
                <h3 className="text-lg font-bold text-slate-800 mb-1">Đang đồng bộ CVHC</h3>
                <p className="text-sm text-slate-500">{autoUploadProgress}</p>
              </div>
            </div>
          </div>
        )}

        {/* Server Offline Warning */}
        {!isServerAvailable && (
          <div className="bg-red-600 text-white px-4 py-2 flex items-center justify-between z-50 shadow-lg">
            <div className="flex items-center space-x-2">
              <AlertTriangle className="w-5 h-5 animate-pulse" />
              <span className="font-bold text-sm uppercase tracking-wider">
                CẢNH BÁO: Mất kết nối với Server (Node.js) - Đang chạy chế độ Offline
              </span>
            </div>
            <button 
              onClick={() => window.location.reload()} 
              className="bg-white text-red-600 px-3 py-1 rounded-md text-xs font-bold hover:bg-red-50 transition-colors"
            >
              Thử kết nối lại
            </button>
          </div>
        )}

        <main className="flex-1 p-2 md:p-4 overflow-hidden relative h-full flex flex-col">
          <div className="flex-1 rounded-2xl md:rounded-3xl overflow-hidden relative shadow-inner h-full flex flex-col bg-white/40 backdrop-blur-3xl border border-white/40">
            <div className="absolute inset-0 bg-white/40 backdrop-blur-3xl border border-white/40 rounded-3xl z-0"></div>

          {/* Alert for Data Mismatch - Admin only */}
          {dataMismatchWarning && currentUser?.role === 'Admin' && (
              <div className="absolute top-2 left-2 right-2 z-50 bg-orange-100 border border-orange-200 text-orange-800 px-4 py-3 rounded-xl shadow-lg flex items-center justify-between animate-in slide-in-from-top-2">
                  <div className="flex items-center gap-3">
                      <AlertTriangle className="w-5 h-5 text-orange-600" />
                      <div>
                          <span className="font-bold block">Cảnh báo dữ liệu!</span>
                          <span className="text-xs">Phát hiện dữ liệu không đồng bộ giữa Web và Backup History. Vui lòng vào <strong>Hệ thống</strong> kiểm tra.</span>
                      </div>
                  </div>
                  <button onClick={() => setCurrentPage('system')} className="px-3 py-1 bg-white border border-orange-200 rounded text-xs font-bold hover:bg-orange-50 transition-colors">
                      Kiểm tra ngay
                  </button>
              </div>
          )}

          <div className="relative z-10 h-full overflow-y-auto custom-scrollbar p-2">
            <Suspense
              fallback={
                <div className="w-full h-full flex items-center justify-center py-20">
                  <Loader2 className="w-8 h-8 text-teal-600 animate-spin" />
                </div>
              }
            >

            {currentPage === 'entry' && (
              <JobEntry
                jobs={jobs}
                onAddJob={handleAddJob}
                onEditJob={handleEditJob}
                onDeleteJob={handleDeleteJob}
                customers={customers}
                onAddCustomer={(c) => setCustomers([...customers, c])}
                lines={lines}
                onAddLine={(code) => setLines([...lines, { id: Date.now().toString(), code, name: code, mst: '' }])}
                initialJobId={targetJobId}
                onClearTargetJob={() => setTargetJobId(null)}
                customReceipts={customReceipts}
                onUnlinkCustomReceipt={handleUnlinkCustomReceiptFromJob}
                onDeleteCustomReceipt={handleDeleteCustomReceipt}
              />
            )}

            {currentPage === 'reports' && (
              <Reports 
                jobs={jobs} 
                salaries={salaries}
                onUpdateJob={handleEditJob}
                customers={customers}
                lines={lines}
                onAddCustomer={(c) => setCustomers([...customers, c])}
                onAddLine={(code) => setLines([...lines, { id: Date.now().toString(), code, name: code, mst: '' }])}
              />
            )}

            {currentPage === 'debt' && (
              <DebtManagement 
                jobs={jobs} 
                customers={customers} 
                onEditJob={handleEditJob}
                onViewJob={(jobId) => {
                  setTargetJobId(jobId);
                  setCurrentPage('entry');
                }}
              />
            )}
            
            {currentPage === 'booking' && (
                <BookingList 
                    jobs={jobs} 
                    onEditJob={handleEditJob} 
                    initialBookingId={targetBookingId}
                    onClearTargetBooking={() => setTargetBookingId(null)}
                    customers={customers}
                    lines={lines}
                    onAddLine={(code) => setLines([...lines, { id: Date.now().toString(), code, name: code, mst: '' }])}
                    onAddCustomer={(c) => setCustomers([...customers, c])}
                    customReceipts={customReceipts}
                />
            )}
            
            {currentPage === 'demurrage' && (
                <DemurrageList 
                    jobs={jobs} 
                    onEditJob={handleEditJob}
                />
            )}
            
            {/* AMIS EXPORT PAGES WITH SYNCED LOCKS & CUSTOM RECEIPTS */}
            {currentPage === 'amis-thu' && (
                <AmisExport 
                    jobs={jobs} 
                    customers={customers} 
                    lines={lines} // Pass lines
                    mode="thu" 
                    onUpdateJob={handleEditJob} 
                    lockedIds={lockedIds} 
                    onToggleLock={handleToggleLock} 
                    customReceipts={customReceipts}
                    onUpdateCustomReceipts={setCustomReceipts} onDeleteCustomReceipt={handleDeleteCustomReceipt}
                    onAddCustomer={(c) => setCustomers(prev => [...prev, c])}
                />
            )}
            {currentPage === 'amis-chi' && (
                <AmisExport 
                    jobs={jobs} 
                    customers={customers} 
                    lines={lines} // Pass lines
                    mode="chi" 
                    onUpdateJob={handleEditJob} 
                    lockedIds={lockedIds} 
                    onToggleLock={handleToggleLock}
                    customReceipts={customReceipts}
                    onUpdateCustomReceipts={setCustomReceipts} onDeleteCustomReceipt={handleDeleteCustomReceipt}
                    onAddCustomer={(c) => setCustomers(prev => [...prev, c])}
                />
            )}
            {currentPage === 'amis-ban' && (
                <AmisExport 
                    jobs={jobs} 
                    customers={customers} 
                    lines={lines} // Pass lines
                    mode="ban" 
                    onUpdateJob={handleEditJob} 
                    lockedIds={lockedIds} 
                    onToggleLock={handleToggleLock} 
                    customReceipts={customReceipts}
                    onUpdateCustomReceipts={setCustomReceipts} onDeleteCustomReceipt={handleDeleteCustomReceipt}
                    onAddCustomer={(c) => setCustomers(prev => [...prev, c])}
                />
            )}
            {currentPage === 'amis-mua' && (
                <AmisExport 
                    jobs={jobs} 
                    customers={customers} 
                    lines={lines} // Pass lines to enable supplier lookup
                    mode="mua" 
                    onUpdateJob={handleEditJob} 
                    lockedIds={lockedIds} 
                    onToggleLock={handleToggleLock} 
                    customReceipts={customReceipts}
                    onUpdateCustomReceipts={setCustomReceipts} onDeleteCustomReceipt={handleDeleteCustomReceipt}
                    onAddCustomer={(c) => setCustomers(prev => [...prev, c])}
                />
            )}

            {currentPage === 'data-lines' && (
              <DataManagement 
                mode="lines" 
                data={lines} 
                onAdd={(line) => setLines([...lines, line])} 
                onEdit={handleUpdateLine}
                onDelete={(id) => setLines(prev => prev.filter(l => l.id !== id))}
              />
            )}

            {currentPage === 'data-customers' && (
              <DataManagement 
                mode="customers" 
                data={customers} 
                onAdd={(c) => setCustomers([...customers, c])} 
                onEdit={handleUpdateCustomer}
                onDelete={(id) => setCustomers(prev => prev.filter(cust => cust.id !== id))}
              />
            )}

            {currentPage === 'lookup' && (
              <LookupPage jobs={jobs} customReceipts={customReceipts} customers={customers} />
            )}
            
            {currentPage === 'payment' && (
              <PaymentPage 
                lines={lines} 
                requests={paymentRequests}
                onUpdateRequests={handleUpdatePaymentRequests}
                onRefreshRequests={fetchLatestPaymentRequests}
                currentUser={currentUser}
                onSendPending={sendPendingToServer} 
                jobs={jobs} 
                onUpdateJob={handleEditJob}
                onAddJob={handleAddJob}
                customers={customers} 
                onAddCustomer={(c) => setCustomers([...customers, c])}
              />
            )}

            {currentPage === 'cvhc' && (
                <CVHCPage 
                    jobs={jobs} 
                    customers={customers} 
                    onUpdateJob={handleEditJob} 
                    lines={lines}
                    onAddLine={(code) => setLines([...lines, { id: Date.now().toString(), code, name: code, mst: '' }])}
                    onAddCustomer={(c) => setCustomers([...customers, c])}
                    onNavigate={setCurrentPage}
                />
            )}

            {currentPage === 'debit-note' && (
                <AutoDebitNote jobs={jobs} customers={customers} onEditJob={handleEditJob} />
            )}

            {currentPage === 'salary' && (
                <SalaryPage 
                    salaries={salaries}
                    onUpdateSalaries={handleUpdateSalaries}
                />
            )}

            {currentPage === 'investment' && (
                <InvestmentPage 
                    investments={investments}
                    onUpdateInvestments={handleUpdateInvestments}
                />
            )}

            {currentPage === 'settlement' && (
                <SettlementPage 
                    settlements={settlements}
                    onUpdateSettlements={handleUpdateSettlements}
                    employeeSuggestions={users.map(u => u.displayName || u.username)}
                />
            )}

            {currentPage === 'yearly-profit' && (
                <YearlyProfitPage 
                    jobs={jobs} 
                    salaries={salaries} 
                    yearlyConfigs={yearlyConfigs} 
                    onUpdateConfig={handleUpdateYearlyConfig}
                />
            )}

            {currentPage === 'tasks' && (
                <TaskPlannerPage
                    tasks={tasks}
                    onUpdateTasks={handleUpdateTasks}
                    assigneeSuggestions={users.map(u => u.displayName || u.username)}
                    currentUsername={currentUser?.displayName || currentUser?.username || ''}
                />
            )}

            {currentPage === 'disbursement' && (
                <DisbursementPage
                    disbursements={disbursements}
                    onUpdateDisbursements={handleUpdateDisbursements}
                    paymentRequests={paymentRequests}
                />
            )}

            {currentPage === 'tool-ai' && (
              <ToolAI />
            )}

            {currentPage === 'api-keys' && (
              <ApiKeysPage onNavigate={setCurrentPage} />
            )}

            {currentPage === 'nfc' && currentUser && (
              <NFCPage 
                profiles={nfcProfiles}
                currentUser={currentUser}
                onAdd={handleAddNfcProfile}
                onUpdate={handleUpdateNfcProfile}
                onDelete={handleDeleteNfcProfile}
              />
            )}

            {currentPage === 'system' && currentUser?.role === 'Admin' && (
              <SystemPage
                jobs={jobs}
                customers={customers}
                lines={lines}
                users={users}
                currentUser={currentUser}
                onRestore={(d) => {
                  setJobs(sanitizeData(d.jobs));
                  setCustomers(d.customers);
                  setLines(d.lines);
                }}
                onAddUser={(u) => {
                  setUsers(prev => [...prev, u]);
                  if (u.avatar) {
                    setUserAvatar(u.username, u.avatar);
                  }
                }}
                onEditUser={(u, oldName) => {
                  setUsers(prev => prev.map(user => user.username === oldName ? u : user));
                  if (u.avatar) {
                    setUserAvatar(u.username, u.avatar);
                  }
                  if (currentUser && currentUser.username === oldName) {
                    const updated = { ...currentUser, ...u };
                    setCurrentUser(updated);
                    try {
                      if (localStorage.getItem('kb_user')) {
                        localStorage.setItem('kb_user', JSON.stringify(updated));
                      } else if (sessionStorage.getItem('kb_user')) {
                        sessionStorage.setItem('kb_user', JSON.stringify(updated));
                      }
                    } catch {}
                  }
                }}
                onDeleteUser={(name) => setUsers(prev => prev.filter(u => u.username !== name))}
                onUpdateAvatar={handleUpdateUserAvatar}
                pendingRequests={pendingRequests}
                onApproveRequest={handleApproveRequest}
                onRejectRequest={handleRejectRequest}
                onConfirmMismatch={handleConfirmMismatch}
                systemPopupContent={systemPopupContent}
                onUpdateSystemPopup={(content) => {
                    setSystemPopupContent(content);
                    setYearlyConfigs(prev => {
                        const existing = prev.find(c => c.year === 9999);
                        if (existing) {
                            return prev.map(c => c.year === 9999 ? { ...c, note: content } : c);
                        } else {
                            return [...prev, { year: 9999, exchangeRate: 23500, tax: 0, note: content }];
                        }
                    });
                }}
              />
            )}

            {currentPage === 'bank-tcb' && (
                <BankPage 
                    mode="tcb"
                    data={[
                        ...jobs.filter(j => {
                            const bank = (j.bank || '').toUpperCase();
                            return bank.includes('TCB') || bank.includes('TECHCOM');
                        }).map(j => ({
                            id: j.id, 
                            originalId: j.id,
                            date: j.localChargeDate || '',
                            amount: j.localChargeTotal || 0,
                            invoice: j.localChargeInvoice || '',
                            desc: j.amisLcDesc || j.customerName || '',
                            jobMonth: j.month,
                            jobYear: j.year
                        })),
                        ...customReceipts.filter(r => {
                            // Exclude explicit MB receipts
                            if (r.desc && r.desc.includes('(LH MB)')) return false;
                            
                            // Exclude Auto Tool receipts (unless type is 'other')
                            if (r.id.startsWith('auto-rcpt-') && r.type !== 'other') return false;
                            
                            // Exclude Deposit type receipts
                            if (r.type === 'deposit') return false;

                            // NEW: Exclude text-based deposits (often "Thu Khác" from Auto Tool intended for MB)
                            const descUpper = (r.desc || '').toUpperCase();
                            if (descUpper.includes('CƯỢC') || descUpper.includes('DEPOSIT')) return false;

                            return true;
                        }).map(r => ({
                            id: r.id,
                            originalId: r.id,
                            date: r.date,
                            amount: r.amount,
                            invoice: r.invoice || '',
                            desc: r.desc || '',
                            type: 'other'
                        }))
                    ]}
                    onAdd={handleBankTCBAdd}
                    onEdit={handleBankTCBEdit}
                    onDelete={handleBankTCBDelete}
                />
            )}

            {currentPage === 'bank-mb' && (
                <BankPage 
                    mode="mb"
                    data={customReceipts
                        .filter(r => r.desc && r.desc.includes('(LH MB)'))
                        .map(r => ({
                        id: r.id,
                        originalId: r.id,
                        date: r.date,
                        amount: r.amount,
                        invoice: r.invoice || '',
                        desc: r.desc || '',
                        type: 'other'
                    }))}
                    onAdd={handleBankMBAdd}
                    onEdit={handleBankMBEdit}
                    onDelete={handleBankMBDelete}
                />
            )}

            </Suspense>
          </div>
        </div>

        {/* Export Modal */}
        <SyncBookingModal 
          isOpen={isSyncBookingModalOpen}
          onClose={() => setIsSyncBookingModalOpen(false)}
          jobs={jobs}
          paymentRequests={paymentRequests}
          onApply={(updatedJobs) => {
            setJobs(updatedJobs);
            alert("Đã cập nhật dữ liệu Booking thành công!", "Thành công");
          }}
        />

        <ExportModal 
          isOpen={isExportModalOpen}
          onClose={() => setIsExportModalOpen(false)}
          jobs={jobs}
          customers={customers}
        />

        <SyncCvhcChoiceModal 
          isOpen={isSyncCvhcChoiceOpen}
          onClose={() => setIsSyncCvhcChoiceOpen(false)}
          onSelect={(mode) => {
            setSyncCvhcMode(mode);
            setIsSyncCvhcChoiceOpen(false);
            if (folderInputRef.current) {
                folderInputRef.current.value = '';
                folderInputRef.current.click();
            }
          }}
        />

        {isOtherReceiptOpen && (
          <QuickReceiveModal 
            isOpen={isOtherReceiptOpen}
            onClose={() => setIsOtherReceiptOpen(false)}
            onSave={handleSaveOtherReceipt}
            job={otherReceiptJob}
            mode="other"
            customers={customers}
            allJobs={jobs}
            usedDocNos={customReceipts.map(r => r.docNo).filter(Boolean)}
            onAddCustomer={(newCust) => setCustomers(prev => [...prev, newCust])}
          />
        )}

        {showSystemPopup && systemPopupContent && (
          <div className="fixed inset-0 bg-slate-900/50 backdrop-blur-sm flex items-center justify-center p-4 z-[9999]">
            <div className="bg-white rounded-xl shadow-2xl w-full max-w-lg overflow-hidden animate-in fade-in zoom-in-95 duration-200">
              <div className="bg-blue-600 px-4 py-3 flex justify-between items-center text-white">
                <h2 className="font-bold text-base flex items-center"><AlertTriangle className="w-5 h-5 mr-2 text-blue-200" /> THÔNG BÁO TỪ HỆ THỐNG</h2>
                <button onClick={() => setShowSystemPopup(false)} className="text-white hover:text-blue-200 transition-colors p-1 rounded-full hover:bg-blue-700">
                  <X className="w-5 h-5" />
                </button>
              </div>
              <div className="p-6">
                <div className="whitespace-pre-wrap text-slate-700 leading-relaxed font-medium">
                  {systemPopupContent}
                </div>
              </div>
              <div className="bg-slate-50 px-4 py-3 border-t border-slate-200 flex justify-end">
                <button 
                  onClick={() => setShowSystemPopup(false)}
                  className="px-6 py-2 bg-blue-600 text-white rounded-lg hover:bg-blue-700 font-bold transition-colors shadow-sm"
                >
                  Tôi đã hiểu
                </button>
              </div>
            </div>
          </div>
        )}
      </main>
    </div>
  </div>
  );
};

export default App;
