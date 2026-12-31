
import React, { useMemo, useState, useRef, useEffect } from 'react';
import { JobData, Customer, ShippingLine, INITIAL_JOB, BookingSummary } from '../types';
import { FileUp, FileSpreadsheet, Filter, X, Settings, Upload, CheckCircle, Save, Edit3, Calendar, CreditCard, User, FileText, DollarSign, Lock, RefreshCw, Unlock, Banknote, ShoppingCart, ShoppingBag, Loader2, Wallet, Plus, Trash2, Copy, Check, Search, ChevronLeft, ChevronRight } from 'lucide-react';
import { MONTHS, YEARS } from '../constants';
import * as XLSX from 'xlsx'; 
import ExcelJS from 'exceljs'; 
import { formatDateVN, calculateBookingSummary, parseDateVN, generateNextDocNo, getPaginationRange, normalizeDateYMD, isSameReceiptDate, isReceiptDateCompatibleWithJob } from '../utils';
import { PaymentVoucherModal } from '../components/PaymentVoucherModal';
import { SalesInvoiceModal } from '../components/SalesInvoiceModal';
import { PurchaseInvoiceModal } from '../components/PurchaseInvoiceModal'; 
import { QuickReceiveModal, ReceiveMode } from '../components/QuickReceiveModal';
import { JobModal } from '../components/JobModal';
import axios from 'axios';
import { useNotification } from '../contexts/NotificationContext';

interface AmisExportProps {
  jobs: JobData[];
  customers: Customer[];
  lines?: ShippingLine[]; 
  onAddLine?: (line: string) => void;
  onAddCustomer?: (customer: Customer) => void;
  mode: 'thu' | 'chi' | 'ban' | 'mua';
  onUpdateJob?: (job: JobData | JobData[]) => void;
  lockedIds: Set<string>;
  onToggleLock: (docNo: string | string[]) => void;
  customReceipts?: any[];
  onUpdateCustomReceipts?: (receipts: any[]) => void;
  onDeleteCustomReceipt?: (id: string | number) => void;
}

const BACKEND_URL = "https://api.kimberry.id.vn";
const TEMPLATE_FOLDER = "Invoice"; 

const TEMPLATE_MAP: Record<string, string> = {
  thu: "Phieu_thu_Mau.xlsx",
  chi: "Phieu_chi_Mau.xlsx",
  ban: "Ban_hang_Mau.xlsx",
  mua: "Mua_hang_Mau.xlsx",
  cong_trinh: "Cong_Trinh.xlsx"
};

const GLOBAL_TEMPLATE_CACHE: Record<string, { buffer: ArrayBuffer, name: string }> = {};

