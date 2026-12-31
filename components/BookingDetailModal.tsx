
import React, { useState, useEffect, useRef, useMemo } from 'react';
import { createPortal } from 'react-dom';
import { BookingSummary, BookingCostDetails, BookingExtensionCost, BookingDeposit, JobData } from '../types';
import { Ship, X, Save, Plus, Trash2, LayoutGrid, FileText, Anchor, Copy, Check, Calendar, FileUp, Eye, ExternalLink, Calculator, RefreshCw, Paperclip, Loader2, Sparkles, CreditCard, Banknote, Edit2, Layers, Lock, Unlock, Target, CloudUpload, Download, AlertCircle } from 'lucide-react';
import { formatDateVN, parseDateVN } from '../utils';
import axios from 'axios';
import { extractInvoiceDataDirect, getGeminiApiKey } from '../utils/geminiDirectApi';
import { AMIS_EXTENSION_VERSION, downloadAmisExtensionZip } from '../utils/amisExtensionGenerator';

interface BookingDetailModalProps {
  booking: BookingSummary;
  onClose: () => void;
  onSave: (data: BookingCostDetails, shouldClose?: boolean) => void;
  zIndex?: string;
  onViewJob?: (jobId: string) => void;
  onViewPayment?: (docNo: string, type: 'local' | 'deposit' | 'extension') => void;
  onBatchUpdateJobs?: (updatedJobs: JobData[]) => void;
}

const BACKEND_URL = "https://api.kimberry.id.vn";

// --- COMPACT COMPONENTS ---

const Input = (props: React.InputHTMLAttributes<HTMLInputElement>) => (
  <input
    {...props}
    value={props.value ?? ''}
    className={`w-full px-2 bg-white border border-slate-200 rounded text-xs text-slate-800 
      focus:outline-none focus:ring-1 focus:ring-blue-500 focus:border-blue-500
      disabled:bg-slate-50 disabled:text-slate-400 transition-all h-8 placeholder-slate-300 ${props.className || ''}`}
  />
);

const DateInput = ({ value, name, onChange, className, disabled }:{
  value: string;
  name?: string;
  onChange: (e: React.ChangeEvent<HTMLInputElement>) => void;
  className?: string;
  disabled?: boolean;
}) => {
  const [displayValue, setDisplayValue] = useState('');

  useEffect(() => {
    setDisplayValue(formatDateVN(value));
  }, [value]);

  const triggerChange = (newVal: string) => {
    const e = { target: { name, value: newVal } } as React.ChangeEvent<HTMLInputElement>;
    onChange(e);
  };

  const handleBlur = () => {
    if (!displayValue) { 
      if (value) triggerChange(''); 
      return;
    }
    const parsed = parseDateVN(displayValue);
    if (parsed) triggerChange(parsed);
    else setDisplayValue(formatDateVN(value));
  };

  return (
    <div className={`relative w-full h-8 ${className || ''}`}>
      <input
        type="text"
        value={displayValue}
        onChange={(e) => setDisplayValue(e.target.value)}
        onBlur={handleBlur}
        placeholder="dd/mm/yyyy"
        disabled={disabled}
        className="w-full px-2 bg-white border border-slate-200 rounded text-xs text-slate-800 
        focus:outline-none focus:ring-1 focus:ring-blue-500 focus:border-blue-500 pr-8 h-full disabled:bg-slate-50 disabled:text-slate-400"
      />
      <div className="absolute right-0 top-0 h-full w-8 flex items-center justify-center pointer-events-none">
        <Calendar className="w-3.5 h-3.5 text-slate-400" />
      </div>
      <input 
          type="date"
          value={value || ''}
          onChange={(e) => triggerChange(e.target.value)}
          disabled={disabled}
          className="absolute inset-0 opacity-0 cursor-pointer z-10 disabled:cursor-default"
        />
    </div>
  );
};

const MoneyInput: React.FC<{
  value: number;
  name?: string;
  onChange: (name: string, val: number) => void;
  readOnly?: boolean;
  disabled?: boolean;
  className?: string;
  placeholder?: string;
}> = ({ value, name, onChange, readOnly, disabled, className, placeholder }) => {
  const handleChange = (e: React.ChangeEvent<HTMLInputElement>) => {
    const raw = e.target.value.replace(/[,.]/g, '');
    const num = Number(raw);
    if (!isNaN(num)) {
      onChange(name || '', num);
    }
  };

  return (
    <input
      type="text"
      value={value === 0 && !readOnly ? '' : new Intl.NumberFormat('en-US').format(value || 0)}
      onChange={handleChange}
      readOnly={readOnly}
      disabled={disabled}
      placeholder={placeholder || "0"}
      className={`w-full px-2 border border-slate-200 rounded text-xs focus:outline-none focus:ring-1 focus:ring-blue-500 text-right font-semibold h-8 ${readOnly || disabled ? 'bg-slate-50 text-slate-500' : 'bg-white text-blue-700'} ${className || ''}`}
    />
  );
};

const Label = ({ children }: { children?: React.ReactNode }) => (
  <label className="block text-[10px] font-bold text-slate-500 uppercase mb-0.5 ml-0.5 tracking-wide">{children}</label>
);

const SectionHeader = ({ icon: Icon, title, rightContent, color = "text-slate-700" }: any) => (
  <div className="flex justify-between items-center mb-3 pb-2 border-b border-slate-100">
    <h3 className={`text-xs font-bold uppercase flex items-center ${color}`}>
      <Icon className="w-3.5 h-3.5 mr-1.5" /> {title}
    </h3>
    {rightContent}
  </div>
);

// --- ATTACHMENT ROW COMPONENT ---
const AttachmentRow = ({ 
    hasInvoice, 
    fileUrl, 
    fileName, 
    onUpload, 
    onDelete, 
    isUploading,
    onAnalyze,
    isAnalyzing,
    onPreview
}: { 
    hasInvoice?: boolean, 
    fileUrl?: string, 
    fileName?: string, 
    onUpload: () => void, 
    onDelete: () => void,
    isUploading: boolean,
    onAnalyze?: () => void,
    isAnalyzing?: boolean,
    onPreview?: (url: string, name: string) => void
}) => {
    if (hasInvoice === false) return null; // Don't show if "Chưa HĐ"

    return (
        <div className="col-span-12 mt-1 px-3 py-1.5 bg-slate-50/50 rounded border border-slate-200 border-dashed flex items-center justify-between">
            <div className="flex items-center gap-2 overflow-hidden">
                <Paperclip className="w-3 h-3 text-slate-400 shrink-0" />
                {fileUrl ? (
                    <button onClick={() => onPreview && onPreview(fileUrl, fileName || 'Document')} className="text-xs text-blue-600 hover:underline font-medium flex items-center truncate text-left">
                        {fileName || "Xem file đính kèm"}
                    </button>
                ) : (
                    <span className="text-[10px] text-slate-400 italic">Chưa có file đính kèm</span>
                )}
            </div>
            <div className="flex items-center gap-2 shrink-0">
                {fileUrl && onAnalyze && (
                    <button
                        type="button"
                        onClick={onAnalyze}
                        disabled={isAnalyzing}
                        className="text-[10px] bg-purple-50 border border-purple-200 px-2 py-0.5 rounded hover:bg-purple-100 text-purple-600 flex items-center transition-colors disabled:opacity-50"
                        title="AI tự động đọc hóa đơn"
                    >
                        {isAnalyzing ? <Loader2 className="w-3 h-3 animate-spin" /> : <Sparkles className="w-3 h-3 mr-1" />}
                        AI Read
                    </button>
                )}
                {!fileUrl && (
                    <button 
                        type="button"
                        onClick={onUpload}
                        disabled={isUploading}
                        className="text-[10px] bg-white border border-slate-300 px-2 py-0.5 rounded hover:bg-blue-50 text-slate-600 flex items-center transition-colors disabled:opacity-50"
                    >
                        {isUploading ? <Loader2 className="w-3 h-3 animate-spin" /> : <FileUp className="w-3 h-3 mr-1" />}
                        {isUploading ? "..." : "Đính kèm"}
                    </button>
                )}
                {fileUrl && (
                    <button 
                        type="button" 
                        onClick={onDelete} 
                        className="text-slate-400 hover:text-red-500 p-1 rounded hover:bg-white"
                        title="Xóa file"
                    >
                        <Trash2 className="w-3 h-3"/>
                    </button>
                )}
            </div>
        </div>
    );
};

