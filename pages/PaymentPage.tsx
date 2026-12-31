
// ============================================================
// PAYMENT PAGE – FULL VERSION (UPDATED PATHS FOR INV & UNC)
// ============================================================

import React, { useState, useRef, useEffect, useMemo } from 'react';
import { createPortal } from 'react-dom';
import ExcelJS from 'exceljs';
import { ShippingLine, PaymentRequest, JobData, BookingExtensionCost, Customer, INITIAL_JOB } from '../types';
import { 
  CreditCard, Upload, Plus, CheckCircle, Trash2, 
  Eye, Download, AlertCircle, X, HardDrive, Loader2, Copy, Send, RefreshCw, Banknote, Anchor, Container, FileInput, Save, Search, Check, FileCheck, FileText, FileSpreadsheet, Pencil,
  Calendar, ChevronLeft, ChevronRight, Filter
} from 'lucide-react';
import axios from 'axios';
import { MONTHS, YEARS, TRANSIT_PORTS } from '../constants';
import { formatDateVN } from '../utils';
import { CustomerModal } from '../components/CustomerModal';
import { useNotification } from '../contexts/NotificationContext';
import { AMIS_EXTENSION_VERSION, downloadAmisExtensionZip } from '../utils/amisExtensionGenerator';

interface PaymentPageProps {
  lines: ShippingLine[];
  requests: PaymentRequest[];
  onUpdateRequests: (reqs: PaymentRequest[]) => void;
  onRefreshRequests?: () => Promise<void> | void;
  currentUser: { username: string, role: string } | null;
  onSendPending?: (payload?: any) => Promise<void>; 
  jobs?: JobData[];
  onUpdateJob?: (job: JobData) => void;
  onAddJob?: (job: JobData) => void; 
  customers?: Customer[];
  onAddCustomer?: (customer: Customer) => void;
}

// BACKEND API (Cloudflare Tunnel)
const BACKEND_URL = "https://api.kimberry.id.vn";

// Internal Interface for Convert Modal State
interface ConvertJobData {
    month: string;
    year: number;
    booking: string;
    line: string;
    consol: string;
    transit: string;
    
    // Dynamic List of Jobs
    jobRows: {
        id: string;
        jobCode: string;
        customerId: string;   // Moved to Row
        customerName: string; // Moved to Row
        cont20: number;
        cont40: number;
        sell: number;
        cost: number;
        amount: number; // NEW FIELD: Amount (Thực thu / Local Charge Total)
        localChargeInvoice: string; // NEW FIELD: Invoice Number
    }[];
}

// --- OPTIMIZED CUSTOMER INPUT COMPONENT ---
const CustomerRowInput = ({ 
    value, 
    customers, 
    onSelect, 
    onChange,
    onAdd
}: { 
    value: string; 
    customers: Customer[]; 
    onSelect: (id: string, name: string) => void;
    onChange: (text: string) => void;
    onAdd?: () => void;
}) => {
    const [showDropdown, setShowDropdown] = useState(false);
    
    // Efficient Filtering: only slice top 50 matches to prevent rendering lag
    const filtered = useMemo(() => {
        if (!showDropdown) return [];
        const lower = (value || '').toLowerCase();
        return customers
            .filter(c => c.name.toLowerCase().includes(lower) || c.code.toLowerCase().includes(lower))
            .slice(0, 50); // LIMIT RESULTS
    }, [value, customers, showDropdown]);

    return (
        <div className="relative flex gap-1">
            <input 
                type="text" 
                value={value}
                onChange={(e) => {
                    onChange(e.target.value);
                    setShowDropdown(true);
                }}
                onFocus={() => setShowDropdown(true)}
                onBlur={() => setTimeout(() => setShowDropdown(false), 200)}
                placeholder="Chọn KH"
                className="w-full p-1.5 border rounded focus:ring-1 focus:ring-orange-500 outline-none text-sm font-medium text-slate-700"
            />
            {onAdd && (
                <button 
                    type="button"
                    onClick={onAdd}
                    className="p-1.5 bg-blue-50 text-blue-600 rounded border border-blue-100 hover:bg-blue-100 transition-colors"
                    title="Thêm khách hàng mới"
                >
                    <Plus className="w-3.5 h-3.5" />
                </button>
            )}
            
            {showDropdown && (
                <ul className="absolute z-50 w-full bg-white border border-slate-200 rounded shadow-xl max-h-60 overflow-y-auto mt-8 left-0">
                    {filtered.length > 0 ? (
                        filtered.map(c => (
                            <li 
                                key={c.id} 
                                onMouseDown={() => {
                                    onSelect(c.id, c.name);
                                    setShowDropdown(false);
                                }}
                                className="px-3 py-2 text-xs cursor-pointer hover:bg-orange-50 border-b border-slate-50 last:border-0"
                            >
                                <div className="font-bold text-orange-700">{c.code}</div>
                                <div className="text-slate-600 truncate">{c.name}</div>
                            </li>
                        ))
                    ) : (
                        <li className="px-3 py-2 text-xs text-slate-400 italic">Không tìm thấy</li>
                    )}
                </ul>
            )}
        </div>
    );
};