export const AmisExport: React.FC<AmisExportProps> = ({ 
    jobs, customers, lines = [], onAddLine, onAddCustomer,
    mode, onUpdateJob, lockedIds, onToggleLock, customReceipts = [], onUpdateCustomReceipts, onDeleteCustomReceipt 
}) => {
  const { alert, confirm } = useNotification();
  const [filterMonth, setFilterMonth] = useState('');
  const [filterYear, setFilterYear] = useState('');
  const [filterDesc, setFilterDesc] = useState(''); 
  const [filterInvoiceStatus, setFilterInvoiceStatus] = useState<'all' | 'has_invoice' | 'no_invoice'>('all');
  const [selectedIds, setSelectedIds] = useState<Set<string>>(new Set());

  const [currentPage, setCurrentPage] = useState(1);
  const ITEMS_PER_PAGE = 20;

  const [templateBuffer, setTemplateBuffer] = useState<ArrayBuffer | null>(null);
  const [templateName, setTemplateName] = useState<string>('');
  const [isLoadingTemplate, setIsLoadingTemplate] = useState(false);
  const [isUploadingTemplate, setIsUploadingTemplate] = useState(false);

  const [congTrinhTemplateBuffer, setCongTrinhTemplateBuffer] = useState<ArrayBuffer | null>(null);
  const [congTrinhTemplateName, setCongTrinhTemplateName] = useState<string>('');
  const [isUploadingCongTrinhTemplate, setIsUploadingCongTrinhTemplate] = useState(false);
  const congTrinhFileInputRef = useRef<HTMLInputElement>(null);
  
  const [quickReceiveJob, setQuickReceiveJob] = useState<JobData | null>(null);
  const [quickReceiveMode, setQuickReceiveMode] = useState<ReceiveMode>('local');
  const [isQuickReceiveOpen, setIsQuickReceiveOpen] = useState(false);
  const [targetExtensionId, setTargetExtensionId] = useState<string | null>(null);
  const [targetRefundId, setTargetRefundId] = useState<string | null>(null);
  const [targetDepositRefundDocNo, setTargetDepositRefundDocNo] = useState<string | null>(null);
  const [quickReceiveMergedJobs, setQuickReceiveMergedJobs] = useState<JobData[]>([]); 
  
  const [isPaymentModalOpen, setIsPaymentModalOpen] = useState(false);
  const [paymentType, setPaymentType] = useState<'local' | 'deposit' | 'extension'>('local');
  const [selectedJobForModal, setSelectedJobForModal] = useState<JobData | null>(null);
  const [paymentModalInitialDocNo, setPaymentModalInitialDocNo] = useState<string | undefined>(undefined);

  const [isJobModalOpen, setIsJobModalOpen] = useState(false);
  const [editingJob, setEditingJob] = useState<JobData | null>(null);

  const [isSalesModalOpen, setIsSalesModalOpen] = useState(false);
  const [salesJob, setSalesJob] = useState<JobData | null>(null);
  const [salesInitialData, setSalesInitialData] = useState<any>(null);

  const [isPurchaseModalOpen, setIsPurchaseModalOpen] = useState(false);
  const [purchaseBooking, setPurchaseBooking] = useState<BookingSummary | null>(null);
  const [purchaseInitialData, setPurchaseInitialData] = useState<any>(null);

  const [isExportPromptOpen, setIsExportPromptOpen] = useState(false);
  const [exportStartVoucher, setExportStartVoucher] = useState('');
  const [isAutoSavePath, setIsAutoSavePath] = useState<boolean>(() => {
    try {
      const cached = localStorage.getItem('amis_auto_save_path_cache');
      return cached !== 'false';
    } catch {
      return true;
    }
  });

  useEffect(() => {
    try {
      localStorage.setItem('amis_auto_save_path_cache', isAutoSavePath.toString());
    } catch {}
  }, [isAutoSavePath]);

  const [copiedId, setCopiedId] = useState<string | null>(null);
  
  const fileInputRef = useRef<HTMLInputElement>(null);
  const currentTemplateFileName = TEMPLATE_MAP[mode] || "AmisTemplate.xlsx";

  const customDocNos = useMemo(() => {
      const customs = customReceipts.map(r => r.docNo).filter(Boolean);
      const additionals: string[] = [];
      
      jobs.forEach(j => {
          if (j.additionalReceipts) {
              j.additionalReceipts.forEach(r => { if(r.docNo) additionals.push(r.docNo); });
          }
      });
      
      customReceipts.forEach(r => {
          if (r.additionalReceipts) {
              r.additionalReceipts.forEach((ar: any) => { if(ar.docNo) additionals.push(ar.docNo); });
          }
      });

      return [...customs, ...additionals];
  }, [customReceipts, jobs]);

  useEffect(() => {
    setFilterInvoiceStatus('all');
  }, [mode]);

  useEffect(() => {
    setSelectedIds(new Set());
    setCurrentPage(1);
  }, [mode, filterMonth, filterYear, filterDesc, filterInvoiceStatus]);

  useEffect(() => {
    const loadTemplate = async () => {
        if (GLOBAL_TEMPLATE_CACHE[mode]) {
            setTemplateBuffer(GLOBAL_TEMPLATE_CACHE[mode].buffer);
            setTemplateName(GLOBAL_TEMPLATE_CACHE[mode].name);
            return;
        }
        setIsLoadingTemplate(true);
        setTemplateBuffer(null); 
        setTemplateName('');
        try {
            const staticUrl = `${BACKEND_URL}/uploads/${TEMPLATE_FOLDER}/${currentTemplateFileName}?v=${Date.now()}`;
            const response = await axios.get(staticUrl, { responseType: 'arraybuffer' });
            if (response.status === 200 && response.data) {
                const buffer = response.data;
                const displayName = currentTemplateFileName.replace(/_/g, ' ').replace('.xlsx', '');
                GLOBAL_TEMPLATE_CACHE[mode] = { buffer, name: `${displayName} (Server)` };
                setTemplateBuffer(buffer);
                setTemplateName(`${displayName} (Server)`);
            }
        } catch (error) {
            console.log(`Chưa có file mẫu ${currentTemplateFileName} trên server.`);
        } finally {
            setIsLoadingTemplate(false);
        }
    };
    loadTemplate();
  }, [mode, currentTemplateFileName]);

  useEffect(() => {
    const loadCongTrinhTemplate = async () => {
        if (mode !== 'ban') return;
        if (GLOBAL_TEMPLATE_CACHE['cong_trinh']) {
            setCongTrinhTemplateBuffer(GLOBAL_TEMPLATE_CACHE['cong_trinh'].buffer);
            setCongTrinhTemplateName(GLOBAL_TEMPLATE_CACHE['cong_trinh'].name);
            return;
        }
        setCongTrinhTemplateBuffer(null);
        setCongTrinhTemplateName('');
        try {
            const staticUrl = `${BACKEND_URL}/uploads/${TEMPLATE_FOLDER}/Cong_Trinh.xlsx?v=${Date.now()}`;
            const response = await axios.get(staticUrl, { responseType: 'arraybuffer' });
            if (response.status === 200 && response.data) {
                const buffer = response.data;
                GLOBAL_TEMPLATE_CACHE['cong_trinh'] = { buffer, name: 'Cong Trinh (Server)' };
                setCongTrinhTemplateBuffer(buffer);
                setCongTrinhTemplateName('Cong Trinh (Server)');
            }
        } catch (error) {
            console.log(`Chưa có file mẫu Cong_Trinh.xlsx trên server.`);
        }
    };
    loadCongTrinhTemplate();
  }, [mode]);

  const formatCurrency = (val: number) => 
    new Intl.NumberFormat('vi-VN', { style: 'currency', currency: 'VND' }).format(val);

  const getCustomerCode = (id: string) => customers.find(c => c.id === id)?.code || id;
  const getCustomerName = (id: string) => customers.find(c => c.id === id)?.name || '';

  const handleTemplateUpload = async (e: React.ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    if (!file) return;
    setIsUploadingTemplate(true);
    const reader = new FileReader();
    reader.onload = async (evt) => {
      if (evt.target?.result) {
          const buffer = evt.target.result as ArrayBuffer;
          const displayName = currentTemplateFileName.replace(/_/g, ' ').replace('.xlsx', '');
          const statusName = `${displayName} (Mới cập nhật)`;
          setTemplateBuffer(buffer);
          setTemplateName(statusName);
          GLOBAL_TEMPLATE_CACHE[mode] = { buffer, name: statusName };
          try {
              const formData = new FormData();
              formData.append("folderPath", TEMPLATE_FOLDER);
              formData.append("fileName", currentTemplateFileName);
              formData.append("file", file);
              await axios.post(`${BACKEND_URL}/upload-file`, formData);
              alert(`Đã lưu mẫu "${displayName}" cho phần ${mode.toUpperCase()} thành công!`, "Thành công");
          } catch (err) {
              console.error("Lỗi upload mẫu:", err);
              alert("Lưu mẫu lên server thất bại, nhưng sẽ dùng mẫu này tạm thời.", "Cảnh báo");
          } finally {
              setIsUploadingTemplate(false);
              if (fileInputRef.current) fileInputRef.current.value = '';
          }
      }
    };
    reader.readAsArrayBuffer(file);
  };

  const handleCongTrinhTemplateUpload = async (e: React.ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    if (!file) return;
    setIsUploadingCongTrinhTemplate(true);
    const reader = new FileReader();
    reader.onload = async (evt) => {
      if (evt.target?.result) {
          const buffer = evt.target.result as ArrayBuffer;
          const statusName = `Cong Trinh (Mới cập nhật)`;
          setCongTrinhTemplateBuffer(buffer);
          setCongTrinhTemplateName(statusName);
          GLOBAL_TEMPLATE_CACHE['cong_trinh'] = { buffer, name: statusName };
          try {
              const formData = new FormData();
              formData.append("folderPath", TEMPLATE_FOLDER);
              formData.append("fileName", "Cong_Trinh.xlsx");
              formData.append("file", file);
              await axios.post(`${BACKEND_URL}/upload-file`, formData);
              alert(`Đã lưu mẫu "Cong Trinh" thành công!`, "Thành công");
          } catch (err) {
              console.error("Lỗi upload mẫu:", err);
              alert("Lưu mẫu lên server thất bại, nhưng sẽ dùng mẫu này tạm thời.", "Cảnh báo");
          } finally {
              setIsUploadingCongTrinhTemplate(false);
              if (congTrinhFileInputRef.current) congTrinhFileInputRef.current.value = '';
          }
      }
    };
    reader.readAsArrayBuffer(file);
  };

  const checkDateFilter = (dateStr?: string | null) => {
      if (!dateStr) return false;
      const date = new Date(dateStr);
      if (isNaN(date.getTime())) return false;
      const mMatch = filterMonth ? (date.getMonth() + 1).toString() === filterMonth : true;
      const yMatch = filterYear ? date.getFullYear().toString() === filterYear : true;
      return mMatch && yMatch;
  };

  const exportData = useMemo(() => {
    let rows: any[] = [];

    if (mode === 'thu') {
      rows = [];
      const depGroupMap = new Map<string, any[]>();
      const depAdditionalRows: any[] = [];
      jobs.forEach(j => {
         if (j.thuCuoc > 0 && j.amisDepositDocNo && checkDateFilter(j.ngayThuCuoc)) {
             const groupKey = `${j.amisDepositDocNo}__${normalizeDateYMD(j.ngayThuCuoc)}`;
             if (!depGroupMap.has(groupKey)) depGroupMap.set(groupKey, []);
             depGroupMap.get(groupKey)?.push(j);
         }
         (j.additionalReceipts || []).forEach(r => {
             if (r.type === 'deposit' && checkDateFilter(r.date)) {
                 depAdditionalRows.push({
                     jobId: j.id, type: 'deposit_thu', rowId: `dep-add-${r.id}`,
                     date: r.date, docNo: r.docNo,
                     objCode: getCustomerCode(j.maKhCuocId), objName: getCustomerName(j.maKhCuocId),
                     desc: r.desc, amount: r.amount, tkNo: '1121', tkCo: '1388'
                 });
             }
         });
      });
      depGroupMap.forEach((groupJobs, docNo) => {
          const mainJob = groupJobs.find(j => j.amisDepositAmount !== undefined && j.amisDepositAmount > 0);
          if (mainJob) {
             rows.push({
                 jobId: mainJob.id, type: 'deposit_thu', rowId: `dep-${mainJob.id}`,
                 date: mainJob.ngayThuCuoc, docNo: mainJob.amisDepositDocNo, 
                 objCode: getCustomerCode(mainJob.maKhCuocId), objName: getCustomerName(mainJob.maKhCuocId),
                 desc: mainJob.amisDepositDesc || `Thu tiền khách hàng CƯỢC BL ${mainJob.jobCode}`, 
                 amount: mainJob.amisDepositAmount, 
                 tkNo: '1121', tkCo: '1388', 
             });
          } else {
             groupJobs.forEach(j => {
                 rows.push({
                     jobId: j.id, type: 'deposit_thu', rowId: `dep-${j.id}`,
                     date: j.ngayThuCuoc, docNo: j.amisDepositDocNo, 
                     objCode: getCustomerCode(j.maKhCuocId), objName: getCustomerName(j.maKhCuocId),
                     desc: j.amisDepositDesc || `Thu tiền khách hàng CƯỢC BL ${j.jobCode}`, 
                     amount: j.thuCuoc, 
                     tkNo: '1121', tkCo: '1388', 
                 });
             });
          }
      });
      rows.push(...depAdditionalRows);

      const lcGroupMap = new Map<string, any[]>();
      const lcAdditionalRows: any[] = [];
      jobs.forEach(j => {
          if (j.localChargeTotal > 0 && j.amisLcDocNo && checkDateFilter(j.localChargeDate)) {
               const groupKey = `${j.amisLcDocNo}__${normalizeDateYMD(j.localChargeDate)}`;
               if (!lcGroupMap.has(groupKey)) lcGroupMap.set(groupKey, []);
               lcGroupMap.get(groupKey)?.push(j);
          }
          (j.additionalReceipts || []).forEach(r => {
             if ((r.type === 'local' || r.type === 'other') && checkDateFilter(r.date)) {
                 lcAdditionalRows.push({
                     jobId: j.id, type: 'lc_thu', rowId: `lc-add-${r.id}`,
                     date: r.date, docNo: r.docNo,
                     objCode: getCustomerCode(j.customerId), objName: getCustomerName(j.customerId),
                     desc: r.desc, amount: r.amount, tkNo: '1121', tkCo: '13111'
                 });
             }
         });
      });
      lcGroupMap.forEach((groupJobs, docNo) => {
          const mainJob = groupJobs.find(j => j.amisLcAmount !== undefined);
          if (mainJob) {
              rows.push({
                   jobId: mainJob.id, type: 'lc_thu', rowId: `lc-${mainJob.id}`,
                   date: mainJob.localChargeDate, docNo: mainJob.amisLcDocNo, 
                   objCode: getCustomerCode(mainJob.customerId), objName: getCustomerName(mainJob.customerId),
                   desc: mainJob.amisLcDesc || `Thu tiền khách hàng theo hoá đơn ${mainJob.localChargeInvoice} (KIM)`, 
                   amount: mainJob.amisLcAmount, 
                   tkNo: '1121', tkCo: '13111',
               });
          } else {
              groupJobs.forEach(j => {
                   rows.push({
                       jobId: j.id, type: 'lc_thu', rowId: `lc-${j.id}`,
                       date: j.localChargeDate, docNo: j.amisLcDocNo, 
                       objCode: getCustomerCode(mainJob ? mainJob.customerId : j.customerId), objName: getCustomerName(mainJob ? mainJob.customerId : j.customerId),
                       desc: j.amisLcDesc || `Thu tiền khách hàng theo hoá đơn ${j.localChargeInvoice} (KIM)`, 
                       amount: j.localChargeTotal, 
                       tkNo: '1121', tkCo: '13111',
                   });
              });
          }
      });
      rows.push(...lcAdditionalRows);

      const extGroupMap = new Map<string, any[]>();
      const extAdditionalRows: any[] = [];
      jobs.forEach(j => {
          (j.extensions || []).forEach((ext) => {
              if (ext.total > 0 && ext.amisDocNo && checkDateFilter(ext.invoiceDate)) {
                  const groupKey = `${ext.amisDocNo}__${normalizeDateYMD(ext.invoiceDate)}`;
                  if (!extGroupMap.has(groupKey)) extGroupMap.set(groupKey, []);
                  extGroupMap.get(groupKey)?.push({ ext, job: j });
              }
          });
          (j.additionalReceipts || []).forEach(r => {
             if (r.type === 'extension' && checkDateFilter(r.date)) {
                 const extTarget = (j.extensions || []).find(e => e.id === r.extensionId);
                 const custId = extTarget ? (extTarget.customerId || j.customerId) : j.customerId;
                 extAdditionalRows.push({
                     jobId: j.id, type: 'ext_thu', extensionId: r.extensionId, rowId: `ext-add-${r.id}`,
                     date: r.date, docNo: r.docNo,
                     objCode: getCustomerCode(custId), objName: getCustomerName(custId),
                     desc: r.desc, amount: r.amount, tkNo: '1121', tkCo: '13111'
                 });
             }
         });
      });
      extGroupMap.forEach((items, docNo) => {
          const bestItem = items.find(i => i.ext.amisAmount !== undefined);
          if (bestItem) {
              const { ext, job } = bestItem;
              rows.push({
                  jobId: job.id, type: 'ext_thu', extensionId: ext.id, rowId: `ext-${ext.id}`,
                  date: ext.invoiceDate, docNo: ext.amisDocNo, 
                  objCode: getCustomerCode(ext.customerId || job.customerId), objName: getCustomerName(ext.customerId || job.customerId),
                  desc: ext.amisDesc || `Thu tiền khách hàng theo hoá đơn GH ${ext.invoice}`, 
                  amount: ext.amisAmount || ext.total, 
                  tkNo: '1121', tkCo: '13111',
              });
          } else {
              items.forEach(({ ext, job }) => {
                  rows.push({
                      jobId: job.id, type: 'ext_thu', extensionId: ext.id, rowId: `ext-${ext.id}`,
                      date: ext.invoiceDate, docNo: ext.amisDocNo, 
                      objCode: getCustomerCode(ext.customerId || job.customerId), objName: getCustomerName(ext.customerId || job.customerId),
                      desc: ext.amisDesc || `Thu tiền khách hàng theo hoá đơn GH ${ext.invoice}`, 
                      amount: ext.total, 
                      tkNo: '1121', tkCo: '13111',
                  });
              });
          }
      });
      rows.push(...extAdditionalRows);

      customReceipts.forEach(r => {
          if (checkDateFilter(r.date)) {
              const descUpper = (r.desc || '').toUpperCase();
              const isDeposit = descUpper.includes('CƯỢC') || descUpper.includes('DEPOSIT') || r.type === 'deposit';
              const tkCo = isDeposit ? '1388' : '13111';
              rows.push({ ...r, jobId: r.id, type: 'external', rowId: `custom-${r.id}`, tkNo: '1121', tkCo });
              if (r.additionalReceipts && Array.isArray(r.additionalReceipts)) {
                  r.additionalReceipts.forEach((ar: any) => {
                      if (checkDateFilter(ar.date)) {
                          const arDescUpper = (ar.desc || '').toUpperCase();
                          const arIsDeposit = ar.type === 'deposit' || arDescUpper.includes('CƯỢC');
                          const arTkCo = arIsDeposit ? '1388' : '13111';
                          rows.push({
                              jobId: r.id, type: 'external', rowId: `custom-add-${ar.id}`, date: ar.date, docNo: ar.docNo,
                              objCode: r.objCode, objName: r.objName, desc: ar.desc, amount: ar.amount, tkNo: '1121', tkCo: arTkCo
                          });
                      }
                  });
              }
          }
      });

      const refundThuGroupMap = new Map<string, any[]>();
      jobs.forEach(j => {
          // Booking Deposit Refund (Thu Hoàn Cược từ NCC/Hãng tàu)
          const docNo = j.amisBookingDepositRefundDocNo || (j.amisDepositRefundDocNo && j.amisDepositRefundDocNo.startsWith('NTTK') ? j.amisDepositRefundDocNo : undefined);
          const date = j.amisBookingDepositRefundDate || (j.amisDepositRefundDocNo && j.amisDepositRefundDocNo.startsWith('NTTK') ? j.amisDepositRefundDate : undefined);
          if (docNo && checkDateFilter(date)) {
              const groupKey = `${docNo}__${normalizeDateYMD(date)}`;
              if (!refundThuGroupMap.has(groupKey)) refundThuGroupMap.set(groupKey, []);
              refundThuGroupMap.get(groupKey)?.push(j);
          }
      });
      refundThuGroupMap.forEach((groupJobs) => {
          const mainJob = groupJobs[0];
          const docNo = mainJob.amisBookingDepositRefundDocNo || (mainJob.amisDepositRefundDocNo && mainJob.amisDepositRefundDocNo.startsWith('NTTK') ? mainJob.amisDepositRefundDocNo : '');
          const savedAmount = groupJobs.find(j => j.amisBookingDepositRefundAmount !== undefined)?.amisBookingDepositRefundAmount ?? groupJobs.find(j => j.amisDepositRefundAmount !== undefined && j.amisDepositRefundDocNo === docNo)?.amisDepositRefundAmount;
          const totalRefund = savedAmount !== undefined ? savedAmount : groupJobs.reduce((sum, item) => {
              const bDep = (item.bookingCostDetails?.deposits || []).reduce((s, d) => s + (d.amount || 0), 0);
              return sum + (bDep || item.chiCuoc || 0);
          }, 0);
          rows.push({
              jobId: mainJob.id, type: 'refund_thu', rowId: `ref-thu-${mainJob.id}`,
              date: mainJob.amisBookingDepositRefundDate || mainJob.amisDepositRefundDate, docNo: docNo,
              objCode: mainJob.line, objName: '', 
              desc: mainJob.amisBookingDepositRefundDesc || mainJob.amisDepositRefundDesc || `Thu hoàn cược lô ${mainJob.booking || mainJob.jobCode}`,
              amount: totalRefund,
              tkNo: '1121', tkCo: '1388'
          });
      });
    } 
    else if (mode === 'chi') {
        rows = [];
        const processedBookings = new Set<string>();
        const lcDocMap = new Map<string, any>();
        const todayStr = new Date().toISOString().split('T')[0];

        // Helper to aggregate amounts by DocNo
        const addToLcMap = (docNo: string, amount: number, job: JobData, date: string, desc: string) => {
            if (!lcDocMap.has(docNo)) {
                lcDocMap.set(docNo, {
                    jobId: job.id, 
                    type: 'payment_chi', 
                    rowId: `pay-${docNo}`, 
                    date: date, 
                    docNo: docNo,
                    objCode: job.line, 
                    objName: '', 
                    desc: desc, 
                    amount: 0,
                    reason: 'Chi khác', 
                    paymentContent: desc, 
                    paymentAccount: '345673979999', 
                    paymentBank: 'Ngân hàng TMCP Quân đội',
                    currency: 'VND', 
                    description: desc, 
                    tkNo: '3311', 
                    tkCo: '1121',
                });
            }
            lcDocMap.get(docNo).amount += amount;
        };

        jobs.forEach(j => {
             // HANDLE LOCAL CHARGES (Main + Additional)
             if (j.booking) {
                 if (processedBookings.has(j.booking)) return;
                 processedBookings.add(j.booking);

                 const summary = calculateBookingSummary(jobs, j.booking);
                 if (summary) {
                     // 1. Main Local Charge
                     // Use the current job's DocNo as the representative for the booking's Main LC
                     // (Assuming all jobs in booking are synced)
                     if (j.amisPaymentDocNo && checkDateFilter(j.amisPaymentDate)) {
                         const lc = summary.costDetails.localCharge;
                         const val = (lc.hasInvoice === false) ? (lc.total || 0) : ((lc.net || 0) + (lc.vat || 0));
                         addToLcMap(j.amisPaymentDocNo, val, j, j.amisPaymentDate || todayStr, j.amisPaymentDesc || '');
                     }

                     // 2. Additional Local Charges
                     (summary.costDetails.additionalLocalCharges || []).forEach(add => {
                         if (add.amisDocNo && checkDateFilter(add.amisDate)) {
                             const val = (add.hasInvoice === false) ? (add.total || 0) : ((add.net || 0) + (add.vat || 0));
                             addToLcMap(add.amisDocNo, val, j, add.amisDate || todayStr, add.amisDesc || '');
                         }
                     });
                 }
             } else {
                 // Standalone Job
                 // 1. Main Local Charge
                 if (j.amisPaymentDocNo && checkDateFilter(j.amisPaymentDate)) {
                     let val = 0;
                     if (j.bookingCostDetails) {
                         const lc = j.bookingCostDetails.localCharge;
                         val = (lc.hasInvoice === false) ? (lc.total || 0) : ((lc.net || 0) + (lc.vat || 0));
                     } else {
                         val = j.chiPayment || 0;
                     }
                     addToLcMap(j.amisPaymentDocNo, val, j, j.amisPaymentDate || todayStr, j.amisPaymentDesc || '');
                 }

                 // 2. Additional Local Charges
                 (j.bookingCostDetails?.additionalLocalCharges || []).forEach(add => {
                     if (add.amisDocNo && checkDateFilter(add.amisDate)) {
                         const val = (add.hasInvoice === false) ? (add.total || 0) : ((add.net || 0) + (add.vat || 0));
                         addToLcMap(add.amisDocNo, val, j, add.amisDate || todayStr, add.amisDesc || '');
                     }
                 });
             }
        });

        // Push aggregated LC rows
        lcDocMap.forEach(row => rows.push(row));

        const processedExtensionIds = new Set<string>();
        const processedDepositOut = new Set<string>();
        
        jobs.forEach(j => {
             // ... Deposit and Extension logic continues below ...
            if (j.amisDepositOutDocNo && !processedDepositOut.has(j.amisDepositOutDocNo) && checkDateFilter(j.amisDepositOutDate)) {
                processedDepositOut.add(j.amisDepositOutDocNo);
                let amount = 0;
                if (j.booking) {
                    const summary = calculateBookingSummary(jobs, j.booking);
                    amount = (summary?.costDetails.deposits || []).reduce((s,d) => s+d.amount, 0);
                }
                if (amount === 0) amount = j.chiCuoc || 0;
                rows.push({
                     jobId: j.id, type: 'payment_deposit', rowId: `pay-dep-${j.id}`, 
                     date: j.amisDepositOutDate || todayStr, docNo: j.amisDepositOutDocNo,
                     objCode: j.line, objName: '', desc: j.amisDepositOutDesc, amount,
                     reason: 'Chi khác', paymentContent: j.amisDepositOutDesc, paymentAccount: '345673979999', paymentBank: 'Ngân hàng TMCP Quân đội',
                     currency: 'VND', description: j.amisDepositOutDesc, tkNo: '1388', tkCo: '1121',
                });
            }
        });
        jobs.forEach(j => {
            let hasDetailedExtensions = false;
            if (j.bookingCostDetails?.extensionCosts) {
                j.bookingCostDetails.extensionCosts.forEach(ext => {
                    if (processedExtensionIds.has(ext.id)) {
                        hasDetailedExtensions = true; 
                        return;
                    }
                    if (ext.amisDocNo && checkDateFilter(ext.amisDate)) {
                        hasDetailedExtensions = true;
                        processedExtensionIds.add(ext.id);
                        rows.push({
                             jobId: j.id, type: 'payment_ext', rowId: `pay-ext-${ext.id}`, date: ext.amisDate || todayStr, docNo: ext.amisDocNo,
                             objCode: j.line, objName: '', desc: ext.amisDesc || `Chi phí gia hạn HĐ ${ext.invoice}`, amount: ext.total,
                             reason: 'Chi khác', paymentContent: ext.amisDesc, paymentAccount: '345673979999', paymentBank: 'Ngân hàng TMCP Quân đội',
                             currency: 'VND', description: ext.amisDesc, tkNo: '3311', tkCo: '1121',
                        });
                    }
                });
            }
            if (!hasDetailedExtensions && j.amisExtensionPaymentDocNo && checkDateFilter(j.amisExtensionPaymentDate)) {
                 let amount = j.amisExtensionPaymentAmount || 0;
                 if (amount === 0 && j.booking) {
                    const summary = calculateBookingSummary(jobs, j.booking);
                    if (summary) amount = (summary.costDetails.extensionCosts || []).reduce((s,e) => s+e.total, 0);
                 }
                 if (amount > 0) {
                     rows.push({
                         jobId: j.id, type: 'payment_ext', rowId: `pay-ext-legacy-${j.id}`, date: j.amisExtensionPaymentDate || todayStr, docNo: j.amisExtensionPaymentDocNo,
                         objCode: j.line, objName: '', desc: j.amisExtensionPaymentDesc || '', amount: amount,
                         reason: 'Chi khác', paymentContent: j.amisExtensionPaymentDesc, paymentAccount: '345673979999', paymentBank: 'Ngân hàng TMCP Quân đội',
                         currency: 'VND', description: j.amisExtensionPaymentDesc, tkNo: '3311', tkCo: '1121',
                    });
                 }
            }
        });
        const processedRefunds = new Set<string>();
        const pushRefundVoucher = (
            ownerJob: JobData,
            docNo: string,
            refDate: string | undefined,
            refDesc: string | undefined,
            custIdOverride?: string
        ) => {
            if (!docNo || docNo.startsWith('NTTK') || processedRefunds.has(docNo)) return;
            if (!checkDateFilter(refDate)) return;
            processedRefunds.add(docNo);

            let savedAmount: number | undefined = undefined;
            let calculatedSum = 0;

            jobs.forEach(subJ => {
                if (subJ.amisDepositRefundDocNo === docNo) {
                    if (savedAmount === undefined && subJ.amisDepositRefundAmount !== undefined && subJ.amisDepositRefundAmount > 0) {
                        savedAmount = subJ.amisDepositRefundAmount;
                    }
                    calculatedSum += (subJ.thuCuoc || 0);
                }
                (subJ.jobDeposits || []).forEach(dep => {
                    if (dep.amisDepositRefundDocNo === docNo) {
                        if (savedAmount === undefined && dep.amisDepositRefundAmount !== undefined && dep.amisDepositRefundAmount > 0) {
                            savedAmount = dep.amisDepositRefundAmount;
                        }
                        calculatedSum += (dep.amount || 0);
                    }
                });
            });

            const totalRefund = savedAmount !== undefined ? savedAmount : calculatedSum;
            const customerRefId = custIdOverride || ownerJob.maKhCuocId || ownerJob.customerId;

            rows.push({
                jobId: ownerJob.id, type: 'payment_refund', rowId: `pay-ref-${docNo}`, date: refDate || todayStr, docNo,
                objCode: getCustomerCode(customerRefId), objName: getCustomerName(customerRefId), desc: refDesc, amount: totalRefund,
                reason: 'Chi hoàn cược', paymentContent: refDesc, paymentAccount: '345673979999', paymentBank: 'Ngân hàng TMCP Quân đội',
                currency: 'VND', description: refDesc, tkNo: '1388', tkCo: '1121',
            });
        };

        jobs.forEach(j => {
            if (j.amisDepositRefundDocNo && !j.amisDepositRefundDocNo.startsWith('NTTK')) {
                pushRefundVoucher(j, j.amisDepositRefundDocNo, j.amisDepositRefundDate || j.ngayChiHoan, j.amisDepositRefundDesc);
            }
            (j.jobDeposits || []).forEach(dep => {
                if (dep.amisDepositRefundDocNo && !dep.amisDepositRefundDocNo.startsWith('NTTK')) {
                    pushRefundVoucher(j, dep.amisDepositRefundDocNo, dep.amisDepositRefundDate || dep.dateOut, dep.amisDepositRefundDesc, dep.customerId || j.maKhCuocId || j.customerId);
                }
            });
        });
        jobs.forEach(j => {
            if (j.refunds && j.refunds.length > 0) {
                j.refunds.forEach(ref => {
                    if (checkDateFilter(ref.date)) {
                        rows.push({
                            jobId: j.id, type: 'refund_overpayment', rowId: `refund-op-${ref.id}`, date: ref.date, docNo: ref.docNo,
                            objCode: getCustomerCode(j.customerId), objName: getCustomerName(j.customerId), desc: ref.desc, amount: ref.amount,
                            reason: 'Chi hoàn tiền thừa', paymentContent: ref.desc, paymentAccount: '345673979999', paymentBank: 'Ngân hàng TMCP Quân đội',
                            currency: 'VND', description: ref.desc, tkNo: '13111', tkCo: '1121',
                            refundId: ref.id // Added ID to track specific refund
                        });
                    }
                });
            }
        });
    }
    else if (mode === 'ban') {
        rows = [];
        let validJobs = jobs.filter(j => {
            const hasSell = j.sell > 0;
            const name = (j.customerName || '').toLowerCase();
            const isLhk = name.includes('long hoàng') || name.includes('lhk') || name.includes('long hoang') || name.includes('longhoang');
            return hasSell && isLhk;
        });
        validJobs.sort((a, b) => {
            const yearA = a.year || 2025;
            const yearB = b.year || 2025;
            if (yearA !== yearB) return yearA - yearB;
            const monthA = parseInt(a.month || '0', 10);
            const monthB = parseInt(b.month || '0', 10);
            if (monthA !== monthB) return monthA - monthB;
            const bookingA = String(a.booking || '').trim().toLowerCase();
            const bookingB = String(b.booking || '').trim().toLowerCase();
            return bookingA.localeCompare(bookingB);
        });
        const bookingToDocNoMap = new Map<string, string>();
        let currentDocNum = 1;
        const allGeneratedRows: any[] = [];
        validJobs.forEach(j => {
            const bookingKey = String(j.booking || '').trim();
            let docNo = '';
            if (bookingKey && bookingToDocNoMap.has(bookingKey)) {
                docNo = bookingToDocNoMap.get(bookingKey)!;
            } else {
                docNo = `BH${String(currentDocNum).padStart(5, '0')}`;
                if (bookingKey) bookingToDocNoMap.set(bookingKey, docNo);
                currentDocNum++;
            }
            const jobYear = j.year || new Date().getFullYear();
            const yy = jobYear.toString().slice(-2);
            const mm = (j.month || '01').padStart(2, '0');
            const projectCode = `K${yy}${mm}${j.jobCode}`;
            const monthInt = parseInt(j.month || '1', 10);
            const daysInMonth = new Date(jobYear, monthInt, 0).getDate(); 
            const targetDay = Math.min(30, daysInMonth);
            const dateStr = `${jobYear}-${String(monthInt).padStart(2, '0')}-${String(targetDay).padStart(2, '0')}`;
            allGeneratedRows.push({
                jobId: j.id, type: 'ban', rowId: `ban-${j.id}`, date: dateStr, docNo: docNo, objCode: getCustomerCode(j.customerId), objName: getCustomerName(j.customerId),
                desc: `Bán hàng LONG HOÀNG - KIMBERRY BILL ${j.booking || ''} là cost ${j.hbl || ''} (không xuất hoá đơn)`,
                amount: j.sell, projectCode: projectCode, month: j.month, year: j.year
            });
        });
        rows = allGeneratedRows.filter(r => {
             const mMatch = filterMonth ? r.month === filterMonth : true;
             const yMatch = filterYear ? r.year === Number(filterYear) : true;
             return mMatch && yMatch;
        });
    }
    else if (mode === 'mua') {
        const rawItems: any[] = [];
        const processedBookings = new Set<string>();
        const sortedJobs = [...jobs].sort((a, b) => {
             const yearA = a.year || 2025;
             const yearB = b.year || 2025;
             if (yearA !== yearB) return yearA - yearB;
             const monthA = parseInt(a.month || '0', 10);
             const monthB = parseInt(b.month || '0', 10);
             return monthA - monthB;
        });
        sortedJobs.forEach(j => {
            const jobYear = j.year || new Date().getFullYear();
            const jobDateFallback = new Date(jobYear, (parseInt(j.month || '1')-1), 1).toISOString().split('T')[0];
            if (j.booking) {
                if (processedBookings.has(j.booking)) return;
                processedBookings.add(j.booking);
                const details = j.bookingCostDetails;
                if (!details) return;
                const lineObj = lines.find(l => l.code.trim() === j.line.trim());
                const supplierName = lineObj ? lineObj.name : j.line;
                const defaultItemName = lineObj?.itemName || 'Phí Local Charge';
                const lc = details.localCharge;
                let lcNet = 0, lcVat = 0, lcTotal = 0;
                if (lc.hasInvoice === false) {
                    lcTotal = lc.total || 0;
                    lcNet = Math.round(lcTotal / 1.05);
                    lcVat = lcTotal - lcNet;
                } else {
                    lcNet = lc.net || 0;
                    lcVat = lc.vat || 0;
                    lcTotal = lcNet + lcVat;
                }
                if (lcTotal > 0) {
                    const iDate = lc.date || jobDateFallback;
                    rawItems.push({
                        jobId: j.id, booking: j.booking, date: iDate, invoice: lc.invoice || '', desc: `Mua hàng của ${supplierName} BILL ${j.booking}`,
                        supplierCode: j.line, supplierName: supplierName, itemName: defaultItemName, netAmount: lcNet, vatAmount: lcVat, amount: lcTotal, costType: 'Local charge', sortDate: new Date(iDate).getTime()
                    });
                }
                if (details.additionalLocalCharges) {
                    details.additionalLocalCharges.forEach(add => {
                        let aNet = 0, aVat = 0, aTotal = 0;
                        if (add.hasInvoice === false) {
                            aTotal = add.total || 0;
                            aNet = Math.round(aTotal / 1.05);
                            aVat = aTotal - aNet;
                        } else {
                            aNet = add.net || 0;
                            aVat = add.vat || 0;
                            aTotal = aNet + aVat;
                        }
                        if (aTotal > 0) {
                            const iDate = add.date || jobDateFallback;
                            rawItems.push({
                                jobId: j.id, booking: j.booking, date: iDate, invoice: add.invoice || '', desc: `Chi phí khác của ${supplierName} BILL ${j.booking}`,
                                supplierCode: j.line, supplierName: supplierName, itemName: defaultItemName, netAmount: aNet, vatAmount: aVat, amount: aTotal, costType: 'Local charge', sortDate: new Date(iDate).getTime()
                            });
                        }
                    });
                }
                if (details.extensionCosts) {
                    details.extensionCosts.forEach(ext => {
                        if (ext.total > 0) {
                            const eNet = ext.net || Math.round(ext.total / 1.05);
                            const eVat = ext.vat || (ext.total - eNet);
                            const iDate = ext.date || jobDateFallback;
                            let targetJob = j;
                            if (ext.jobCode) {
                                const specificJob = jobs.find(job => job.booking === j.booking && job.jobCode === ext.jobCode);
                                if (specificJob) targetJob = specificJob;
                            }
                            rawItems.push({
                                jobId: targetJob.id,
                                targetJobCode: targetJob.jobCode,
                                isExtension: true, 
                                booking: j.booking, 
                                date: iDate, 
                                invoice: ext.invoice || '', 
                                desc: `Mua hàng của ${supplierName} BILL ${j.booking}`,
                                supplierCode: j.line, 
                                supplierName: supplierName, 
                                itemName: 'Phí lưu bãi', 
                                lcc: 'Demurrage (DEM)', 
                                netAmount: eNet, 
                                vatAmount: eVat, 
                                amount: ext.total, 
                                costType: 'Demurrage', 
                                sortDate: new Date(iDate).getTime()
                            });
                        }
                    });
                }
            } else {
                if (j.cost > 0) {
                    const lineObj = lines.find(l => l.code.trim() === j.line.trim());
                    const supplierName = lineObj ? lineObj.name : j.line;
                    const defaultItemName = lineObj?.itemName || 'Phí Local Charge';
                    const total = j.cost;
                    const net = Math.round(total / 1.05);
                    const vat = total - net;
                    const iDate = jobDateFallback;
                    rawItems.push({
                        jobId: j.id, booking: j.booking, date: iDate, invoice: '', desc: `Mua hàng của ${supplierName} Job ${j.jobCode}`,
                        supplierCode: j.line, supplierName: supplierName, itemName: defaultItemName, netAmount: net, vatAmount: vat, amount: total, costType: 'Local charge', sortDate: new Date(iDate).getTime()
                    });
                }
            }
        });
        rawItems.sort((a, b) => a.sortDate - b.sortDate);
        const invoiceToDocMap = new Map<string, string>();
        let currentDocNum = 1;
        const allGeneratedMuaRows = rawItems.map(item => {
            const invoiceStr = item.invoice ? String(item.invoice).trim().toUpperCase() : '';
            const groupKey = invoiceStr || `NO_INV_${item.jobId}_${Math.random()}`;
            let docNo = '';
            if (invoiceStr && invoiceToDocMap.has(groupKey)) {
                docNo = invoiceToDocMap.get(groupKey)!;
            } else {
                docNo = `MH${String(currentDocNum).padStart(5, '0')}`;
                if (invoiceStr) invoiceToDocMap.set(groupKey, docNo);
                currentDocNum++;
            }
            return {
                ...item, type: 'mua', rowId: `mua-${item.jobId}-${docNo}-${Math.random()}`, docNo, invoiceNo: item.invoice, objCode: item.supplierCode, objName: item.supplierName
            };
        });
        rows = allGeneratedMuaRows.filter(r => checkDateFilter(r.date));
        if (filterInvoiceStatus === 'has_invoice') {
            rows = rows.filter(r => Boolean(r.invoiceNo && String(r.invoiceNo).trim() !== ''));
        } else if (filterInvoiceStatus === 'no_invoice') {
            rows = rows.filter(r => !r.invoiceNo || String(r.invoiceNo).trim() === '');
        }
    }

    if (filterDesc) {
        const lower = filterDesc.toLowerCase();
        rows = rows.filter(r => (r.desc || '').toLowerCase().includes(lower));
    }

    return rows.sort((a, b) => {
        const isLockedA = lockedIds.has(a.docNo);
        const isLockedB = lockedIds.has(b.docNo);
        if (isLockedA !== isLockedB) return isLockedA ? 1 : -1;
        const docCompare = (a.docNo || '').localeCompare(b.docNo || '');
        if (docCompare !== 0) return docCompare;
        return new Date(a.date).getTime() - new Date(b.date).getTime();
    });

  }, [jobs, mode, filterMonth, filterYear, filterDesc, filterInvoiceStatus, customers, customReceipts, lines, lockedIds]); 

  const totalPages = Math.ceil(exportData.length / ITEMS_PER_PAGE);
  const paginatedData = exportData.slice((currentPage - 1) * ITEMS_PER_PAGE, currentPage * ITEMS_PER_PAGE);
  const paginationRange = getPaginationRange(currentPage, totalPages);

  const handleEdit = (row: any) => {
      const job = jobs.find(j => j.id === row.jobId);
      setTargetExtensionId(null);
      setTargetRefundId(null);
      setQuickReceiveMergedJobs([]); 
      setPaymentModalInitialDocNo(undefined);

      if (mode === 'thu') {
          if (row.type === 'refund_thu') {
              setQuickReceiveJob(job!);
              setQuickReceiveMode('deposit_refund_thu');
              const matchingJobs = jobs.filter(j => {
                  if (j.id === job?.id) return false;
                  const jDoc = j.amisBookingDepositRefundDocNo || j.amisDepositRefundDocNo;
                  const jDate = j.amisBookingDepositRefundDate || j.amisDepositRefundDate;
                  return jDoc === row.docNo && isSameReceiptDate(jDate, row.date);
              });
              setQuickReceiveMergedJobs(matchingJobs);
              setIsQuickReceiveOpen(true);
          } else if (row.type === 'external') {
               const receiptId = row.jobId || row.id;
               const fullReceipt = customReceipts.find(r => r.id === receiptId);
               
               let mainJobToUse: JobData;
               let mergedJobsToUse: JobData[] = [];

               const hasExplicitIds = Array.isArray(fullReceipt?.jobIds) && fullReceipt.jobIds.length > 0;
               if (hasExplicitIds || (fullReceipt?.jobCodes && Array.isArray(fullReceipt.jobCodes) && fullReceipt.jobCodes.length > 0)) {
                    const matchedJobs = hasExplicitIds
                        ? jobs.filter(j => fullReceipt.jobIds.some((id: any) => String(id).trim() === String(j.id).trim()))
                        : jobs.filter(j =>
                            fullReceipt.jobCodes.some((code: string) => String(code).trim().toLowerCase() === String(j.jobCode).trim().toLowerCase()) &&
                            isReceiptDateCompatibleWithJob(fullReceipt.date, j, j.localChargeDate)
                          );
                    
                    if (matchedJobs.length > 0) {
                        const templateJob = matchedJobs[0];
                        
                        mainJobToUse = {
                            ...templateJob, 
                            id: fullReceipt.id, // KEEP RECEIPT ID so it saves back to customReceipts
                            
                            // FIX: Use the Job's specific values for the Row Display
                            localChargeTotal: templateJob.localChargeTotal, 
                            localChargeInvoice: templateJob.localChargeInvoice || `XXX BL ${templateJob.jobCode}`,
                            
                            // FIX: Use Receipt values for the Payment/AMIS Section
                            localChargeDate: fullReceipt.date,
                            amisLcDocNo: fullReceipt.docNo,
                            amisLcDesc: fullReceipt.desc,
                            amisLcAmount: fullReceipt.amount, // Total amount collected
                            
                            customerId: fullReceipt.objCode || templateJob.customerId,
                            customerName: fullReceipt.objName || templateJob.customerName,
                            
                            additionalReceipts: fullReceipt.additionalReceipts || [],
                        };
                        
                        mergedJobsToUse = matchedJobs.filter(j => j.id !== templateJob.id);
                    } else {
                        mainJobToUse = createDummyJob(fullReceipt, receiptId);
                    }
               } else {
                    mainJobToUse = createDummyJob(fullReceipt || row, receiptId);
               }

               setQuickReceiveJob(mainJobToUse);
               setQuickReceiveMode(fullReceipt?.type || 'other');
               setQuickReceiveMergedJobs(mergedJobsToUse);
               
               setIsQuickReceiveOpen(true);
          } else if (job) {
              setQuickReceiveJob(job);
              if (row.type === 'deposit_thu') {
                  setQuickReceiveMode('deposit');
                  const matchingJobs = jobs.filter(j => j.id !== job.id && j.amisDepositDocNo === row.docNo && isSameReceiptDate(j.ngayThuCuoc, row.date));
                  setQuickReceiveMergedJobs(matchingJobs);
              }
              else if (row.type === 'ext_thu') {
                  setQuickReceiveMode('extension');
                  setTargetExtensionId(row.extensionId);
                  const matchingJobs = jobs.filter(j => 
                      j.id !== job.id && 
                      (j.extensions || []).some(e => e.amisDocNo === row.docNo && isSameReceiptDate(e.invoiceDate, row.date))
                  );
                  setQuickReceiveMergedJobs(matchingJobs);
              }
              else {
                  setQuickReceiveMode('local');
                  const matchingJobs = jobs.filter(j => j.id !== job.id && j.amisLcDocNo === row.docNo && isSameReceiptDate(j.localChargeDate, row.date));
                  setQuickReceiveMergedJobs(matchingJobs);
              }
              setIsQuickReceiveOpen(true);
          }
      } 
      else if (mode === 'chi' && job) {
          if (row.type === 'payment_refund') {
              setQuickReceiveJob(job);
              setQuickReceiveMode('deposit_refund');
              setTargetDepositRefundDocNo(row.docNo);
              const matchingJobs = jobs.filter(j =>
                  j.id !== job.id && (
                      j.amisDepositRefundDocNo === row.docNo ||
                      (j.jobDeposits || []).some(d => d.amisDepositRefundDocNo === row.docNo)
                  )
              );
              setQuickReceiveMergedJobs(matchingJobs);
              setIsQuickReceiveOpen(true);
          } else if (row.type === 'refund_overpayment') {
              setQuickReceiveJob(job);
              setQuickReceiveMode('refund_overpayment');
              setTargetDepositRefundDocNo(null);
              setTargetRefundId(row.refundId); // Pass Refund ID
              const matchingJobs = jobs.filter(j => 
                  j.id !== job.id && 
                  (j.refunds || []).some(r => r.docNo === row.docNo && isSameReceiptDate(r.date, row.date))
              );
              setQuickReceiveMergedJobs(matchingJobs);
              setIsQuickReceiveOpen(true);
          } else {
              setSelectedJobForModal(job);
              setPaymentModalInitialDocNo(row.docNo); 
              if (row.type === 'payment_deposit') setPaymentType('deposit');
              else if (row.type === 'payment_ext') setPaymentType('extension');
              else setPaymentType('local');
              setIsPaymentModalOpen(true);
          }
      }
      else if (mode === 'ban' && job) {
          setSalesJob(job);
          setSalesInitialData({
              docNo: row.docNo, date: row.date, docDate: row.date, amount: row.amount, description: row.desc, projectCode: row.projectCode
          });
          setIsSalesModalOpen(true);
      }
      else if (mode === 'mua' && job) {
          setEditingJob(job);
          setPurchaseInitialData({
              docNo: row.docNo, date: row.date, invoiceNo: row.invoiceNo, supplierCode: row.objCode, supplierName: row.objName, description: row.desc, itemName: row.itemName, netAmount: row.netAmount, vatAmount: row.vatAmount, purchaseType: 'Mua hàng trong nước không qua kho', paymentMethod: 'Chưa thanh toán', tkCost: '63211', tkPayable: '3311', vatRate: '5%', tkVat: '1331'
          });
          const dummyBooking = calculateBookingSummary(jobs, job.booking) || {
              bookingId: job.booking || 'UNKNOWN', month: job.month, year: job.year, line: job.line, jobCount: 1, totalCost: 0, totalSell: 0, totalProfit: 0, totalCont20: 0, totalCont40: 0, jobs: [job], costDetails: job.bookingCostDetails || { localCharge: { invoice: '', date: '', net: 0, vat: 0, total: 0 }, extensionCosts: [], deposits: [] }
          };
          setPurchaseBooking(dummyBooking);
          setIsPurchaseModalOpen(true);
      }
  };

  const createDummyJob = (data: any, id: string): JobData => ({
      ...INITIAL_JOB,
      id: id,
      jobCode: 'THU-KHAC',
      localChargeDate: data.date,
      amisLcDocNo: data.docNo,
      amisLcDesc: data.desc,
      localChargeTotal: data.amount,
      localChargeInvoice: data.invoice || '',
      customerId: data.objCode,
      customerName: data.objName,
      additionalReceipts: data.additionalReceipts || []
  });

  const handleSaveJobEdit = (updatedJob: JobData, newCustomer?: Customer) => {
      if (onUpdateJob) onUpdateJob(updatedJob);
      if (newCustomer && onAddCustomer) onAddCustomer(newCustomer);
      setIsJobModalOpen(false);
  };

  const handleSaveSales = (data: any) => {
      setIsSalesModalOpen(false);
  };

  const handleSavePurchase = (data: any) => {
      if (editingJob && onUpdateJob) {
          const updatedJob = { ...editingJob };
          if (!updatedJob.bookingCostDetails) {
               updatedJob.bookingCostDetails = { 
                   localCharge: { invoice: '', date: '', net: 0, vat: 0, total: 0, hasInvoice: false }, 
                   extensionCosts: [], deposits: [] 
               };
          }
          updatedJob.bookingCostDetails.localCharge = {
              ...updatedJob.bookingCostDetails.localCharge,
              invoice: data.invoiceNo, date: data.date, net: data.netAmount, vat: data.vatAmount, total: (data.netAmount || 0) + (data.vatAmount || 0)
          };
          onUpdateJob(updatedJob);
      }
      setIsPurchaseModalOpen(false);
  };

  const handleDelete = async (row: any) => {
      if (!await confirm("Bạn có chắc muốn xóa chứng từ này khỏi danh sách AMIS? (Dữ liệu gốc vẫn giữ, chỉ xóa số chứng từ)")) return;
      if (row.type === 'external') {
          if (row.rowId && row.rowId.includes('add')) {
              const parentId = String(row.jobId || row.id || '');
              const newR = customReceipts.map(r => {
                  if (String(r.id) === parentId) {
                      return {
                          ...r,
                          additionalReceipts: (r.additionalReceipts || []).filter((ar: any) => `custom-add-${ar.id}` !== row.rowId)
                      };
                  }
                  return r;
              });
              if (onUpdateCustomReceipts) onUpdateCustomReceipts(newR);
          } else {
              const targetId = String(row.jobId || row.id || '');
              if (onDeleteCustomReceipt) {
                  onDeleteCustomReceipt(targetId);
              }
              if (onUpdateCustomReceipts) {
                  const newR = customReceipts.filter(r => String(r.id) !== targetId);
                  onUpdateCustomReceipts(newR);
              }
          }
          return;
      }

      if (!onUpdateJob) return;

      // Handle grouped vouchers (clearing only jobs sharing the same DocNo AND same date)
      if (row.type === 'deposit_thu' && !row.rowId?.includes('add')) {
          const matchingJobs = jobs.filter(j => (j.amisDepositDocNo === row.docNo && isSameReceiptDate(j.ngayThuCuoc, row.date)) || (row.jobId && j.id === row.jobId));
          const updatedJobs = matchingJobs.map(j => ({ ...j, amisDepositDocNo: '', amisDepositDesc: '', amisDepositAmount: 0, amisDepositAccount: '' }));
          if (updatedJobs.length > 0) onUpdateJob(updatedJobs);
          return;
      }
      if (row.type === 'lc_thu' && !row.rowId?.includes('add')) {
          const matchingJobs = jobs.filter(j => (j.amisLcDocNo === row.docNo && isSameReceiptDate(j.localChargeDate, row.date)) || (row.jobId && j.id === row.jobId));
          const updatedJobs = matchingJobs.map(j => ({ ...j, amisLcDocNo: '', amisLcDesc: '', amisLcAmount: 0, amisLcAccount: '' }));
          if (updatedJobs.length > 0) onUpdateJob(updatedJobs);
          return;
      }
      if (row.type === 'ext_thu' && !row.rowId?.includes('add')) {
          const matchingJobs = jobs.filter(j => (j.extensions || []).some(e => e.amisDocNo === row.docNo && isSameReceiptDate(e.invoiceDate, row.date)) || (row.jobId && j.id === row.jobId));
          const updatedJobs = matchingJobs.map(j => {
              const updatedExtensions = (j.extensions || []).map(e => ((e.amisDocNo === row.docNo && isSameReceiptDate(e.invoiceDate, row.date)) || (row.extId && e.id === row.extId)) ? { ...e, amisDocNo: '', amisDesc: '', amisAmount: 0, amisAccount: '' } : e);
              return { ...j, extensions: updatedExtensions };
          });
          if (updatedJobs.length > 0) onUpdateJob(updatedJobs);
          return;
      }
      if (row.type === 'payment_chi') {
          const matchingJobs = jobs.filter(j => j.amisPaymentDocNo === row.docNo || (row.jobId && j.id === row.jobId));
          const updatedJobs = matchingJobs.map(j => ({ ...j, amisPaymentDocNo: '', amisPaymentDesc: '', amisPaymentDate: '', amisPaymentAmount: 0 }));
          if (updatedJobs.length > 0) onUpdateJob(updatedJobs);
          return;
      }
      if (row.type === 'payment_deposit') {
          const matchingJobs = jobs.filter(j => j.amisDepositOutDocNo === row.docNo || (row.jobId && j.id === row.jobId));
          const updatedJobs = matchingJobs.map(j => ({ ...j, amisDepositOutDocNo: '', amisDepositOutDesc: '', amisDepositOutDate: '', amisDepositOutAmount: 0 }));
          if (updatedJobs.length > 0) onUpdateJob(updatedJobs);
          return;
      }
      if (row.type === 'payment_ext') {
          const matchingJobs = jobs.filter(j => j.amisExtensionPaymentDocNo === row.docNo || (j.bookingCostDetails?.extensionCosts || []).some(e => e.amisDocNo === row.docNo) || (row.jobId && j.id === row.jobId));
          const updatedJobs = matchingJobs.map(j => {
              const updatedJob = { ...j };
              if (updatedJob.bookingCostDetails?.extensionCosts) {
                  updatedJob.bookingCostDetails.extensionCosts = updatedJob.bookingCostDetails.extensionCosts.map(e => ({
                      ...e,
                      amisDocNo: e.amisDocNo === row.docNo ? '' : e.amisDocNo,
                      amisDesc: e.amisDocNo === row.docNo ? '' : e.amisDesc,
                      amisDate: e.amisDocNo === row.docNo ? '' : e.amisDate
                  }));
              }
              if (updatedJob.amisExtensionPaymentDocNo === row.docNo) {
                  updatedJob.amisExtensionPaymentDocNo = '';
                  updatedJob.amisExtensionPaymentDesc = '';
                  updatedJob.amisExtensionPaymentDate = '';
                  updatedJob.amisExtensionPaymentAmount = 0;
              }
              return updatedJob;
          });
          if (updatedJobs.length > 0) onUpdateJob(updatedJobs);
          return;
      }
      if (row.type === 'refund_thu') {
          const matchingJobs = jobs.filter(j => j.amisBookingDepositRefundDocNo === row.docNo || (j.amisDepositRefundDocNo === row.docNo && row.docNo.startsWith('NTTK')) || (row.jobId && j.id === row.jobId));
          const updatedJobs = matchingJobs.map(j => ({
              ...j,
              amisBookingDepositRefundDocNo: '',
              amisBookingDepositRefundDesc: '',
              amisBookingDepositRefundDate: '',
              amisBookingDepositRefundAmount: 0,
              ...(j.amisDepositRefundDocNo === row.docNo ? {
                  amisDepositRefundDocNo: '',
                  amisDepositRefundDesc: '',
                  amisDepositRefundDate: '',
                  amisDepositRefundAmount: 0
              } : {})
          }));
          if (updatedJobs.length > 0) onUpdateJob(updatedJobs);
          return;
      }
      if (row.type === 'payment_refund') {
          const matchingJobs = jobs.filter(j =>
              j.amisDepositRefundDocNo === row.docNo ||
              (j.jobDeposits || []).some(d => d.amisDepositRefundDocNo === row.docNo) ||
              (row.jobId && j.id === row.jobId)
          );
          const updatedJobs = matchingJobs.map(j => {
              const updated: JobData = { ...j };
              if (updated.amisDepositRefundDocNo === row.docNo) {
                  updated.amisDepositRefundDocNo = '';
                  updated.amisDepositRefundDesc = '';
                  updated.amisDepositRefundDate = '';
                  updated.amisDepositRefundAmount = 0;
              }
              if (updated.jobDeposits && updated.jobDeposits.length > 0) {
                  updated.jobDeposits = updated.jobDeposits.map(d =>
                      d.amisDepositRefundDocNo === row.docNo
                          ? { ...d, amisDepositRefundDocNo: '', amisDepositRefundDesc: '', amisDepositRefundDate: '', amisDepositRefundAmount: 0 }
                          : d
                  );
              }
              return updated;
          });
          if (updatedJobs.length > 0) onUpdateJob(updatedJobs);
          return;
      }

      // Fallback for single job types or additional receipts
      const job = jobs.find(j => j.id === row.jobId);
      if (job) {
          const updatedJob = { ...job };
          if (row.type === 'deposit_thu' && row.rowId?.includes('add')) {
              updatedJob.additionalReceipts = (updatedJob.additionalReceipts || []).filter(r => `dep-add-${r.id}` !== row.rowId);
          } else if (row.type === 'lc_thu' && row.rowId?.includes('add')) {
              updatedJob.additionalReceipts = (updatedJob.additionalReceipts || []).filter(r => `lc-add-${r.id}` !== row.rowId);
          } else if (row.type === 'ext_thu' && row.rowId?.includes('add')) {
              updatedJob.additionalReceipts = (updatedJob.additionalReceipts || []).filter(r => `ext-add-${r.id}` !== row.rowId);
          } else if (row.type === 'refund_overpayment') {
              updatedJob.refunds = (updatedJob.refunds || []).filter(r => r.docNo !== row.docNo && (!row.refundId || r.id !== row.refundId));
          }
          onUpdateJob(updatedJob);
      }
  };

  const handleSavePayment = (data: any) => {
      if (selectedJobForModal && onUpdateJob) {
          let docField: keyof JobData = 'amisPaymentDocNo';
          let descField: keyof JobData = 'amisPaymentDesc';
          let dateField: keyof JobData = 'amisPaymentDate';
          if (paymentType === 'deposit') {
              docField = 'amisDepositOutDocNo'; descField = 'amisDepositOutDesc'; dateField = 'amisDepositOutDate';
          } else if (paymentType === 'extension') {
              docField = 'amisExtensionPaymentDocNo'; descField = 'amisExtensionPaymentDesc'; dateField = 'amisExtensionPaymentDate';
          }
          const oldDocNo = paymentModalInitialDocNo || selectedJobForModal[docField];
          const targetJobs = (oldDocNo && typeof oldDocNo === 'string')
             ? jobs.filter(j => {
                 if (paymentType === 'extension') return j.bookingCostDetails?.extensionCosts.some(e => e.amisDocNo === oldDocNo) || j.amisExtensionPaymentDocNo === oldDocNo;
                 return j[docField] === oldDocNo;
             }) 
             : [selectedJobForModal]; 
          targetJobs.forEach(job => {
              const updatedJob = { ...job };
              if (paymentType !== 'extension') { (updatedJob as any)[docField] = data.docNo; (updatedJob as any)[dateField] = data.date; }
              if (job.id === selectedJobForModal.id) {
                  (updatedJob as any)[descField] = data.paymentContent;
                  if (paymentType === 'extension') {
                      updatedJob.amisExtensionPaymentAmount = data.amount; updatedJob.amisExtensionPaymentDocNo = data.docNo; updatedJob.amisExtensionPaymentDate = data.date; updatedJob.amisExtensionPaymentDesc = data.paymentContent;
                      if (updatedJob.bookingCostDetails) {
                          const docNoToEdit = paymentModalInitialDocNo; 
                          updatedJob.bookingCostDetails.extensionCosts = updatedJob.bookingCostDetails.extensionCosts.map(ext => {
                              if (data.selectedExtensionIds && data.selectedExtensionIds.includes(ext.id)) return { ...ext, amisDocNo: data.docNo, amisDesc: data.paymentContent, amisDate: data.date };
                              else if (docNoToEdit && ext.amisDocNo === docNoToEdit) return { ...ext, amisDocNo: '', amisDesc: '', amisDate: '' };
                              return ext;
                          });
                      }
                  }
              } else if (paymentType === 'extension') {
                   if (updatedJob.bookingCostDetails) {
                          const docNoToEdit = paymentModalInitialDocNo; 
                          updatedJob.bookingCostDetails.extensionCosts = updatedJob.bookingCostDetails.extensionCosts.map(ext => {
                              if (data.selectedExtensionIds && data.selectedExtensionIds.includes(ext.id)) return { ...ext, amisDocNo: data.docNo, amisDesc: data.paymentContent, amisDate: data.date };
                              else if (docNoToEdit && ext.amisDocNo === docNoToEdit) return { ...ext, amisDocNo: '', amisDesc: '', amisDate: '' };
                              return ext;
                          });
                   }
              }
              onUpdateJob(updatedJob);
          });
          setIsPaymentModalOpen(false);
      }
  };

  const handleBulkLock = async () => {
      const idsToLock = Array.from(selectedIds);
      if (idsToLock.length === 0) return;
      if (await confirm(`Xác nhận khóa ${idsToLock.length} phiếu đã chọn?`)) { onToggleLock(idsToLock); setSelectedIds(new Set()); }
  };

  const handleExportClick = () => {
    const rowsToExport = selectedIds.size > 0 ? exportData.filter(d => selectedIds.has(d.docNo)) : [];
    if (rowsToExport.length === 0) { alert("Vui lòng chọn ít nhất một phiếu để xuất Excel.", "Thông báo"); return; }
    
    setExportStartVoucher('');
    setIsExportPromptOpen(true);
  };

  const executeExport = async (startVoucher?: string) => {
    const rowsToExport = selectedIds.size > 0 ? exportData.filter(d => selectedIds.has(d.docNo)) : [];
    if (rowsToExport.length === 0) { alert("Vui lòng chọn ít nhất một phiếu để xuất Excel.", "Thông báo"); return; }

    const docNoMapping = new Map<string, string>();
    if (startVoucher) {
        const startMatch = startVoucher.match(/^([A-Za-z\-_]*)(\d+)$/);
        if (startMatch) {
            const startPrefix = startMatch[1];
            const startNum = parseInt(startMatch[2], 10);
            const padLength = startMatch[2].length;

            const uniqueDocNos = Array.from(new Set(rowsToExport.map(r => r.docNo)));
            
            // Sort unique docNos by their numeric part
            uniqueDocNos.sort((a: any, b: any) => {
                const matchA = typeof a === 'string' ? a.match(/^([A-Za-z\-_]*)(\d+)$/) : null;
                const matchB = typeof b === 'string' ? b.match(/^([A-Za-z\-_]*)(\d+)$/) : null;
                const numA = matchA ? parseInt(matchA[2], 10) : 0;
                const numB = matchB ? parseInt(matchB[2], 10) : 0;
                return numA - numB;
            });

            uniqueDocNos.forEach((origDocNo: any, idx) => {
                const newNum = startNum + idx;
                docNoMapping.set(origDocNo, `${startPrefix}${String(newNum).padStart(padLength, '0')}`);
            });
        }
    }

    const workbook = new ExcelJS.Workbook();
    if (templateBuffer) await workbook.xlsx.load(templateBuffer);
    else workbook.addWorksheet("Amis Export");
    const worksheet = workbook.getWorksheet(1);
    if (!worksheet) return;
    const START_ROW = 9;
    const styleRow = templateBuffer ? worksheet.getRow(START_ROW) : null;
    let currentRowIndex = START_ROW;
    for (let index = 0; index < rowsToExport.length; index++) {
        const data = rowsToExport[index];

        let exportDocNo = data.docNo;
        if (startVoucher) {
            if (docNoMapping.has(data.docNo)) {
                exportDocNo = docNoMapping.get(data.docNo)!;
            } else if (index === 0) {
                exportDocNo = startVoucher;
            }
        }

        if (mode === 'mua') {
            const rowBooking = data.booking;
            let bookingJobs = rowBooking ? jobs.filter(j => j.booking === rowBooking) : [jobs.find(j => j.id === data.jobId)].filter(Boolean);
            
            if (data.isExtension) {
                if (data.targetJobCode) {
                    const specJob = jobs.find(j => j.jobCode === data.targetJobCode && j.booking === rowBooking);
                    if (specJob) bookingJobs = [specJob];
                } else {
                    bookingJobs = [jobs.find(j => j.id === data.jobId)].filter(Boolean);
                }
            }
            
            if (bookingJobs.length > 0) {
                const jobWeights = bookingJobs.map(job => {
                    const kimberry = (job.cont20 * 250000) + (job.cont40 * 500000);
                    const other = (job.feeCic||0) + (job.feePsc||0) + (job.feeEmc||0) + (job.feeOther||0);
                    const rawAdj = job.cost - kimberry - other;
                    return Math.max(0, rawAdj); 
                });
                const totalWeight = jobWeights.reduce((a, b) => a + b, 0);
                
                const distribute = (total: number, weights: number[], totalW: number) => {
                    if (totalW === 0) {
                        if (total === 0) return Array(bookingJobs.length).fill(0);
                        const base = Math.floor(total / bookingJobs.length);
                        const remainder = total - (base * bookingJobs.length);
                        return Array(bookingJobs.length).fill(0).map((_, i) => base + (i < remainder ? 1 : 0));
                    }
                    const rawShares = weights.map(w => (total * w) / totalW);
                    const intShares = rawShares.map(s => Math.floor(s));
                    const currentSum = intShares.reduce((a, b) => a + b, 0);
                    const diff = total - currentSum;
                    
                    const decimals = rawShares.map((s, i) => ({ val: s - Math.floor(s), idx: i }));
                    decimals.sort((a, b) => b.val - a.val);
                    
                    for(let i=0; i<diff; i++) {
                        intShares[decimals[i].idx]++;
                    }
                    return intShares;
                };

                const allocatedNet = distribute(data.netAmount, jobWeights, totalWeight);
                const allocatedVat = distribute(data.vatAmount, jobWeights, totalWeight);

                bookingJobs.forEach((job, idx) => {
                    const row = worksheet.getRow(currentRowIndex);
                    if (styleRow && currentRowIndex > START_ROW) {
                         for(let i = 1; i <= styleRow.cellCount; i++) {
                             const sourceCell = styleRow.getCell(i);
                             const targetCell = row.getCell(i);
                             targetCell.style = sourceCell.style;
                             if (sourceCell.border) targetCell.border = sourceCell.border;
                             if (sourceCell.fill) targetCell.fill = sourceCell.fill;
                             if (sourceCell.font) targetCell.font = sourceCell.font;
                             if (sourceCell.alignment) targetCell.alignment = sourceCell.alignment;
                         }
                         row.height = styleRow.height;
                    }

                    const jobYear = job.year || new Date().getFullYear();
                    const yy = jobYear.toString().slice(-2);
                    const mm = job.month.padStart(2, "0");
                    const projectCode = `K${yy}${mm}${job.jobCode}`;

                    row.getCell(1).value = "Mua hàng trong nước không qua kho"; 
                    row.getCell(2).value = "Chưa thanh toán"; 
                    row.getCell(3).value = "Nhận kèm hóa đơn"; 
                    row.getCell(4).value = formatDateVN(data.date); 
                    row.getCell(5).value = formatDateVN(data.date); 
                    row.getCell(6).value = "1"; 
                    row.getCell(7).value = exportDocNo; 
                    row.getCell(10).value = data.invoiceNo; 
                    row.getCell(11).value = formatDateVN(data.date); 
                    row.getCell(14).value = data.objCode; 
                    row.getCell(19).value = data.desc; 
                    row.getCell(26).value = "VND"; 
                    row.getCell(28).value = data.lcc || "LCC"; 
                    row.getCell(29).value = data.itemName; 
                    row.getCell(30).value = "Không"; 
                    row.getCell(33).value = "63211"; 
                    row.getCell(34).value = "3311"; 
                    row.getCell(35).value = "Lô"; 
                    row.getCell(36).value = "1"; 
                    row.getCell(37).value = allocatedNet[idx]; 
                    row.getCell(43).value = "5"; 
                    row.getCell(45).value = allocatedVat[idx]; 
                    row.getCell(54).value = projectCode; 

                    row.commit();
                    currentRowIndex++;
                });
            }
        } else {
            const row = worksheet.getRow(currentRowIndex);
            if (styleRow && currentRowIndex > START_ROW) {
                 for(let i = 1; i <= styleRow.cellCount; i++) {
                     const sourceCell = styleRow.getCell(i);
                     const targetCell = row.getCell(i);
                     targetCell.style = sourceCell.style;
                     if (sourceCell.border) targetCell.border = sourceCell.border;
                     if (sourceCell.fill) targetCell.fill = sourceCell.fill;
                     if (sourceCell.font) targetCell.font = sourceCell.font;
                     if (sourceCell.alignment) targetCell.alignment = sourceCell.alignment;
                 }
                 row.height = styleRow.height;
            }

            if (mode === 'thu') {
                row.getCell(1).value = formatDateVN(data.date); row.getCell(2).value = formatDateVN(data.date); row.getCell(3).value = exportDocNo; row.getCell(4).value = data.objCode; row.getCell(5).value = data.objName; row.getCell(7).value = "345673979999"; row.getCell(8).value = "Ngân hàng TMCP Quân đội (MB)"; row.getCell(9).value = "Thu khác"; row.getCell(10).value = data.desc; row.getCell(12).value = "VND"; row.getCell(14).value = data.desc; row.getCell(15).value = data.tkNo; row.getCell(16).value = data.tkCo; row.getCell(17).value = data.amount; row.getCell(19).value = data.objCode;
            } else if (mode === 'chi') {
                row.getCell(1).value = "Ủy nhiệm chi"; row.getCell(2).value = formatDateVN(data.date); row.getCell(3).value = formatDateVN(data.date); row.getCell(4).value = exportDocNo; row.getCell(5).value = "Chi khác"; row.getCell(6).value = data.paymentContent || data.desc; row.getCell(7).value = "345673979999"; row.getCell(8).value = "Ngân hàng TMCP Quân đội"; row.getCell(9).value = data.objCode; row.getCell(10).value = data.objName; row.getCell(19).value = "VND"; row.getCell(21).value = data.paymentContent || data.desc; row.getCell(22).value = data.tkNo; row.getCell(23).value = data.tkCo; row.getCell(24).value = data.amount; row.getCell(26).value = data.objCode;
            } else if (mode === 'ban') {
                row.getCell(1).value = "Bán hàng hóa trong nước"; row.getCell(2).value = "Chưa thu tiền"; row.getCell(3).value = "Không"; row.getCell(4).value = "Không"; row.getCell(6).value = formatDateVN(data.date); row.getCell(7).value = formatDateVN(data.date); row.getCell(8).value = exportDocNo; row.getCell(14).value = "LONGHOANGKIMBERRY"; row.getCell(22).value = data.desc; row.getCell(28).value = "VND"; row.getCell(30).value = "AGENT FEE"; row.getCell(33).value = "Không"; row.getCell(36).value = "13112"; row.getCell(37).value = "51111"; row.getCell(39).value = 1; row.getCell(40).value = data.amount; row.getCell(51).value = "0"; row.getCell(55).value = "33311"; row.getCell(61).value = data.projectCode;
            }
            row.commit();
            currentRowIndex++;
        }
    }
    const buffer = await workbook.xlsx.writeBuffer();
    const fileNameMap: Record<string, string> = { thu: "Phieuthu.xlsx", chi: "Phieuchi.xlsx", ban: "Banhang.xlsx", mua: "Muahang.xlsx" };
    const fileName = fileNameMap[mode] || `Export_${mode}.xlsx`;
    const blob = new Blob([buffer], { type: "application/vnd.openxmlformats-officedocument.spreadsheetml.sheet" });

    if (isAutoSavePath) {
        try {
            const formData = new FormData();
            formData.append("file", blob, fileName); formData.append("targetDir", "E:\\ServerData");
            const response = await axios.post(`${BACKEND_URL}/save-excel`, formData, { headers: { "Content-Type": "multipart/form-data" } });
            if (response.data?.success) alert(`Đã xuất và lưu file "${fileName}" vào E:\\ServerData thành công!`, "Thành công");
            else throw new Error(response.data?.message || "Server did not confirm save.");
        } catch (err) {
            console.warn("Không thể lưu trực tiếp vào Server. Đang tải xuống máy...", err);
            const url = window.URL.createObjectURL(blob);
            const anchor = document.createElement("a"); anchor.href = url; anchor.download = fileName; anchor.click(); window.URL.revokeObjectURL(url);
        }
    } else {
        try {
            if ((window as any).showSaveFilePicker) {
                const handle = await (window as any).showSaveFilePicker({
                    suggestedName: fileName,
                    types: [{
                        description: 'Excel Files',
                        accept: {
                            'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet': ['.xlsx']
                        }
                    }]
                });
                const writable = await handle.createWritable();
                await writable.write(blob);
                await writable.close();
                alert(`Đã xuất và lưu file "${fileName}" thành công!`, "Thành công");
            } else {
                const url = window.URL.createObjectURL(blob);
                const anchor = document.createElement("a"); anchor.href = url; anchor.download = fileName; anchor.click(); window.URL.revokeObjectURL(url);
            }
        } catch (e: any) {
            if (e.name !== 'AbortError') {
                const url = window.URL.createObjectURL(blob);
                const anchor = document.createElement("a"); anchor.href = url; anchor.download = fileName; anchor.click(); window.URL.revokeObjectURL(url);
            }
        }
    }
    const idsToLock = Array.from(selectedIds);
    if (idsToLock.length > 0) onToggleLock(idsToLock);
    setSelectedIds(new Set());
  };

  const executeExportCongTrinh = async () => {
    const rowsToExport = selectedIds.size > 0 ? exportData.filter(d => selectedIds.has(d.docNo)) : [];
    if (rowsToExport.length === 0) { alert("Vui lòng chọn ít nhất một phiếu để xuất.", "Thông báo"); return; }

    const workbook = new ExcelJS.Workbook();
    let congTrinhBuffer = congTrinhTemplateBuffer || GLOBAL_TEMPLATE_CACHE['cong_trinh']?.buffer;
    if (!congTrinhBuffer) {
        try {
            const staticUrl = `${BACKEND_URL}/uploads/${TEMPLATE_FOLDER}/Cong_Trinh.xlsx?v=${Date.now()}`;
            const response = await axios.get(staticUrl, { responseType: 'arraybuffer' });
            congTrinhBuffer = response.data;
            GLOBAL_TEMPLATE_CACHE['cong_trinh'] = { buffer: congTrinhBuffer, name: 'Cong_Trinh.xlsx' };
            setCongTrinhTemplateBuffer(congTrinhBuffer);
            setCongTrinhTemplateName('Cong_Trinh.xlsx');
        } catch (err) {
            console.warn("Could not load Cong_Trinh.xlsx template from server", err);
        }
    }

    if (congTrinhBuffer) {
        await workbook.xlsx.load(congTrinhBuffer);
    } else {
        workbook.addWorksheet("Cong Trinh");
    }

    const worksheet = workbook.getWorksheet(1);
    if (!worksheet) return;
    const START_ROW = 8;
    const styleRow = congTrinhBuffer ? worksheet.getRow(START_ROW) : null;
    
    rowsToExport.forEach((data, index) => {
        const currentRowIndex = START_ROW + index;
        const row = worksheet.getRow(currentRowIndex);
        if (styleRow && currentRowIndex > START_ROW) {
             for(let i = 1; i <= styleRow.cellCount; i++) {
                 const sourceCell = styleRow.getCell(i);
                 const targetCell = row.getCell(i);
                 targetCell.style = sourceCell.style;
                 if (sourceCell.border) targetCell.border = sourceCell.border;
                 if (sourceCell.fill) targetCell.fill = sourceCell.fill;
                 if (sourceCell.font) targetCell.font = sourceCell.font;
                 if (sourceCell.alignment) targetCell.alignment = sourceCell.alignment;
             }
             row.height = styleRow.height;
        }

        row.getCell(1).value = data.projectCode;
        row.getCell(2).value = data.projectCode.substring(5);
        row.commit();
    });

    const buffer = await workbook.xlsx.writeBuffer();
    const fileName = "Cong_Trinh.xlsx";
    const blob = new Blob([buffer], { type: "application/vnd.openxmlformats-officedocument.spreadsheetml.sheet" });

    if (isAutoSavePath) {
        try {
            const formData = new FormData();
            formData.append("file", blob, fileName); formData.append("targetDir", "E:\\ServerData");
            const response = await axios.post(`${BACKEND_URL}/save-excel`, formData, { headers: { "Content-Type": "multipart/form-data" } });
            if (response.data?.success) alert(`Đã xuất và lưu file "${fileName}" vào E:\\ServerData thành công!`, "Thành công");
            else throw new Error(response.data?.message || "Server did not confirm save.");
        } catch (err) {
            console.warn("Không thể lưu trực tiếp vào Server. Đang tải xuống máy...", err);
            const url = window.URL.createObjectURL(blob);
            const anchor = document.createElement("a"); anchor.href = url; anchor.download = fileName; anchor.click(); window.URL.revokeObjectURL(url);
        }
    } else {
        try {
            if ((window as any).showSaveFilePicker) {
                const handle = await (window as any).showSaveFilePicker({
                    suggestedName: fileName,
                    types: [{
                        description: 'Excel Files',
                        accept: {
                            'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet': ['.xlsx']
                        }
                    }]
                });
                const writable = await handle.createWritable();
                await writable.write(blob);
                await writable.close();
                alert(`Đã xuất và lưu file "${fileName}" thành công!`, "Thành công");
            } else {
                const url = window.URL.createObjectURL(blob);
                const anchor = document.createElement("a"); anchor.href = url; anchor.download = fileName; anchor.click(); window.URL.revokeObjectURL(url);
            }
        } catch (e: any) {
            if (e.name !== 'AbortError') {
                const url = window.URL.createObjectURL(blob);
                const anchor = document.createElement("a"); anchor.href = url; anchor.download = fileName; anchor.click(); window.URL.revokeObjectURL(url);
            }
        }
    }
    
    // Không tự động khóa dòng khi xuất công trình
    setSelectedIds(new Set());
  };

  const titles = { thu: 'Phiếu Thu Tiền', chi: 'Phiếu Chi Tiền', ban: 'Phiếu Bán Hàng', mua: 'Phiếu Mua Hàng' };
  const unlockedCount = exportData.filter(r => !lockedIds.has(r.docNo)).length;
  const isAllSelected = unlockedCount > 0 && selectedIds.size === unlockedCount;

  const handleSelectAll = () => {
    const unlockedRows = exportData.filter(r => !lockedIds.has(r.docNo));
    if (selectedIds.size === unlockedRows.length && unlockedRows.length > 0) setSelectedIds(new Set());
    else { const newSet = new Set<string>(); unlockedRows.forEach(r => newSet.add(r.docNo)); setSelectedIds(newSet); }
  };

  const handleSelectRow = (id: string) => {
    if (lockedIds.has(id)) return;
    const newSet = new Set(selectedIds);
    if (newSet.has(id)) newSet.delete(id);
    else newSet.add(id);
    setSelectedIds(newSet);
  };

  const handleCopy = (text: string, id: string) => {
      navigator.clipboard.writeText(text); setCopiedId(id); setTimeout(() => setCopiedId(null), 1000);
  };

  return (
    <div className="p-8 max-w-full">
      <input type="file" ref={fileInputRef} onChange={handleTemplateUpload} accept=".xlsx, .xls" className="hidden" />
      <input type="file" ref={congTrinhFileInputRef} onChange={handleCongTrinhTemplateUpload} accept=".xlsx, .xls" className="hidden" />

      <div className="mb-6">
        <div className="flex items-center space-x-3 text-slate-800 mb-2">
           <div className={`p-2 rounded-lg ${mode === 'chi' ? 'bg-red-100 text-red-700' : mode === 'ban' ? 'bg-purple-100 text-purple-700' : mode === 'mua' ? 'bg-teal-100 text-teal-700' : 'bg-blue-100 text-blue-700'}`}>
             {mode === 'chi' ? <Banknote className="w-6 h-6" /> : mode === 'ban' ? <ShoppingCart className="w-6 h-6" /> : mode === 'mua' ? <ShoppingBag className="w-6 h-6" /> : <FileUp className="w-6 h-6" />}
           </div>
           <h1 className="text-3xl font-bold">Xuất Dữ Liệu AMIS</h1>
        </div>
        <p className="text-slate-500 ml-11 mb-4">Kết xuất dữ liệu kế toán: <span className="font-bold text-blue-600">{titles[mode]}</span></p>
        
        <div className="glass-panel p-4 rounded-xl shadow-sm border border-white/40 flex flex-wrap justify-between items-center gap-3 sticky top-0 z-20">
           <div className="flex flex-wrap items-center gap-3">
              <div className="flex items-center text-slate-500 font-medium"><Filter className="w-4 h-4 mr-2" /> Lọc tháng/năm:</div>
              <select value={filterYear} onChange={(e) => setFilterYear(e.target.value)} className="p-2 glass-input rounded-lg text-sm w-32 focus:ring-0 outline-none font-bold text-blue-700">
                <option value="">Tất cả</option>
                {YEARS.map(y => <option key={y} value={y}>{y}</option>)}
              </select>
              <select value={filterMonth} onChange={(e) => setFilterMonth(e.target.value)} className="p-2 glass-input rounded-lg text-sm w-32 focus:ring-0 outline-none">
                <option value="">Tất cả</option>
                {MONTHS.map(m => <option key={m.value} value={m.value}>{m.label}</option>)}
              </select>
              {mode === 'mua' && (
                <select
                  value={filterInvoiceStatus}
                  onChange={(e) => setFilterInvoiceStatus(e.target.value as 'all' | 'has_invoice' | 'no_invoice')}
                  className="p-2 glass-input rounded-lg text-sm w-44 focus:ring-0 outline-none font-medium text-teal-700"
                  title="Lọc phiếu theo trạng thái số hóa đơn"
                >
                  <option value="all">Tất cả hóa đơn</option>
                  <option value="has_invoice">Đã có số hóa đơn</option>
                  <option value="no_invoice">Chưa có số hóa đơn</option>
                </select>
              )}
              <div className="relative">
                  <Search className="absolute left-2.5 top-1/2 -translate-y-1/2 w-4 h-4 text-slate-400" />
                  <input type="text" placeholder="Tìm diễn giải..." value={filterDesc} onChange={(e) => setFilterDesc(e.target.value)} className="pl-9 pr-4 py-2 glass-input rounded-lg text-sm w-48 focus:ring-0 outline-none" />
              </div>
           </div>
           <div className="flex space-x-2">
              <button onClick={() => fileInputRef.current?.click()} disabled={isUploadingTemplate} className="glass-panel hover:bg-white/80 px-4 py-2 rounded-lg flex items-center space-x-2 text-slate-700 transition-colors" title="Tải file mẫu từ máy tính lên server">
                 {isUploadingTemplate ? <Loader2 className="w-5 h-5 animate-spin text-blue-500" /> : (templateBuffer ? <CheckCircle className="w-5 h-5 text-green-500" /> : <Settings className="w-5 h-5" />)} 
                 <span className="flex flex-col items-start text-xs"><span className="font-bold">{templateBuffer ? 'Đã có mẫu' : 'Cài đặt mẫu'}</span>{templateName && <span className="text-[9px] text-slate-500 max-w-[150px] truncate">{templateName}</span>}</span>
              </button>

              {mode === 'ban' && (
                  <button onClick={() => congTrinhFileInputRef.current?.click()} disabled={isUploadingCongTrinhTemplate} className="glass-panel hover:bg-white/80 px-4 py-2 rounded-lg flex items-center space-x-2 text-slate-700 transition-colors" title="Tải file mẫu Công trình từ máy tính lên server">
                     {isUploadingCongTrinhTemplate ? <Loader2 className="w-5 h-5 animate-spin text-blue-500" /> : (congTrinhTemplateBuffer ? <CheckCircle className="w-5 h-5 text-green-500" /> : <Settings className="w-5 h-5" />)} 
                     <span className="flex flex-col items-start text-xs"><span className="font-bold">{congTrinhTemplateBuffer ? 'Đã có mẫu' : 'Cài đặt mẫu'}</span>{congTrinhTemplateName && <span className="text-[9px] text-slate-500 max-w-[150px] truncate">{congTrinhTemplateName}</span>}</span>
                  </button>
              )}

              {mode === 'thu' && (
                  <button 
                    onClick={() => {
                        const nextDocNo = generateNextDocNo(jobs, 'NTTK', 5, customDocNos);
                        const dummyJob = { 
                            ...INITIAL_JOB, id: `rcpt-${Date.now()}`, jobCode: 'THU-KHAC', localChargeDate: new Date().toISOString().split('T')[0], amisLcDocNo: nextDocNo, amisLcDesc: 'Thu tiền khác' 
                        };
                        setQuickReceiveJob(dummyJob);
                        setQuickReceiveMode('other');
                        setIsQuickReceiveOpen(true);
                    }} 
                    className="bg-indigo-600 hover:bg-indigo-700 text-white px-4 py-2 rounded-lg flex items-center space-x-2 shadow-md transition-all transform active:scale-95"
                  >
                      <Wallet className="w-5 h-5" /> <span>Thu Khác</span>
                  </button>
              )}

              <button onClick={handleBulkLock} disabled={selectedIds.size === 0} className={`px-4 py-2 rounded-lg flex items-center space-x-2 shadow-lg transition-all transform active:scale-95 ${selectedIds.size > 0 ? 'bg-orange-600 hover:bg-orange-700 text-white' : 'bg-slate-100 text-slate-400 cursor-not-allowed shadow-none'}`}><Lock className="w-5 h-5" /> <span>{selectedIds.size > 0 ? `Khóa (${selectedIds.size})` : 'Khóa'}</span></button>
              {mode === 'ban' && (
                  <button onClick={executeExportCongTrinh} className="bg-gradient-to-r from-blue-600 to-blue-700 text-white px-4 py-2 rounded-lg flex items-center space-x-2 shadow-lg hover:shadow-blue-500/30 transition-all transform active:scale-95"><FileSpreadsheet className="w-5 h-5" /> <span>{selectedIds.size > 0 ? `Xuất Công trình (${selectedIds.size})` : 'Xuất Công trình'}</span></button>
              )}
              <button onClick={handleExportClick} className="bg-gradient-to-r from-green-600 to-green-700 text-white px-4 py-2 rounded-lg flex items-center space-x-2 shadow-lg hover:shadow-green-500/30 transition-all transform active:scale-95"><FileSpreadsheet className="w-5 h-5" /> <span>{selectedIds.size > 0 ? `Xuất Excel (${selectedIds.size})` : 'Xuất Excel'}</span></button>
           </div>
        </div>
      </div>

      <div className="glass-panel rounded-2xl shadow-sm border border-white/40 overflow-hidden">
        <div className="overflow-x-auto">
          <table className="w-full text-sm text-left">
            <thead className="bg-white/40 text-slate-700 font-bold border-b border-white/30 uppercase text-xs">
              <tr>
                <th className="px-6 py-3 w-10 text-center"><input type="checkbox" className="w-4 h-4 rounded border-gray-300" checked={isAllSelected} onChange={handleSelectAll} /></th>
                <th className="px-6 py-3 w-10 text-center">Khóa</th>
                <th className="px-6 py-3">Ngày CT</th>
                <th className="px-6 py-3">Số CT</th>
                {mode === 'mua' && <th className="px-6 py-3">Số HĐ</th>}
                <th className="px-6 py-3">Mã Đối Tượng</th>
                <th className="px-6 py-3">Diễn giải</th>
                <th className="px-6 py-3 text-right">Số tiền</th>
                {mode === 'mua' && <th className="px-6 py-3"></th>}
                <th className="px-6 py-3 text-center w-28">Chức năng</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-white/20">
              {paginatedData.length > 0 ? (
                 paginatedData.map((row: any, idx) => {
                   const isLocked = lockedIds.has(row.docNo);
                   const isSelected = selectedIds.has(row.docNo);
                   const rowKey = row.rowId || `${row.type}-${row.docNo}-${idx}`;
                   return (
                   <tr key={rowKey} className={`${isLocked ? 'bg-slate-100/50 text-gray-500' : 'hover:bg-white/30'} ${isSelected ? 'bg-blue-50/50' : ''}`}>
                      <td className="px-6 py-3 text-center"><input type="checkbox" checked={isSelected} onChange={() => handleSelectRow(row.docNo)} disabled={isLocked} className="w-4 h-4 rounded border-gray-300" /></td>
                      <td className="px-6 py-3 text-center"><button onClick={() => { onToggleLock(row.docNo); const newS = new Set(selectedIds); newS.delete(row.docNo); setSelectedIds(newS); }} className="text-gray-400 hover:text-blue-600">{isLocked ? <Lock className="w-4 h-4 text-orange-500" /> : <Unlock className="w-4 h-4 opacity-30" />}</button></td>
                      <td className="px-6 py-3">{formatDateVN(row.date)}</td>
                      <td className={`px-6 py-3 font-medium ${isLocked ? 'text-gray-600' : 'text-blue-600'}`}>{row.docNo}</td>
                      {mode === 'mua' && (
                        <td className="px-6 py-3 whitespace-nowrap">
                          {row.invoiceNo && String(row.invoiceNo).trim() !== '' ? (
                            <span className="font-mono text-xs font-semibold text-teal-700">{row.invoiceNo}</span>
                          ) : (
                            <span className="text-xs text-amber-600 italic">Chưa có HĐ</span>
                          )}
                        </td>
                      )}
                      <td className="px-6 py-3">{row.objCode}</td>
                      <td className="px-6 py-3 max-w-xs group relative"><div className="flex items-center justify-between"><span className="truncate mr-2" title={row.desc}>{row.desc}</span><button onClick={() => handleCopy(row.desc, `desc-${rowKey}`)} className="text-slate-300 hover:text-blue-500 p-1 opacity-0 group-hover:opacity-100 transition-opacity">{copiedId === `desc-${rowKey}` ? <Check className="w-3 h-3 text-green-500" /> : <Copy className="w-3 h-3" />}</button></div></td>
                      <td className="px-6 py-3 text-right font-medium group relative"><div className="flex items-center justify-end"><span className="mr-2">{formatCurrency(row.amount)}</span><button onClick={() => handleCopy(row.amount.toString(), `amt-${rowKey}`)} className="text-slate-300 hover:text-blue-500 p-1 opacity-0 group-hover:opacity-100 transition-opacity">{copiedId === `amt-${rowKey}` ? <Check className="w-3 h-3 text-green-500" /> : <Copy className="w-3 h-3" />}</button></div></td>
                      {mode === 'mua' && <td className="px-6 py-3 text-slate-500 text-xs italic">{row.costType}</td>}
                      <td className="px-6 py-3 text-center">{!isLocked && <div className="flex justify-center space-x-2"><button onClick={() => handleEdit(row)} className="text-gray-400 hover:text-blue-500 p-1.5"><Edit3 className="w-4 h-4" /></button><button onClick={() => handleDelete(row)} className="text-gray-400 hover:text-red-500 p-1.5"><Trash2 className="w-4 h-4" /></button></div>}</td>
                   </tr>
                 )})
              ) : (
                <tr><td colSpan={11} className="px-6 py-12 text-center text-gray-400">Không có dữ liệu phù hợp</td></tr>
              )}
            </tbody>
          </table>
        </div>
        
        {totalPages > 1 && (
          <div className="px-6 py-4 border-t border-white/40 bg-white/30 flex justify-between items-center text-xs text-slate-600">
            <div>Trang {currentPage} / {totalPages} (Tổng {exportData.length} dòng)</div>
            <div className="flex space-x-1.5">
              <button onClick={() => setCurrentPage(p => Math.max(1, p - 1))} disabled={currentPage === 1} className="p-1.5 rounded-lg border border-white/60 hover:bg-white/60 disabled:opacity-50 transition-colors"><ChevronLeft className="w-4 h-4" /></button>
              <div className="flex space-x-1">{getPaginationRange(currentPage, totalPages).map((page, idx) => (page === '...' ? <span key={`dots-${idx}`} className="px-2 py-1.5 text-slate-400">...</span> : <button key={page} onClick={() => setCurrentPage(page as number)} className={`px-3 py-1.5 rounded-lg border border-white/60 font-medium transition-colors ${currentPage === page ? 'bg-teal-600 text-white border-teal-600 shadow-md' : 'bg-white/40 hover:bg-white/80 text-slate-700'}`}>{page}</button>))}</div>
              <button onClick={() => setCurrentPage(p => Math.min(totalPages, p + 1))} disabled={currentPage === totalPages} className="p-1.5 rounded-lg border border-white/60 hover:bg-white/60 disabled:opacity-50 transition-colors"><ChevronRight className="w-4 h-4" /></button>
            </div>
          </div>
        )}
      </div>

      {isQuickReceiveOpen && quickReceiveJob && (
          <QuickReceiveModal 
              isOpen={isQuickReceiveOpen}
              onClose={() => setIsQuickReceiveOpen(false)}
              onSave={(updatedJob) => {
                  if (onUpdateCustomReceipts && (updatedJob.id.startsWith('auto-rcpt') || updatedJob.id.startsWith('rcpt') || quickReceiveMode === 'other')) {
                      const foundCust = customers.find(c => c.id === updatedJob.customerId);
                      const finalObjCode = foundCust ? foundCust.code : updatedJob.customerId;
                      const originalReceipt = customReceipts.find(r => r.id === updatedJob.id);

                      const newReceipt = { 
                          ...originalReceipt,
                          id: updatedJob.id, 
                          type: quickReceiveMode === 'other' ? 'other' : quickReceiveMode, 
                          date: updatedJob.localChargeDate, 
                          docNo: updatedJob.amisLcDocNo, 
                          objCode: finalObjCode, 
                          objName: updatedJob.customerName, 
                          desc: updatedJob.amisLcDesc, 
                          amount: updatedJob.amisLcAmount !== undefined ? updatedJob.amisLcAmount : updatedJob.localChargeTotal, 
                          invoice: updatedJob.localChargeInvoice,
                          additionalReceipts: updatedJob.additionalReceipts 
                      };
                      const exists = customReceipts.findIndex(r => r.id === updatedJob.id);
                      if (exists >= 0) { const updated = [...customReceipts]; updated[exists] = newReceipt; onUpdateCustomReceipts(updated); }
                      else onUpdateCustomReceipts([...customReceipts, newReceipt]);
                  } else if (onUpdateJob) onUpdateJob(updatedJob);
                  setIsQuickReceiveOpen(false);
              }}
              job={quickReceiveJob}
              mode={quickReceiveMode}
              customers={customers}
              targetExtensionId={targetExtensionId}
              targetRefundId={targetRefundId} // Pass target Refund ID
              targetDepositRefundDocNo={targetDepositRefundDocNo}
              allJobs={jobs}
              usedDocNos={customDocNos}
              initialAddedJobs={quickReceiveMergedJobs}
              onAddCustomer={onAddCustomer || (() => {})}
          />
      )}

      {isPaymentModalOpen && selectedJobForModal && (
          <PaymentVoucherModal 
              isOpen={isPaymentModalOpen} onClose={() => setIsPaymentModalOpen(false)} onSave={handleSavePayment} job={selectedJobForModal} type={paymentType} allJobs={jobs} initialDocNo={paymentModalInitialDocNo} extraDocNos={customDocNos}
          />
      )}

      {isJobModalOpen && editingJob && (
          <JobModal 
              isOpen={isJobModalOpen} onClose={() => setIsJobModalOpen(false)} onSave={handleSaveJobEdit} initialData={editingJob} customers={customers} lines={lines} onAddLine={onAddLine || (() => {})} onAddCustomer={onAddCustomer || (() => {})} onViewBookingDetails={() => {}} isViewMode={false} existingJobs={jobs}
          />
      )}

      {isSalesModalOpen && salesJob && (
          <SalesInvoiceModal 
              isOpen={isSalesModalOpen} onClose={() => setIsSalesModalOpen(false)} onSave={handleSaveSales} job={salesJob} initialData={salesInitialData}
          />
      )}

      {isPurchaseModalOpen && purchaseBooking && (
          <PurchaseInvoiceModal 
              isOpen={isPurchaseModalOpen} onClose={() => setIsPurchaseModalOpen(false)} onSave={handleSavePurchase} booking={purchaseBooking} lines={lines} initialData={purchaseInitialData}
          />
      )}

      {isExportPromptOpen && (
        <div className="fixed inset-0 z-[100] flex items-center justify-center bg-black/50 backdrop-blur-sm p-4 animate-in fade-in duration-200">
          <div className="bg-white rounded-2xl shadow-2xl w-full max-w-md overflow-hidden animate-in zoom-in-95 duration-200">
            <div className="px-6 py-4 border-b border-slate-100 flex justify-between items-center bg-slate-50/50">
              <h3 className="text-lg font-bold text-slate-800 flex items-center">
                <FileSpreadsheet className="w-5 h-5 mr-2 text-green-600" />
                Nhập số chứng từ bắt đầu
              </h3>
              <button onClick={() => setIsExportPromptOpen(false)} className="text-slate-400 hover:text-slate-600 p-1 rounded-full hover:bg-slate-100 transition-colors">
                <X className="w-5 h-5" />
              </button>
            </div>
            <div className="p-6">
              <p className="text-sm text-slate-600 mb-4">
                Vui lòng nhập số chứng từ bắt đầu cho file Excel. Các phiếu sẽ được đánh số tăng dần từ số này.
              </p>
              <input
                type="text"
                value={exportStartVoucher}
                onChange={(e) => setExportStartVoucher(e.target.value)}
                placeholder={mode === 'ban' ? "VD: BH30999" : mode === 'mua' ? "VD: MH30999" : mode === 'thu' ? "VD: PT30999" : "VD: PC30999"}
                className="w-full p-3 border border-slate-200 rounded-xl focus:ring-2 focus:ring-green-500 focus:border-green-500 outline-none transition-all"
                autoFocus
              />
              <div className="flex items-center space-x-2.5 mt-4 bg-slate-50 p-3 rounded-xl border border-slate-100">
                <input
                  type="checkbox"
                  id="autoSavePath"
                  checked={isAutoSavePath}
                  onChange={(e) => setIsAutoSavePath(e.target.checked)}
                  className="w-4.5 h-4.5 rounded text-green-600 focus:ring-green-500 border-slate-300 cursor-pointer"
                />
                <label htmlFor="autoSavePath" className="text-sm font-semibold text-slate-700 cursor-pointer select-none">
                  Auto save path (Tự động lưu vào thư mục máy chủ)
                </label>
              </div>
            </div>
            <div className="px-6 py-4 bg-slate-50 border-t border-slate-100 flex justify-end space-x-3">
              <button
                onClick={() => setIsExportPromptOpen(false)}
                className="px-4 py-2 text-slate-600 hover:bg-slate-200 font-medium rounded-xl transition-colors"
              >
                Hủy
              </button>
              <button
                onClick={() => {
                  setIsExportPromptOpen(false);
                  executeExport(exportStartVoucher);
                }}
                className="px-6 py-2 bg-green-600 hover:bg-green-700 text-white font-medium rounded-xl shadow-md shadow-green-500/20 transition-all active:scale-95"
              >
                Xuất Excel
              </button>
            </div>
          </div>
        </div>
      )}
    </div>
  );
};