export const BookingDetailModal: React.FC<BookingDetailModalProps> = ({ booking, onClose, onSave, onViewJob, zIndex, onViewPayment, onBatchUpdateJobs }) => {

  const [localCharge, setLocalCharge] = useState({
    ...booking.costDetails.localCharge,
    hasInvoice: booking.costDetails.localCharge.hasInvoice ?? true
  });

  const [selectedViewLCId, setSelectedViewLCId] = useState<string | null>(null);

  const [additionalLocalCharges, setAdditionalLocalCharges] = useState<BookingExtensionCost[]>(
    booking.costDetails.additionalLocalCharges || []
  );

  const [extensionCosts, setExtensionCosts] = useState<BookingExtensionCost[]>(
    booking.costDetails.extensionCosts || []
  );

  const [deposits, setDeposits] = useState<BookingDeposit[]>(booking.costDetails.deposits || []);

  const [manualDemurragePaid, setManualDemurragePaid] = useState<number | undefined>(booking.costDetails.manualDemurragePaid);
  const [mscRefundToMB, setMscRefundToMB] = useState<number | undefined>(booking.costDetails.mscRefundToMB);
  const [mscNote, setMscNote] = useState<string>(booking.costDetails.mscNote || '');

  const [vatMode, setVatMode] = useState<'pre' | 'post'>('post');
  const [copiedId, setCopiedId] = useState<string | null>(null);

  const [isEditingDemurragePaid, setIsEditingDemurragePaid] = useState(false);
  const [isEditingMscRefund, setIsEditingMscRefund] = useState(false);

  // FILE UPLOAD & PREVIEW STATE
  const [uploadTarget, setUploadTarget] = useState<{ type: 'MAIN' | 'ADDITIONAL' | 'EXTENSION', id?: string } | null>(null);
  const [isUploading, setIsUploading] = useState(false);
  const [previewFileUrl, setPreviewFileUrl] = useState<{url: string, name: string} | null>(null);
  const fileInputRef = useRef<HTMLInputElement>(null);

  // AI Analysis State
  const [isAnalyzing, setIsAnalyzing] = useState(false); // For Main LC
  const [analyzingId, setAnalyzingId] = useState<string | null>(null); // For Specific Rows (Extension/Additional)

  // KML Upload Cost (Internal Chrome Extension) State
  const [kmlExtVersion, setKmlExtVersion] = useState<string | null>(null);
  const [isUploadingKmlCost, setIsUploadingKmlCost] = useState(false);
  const [isDownloadingKmlExt, setIsDownloadingKmlExt] = useState(false);
  const [kmlCostFeedback, setKmlCostFeedback] = useState<{ type: 'info' | 'success' | 'error'; text: string } | null>(null);
  const [kmlReviewReport, setKmlReviewReport] = useState<{
    consols: string[];
    stoppedZeroCost: boolean;
    stoppedJobCode?: string;
    stoppedConsol?: string;
    savedCount: number;
    totalBookingJobs: number;
    rows: Array<{
      jobCode: string;
      consol: string;
      inBooking: boolean;
      oldSell: number;
      kmlSell: number | null;
      sellFound: boolean;
      sellChanged: boolean;
      oldCost: number;
      kmlCost: number | null;
      costFound: boolean;
      costChanged: boolean;
      costSource?: string;
      sellSource?: string;
      status:
        | 'updated_both'
        | 'updated_cost'
        | 'updated_sell'
        | 'unchanged'
        | 'zero_cost_stopped'
        | 'not_found_kml'
        | 'unreadable'
        | 'extra_kml_job';
    }>;
  } | null>(null);
  const [isKmlReviewOpen, setIsKmlReviewOpen] = useState(false);
  const isMountedRef = useRef(true);

  const compareSemver = (v1: string, v2: string) => {
    const a = v1.split('.').map((n) => parseInt(n, 10) || 0);
    const b = v2.split('.').map((n) => parseInt(n, 10) || 0);
    for (let i = 0; i < Math.max(a.length, b.length); i++) {
      const diff = (a[i] || 0) - (b[i] || 0);
      if (diff !== 0) return diff;
    }
    return 0;
  };

  useEffect(() => {
    isMountedRef.current = true;
    const handlePong = (event: MessageEvent) => {
      if (event.source !== window || !event.data || event.data.type !== 'KIMBERRY_AMIS_PONG') return;
      if (event.data.version) setKmlExtVersion(String(event.data.version));
    };
    window.addEventListener('message', handlePong);
    const attrVer = document.documentElement.getAttribute('data-kimberry-amis-ext');
    if (attrVer) setKmlExtVersion(attrVer);
    window.postMessage({ type: 'KIMBERRY_AMIS_PING' }, '*');
    return () => {
      isMountedRef.current = false;
      window.removeEventListener('message', handlePong);
    };
  }, []);

  const handleDownloadKmlExtension = async () => {
    try {
      setIsDownloadingKmlExt(true);
      await downloadAmisExtensionZip();
      setKmlCostFeedback({
        type: 'info',
        text: `Đã tải gói Extension v${AMIS_EXTENSION_VERSION} (.zip). Giải nén đè lên thư mục Extension cũ, bấm Tải lại (↻) trên chrome://extensions rồi F5 lại trang Kimberry và KML.`
      });
    } catch (err: any) {
      setKmlCostFeedback({
        type: 'error',
        text: err?.message || 'Không thể tải gói Extension ZIP.'
      });
    } finally {
      setIsDownloadingKmlExt(false);
    }
  };

  const fetchSingleConsolCostFromKml = (consolCode: string) => {
    return new Promise<{
      ok: boolean;
      stoppedZeroCost?: boolean;
      stoppedJobCode?: string;
      error?: string;
      jobs?: Array<{
        jobCode: string;
        cost: number;
        costFound: boolean;
        costSource?: string;
        sell: number;
        sellFound: boolean;
        sellSource?: string;
      }>;
    }>((resolve) => {
      const requestId = `kb_kml_cost_${Date.now()}_${Math.random().toString(36).slice(2, 8)}`;
      let settled = false;

      const cleanup = () => {
        window.clearTimeout(timeoutId);
        window.removeEventListener('message', handleProgress);
        window.removeEventListener('message', handleResult);
      };

      const handleProgress = (event: MessageEvent) => {
        if (event.source !== window || !event.data || event.data.type !== 'KIMBERRY_KML_PROGRESS') return;
        if (event.data.requestId && event.data.requestId !== requestId) return;
        if (settled || !isMountedRef.current) return;
        if (event.data.text) {
          setKmlCostFeedback({ type: 'info', text: String(event.data.text) });
        }
      };

      const handleResult = (event: MessageEvent) => {
        if (event.source !== window || !event.data || event.data.type !== 'KIMBERRY_KML_LOAD_RESULT') return;
        if (event.data.requestId && event.data.requestId !== requestId) return;
        if (settled) return;
        settled = true;
        cleanup();

        const rawJobs = Array.isArray(event.data.jobs) ? event.data.jobs : [];
        const parsedJobs = rawJobs
          .map((j: any) => ({
            jobCode: String(j?.jobCode || '').trim(),
            cost: Math.max(0, Math.round(Number(j?.cost) || 0)),
            costFound: Boolean(j?.costFound),
            costSource: String(j?.costSource || ''),
            sell: Math.max(0, Math.round(Number(j?.sell) || 0)),
            sellFound: Boolean(j?.sellFound),
            sellSource: String(j?.sellSource || '')
          }))
          .filter((j: { jobCode: string }) => Boolean(j.jobCode));

        if (!event.data.ok) {
          resolve({
            ok: false,
            stoppedZeroCost: Boolean(event.data.stoppedZeroCost),
            stoppedJobCode: String(event.data.stoppedJobCode || ''),
            error: event.data.error || 'Không tải được Cost từ System KML.',
            jobs: parsedJobs
          });
          return;
        }

        resolve({
          ok: true,
          stoppedZeroCost: Boolean(event.data.stoppedZeroCost),
          stoppedJobCode: String(event.data.stoppedJobCode || ''),
          jobs: parsedJobs
        });
      };

      const timeoutId = window.setTimeout(() => {
        if (settled) return;
        settled = true;
        cleanup();
        resolve({
          ok: false,
          error: 'Hết thời gian chờ phản hồi từ System KML. Hãy kiểm tra tab http://kml.kimberryline.com/desktop/index đã đăng nhập và F5 lại cả hai tab.'
        });
      }, 180000);

      window.addEventListener('message', handleProgress);
      window.addEventListener('message', handleResult);
      window.postMessage(
        {
          type: 'KIMBERRY_KML_LOAD',
          requestId,
          booking: booking.bookingId,
          consol: consolCode,
          searchField: 'consol_no',
          mode: 'booking_cost'
        },
        '*'
      );
    });
  };

  const handleUploadCostFromKml = async () => {
    if (!onBatchUpdateJobs) return;

    const consolList: string[] = Array.from(
      new Set<string>(booking.jobs.map((j) => String(j.consol || '').trim()).filter(Boolean))
    );

    if (consolList.length === 0) {
      setKmlCostFeedback({
        type: 'error',
        text: 'Booking này chưa có số Consol trên các Job nên chưa thể tìm theo consol_no trên System KML.'
      });
      return;
    }

    const latestVer = document.documentElement.getAttribute('data-kimberry-amis-ext') || kmlExtVersion;
    if (latestVer && latestVer !== kmlExtVersion) setKmlExtVersion(latestVer);

    if (!latestVer || compareSemver(latestVer, AMIS_EXTENSION_VERSION) < 0) {
      setKmlCostFeedback({
        type: 'error',
        text: latestVer
          ? `Extension hiện tại (v${latestVer}) cần cập nhật lên v${AMIS_EXTENSION_VERSION} để đọc chính xác VND Cost / VND Sell và dừng khi VND cost = 0. Hãy bấm "Cập nhật Ext v${AMIS_EXTENSION_VERSION}", giải nén đè rồi bấm Tải lại (↻) trên chrome://extensions và F5 trang này.`
          : `Chưa phát hiện Extension nội bộ trên Chrome. Hãy bấm "Tải Ext v${AMIS_EXTENSION_VERSION}", cài vào chrome://extensions rồi F5 trang này.`
      });
      return;
    }

    setIsUploadingKmlCost(true);
    setKmlReviewReport(null);
    setIsKmlReviewOpen(false);
    setKmlCostFeedback({
      type: 'info',
      text: `Đang truy cập System KML (Shipment) tìm consol_no = ${consolList[0]} để lấy VND Cost & VND Sell (Billing POD)...`
    });

    try {
      const scrapedByJobCode = new Map<
        string,
        {
          jobCode: string;
          consol: string;
          cost: number;
          costFound: boolean;
          costSource?: string;
          sell: number;
          sellFound: boolean;
          sellSource?: string;
        }
      >();
      const errors: string[] = [];
      let stoppedZeroCost = false;
      let stoppedJobCode = '';
      let stoppedConsol = '';

      for (let i = 0; i < consolList.length; i++) {
        const cCode = consolList[i];
        if (consolList.length > 1 && isMountedRef.current) {
          setKmlCostFeedback({
            type: 'info',
            text: `Đang tìm Consol ${i + 1}/${consolList.length}: ${cCode} trên System KML...`
          });
        }
        const res = await fetchSingleConsolCostFromKml(cCode);

        (res.jobs || []).forEach((item) => {
          const key = item.jobCode.trim().toUpperCase();
          if (key) {
            scrapedByJobCode.set(key, {
              jobCode: item.jobCode,
              consol: cCode,
              cost: item.cost,
              costFound: item.costFound,
              costSource: item.costSource,
              sell: item.sell,
              sellFound: item.sellFound,
              sellSource: item.sellSource
            });
          }
        });

        const zeroCostItem = (res.jobs || []).find((item) => item.costFound && item.cost === 0);
        if (res.stoppedZeroCost || zeroCostItem) {
          stoppedZeroCost = true;
          stoppedJobCode = res.stoppedJobCode || zeroCostItem?.jobCode || '';
          stoppedConsol = cCode;
          break;
        }

        if (!res.ok) {
          errors.push(`${cCode}: ${res.error || 'Lỗi không xác định'}`);
          continue;
        }
      }

      if (!isMountedRef.current) return;

      if (scrapedByJobCode.size === 0 && !stoppedZeroCost) {
        setKmlCostFeedback({
          type: 'error',
          text: errors.length > 0 ? errors.join(' | ') : 'Không đọc được danh sách Job nào từ System KML.'
        });
        return;
      }

      // Build complete review rows for ALL jobs in Booking + any extra jobs returned by KML
      const bookingJobKeys = new Set<string>();
      const reviewRows: Array<{
        jobCode: string;
        consol: string;
        inBooking: boolean;
        oldSell: number;
        kmlSell: number | null;
        sellFound: boolean;
        sellChanged: boolean;
        oldCost: number;
        kmlCost: number | null;
        costFound: boolean;
        costChanged: boolean;
        costSource?: string;
        sellSource?: string;
        status:
          | 'updated_both'
          | 'updated_cost'
          | 'updated_sell'
          | 'unchanged'
          | 'zero_cost_stopped'
          | 'not_found_kml'
          | 'unreadable'
          | 'extra_kml_job';
      }> = [];

      const updatedJobs: JobData[] = [];
      const unmatchedCodes: string[] = [];
      const unreadableCostCodes: string[] = [];
      const sellUpdatedCodes: string[] = [];

      booking.jobs.forEach((job) => {
        const key = String(job.jobCode || '').trim().toUpperCase();
        bookingJobKeys.add(key);
        const hit = scrapedByJobCode.get(key);
        const oldSell = Math.round(Number(job.sell) || 0);
        const oldCost = Math.round(Number(job.cost) || 0);

        if (!hit) {
          unmatchedCodes.push(job.jobCode);
          reviewRows.push({
            jobCode: job.jobCode,
            consol: job.consol || '',
            inBooking: true,
            oldSell,
            kmlSell: null,
            sellFound: false,
            sellChanged: false,
            oldCost,
            kmlCost: null,
            costFound: false,
            costChanged: false,
            status: 'not_found_kml'
          });
          return;
        }

        const kmlSell = hit.sellFound ? Math.max(0, Math.round(Number(hit.sell) || 0)) : null;
        const kmlCost = hit.costFound ? Math.max(0, Math.round(Number(hit.cost) || 0)) : null;
        const isZeroCostHit = hit.costFound && kmlCost === 0;
        const sellChanged = hit.sellFound && kmlSell !== null && kmlSell !== oldSell;
        const costChanged = hit.costFound && kmlCost !== null && kmlCost !== oldCost;

        if (stoppedZeroCost) {
          reviewRows.push({
            jobCode: job.jobCode,
            consol: hit.consol || job.consol || '',
            inBooking: true,
            oldSell,
            kmlSell,
            sellFound: hit.sellFound,
            sellChanged,
            oldCost,
            kmlCost,
            costFound: hit.costFound,
            costChanged,
            costSource: hit.costSource,
            sellSource: hit.sellSource,
            status: isZeroCostHit ? 'zero_cost_stopped' : 'unchanged'
          });
          return;
        }

        if (!hit.costFound && !sellChanged) {
          unreadableCostCodes.push(job.jobCode);
          reviewRows.push({
            jobCode: job.jobCode,
            consol: hit.consol || job.consol || '',
            inBooking: true,
            oldSell,
            kmlSell,
            sellFound: hit.sellFound,
            sellChanged: false,
            oldCost,
            kmlCost,
            costFound: false,
            costChanged: false,
            costSource: hit.costSource,
            sellSource: hit.sellSource,
            status: 'unreadable'
          });
          return;
        }

        const nextCost = hit.costFound && kmlCost !== null ? kmlCost : oldCost;
        const nextSell = sellChanged && kmlSell !== null ? kmlSell : oldSell;

        if (sellChanged) {
          sellUpdatedCodes.push(job.jobCode);
        }

        updatedJobs.push({
          ...job,
          cost: nextCost,
          sell: nextSell,
          profit: nextSell - nextCost
        });

        reviewRows.push({
          jobCode: job.jobCode,
          consol: hit.consol || job.consol || '',
          inBooking: true,
          oldSell,
          kmlSell,
          sellFound: hit.sellFound,
          sellChanged,
          oldCost,
          kmlCost,
          costFound: hit.costFound,
          costChanged,
          costSource: hit.costSource,
          sellSource: hit.sellSource,
          status:
            costChanged && sellChanged
              ? 'updated_both'
              : costChanged
                ? 'updated_cost'
                : sellChanged
                  ? 'updated_sell'
                  : 'unchanged'
        });
      });

      // Append any extra jobs returned by KML that were not in this Booking
      scrapedByJobCode.forEach((hit, key) => {
        if (bookingJobKeys.has(key)) return;
        const kmlSell = hit.sellFound ? Math.max(0, Math.round(Number(hit.sell) || 0)) : null;
        const kmlCost = hit.costFound ? Math.max(0, Math.round(Number(hit.cost) || 0)) : null;
        const isZeroCostHit = hit.costFound && kmlCost === 0;
        reviewRows.push({
          jobCode: hit.jobCode,
          consol: hit.consol || '',
          inBooking: false,
          oldSell: 0,
          kmlSell,
          sellFound: hit.sellFound,
          sellChanged: false,
          oldCost: 0,
          kmlCost,
          costFound: hit.costFound,
          costChanged: false,
          costSource: hit.costSource,
          sellSource: hit.sellSource,
          status: isZeroCostHit ? 'zero_cost_stopped' : 'extra_kml_job'
        });
      });

      // STOP ALL immediately if VND cost = 0 was detected — do NOT update any job
      if (stoppedZeroCost) {
        setKmlReviewReport({
          consols: consolList,
          stoppedZeroCost: true,
          stoppedJobCode,
          stoppedConsol,
          savedCount: 0,
          totalBookingJobs: booking.jobs.length,
          rows: reviewRows
        });
        setIsKmlReviewOpen(true);
        setKmlCostFeedback({
          type: 'error',
          text: `Đã dừng tất cả: Job ${stoppedJobCode || '(không rõ)'} (Consol ${stoppedConsol}) có VND cost = 0 tại Billing POD. Chưa cập nhật dữ liệu nào vào Booking.`
        });
        return;
      }

      if (updatedJobs.length === 0) {
        setKmlReviewReport({
          consols: consolList,
          stoppedZeroCost: false,
          savedCount: 0,
          totalBookingJobs: booking.jobs.length,
          rows: reviewRows
        });
        setIsKmlReviewOpen(true);
        const reasonParts: string[] = [];
        if (unreadableCostCodes.length > 0) {
          reasonParts.push(`Chưa đọc được dòng "VND cost:" trong Billing POD cho ${unreadableCostCodes.join(', ')}`);
        }
        if (unmatchedCodes.length > 0) {
          reasonParts.push(`Không khớp Job Code (${unmatchedCodes.join(', ')}) với dữ liệu KML`);
        }
        setKmlCostFeedback({
          type: 'error',
          text: reasonParts.length > 0 ? reasonParts.join('. ') : 'Không có Job nào được cập nhật Cost từ KML.'
        });
        return;
      }

      onBatchUpdateJobs(updatedJobs);

      setKmlReviewReport({
        consols: consolList,
        stoppedZeroCost: false,
        savedCount: updatedJobs.length,
        totalBookingJobs: booking.jobs.length,
        rows: reviewRows
      });
      setIsKmlReviewOpen(true);

      const totalUpdatedCost = updatedJobs.reduce((sum, j) => sum + (j.cost || 0), 0);
      const notes: string[] = [];
      if (sellUpdatedCodes.length > 0) {
        notes.push(`Đã đồng bộ lại Sell (Doanh thu) cho ${sellUpdatedCodes.length} Job: ${sellUpdatedCodes.join(', ')}`);
      }
      if (unmatchedCodes.length > 0) notes.push(`Chưa thấy trên KML: ${unmatchedCodes.join(', ')}`);
      if (unreadableCostCodes.length > 0) notes.push(`Chưa đọc được VND cost: ${unreadableCostCodes.join(', ')}`);
      if (errors.length > 0) notes.push(errors.join('; '));

      setKmlCostFeedback({
        type: 'success',
        text:
          `Đã cập nhật & lưu Cost cho ${updatedJobs.length}/${booking.jobs.length} Job từ KML (Consol: ${consolList.join(', ')}). Tổng Cost mới: ${new Intl.NumberFormat('en-US').format(totalUpdatedCost)} VND.` +
          (notes.length > 0 ? ` (${notes.join(' | ')})` : '')
      });
    } finally {
      if (isMountedRef.current) {
        setIsUploadingKmlCost(false);
      }
    }
  };

  // -----------------------------
  // BALANCING LOGIC (DISTRIBUTION)
  // -----------------------------
  
  // 1. Calculate Weights based on estimated Job Costs
  const jobWeights = useMemo(() => {
      return booking.jobs.map(job => {
          const kimberry = (job.cont20 * 250000) + (job.cont40 * 500000);
          const other = (job.feeCic||0) + (job.feePsc||0) + (job.feeEmc||0) + (job.feeOther||0);
          const rawAdj = job.cost - kimberry - other;
          return Math.max(0, rawAdj); 
      });
  }, [booking.jobs]);

  const totalWeight = jobWeights.reduce((a, b) => a + b, 0);
  const systemTotalVatEst = booking.jobs.reduce((s, j) => s + (j.cost * 0.05263), 0);

  // 2. Determine Targets from Form State
  const totalAdditionalLocalChargeNet = additionalLocalCharges.reduce((s, i) => s + (i.net || 0), 0);
  const totalAdditionalLocalChargeVat = additionalLocalCharges.reduce((s, i) => s + (i.vat || 0), 0);
  const totalAdditionalLocalChargeTotalAmount = additionalLocalCharges.reduce((s, i) => s + (i.net || 0) + (i.vat || 0), 0);

  const formNet = selectedViewLCId === 'MAIN' 
      ? (localCharge.hasInvoice ? (localCharge.net || 0) : (localCharge.total || 0))
      : selectedViewLCId
          ? (additionalLocalCharges.find(x => x.id === selectedViewLCId)?.net || 0)
          : (localCharge.hasInvoice ? (localCharge.net || 0) : (localCharge.total || 0)) + totalAdditionalLocalChargeNet;
          
  const formVat = selectedViewLCId === 'MAIN'
      ? (localCharge.hasInvoice ? (localCharge.vat || 0) : 0)
      : selectedViewLCId
          ? (additionalLocalCharges.find(x => x.id === selectedViewLCId)?.vat || 0)
          : (localCharge.hasInvoice ? (localCharge.vat || 0) : 0) + totalAdditionalLocalChargeVat;

  // Use Form values if present (user entered data), else fallback to System Sums
  // This ensures that when user types in Invoice Net/VAT, the table updates to match exactly.
  const targetNet = formNet > 0 ? formNet : totalWeight;
  const targetVat = (formNet > 0 || formVat > 0) ? formVat : systemTotalVatEst;

  // 3. Distribute Targets to Jobs (Largest Remainder Method)
  const distributedData = useMemo(() => {
      const count = booking.jobs.length;
      if (count === 0) return [];

      const distribute = (total: number, weights: number[], totalW: number) => {
          if (totalW === 0) {
              // If weights are 0, distribute equally (or 0 if total is 0)
              if (total === 0) return Array(count).fill(0);
              const base = Math.floor(total / count);
              const remainder = total - (base * count);
              return Array(count).fill(0).map((_, i) => base + (i < remainder ? 1 : 0));
          }

          const rawShares = weights.map(w => (total * w) / totalW);
          const intShares = rawShares.map(s => Math.floor(s));
          const currentSum = intShares.reduce((a, b) => a + b, 0);
          const diff = total - currentSum;
          
          const decimals = rawShares.map((s, i) => ({ val: s - Math.floor(s), idx: i }));
          decimals.sort((a, b) => b.val - a.val); // Descending decimal parts
          
          for(let i=0; i<diff; i++) {
              intShares[decimals[i].idx]++;
          }
          return intShares;
      };

      const allocatedNet = distribute(targetNet, jobWeights, totalWeight);
      // For VAT, we use the same weights (Cost Adj) because VAT is proportional to Cost
      const allocatedVat = distribute(targetVat, jobWeights, totalWeight);

      return booking.jobs.map((job, i) => ({
          id: job.id,
          costAdj: allocatedNet[i],
          vat: allocatedVat[i]
      }));
  }, [booking.jobs, jobWeights, totalWeight, targetNet, targetVat]);

  const distMap = useMemo(() => new Map(distributedData.map(d => [d.id, d])), [distributedData]);

  // -----------------------------
  // CALCULATIONS (Others)
  // -----------------------------
  const totalExtensionRevenue = booking.jobs.reduce((sum, job) => sum + (job.extensions || []).reduce((s, x) => s + x.total, 0), 0);
  const totalLocalChargeRevenue = booking.jobs.reduce((s, j) => s + j.localChargeTotal, 0);

  const totalExtensionCost = extensionCosts.reduce((s, i) => s + (i.total || 0), 0);
  const totalExtensionNetCost = extensionCosts.reduce((s, i) => s + (i.net || 0), 0);
  const totalDepositCost = deposits.reduce((s, d) => s + d.amount, 0);

  const isMSC = booking.line?.toUpperCase().includes('MSC');
  
  const demurrageRequests = useMemo(() => {
      try {
          const reqs = JSON.parse(localStorage.getItem("payment_requests_v1") || "[]");
          const targetBk = normalize(booking.bookingId);
          return reqs.filter((r: any) => normalize(r.booking) === targetBk && r.type === 'Demurrage');
      } catch { return []; }
  }, [booking.bookingId]);

  const autoDemurragePaid = demurrageRequests.reduce((sum: number, r: any) => sum + (Number(r.amount) || 0), 0);
  const demurragePaid = manualDemurragePaid !== undefined ? manualDemurragePaid : autoDemurragePaid;
  const demurrageInvoiced = totalExtensionCost;
  const demurrageSurplus = demurragePaid - demurrageInvoiced;
  
  // --- NEW FEES CALCULATIONS ---
  const totalFeeCic = booking.jobs.reduce((s, j) => s + (j.feeCic || 0), 0);
  const totalFeeKimberry = booking.jobs.reduce((s, j) => s + (j.feeKimberry || 0), 0);
  const totalFeePsc = booking.jobs.reduce((s, j) => s + (j.feePsc || 0), 0);
  const totalFeeEmc = booking.jobs.reduce((s, j) => s + (j.feeEmc || 0), 0);
  const totalFeeOther = booking.jobs.reduce((s, j) => s + (j.feeOther || 0), 0);
  const totalSystemFees = totalFeeCic + totalFeeKimberry + totalFeePsc + totalFeeEmc + totalFeeOther;

  const systemTotalSell = booking.jobs.reduce((s, j) => s + j.sell, 0);
  
  // Use Targets for System Sums display to match Table Sums
  const systemTotalAdjustedCost = targetNet;
  const systemTotalVat = targetVat;

  const getRevenue = (v: number) => vatMode === 'post' ? v : Math.round(v / 1.08);
  const summaryLocalChargeRevenue = getRevenue(totalLocalChargeRevenue);
  const summaryExtensionRevenue = getRevenue(totalExtensionRevenue);
  const summaryGrandTotalRevenue = summaryLocalChargeRevenue + summaryExtensionRevenue;
  const totalJobPayment = booking.jobs.reduce((s, j) => s + (j.cost || 0), 0);
  const summaryAmountExpense = vatMode === 'post' ? totalJobPayment : ((localCharge.net || 0) + totalAdditionalLocalChargeNet);
  const summaryExtensionExpense = vatMode === 'post' ? totalExtensionCost : totalExtensionNetCost;
  const summaryGrandTotalExpense = summaryAmountExpense + summaryExtensionExpense + totalDepositCost;
  const summaryProfit = summaryGrandTotalRevenue - summaryGrandTotalExpense;
  
  const totalActualNet = localCharge.hasInvoice
      ? (localCharge.net || 0) + totalAdditionalLocalChargeNet
      : (localCharge.total || 0) + totalAdditionalLocalChargeNet;

  const totalActualTotal = localCharge.hasInvoice
      ? (localCharge.net || 0) + (localCharge.vat || 0) + totalAdditionalLocalChargeTotalAmount
      : (localCharge.total || 0) + totalAdditionalLocalChargeTotalAmount;

  // -----------------------------
  // HELPER: GET PAYMENT REQUESTS FROM LOCALSTORAGE
  // -----------------------------
  const getPaymentRequests = () => {
      try {
          return JSON.parse(localStorage.getItem("payment_requests_v1") || "[]");
      } catch { return []; }
  };

  const normalize = (str: any) => String(str || '').trim().toLowerCase();

  // -----------------------------
  // UPDATE HANDLERS
  // -----------------------------
  const handleLocalChargeChange = (field: keyof typeof localCharge, val: any) => {
    setLocalCharge(prev => {
      const up = { ...prev, [field]: val };
      if (prev.hasInvoice) {
          if (field === 'net' || field === 'vat') up.total = (Number(up.net) || 0) + (Number(up.vat) || 0);
      } else {
          if (field === 'total') { up.net = 0; up.vat = 0; }
      }
      return up;
    });
  };

  // SYNC FROM PAYMENT REQUEST (LOCAL CHARGE)
  const handleSyncLocalCharge = () => {
      const reqs = getPaymentRequests();
      const targetBk = normalize(booking.bookingId);

      const relevant = reqs.filter((r: any) => {
          const rBk = normalize(r.booking);
          const rType = r.type || 'Local Charge';
          return rBk === targetBk && rType === 'Local Charge';
      });

      const total = relevant.reduce((sum: number, r: any) => sum + (r.amount || 0), 0);
      
      if (total > 0) {
          setLocalCharge(prev => ({
              ...prev,
              total: total,
              hasInvoice: false,
              net: 0,
              vat: 0
          }));
          alert(`Đã đồng bộ ${new Intl.NumberFormat('en-US').format(total)} VND từ Payment Requests. Chuyển sang chế độ "Chưa HĐ".`);
      } else {
          alert(`Không tìm thấy yêu cầu thanh toán Local Charge nào cho Booking "${booking.bookingId}".`);
      }
  };

  // SYNC FROM PAYMENT REQUEST (EXTENSION)
  const handleSyncExtension = () => {
      const reqs = getPaymentRequests();
      const targetBk = normalize(booking.bookingId);

      // Filter for 'Demurrage' type which represents Extension/Gia Hạn
      const relevantRequests = reqs.filter((r: any) => {
          const rBk = normalize(r.booking);
          return rBk === targetBk && r.type === 'Demurrage';
      });

      if (relevantRequests.length === 0) {
          alert("Không tìm thấy yêu cầu thanh toán Gia Hạn (Demurrage) nào cho Booking này.");
          return;
      }

      const newExtensions: BookingExtensionCost[] = [];
      let skippedCount = 0;

      relevantRequests.forEach((r: any) => {
          // Check if this request is already in the list
          // 1. Check by File URL (Strong match)
          // 2. Check by File Name (Medium match)
          // 3. Check by Amount + Date (Weak match, but necessary if no file)
          const exists = extensionCosts.some(existing => {
              if (r.invoiceUrl && existing.fileUrl === r.invoiceUrl) return true;
              if (r.invoiceFileName && existing.fileName === r.invoiceFileName) return true;
              
              // Fallback: Check amount match
              const reqDate = r.completedAt ? r.completedAt.split('T')[0] : (r.createdAt ? r.createdAt.split('T')[0] : '');
              const amtMatch = Math.abs(existing.total - (r.amount || 0)) < 100;
              // We are lenient on date comparison as manual entry might differ slightly, but amount usually matches
              return amtMatch && existing.date === reqDate;
          });

          if (!exists) {
              newExtensions.push({
                  id: Date.now().toString() + Math.random(),
                  invoice: '',
                  date: r.completedAt ? r.completedAt.split('T')[0] : new Date().toISOString().split('T')[0],
                  net: Math.round((r.amount || 0) / 1.08),
                  vat: (r.amount || 0) - Math.round((r.amount || 0) / 1.08),
                  total: r.amount || 0,
                  fileUrl: r.invoiceUrl,
                  fileName: r.invoiceFileName
              });
          } else {
              skippedCount++;
          }
      });
      
      if (newExtensions.length > 0) {
          setExtensionCosts(prev => [...prev, ...newExtensions]);
          alert(`Đã đồng bộ thêm ${newExtensions.length} khoản gia hạn mới. (Bỏ qua ${skippedCount} khoản đã tồn tại)`);
      } else {
          alert(`Không có khoản gia hạn mới. Tất cả ${skippedCount} khoản thanh toán đã tồn tại trong danh sách.`);
      }
  };

  // VIEW INVOICE FROM PAYMENT REQUEST
  const handleViewPaymentInvoice = () => {
      const reqs = getPaymentRequests();
      const targetBk = normalize(booking.bookingId);

      const relevant = reqs
          .filter((r: any) => {
              const rBk = normalize(r.booking);
              const rType = r.type || 'Local Charge';
              return rBk === targetBk && rType === 'Local Charge' && r.invoiceUrl;
          })
          .sort((a: any, b: any) => new Date(b.createdAt).getTime() - new Date(a.createdAt).getTime());
      
      if (relevant.length > 0) {
          const match = relevant[0];
          if (match.invoiceUrl) {
              window.open(match.invoiceUrl, '_blank');
          } else {
              alert("Tìm thấy yêu cầu thanh toán nhưng không có đường dẫn file.");
          }
      } else {
          alert(`Không tìm thấy file hóa đơn trong các yêu cầu thanh toán của Booking "${booking.bookingId}".`);
      }
  };

  // --- AI ANALYSIS HANDLER ---
  const handleAnalyzeInvoice = async () => {
      // 1. Determine File URL (Priority: Local Upload > Payment Request)
      let targetUrl = localCharge.fileUrl;

      // If no local file, try to find in Payment Requests
      if (!targetUrl) {
          const reqs = getPaymentRequests();
          const targetBk = normalize(booking.bookingId);
          const relevant = reqs
              .filter((r: any) => {
                  const rBk = normalize(r.booking);
                  const rType = r.type || 'Local Charge';
                  return rBk === targetBk && rType === 'Local Charge' && r.invoiceUrl;
              })
              .sort((a: any, b: any) => new Date(b.createdAt).getTime() - new Date(a.createdAt).getTime());
          
          if (relevant.length > 0) {
              targetUrl = relevant[0].invoiceUrl;
          }
      }

      if (!targetUrl) {
          alert("Không tìm thấy file hóa đơn (Vui lòng upload file hoặc tạo Payment Request).");
          return;
      }

      setIsAnalyzing(true);
      try {
          const apiKey = getGeminiApiKey();
          if (!apiKey) {
              alert("Chưa có API Key cho Gemini. Vui lòng bấm vào biểu tượng Chìa khóa (🔑) để cấu hình.");
              setIsAnalyzing(false);
              return;
          }

          const data = await extractInvoiceDataDirect({
              fileUrl: targetUrl,
              customApiKey: apiKey,
              invoiceType: 'Local Charge'
          });

          if (data) {
              setLocalCharge(prev => {
                  const newNet = data.net !== undefined ? Number(data.net) : prev.net;
                  const newVat = data.vat !== undefined ? Number(data.vat) : prev.vat;
                  const newDate = data.date || prev.date;
                  
                  return {
                      ...prev,
                      invoice: data.invoice || prev.invoice,
                      date: newDate,
                      net: newNet,
                      vat: newVat,
                      total: newNet + newVat
                  };
              });
              alert(`Đã cập nhật từ hóa đơn!\nSố HĐ: ${data.invoice}\nNgày: ${data.date}\nNet: ${new Intl.NumberFormat('en-US').format(data.net)}\nVAT: ${new Intl.NumberFormat('en-US').format(data.vat)}`);
          }

      } catch (error: any) {
          console.error("AI Error", error);
          alert(error.message || "Không thể trích xuất thông tin. Vui lòng kiểm tra file hoặc thử lại.");
      } finally {
          setIsAnalyzing(false);
      }
  };

  // --- AI ANALYSIS FOR EXTENSION ROW ---
  const handleAnalyzeExtension = async (id: string) => {
      const extItem = extensionCosts.find(e => e.id === id);
      if (!extItem || !extItem.fileUrl) {
          alert("Vui lòng đính kèm file hóa đơn cho dòng này trước khi phân tích.");
          return;
      }

      setAnalyzingId(id);
      try {
          const apiKey = getGeminiApiKey();
          if (!apiKey) {
              alert("Chưa có API Key cho Gemini. Vui lòng bấm vào biểu tượng Chìa khóa (🔑) để cấu hình.");
              setAnalyzingId(null);
              return;
          }

          const data = await extractInvoiceDataDirect({
              fileUrl: extItem.fileUrl,
              customApiKey: apiKey,
              invoiceType: 'Gia Hạn / Extension'
          });

          if (data) {
              const newNet = data.net !== undefined ? Number(data.net) : extItem.net;
              const newVat = data.vat !== undefined ? Number(data.vat) : extItem.vat;
              const newTotal = newNet + newVat;
              const newDate = data.date || extItem.date;

              handleUpdateExtensionCost(id, 'invoice', data.invoice || extItem.invoice);
              handleUpdateExtensionCost(id, 'date', newDate);
              handleUpdateExtensionCost(id, 'net', newNet);
              handleUpdateExtensionCost(id, 'vat', newVat);
              
              alert(`Đã cập nhật dòng gia hạn!\nHĐ: ${data.invoice}\nTiền: ${new Intl.NumberFormat('en-US').format(newTotal)}`);
          }
      } catch (error: any) {
          console.error("AI Ext Error", error);
          alert(error.message || "Không thể phân tích hóa đơn gia hạn này.");
      } finally {
          setAnalyzingId(null);
      }
  };

  // SYNC FROM PAYMENT REQUEST (DEPOSIT)
  const handleSyncDeposit = () => {
      const reqs = getPaymentRequests();
      const targetBk = normalize(booking.bookingId);

      const relevant = reqs.filter((r: any) => {
          const rBk = normalize(r.booking);
          return rBk === targetBk && r.type === 'Deposit';
      });

      const total = relevant.reduce((sum: number, r: any) => sum + (r.amount || 0), 0);

      if (total > 0) {
           if (deposits.length > 0) {
              handleUpdateDeposit(deposits[0].id, 'amount', total);
           } else {
              setDeposits([{ id: Date.now().toString(), amount: total, dateOut: '', dateIn: '' }]);
           }
           alert(`Đã cập nhật số tiền Cược: ${new Intl.NumberFormat('en-US').format(total)} VND từ Payment.`);
      } else {
           alert("Không tìm thấy yêu cầu thanh toán Deposit nào cho Booking này.");
      }
  };

  const handleAddAdditionalLC = () => setAdditionalLocalCharges(prev => [...prev, { id: Date.now().toString(), invoice: '', date: '', net: 0, vat: 0, total: 0 }]);
  const handleUpdateAdditionalLC = (id: string, field: keyof BookingExtensionCost, val: any) => setAdditionalLocalCharges(prev => prev.map(item => item.id === id ? { ...item, [field]: val, total: (field === 'net' || field === 'vat') ? (field === 'net' ? val : item.net) + (field === 'vat' ? val : item.vat) : item.total } : item));
  const handleRemoveAdditionalLC = (id: string) => setAdditionalLocalCharges(prev => prev.filter(i => i.id !== id));
  
  const handleAddExtensionCost = () => setExtensionCosts(prev => [...prev, { id: Date.now().toString(), invoice: '', date: '', net: 0, vat: 0, total: 0 }]);
  const handleUpdateExtensionCost = (id: string, field: keyof BookingExtensionCost, val: any) => setExtensionCosts(prev => prev.map(item => item.id === id ? { ...item, [field]: val, total: (field === 'net' || field === 'vat') ? (field === 'net' ? val : item.net) + (field === 'vat' ? val : item.vat) : item.total } : item));
  const handleRemoveExtensionCost = (id: string) => setExtensionCosts(prev => prev.filter(i => i.id !== id));

  const handleAddDeposit = () => setDeposits(prev => [...prev, { id: Date.now().toString(), amount: 0, dateOut: '', dateIn: '' }]);
  const handleUpdateDeposit = (id: string, field: keyof BookingDeposit, val: any) => setDeposits(prev => prev.map(item => item.id === id ? { ...item, [field]: val } : item));
  const handleRemoveDeposit = (id: string) => setDeposits(prev => prev.filter(d => d.id !== id));

  // --- FILE PREVIEW HANDLERS ---
  const handlePreview = (url: string, name: string) => {
      setPreviewFileUrl({ url, name });
  };

  // --- FILE UPLOAD HANDLERS ---
  const handleUploadClick = (target: { type: 'MAIN' | 'ADDITIONAL' | 'EXTENSION', id?: string }) => {
      setUploadTarget(target);
      if (fileInputRef.current) {
          fileInputRef.current.value = '';
          fileInputRef.current.click();
      }
  };

  const handleFileChange = async (e: React.ChangeEvent<HTMLInputElement>) => {
      const file = e.target.files?.[0];
      if (!file || !uploadTarget) return;

      // VALIDATE IF INVOICE EXISTS
      let invoiceNo = '';
      let dateStr = '';

      if (uploadTarget.type === 'MAIN') {
          invoiceNo = localCharge.invoice;
          dateStr = localCharge.date;
      } else if (uploadTarget.type === 'ADDITIONAL') {
          const item = additionalLocalCharges.find(i => i.id === uploadTarget.id);
          invoiceNo = item?.invoice || '';
          dateStr = item?.date || '';
      } else if (uploadTarget.type === 'EXTENSION') {
          const item = extensionCosts.find(i => i.id === uploadTarget.id);
          invoiceNo = item?.invoice || '';
          dateStr = item?.date || '';
      }

      if (!invoiceNo) {
          alert("Vui lòng nhập số Hóa đơn cho dòng này trước khi upload file.");
          return;
      }

      setIsUploading(true);

      try {
          const date = dateStr || new Date().toISOString().split('T')[0];
          const [year, month, day] = date.split('-'); 
          const folderPath = `Invoice/${year}.${month}`;
          
          const ext = file.name.split('.').pop();
          const safeLine = String(booking.line || 'UNK').replace(/[^a-zA-Z0-9]/g, '');
          const safeBooking = String(booking.bookingId || 'UNK').replace(/[^a-zA-Z0-9]/g, '');
          const safeInvoice = String(invoiceNo).replace(/[^a-zA-Z0-9]/g, '');
          
          const fileName = `${safeLine}.${safeBooking}.${safeInvoice}.${day}.${month}.${year}.${ext}`;

          const formData = new FormData();
          formData.append("folderPath", folderPath);
          formData.append("fileName", fileName);
          formData.append("file", file);

          const response = await axios.post(`${BACKEND_URL}/upload-file`, formData);
          
          if (response.data && response.data.success) {
              const fileUrl = `${BACKEND_URL}/uploads/${folderPath}/${fileName}`;
              
              if (uploadTarget.type === 'MAIN') {
                  setLocalCharge(prev => ({ ...prev, fileUrl: fileUrl, fileName: fileName }));
              } else if (uploadTarget.type === 'ADDITIONAL') {
                  setAdditionalLocalCharges(prev => prev.map(i => i.id === uploadTarget.id ? { ...i, fileUrl: fileUrl, fileName: fileName } : i));
              } else if (uploadTarget.type === 'EXTENSION') {
                  setExtensionCosts(prev => prev.map(i => i.id === uploadTarget.id ? { ...i, fileUrl: fileUrl, fileName: fileName } : i));
              }
          } else {
              throw new Error(response.data?.message || "Upload failed");
          }

      } catch (err) {
          console.error("Upload error:", err);
          alert("Có lỗi khi upload file. Vui lòng thử lại.");
      } finally {
          setIsUploading(false);
          setUploadTarget(null);
      }
  };

  const handleDeleteFile = (target: { type: 'MAIN' | 'ADDITIONAL' | 'EXTENSION', id?: string }) => { 
      if(!window.confirm("Xóa file đính kèm?")) return;
      
      if (target.type === 'MAIN') {
          setLocalCharge(prev => ({ ...prev, fileUrl: '', fileName: '' }));
      } else if (target.type === 'ADDITIONAL') {
          setAdditionalLocalCharges(prev => prev.map(i => i.id === target.id ? { ...i, fileUrl: '', fileName: '' } : i));
      } else if (target.type === 'EXTENSION') {
          setExtensionCosts(prev => prev.map(i => i.id === target.id ? { ...i, fileUrl: '', fileName: '' } : i));
      }
  };

  const copyColumn = (type: 'sell' | 'cost' | 'vat' | 'project') => {
    const values = booking.jobs.map(job => {
        if (type === "sell") return job.sell;
        // Use balanced values from distMap
        const dist = distMap.get(job.id);
        if (type === "cost") return dist ? dist.costAdj : 0;
        if (type === "vat") return dist ? dist.vat : 0;
        const jobYear = job.year || booking.year || new Date().getFullYear();
        const yy = jobYear.toString().slice(-2);
        const mm = job.month.padStart(2, "0");
        return `K${yy}${mm}${job.jobCode}`;
    });
    navigator.clipboard.writeText(values.join("\n"));
    setCopiedId(`col-${type}`);
    setTimeout(() => setCopiedId(null), 1000);
  };

  const formatMoney = (v: number) => new Intl.NumberFormat("en-US", { maximumFractionDigits: 0 }).format(v);

  // --- EXTRACT PAYMENT DOCS FOR HEADER ---
  const paymentDocs = useMemo(() => {
      const docs: { type: string, docNo: string, label: string }[] = [];
      const jobs = booking.jobs;
      if (!jobs || jobs.length === 0) return docs;

      const processedDocNos = new Set<string>();

      // 1. Local Charge Payment Doc (Main)
      if (jobs[0].amisPaymentDocNo && !processedDocNos.has(jobs[0].amisPaymentDocNo)) {
          docs.push({ type: 'local', docNo: jobs[0].amisPaymentDocNo, label: 'LC' });
          processedDocNos.add(jobs[0].amisPaymentDocNo);
      }

      // 2. Additional Local Charges Payment Docs
      if (booking.costDetails.additionalLocalCharges) {
          booking.costDetails.additionalLocalCharges.forEach(item => {
              if (item.amisDocNo && !processedDocNos.has(item.amisDocNo)) {
                  docs.push({ type: 'local', docNo: item.amisDocNo, label: 'LC' });
                  processedDocNos.add(item.amisDocNo);
              }
          });
      }
      
      // 3. Deposit Payment Doc (Chi Cược)
      if (jobs[0].amisDepositOutDocNo && !processedDocNos.has(jobs[0].amisDepositOutDocNo)) {
          docs.push({ type: 'deposit', docNo: jobs[0].amisDepositOutDocNo, label: 'Cược' });
          processedDocNos.add(jobs[0].amisDepositOutDocNo);
      }

      // 4. Refund (Thu Hoàn) Payment Doc
      const bookingRefundDoc = jobs[0].amisBookingDepositRefundDocNo || (jobs[0].amisDepositRefundDocNo && jobs[0].amisDepositRefundDocNo.startsWith('NTTK') ? jobs[0].amisDepositRefundDocNo : undefined);
      if (bookingRefundDoc && !processedDocNos.has(bookingRefundDoc)) {
          docs.push({ type: 'refund', docNo: bookingRefundDoc, label: 'Thu Hoàn' });
          processedDocNos.add(bookingRefundDoc);
      }

      // 5. Extension Payment Docs
      const extDocsSet = new Set<string>();
      
      // Check from Cost Details first (More accurate for extensions)
      if (booking.costDetails.extensionCosts) {
          booking.costDetails.extensionCosts.forEach(ext => {
              if (ext.amisDocNo && !extDocsSet.has(ext.amisDocNo) && !processedDocNos.has(ext.amisDocNo)) {
                  extDocsSet.add(ext.amisDocNo);
                  processedDocNos.add(ext.amisDocNo);
                  docs.push({ type: 'extension', docNo: ext.amisDocNo, label: 'GH' });
              }
          });
      }

      // Fallback check legacy fields if missing
      jobs.forEach(j => {
          if (j.amisExtensionPaymentDocNo && !extDocsSet.has(j.amisExtensionPaymentDocNo)) {
              extDocsSet.add(j.amisExtensionPaymentDocNo);
              docs.push({ type: 'extension', docNo: j.amisExtensionPaymentDocNo, label: 'GH' });
          }
      });

      return docs;
  }, [booking]);

  const validExtJobs = useMemo(() => {
    return booking.jobs.filter(job => job.extensions && job.extensions.some(ext => (ext.total || 0) > 0 || (ext.net || 0) > 0));
  }, [booking.jobs]);

  const uniqueConsols = useMemo(() => {
    return Array.from(new Set(booking.jobs.map(j => j.consol).filter(c => c && c.trim() !== ''))).join(', ');
  }, [booking.jobs]);

  return createPortal(
    <div className={`fixed inset-0 bg-slate-900/60 backdrop-blur-sm flex items-center justify-center p-4 ${zIndex || 'z-[100]'}`}>
      {/* Hidden File Input used by all attachment rows */}
      <input type="file" ref={fileInputRef} className="hidden" onChange={handleFileChange} />

      <div className="bg-white/95 backdrop-blur-xl rounded-2xl shadow-2xl w-full max-w-7xl h-[90vh] flex flex-col overflow-hidden border border-white/50 animate-in zoom-in-95 duration-200">

        {/* ================= HEADER ================= */}
        <div className="px-5 py-3 border-b border-slate-200/60 flex justify-between items-center gap-3 bg-white/50 shrink-0">
          <div className="flex flex-col gap-1 min-w-0">
            <div className="flex items-center gap-4 flex-wrap">
                <h2 className="text-lg font-bold text-slate-800 flex items-center">
                Booking <span className="ml-2 text-blue-600 bg-blue-50 px-2 py-0.5 rounded text-base border border-blue-100 font-mono">
                    {booking.bookingId}
                </span>
                </h2>
                <div className="h-4 w-px bg-slate-300"></div>
                <div className="flex space-x-3 text-xs font-medium text-slate-500 items-center flex-wrap">
                <span className="flex items-center"><Ship className="w-3.5 h-3.5 mr-1" /> {booking.line}</span>
                <span className="flex items-center"><Calendar className="w-3.5 h-3.5 mr-1" /> Tháng {booking.month}</span>
                {uniqueConsols && (
                    <span className="flex items-center text-indigo-600 font-semibold bg-indigo-50 px-2 py-0.5 rounded border border-indigo-100">
                        <Layers className="w-3.5 h-3.5 mr-1" /> Consol: {uniqueConsols}
                    </span>
                )}
                </div>
            </div>
            
            {/* Payment Doc Badges */}
            {paymentDocs.length > 0 && (
                <div className="flex gap-2 flex-wrap">
                    {paymentDocs.map((doc, idx) => (
                        <button 
                            key={idx}
                            onClick={() => onViewPayment && onViewPayment(doc.docNo, doc.type as any)}
                            className={`text-[10px] font-bold px-2 py-0.5 rounded border flex items-center gap-1 transition-colors ${doc.type === 'refund' ? 'bg-emerald-50 text-emerald-700 border-emerald-200 hover:bg-emerald-100' : 'bg-red-50 text-red-700 border-red-200 hover:bg-red-100'}`}
                            title={doc.type === 'refund' ? 'Click để xem phiếu thu' : 'Click để xem phiếu chi'}
                        >
                            <CreditCard className="w-3 h-3" /> {doc.label}: {doc.docNo}
                        </button>
                    ))}
                </div>
            )}
          </div>
          <div className="flex items-center gap-2 shrink-0">
            {onBatchUpdateJobs && (
              <>
                {(!kmlExtVersion || compareSemver(kmlExtVersion, AMIS_EXTENSION_VERSION) < 0) && (
                  <button
                    type="button"
                    onClick={handleDownloadKmlExtension}
                    disabled={isDownloadingKmlExt}
                    className="px-2.5 py-1.5 rounded-lg text-xs font-semibold bg-amber-50 text-amber-700 border border-amber-200 hover:bg-amber-100 transition-colors flex items-center gap-1.5 disabled:opacity-50"
                    title="Tải Chrome Extension nội bộ phiên bản mới nhất"
                  >
                    {isDownloadingKmlExt ? <Loader2 className="w-3.5 h-3.5 animate-spin" /> : <Download className="w-3.5 h-3.5" />}
                    <span>{kmlExtVersion ? `Cập nhật Ext v${AMIS_EXTENSION_VERSION}` : `Tải Ext v${AMIS_EXTENSION_VERSION}`}</span>
                  </button>
                )}
                <button
                  type="button"
                  onClick={handleUploadCostFromKml}
                  disabled={isUploadingKmlCost || !uniqueConsols}
                  className="px-3 py-1.5 rounded-lg text-xs font-bold bg-indigo-600 text-white hover:bg-indigo-700 shadow-sm transition-colors flex items-center gap-1.5 disabled:opacity-50 disabled:cursor-not-allowed"
                  title={uniqueConsols ? `Tự động tìm Consol (${uniqueConsols}) trên KML, đọc VND Cost ở Billing POD và lưu vào từng Job` : 'Booking chưa có số Consol'}
                >
                  {isUploadingKmlCost ? <Loader2 className="w-3.5 h-3.5 animate-spin" /> : <CloudUpload className="w-3.5 h-3.5" />}
                  <span>{isUploadingKmlCost ? 'Đang lấy Cost...' : 'Upload Cost'}</span>
                </button>
              </>
            )}
            <button onClick={onClose} className="p-1.5 rounded-full hover:bg-slate-100 text-slate-400 hover:text-red-500 transition-all">
              <X className="w-5 h-5" />
            </button>
          </div>
        </div>

        {kmlCostFeedback && (
          <div
            className={`px-5 py-2 text-xs font-medium border-b flex items-center justify-between gap-3 shrink-0 ${
              kmlCostFeedback.type === 'success'
                ? 'bg-emerald-50 text-emerald-800 border-emerald-200'
                : kmlCostFeedback.type === 'error'
                  ? 'bg-red-50 text-red-700 border-red-200'
                  : 'bg-blue-50 text-blue-700 border-blue-200'
            }`}
          >
            <div className="flex items-center gap-2 min-w-0">
              {kmlCostFeedback.type === 'info' && isUploadingKmlCost ? (
                <Loader2 className="w-3.5 h-3.5 animate-spin shrink-0" />
              ) : kmlCostFeedback.type === 'success' ? (
                <Check className="w-3.5 h-3.5 shrink-0" />
              ) : (
                <AlertCircle className="w-3.5 h-3.5 shrink-0" />
              )}
              <span className="break-words">{kmlCostFeedback.text}</span>
            </div>
            <div className="flex items-center gap-2 shrink-0">
              {kmlReviewReport && (
                <button
                  type="button"
                  onClick={() => setIsKmlReviewOpen(true)}
                  className="px-2.5 py-1 rounded-md text-[11px] font-bold bg-white/90 text-indigo-700 border border-indigo-200 hover:bg-indigo-50 transition-colors flex items-center gap-1"
                >
                  <Eye className="w-3 h-3" />
                  <span>Xem đối chiếu ({kmlReviewReport.rows.length} Job)</span>
                </button>
              )}
              <button
                type="button"
                onClick={() => setKmlCostFeedback(null)}
                className="p-0.5 rounded hover:bg-black/5 shrink-0"
                aria-label="Đóng thông báo"
              >
                <X className="w-3.5 h-3.5" />
              </button>
            </div>
          </div>
        )}

        {/* ================= BODY ================= */}
        <div className="flex-1 overflow-hidden flex flex-col md:flex-row bg-slate-50/50">
            
            {/* LEFT COLUMN: SYSTEM DATA & COSTS (65%) */}
            <div className="w-full md:w-[65%] flex flex-col overflow-y-auto p-4 space-y-4 custom-scrollbar border-r border-slate-200">
                
                {/* 1. SYSTEM TABLE - FIXED: Shrink 0 */}
                <div className="bg-white rounded-xl border border-slate-200 shadow-sm overflow-hidden flex flex-col shrink-0">
                    <div className="overflow-auto max-h-[400px] custom-scrollbar relative">
                        <table className="w-full text-xs text-left border-collapse">
                            <thead className="bg-slate-50 text-slate-500 font-bold border-b border-slate-200 sticky top-0 z-10 shadow-sm">
                                <tr>
                                    <th className="px-3 py-2 border-r bg-slate-50">Job Code</th>
                                    <th className="px-3 py-2 text-right border-r w-24 cursor-pointer hover:text-blue-600 bg-slate-50" onClick={() => copyColumn('sell')}>Sell {copiedId === 'col-sell' && <Check className="inline w-3 h-3 text-green-500"/>}</th>
                                    <th className="px-3 py-2 text-right border-r bg-slate-50">Thu LC (Inv)</th>
                                    <th className="px-3 py-2 text-right border-r bg-slate-50">Thu Ext (Inv)</th>
                                    <th className="px-3 py-2 text-right border-r w-24 cursor-pointer hover:text-blue-600 bg-slate-50" onClick={() => copyColumn('cost')}>Cost (Adj) {copiedId === 'col-cost' && <Check className="inline w-3 h-3 text-green-500"/>}</th>
                                    <th className="px-3 py-2 text-right border-r w-24 cursor-pointer hover:text-blue-600 bg-slate-50" onClick={() => copyColumn('vat')}>VAT {copiedId === 'col-vat' && <Check className="inline w-3 h-3 text-green-500"/>}</th>
                                    <th className="px-3 py-2 text-center w-28 cursor-pointer hover:text-blue-600 bg-slate-50" onClick={() => copyColumn('project')}>Project {copiedId === 'col-project' && <Check className="inline w-3 h-3 text-green-500"/>}</th>
                                </tr>
                            </thead>
                            <tbody className="divide-y divide-slate-100">
                                {booking.jobs.map(job => {
                                    const dist = distMap.get(job.id);
                                    const displayCost = dist ? dist.costAdj : 0;
                                    const displayVat = dist ? dist.vat : 0;

                                    const lcTotal = job.localChargeTotal || 0;
                                    const lcInv = job.localChargeInvoice || '';
                                    const extTotal = (job.extensions || []).reduce((s, e) => s + e.total, 0);
                                    const extInv = (job.extensions || []).map(e => e.invoice).filter(Boolean).join(', ');

                                    return (
                                        <tr key={job.id} className="hover:bg-blue-50/30 group">
                                            <td className="px-3 py-1.5 font-bold text-teal-700 border-r flex justify-between items-center">
                                                {job.jobCode}
                                                {onViewJob && <button onClick={() => onViewJob(job.id)} className="opacity-0 group-hover:opacity-100 text-slate-400 hover:text-blue-600"><ExternalLink className="w-3 h-3" /></button>}
                                            </td>
                                            <td className="px-3 py-1.5 text-right border-r text-slate-600">{formatMoney(job.sell)}</td>
                                            <td className="px-3 py-1.5 text-right border-r text-blue-600">
                                                <div>{formatMoney(lcTotal)}</div>
                                                {lcInv && <div className="text-[9px] text-slate-400 truncate max-w-[80px] ml-auto">{lcInv}</div>}
                                            </td>
                                            <td className="px-3 py-1.5 text-right border-r text-orange-600">
                                                <div>{formatMoney(extTotal)}</div>
                                                {extInv && <div className="text-[9px] text-slate-400 truncate max-w-[80px] ml-auto">{extInv}</div>}
                                            </td>
                                            <td className="px-3 py-1.5 text-right border-r text-slate-600 font-medium">{formatMoney(displayCost)}</td>
                                            <td className="px-3 py-1.5 text-right border-r text-slate-400">{formatMoney(displayVat)}</td>
                                            <td className="px-3 py-1.5 text-center text-[10px] font-mono text-slate-400">K..{job.jobCode.slice(-4)}</td>
                                        </tr>
                                    );
                                })}
                            </tbody>
                            <tfoot className="bg-slate-50 font-bold text-slate-700 border-t sticky bottom-0 z-10 shadow-[0_-2px_5px_rgba(0,0,0,0.05)]">
                                <tr>
                                    <td className="px-3 py-2 text-right border-r bg-slate-50">Tổng:</td>
                                    <td className="px-3 py-2 text-right text-green-600 border-r bg-slate-50">{formatMoney(systemTotalSell)}</td>
                                    <td className="px-3 py-2 text-right text-blue-600 border-r bg-slate-50">
                                        {formatMoney(booking.jobs.reduce((s, j) => s + (j.localChargeTotal || 0), 0))}
                                    </td>
                                    <td className="px-3 py-2 text-right text-orange-600 border-r bg-slate-50">
                                        {formatMoney(booking.jobs.reduce((s, j) => s + (j.extensions || []).reduce((sum, e) => sum + e.total, 0), 0))}
                                    </td>
                                    <td className="px-3 py-2 text-right text-red-600 border-r bg-slate-50">{formatMoney(systemTotalAdjustedCost)}</td>
                                    <td className="px-3 py-2 text-right border-r text-slate-500 bg-slate-50">{formatMoney(systemTotalVat)}</td>
                                    <td className="bg-slate-50"></td>
                                </tr>
                            </tfoot>
                        </table>
                    </div>
                </div>

                {/* 2. LOCAL CHARGE (Input) - FIXED: Shrink 0 */}
                <div className="bg-white p-4 rounded-xl border border-slate-200 shadow-sm relative shrink-0">
                    <SectionHeader 
                        icon={FileText} 
                        title="Local Charge (Invoice Chi)" 
                        color="text-red-600" 
                        rightContent={
                            <div className="flex items-center gap-3">
                                {/* AI Extraction Button - MODIFIED CONDITION: Always show if "Has Invoice" is checked */}
                                {localCharge.hasInvoice && (
                                    <button
                                        onClick={handleAnalyzeInvoice}
                                        disabled={isAnalyzing}
                                        className="text-purple-600 p-1.5 bg-purple-50 border border-purple-100 rounded-lg hover:bg-purple-100 transition-colors flex items-center gap-1"
                                        title="AI Trích xuất thông tin hóa đơn (File đính kèm hoặc Payment Request)"
                                    >
                                        {isAnalyzing ? <Loader2 className="w-4 h-4 animate-spin" /> : <Sparkles className="w-4 h-4" />}
                                    </button>
                                )}

                                {/* SYNC BUTTON */}
                                {!localCharge.hasInvoice && (
                                    <button 
                                        onClick={handleSyncLocalCharge}
                                        className="text-teal-600 p-1.5 bg-teal-50 border border-teal-100 rounded-lg hover:bg-teal-100 transition-colors"
                                        title="Đồng bộ số tiền từ Payment Requests"
                                    >
                                        <RefreshCw className="w-4 h-4" />
                                    </button>
                                )}
                                {/* VIEW BUTTON */}
                                {localCharge.hasInvoice && (
                                    <button 
                                        onClick={handleViewPaymentInvoice}
                                        className="text-blue-600 p-1.5 hover:bg-blue-50 rounded-lg transition-colors border border-transparent hover:border-blue-100"
                                        title="Xem hóa đơn chi từ Payment"
                                    >
                                        <Eye className="w-4 h-4" />
                                    </button>
                                )}

                                <label className="flex items-center cursor-pointer select-none">
                                    <div className="relative">
                                        <input type="checkbox" className="sr-only" checked={localCharge.hasInvoice} onChange={(e) => handleLocalChargeChange("hasInvoice", e.target.checked)} />
                                        <div className={`block w-8 h-4 rounded-full transition-colors ${localCharge.hasInvoice ? 'bg-red-500' : 'bg-slate-300'}`}></div>
                                        <div className={`absolute left-0.5 top-0.5 bg-white w-3 h-3 rounded-full transition-transform ${localCharge.hasInvoice ? 'transform translate-x-4' : ''}`}></div>
                                    </div>
                                    <span className="ml-2 text-[10px] font-bold text-slate-600">{localCharge.hasInvoice ? 'Có HĐ' : 'Chưa HĐ'}</span>
                                </label>
                                <button onClick={handleAddAdditionalLC} className="text-[10px] bg-red-50 text-red-600 px-2 py-1 rounded border border-red-100 hover:bg-red-100 flex items-center"><Plus className="w-3 h-3 mr-1"/>Thêm</button>
                            </div>
                        }
                    />
                    
                    {/* MAIN LOCAL CHARGE ROW */}
                    <div className={`grid grid-cols-12 gap-3 mb-2 p-2 rounded border relative group transition-colors ${selectedViewLCId === 'MAIN' ? 'bg-blue-50 border-blue-200' : 'border-transparent'}`}>
                        <button 
                            onClick={() => setSelectedViewLCId(selectedViewLCId === 'MAIN' ? null : 'MAIN')}
                            className={`absolute -left-2 -top-2 bg-white border rounded-full p-1 shadow z-10 transition-colors ${selectedViewLCId === 'MAIN' ? 'text-blue-600 border-blue-200' : 'text-slate-300 hover:text-blue-500 opacity-0 group-hover:opacity-100'}`}
                            title="Tính Cost (Adj) theo dòng này"
                        >
                            <Target className="w-3 h-3" />
                        </button>
                        <div className="col-span-3">
                            <Label>Số HĐ</Label>
                            <Input value={localCharge.invoice} onChange={(e) => handleLocalChargeChange("invoice", e.target.value)} placeholder={!localCharge.hasInvoice ? "Tham chiếu" : ""} />
                        </div>
                        <div className="col-span-3"><Label>Ngày</Label><DateInput value={localCharge.date} onChange={(e) => handleLocalChargeChange("date", e.target.value)} /></div>
                        {localCharge.hasInvoice ? (
                            <>
                                <div className="col-span-3"><Label>Giá Net</Label><MoneyInput name="net" value={localCharge.net} onChange={(n, v) => handleLocalChargeChange(n as any, v)} /></div>
                                <div className="col-span-3"><Label>VAT</Label><MoneyInput name="vat" value={localCharge.vat} onChange={(n, v) => handleLocalChargeChange(n as any, v)} /></div>
                            </>
                        ) : (
                            <div className="col-span-6"><Label>Tổng tiền (Tạm tính)</Label><MoneyInput name="total" value={localCharge.total} onChange={(n, v) => handleLocalChargeChange(n as any, v)} className="bg-red-50 text-red-700 font-bold" /></div>
                        )}
                        
                        {/* ATTACHMENT ROW FOR MAIN LC */}
                        <AttachmentRow 
                            hasInvoice={localCharge.hasInvoice}
                            fileUrl={localCharge.fileUrl}
                            fileName={localCharge.fileName}
                            onUpload={() => handleUploadClick({ type: 'MAIN' })}
                            onDelete={() => handleDeleteFile({ type: 'MAIN' })}
                            isUploading={isUploading && uploadTarget?.type === 'MAIN'}
                            onPreview={handlePreview}
                        />
                    </div>

                    {/* ADDITIONAL LOCAL CHARGES */}
                    {additionalLocalCharges.map(item => (
                        <div key={item.id} className={`grid grid-cols-12 gap-3 mt-3 items-center p-2 rounded border group relative transition-colors ${selectedViewLCId === item.id ? 'bg-blue-50 border-blue-200' : 'bg-slate-50 border-slate-100'}`}>
                            <button 
                                onClick={() => setSelectedViewLCId(selectedViewLCId === item.id ? null : item.id)}
                                className={`absolute -left-2 -top-2 bg-white border rounded-full p-1 shadow z-10 transition-colors ${selectedViewLCId === item.id ? 'text-blue-600 border-blue-200 opacity-100' : 'text-slate-300 hover:text-blue-500 opacity-0 group-hover:opacity-100'}`}
                                title="Tính Cost (Adj) theo dòng này"
                            >
                                <Target className="w-3 h-3" />
                            </button>
                            <div className="col-span-3">
                                <Input value={item.invoice} onChange={(e) => handleUpdateAdditionalLC(item.id, "invoice", e.target.value)} placeholder="Số HĐ" className="h-7 text-xs" />
                            </div>
                            <div className="col-span-3"><DateInput value={item.date} onChange={(e) => handleUpdateAdditionalLC(item.id, "date", e.target.value)} className="h-7" /></div>
                            <div className="col-span-3"><MoneyInput value={item.net} onChange={(n, v) => handleUpdateAdditionalLC(item.id, "net", v)} className="h-7" /></div>
                            <div className="col-span-3"><MoneyInput value={item.vat} onChange={(n, v) => handleUpdateAdditionalLC(item.id, "vat", v)} className="h-7" /></div>
                            <button onClick={() => handleRemoveAdditionalLC(item.id)} className="absolute -right-2 -top-2 bg-white border rounded-full p-1 text-slate-300 hover:text-red-500 shadow opacity-0 group-hover:opacity-100"><Trash2 className="w-3 h-3"/></button>
                            
                            {/* ATTACHMENT ROW FOR ADDITIONAL LC */}
                            <AttachmentRow 
                                hasInvoice={item.hasInvoice !== false} // Default true unless explicitly false
                                fileUrl={item.fileUrl}
                                fileName={item.fileName}
                                onUpload={() => handleUploadClick({ type: 'ADDITIONAL', id: item.id })}
                                onDelete={() => handleDeleteFile({ type: 'ADDITIONAL', id: item.id })}
                                isUploading={isUploading && uploadTarget?.type === 'ADDITIONAL' && uploadTarget?.id === item.id}
                                onPreview={handlePreview}
                            />
                        </div>
                    ))}

                    <div className="mt-3 flex items-center justify-end">
                        <div className="text-[10px] text-slate-400">Total Invoice: <strong className={totalActualNet !== systemTotalAdjustedCost ? "text-red-600" : "text-green-600"}>{formatMoney(totalActualTotal)}</strong> / Target: {formatMoney(systemTotalAdjustedCost)}</div>
                    </div>
                </div>

                {/* 3. EXTENSIONS (Input) - FIXED: Shrink 0 */}
                <div className="bg-white p-4 rounded-xl border border-slate-200 shadow-sm shrink-0">
                    <SectionHeader 
                        icon={Copy} 
                        title="Gia Hạn" 
                        color="text-orange-600" 
                        rightContent={
                            <div className="flex items-center gap-2">
                                <button 
                                    onClick={handleSyncExtension}
                                    className="text-orange-600 p-1.5 bg-orange-50 border border-orange-100 rounded-lg hover:bg-orange-100 transition-colors"
                                    title="Đồng bộ Gia Hạn từ Payment Requests (Type: Demurrage)"
                                >
                                    <RefreshCw className="w-4 h-4" />
                                </button>
                                <button onClick={handleAddExtensionCost} className="text-[10px] bg-orange-50 text-orange-600 px-2 py-1 rounded border border-orange-100 hover:bg-orange-100 flex items-center"><Plus className="w-3 h-3 mr-1"/>Thêm</button>
                            </div>
                        }
                    />
                    <div className="space-y-2">
                        {extensionCosts.map(ext => (
                            <div key={ext.id} className="bg-orange-50/30 p-2 rounded border border-orange-100 group relative mb-2">
                                <div className="grid grid-cols-12 gap-2 items-center">
                                    <div className="col-span-2"><Input value={ext.invoice} onChange={(e) => handleUpdateExtensionCost(ext.id, "invoice", e.target.value)} placeholder="Số HĐ" className="h-7 text-xs bg-white w-full" disabled={ext.locked} /></div>
                                    <div className="col-span-2"><DateInput value={ext.date} onChange={(e) => handleUpdateExtensionCost(ext.id, "date", e.target.value)} className="h-7 w-full" disabled={ext.locked} /></div>
                                    <div className="col-span-2 relative group/net">
                                        <MoneyInput value={ext.net} onChange={(n, v) => handleUpdateExtensionCost(ext.id, "net", v)} placeholder="Net" className="h-7 bg-white text-xs w-full pr-6" disabled={ext.locked} />
                                        <div className="absolute right-1 top-1">
                                            <button onClick={() => { navigator.clipboard.writeText(String(ext.net)); setCopiedId('net-'+ext.id); setTimeout(() => setCopiedId(null), 1000); }} className="p-0.5 hover:bg-slate-100 rounded text-slate-400 opacity-0 group-hover/net:opacity-100 transition-opacity bg-white" title="Copy Net">
                                                {copiedId === 'net-'+ext.id ? <Check className="w-3 h-3 text-green-500"/> : <Copy className="w-3 h-3"/>}
                                            </button>
                                        </div>
                                    </div>
                                    <div className="col-span-2 relative group/vat">
                                        <MoneyInput value={ext.vat} onChange={(n, v) => handleUpdateExtensionCost(ext.id, "vat", v)} placeholder="VAT" className="h-7 bg-white text-xs w-full pr-6" disabled={ext.locked} />
                                        <div className="absolute right-1 top-1">
                                            <button onClick={() => { navigator.clipboard.writeText(String(ext.vat)); setCopiedId('vat-'+ext.id); setTimeout(() => setCopiedId(null), 1000); }} className="p-0.5 hover:bg-slate-100 rounded text-slate-400 opacity-0 group-hover/vat:opacity-100 transition-opacity bg-white" title="Copy VAT">
                                                {copiedId === 'vat-'+ext.id ? <Check className="w-3 h-3 text-green-500"/> : <Copy className="w-3 h-3"/>}
                                            </button>
                                        </div>
                                    </div>
                                    <div className="col-span-2"><div className="h-7 px-2 border rounded border-orange-200 bg-orange-100 flex items-center justify-end font-semibold text-orange-800 text-[11px] shadow-sm truncate">{formatMoney(ext.total)}</div></div>
                                    <div className="col-span-2">
                                        <select 
                                            value={ext.jobCode || ''} 
                                            onChange={(e) => handleUpdateExtensionCost(ext.id, "jobCode", e.target.value)} 
                                            className="h-7 w-full text-[11px] border border-orange-200 rounded px-1 focus:ring-1 focus:ring-orange-500 bg-white outline-none"
                                            disabled={ext.locked}
                                        >
                                            <option value="">Chọn Job</option>
                                            {validExtJobs.map(j => <option key={j.jobCode} value={j.jobCode}>{j.jobCode}</option>)}
                                        </select>
                                    </div>
                                    
                                    <div className="absolute -right-2 -top-2 flex gap-1 opacity-0 group-hover:opacity-100 z-10 transition-opacity">
                                        <button 
                                            onClick={() => handleUpdateExtensionCost(ext.id, "locked", !ext.locked)} 
                                            className={`bg-white border rounded-full p-1 shadow transition-colors ${ext.locked ? 'text-amber-500 hover:text-amber-600' : 'text-slate-300 hover:text-amber-500'}`}
                                            title={ext.locked ? "Mở khóa" : "Khóa"}
                                        >
                                            {ext.locked ? <Lock className="w-3 h-3" /> : <Unlock className="w-3 h-3" />}
                                        </button>
                                        {!ext.locked && (
                                            <button 
                                                onClick={() => handleRemoveExtensionCost(ext.id)} 
                                                className="bg-white border rounded-full p-1 text-slate-300 hover:text-red-500 shadow transition-colors"
                                                title="Xóa"
                                            >
                                                <Trash2 className="w-3 h-3"/>
                                            </button>
                                        )}
                                    </div>
                                </div>
                                
                                {/* ATTACHMENT ROW FOR EXTENSION */}
                                <AttachmentRow 
                                    hasInvoice={true} 
                                    fileUrl={ext.fileUrl}
                                    fileName={ext.fileName}
                                    onUpload={() => handleUploadClick({ type: 'EXTENSION', id: ext.id })}
                                    onDelete={() => handleDeleteFile({ type: 'EXTENSION', id: ext.id })}
                                    isUploading={isUploading && uploadTarget?.type === 'EXTENSION' && uploadTarget?.id === ext.id}
                                    onAnalyze={() => handleAnalyzeExtension(ext.id)}
                                    isAnalyzing={analyzingId === ext.id}
                                    onPreview={handlePreview}
                                />
                            </div>
                        ))}
                        {extensionCosts.length === 0 && <div className="text-center text-xs text-slate-400 italic py-2">Chưa có hóa đơn gia hạn</div>}
                    </div>
                    <div className="text-right mt-2 text-xs font-bold text-orange-700">Total: {formatMoney(totalExtensionCost)}</div>
                    
                    {isMSC && (
                        <div className="mt-4 pt-4 border-t border-slate-100">
                            <h4 className="text-[11px] font-bold text-slate-700 mb-2 uppercase flex items-center"><Banknote className="w-3.5 h-3.5 mr-1 text-emerald-600"/> Tạm thu (MSC)</h4>
                            <div className="grid grid-cols-4 gap-3">
                                <div className="bg-slate-50 p-2 rounded border border-slate-200 group">
                                    <div className="text-[10px] text-slate-500 mb-1 flex justify-between items-center">
                                        Số tiền đã thanh toán
                                        <button onClick={() => setIsEditingDemurragePaid(!isEditingDemurragePaid)} className={`transition-colors ${isEditingDemurragePaid ? 'text-emerald-600' : 'text-slate-300 hover:text-emerald-600 opacity-0 group-hover:opacity-100'}`}>
                                            {isEditingDemurragePaid ? <Check className="w-3.5 h-3.5" /> : <Edit2 className="w-3 h-3" />}
                                        </button>
                                    </div>
                                    {isEditingDemurragePaid ? (
                                        <MoneyInput value={demurragePaid} onChange={(_, v) => setManualDemurragePaid(v)} className="h-7 text-sm text-emerald-700 font-bold bg-white" />
                                    ) : (
                                        <div 
                                            className="font-bold text-emerald-700 text-sm mt-1" 
                                            onDoubleClick={() => setIsEditingDemurragePaid(true)}
                                            title="Double click to edit"
                                        >
                                            {formatMoney(demurragePaid)}
                                        </div>
                                    )}
                                </div>
                                <div className="bg-slate-50 p-2 rounded border border-slate-200">
                                    <div className="text-[10px] text-slate-500 mb-1">Số tiền xuất hoá đơn</div>
                                    <div className="font-bold text-blue-700 text-sm mt-1">{formatMoney(demurrageInvoiced)}</div>
                                </div>
                                <div className="bg-slate-50 p-2 rounded border border-slate-200">
                                    <div className="text-[10px] text-slate-500 mb-1">Khoản tiền thừa</div>
                                    <div className={`font-bold text-sm mt-1 ${demurrageSurplus > 0 ? 'text-green-600' : demurrageSurplus < 0 ? 'text-red-600' : 'text-slate-600'}`}>
                                        {formatMoney(demurrageSurplus)}
                                    </div>
                                </div>
                                <div className="bg-slate-50 p-2 rounded border border-slate-200 border-l-4 border-l-indigo-500 group">
                                    <div className="text-[10px] text-indigo-700 font-bold mb-1 flex justify-between items-center">
                                        Đã Hoàn về MB
                                        <button onClick={() => setIsEditingMscRefund(!isEditingMscRefund)} className={`transition-colors ${isEditingMscRefund ? 'text-indigo-600' : 'text-slate-300 hover:text-indigo-600 opacity-0 group-hover:opacity-100'}`}>
                                            {isEditingMscRefund ? <Check className="w-3.5 h-3.5" /> : <Edit2 className="w-3 h-3" />}
                                        </button>
                                    </div>
                                    {isEditingMscRefund ? (
                                        <MoneyInput value={mscRefundToMB || 0} onChange={(_, v) => setMscRefundToMB(v)} className="h-7 text-sm text-indigo-700 font-bold bg-white" />
                                    ) : (
                                        <div 
                                            className="font-bold text-indigo-700 text-sm mt-1"
                                            onDoubleClick={() => setIsEditingMscRefund(true)}
                                            title="Double click to edit"
                                        >
                                            {formatMoney(mscRefundToMB || 0)}
                                        </div>
                                    )}
                                </div>
                            </div>
                            <div className="mt-3">
                                <textarea
                                    value={mscNote}
                                    onChange={(e) => setMscNote(e.target.value)}
                                    placeholder="Ghi chú thêm cho Tạm thu MSC..."
                                    className="w-full text-xs border border-slate-200 rounded p-2 focus:outline-none focus:border-blue-500 text-slate-700 placeholder-slate-400 resize-none h-16"
                                />
                            </div>
                        </div>
                    )}
                </div>

            </div>

            {/* RIGHT COLUMN: DEPOSIT & SUMMARY (35%) */}
            <div className="w-full md:w-[35%] flex flex-col bg-slate-50/50 p-4 space-y-4 overflow-y-auto custom-scrollbar">
                
                {/* 4. DEPOSIT */}
                <div className="bg-white p-4 rounded-xl border border-slate-200 shadow-sm">
                    <SectionHeader 
                        icon={Anchor} 
                        title="Cược (Deposit)" 
                        color="text-indigo-600" 
                        rightContent={
                            <div className="flex items-center gap-2">
                                {/* SYNC BUTTON */}
                                <button 
                                    onClick={handleSyncDeposit}
                                    className="text-indigo-600 p-1.5 bg-indigo-50 border border-indigo-100 rounded-lg hover:bg-indigo-100 transition-colors"
                                    title="Đồng bộ tiền Cược từ Payment Requests"
                                >
                                    <RefreshCw className="w-4 h-4" />
                                </button>
                                <button onClick={handleAddDeposit} className="text-[10px] bg-indigo-50 text-indigo-600 px-2 py-1 rounded border border-indigo-100 hover:bg-indigo-100 flex items-center"><Plus className="w-3 h-3 mr-1"/>Thêm</button>
                            </div>
                        }
                    />
                    <div className="space-y-2">
                        {deposits.map(d => (
                            <div key={d.id} className="bg-slate-50 p-2 rounded border border-slate-100 group relative">
                                <div className="flex justify-between mb-1">
                                    <MoneyInput value={d.amount} onChange={(n, v) => handleUpdateDeposit(d.id, "amount", v)} className="w-28 h-7 text-indigo-700 font-bold" />
                                    <button onClick={() => handleRemoveDeposit(d.id)} className="text-slate-300 hover:text-red-500 opacity-0 group-hover:opacity-100"><Trash2 className="w-3.5 h-3.5"/></button>
                                </div>
                                <div className="flex gap-2">
                                    <DateInput value={d.dateOut} onChange={(e) => handleUpdateDeposit(d.id, "dateOut", e.target.value)} className="h-7" />
                                    <DateInput value={d.dateIn} onChange={(e) => handleUpdateDeposit(d.id, "dateIn", e.target.value)} className="h-7" />
                                </div>
                            </div>
                        ))}
                        {deposits.length === 0 && <div className="text-center text-xs text-slate-400 italic py-2">Chưa có cược</div>}
                    </div>
                    <div className="text-right mt-2 text-xs font-bold text-indigo-700">Total: {formatMoney(totalDepositCost)}</div>
                </div>

                {/* 5. SUMMARY (STICKY CARD) */}
                <div className="bg-slate-900 text-white p-5 rounded-2xl shadow-xl border border-slate-800 flex-1 flex flex-col">
                    <div className="flex justify-between items-center mb-4 pb-2 border-b border-slate-700">
                        <h3 className="text-xs font-bold uppercase flex items-center"><Calculator className="w-4 h-4 mr-2"/> Tổng Hợp</h3>
                        <div className="flex bg-slate-800 rounded p-0.5">
                            <button onClick={() => setVatMode('pre')} className={`px-2 py-0.5 text-[10px] rounded ${vatMode === 'pre' ? 'bg-blue-600 text-white' : 'text-slate-400'}`}>Pre-VAT</button>
                            <button onClick={() => setVatMode('post')} className={`px-2 py-0.5 text-[10px] rounded ${vatMode === 'post' ? 'bg-blue-600 text-white' : 'text-slate-400'}`}>Post-VAT</button>
                        </div>
                    </div>
                    
                    <div className="space-y-3 flex-1 text-xs">
                        <div className="flex justify-between">
                            <span className="text-slate-400">Thu LC</span>
                            <span className="text-green-400">{formatMoney(summaryLocalChargeRevenue)}</span>
                        </div>
                        <div className="flex justify-between">
                            <span className="text-slate-400">Chi LC (Payment)</span>
                            <span className="text-red-400">{formatMoney(summaryAmountExpense)}</span>
                        </div>
                        <div className="border-b border-slate-800 my-1"></div>
                        <div className="flex justify-between">
                            <span className="text-slate-400">Thu GH</span>
                            <span className="text-green-400">{formatMoney(summaryExtensionRevenue)}</span>
                        </div>
                        <div className="flex justify-between">
                            <span className="text-slate-400">Chi GH</span>
                            <span className="text-red-400">{formatMoney(summaryExtensionExpense)}</span>
                        </div>
                        <div className="border-b border-slate-800 my-1"></div>
                        <div className="flex justify-between">
                            <span className="text-slate-400">Cược (Deposit)</span>
                            <span className="text-red-400">{formatMoney(totalDepositCost)}</span>
                        </div>

                        {/* NEW FEES SECTION START */}
                        <div className="border-b border-slate-800 my-1"></div>
                        <div className="text-[10px] font-bold text-slate-500 uppercase mt-2 mb-1">Chi tiết Phí (System)</div>
                        
                        <div className="space-y-1">
                            <div className="flex justify-between pl-2 border-l-2 border-slate-700">
                                <span className="text-slate-400">Kimberry</span>
                                <span className="text-slate-300">{formatMoney(totalFeeKimberry)}</span>
                            </div>
                            <div className="flex justify-between pl-2 border-l-2 border-slate-700">
                                <span className="text-slate-400">CIC</span>
                                <span className="text-slate-300">{formatMoney(totalFeeCic)}</span>
                            </div>
                            <div className="flex justify-between pl-2 border-l-2 border-slate-700">
                                <span className="text-slate-400">PSC</span>
                                <span className="text-slate-300">{formatMoney(totalFeePsc)}</span>
                            </div>
                            <div className="flex justify-between pl-2 border-l-2 border-slate-700">
                                <span className="text-slate-400">EMC</span>
                                <span className="text-slate-300">{formatMoney(totalFeeEmc)}</span>
                            </div>
                            <div className="flex justify-between pl-2 border-l-2 border-slate-700">
                                <span className="text-slate-400">Khác</span>
                                <span className="text-slate-300">{formatMoney(totalFeeOther)}</span>
                            </div>
                            <div className="flex justify-between pt-1 mt-1 border-t border-slate-800">
                                <span className="text-slate-400 font-bold">Tổng Phí</span>
                                <span className="text-orange-500 font-bold">{formatMoney(totalSystemFees)}</span>
                            </div>
                        </div>
                        {/* NEW FEES SECTION END */}
                    </div>

                    <div className="mt-4 pt-4 border-t border-slate-700">
                        <div className="flex justify-between items-end">
                            <span className="text-sm font-bold text-slate-300">LỢI NHUẬN</span>
                            <span className={`text-xl font-bold ${summaryProfit >= 0 ? 'text-yellow-400' : 'text-red-500'}`}>
                                {formatMoney(summaryProfit)}
                            </span>
                        </div>
                    </div>
                </div>

            </div>
        </div>

        {/* ================= FOOTER ================= */}
        <div className="px-5 py-3 border-t border-slate-200 bg-white shrink-0 flex justify-end gap-3">
          <button onClick={onClose} className="px-4 py-2 rounded-lg text-xs font-bold text-slate-600 bg-white border border-slate-200 hover:bg-slate-50">Đóng</button>
          <button onClick={() => onSave({ localCharge, additionalLocalCharges, extensionCosts, deposits, manualDemurragePaid, mscRefundToMB, mscNote })} className="px-4 py-2 bg-blue-700 text-white rounded-lg text-xs font-bold hover:bg-blue-800 shadow-md flex items-center">
            <Save className="w-3.5 h-3.5 mr-1.5" /> Lưu Thay Đổi
          </button>
        </div>

      </div>
      
      {/* ================= KML UPLOAD COST COMPARISON MODAL ================= */}
      {isKmlReviewOpen && kmlReviewReport && (
        <div className="fixed inset-0 z-[115] flex items-center justify-center bg-slate-900/75 backdrop-blur-sm p-4">
          <div className="bg-white rounded-2xl shadow-2xl border border-slate-200 w-full max-w-5xl max-h-[88vh] flex flex-col overflow-hidden animate-in zoom-in-95 duration-150">
            <div
              className={`px-5 py-3.5 border-b flex items-center justify-between gap-3 shrink-0 ${
                kmlReviewReport.stoppedZeroCost
                  ? 'bg-red-50 border-red-200'
                  : 'bg-indigo-50 border-indigo-200'
              }`}
            >
              <div className="min-w-0">
                <div className="flex items-center gap-2 flex-wrap">
                  <h3
                    className={`text-sm font-bold flex items-center gap-2 ${
                      kmlReviewReport.stoppedZeroCost ? 'text-red-800' : 'text-indigo-900'
                    }`}
                  >
                    {kmlReviewReport.stoppedZeroCost ? (
                      <AlertCircle className="w-4 h-4 text-red-600 shrink-0" />
                    ) : (
                      <Check className="w-4 h-4 text-emerald-600 shrink-0" />
                    )}
                    <span>
                      {kmlReviewReport.stoppedZeroCost
                        ? 'Đã dừng Upload Cost (Phát hiện VND Cost = 0)'
                        : 'Bảng Đối Chiếu Kết Quả Upload Cost (Billing POD)'}
                    </span>
                  </h3>
                  <span className="text-[11px] font-bold px-2 py-0.5 rounded bg-white border border-slate-200 text-slate-700">
                    Booking: {booking.bookingId}
                  </span>
                  <span className="text-[11px] font-bold px-2 py-0.5 rounded bg-white border border-indigo-200 text-indigo-700">
                    Consol: {kmlReviewReport.consols.join(', ')}
                  </span>
                </div>
                <p
                  className={`text-xs mt-1 ${
                    kmlReviewReport.stoppedZeroCost ? 'text-red-700 font-medium' : 'text-slate-600'
                  }`}
                >
                  {kmlReviewReport.stoppedZeroCost
                    ? `Dừng ngay tại Job ${kmlReviewReport.stoppedJobCode || '(không rõ)'} vì VND cost = 0 trên Billing POD. Hệ thống chưa lưu thay đổi nào.`
                    : `Đã đối chiếu ${kmlReviewReport.rows.length} dòng Job (lưu cập nhật ${kmlReviewReport.savedCount}/${kmlReviewReport.totalBookingJobs} Job trong Booking). Hãy kiểm tra lại VND Sell và VND Cost bên dưới.`}
                </p>
              </div>
              <button
                type="button"
                onClick={() => setIsKmlReviewOpen(false)}
                className="p-1.5 rounded-full hover:bg-white/80 text-slate-500 hover:text-red-600 transition-colors shrink-0"
              >
                <X className="w-4 h-4" />
              </button>
            </div>

            <div className="flex-1 overflow-auto p-4 bg-slate-50/60 custom-scrollbar">
              <div className="bg-white rounded-xl border border-slate-200 overflow-hidden shadow-sm">
                <table className="w-full text-xs text-left border-collapse">
                  <thead className="bg-slate-100 text-slate-600 font-bold uppercase text-[10px] tracking-wider border-b border-slate-200 sticky top-0 z-10">
                    <tr>
                      <th className="px-3 py-2.5 text-center w-10">#</th>
                      <th className="px-3 py-2.5">Job Code</th>
                      <th className="px-3 py-2.5 text-right">Sell cũ (HT)</th>
                      <th className="px-3 py-2.5 text-right bg-blue-50/70 text-blue-800">VND Sell (KML)</th>
                      <th className="px-3 py-2.5 text-right">Cost cũ (HT)</th>
                      <th className="px-3 py-2.5 text-right bg-emerald-50/70 text-emerald-800">VND Cost (KML)</th>
                      <th className="px-3 py-2.5 text-center">Trạng thái</th>
                    </tr>
                  </thead>
                  <tbody className="divide-y divide-slate-100">
                    {kmlReviewReport.rows.map((row, idx) => {
                      const isZeroRow = row.status === 'zero_cost_stopped';
                      return (
                        <tr
                          key={`${row.jobCode}-${idx}`}
                          className={
                            isZeroRow
                              ? 'bg-red-50/90'
                              : !row.inBooking
                                ? 'bg-amber-50/40'
                                : 'hover:bg-slate-50/80'
                          }
                        >
                          <td className="px-3 py-2.5 text-center text-slate-400 font-mono">{idx + 1}</td>
                          <td className="px-3 py-2.5">
                            <div className="font-bold text-slate-800 flex items-center gap-1.5">
                              <span>{row.jobCode}</span>
                              {!row.inBooking && (
                                <span className="text-[9px] px-1.5 py-0.5 rounded bg-amber-100 text-amber-800 border border-amber-200 font-bold uppercase">
                                  Ngoài Booking
                                </span>
                              )}
                            </div>
                            {row.consol && <div className="text-[10px] text-slate-400">{row.consol}</div>}
                          </td>
                          <td className="px-3 py-2.5 text-right font-mono text-slate-500">
                            {row.inBooking ? formatMoney(row.oldSell) : '—'}
                          </td>
                          <td className="px-3 py-2.5 text-right font-mono bg-blue-50/30">
                            {row.sellFound && row.kmlSell !== null ? (
                              <span
                                className={`font-bold ${
                                  row.sellChanged ? 'text-blue-700 underline decoration-blue-300' : 'text-slate-800'
                                }`}
                              >
                                {formatMoney(row.kmlSell)}
                              </span>
                            ) : (
                              <span className="text-slate-400 italic">Chưa đọc</span>
                            )}
                          </td>
                          <td className="px-3 py-2.5 text-right font-mono text-slate-500">
                            {row.inBooking ? formatMoney(row.oldCost) : '—'}
                          </td>
                          <td className="px-3 py-2.5 text-right font-mono bg-emerald-50/30">
                            {row.costFound && row.kmlCost !== null ? (
                              <span
                                className={`font-bold ${
                                  row.kmlCost === 0
                                    ? 'text-red-600'
                                    : row.costChanged
                                      ? 'text-emerald-700 underline decoration-emerald-300'
                                      : 'text-slate-800'
                                }`}
                              >
                                {formatMoney(row.kmlCost)}
                              </span>
                            ) : (
                              <span className="text-slate-400 italic">Chưa đọc</span>
                            )}
                          </td>
                          <td className="px-3 py-2.5 text-center">
                            {row.status === 'zero_cost_stopped' && (
                              <span className="inline-flex items-center px-2 py-0.5 rounded text-[10px] font-bold bg-red-100 text-red-700 border border-red-300">
                                VND Cost = 0 (Đã dừng)
                              </span>
                            )}
                            {row.status === 'updated_both' && (
                              <span className="inline-flex items-center px-2 py-0.5 rounded text-[10px] font-bold bg-indigo-100 text-indigo-700 border border-indigo-200">
                                Cập nhật Cost &amp; Sell
                              </span>
                            )}
                            {row.status === 'updated_cost' && (
                              <span className="inline-flex items-center px-2 py-0.5 rounded text-[10px] font-bold bg-emerald-100 text-emerald-700 border border-emerald-200">
                                Đã cập nhật Cost
                              </span>
                            )}
                            {row.status === 'updated_sell' && (
                              <span className="inline-flex items-center px-2 py-0.5 rounded text-[10px] font-bold bg-blue-100 text-blue-700 border border-blue-200">
                                Đã đồng bộ Sell
                              </span>
                            )}
                            {row.status === 'unchanged' && (
                              <span className="inline-flex items-center px-2 py-0.5 rounded text-[10px] font-bold bg-slate-100 text-slate-600 border border-slate-200">
                                {kmlReviewReport.stoppedZeroCost ? 'Chưa lưu' : 'Khớp / Không đổi'}
                              </span>
                            )}
                            {row.status === 'not_found_kml' && (
                              <span className="inline-flex items-center px-2 py-0.5 rounded text-[10px] font-bold bg-amber-100 text-amber-700 border border-amber-200">
                                {kmlReviewReport.stoppedZeroCost ? 'Chưa quét tới' : 'Chưa thấy trên KML'}
                              </span>
                            )}
                            {row.status === 'unreadable' && (
                              <span className="inline-flex items-center px-2 py-0.5 rounded text-[10px] font-bold bg-rose-100 text-rose-700 border border-rose-200">
                                Không đọc được
                              </span>
                            )}
                            {row.status === 'extra_kml_job' && (
                              <span className="inline-flex items-center px-2 py-0.5 rounded text-[10px] font-bold bg-amber-50 text-amber-700 border border-amber-200">
                                Có trên KML
                              </span>
                            )}
                          </td>
                        </tr>
                      );
                    })}
                  </tbody>
                  <tfoot className="bg-slate-100 font-bold text-xs border-t-2 border-slate-200">
                    <tr>
                      <td colSpan={2} className="px-3 py-2.5 text-right text-slate-700 uppercase">
                        Tổng Cộng ({kmlReviewReport.rows.length} dòng):
                      </td>
                      <td className="px-3 py-2.5 text-right font-mono text-slate-600">
                        {formatMoney(kmlReviewReport.rows.reduce((s, r) => s + (r.inBooking ? r.oldSell : 0), 0))}
                      </td>
                      <td className="px-3 py-2.5 text-right font-mono text-blue-700 bg-blue-50/50">
                        {formatMoney(kmlReviewReport.rows.reduce((s, r) => s + (r.kmlSell || 0), 0))}
                      </td>
                      <td className="px-3 py-2.5 text-right font-mono text-slate-600">
                        {formatMoney(kmlReviewReport.rows.reduce((s, r) => s + (r.inBooking ? r.oldCost : 0), 0))}
                      </td>
                      <td className="px-3 py-2.5 text-right font-mono text-emerald-700 bg-emerald-50/50">
                        {formatMoney(kmlReviewReport.rows.reduce((s, r) => s + (r.kmlCost || 0), 0))}
                      </td>
                      <td className="px-3 py-2.5"></td>
                    </tr>
                  </tfoot>
                </table>
              </div>
            </div>

            <div className="px-5 py-3 border-t border-slate-200 bg-white flex items-center justify-between gap-3 shrink-0">
              <div className="text-[11px] text-slate-500">
                {kmlReviewReport.stoppedZeroCost
                  ? 'Hãy kiểm tra lại Billing POD trên KML cho dòng màu đỏ rồi chạy lại Upload Cost.'
                  : 'Các dòng gạch chân màu xanh là giá trị đã được đồng bộ mới từ Billing POD.'}
              </div>
              <button
                type="button"
                onClick={() => setIsKmlReviewOpen(false)}
                className="px-4 py-2 rounded-lg text-xs font-bold bg-slate-800 text-white hover:bg-slate-900 shadow-sm transition-colors"
              >
                Đã đối chiếu xong
              </button>
            </div>
          </div>
        </div>
      )}

      {/* ================= FILE PREVIEW ================= */}
      {previewFileUrl && (
          <div className="fixed inset-0 z-[110] flex items-center justify-center bg-slate-900/80 backdrop-blur-sm p-4">
              <div className="bg-white rounded-xl shadow-2xl flex flex-col w-full h-full max-w-6xl max-h-[90vh]">
                  <div className="p-4 border-b flex justify-between items-center bg-slate-50 rounded-t-xl shrink-0">
                      <h3 className="font-bold text-slate-800 flex items-center gap-2">
                          <Eye className="w-5 h-5 text-blue-600"/> {previewFileUrl.name}
                      </h3>
                      <button onClick={() => setPreviewFileUrl(null)} className="p-2 bg-slate-200 hover:bg-red-500 hover:text-white rounded-full transition-colors">
                          <X className="w-4 h-4"/>
                      </button>
                  </div>
                  <div className="flex-1 bg-slate-200 overflow-hidden relative">
                      <iframe 
                          src={previewFileUrl.url} 
                          title="File Preview" 
                          className="w-full h-full border-none"
                      />
                  </div>
              </div>
          </div>
      )}
    </div>,
    document.body
  );
};