export const PaymentPage: React.FC<PaymentPageProps> = ({
  lines,
  requests,
  onUpdateRequests,
  onRefreshRequests,
  currentUser,
  onSendPending,
  jobs,
  onUpdateJob,
  onAddJob,
  customers = [],
  onAddCustomer
}) => {
  const { alert, confirm } = useNotification();

  // ----------------- STATES -----------------
  const [line, setLine] = useState("");
  const [pod, setPod] = useState<'HCM' | 'HPH'>("HCM");
  const [booking, setBooking] = useState("");
  const [previewFile, setPreviewFile] = useState<{url: string, name: string} | null>(null);
  const [amount, setAmount] = useState<number>(0);
  const [type, setType] = useState<'Local Charge' | 'Deposit' | 'Demurrage'>('Local Charge');
  const [invoiceFile, setInvoiceFile] = useState<File | null>(null);

  const [isUploading, setIsUploading] = useState(false);
  const [isRefreshing, setIsRefreshing] = useState(false);
  const [completingId, setCompletingId] = useState<string | null>(null);
  const [uncFile, setUncFile] = useState<File | null>(null);
  
  // State for copy feedback
  const [copiedId, setCopiedId] = useState<string | null>(null);

  // --- CONVERT MODAL STATE ---
  const [isConvertModalOpen, setIsConvertModalOpen] = useState(false);
  const [convertData, setConvertData] = useState<ConvertJobData>({
      month: String(new Date().getMonth() + 1), year: new Date().getFullYear(), booking: '', line: '', consol: '', transit: 'HCM', jobRows: []
  });
  const [kmlExtVersion, setKmlExtVersion] = useState<string | null>(null);
  const [isLoadingKml, setIsLoadingKml] = useState(false);
  const [isDownloadingKmlExt, setIsDownloadingKmlExt] = useState(false);
  const [kmlFeedback, setKmlFeedback] = useState<{ type: 'success' | 'error' | 'info'; text: string } | null>(null);
  
  // --- EDIT REQUEST MODAL STATE ---
  const [editingRequest, setEditingRequest] = useState<PaymentRequest | null>(null);
  const [editLine, setEditLine] = useState("");
  const [editPod, setEditPod] = useState<'HCM' | 'HPH'>("HCM");
  const [editBooking, setEditBooking] = useState("");
  const [editAmount, setEditAmount] = useState<number>(0);
  const [editType, setEditType] = useState<'Local Charge' | 'Deposit' | 'Demurrage'>('Local Charge');
  const [editInvoiceFile, setEditInvoiceFile] = useState<File | null>(null);
  const [isSavingEdit, setIsSavingEdit] = useState(false);
  const editFileInputRef = useRef<HTMLInputElement>(null);

  // Helper for today's date YYYY-MM-DD
  const getTodayDateStr = () => {
    const d = new Date();
    const year = d.getFullYear();
    const month = String(d.getMonth() + 1).padStart(2, '0');
    const day = String(d.getDate()).padStart(2, '0');
    return `${year}-${month}-${day}`;
  };

  // --- COMPLETED LIST FILTER STATES (Default: Today) ---
  const [completedFilterDate, setCompletedFilterDate] = useState<string>(getTodayDateStr());
  const [completedSearchTerm, setCompletedSearchTerm] = useState<string>("");

  // --- QUICK ADD CUSTOMER IN CONVERT MODAL ---
  const [quickAddRowId, setQuickAddRowId] = useState<string | null>(null);

  const fileInputRef = useRef<HTMLInputElement>(null);
  const uncInputRef = useRef<HTMLInputElement>(null);

  const getPaymentDateStr = (dateStr?: string) => {
    if (!dateStr) return '';
    const trimmed = String(dateStr).trim();
    if (/^\d{4}-\d{2}-\d{2}$/.test(trimmed)) return trimmed;
    try {
      const d = new Date(trimmed);
      if (!isNaN(d.getTime())) {
        const year = d.getFullYear();
        const month = String(d.getMonth() + 1).padStart(2, '0');
        const day = String(d.getDate()).padStart(2, '0');
        return `${year}-${month}-${day}`;
      }
    } catch (e) {}
    return trimmed.slice(0, 10);
  };

  const getRequestEffectiveDate = (r: PaymentRequest): string => {
    if (r.status === 'completed') {
      return getPaymentDateStr(r.completedAt || r.createdAt);
    }
    return getPaymentDateStr(r.createdAt || r.completedAt);
  };

  const extractPreferredDemurrageIndex = (r: PaymentRequest): number | null => {
    if (typeof r.orderIndex === 'number' && r.orderIndex > 0) return r.orderIndex;
    const matchUnc = (r.uncFileName || '').match(/-(\d+)\.[^.]+$/);
    if (matchUnc) return parseInt(matchUnc[1], 10);
    const matchInv = (r.invoiceFileName || '').match(/-(\d+)\.[^.]+$/);
    if (matchInv) return parseInt(matchInv[1], 10);
    return null;
  };

  // ============================================================
  // DEMURRAGE ORDER INDEX HELPER (Tự động đánh số #1, #2, #3... cho Demurrage cùng booking trong cùng 1 ngày)
  // ============================================================
  const getUsedDemurrageIndices = (
    bookingStr: string,
    targetDateStr: string,
    currentRequests: PaymentRequest[],
    excludeRequestId?: string
  ): Set<number> => {
    const cleanBk = String(bookingStr || '').trim().toUpperCase();
    const usedIndices = new Set<number>();
    if (!cleanBk || !targetDateStr) return usedIndices;

    const matchedSameDay = currentRequests
      .filter(r => {
        if (excludeRequestId && r.id === excludeRequestId) return false;
        const rBk = (r.booking || '').trim().toUpperCase();
        if (rBk !== cleanBk) return false;
        const isDem = (r.type || '').toLowerCase().includes('demur');
        if (!isDem) return false;
        return getRequestEffectiveDate(r) === targetDateStr;
      })
      .sort((a, b) => {
        // Completed requests claim slots before pending ones, ordered chronologically
        if (a.status !== b.status) return a.status === 'completed' ? -1 : 1;
        const tA = new Date(a.completedAt || a.createdAt || 0).getTime();
        const tB = new Date(b.completedAt || b.createdAt || 0).getTime();
        if (tA !== tB) return tA - tB;
        return String(a.id).localeCompare(String(b.id));
      });

    matchedSameDay.forEach(r => {
      const preferred = extractPreferredDemurrageIndex(r);
      if (preferred && !usedIndices.has(preferred)) {
        usedIndices.add(preferred);
      } else {
        let slot = 1;
        while (usedIndices.has(slot)) slot++;
        usedIndices.add(slot);
      }
    });

    return usedIndices;
  };

  const getDemurrageOrderIndex = (
    bookingStr: string,
    targetDateStr: string,
    currentRequests: PaymentRequest[],
    excludeRequestId?: string
  ): number => {
    const cleanBk = String(bookingStr || '').trim().toUpperCase();
    if (!cleanBk) return 1;

    const usedIndices = getUsedDemurrageIndices(cleanBk, targetDateStr, currentRequests, excludeRequestId);

    let idx = 1;
    while (usedIndices.has(idx)) {
      idx++;
    }
    return idx;
  };

  // ============================================================
  // UPLOAD FUNCTION – UPDATED PATHS WITH DEMURRAGE SUFFIXES
  // ============================================================

  const uploadToServer = async (
    file: File,
    type: "INVOICE" | "UNC",
    bookingFromReq: string,
    paymentType?: string,
    orderIndex?: number
  ) => {
    const formData = new FormData();
    const ext = file.name.split(".").pop() || "pdf";

    const safeBooking =
      String(bookingFromReq || "").replace(/[^a-zA-Z0-9]/g, "").toUpperCase() || "UNKNOWN";

    const isDemurrage = (paymentType || "").toLowerCase().includes("demur");

    // NEW FILE NAMING:
    // Normal Invoice: INV_COAU6463658760.pdf
    // Normal UNC: UNC BL COAU6463658760.pdf
    // Demurrage UNC: UNC BL COAU6463658760-1.pdf, UNC BL COAU6463658760-2.pdf...
    // Demurrage Invoice: CMACGM.CPL0505528.00385822.30.09.2026-1.pdf, ...-2.pdf...
    let fileName = "";
    if (type === "UNC") {
      if (isDemurrage) {
        fileName = `UNC BL ${safeBooking}-${orderIndex || 1}.${ext}`;
      } else {
        fileName = `UNC BL ${safeBooking}.${ext}`;
      }
    } else {
      // INVOICE
      if (isDemurrage) {
        const lastDot = file.name.lastIndexOf(".");
        const rawBase = lastDot !== -1 ? file.name.substring(0, lastDot) : file.name;
        // Strip any existing trailing -1, -2 to avoid duplicated -1-1.pdf and sanitize
        const safeBase = rawBase.replace(/-\d+$/, "").replace(/[/\\?%*:|"<>]/g, "_").trim();
        const finalBase = safeBase || `INV_${safeBooking}_DEM`;
        fileName = `${finalBase}-${orderIndex || 1}.${ext}`;
      } else {
        fileName = `INV_${safeBooking}.${ext}`;
      }
    }

    formData.append("fileName", fileName);
    formData.append("file", file);

    const endpoint = type === "INVOICE" ? "/upload-invoice" : "/upload-unc";

    try {
      let res = await axios.post(`${BACKEND_URL}${endpoint}`, formData).catch(() => null);
      if (!res || !res.data?.success) {
        res = await axios.post(`${BACKEND_URL}/api${endpoint}`, formData).catch(() => null);
      }
      if (!res || !res.data?.success) {
        throw new Error("Upload failed on all endpoints");
      }
      const data = res.data;

      // FIX: Ensure URL is valid if backend forgets to send it
      if (!data.url) {
          if (type === "INVOICE") {
             // Correct path for Invoices: E:\ServerData\INV maps to /files/inv
             data.url = `/files/inv/${data.fileName}`;
          } else {
             // Correct path for UNC: E:\ServerData\UNC maps to /files/unc
             data.url = `/files/unc/${data.fileName}`;
          }
      } else if (!data.url.startsWith('/')) {
          data.url = `/${data.url}`;
      }

      return data;
    } catch (err) {
      alert("Không thể upload file. Kiểm tra server.", "Lỗi");
      return null;
    }
  };

  // Helper for immediate server backup & SSE broadcast
  const syncPaymentDataImmediately = async (updatedList: PaymentRequest[], deletedId?: string) => {
    try {
      const isCusPaymentAllowed = (currentUser?.username || '').trim().toLowerCase() === 'cushcmlh';
      const syncRole = isCusPaymentAllowed ? 'Docs' : (currentUser?.role || 'Docs');
      const payload: any = {
        role: syncRole,
        username: currentUser?.username,
        paymentRequests: updatedList
      };
      if (deletedId) {
        payload.deletedPaymentIds = [deletedId];
      }
      let res = await fetch(`${BACKEND_URL}/data/save`, {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify(payload)
      }).catch(() => null);

      if (!res || !res.ok) {
        await fetch(`${BACKEND_URL}/api/data/save`, {
          method: "POST",
          headers: { "Content-Type": "application/json" },
          body: JSON.stringify(payload)
        }).catch(() => null);
      }
    } catch (err) {
      console.warn("Immediate payment sync failed", err);
    }
  };

  // ============================================================
  // CREATE PAYMENT REQUEST
  // ============================================================

  const handleCreateRequest = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!line || !booking || !amount) {
      alert("Vui lòng nhập đầy đủ thông tin!", "Thông báo");
      return;
    }

    setIsUploading(true);

    const cleanBooking = booking.trim().toUpperCase();
    const isDemurrage = (type || "").toLowerCase().includes("demur");
    const todayStr = getTodayDateStr();

    // Determine orderIndex for Demurrage requests for the same booking on the same day
    const demurrageIndex = isDemurrage
      ? getDemurrageOrderIndex(cleanBooking, todayStr, requests)
      : undefined;

    let uploaded = null;
    if (invoiceFile) {
      uploaded = await uploadToServer(invoiceFile, "INVOICE", booking, type, demurrageIndex);
      if (!uploaded) {
        setIsUploading(false);
        return;
      }
    }

    // Check if duplicate pending request with same booking & type exists -> replace it
    // NOTE: Demurrage requests must NEVER overwrite each other! Each is a distinct order/command.
    const existingIndex = isDemurrage
      ? -1
      : requests.findIndex(
          r => r.booking.trim().toUpperCase() === cleanBooking &&
               r.type === type &&
               r.status === "pending"
        );

    let updatedRequests: PaymentRequest[];
    if (existingIndex !== -1) {
      const existing = requests[existingIndex];
      const mergedReq: PaymentRequest = {
        ...existing,
        lineCode: line,
        pod: line === "MSC" ? pod : undefined,
        booking: cleanBooking,
        amount,
        type,
        createdAt: new Date().toISOString(),
        invoiceFileName: uploaded ? uploaded.fileName : (existing.invoiceFileName || ""),
        invoicePath: uploaded ? (uploaded.serverPath || "") : (existing.invoicePath || ""),
        invoiceUrl: uploaded ? `${BACKEND_URL}${uploaded.url}` : (existing.invoiceUrl || ""),
        invoiceBlobUrl: invoiceFile ? URL.createObjectURL(invoiceFile) : (existing.invoiceBlobUrl || "")
      };
      updatedRequests = requests.map((r, idx) => idx === existingIndex ? mergedReq : r);
    } else {
      const newReq: PaymentRequest = {
        id: Date.now().toString(),
        lineCode: line,
        pod: line === "MSC" ? pod : undefined,
        booking: cleanBooking,
        amount,
        type, // Selected Type
        orderIndex: demurrageIndex,
        createdAt: new Date().toISOString(),
        status: "pending",
        isOrderCreated: false, // Default is NOT created

        invoiceFileName: uploaded?.fileName ?? "",
        invoicePath: uploaded?.serverPath ?? "",
        invoiceUrl: uploaded ? `${BACKEND_URL}${uploaded.url}` : "",
        invoiceBlobUrl: invoiceFile ? URL.createObjectURL(invoiceFile) : ""
      };
      updatedRequests = [newReq, ...requests];
    }

    onUpdateRequests(updatedRequests);

    // Reset Form
    setLine("");
    setBooking("");
    setAmount(0);
    setType('Local Charge'); 
    setInvoiceFile(null);
    if (fileInputRef.current) fileInputRef.current.value = "";

    setIsUploading(false);

    // Instant server sync so Admin sees it immediately without reload
    await syncPaymentDataImmediately(updatedRequests);
  };

  // ============================================================
  // EDIT PAYMENT REQUEST
  // ============================================================
  const handleOpenEdit = (req: PaymentRequest) => {
    setEditingRequest(req);
    setEditLine(req.lineCode || "");
    setEditPod(req.pod === "HPH" ? "HPH" : "HCM");
    setEditBooking(req.booking || "");
    setEditAmount(req.amount || 0);
    setEditType((req.type as any) || "Local Charge");
    setEditInvoiceFile(null);
    if (editFileInputRef.current) editFileInputRef.current.value = "";
  };

  const handleSaveEdit = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!editingRequest) return;
    if (!editLine || !editBooking || !editAmount) {
      alert("Vui lòng nhập đầy đủ Mã Line, Booking và Số tiền!", "Thông báo");
      return;
    }

    setIsSavingEdit(true);

    const cleanBooking = editBooking.trim().toUpperCase();
    const isDemurrage = (editType || "").toLowerCase().includes("demur");
    const reqDate = getRequestEffectiveDate(editingRequest) || getTodayDateStr();

    let editOrderIndex = editingRequest.orderIndex;
    if (isDemurrage) {
      const usedIndices = getUsedDemurrageIndices(cleanBooking, reqDate, requests, editingRequest.id);
      const bookingChanged = (editingRequest.booking || '').trim().toUpperCase() !== cleanBooking;
      if (!editOrderIndex || bookingChanged || usedIndices.has(editOrderIndex)) {
        editOrderIndex = getDemurrageOrderIndex(cleanBooking, reqDate, requests, editingRequest.id);
      }
    }

    let uploaded = null;
    if (editInvoiceFile) {
      uploaded = await uploadToServer(editInvoiceFile, "INVOICE", editBooking, editType, editOrderIndex);
      if (!uploaded) {
        setIsSavingEdit(false);
        return;
      }
    }

    const updatedReq: PaymentRequest = {
      ...editingRequest,
      lineCode: editLine,
      pod: editLine === "MSC" ? editPod : undefined,
      booking: cleanBooking,
      amount: editAmount,
      type: editType,
      orderIndex: isDemurrage ? (editOrderIndex || 1) : editingRequest.orderIndex,
      ...(uploaded ? {
        invoiceFileName: uploaded.fileName,
        invoicePath: uploaded.serverPath,
        invoiceUrl: `${BACKEND_URL}${uploaded.url}`,
        invoiceBlobUrl: editInvoiceFile ? URL.createObjectURL(editInvoiceFile) : editingRequest.invoiceBlobUrl
      } : {})
    };

    const updated = requests.map(r => r.id === editingRequest.id ? updatedReq : r);
    onUpdateRequests(updated);

    // Instant server sync
    await syncPaymentDataImmediately(updated);

    setIsSavingEdit(false);
    setEditingRequest(null);
    alert("Đã cập nhật yêu cầu thanh toán thành công!", "Thành công");
  };

  // ============================================================
  // TOGGLE ORDER STATUS
  // ============================================================
  const toggleOrderCreated = async (id: string) => {
      const updated = requests.map(r => 
          r.id === id ? { ...r, isOrderCreated: !r.isOrderCreated } : r
      );
      onUpdateRequests(updated);
      
      // Instant server sync
      await syncPaymentDataImmediately(updated);
  };

  // ============================================================
  // DELETE REQUEST
  // ============================================================

  const handleDelete = async (id: string) => {
    if (!await confirm("Bạn chắc chắn muốn xóa?", "Xác nhận xóa")) return;
    const updatedRequests = requests.filter(r => r.id !== id);
    onUpdateRequests(updatedRequests);
    
    // Instant server sync with deleted ID
    await syncPaymentDataImmediately(updatedRequests, id);
  };

  // ============================================================
  // COMPLETE → UPLOAD UNC
  // ============================================================

  const initiateComplete = (id: string) => {
    setCompletingId(id);
    setUncFile(null);
  };

  const confirmComplete = async () => {
    if (!completingId || !uncFile) {
      alert("Vui lòng chọn file UNC.", "Thông báo");
      return;
    }

    setIsUploading(true);

    const req = requests.find(r => r.id === completingId);
    if (!req) {
      setIsUploading(false);
      return;
    }

    const isDemurrage = (req.type || "").toLowerCase().includes("demur");
    const completionTimestamp = req.completedAt || new Date().toISOString();
    const completionDateStr = getPaymentDateStr(completionTimestamp) || getTodayDateStr();

    let reqOrderIndex = req.orderIndex;
    if (isDemurrage) {
      const usedOnCompletionDay = getUsedDemurrageIndices(
        req.booking || "",
        completionDateStr,
        requests,
        req.id
      );

      if (!reqOrderIndex) {
        const matchInv = (req.invoiceFileName || "").match(/-(\d+)\.[^.]+$/);
        if (matchInv) {
          reqOrderIndex = parseInt(matchInv[1], 10);
        }
      }

      // If no index yet OR index already taken by an earlier Demurrage for the same booking on the same day -> assign next (#2, #3...)
      if (!reqOrderIndex || usedOnCompletionDay.has(reqOrderIndex)) {
        reqOrderIndex = getDemurrageOrderIndex(req.booking || "", completionDateStr, requests, req.id);
      }
    }

    const uploaded = await uploadToServer(
      uncFile,
      "UNC",
      req.booking || "",
      req.type,
      reqOrderIndex
    );

    if (!uploaded) {
      setIsUploading(false);
      return;
    }

    const updated = requests.map(r =>
      r.id === completingId
        ? ({
            ...r,
            status: "completed",
            orderIndex: isDemurrage ? (reqOrderIndex || 1) : r.orderIndex,
            uncFileName: uploaded.fileName,
            uncPath: uploaded.serverPath,
            uncUrl: `${BACKEND_URL}${uploaded.url}`,
            uncBlobUrl: URL.createObjectURL(uncFile),
            completedAt: completionTimestamp
          } as PaymentRequest)
        : r
    );

    onUpdateRequests(updated);
    
    // Auto sync completion for Admin and instant broadcast
    if (currentUser?.role === 'Admin' && onSendPending) {
        const payload = {
            user: currentUser.username,
            timestamp: new Date().toISOString(),
            autoApprove: true,
            paymentRequests: updated,
            jobs: [], customers: [], lines: []
        };
        onSendPending(payload).catch(err => console.error("Complete sync failed", err));
    }
    await syncPaymentDataImmediately(updated);

    setCompletingId(null);
    setIsUploading(false);
  };

  // ============================================================
  // SYNC PAYMENT TO BOOKING (ADMIN ONLY)
  // ============================================================
  
  const handleSyncPayment = async (req: PaymentRequest) => {
      if (!jobs || !onUpdateJob) {
          alert("Dữ liệu Job chưa được tải.", "Lỗi");
          return;
      }

      // Find jobs associated with this booking
      const associatedJobs = jobs.filter(j => j.booking === req.booking);
      
      if (associatedJobs.length === 0) {
          alert(`Không tìm thấy Job nào có số Booking: ${req.booking}`);
          return;
      }

      const syncType = req.type || 'Local Charge';
      const confirmMsg = `Bạn có muốn đồng bộ số tiền ${formatCurrency(req.amount)} (${syncType}) vào ${associatedJobs.length} Job của Booking ${req.booking}?`;
      
      if (!await confirm(confirmMsg, "Xác nhận đồng bộ")) return;

      // Update logic
      associatedJobs.forEach(job => {
          const updatedJob = JSON.parse(JSON.stringify(job)); // Deep copy
          
          if (!updatedJob.bookingCostDetails) {
              updatedJob.bookingCostDetails = {
                  localCharge: { invoice: '', date: '', net: 0, vat: 0, total: 0, hasInvoice: false },
                  additionalLocalCharges: [],
                  extensionCosts: [],
                  deposits: []
              };
          }

          if (syncType === 'Local Charge') {
              updatedJob.bookingCostDetails.localCharge.total = req.amount;
              updatedJob.bookingCostDetails.localCharge.hasInvoice = false; 
          } 
          else if (syncType === 'Deposit') {
              updatedJob.bookingCostDetails.deposits.push({
                  id: `dep-${Date.now()}`,
                  amount: req.amount,
                  dateOut: req.completedAt ? new Date(req.completedAt).toISOString().split('T')[0] : new Date().toISOString().split('T')[0],
                  dateIn: ''
              });
          }
          else if (syncType === 'Demurrage') {
              updatedJob.bookingCostDetails.additionalLocalCharges.push({
                  id: `dem-${Date.now()}`,
                  invoice: '',
                  date: req.completedAt ? new Date(req.completedAt).toISOString().split('T')[0] : new Date().toISOString().split('T')[0],
                  net: req.amount,
                  vat: 0,
                  total: req.amount,
                  hasInvoice: false 
              });
          }

          onUpdateJob(updatedJob);
      });

      alert("Đã đồng bộ thành công!", "Thành công");
  };

  // ============================================================
  // CONVERT TO JOB MODAL HANDLERS
  // ============================================================

  // Helper check Long Hoang
  const isLongHoang = (name: string, customerId?: string) => {
      const n = (name || '').toLowerCase();
      if (n.includes('long hoàng') || n.includes('long hoang') || n.includes('lhk') || n.includes('longhoang')) {
          return true;
      }
      if (customerId) {
          const cust = customers.find(c => c.id === customerId);
          const code = (cust?.code || '').toLowerCase();
          if (code.includes('longhoang') || code.includes('long hoang') || code.includes('lhk')) {
              return true;
          }
      }
      return false;
  };

  const getConvertVatRate = (targetYear?: number) => {
      const yr = typeof targetYear === 'number' && !isNaN(targetYear)
          ? targetYear
          : new Date().getFullYear();
      return yr >= 2027 ? 10 : 8;
  };

  const calcDefaultAmount = (sell: number, customerName: string, customerId?: string, targetYear?: number) => {
      if (isLongHoang(customerName, customerId)) return sell;
      const vatRate = getConvertVatRate(targetYear);
      return Math.round(sell * (1 + vatRate / 100));
  };

  const compareSemver = (v1: string, v2: string) => {
      const a = v1.split('.').map((n) => parseInt(n, 10) || 0);
      const b = v2.split('.').map((n) => parseInt(n, 10) || 0);
      for (let i = 0; i < Math.max(a.length, b.length); i++) {
          const diff = (a[i] || 0) - (b[i] || 0);
          if (diff !== 0) return diff;
      }
      return 0;
  };

  const checkKmlExtension = () => {
      const attrVer = document.documentElement.getAttribute('data-kimberry-amis-ext');
      if (attrVer) setKmlExtVersion(attrVer);
      window.postMessage({ type: 'KIMBERRY_AMIS_PING' }, '*');
  };

  useEffect(() => {
      const handlePong = (event: MessageEvent) => {
          if (event.source !== window || !event.data || event.data.type !== 'KIMBERRY_AMIS_PONG') return;
          if (event.data.version) setKmlExtVersion(String(event.data.version));
      };
      window.addEventListener('message', handlePong);
      checkKmlExtension();
      return () => window.removeEventListener('message', handlePong);
  }, []);

  const handleDownloadKmlExtension = async () => {
      try {
          setIsDownloadingKmlExt(true);
          await downloadAmisExtensionZip();
          setKmlFeedback({
              type: 'info',
              text: `Đã tải gói Extension v${AMIS_EXTENSION_VERSION} (.zip). Giải nén đè lên thư mục Extension cũ, bấm Tải lại (↻) trên chrome://extensions rồi F5 lại trang Kimberry và KML.`
          });
      } catch (err: any) {
          setKmlFeedback({
              type: 'error',
              text: err?.message || 'Không thể tải gói Extension ZIP.'
          });
      } finally {
          setIsDownloadingKmlExt(false);
      }
  };

  const handleLoadFromKml = () => {
      const booking = convertData.booking.trim();
      if (!booking) {
          setKmlFeedback({ type: 'error', text: 'Vui lòng nhập số Booking trước khi Load dữ liệu từ KML.' });
          return;
      }
      if (!kmlExtVersion || compareSemver(kmlExtVersion, AMIS_EXTENSION_VERSION) < 0) {
          setKmlFeedback({
              type: 'error',
              text: kmlExtVersion
                  ? `Extension hiện tại (v${kmlExtVersion}) cần cập nhật lên v${AMIS_EXTENSION_VERSION} để tự mở từng Job lấy Cont & VND Sell (Billing POD). Hãy bấm "Cập nhật Ext v${AMIS_EXTENSION_VERSION}", giải nén đè rồi bấm Tải lại (↻) trên chrome://extensions và F5 trang này.`
                  : `Chưa phát hiện Extension nội bộ trên Chrome. Hãy bấm "Tải Ext v${AMIS_EXTENSION_VERSION}", cài vào chrome://extensions rồi F5 trang này.`
          });
          return;
      }

      setIsLoadingKml(true);
      setKmlFeedback({
          type: 'info',
          text: `Đang truy cập System KML (Shipment) để tìm Booking ${booking}, mở từng Job lấy Cont & Billing POD (VND Sell)...`
      });

      const requestId = `kb_kml_${Date.now()}_${Math.random().toString(36).slice(2, 8)}`;
      let settled = false;

      const handleProgress = (event: MessageEvent) => {
          if (event.source !== window || !event.data || event.data.type !== 'KIMBERRY_KML_PROGRESS') return;
          if (event.data.requestId && event.data.requestId !== requestId) return;
          if (settled) return;
          if (event.data.text) {
              setKmlFeedback({ type: 'info', text: String(event.data.text) });
          }
      };

      const handleResult = (event: MessageEvent) => {
          if (event.source !== window || !event.data || event.data.type !== 'KIMBERRY_KML_LOAD_RESULT') return;
          if (event.data.requestId && event.data.requestId !== requestId) return;
          if (settled) return;
          settled = true;
          window.clearTimeout(timeoutId);
          window.removeEventListener('message', handleResult);
          window.removeEventListener('message', handleProgress);
          setIsLoadingKml(false);

          if (!event.data.ok) {
              setKmlFeedback({
                  type: 'error',
                  text: event.data.error || 'Không tải được dữ liệu từ System KML.'
              });
              return;
          }

          const fetchedConsol = String(event.data.consol || '').trim();
          const rawJobs: Array<{ jobCode: string; cont20: number; cont40: number; sell: number }> = Array.isArray(event.data.jobs) && event.data.jobs.length > 0
              ? event.data.jobs
                    .map((j: any) => ({
                        jobCode: String(j?.jobCode || '').trim(),
                        cont20: Math.max(0, Math.round(Number(j?.cont20) || 0)),
                        cont40: Math.max(0, Math.round(Number(j?.cont40) || 0)),
                        sell: Math.max(0, Math.round(Number(j?.sell) || 0))
                    }))
                    .filter((j: { jobCode: string }) => Boolean(j.jobCode))
              : (Array.isArray(event.data.jobCodes) ? event.data.jobCodes : [])
                    .map((c: any) => ({
                        jobCode: String(c || '').trim(),
                        cont20: 0,
                        cont40: 0,
                        sell: 0
                    }))
                    .filter((j: { jobCode: string }) => Boolean(j.jobCode));

          setConvertData((prev) => {
              const existingByCode = new Map<string, ConvertJobData['jobRows'][number]>();
              prev.jobRows.forEach((r) => {
                  const key = r.jobCode.trim().toUpperCase();
                  if (key) existingByCode.set(key, r);
              });

              const nowBase = Date.now();
              const nextJobRows =
                  rawJobs.length > 0
                      ? rawJobs.map((item, idx) => {
                            const existing = existingByCode.get(item.jobCode.toUpperCase());
                            if (existing) {
                                const hasFetchedCont = item.cont20 > 0 || item.cont40 > 0;
                                const nextCont20 = hasFetchedCont ? item.cont20 : existing.cont20;
                                const nextCont40 = hasFetchedCont ? item.cont40 : existing.cont40;
                                const nextSell = item.sell > 0 ? item.sell : existing.sell;
                                const nextAmount =
                                    item.sell > 0
                                        ? calcDefaultAmount(nextSell, existing.customerName, existing.customerId, prev.year)
                                        : existing.amount;
                                return {
                                    ...existing,
                                    jobCode: item.jobCode,
                                    cont20: nextCont20,
                                    cont40: nextCont40,
                                    sell: nextSell,
                                    amount: nextAmount
                                };
                            }
                            return {
                                id: `${nowBase}_${idx}`,
                                jobCode: item.jobCode,
                                customerId: '',
                                customerName: '',
                                cont20: item.cont20,
                                cont40: item.cont40,
                                sell: item.sell,
                                cost: 0,
                                amount: item.sell > 0 ? calcDefaultAmount(item.sell, '', '', prev.year) : 0,
                                localChargeInvoice: ''
                            };
                        })
                      : prev.jobRows;

              return {
                  ...prev,
                  consol: fetchedConsol || prev.consol,
                  jobRows: nextJobRows
              };
          });

          const total20 = rawJobs.reduce((sum, j) => sum + j.cont20, 0);
          const total40 = rawJobs.reduce((sum, j) => sum + j.cont40, 0);
          const jobsWithSell = rawJobs.filter((j) => j.sell > 0).length;

          setKmlFeedback({
              type: 'success',
              text: `Đã tải xong từ KML: Consol ${fetchedConsol || '(trống)'} | ${rawJobs.length} Job | Cont 20': ${total20}, 40': ${total40} | Đã lấy VND Sell (Billing POD): ${jobsWithSell}/${rawJobs.length} Job.`
          });
      };

      const timeoutId = window.setTimeout(() => {
          if (settled) return;
          settled = true;
          window.removeEventListener('message', handleResult);
          window.removeEventListener('message', handleProgress);
          setIsLoadingKml(false);
          setKmlFeedback({
              type: 'error',
              text: 'Hết thời gian chờ phản hồi từ System KML. Hãy kiểm tra tab http://kml.kimberryline.com/desktop/index đã đăng nhập và F5 lại cả hai tab.'
          });
      }, 180000);

      window.addEventListener('message', handleProgress);
      window.addEventListener('message', handleResult);
      window.postMessage(
          {
              type: 'KIMBERRY_KML_LOAD',
              requestId,
              booking
          },
          '*'
      );
  };

  const handleOpenConvert = (req: PaymentRequest) => {
      const initialLine = req.lineCode || '';
      const defaultTransit = ['COSCOHP', 'MSC-HP', 'TSLN'].includes(initialLine) ? 'HPH' : (req.pod || 'HCM');

      const now = new Date();
      setConvertData({
          month: String(now.getMonth() + 1),
          year: now.getFullYear(),
          booking: req.booking || '',
          line: initialLine,
          consol: '',
          transit: defaultTransit,
          jobRows: [{ 
              id: Date.now().toString(), 
              jobCode: '', 
              customerId: '', 
              customerName: '', 
              cont20: 0, 
              cont40: 0, 
              sell: 0, 
              cost: 0,
              amount: 0,
              localChargeInvoice: '' 
          }]
      });
      setKmlFeedback(null);
      setIsLoadingKml(false);
      checkKmlExtension();
      setIsConvertModalOpen(true);
  };

  const handleAddJobRow = () => {
      setConvertData(prev => ({
          ...prev,
          jobRows: [...prev.jobRows, { 
              id: Date.now().toString(), 
              jobCode: '', 
              customerId: '', 
              customerName: '', 
              cont20: 0, 
              cont40: 0, 
              sell: 0, 
              cost: 0,
              amount: 0,
              localChargeInvoice: ''
          }]
      }));
  };

  const handleAddAdjacentJobRow = (currentJobCode: string, index: number) => {
      let nextJobCode = '';
      if (currentJobCode) {
          const match = currentJobCode.match(/^(.*?)(\d+)$/);
          if (match) {
              const prefix = match[1];
              const numStr = match[2];
              const nextNum = parseInt(numStr, 10) + 1;
              const nextNumStr = nextNum.toString().padStart(numStr.length, '0');
              nextJobCode = prefix + nextNumStr;
          }
      }

      setConvertData(prev => {
          const newRow = {
              id: Date.now().toString(),
              jobCode: nextJobCode,
              customerId: '',
              customerName: '',
              cont20: 0,
              cont40: 0,
              sell: 0,
              cost: 0,
              amount: 0,
              localChargeInvoice: ''
          };
          const newRows = [...prev.jobRows];
          newRows.splice(index + 1, 0, newRow);
          return {
              ...prev,
              jobRows: newRows
          };
      });
  };

  const handleRemoveJobRow = (id: string) => {
      setConvertData(prev => ({
          ...prev,
          jobRows: prev.jobRows.filter(r => r.id !== id)
      }));
  };

  const handleConvertYearChange = (newYear: number) => {
      setConvertData(prev => {
          const oldYear = prev.year;
          return {
              ...prev,
              year: newYear,
              jobRows: prev.jobRows.map(r => {
                  if (r.sell > 0 && !isLongHoang(r.customerName, r.customerId)) {
                      const prevAutoAmount = calcDefaultAmount(r.sell, r.customerName, r.customerId, oldYear);
                      if (r.amount === 0 || r.amount === prevAutoAmount) {
                          return {
                              ...r,
                              amount: calcDefaultAmount(r.sell, r.customerName, r.customerId, newYear)
                          };
                      }
                  }
                  return r;
              })
          };
      });
  };

  const handleJobRowCustomerChange = (id: string, customerId: string, customerName: string) => {
      setConvertData(prev => ({
          ...prev,
          jobRows: prev.jobRows.map(r => {
              if (r.id !== id) return r;

              const wasLongHoang = isLongHoang(r.customerName, r.customerId);
              const isNowLongHoang = isLongHoang(customerName, customerId);
              const updatedRow = { ...r, customerId, customerName };

              if (wasLongHoang !== isNowLongHoang || (updatedRow.amount === 0 && updatedRow.sell > 0)) {
                  updatedRow.amount = calcDefaultAmount(updatedRow.sell, customerName, customerId, prev.year);
              }

              return updatedRow;
          })
      }));
  };

  const handleJobRowChange = (id: string, field: string, value: any) => {
      setConvertData(prev => ({
          ...prev,
          jobRows: prev.jobRows.map(r => {
              if (r.id !== id) return r;
              
              const updatedRow = { ...r, [field]: value };

              // LOGIC: Auto-fill Amount (Long Hoang => sell, other customers => sell * (1.08 or 1.10 from 01/01/2027))
              if (field === 'customerName' || field === 'customerId') {
                  const wasLongHoang = isLongHoang(r.customerName, r.customerId);
                  const isNowLongHoang = isLongHoang(updatedRow.customerName, updatedRow.customerId);
                  if (wasLongHoang !== isNowLongHoang || (updatedRow.amount === 0 && updatedRow.sell > 0)) {
                      updatedRow.amount = calcDefaultAmount(updatedRow.sell, updatedRow.customerName, updatedRow.customerId, prev.year);
                  }
              }
              
              if (field === 'sell') {
                  updatedRow.amount = calcDefaultAmount(value, updatedRow.customerName, updatedRow.customerId, prev.year);
              }

              return updatedRow;
          })
      }));
  };

  // --- QUICK CUSTOMER ADD ---
  const handleOpenQuickAddCustomer = (rowId: string) => {
      setQuickAddRowId(rowId);
  };

  const handleSaveQuickCustomer = (newCustomer: Customer) => {
      if (onAddCustomer) onAddCustomer(newCustomer);
      
      if (quickAddRowId) {
          handleJobRowCustomerChange(quickAddRowId, newCustomer.id, newCustomer.name);
      }
      setQuickAddRowId(null);
  };

  const handleSaveConvert = async () => {
      if (!onAddJob) return;
      if (!convertData.booking || !convertData.line || convertData.jobRows.length === 0) {
          alert("Vui lòng nhập đầy đủ thông tin bắt buộc (Booking, Line, ít nhất 1 Job).", "Thông báo");
          return;
      }

      // --- DUPLICATE JOB CODE CHECK ---
      if (jobs) {
          const duplicates = convertData.jobRows.filter(row => 
              row.jobCode && jobs.some(existingJob => 
                  existingJob.jobCode.trim().toLowerCase() === row.jobCode.trim().toLowerCase()
              )
          );

          if (duplicates.length > 0) {
              const duplicateCodes = duplicates.map(d => d.jobCode).join(', ');
              alert(`Cảnh báo: Các mã Job sau đã tồn tại trong hệ thống: ${duplicateCodes}.\nVui lòng kiểm tra lại hoặc đổi mã khác.`, "Cảnh báo");
              return;
          }
      }

      // Loop and Add Jobs
      let createdCount = 0;
      convertData.jobRows.forEach(row => {
          if (!row.jobCode) return; // Skip empty rows

          const newJob: JobData = {
              ...INITIAL_JOB,
              id: `${Date.now()}-${Math.random().toString(36).substr(2, 5)}`,
              month: convertData.month,
              year: convertData.year || new Date().getFullYear(),
              jobCode: row.jobCode,
              booking: convertData.booking,
              line: convertData.line,
              customerId: row.customerId,
              customerName: row.customerName,
              consol: convertData.consol,
              transit: convertData.transit,
              cont20: row.cont20,
              cont40: row.cont40,
              sell: row.sell,
              cost: row.cost,
              profit: row.sell - row.cost,
              localChargeTotal: row.amount, // Map Amount to Local Charge Total
              localChargeInvoice: row.localChargeInvoice || ''
          };
          
          // Auto set bank if Long Hoang
          if (isLongHoang(row.customerName, row.customerId)) {
              newJob.bank = 'MB Bank';
          }

          onAddJob(newJob);
          createdCount++;
      });

      setIsConvertModalOpen(false);
      alert(`Đã nhập ${createdCount} Job vào hệ thống thành công!`, "Thành công");
  };

  // ============================================================
  // FILE VIEW + DOWNLOAD - FIXED PATHS
  // ============================================================

  const openFile = (req: PaymentRequest, type: "invoice" | "unc") => {
    let url = type === "invoice" ? req.invoiceUrl : req.uncUrl;
    const fileName = type === "invoice" ? req.invoiceFileName : req.uncFileName;
    
    // Auto-fix broken URLs on the fly using updated paths
    if (url && (url.includes('undefined') || !url.includes('http')) && fileName) {
        if (type === "invoice") {
            // Path: E:\ServerData\INV -> /files/inv
            url = `${BACKEND_URL}/files/inv/${fileName}`;
        } else {
            // Path: E:\ServerData\UNC -> /files/unc
            url = `${BACKEND_URL}/files/unc/${fileName}`;
        }
    }

    if (!url) {
        alert("Không tìm thấy file!", "Lỗi");
        return;
    }
    
    // Add cache buster to prevent showing old file after re-upload
    const urlWithCacheBuster = `${url}?t=${Date.now()}`;
    
    setPreviewFile({ url: urlWithCacheBuster, name: fileName || "File" });
  };

  // Always force download UNC with correct path
  const downloadUNC = async (req: PaymentRequest) => {
    let url = req.uncUrl;
    
    // Fix broken URL on the fly using E:\ServerData\UNC -> /files/unc
    if (url && url.includes('undefined') && req.uncFileName) {
        url = `${BACKEND_URL}/files/unc/${req.uncFileName}`;
    }

    if (!url) {
      alert("Không tìm thấy file UNC!", "Lỗi");
      return;
    }

    try {
      const response = await axios.get(`${url}?t=${Date.now()}`, { responseType: "blob" });

      const finalBlobUrl = URL.createObjectURL(
        new Blob([response.data], { type: "application/pdf" })
      );

      const link = document.createElement("a");
      link.href = finalBlobUrl;
      const isDemurrage = (req.type || "").toLowerCase().includes("demur");
      const effIdx = effectiveDemurrageIndexMap.get(req.id) || req.orderIndex;
      const defaultName = isDemurrage && effIdx ? `UNC BL ${req.booking}-${effIdx}.pdf` : `UNC BL ${req.booking}.pdf`;
      link.download = req.uncFileName || defaultName;

      document.body.appendChild(link);
      link.click();

      URL.revokeObjectURL(finalBlobUrl);
      link.remove();
    } catch {
      alert("Không thể tải UNC. Kiểm tra Server hoặc Cloudflare.", "Lỗi");
    }
  };

  const copyToClipboard = (text: string, id: string) => {
    navigator.clipboard.writeText(text);
    setCopiedId(id);
    setTimeout(() => setCopiedId(null), 1000);
  };

  // ============================================================
  // UI HELPERS
  // ============================================================

  // Compute sequential Demurrage #1, #2, #3... per (booking, local date) across both completed & pending items
  const effectiveDemurrageIndexMap = useMemo(() => {
    const indexMap = new Map<string, number>();
    const groups = new Map<string, PaymentRequest[]>();

    requests.forEach(r => {
      if (!(r.type || '').toLowerCase().includes('demur')) return;
      const bk = (r.booking || '').trim().toUpperCase();
      const day = getRequestEffectiveDate(r);
      if (!bk || !day) return;
      const key = `${bk}__${day}`;
      const list = groups.get(key) || [];
      list.push(r);
      groups.set(key, list);
    });

    groups.forEach(list => {
      list.sort((a, b) => {
        if (a.status !== b.status) return a.status === 'completed' ? -1 : 1;
        const tA = new Date(a.completedAt || a.createdAt || 0).getTime();
        const tB = new Date(b.completedAt || b.createdAt || 0).getTime();
        if (tA !== tB) return tA - tB;
        return String(a.id).localeCompare(String(b.id));
      });

      const used = new Set<number>();
      list.forEach(r => {
        const preferred = extractPreferredDemurrageIndex(r);
        let assigned: number;
        if (preferred && !used.has(preferred)) {
          assigned = preferred;
        } else {
          let slot = 1;
          while (used.has(slot)) slot++;
          assigned = slot;
        }
        used.add(assigned);
        indexMap.set(r.id, assigned);
      });
    });

    return indexMap;
  }, [requests]);

  const changeCompletedFilterDay = (delta: number) => {
    const base = completedFilterDate ? new Date(`${completedFilterDate}T00:00:00`) : new Date();
    base.setDate(base.getDate() + delta);
    const year = base.getFullYear();
    const month = String(base.getMonth() + 1).padStart(2, '0');
    const day = String(base.getDate()).padStart(2, '0');
    setCompletedFilterDate(`${year}-${month}-${day}`);
  };

  const pendingList = requests.filter(r => r.status === "pending");
  
  // ALL COMPLETED LIST (Sorted descending)
  const allCompletedList = useMemo(() => {
    return requests
      .filter(r => r.status === "completed")
      .sort((a, b) => new Date(b.completedAt || b.createdAt || 0).getTime() - new Date(a.completedAt || a.createdAt || 0).getTime());
  }, [requests]);

  // FILTERED COMPLETED LIST (Filtered by date and search)
  const completedList = useMemo(() => {
    return allCompletedList.filter(req => {
      // Date Filter
      if (completedFilterDate) {
        const pDate = getPaymentDateStr(req.completedAt || req.createdAt);
        if (pDate !== completedFilterDate) return false;
      }
      // Search Filter
      if (completedSearchTerm.trim()) {
        const term = completedSearchTerm.trim().toLowerCase();
        const matchBooking = req.booking?.toLowerCase().includes(term);
        const matchLine = req.lineCode?.toLowerCase().includes(term);
        const matchType = req.type?.toLowerCase().includes(term);
        const matchUnc = req.uncFileName?.toLowerCase().includes(term);
        if (!matchBooking && !matchLine && !matchType && !matchUnc) return false;
      }
      return true;
    });
  }, [allCompletedList, completedFilterDate, completedSearchTerm]);

  const completedTotalAmount = useMemo(() => {
    return completedList.reduce((sum, r) => sum + (r.amount || 0), 0);
  }, [completedList]);

  const formatCurrency = (v: number) =>
    new Intl.NumberFormat("vi-VN", {
      style: "currency",
      currency: "VND",
      maximumFractionDigits: 0
    }).format(v);

  const getLineDisplay = (req: PaymentRequest) => {
    const isEntered = jobs?.some(j => j.booking === req.booking);
    const isSpecialType = req.type === 'Deposit' || req.type === 'Demurrage';
    const colorClass = (isEntered || isSpecialType) ? "text-black" : "text-blue-900";
    
    return req.lineCode === "MSC" ? (
      <span className={`font-bold ${colorClass} bg-blue-50 px-2 py-1 rounded`}>
        MSC-{req.pod}
      </span>
    ) : (
      <span className={`font-bold ${colorClass}`}>{req.lineCode}</span>
    );
  };

  const getTypeBadge = (type?: string, orderIndex?: number) => {
      switch(type) {
          case 'Deposit': return <span className="bg-purple-100 text-purple-700 px-2 py-0.5 rounded text-[10px] font-bold border border-purple-200">Deposit</span>;
          case 'Demurrage': return (
            <span className="bg-orange-100 text-orange-700 px-2 py-0.5 rounded text-[10px] font-bold border border-orange-200 inline-flex items-center gap-1">
              <span>Demurrage</span>
              {orderIndex && orderIndex > 0 ? (
                <span className="bg-orange-200 text-orange-800 px-1 rounded text-[9px] font-extrabold">#{orderIndex}</span>
              ) : null}
            </span>
          );
          default: return <span className="bg-blue-100 text-blue-700 px-2 py-0.5 rounded text-[10px] font-bold border border-blue-200">Local Charge</span>;
      }
  };

  // ============================================================
  // RENDER
  // ============================================================

  // Dynamic grid configuration based on selected Line
  const gridConfig = line === "MSC" ? "md:grid-cols-6" : "md:grid-cols-5";
  const canCopyPending =
    currentUser?.role === 'Admin' ||
    (currentUser?.username || '').trim().toLowerCase().startsWith('cushcm');

  return (
    <div className="p-3 sm:p-5 md:p-8 w-full h-full flex flex-col overflow-hidden">

      {/* HEADER */}
      <div className="flex items-center justify-between gap-2 mb-4 md:mb-6 shrink-0">
        <div className="flex items-center space-x-2.5 md:space-x-3 min-w-0">
            <div className="p-2 bg-emerald-100 text-emerald-600 rounded-lg shrink-0">
            <CreditCard className="w-5 h-5 md:w-6 md:h-6" />
            </div>
            <h1 className="text-xl sm:text-2xl md:text-3xl font-bold text-slate-800 truncate">Thanh Toán MBL</h1>
        </div>
        {/* Only show Manual Sync for NON-Docs, NON-Admin, and NON-CushcmLH users. Docs & CushcmLH sync payment requests automatically. */}
        {currentUser?.role !== 'Docs' && currentUser?.role !== 'Admin' && (currentUser?.username || '').trim().toLowerCase() !== 'cushcmlh' && onSendPending && (
             <button 
                onClick={() => onSendPending()} 
                className="bg-amber-100 text-amber-700 px-3 md:px-4 py-2 rounded-lg font-bold text-xs md:text-sm hover:bg-amber-200 transition-colors flex items-center shrink-0 whitespace-nowrap"
             >
                 <Send className="w-3.5 h-3.5 md:w-4 md:h-4 mr-1.5 md:mr-2" /> Đồng bộ Admin
             </button>
        )}
      </div>

      {/* CONTENT */}
      <div className="flex-1 overflow-y-auto overflow-x-hidden custom-scrollbar pb-20 space-y-5 md:space-y-10">

        {/* FORM */}
        <div className="glass-panel p-4 md:p-6 rounded-2xl border relative">

          {isUploading && (
            <div className="absolute inset-0 bg-white/70 flex items-center justify-center rounded-2xl z-20">
              <Loader2 className="w-8 h-8 text-emerald-600 animate-spin" />
            </div>
          )}

          <div className="flex flex-col sm:flex-row sm:justify-between sm:items-center gap-3 mb-4">
             <h2 className="text-sm font-bold text-slate-700 flex items-center">
                <Plus className="w-4 h-4 mr-2 text-emerald-600 shrink-0" />
                Tạo yêu cầu thanh toán
             </h2>
             <div className="grid grid-cols-3 sm:flex gap-1.5 sm:gap-2 w-full sm:w-auto">
                 <button type="button" onClick={() => setType('Local Charge')} className={`min-h-[40px] sm:min-h-0 px-2 sm:px-3 py-2 sm:py-1.5 rounded-lg text-xs font-bold transition-all border whitespace-nowrap ${type === 'Local Charge' ? 'bg-blue-600 text-white border-blue-600 shadow-md' : 'bg-white text-slate-600 hover:bg-slate-50 border-slate-200'}`}>Local Charge</button>
                 <button type="button" onClick={() => setType('Deposit')} className={`min-h-[40px] sm:min-h-0 px-2 sm:px-3 py-2 sm:py-1.5 rounded-lg text-xs font-bold transition-all border whitespace-nowrap ${type === 'Deposit' ? 'bg-purple-600 text-white border-purple-600 shadow-md' : 'bg-white text-slate-600 hover:bg-slate-50 border-slate-200'}`}>Deposit</button>
                 <button type="button" onClick={() => setType('Demurrage')} className={`min-h-[40px] sm:min-h-0 px-2 sm:px-3 py-2 sm:py-1.5 rounded-lg text-xs font-bold transition-all border whitespace-nowrap ${type === 'Demurrage' ? 'bg-orange-600 text-white border-orange-600 shadow-md' : 'bg-white text-slate-600 hover:bg-slate-50 border-slate-200'}`}>Demurrage</button>
             </div>
          </div>

          <form onSubmit={handleCreateRequest} className={`grid grid-cols-2 ${gridConfig} gap-3 md:gap-4 items-end`}>

            {/* Line */}
            <div className={`w-full ${line === "MSC" ? "col-span-1" : "col-span-2 md:col-span-1"}`}>
              <label className="block text-[10px] font-bold mb-1.5 text-slate-600">Mã Line</label>
              <select
                value={line}
                onChange={e => setLine(e.target.value)}
                className="glass-input w-full px-3 rounded-xl h-11 text-sm font-medium focus:ring-2 focus:ring-emerald-500"
              >
                <option value="">-- Chọn Line --</option>
                {lines.map(l => (
                  <option key={l.id} value={l.code}>{l.code}</option>
                ))}
              </select>
            </div>

            {/* MSC POD - Conditional */}
            {line === "MSC" && (
              <div className="w-full col-span-1 animate-in fade-in zoom-in-95 duration-200">
                <label className="block text-[10px] font-bold mb-1.5 text-blue-600">POD (MSC)</label>
                <div className="flex bg-white rounded-xl border p-1 h-11 items-center">
                  <button
                    type="button"
                    onClick={() => setPod("HCM")}
                    className={`flex-1 h-full rounded-lg text-xs font-bold transition-all ${
                      pod === "HCM" ? "bg-blue-600 text-white shadow-sm" : "text-slate-500 hover:bg-slate-50"
                    }`}
                  >
                    HCM
                  </button>
                  <button
                    type="button"
                    onClick={() => setPod("HPH")}
                    className={`flex-1 h-full rounded-lg text-xs font-bold transition-all ${
                      pod === "HPH" ? "bg-blue-600 text-white shadow-sm" : "text-slate-500 hover:bg-slate-50"
                    }`}
                  >
                    HPH
                  </button>
                </div>
              </div>
            )}

            {/* Booking */}
            <div className="w-full col-span-2 md:col-span-1">
              <label className="block text-[10px] font-bold mb-1.5 text-slate-600">Booking</label>
              <input
                value={booking}
                onChange={e => setBooking(e.target.value)}
                className="glass-input w-full px-3 rounded-xl h-11 text-sm font-medium focus:ring-2 focus:ring-emerald-500 placeholder-slate-400"
                placeholder="Nhập Booking..."
              />
            </div>

            {/* Amount */}
            <div className="w-full col-span-2 md:col-span-1">
              <label className="block text-[10px] font-bold mb-1.5 text-slate-600">Số tiền</label>
              <input
                inputMode="numeric"
                value={amount ? new Intl.NumberFormat().format(amount) : ""}
                onChange={e => {
                  const val = e.target.value.replace(/[,.]/g, "");
                  const v = Number(val);
                  if (!isNaN(v)) setAmount(v);
                }}
                className="glass-input w-full px-3 rounded-xl h-11 text-sm text-right font-bold text-red-600 tabular-nums focus:ring-2 focus:ring-emerald-500 placeholder-slate-300"
                placeholder="0"
              />
            </div>
            
            {/* Type Display (Readonly visual) */}
            <div className="w-full hidden md:block">
                <label className="block text-[10px] font-bold mb-1.5 text-slate-600">Loại chi</label>
                <div className="flex items-center h-11 px-3 bg-slate-50 border border-slate-200 rounded-xl text-sm font-bold text-slate-600">
                    {type === 'Local Charge' && <Banknote className="w-4 h-4 mr-2 text-blue-500" />}
                    {type === 'Deposit' && <Anchor className="w-4 h-4 mr-2 text-purple-500" />}
                    {type === 'Demurrage' && <Container className="w-4 h-4 mr-2 text-orange-500" />}
                    {type}
                </div>
            </div>

            {/* Buttons */}
            <div className="col-span-2 md:col-span-1 flex items-center gap-2 h-11">
              <input
                type="file"
                ref={fileInputRef}
                className="hidden"
                onChange={e => {
                  if (e.target.files && e.target.files[0]) {
                    setInvoiceFile(e.target.files[0]);
                  }
                }}
              />

              <button
                type="button"
                onClick={() => fileInputRef.current?.click()}
                className={`flex-1 h-full rounded-xl border text-xs font-bold transition-colors flex items-center justify-center px-2 min-w-0
                  ${invoiceFile 
                    ? "bg-emerald-50 border-emerald-300 text-emerald-700"
                    : "bg-white border-slate-300 text-slate-600 hover:bg-slate-50"
                  }`}
              >
                {invoiceFile ? (
                  <CheckCircle className="w-4 h-4 mr-1.5 shrink-0" />
                ) : (
                  <Upload className="w-4 h-4 mr-1.5 shrink-0" />
                )}
                <span className="truncate">{invoiceFile ? "Đã chọn HĐ" : "Up HĐ"}</span>
              </button>

              <button
                type="submit"
                disabled={isUploading}
                className="h-full bg-emerald-600 hover:bg-emerald-700 text-white px-5 rounded-xl font-bold shadow-md hover:shadow-lg transition-all flex items-center justify-center min-w-[96px] md:min-w-[80px] shrink-0"
              >
                {isUploading ? (
                  <Loader2 className="w-4 h-4 animate-spin" />
                ) : (
                  "Tạo"
                )}
              </button>
            </div>

          </form>
        </div>

        {/* PENDING LIST */}
        <div className="glass-panel rounded-2xl overflow-hidden border">

          <div className="bg-orange-50 px-4 md:px-6 py-3 md:py-4 flex justify-between items-center gap-2">
            <div className="flex items-center space-x-2 min-w-0">
              <h3 className="font-bold uppercase text-orange-800 text-xs sm:text-sm md:text-base flex items-center min-w-0">
                <AlertCircle className="w-4 h-4 mr-1.5 md:mr-2 shrink-0" />
                <span className="truncate">Danh sách chờ thanh toán</span>
              </h3>
              {onRefreshRequests && (
                <button
                  type="button"
                  onClick={async () => {
                    setIsRefreshing(true);
                    try {
                      await onRefreshRequests();
                    } finally {
                      setTimeout(() => setIsRefreshing(false), 500);
                    }
                  }}
                  title="Làm mới danh sách ngay lập tức"
                  className="p-1.5 md:p-1 text-orange-600 hover:text-orange-900 hover:bg-orange-200/60 rounded-md transition-colors shrink-0"
                >
                  <RefreshCw className={`w-3.5 h-3.5 ${isRefreshing ? 'animate-spin text-orange-800' : ''}`} />
                </button>
              )}
            </div>
            <span className="bg-orange-100 text-orange-700 px-2.5 py-0.5 rounded text-xs font-bold border border-orange-200 tabular-nums shrink-0">
              {pendingList.length}
            </span>
          </div>

          {/* DESKTOP PENDING TABLE */}
          <table className="hidden md:table w-full text-sm">
            <thead className="bg-white/40 text-slate-600 text-xs font-bold uppercase">
              <tr>
                <th className="px-6 py-3">Mã Line</th>
                <th className="px-6 py-3">Booking</th>
                <th className="px-6 py-3 text-right">Số tiền</th>
                <th className="px-6 py-3 text-center">Loại chi</th>
                <th className="px-6 py-3 text-center">File</th>
                <th className="px-6 py-3 text-center">Trạng thái lệnh</th>
                <th className="px-6 py-3 text-center">Chức năng</th>
              </tr>
            </thead>

            <tbody className="divide-y">
              {pendingList.map(req => (
                <tr key={req.id} className="hover:bg-white/40 group">

                  <td className="px-6 py-4">{getLineDisplay(req)}</td>
                  <td className="px-6 py-4">
                    <div className="flex items-center space-x-2">
                      <span>{req.booking}</span>
                      {canCopyPending && (
                        <button 
                          onClick={() => {
                              const typeStr = req.type === 'Deposit' ? 'CUOC' : req.type === 'Demurrage' ? 'GH' : 'PAYMENT';
                              copyToClipboard(`LONG HOANG ${typeStr} BL ${req.booking} MST 0316113070`, `bk-${req.id}`);
                          }}
                          className={`p-1 rounded-full transition-colors ${copiedId === `bk-${req.id}` ? 'text-green-600 bg-green-50' : 'text-slate-400 hover:text-red-500 hover:bg-red-50'}`}
                          title="Copy nội dung chuyển khoản"
                        >
                          {copiedId === `bk-${req.id}` ? <CheckCircle className="w-3.5 h-3.5" /> : <Copy className="w-3.5 h-3.5" />}
                        </button>
                      )}
                    </div>
                  </td>

                  <td className="px-6 py-4 text-right font-bold text-red-600">
                    <div className="flex items-center justify-end space-x-2">
                        <span>{formatCurrency(req.amount)}</span>
                        {canCopyPending && (
                            <button 
                                onClick={() => copyToClipboard(String(req.amount), `amt-${req.id}`)}
                                className={`p-1 rounded-full transition-colors ${copiedId === `amt-${req.id}` ? 'text-green-600 bg-green-50' : 'text-slate-400 hover:text-red-500 hover:bg-red-50'}`}
                                title="Copy số tiền (không dấu)"
                            >
                                {copiedId === `amt-${req.id}` ? <CheckCircle className="w-3.5 h-3.5" /> : <Copy className="w-3.5 h-3.5" />}
                            </button>
                        )}
                    </div>
                  </td>
                  
                  <td className="px-6 py-4 text-center">
                      {getTypeBadge(req.type, effectiveDemurrageIndexMap.get(req.id) ?? req.orderIndex)}
                  </td>

                  <td className="px-6 py-4 text-center">
                    <button
                      onClick={() => openFile(req, "invoice")}
                      className="bg-blue-50 text-blue-600 px-3 py-1.5 rounded-lg border text-xs hover:bg-blue-100 transition-colors"
                    >
                      <Eye className="w-3 h-3 inline mr-1" /> Xem
                    </button>
                    <div className="text-[9px] text-slate-400 mt-1 max-w-[150px] mx-auto truncate">
                      {req.invoiceFileName}
                    </div>
                  </td>

                  {/* TOGGLE ORDER STATUS */}
                  <td className="px-6 py-4 text-center">
                      <button 
                          onClick={() => toggleOrderCreated(req.id)}
                          className={`
                              flex items-center justify-center mx-auto px-3 py-1.5 rounded-lg text-xs font-bold transition-all shadow-sm border
                              ${req.isOrderCreated 
                                  ? 'bg-blue-800 text-white border-blue-900 hover:bg-blue-700' 
                                  : 'bg-green-50 text-green-700 border-green-200 hover:bg-green-100'
                              }
                          `}
                          title={req.isOrderCreated ? "Click để đánh dấu là chưa tạo" : "Click để đánh dấu là đã tạo"}
                      >
                          {req.isOrderCreated ? (
                              <><FileCheck className="w-3.5 h-3.5 mr-1" /> Đã tạo lệnh</>
                          ) : (
                              <><FileText className="w-3.5 h-3.5 mr-1" /> Chưa tạo lệnh</>
                          )}
                      </button>
                  </td>

                  <td className="px-6 py-4 text-center">
                    <div className="flex justify-center space-x-2">
                      <button
                        onClick={() => handleOpenEdit(req)}
                        className="bg-blue-50 text-blue-600 p-2 rounded-lg border border-blue-200 hover:bg-blue-100 transition-colors"
                        title="Sửa yêu cầu"
                      >
                        <Pencil className="w-4 h-4" />
                      </button>

                      <button
                        onClick={() => initiateComplete(req.id)}
                        className="bg-emerald-100 text-emerald-700 p-2 rounded-lg hover:bg-emerald-200 transition-colors"
                        title="Hoàn tất & Up UNC"
                      >
                        <CheckCircle className="w-4 h-4" />
                      </button>

                      <button
                        onClick={() => handleDelete(req.id)}
                        className="bg-red-50 text-red-600 p-2 rounded-lg border border-red-200 hover:bg-red-100 transition-colors"
                        title="Xóa yêu cầu"
                      >
                        <Trash2 className="w-4 h-4" />
                      </button>
                    </div>
                  </td>

                </tr>
              ))}
            </tbody>
          </table>

          {/* MOBILE PENDING LIST */}
          <div className="md:hidden divide-y divide-slate-200/80 bg-white/80">
            {pendingList.length > 0 ? (
              pendingList.map(req => (
                <div key={req.id} className="p-3.5 space-y-2.5">
                  {/* Top Row: Line + Type */}
                  <div className="flex items-center justify-between gap-2">
                    <div className="text-xs min-w-0 truncate">{getLineDisplay(req)}</div>
                    <div className="shrink-0">
                      {getTypeBadge(req.type, effectiveDemurrageIndexMap.get(req.id) ?? req.orderIndex)}
                    </div>
                  </div>

                  {/* Booking + Copy */}
                  <div className="flex items-center justify-between gap-2">
                    <div className="flex items-center gap-1.5 min-w-0">
                      <span className="font-mono font-bold text-slate-900 text-sm break-all">{req.booking}</span>
                      {canCopyPending && (
                        <button
                          type="button"
                          onClick={() => {
                            const typeStr = req.type === 'Deposit' ? 'CUOC' : req.type === 'Demurrage' ? 'GH' : 'PAYMENT';
                            copyToClipboard(`LONG HOANG ${typeStr} BL ${req.booking} MST 0316113070`, `bk-${req.id}`);
                          }}
                          className={`min-w-[34px] min-h-[34px] flex items-center justify-center rounded-lg border shrink-0 transition-colors ${
                            copiedId === `bk-${req.id}`
                              ? 'text-green-700 bg-green-50 border-green-200'
                              : 'text-slate-500 bg-slate-50 border-slate-200 active:bg-slate-100'
                          }`}
                          title="Copy nội dung chuyển khoản"
                        >
                          {copiedId === `bk-${req.id}` ? <CheckCircle className="w-3.5 h-3.5" /> : <Copy className="w-3.5 h-3.5" />}
                        </button>
                      )}
                    </div>
                  </div>

                  {/* Amount + Copy & Order Status */}
                  <div className="flex items-center justify-between gap-2">
                    <div className="flex items-center gap-1.5 min-w-0">
                      <span className="text-base font-bold text-red-600 tabular-nums tracking-tight truncate">
                        {formatCurrency(req.amount)}
                      </span>
                      {canCopyPending && (
                        <button
                          type="button"
                          onClick={() => copyToClipboard(String(req.amount), `amt-${req.id}`)}
                          className={`min-w-[34px] min-h-[34px] flex items-center justify-center rounded-lg border shrink-0 transition-colors ${
                            copiedId === `amt-${req.id}`
                              ? 'text-green-700 bg-green-50 border-green-200'
                              : 'text-slate-500 bg-slate-50 border-slate-200 active:bg-slate-100'
                          }`}
                          title="Copy số tiền (không dấu)"
                        >
                          {copiedId === `amt-${req.id}` ? <CheckCircle className="w-3.5 h-3.5" /> : <Copy className="w-3.5 h-3.5" />}
                        </button>
                      )}
                    </div>

                    <button
                      type="button"
                      onClick={() => toggleOrderCreated(req.id)}
                      className={`min-h-[36px] px-2.5 py-1.5 rounded-xl text-xs font-bold transition-all border flex items-center gap-1 shrink-0 whitespace-nowrap ${
                        req.isOrderCreated
                          ? 'bg-blue-800 text-white border-blue-900'
                          : 'bg-green-50 text-green-700 border-green-200'
                      }`}
                    >
                      {req.isOrderCreated ? (
                        <><FileCheck className="w-3.5 h-3.5 shrink-0" /> Đã tạo lệnh</>
                      ) : (
                        <><FileText className="w-3.5 h-3.5 shrink-0" /> Chưa tạo lệnh</>
                      )}
                    </button>
                  </div>

                  {/* Invoice File Name */}
                  {req.invoiceFileName && (
                    <div className="text-[11px] text-slate-400 font-mono truncate">
                      {req.invoiceFileName}
                    </div>
                  )}

                  {/* Bottom Action Row */}
                  <div className="grid grid-cols-4 gap-1.5 pt-2 border-t border-slate-100">
                    <button
                      type="button"
                      onClick={() => openFile(req, "invoice")}
                      className="min-h-[40px] bg-blue-50 text-blue-700 px-2 rounded-xl border border-blue-200/80 text-xs font-bold flex items-center justify-center gap-1 active:scale-[0.98] transition-all whitespace-nowrap"
                    >
                      <Eye className="w-3.5 h-3.5 shrink-0" />
                      <span>HĐ</span>
                    </button>

                    <button
                      type="button"
                      onClick={() => handleOpenEdit(req)}
                      className="min-h-[40px] bg-slate-50 text-blue-700 px-2 rounded-xl border border-slate-200 text-xs font-bold flex items-center justify-center gap-1 active:scale-[0.98] transition-all whitespace-nowrap"
                    >
                      <Pencil className="w-3.5 h-3.5 shrink-0" />
                      <span>Sửa</span>
                    </button>

                    <button
                      type="button"
                      onClick={() => initiateComplete(req.id)}
                      className="min-h-[40px] bg-emerald-600 text-white px-2 rounded-xl text-xs font-bold flex items-center justify-center gap-1 active:scale-[0.98] transition-all shadow-sm whitespace-nowrap"
                    >
                      <CheckCircle className="w-3.5 h-3.5 shrink-0" />
                      <span>UNC</span>
                    </button>

                    <button
                      type="button"
                      onClick={() => handleDelete(req.id)}
                      className="min-h-[40px] bg-red-50 text-red-600 px-2 rounded-xl border border-red-200/80 text-xs font-bold flex items-center justify-center gap-1 active:scale-[0.98] transition-all whitespace-nowrap"
                    >
                      <Trash2 className="w-3.5 h-3.5 shrink-0" />
                      <span>Xóa</span>
                    </button>
                  </div>
                </div>
              ))
            ) : (
              <div className="py-8 px-4 text-center text-xs text-slate-400">
                Không có yêu cầu nào đang chờ thanh toán
              </div>
            )}
          </div>

        </div>

        {/* COMPLETED LIST */}
        <div className="glass-panel rounded-2xl overflow-hidden border">

          <div className="bg-emerald-50 px-4 md:px-6 py-3.5 md:py-4 flex flex-col md:flex-row md:flex-wrap md:justify-between md:items-center gap-3">
            <div className="flex flex-col md:flex-row md:items-center md:space-x-3 gap-1.5 md:gap-y-2 min-w-0">
              <h3 className="font-bold uppercase text-emerald-800 text-xs sm:text-sm md:text-base flex items-center min-w-0">
                <CheckCircle className="w-4 h-4 mr-1.5 md:mr-2 text-emerald-600 shrink-0" />
                <span className="truncate">Danh sách đã thanh toán</span>
              </h3>
              {/* Desktop summary badges */}
              <div className="hidden md:flex items-center gap-2">
                <span className="bg-emerald-100 text-emerald-800 px-2.5 py-0.5 rounded-full text-xs font-bold border border-emerald-200 tabular-nums">
                  {completedList.length} / {allCompletedList.length} phiếu
                </span>
                {completedTotalAmount > 0 && (
                  <span className="bg-emerald-600 text-white px-2.5 py-0.5 rounded-full text-xs font-bold shadow-sm tabular-nums">
                    Tổng: {formatCurrency(completedTotalAmount)}
                  </span>
                )}
              </div>
              {/* Mobile unboxed inline summary */}
              <div className="flex md:hidden items-center justify-between gap-2 text-xs">
                <span className="font-semibold text-emerald-800 tabular-nums">
                  {completedList.length} / {allCompletedList.length} phiếu
                </span>
                {completedTotalAmount > 0 && (
                  <span className="font-bold text-emerald-700 tabular-nums">
                    Tổng: {formatCurrency(completedTotalAmount)}
                  </span>
                )}
              </div>
            </div>

            {/* DATE FILTER & SEARCH CONTROLS */}
            <div className="w-full md:w-auto flex flex-col md:flex-row md:items-center gap-2 md:flex-wrap">
              {/* Date Navigation Row */}
              <div className="flex items-center gap-1.5 w-full md:w-auto">
                {/* Prev Day */}
                <button
                  type="button"
                  onClick={() => changeCompletedFilterDay(-1)}
                  className="min-w-[40px] min-h-[40px] md:min-w-0 md:min-h-0 p-1.5 flex items-center justify-center bg-white hover:bg-slate-100 text-slate-600 rounded-xl md:rounded-lg border border-slate-200 shadow-sm transition-colors shrink-0"
                  title="Ngày trước"
                >
                  <ChevronLeft className="w-4 h-4" />
                </button>

                {/* Date Input */}
                <div className="flex-1 md:flex-none min-w-0 flex items-center justify-center md:justify-start gap-1.5 bg-white border border-slate-300 rounded-xl px-2.5 h-10 md:h-auto md:py-1 shadow-sm">
                  <Calendar className="w-3.5 h-3.5 text-emerald-600 shrink-0" />
                  <input
                    type="date"
                    value={completedFilterDate}
                    onChange={e => setCompletedFilterDate(e.target.value)}
                    className="outline-none text-xs font-bold text-slate-700 bg-transparent cursor-pointer min-w-0"
                  />
                </div>

                {/* Next Day */}
                <button
                  type="button"
                  onClick={() => changeCompletedFilterDay(1)}
                  className="min-w-[40px] min-h-[40px] md:min-w-0 md:min-h-0 p-1.5 flex items-center justify-center bg-white hover:bg-slate-100 text-slate-600 rounded-xl md:rounded-lg border border-slate-200 shadow-sm transition-colors shrink-0"
                  title="Ngày sau"
                >
                  <ChevronRight className="w-4 h-4" />
                </button>
              </div>

              {/* Quick Filter + Search Row */}
              <div className="flex items-center gap-1.5 w-full md:w-auto">
                {/* Today Button */}
                <button
                  type="button"
                  onClick={() => setCompletedFilterDate(getTodayDateStr())}
                  className={`h-10 md:h-auto px-3 py-1 rounded-xl text-xs font-bold transition-all border shadow-sm whitespace-nowrap shrink-0 ${
                    completedFilterDate === getTodayDateStr()
                      ? "bg-emerald-600 text-white border-emerald-600"
                      : "bg-white text-slate-700 border-slate-200 hover:bg-slate-100"
                  }`}
                >
                  Hôm nay
                </button>

                {/* All Dates Button */}
                <button
                  type="button"
                  onClick={() => setCompletedFilterDate("")}
                  className={`h-10 md:h-auto px-3 py-1 rounded-xl text-xs font-bold transition-all border shadow-sm whitespace-nowrap shrink-0 ${
                    !completedFilterDate
                      ? "bg-slate-800 text-white border-slate-800"
                      : "bg-white text-slate-700 border-slate-200 hover:bg-slate-100"
                  }`}
                >
                  Tất cả
                </button>

                {/* Search Box */}
                <div className="relative flex-1 md:flex-none min-w-0">
                  <Search className="w-3.5 h-3.5 absolute left-2.5 top-1/2 -translate-y-1/2 text-slate-400 pointer-events-none" />
                  <input
                    type="text"
                    value={completedSearchTerm}
                    onChange={e => setCompletedSearchTerm(e.target.value)}
                    placeholder="Tìm Booking / Line..."
                    className="pl-8 pr-3 h-10 md:h-auto md:py-1 bg-white border border-slate-200 rounded-xl text-xs outline-none focus:border-emerald-500 focus:ring-1 focus:ring-emerald-500 w-full md:w-44 shadow-sm"
                  />
                </div>
              </div>
            </div>
          </div>

          {/* DESKTOP COMPLETED TABLE */}
          <table className="hidden md:table w-full text-sm">
            <thead className="bg-white/40 text-slate-600 text-xs font-bold uppercase">
              <tr>
                <th className="px-6 py-3">Mã Line</th>
                <th className="px-6 py-3">Booking</th>
                <th className="px-6 py-3">Ngày TT</th>
                <th className="px-6 py-3 text-right">Số tiền</th>
                <th className="px-6 py-3 text-center">Loại chi</th>
                <th className="px-6 py-3 text-center">UNC File</th>
                <th className="px-6 py-3 text-center">Chức năng</th>
              </tr>
            </thead>

            <tbody className="divide-y">
              {completedList.length > 0 ? (
                completedList.map(req => (
                  <tr key={req.id} className="hover:bg-white/40">

                    <td className="px-6 py-4">{getLineDisplay(req)}</td>
                    <td className="px-6 py-4">{req.booking}</td>
                    <td className="px-6 py-4 text-slate-600 font-medium">
                        {req.completedAt ? formatDateVN(getPaymentDateStr(req.completedAt)) : '-'}
                    </td>
                    <td className="px-6 py-4 text-right">{formatCurrency(req.amount)}</td>
                    
                    <td className="px-6 py-4 text-center">
                        {getTypeBadge(req.type, effectiveDemurrageIndexMap.get(req.id) ?? req.orderIndex)}
                    </td>

                    <td className="px-6 py-4 text-center">
                      <div
                        onClick={() => openFile(req, "unc")}
                        className="cursor-pointer bg-slate-50 border px-2 py-1 rounded flex items-center justify-center hover:bg-slate-100 transition-colors"
                      >
                        <HardDrive className="w-3.5 h-3.5 text-purple-600 mr-1" />
                        <span className="text-xs font-mono">Xem UNC</span>
                      </div>

                      <div className="text-[9px] text-slate-400 mt-1 max-w-[150px] mx-auto truncate">
                        {req.uncFileName}
                      </div>
                    </td>

                    <td className="px-6 py-4 text-center">
                      <div className="flex justify-center space-x-2">
                        
                        {/* Re-upload UNC Button */}
                        <button
                          onClick={() => initiateComplete(req.id)}
                          className="text-emerald-600 p-2 bg-emerald-50 border border-emerald-100 rounded-lg hover:bg-emerald-100 transition-colors"
                          title="Up lại UNC"
                        >
                          <Upload className="w-4 h-4" />
                        </button>

                        {/* Convert to Job Button (Admin Only) */}
                        {currentUser?.role === 'Admin' && (
                          <button
                            onClick={() => handleOpenConvert(req)}
                            className="text-orange-600 p-2 bg-orange-50 border border-orange-100 rounded-lg hover:bg-orange-100 transition-colors"
                            title="Nhập vào Job"
                          >
                            <FileInput className="w-4 h-4" />
                          </button>
                        )}

                        {/* Sync Button (Admin Only) */}
                        {currentUser?.role === 'Admin' && (
                          <button
                            onClick={() => handleSyncPayment(req)}
                            className="text-teal-600 p-2 bg-teal-50 border border-teal-100 rounded-lg hover:bg-teal-100 transition-colors"
                            title="Đồng bộ vào Booking (Cũ)"
                          >
                            <RefreshCw className="w-4 h-4" />
                          </button>
                        )}

                        <button
                          onClick={() => openFile(req, "invoice")}
                          className="text-blue-600 p-2 hover:bg-blue-50 rounded-lg transition-colors"
                          title="Xem Hóa Đơn"
                        >
                          <Eye className="w-4 h-4" />
                        </button>

                        <button
                          onClick={() => downloadUNC(req)}
                          className="text-purple-700 p-2 bg-purple-50 rounded-lg border hover:bg-purple-100 transition-colors"
                          title="Tải về UNC"
                        >
                          <Download className="w-4 h-4" />
                        </button>

                        <button
                          onClick={() => handleDelete(req.id)}
                          className="text-red-500 p-2 hover:bg-red-50 rounded-lg transition-colors"
                          title="Xóa"
                        >
                          <Trash2 className="w-4 h-4" />
                        </button>

                      </div>
                    </td>

                  </tr>
                ))
              ) : (
                <tr>
                  <td colSpan={7} className="px-6 py-12 text-center text-slate-500">
                    <div className="flex flex-col items-center justify-center space-y-2">
                      <div className="w-12 h-12 bg-slate-100 rounded-full flex items-center justify-center text-slate-400">
                        <Calendar className="w-6 h-6" />
                      </div>
                      <p className="font-semibold text-slate-700 text-sm">
                        {completedFilterDate 
                          ? `Không có thanh toán nào trong ngày ${formatDateVN(completedFilterDate)}`
                          : "Không có dữ liệu thanh toán phù hợp"}
                      </p>
                      <p className="text-xs text-slate-400">
                        {completedSearchTerm 
                          ? "Hãy thử tìm kiếm với từ khóa khác" 
                          : "Chọn ngày khác hoặc bấm 'Tất cả' để xem toàn bộ lịch sử thanh toán"}
                      </p>
                      {completedFilterDate && (
                        <button
                          type="button"
                          onClick={() => setCompletedFilterDate("")}
                          className="mt-2 text-xs font-bold text-emerald-700 bg-emerald-50 hover:bg-emerald-100 border border-emerald-200 px-3 py-1.5 rounded-lg transition-colors"
                        >
                          Xem tất cả các ngày ({allCompletedList.length} phiếu)
                        </button>
                      )}
                    </div>
                  </td>
                </tr>
              )}

            </tbody>
          </table>

          {/* MOBILE COMPLETED LIST */}
          <div className="md:hidden divide-y divide-slate-200/80 bg-white/80">
            {completedList.length > 0 ? (
              completedList.map(req => (
                <div key={req.id} className="p-3.5 space-y-2.5">
                  {/* Top Row: Line · Date & Type */}
                  <div className="flex items-center justify-between gap-2">
                    <div className="flex items-center gap-1.5 min-w-0 text-xs">
                      <span className="truncate">{getLineDisplay(req)}</span>
                      <span className="text-slate-300 shrink-0">·</span>
                      <span className="text-slate-500 font-medium tabular-nums whitespace-nowrap shrink-0">
                        {req.completedAt ? formatDateVN(getPaymentDateStr(req.completedAt)) : '-'}
                      </span>
                    </div>
                    <div className="shrink-0">
                      {getTypeBadge(req.type, effectiveDemurrageIndexMap.get(req.id) ?? req.orderIndex)}
                    </div>
                  </div>

                  {/* Middle Row: Booking & Amount */}
                  <div className="flex items-baseline justify-between gap-3">
                    <span className="font-mono font-bold text-slate-900 text-sm break-all min-w-0">
                      {req.booking}
                    </span>
                    <span className="font-bold text-slate-900 text-sm tabular-nums whitespace-nowrap shrink-0">
                      {formatCurrency(req.amount)}
                    </span>
                  </div>

                  {/* UNC filename caption */}
                  {req.uncFileName && (
                    <div className="text-[11px] text-slate-400 font-mono truncate">
                      {req.uncFileName}
                    </div>
                  )}

                  {/* Action Rows: Files + Management Actions */}
                  <div className="space-y-1.5 pt-2 border-t border-slate-100">
                    {/* File Actions */}
                    <div className="grid grid-cols-3 gap-1.5">
                      <button
                        type="button"
                        onClick={() => openFile(req, "unc")}
                        className="min-h-[38px] bg-slate-50 text-slate-700 border border-slate-200 px-2 rounded-xl text-xs font-bold flex items-center justify-center gap-1 active:scale-[0.98] transition-all whitespace-nowrap"
                      >
                        <HardDrive className="w-3.5 h-3.5 text-purple-600 shrink-0" />
                        <span>Xem UNC</span>
                      </button>

                      <button
                        type="button"
                        onClick={() => openFile(req, "invoice")}
                        className="min-h-[38px] bg-blue-50 text-blue-700 border border-blue-200/80 px-2 rounded-xl text-xs font-bold flex items-center justify-center gap-1 active:scale-[0.98] transition-all whitespace-nowrap"
                      >
                        <Eye className="w-3.5 h-3.5 shrink-0" />
                        <span>Hóa đơn</span>
                      </button>

                      <button
                        type="button"
                        onClick={() => downloadUNC(req)}
                        className="min-h-[38px] bg-purple-50 text-purple-700 border border-purple-200/80 px-2 rounded-xl text-xs font-bold flex items-center justify-center gap-1 active:scale-[0.98] transition-all whitespace-nowrap"
                      >
                        <Download className="w-3.5 h-3.5 shrink-0" />
                        <span>Tải UNC</span>
                      </button>
                    </div>

                    {/* Management Actions */}
                    <div className={`grid ${currentUser?.role === 'Admin' ? 'grid-cols-4' : 'grid-cols-2'} gap-1.5`}>
                      <button
                        type="button"
                        onClick={() => initiateComplete(req.id)}
                        className="min-h-[38px] bg-emerald-50 text-emerald-700 border border-emerald-200/80 px-2 rounded-xl text-xs font-bold flex items-center justify-center gap-1 active:scale-[0.98] transition-all whitespace-nowrap"
                        title="Up lại UNC"
                      >
                        <Upload className="w-3.5 h-3.5 shrink-0" />
                        <span>{currentUser?.role === 'Admin' ? 'Up lại' : 'Up lại UNC'}</span>
                      </button>

                      {currentUser?.role === 'Admin' && (
                        <button
                          type="button"
                          onClick={() => handleOpenConvert(req)}
                          className="min-h-[38px] bg-orange-50 text-orange-700 border border-orange-200/80 px-2 rounded-xl text-xs font-bold flex items-center justify-center gap-1 active:scale-[0.98] transition-all whitespace-nowrap"
                          title="Nhập vào Job"
                        >
                          <FileInput className="w-3.5 h-3.5 shrink-0" />
                          <span>Job</span>
                        </button>
                      )}

                      {currentUser?.role === 'Admin' && (
                        <button
                          type="button"
                          onClick={() => handleSyncPayment(req)}
                          className="min-h-[38px] bg-teal-50 text-teal-700 border border-teal-200/80 px-2 rounded-xl text-xs font-bold flex items-center justify-center gap-1 active:scale-[0.98] transition-all whitespace-nowrap"
                          title="Đồng bộ vào Booking (Cũ)"
                        >
                          <RefreshCw className="w-3.5 h-3.5 shrink-0" />
                          <span>Sync</span>
                        </button>
                      )}

                      <button
                        type="button"
                        onClick={() => handleDelete(req.id)}
                        className="min-h-[38px] bg-red-50 text-red-600 border border-red-200/80 px-2 rounded-xl text-xs font-bold flex items-center justify-center gap-1 active:scale-[0.98] transition-all whitespace-nowrap"
                        title="Xóa"
                      >
                        <Trash2 className="w-3.5 h-3.5 shrink-0" />
                        <span>Xóa</span>
                      </button>
                    </div>
                  </div>
                </div>
              ))
            ) : (
              <div className="px-4 py-10 text-center text-slate-500">
                <div className="flex flex-col items-center justify-center space-y-2">
                  <div className="w-11 h-11 bg-slate-100 rounded-full flex items-center justify-center text-slate-400">
                    <Calendar className="w-5 h-5" />
                  </div>
                  <p className="font-semibold text-slate-700 text-sm">
                    {completedFilterDate 
                      ? `Không có thanh toán nào trong ngày ${formatDateVN(completedFilterDate)}`
                      : "Không có dữ liệu thanh toán phù hợp"}
                  </p>
                  <p className="text-xs text-slate-400">
                    {completedSearchTerm 
                      ? "Hãy thử tìm kiếm với từ khóa khác" 
                      : "Chọn ngày khác hoặc bấm 'Tất cả' để xem toàn bộ lịch sử thanh toán"}
                  </p>
                  {completedFilterDate && (
                    <button
                      type="button"
                      onClick={() => setCompletedFilterDate("")}
                      className="mt-2 min-h-[40px] text-xs font-bold text-emerald-700 bg-emerald-50 active:bg-emerald-100 border border-emerald-200 px-3.5 py-2 rounded-xl transition-colors"
                    >
                      Xem tất cả các ngày ({allCompletedList.length} phiếu)
                    </button>
                  )}
                </div>
              </div>
            )}
          </div>

        </div>

      </div>

      {/* MODAL UPLOAD UNC */}
      {completingId && (
        <div className="fixed inset-0 bg-slate-900/40 backdrop-blur-sm flex items-center justify-center z-50 p-4">

          <div className="bg-white p-5 md:p-6 rounded-2xl shadow-xl w-full max-w-md relative">

            {isUploading && (
              <div className="absolute inset-0 bg-white/80 flex items-center justify-center rounded-2xl z-20">
                <Loader2 className="w-8 h-8 animate-spin text-emerald-600" />
              </div>
            )}

            <div className="flex justify-between items-center mb-5">
              <h3 className="text-base md:text-lg font-bold">
                {requests.find(r => r.id === completingId)?.status === 'completed' ? 'Up lại file UNC' : 'Hoàn tất thanh toán'}
              </h3>
              <button onClick={() => setCompletingId(null)} className="p-1">
                <X className="w-6 h-6 text-slate-500 hover:text-red-500" />
              </button>
            </div>

            <div
              className="border-dashed border-2 border-slate-300 rounded-xl p-8 text-center cursor-pointer hover:bg-slate-50 transition-colors"
              onClick={() => uncInputRef.current?.click()}
            >
              <input
                type="file"
                ref={uncInputRef}
                className="hidden"
                onChange={e => {
                  if (e.target.files) setUncFile(e.target.files[0]);
                }}
              />

              <Upload className="w-8 h-8 mx-auto mb-2 text-slate-400" />

              <p className="font-bold text-slate-700">
                {uncFile ? uncFile.name : "Chọn file UNC"}
              </p>
              <p className="text-xs text-slate-400 mt-1">
                File sẽ được lưu vào Server Storage (E:\ServerData\UNC)
              </p>
            </div>

            <div className="mt-6 flex justify-end space-x-3">
              <button
                onClick={() => setCompletingId(null)}
                className="px-4 py-2 bg-slate-100 text-slate-600 rounded-xl font-bold hover:bg-slate-200 transition-colors"
              >
                Hủy
              </button>

              <button
                onClick={confirmComplete}
                disabled={isUploading}
                className="px-6 py-2 bg-emerald-600 text-white rounded-xl font-bold hover:bg-emerald-700 transition-colors shadow-lg"
              >
                Xác nhận
              </button>
            </div>

          </div>

        </div>
      )}

      {/* MODAL: CONVERT PAYMENT TO JOB */}
      {isConvertModalOpen && createPortal(
        <div className="fixed inset-0 bg-slate-900/70 backdrop-blur-sm z-[100] flex items-center justify-center p-4">
            <div className="bg-white rounded-2xl shadow-2xl w-full max-w-7xl h-[90vh] flex flex-col border border-white/50 animate-in zoom-in-95">
                {/* Header */}
                <div className="px-6 py-4 border-b border-slate-100 flex flex-wrap justify-between items-center gap-3 bg-orange-50 rounded-t-2xl">
                    <div className="flex items-center space-x-3">
                        <div className="p-2 bg-orange-100 text-orange-600 rounded-lg shadow-sm border border-orange-200">
                            <Container className="w-5 h-5" />
                        </div>
                        <div>
                            <h2 className="text-lg font-bold text-slate-800">Nhập Job từ Thanh toán</h2>
                            <p className="text-xs text-slate-500 font-medium">Tạo Job mới dựa trên thông tin Booking</p>
                        </div>
                    </div>
                    <div className="flex items-center gap-2">
                        <button
                            type="button"
                            onClick={handleLoadFromKml}
                            disabled={isLoadingKml}
                            className="px-3.5 py-2 rounded-lg text-xs font-bold text-white bg-indigo-600 hover:bg-indigo-700 disabled:opacity-60 shadow-sm transition-all flex items-center gap-1.5 cursor-pointer"
                            title="Mở System KML → Shipment → tìm theo số Booking → lấy Consol và danh sách Job Code"
                        >
                            {isLoadingKml ? (
                                <Loader2 className="w-3.5 h-3.5 animate-spin" />
                            ) : (
                                <RefreshCw className="w-3.5 h-3.5" />
                            )}
                            {isLoadingKml ? 'Đang load từ KML...' : 'Load dữ liệu KML'}
                        </button>
                        {(!kmlExtVersion || compareSemver(kmlExtVersion, AMIS_EXTENSION_VERSION) < 0) && (
                            <button
                                type="button"
                                onClick={handleDownloadKmlExtension}
                                disabled={isDownloadingKmlExt}
                                className="px-3 py-2 rounded-lg text-xs font-bold text-indigo-700 bg-white border border-indigo-200 hover:bg-indigo-50 transition-all flex items-center gap-1.5 cursor-pointer"
                                title="Tải gói Chrome Extension nội bộ bản mới nhất hỗ trợ KML & AMIS"
                            >
                                <Download className="w-3.5 h-3.5" />
                                {kmlExtVersion ? `Cập nhật Ext v${AMIS_EXTENSION_VERSION}` : `Tải Ext v${AMIS_EXTENSION_VERSION}`}
                            </button>
                        )}
                        <button onClick={() => setIsConvertModalOpen(false)} className="text-slate-400 hover:text-red-500 p-2 rounded-full hover:bg-white transition-all">
                            <X className="w-5 h-5" />
                        </button>
                    </div>
                </div>

                {/* Content */}
                <div className="flex-1 overflow-y-auto p-6 bg-slate-50">
                    {kmlFeedback && (
                        <div
                            className={`mb-4 px-4 py-3 rounded-xl text-xs font-medium flex items-center justify-between gap-3 border ${
                                kmlFeedback.type === 'success'
                                    ? 'bg-emerald-50 border-emerald-200 text-emerald-800'
                                    : kmlFeedback.type === 'error'
                                        ? 'bg-red-50 border-red-200 text-red-700'
                                        : 'bg-indigo-50 border-indigo-200 text-indigo-800'
                            }`}
                        >
                            <div className="flex items-center gap-2">
                                {kmlFeedback.type === 'success' ? (
                                    <CheckCircle className="w-4 h-4 shrink-0 text-emerald-600" />
                                ) : kmlFeedback.type === 'error' ? (
                                    <AlertCircle className="w-4 h-4 shrink-0 text-red-500" />
                                ) : (
                                    <Loader2 className={`w-4 h-4 shrink-0 text-indigo-600 ${isLoadingKml ? 'animate-spin' : ''}`} />
                                )}
                                <span>{kmlFeedback.text}</span>
                            </div>
                            <button
                                type="button"
                                onClick={() => setKmlFeedback(null)}
                                className="text-current/60 hover:text-current p-0.5"
                            >
                                <X className="w-3.5 h-3.5" />
                            </button>
                        </div>
                    )}
                    
                    {/* Common Info Section */}
                    <div className="bg-white p-5 rounded-xl border border-slate-200 shadow-sm mb-5">
                        <h3 className="text-xs font-bold text-slate-500 uppercase tracking-wide mb-3">Thông tin chung (Booking)</h3>
                        <div className="grid grid-cols-1 md:grid-cols-7 gap-3">
                            <div className="md:col-span-1">
                                <label className="block text-[10px] font-bold text-slate-500 mb-1">Tháng</label>
                                <select 
                                    className="w-full p-2 bg-slate-50 border rounded-lg text-sm outline-none focus:ring-2 focus:ring-orange-500"
                                    value={convertData.month}
                                    onChange={(e) => setConvertData(prev => ({...prev, month: e.target.value}))}
                                >
                                    {MONTHS.map(m => <option key={m.value} value={m.value}>{m.label}</option>)}
                                </select>
                            </div>
                            <div className="md:col-span-1">
                                <label className="block text-[10px] font-bold text-slate-500 mb-1">Năm</label>
                                <select 
                                    className="w-full p-2 bg-slate-50 border rounded-lg text-sm outline-none focus:ring-2 focus:ring-orange-500"
                                    value={convertData.year}
                                    onChange={(e) => handleConvertYearChange(Number(e.target.value))}
                                >
                                    {YEARS.map(y => <option key={y} value={y}>{y}</option>)}
                                </select>
                            </div>
                            <div className="md:col-span-2">
                                <label className="block text-[10px] font-bold text-slate-500 mb-1">Booking</label>
                                <input 
                                    type="text" 
                                    value={convertData.booking}
                                    onChange={(e) => setConvertData(prev => ({...prev, booking: e.target.value}))}
                                    className="w-full p-2 bg-slate-50 border rounded-lg text-sm font-bold text-blue-700 outline-none focus:ring-2 focus:ring-orange-500"
                                />
                            </div>
                            <div className="md:col-span-1">
                                <label className="block text-[10px] font-bold text-slate-500 mb-1">Line</label>
                                <select
                                    value={convertData.line}
                                    onChange={e => {
                                        const newLine = e.target.value;
                                        setConvertData(prev => ({
                                            ...prev, 
                                            line: newLine,
                                            transit: ['COSCOHP', 'MSC-HP', 'TSLN'].includes(newLine) ? 'HPH' : prev.transit
                                        }));
                                    }}
                                    className="w-full p-2 bg-slate-50 border rounded-lg text-sm outline-none focus:ring-2 focus:ring-orange-500"
                                >
                                    <option value="">-- Chọn Line --</option>
                                    {lines.map(l => (
                                        <option key={l.id} value={l.code}>{l.code}</option>
                                    ))}
                                </select>
                            </div>
                            <div className="md:col-span-1">
                                <label className="block text-[10px] font-bold text-slate-500 mb-1">Consol</label>
                                <input 
                                    type="text" 
                                    value={convertData.consol}
                                    onChange={(e) => setConvertData(prev => ({...prev, consol: e.target.value}))}
                                    className="w-full p-2 bg-slate-50 border rounded-lg text-sm outline-none focus:ring-2 focus:ring-orange-500"
                                />
                            </div>
                            <div className="md:col-span-1">
                                <label className="block text-[10px] font-bold text-slate-500 mb-1">Transit</label>
                                <select
                                    value={convertData.transit}
                                    onChange={e => setConvertData(prev => ({...prev, transit: e.target.value}))}
                                    className="w-full p-2 bg-slate-50 border rounded-lg text-sm outline-none focus:ring-2 focus:ring-orange-500"
                                >
                                    {TRANSIT_PORTS.map(p => <option key={p} value={p}>{p}</option>)}
                                </select>
                            </div>
                        </div>
                    </div>

                    {/* Job List Section */}
                    <div className="bg-white p-5 rounded-xl border border-slate-200 shadow-sm">
                        <div className="flex justify-between items-center mb-3">
                            <h3 className="text-xs font-bold text-slate-500 uppercase tracking-wide">Chi tiết Job (Container)</h3>
                            <button onClick={handleAddJobRow} className="text-xs bg-orange-100 text-orange-700 px-3 py-1.5 rounded-lg font-bold hover:bg-orange-200 transition-colors flex items-center">
                                <Plus className="w-3 h-3 mr-1" /> Thêm dòng
                            </button>
                        </div>
                        
                        <div className="overflow-x-auto min-h-[200px]">
                            <table className="w-full text-sm text-left">
                                <thead className="bg-slate-50 text-slate-600 font-bold border-b border-slate-200 uppercase text-[10px]">
                                    <tr>
                                        <th className="px-3 py-2 w-[240px]">Job Code</th>
                                        <th className="px-3 py-2 flex-1">Khách hàng</th>
                                        <th className="px-3 py-2 w-20 text-center">20'</th>
                                        <th className="px-3 py-2 w-20 text-center">40'</th>
                                        <th className="px-3 py-2 w-32 text-right">Sell</th>
                                        <th className="px-3 py-2 w-32 text-right">Cost</th>
                                        <th className="px-3 py-2 w-36 text-right">
                                            Amount <span className="text-[9px] font-semibold text-emerald-600 normal-case">(VAT {getConvertVatRate(convertData.year)}%)</span>
                                        </th>
                                        <th className="px-3 py-2 w-32">Invoice</th>
                                        <th className="px-3 py-2 w-10 text-center"></th>
                                    </tr>
                                </thead>
                                <tbody className="divide-y divide-slate-100">
                                    {convertData.jobRows.map((row, idx) => (
                                        <tr key={row.id}>
                                            <td className="px-3 py-2">
                                                <div className="relative flex items-center">
                                                    <input 
                                                        type="text" 
                                                        value={row.jobCode}
                                                        onChange={(e) => handleJobRowChange(row.id, 'jobCode', e.target.value)}
                                                        placeholder="Nhập Job Code"
                                                        className="w-full p-1.5 pr-14 border rounded focus:ring-1 focus:ring-orange-500 outline-none text-sm font-bold text-slate-700"
                                                    />
                                                    <div className="absolute right-1 top-1/2 -translate-y-1/2 flex items-center space-x-1 pr-1 bg-white">
                                                        <button 
                                                            onClick={() => handleAddAdjacentJobRow(row.jobCode, idx)}
                                                            className="p-1 text-slate-400 hover:text-orange-500 transition-colors"
                                                            title="Thêm Job liền kề"
                                                        >
                                                            <Plus className="w-3 h-3" />
                                                        </button>
                                                        <button 
                                                            onClick={() => copyToClipboard(row.jobCode, `jobcode-${row.id}`)}
                                                            className="p-1 text-slate-400 hover:text-blue-600 transition-colors"
                                                            title="Copy Job Code"
                                                        >
                                                            {copiedId === `jobcode-${row.id}` ? <Check className="w-3 h-3 text-green-500" /> : <Copy className="w-3 h-3" />}
                                                        </button>
                                                    </div>
                                                </div>
                                            </td>
                                            <td className="px-3 py-2">
                                                <CustomerRowInput 
                                                    value={row.customerName}
                                                    customers={customers}
                                                    onChange={(text) => {
                                                        handleJobRowCustomerChange(row.id, '', text);
                                                    }}
                                                    onSelect={(id, name) => {
                                                        handleJobRowCustomerChange(row.id, id, name);
                                                    }}
                                                    onAdd={() => handleOpenQuickAddCustomer(row.id)}
                                                />
                                            </td>
                                            <td className="px-3 py-2">
                                                <input 
                                                    type="number" min="0"
                                                    value={row.cont20 === 0 ? '' : row.cont20}
                                                    onChange={(e) => handleJobRowChange(row.id, 'cont20', Number(e.target.value))}
                                                    placeholder="0"
                                                    className="w-full p-1.5 border rounded focus:ring-1 focus:ring-orange-500 outline-none text-center text-sm"
                                                />
                                            </td>
                                            <td className="px-3 py-2">
                                                <input 
                                                    type="number" min="0"
                                                    value={row.cont40 === 0 ? '' : row.cont40}
                                                    onChange={(e) => handleJobRowChange(row.id, 'cont40', Number(e.target.value))}
                                                    placeholder="0"
                                                    className="w-full p-1.5 border rounded focus:ring-1 focus:ring-orange-500 outline-none text-center text-sm"
                                                />
                                            </td>
                                            <td className="px-3 py-2">
                                                <input 
                                                    type="text" 
                                                    value={row.sell === 0 ? '' : new Intl.NumberFormat('en-US').format(row.sell)}
                                                    onChange={(e) => {
                                                        const val = Number(e.target.value.replace(/,/g, ''));
                                                        if(!isNaN(val)) handleJobRowChange(row.id, 'sell', val);
                                                    }}
                                                    placeholder="0"
                                                    className="w-full p-1.5 border rounded focus:ring-1 focus:ring-orange-500 outline-none text-right text-sm font-medium text-blue-600"
                                                />
                                            </td>
                                            <td className="px-3 py-2">
                                                <input 
                                                    type="text" 
                                                    value={row.cost === 0 ? '' : new Intl.NumberFormat('en-US').format(row.cost)}
                                                    onChange={(e) => {
                                                        const val = Number(e.target.value.replace(/,/g, ''));
                                                        if(!isNaN(val)) handleJobRowChange(row.id, 'cost', val);
                                                    }}
                                                    placeholder="0"
                                                    className="w-full p-1.5 border rounded focus:ring-1 focus:ring-orange-500 outline-none text-right text-sm font-medium text-red-600"
                                                />
                                            </td>
                                            <td className="px-3 py-2">
                                                <input 
                                                    type="text" 
                                                    value={row.amount === 0 ? '' : new Intl.NumberFormat('en-US').format(row.amount)}
                                                    onChange={(e) => {
                                                        const val = Number(e.target.value.replace(/,/g, ''));
                                                        if(!isNaN(val)) handleJobRowChange(row.id, 'amount', val);
                                                    }}
                                                    placeholder="0"
                                                    className="w-full p-1.5 border rounded focus:ring-1 focus:ring-orange-500 outline-none text-right text-sm font-bold text-green-600"
                                                />
                                            </td>
                                            <td className="px-3 py-2">
                                                <input
                                                    type="text"
                                                    value={row.localChargeInvoice || ''}
                                                    onChange={(e) => handleJobRowChange(row.id, 'localChargeInvoice', e.target.value)}
                                                    placeholder="Số HĐ"
                                                    className="w-full p-1.5 border rounded focus:ring-1 focus:ring-orange-500 outline-none text-sm"
                                                />
                                            </td>
                                            <td className="px-3 py-2 text-center">
                                                {convertData.jobRows.length > 1 && (
                                                    <button onClick={() => handleRemoveJobRow(row.id)} className="text-slate-300 hover:text-red-500 transition-colors">
                                                        <Trash2 className="w-4 h-4" />
                                                    </button>
                                                )}
                                            </td>
                                        </tr>
                                    ))}
                                </tbody>
                            </table>
                        </div>
                    </div>

                </div>

                {/* Footer */}
                <div className="px-6 py-4 bg-white border-t border-slate-200 rounded-b-2xl flex justify-end space-x-3">
                    <button onClick={() => setIsConvertModalOpen(false)} className="px-5 py-2.5 rounded-lg text-sm font-bold text-slate-700 bg-white border border-slate-300 hover:bg-slate-50 transition-colors">
                        Hủy
                    </button>
                    <button onClick={handleSaveConvert} className="px-5 py-2.5 rounded-lg text-sm font-bold text-white bg-orange-600 hover:bg-orange-700 shadow-md hover:shadow-lg transition-all flex items-center transform active:scale-95 duration-100">
                        <Save className="w-4 h-4 mr-2" /> Lưu / Nhập Job
                    </button>
                </div>
            </div>
        </div>,
        document.body
      )}

      {/* Preview Modal */}
      {previewFile && createPortal(
        <div className="fixed inset-0 z-[9999] flex items-center justify-center bg-slate-900/80 backdrop-blur-sm p-4">
          <div className="bg-white rounded-2xl shadow-2xl w-full max-w-5xl h-[90vh] flex flex-col overflow-hidden animate-in fade-in zoom-in duration-200">
            <div className="flex justify-between items-center gap-3 px-4 md:px-6 py-3 md:py-4 border-b border-slate-100 bg-slate-50/50">
              <h3 className="font-bold text-slate-800 text-sm md:text-lg flex items-center min-w-0">
                <FileText className="w-5 h-5 mr-2 text-indigo-500 shrink-0" />
                <span className="truncate">{previewFile.name}</span>
              </h3>
              <button onClick={() => setPreviewFile(null)} className="text-slate-400 hover:text-slate-600 transition-colors shrink-0 p-1">
                <X className="w-6 h-6" />
              </button>
            </div>
            <div className="flex-1 bg-slate-100 p-4 flex items-center justify-center overflow-hidden">
              {previewFile.name.toLowerCase().endsWith('.pdf') ? (
                <iframe src={previewFile.url} className="w-full h-full rounded-xl border border-slate-200" title="PDF Preview" />
              ) : (
                <div className="w-full h-full flex items-center justify-center overflow-auto bg-white rounded-xl border border-slate-200 p-4">
                  <img src={previewFile.url} alt="Preview" className="max-w-full max-h-full object-contain rounded-xl shadow-sm" />
                </div>
              )}
            </div>
            <div className="px-6 py-4 bg-white border-t border-slate-100 flex justify-end">
              <a 
                href={previewFile.url} 
                download={previewFile.name}
                target="_blank"
                rel="noopener noreferrer"
                className="px-4 py-2 bg-indigo-50 text-indigo-600 hover:bg-indigo-100 rounded-lg font-medium transition-colors flex items-center"
              >
                <Download className="w-4 h-4 mr-2" /> Tải xuống
              </a>
            </div>
          </div>
        </div>,
        document.body
      )}

      {/* Customer Modal for Quick Add */}
      <CustomerModal 
          isOpen={!!quickAddRowId} 
          onClose={() => setQuickAddRowId(null)} 
          onSave={handleSaveQuickCustomer} 
      />

      {/* Edit Request Modal */}
      {editingRequest && createPortal(
        <div className="fixed inset-0 bg-slate-900/60 backdrop-blur-sm z-[9999] flex items-center justify-center p-3 sm:p-4">
          <div className="bg-white rounded-2xl shadow-2xl w-full max-w-lg max-h-[92vh] flex flex-col overflow-hidden animate-in zoom-in-95 duration-200">
            <div className="bg-gradient-to-r from-blue-600 to-indigo-600 px-5 md:px-6 py-3.5 md:py-4 text-white flex justify-between items-center shrink-0">
              <h3 className="font-bold flex items-center gap-2 text-base">
                <Pencil className="w-5 h-5 shrink-0" /> Sửa yêu cầu thanh toán
              </h3>
              <button 
                type="button" 
                onClick={() => setEditingRequest(null)} 
                className="text-white/80 hover:text-white transition-colors p-1"
              >
                <X className="w-5 h-5" />
              </button>
            </div>

            <form onSubmit={handleSaveEdit} className="p-4 sm:p-6 space-y-4 overflow-y-auto">
              {/* Type selection */}
              <div>
                <label className="block text-xs font-bold text-slate-700 mb-1.5">Loại chi</label>
                <div className="grid grid-cols-3 gap-2">
                  {(['Local Charge', 'Deposit', 'Demurrage'] as const).map(t => (
                    <button
                      key={t}
                      type="button"
                      onClick={() => setEditType(t)}
                      className={`py-2 px-3 rounded-xl text-xs font-bold transition-all border ${
                        editType === t
                          ? t === 'Local Charge' ? 'bg-blue-600 text-white border-blue-600 shadow-sm'
                            : t === 'Deposit' ? 'bg-purple-600 text-white border-purple-600 shadow-sm'
                            : 'bg-orange-600 text-white border-orange-600 shadow-sm'
                          : 'bg-slate-50 text-slate-600 hover:bg-slate-100 border-slate-200'
                      }`}
                    >
                      {t}
                    </button>
                  ))}
                </div>
              </div>

              {/* Line code & POD */}
              <div className="grid grid-cols-2 gap-3">
                <div>
                  <label className="block text-xs font-bold text-slate-700 mb-1.5">Mã Line</label>
                  <select
                    value={editLine}
                    onChange={e => setEditLine(e.target.value)}
                    className="w-full px-3 py-2 border border-slate-200 rounded-xl text-sm font-medium focus:ring-2 focus:ring-blue-500 outline-none"
                  >
                    <option value="">-- Chọn Line --</option>
                    {lines.map(l => (
                      <option key={l.id} value={l.code}>{l.code}</option>
                    ))}
                  </select>
                </div>

                {editLine === "MSC" ? (
                  <div>
                    <label className="block text-xs font-bold text-blue-600 mb-1.5">POD (MSC)</label>
                    <div className="flex bg-slate-50 rounded-xl border border-slate-200 p-1 h-[42px] items-center">
                      <button
                        type="button"
                        onClick={() => setEditPod("HCM")}
                        className={`flex-1 h-full rounded-lg text-xs font-bold transition-all ${
                          editPod === "HCM" ? "bg-blue-600 text-white shadow-sm" : "text-slate-500 hover:bg-white"
                        }`}
                      >
                        HCM
                      </button>
                      <button
                        type="button"
                        onClick={() => setEditPod("HPH")}
                        className={`flex-1 h-full rounded-lg text-xs font-bold transition-all ${
                          editPod === "HPH" ? "bg-blue-600 text-white shadow-sm" : "text-slate-500 hover:bg-white"
                        }`}
                      >
                        HPH
                      </button>
                    </div>
                  </div>
                ) : (
                  <div>
                    <label className="block text-xs font-bold text-slate-700 mb-1.5">Trạng thái</label>
                    <div className="px-3 py-2 bg-slate-50 border border-slate-200 rounded-xl text-xs font-semibold text-slate-600 h-[42px] flex items-center">
                      Chờ thanh toán
                    </div>
                  </div>
                )}
              </div>

              {/* Booking */}
              <div>
                <label className="block text-xs font-bold text-slate-700 mb-1.5">Số Booking / BL</label>
                <input
                  type="text"
                  value={editBooking}
                  onChange={e => setEditBooking(e.target.value)}
                  className="w-full px-3 py-2 border border-slate-200 rounded-xl text-sm font-medium focus:ring-2 focus:ring-blue-500 outline-none uppercase font-mono"
                  placeholder="Nhập Booking..."
                />
              </div>

              {/* Amount */}
              <div>
                <label className="block text-xs font-bold text-slate-700 mb-1.5">Số tiền (VNĐ)</label>
                <input
                  type="text"
                  value={editAmount ? new Intl.NumberFormat().format(editAmount) : ""}
                  onChange={e => {
                    const val = e.target.value.replace(/[,.]/g, "");
                    const v = Number(val);
                    if (!isNaN(v)) setEditAmount(v);
                  }}
                  className="w-full px-3 py-2 border border-slate-200 rounded-xl text-sm font-bold text-red-600 text-right focus:ring-2 focus:ring-blue-500 outline-none font-mono"
                  placeholder="0"
                />
              </div>

              {/* Invoice File */}
              <div>
                <label className="block text-xs font-bold text-slate-700 mb-1.5">File Hóa Đơn (Tùy chọn)</label>
                <input
                  type="file"
                  ref={editFileInputRef}
                  className="hidden"
                  onChange={e => {
                    if (e.target.files && e.target.files[0]) {
                      setEditInvoiceFile(e.target.files[0]);
                    }
                  }}
                />
                <div className="flex flex-wrap items-center gap-2">
                  <button
                    type="button"
                    onClick={() => editFileInputRef.current?.click()}
                    className="px-3 py-2 bg-slate-100 hover:bg-slate-200 text-slate-700 rounded-xl text-xs font-bold transition-colors flex items-center gap-1.5 shrink-0"
                  >
                    <Upload className="w-3.5 h-3.5" />
                    {editInvoiceFile ? "Đổi file khác" : "Thay thế file"}
                  </button>
                  <span className="text-xs text-slate-500 truncate flex-1 min-w-[120px] font-mono">
                    {editInvoiceFile ? editInvoiceFile.name : (editingRequest.invoiceFileName || 'Chưa có file')}
                  </span>
                  {editingRequest.invoiceFileName && !editInvoiceFile && (
                    <button
                      type="button"
                      onClick={() => openFile(editingRequest, "invoice")}
                      className="px-2.5 py-1.5 bg-blue-50 text-blue-600 hover:bg-blue-100 rounded-lg text-xs font-bold transition-colors shrink-0"
                    >
                      Xem file cũ
                    </button>
                  )}
                </div>
              </div>

              {/* Action Buttons */}
              <div className="flex justify-end gap-3 pt-4 border-t border-slate-100">
                <button
                  type="button"
                  onClick={() => setEditingRequest(null)}
                  className="px-4 py-2 bg-slate-100 hover:bg-slate-200 text-slate-600 rounded-xl font-bold text-sm transition-colors"
                >
                  Hủy
                </button>
                <button
                  type="submit"
                  disabled={isSavingEdit}
                  className="px-5 py-2 bg-blue-600 hover:bg-blue-700 text-white rounded-xl font-bold text-sm transition-colors flex items-center gap-2 shadow-md hover:shadow-lg active:scale-95 duration-100"
                >
                  {isSavingEdit ? <Loader2 className="w-4 h-4 animate-spin" /> : <Save className="w-4 h-4" />}
                  Lưu thay đổi
                </button>
              </div>
            </form>
          </div>
        </div>,
        document.body
      )}

    </div>
  );
};
