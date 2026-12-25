
import React, { useState, useEffect, useMemo } from 'react';
import { createPortal } from 'react-dom';
import { X, Save, DollarSign, Calendar, CreditCard, FileText, User, CheckCircle, Wallet, RotateCcw, Plus, Search, Trash2, ChevronDown, Anchor, History, Receipt, ToggleLeft, ToggleRight, Layers, HandCoins, Lock } from 'lucide-react';
import { JobData, Customer, AdditionalReceipt } from '../types';
import { formatDateVN, parseDateVN, generateNextDocNo, calculatePaymentStatus, isSameReceiptDate } from '../utils';
import { CustomerModal } from './CustomerModal';

export type ReceiveMode = 'local' | 'deposit' | 'deposit_refund' | 'deposit_refund_thu' | 'extension' | 'other' | 'refund_overpayment';

interface QuickReceiveModalProps {
  isOpen: boolean;
  onClose: () => void;
  onSave: (updatedJob: JobData) => void;
  job: JobData;
  mode: ReceiveMode;
  customers: Customer[];
  allJobs?: JobData[];
  targetExtensionId?: string | null;
  targetRefundId?: string | null; // Added prop
  targetDepositRefundDocNo?: string | null; // Target specific UNC docNo when editing deposit refund
  usedDocNos?: string[]; 
  initialAddedJobs?: JobData[];
  onAddCustomer?: (customer: Customer) => void;
}

interface DepositRefundEntry {
  key: string;
  jobId: string;
  jobCode: string;
  isMainDeposit: boolean;
  depositId?: string;
  label: string;
  amount: number;
  dateIn: string;
  dateOut: string;
  refundDocNo: string;
  refundDate: string;
  refundDesc: string;
  refundAmount?: number;
  refundAccount: string;
}

const getJobDepositEntries = (j: JobData): DepositRefundEntry[] => {
  const entries: DepositRefundEntry[] = [];
  const rootDoc = (j.amisDepositRefundDocNo && !j.amisDepositRefundDocNo.startsWith('NTTK')) ? j.amisDepositRefundDocNo : '';
  const extraDeposits = j.jobDeposits || [];

  if ((j.thuCuoc || 0) > 0 || extraDeposits.length === 0 || Boolean(rootDoc)) {
    entries.push({
      key: `${j.id}::main`,
      jobId: j.id,
      jobCode: j.jobCode,
      isMainDeposit: true,
      label: 'Cược Lần 1',
      amount: j.thuCuoc || 0,
      dateIn: j.ngayThuCuoc || '',
      dateOut: j.ngayChiHoan || j.ngayThuHoan || '',
      refundDocNo: rootDoc,
      refundDate: j.amisDepositRefundDate || j.ngayChiHoan || '',
      refundDesc: j.amisDepositRefundDesc || '',
      refundAmount: j.amisDepositRefundAmount,
      refundAccount: j.amisDepositRefundAccount || 'Công ty',
    });
  }

  extraDeposits.forEach((dep, idx) => {
    const depDoc = (dep.amisDepositRefundDocNo && !dep.amisDepositRefundDocNo.startsWith('NTTK')) ? dep.amisDepositRefundDocNo : '';
    entries.push({
      key: `${j.id}::${dep.id}`,
      jobId: j.id,
      jobCode: j.jobCode,
      isMainDeposit: false,
      depositId: dep.id,
      label: `Cược Lần ${idx + 2}`,
      amount: dep.amount || 0,
      dateIn: dep.dateIn || '',
      dateOut: dep.dateOut || '',
      refundDocNo: depDoc,
      refundDate: dep.amisDepositRefundDate || dep.dateOut || '',
      refundDesc: dep.amisDepositRefundDesc || '',
      refundAmount: dep.amisDepositRefundAmount,
      refundAccount: dep.amisDepositRefundAccount || 'Công ty',
    });
  });

  return entries;
};

// Reusable DateInput Component
const DateInput = ({ 
  value, 
  onChange, 
  className 
}: { 
  value: string; 
  onChange: (val: string) => void; 
  className?: string;
}) => {
  const [displayValue, setDisplayValue] = useState('');

  useEffect(() => {
    setDisplayValue(formatDateVN(value));
  }, [value]);

  const handleBlur = () => {
    if (!displayValue) {
      if (value) onChange('');
      return;
    }
    const parsed = parseDateVN(displayValue);
    if (parsed) {
      if (parsed !== value) onChange(parsed);
    } else {
      setDisplayValue(formatDateVN(value));
    }
  };

  const handleDateIconChange = (e: React.ChangeEvent<HTMLInputElement>) => {
    onChange(e.target.value);
  };

  return (
    <div className={`relative w-full ${className}`}>
      <input 
        type="text" 
        value={displayValue} 
        onChange={(e) => setDisplayValue(e.target.value)}
        onBlur={handleBlur}
        placeholder="dd/mm/yyyy"
        className="w-full px-3 py-2 bg-white border border-slate-300 rounded-lg text-sm text-slate-900 focus:outline-none focus:ring-2 focus:ring-blue-500 focus:border-blue-500 pr-10 shadow-sm transition-all font-medium placeholder-slate-400"
      />
      <div className="absolute right-0 top-0 h-full w-10 flex items-center justify-center">
         <input 
            type="date" 
            value={value || ''} 
            onChange={handleDateIconChange}
            className="absolute inset-0 opacity-0 cursor-pointer z-10"
         />
         <Calendar className="w-4 h-4 text-slate-500" />
      </div>
    </div>
  );
};

const Label = ({ children }: { children?: React.ReactNode }) => (
  <label className="block text-xs font-bold text-slate-600 uppercase tracking-wide mb-1.5">{children}</label>
);

export const QuickReceiveModal: React.FC<QuickReceiveModalProps> = ({
  isOpen, onClose, onSave, job, mode, customers, allJobs, targetExtensionId, targetRefundId, targetDepositRefundDocNo, usedDocNos = [], initialAddedJobs = [], onAddCustomer
}) => {
  const [formData, setFormData] = useState<JobData>(job);
  const [otherSubMode, setOtherSubMode] = useState<'local' | 'deposit'>('local');
  
  const [invoiceInputMode, setInvoiceInputMode] = useState<'invoice' | 'bl'>('invoice');

  const [amisDocNo, setAmisDocNo] = useState('');
  const [amisDesc, setAmisDesc] = useState('');
  const [amisAmount, setAmisAmount] = useState(0); 
  const [amisDate, setAmisDate] = useState(''); 
  const [amisAccount, setAmisAccount] = useState('Công ty');

  // --- NEW: STATE FOR MAIN JOB/EXTENSION INVOICE (INDEPENDENT OF MERGED RESULT) ---
  const [mainJobInvoice, setMainJobInvoice] = useState('');
  const [mainExtensionInvoice, setMainExtensionInvoice] = useState('');

  const [newExtension, setNewExtension] = useState({
    customerId: '',
    invoice: '',
    date: new Date().toISOString().split('T')[0], 
    total: 0,
    amisDocNo: '',
    amisDesc: '',
    amisAmount: 0,
    amisDate: '',
    amisAccount: 'Công ty'
  });
  
  const [originalGroupDocNo, setOriginalGroupDocNo] = useState('');

  const [additionalReceipts, setAdditionalReceipts] = useState<AdditionalReceipt[]>([]);
  const [isAddingReceipt, setIsAddingReceipt] = useState(false);
  const [newReceipt, setNewReceipt] = useState<Partial<AdditionalReceipt>>({
      amount: 0,
      date: new Date().toISOString().split('T')[0],
      desc: '',
      docNo: '',
      account: 'Công ty'
  });

  const [showSuggestions, setShowSuggestions] = useState(false);
  const [custInputVal, setCustInputVal] = useState('');

  const filteredCustomers = useMemo(() => {
    if (!custInputVal) return [];
    const lower = custInputVal.toLowerCase();
    return customers.filter(c => 
        (c.code || '').toLowerCase().includes(lower) || 
        (c.name || '').toLowerCase().includes(lower)
    );
  }, [custInputVal, customers]);

  const [addedJobs, setAddedJobs] = useState<JobData[]>([]);
  const [searchJobCode, setSearchJobCode] = useState('');
  
  const [selectedMergedExtIds, setSelectedMergedExtIds] = useState<Set<string>>(new Set());
  const [selectedDepositKeys, setSelectedDepositKeys] = useState<Set<string>>(new Set());
  const [formError, setFormError] = useState<string>('');

  const [quickAddTarget, setQuickAddTarget] = useState<{ type: 'MAIN' | 'DEPOSIT' | 'EXTENSION', extId?: string } | null>(null);

  /**
   * Helper tạo chuỗi Invoice tổng hợp: inv1+inv2... 
   * RESTORED: Includes XXX BL logic
   */
  const generateMergedInvoiceString = (
      mainInvoiceVal: string, 
      mainJobCode: string,
      extraJobs: JobData[], 
      isExtension: boolean, 
      selectedExtIds: Set<string>
  ) => {
      const invoices: string[] = [];
      
      // 1. Add Main Invoice if present or Placeholder
      let mainInv = mainInvoiceVal !== undefined && mainInvoiceVal !== null ? String(mainInvoiceVal).trim() : '';
      if (!mainInv) {
          mainInv = `XXX BL ${mainJobCode}`;
      }
      invoices.push(mainInv);

      // 2. Add Extra Jobs Invoices
      extraJobs.forEach((j) => {
          if (isExtension) {
              const selectedExts = (j.extensions || []).filter(e => selectedExtIds.has(e.id));
              selectedExts.forEach(e => {
                  let inv = String(e.invoice || '').trim();
                  if (!inv) {
                      inv = `XXX BL ${j.jobCode}`;
                  }
                  invoices.push(inv);
              });
          } else {
              let val = String(j.localChargeInvoice || '').trim();
              if (!val) {
                  val = `XXX BL ${j.jobCode}`;
              }
              invoices.push(val);
          }
      });

      // Deduplicate and join
      return Array.from(new Set(invoices)).join('+');
  };

  const generateMergedDescription = (mergedInvoice: string, isExtension: boolean = false) => {
      let desc = isExtension ? "Thu tiền của KH theo hoá đơn GH " : "Thu tiền của KH theo hoá đơn ";
      desc += mergedInvoice || "XXX";
      desc += " (KIM)";
      return desc;
  };

  const recalculateMerge = (currentMainInvoice: string, extraJobs: JobData[], currentSelectedExtIds: Set<string> = selectedMergedExtIds) => {
      const isExtension = mode === 'extension';
      
      // 1. Tính toán chuỗi Invoice gộp mới
      const mergedInvoice = generateMergedInvoiceString(currentMainInvoice, job.jobCode, extraJobs, isExtension, currentSelectedExtIds);
      
      // 2. Tính toán Diễn giải từ Invoice gộp
      const newDesc = generateMergedDescription(mergedInvoice, isExtension);
      
      let totalAmount = 0;
      
      if (isExtension) {
          const allJobsList = [formData, ...extraJobs];
          allJobsList.forEach(j => {
              (j.extensions || []).forEach(ext => {
                  if (currentSelectedExtIds.has(ext.id)) {
                      totalAmount += ext.total;
                  }
              });
          });
          
          setNewExtension(prev => ({ 
              ...prev, 
              invoice: mergedInvoice, // This is the RESULT invoice string for AMIS
              amisDesc: newDesc,
              total: totalAmount,
              amisAmount: totalAmount 
          }));
          
      } else {
          const mainAmt = job.localChargeTotal || 0; 
          const extraAmt = extraJobs.reduce((s, j) => s + (j.localChargeTotal || 0), 0);
          
          setFormData(prev => ({ ...prev, localChargeInvoice: mergedInvoice })); // This is the RESULT invoice string for AMIS
          setAmisDesc(newDesc);
          setAmisAmount(mainAmt + extraAmt);
      }
  };

  const recalculateDepositRefundMerge = (currentMainJob: JobData, extraJobs: JobData[], currentSelectedKeys: Set<string>) => {
      const allJobsList = [currentMainJob, ...extraJobs];
      let totalAmount = 0;
      const selectedJobCodes: string[] = [];

      allJobsList.forEach(j => {
          getJobDepositEntries(j).forEach(entry => {
              if (currentSelectedKeys.has(entry.key)) {
                  totalAmount += entry.amount || 0;
                  selectedJobCodes.push(j.jobCode);
              }
          });
      });

      const codes = Array.from(new Set(selectedJobCodes.length > 0 ? selectedJobCodes : [currentMainJob.jobCode])).join('+');
      setAmisAmount(totalAmount);
      setAmisDesc(`Chi tiền cho KH HOÀN CƯỢC BL ${codes}`);
  };

  const recalculateDepositRelatedMerge = (currentMainJob: JobData, extraJobs: JobData[]) => {
      const allJobs = [currentMainJob, ...extraJobs];
      const totalAmount = allJobs.reduce((sum, j) => sum + (j.thuCuoc || 0), 0);
      
      const codes = Array.from(new Set(allJobs.map(j => j.jobCode))).join('+');
      let newDesc = '';
      if (mode === 'deposit') {
          newDesc = `Thu tiền của KH CƯỢC CONT BL ${codes}`;
      } else {
          const prefix = mode === 'deposit_refund_thu' ? 'Thu tiền của ncc HOÀN CƯỢC CONT' : 'Chi tiền cho KH HOÀN CƯỢC';
          newDesc = `${prefix} BL ${codes}`;
      }

      setAmisAmount(totalAmount);
      setAmisDesc(newDesc);
  };

  useEffect(() => {
    if (isOpen) {
      const deepCopyJob = JSON.parse(JSON.stringify(job));
      if (mode === 'other') {
          if (!deepCopyJob.localChargeDate) deepCopyJob.localChargeDate = new Date().toISOString().split('T')[0];
      }

      setFormData(deepCopyJob);
      let mergedJobs = [...initialAddedJobs];
      setAdditionalReceipts(deepCopyJob.additionalReceipts || []);
      
      const initialExtSet = new Set<string>();
      let orgDoc = '';
      const jobsForCalc = allJobs || [];
      const extra = usedDocNos || [];

      if (mode === 'extension') {
          let targetExt = null;
          if (targetExtensionId) {
              targetExt = deepCopyJob.extensions?.find((e: any) => e.id === targetExtensionId);
              if (targetExt) {
                  orgDoc = targetExt.amisDocNo || '';
                  
                  // AUTO-FIND MERGED JOBS IF NONE PROVIDED
                  if (mergedJobs.length === 0 && allJobs && orgDoc) {
                      mergedJobs = allJobs.filter(j => j.id !== deepCopyJob.id && (j.extensions || []).some(e => e.amisDocNo === orgDoc));
                  }

                  (deepCopyJob.extensions || []).forEach((ext: any) => {
                      if (ext.amisDocNo === orgDoc) initialExtSet.add(ext.id);
                  });
                  mergedJobs.forEach(mergedJob => {
                      (mergedJob.extensions || []).forEach(ext => {
                          if (ext.amisDocNo === orgDoc) initialExtSet.add(ext.id);
                      });
                  });
              }
          } else {
              orgDoc = ''; 
              
              // 1. Try finding UNPAID extensions first
              const unpaidExts = (deepCopyJob.extensions || []).filter((e: any) => !e.amisDocNo);
              
              if (unpaidExts.length > 0) {
                  unpaidExts.forEach((ext: any) => initialExtSet.add(ext.id));
              } else {
                  // 2. If no unpaid, find PAID extensions to show (Edit Mode) - Default to the most recent paid
                  const paidExts = (deepCopyJob.extensions || []).filter((e: any) => !!e.amisDocNo);
                  if (paidExts.length > 0) {
                      // Get the DocNo of the last item (assuming chronological order)
                      const lastExt = paidExts[paidExts.length - 1];
                      orgDoc = lastExt.amisDocNo;
                      
                      // Select all extensions with this DocNo
                      paidExts.forEach((e: any) => {
                          if (e.amisDocNo === orgDoc) initialExtSet.add(e.id);
                      });
                  }
              }

              if (initialExtSet.size > 0) {
                  const firstExtId = Array.from(initialExtSet)[0];
                  targetExt = (deepCopyJob.extensions || []).find((e: any) => e.id === firstExtId);
              }
          }

          setOriginalGroupDocNo(orgDoc);
          setAddedJobs(mergedJobs);
          setSelectedMergedExtIds(initialExtSet);

          const nextNewDocNo = generateNextDocNo(jobsForCalc, 'NTTK', 5, extra);
          const currentDocNo = orgDoc || nextNewDocNo;

          let initTotal = 0;
          (deepCopyJob.extensions || []).forEach((e: any) => { if (initialExtSet.has(e.id)) initTotal += e.total; });
          mergedJobs.forEach(j => { (j.extensions || []).forEach(e => { if (initialExtSet.has(e.id)) initTotal += e.total; }); });

          const custId = targetExt ? (targetExt.customerId || deepCopyJob.customerId) : deepCopyJob.customerId;
          
          // INITIALIZE MAIN EXTENSION INVOICE STATE
          let initialExtInv = String(targetExt?.invoice ?? '');
          
          // Attempt to extract if currently merged
          if (mergedJobs.length > 0 && initialExtInv.includes('+')) {
               const parts = initialExtInv.split('+').map((s: string) => s.trim());
               if (parts.length > 0) initialExtInv = parts[0];
          }
          
          setMainExtensionInvoice(initialExtInv);

          // Calculate merged string
          let mergedInv = generateMergedInvoiceString(initialExtInv, job.jobCode, mergedJobs, true, initialExtSet);
          
          // FIX: If mergedInv became XXX placeholder but we have a valid single extension invoice, force use the valid invoice
          if (mergedInv.includes('XXX BL') && initialExtInv && !initialExtInv.includes('XXX BL') && mergedJobs.length === 0) {
              mergedInv = initialExtInv;
          }

          const desc = targetExt?.amisDesc || generateMergedDescription(mergedInv, true);

          // FIX: If stored amisAmount is 0 but we have a calculated total, fallback to calculated total
          const storedAmount = targetExt?.amisAmount;
          const finalAmount = (storedAmount && storedAmount > 0) ? storedAmount : initTotal;

          setNewExtension({ 
            customerId: custId || '', 
            invoice: mergedInv, 
            date: targetExt?.invoiceDate || new Date().toISOString().split('T')[0],
            total: initTotal,
            amisDocNo: currentDocNo,
            amisDesc: desc,
            amisAmount: finalAmount, // Use Fixed Amount
            amisDate: targetExt?.amisDate || targetExt?.invoiceDate || new Date().toISOString().split('T')[0],
            amisAccount: targetExt?.amisAccount || 'Công ty'
          });

          const foundCust = customers.find(c => c.id === custId);
          setCustInputVal(foundCust ? foundCust.code : (custId || ''));

      } else if (mode === 'deposit_refund') {
          setFormError('');
          const mainEntries = getJobDepositEntries(deepCopyJob);
          const initialDepKeys = new Set<string>();

          if (targetDepositRefundDocNo) {
              orgDoc = targetDepositRefundDocNo;
          } else {
              // 1. Prioritize unrefunded deposit entries (so Cược Lần 2, Lần 3... create a new UNC voucher)
              const unrefundedEntries = mainEntries.filter(e => !e.refundDocNo && e.amount > 0);
              if (unrefundedEntries.length > 0) {
                  orgDoc = '';
                  unrefundedEntries.forEach(e => initialDepKeys.add(e.key));
              } else {
                  // 2. If all deposits are already refunded, open the most recent refund voucher in edit mode
                  const refundedEntries = mainEntries.filter(e => Boolean(e.refundDocNo));
                  if (refundedEntries.length > 0) {
                      orgDoc = refundedEntries[refundedEntries.length - 1].refundDocNo;
                  } else {
                      orgDoc = '';
                      mainEntries.forEach(e => initialDepKeys.add(e.key));
                  }
              }
          }

          if (orgDoc) {
              if (mergedJobs.length === 0 && allJobs) {
                  mergedJobs = allJobs.filter(j =>
                      j.id !== deepCopyJob.id &&
                      getJobDepositEntries(j).some(e => e.refundDocNo === orgDoc)
                  );
              }
              [deepCopyJob, ...mergedJobs].forEach(j => {
                  getJobDepositEntries(j).forEach(e => {
                      if (e.refundDocNo === orgDoc) initialDepKeys.add(e.key);
                  });
              });
          }

          setOriginalGroupDocNo(orgDoc);
          setAddedJobs(mergedJobs);
          setSelectedDepositKeys(initialDepKeys);

          const initialCustId = deepCopyJob.maKhCuocId || (deepCopyJob.jobDeposits?.find((d: any) => d.customerId)?.customerId) || deepCopyJob.customerId || '';
          const foundCust = customers.find(c => c.id === initialCustId);
          setCustInputVal(foundCust ? foundCust.code : initialCustId);

          const allMergedList = [deepCopyJob, ...mergedJobs];
          const selectedEntries = allMergedList.flatMap(j => getJobDepositEntries(j)).filter(e => initialDepKeys.has(e.key));
          const sumSelected = selectedEntries.reduce((sum, e) => sum + (e.amount || 0), 0);
          const codes = Array.from(new Set(selectedEntries.length > 0 ? selectedEntries.map(e => e.jobCode) : [deepCopyJob.jobCode])).join('+');

          setAmisDocNo(orgDoc || generateNextDocNo(jobsForCalc, 'UNC', 5, extra));

          if (orgDoc) {
              const metaEntry = selectedEntries.find(e => e.refundDate || e.refundDesc) || selectedEntries[0];
              const savedAmountEntry = selectedEntries.find(e => e.refundAmount !== undefined && e.refundAmount > 0);
              setAmisDate(metaEntry?.refundDate || new Date().toISOString().split('T')[0]);
              setAmisAccount(metaEntry?.refundAccount || 'Công ty');
              setAmisDesc(metaEntry?.refundDesc || `Chi tiền cho KH HOÀN CƯỢC BL ${codes}`);
              setAmisAmount(savedAmountEntry?.refundAmount !== undefined ? savedAmountEntry.refundAmount : sumSelected);
          } else {
              setAmisDate(new Date().toISOString().split('T')[0]);
              setAmisAccount('Công ty');
              setAmisDesc(`Chi tiền cho KH HOÀN CƯỢC BL ${codes}`);
              setAmisAmount(sumSelected);
          }

      } else {
          setFormError('');
          if (mode === 'local' || mode === 'other' || mode === 'refund_overpayment') orgDoc = deepCopyJob.amisLcDocNo || '';
          else if (mode === 'deposit') orgDoc = deepCopyJob.amisDepositDocNo || '';
          else if (mode === 'deposit_refund_thu') orgDoc = deepCopyJob.amisBookingDepositRefundDocNo || (deepCopyJob.amisDepositRefundDocNo && deepCopyJob.amisDepositRefundDocNo.startsWith('NTTK') ? deepCopyJob.amisDepositRefundDocNo : '');
          
          setOriginalGroupDocNo(orgDoc);

          // AUTO-FIND MERGED JOBS IF NONE PROVIDED (must share BOTH DocNo AND exact receipt date)
          if (mergedJobs.length === 0 && allJobs && orgDoc) {
              if (mode === 'local' || mode === 'other') {
                  mergedJobs = allJobs.filter(j => j.id !== deepCopyJob.id && j.amisLcDocNo === orgDoc && isSameReceiptDate(j.localChargeDate, deepCopyJob.localChargeDate));
              } else if (mode === 'deposit') {
                  mergedJobs = allJobs.filter(j => j.id !== deepCopyJob.id && j.amisDepositDocNo === orgDoc && isSameReceiptDate(j.ngayThuCuoc, deepCopyJob.ngayThuCuoc));
              } else if (mode === 'deposit_refund_thu') {
                  const mainRefDate = deepCopyJob.amisBookingDepositRefundDate || deepCopyJob.amisDepositRefundDate;
                  mergedJobs = allJobs.filter(j => {
                      if (j.id === deepCopyJob.id) return false;
                      const matchDoc = j.amisBookingDepositRefundDocNo === orgDoc || (j.amisDepositRefundDocNo === orgDoc && orgDoc.startsWith('NTTK'));
                      const jRefDate = j.amisBookingDepositRefundDate || j.amisDepositRefundDate;
                      return matchDoc && isSameReceiptDate(jRefDate, mainRefDate);
                  });
              }
          }
          setAddedJobs(mergedJobs);

          let initialCustId = mode === 'deposit_refund_thu' ? (deepCopyJob.line || deepCopyJob.customerId) : (mode === 'deposit' ? deepCopyJob.maKhCuocId : deepCopyJob.customerId);
          const foundCust = customers.find(c => c.id === initialCustId);
          setCustInputVal(foundCust ? foundCust.code : (initialCustId || ''));

          if (mode === 'local' || mode === 'other') {
              // INITIALIZE MAIN JOB INVOICE STATE
              let initialMainInv = String(deepCopyJob.localChargeInvoice ?? '');
              
              // CLEAN UP DIRTY DATA
              if (initialMainInv.includes('+') && initialMainInv.includes('XXX')) {
                  const parts = initialMainInv.split('+');
                  const selfPart = parts.find((p: string) => p.includes(job.jobCode));
                  if (selfPart) initialMainInv = selfPart.trim();
                  else initialMainInv = `XXX BL ${job.jobCode}`;
              }
              else if (mergedJobs.length > 0 && initialMainInv.includes('+')) {
                   const parts = initialMainInv.split('+').map((s: string) => s.trim());
                   const addedInvs = new Set(mergedJobs.map(j => String(j.localChargeInvoice ?? '').trim()));
                   const remaining = parts.filter((p: string) => !addedInvs.has(p) && !p.includes('XXX BL'));
                   if (remaining.length > 0) initialMainInv = remaining.join('+');
                   else if (parts.length > 0) initialMainInv = parts[0];
              }

              setMainJobInvoice(initialMainInv);

              const mergedInv = generateMergedInvoiceString(initialMainInv, job.jobCode, mergedJobs, false, new Set());
              
              setAmisDocNo(orgDoc || generateNextDocNo(jobsForCalc, 'NTTK', 5, extra));
              setAmisAmount(deepCopyJob.amisLcAmount !== undefined ? deepCopyJob.amisLcAmount : (deepCopyJob.localChargeTotal || 0));
              setAmisDate(deepCopyJob.localChargeDate || new Date().toISOString().split('T')[0]);
              setAmisDesc(deepCopyJob.amisLcDesc || generateMergedDescription(mergedInv, false));
              setAmisAccount(deepCopyJob.amisLcAccount || 'Công ty');
              setFormData(prev => ({ ...prev, localChargeInvoice: mergedInv }));
          } else if (mode === 'deposit') {
              setAmisDocNo(orgDoc || generateNextDocNo(jobsForCalc, 'NTTK', 5, extra));
              setAmisAmount(deepCopyJob.amisDepositAmount !== undefined ? deepCopyJob.amisDepositAmount : (deepCopyJob.thuCuoc || 0));
              setAmisDate(deepCopyJob.ngayThuCuoc || new Date().toISOString().split('T')[0]);
              setAmisDesc(deepCopyJob.amisDepositDesc || `Thu tiền của KH CƯỢC CONT BL ${deepCopyJob.jobCode}`);
              setAmisAccount(deepCopyJob.amisDepositAccount || 'Công ty');
          } else if (mode === 'deposit_refund_thu') {
              setAmisDocNo(orgDoc || generateNextDocNo(jobsForCalc, 'NTTK')); 
              setAmisDate(deepCopyJob.amisBookingDepositRefundDate || deepCopyJob.ngayThuHoan || new Date().toISOString().split('T')[0]);
              setAmisAccount(deepCopyJob.amisBookingDepositRefundAccount || 'Công ty');
              
              if (mergedJobs.length > 0) {
                  const allJobs = [deepCopyJob, ...mergedJobs];
                  const total = allJobs.reduce((sum, j) => sum + (j.thuCuoc || 0), 0);
                  const codes = Array.from(new Set(allJobs.map(j => j.jobCode))).join('+');
                  setAmisDesc(deepCopyJob.amisBookingDepositRefundDesc || `Thu tiền của ncc HOÀN CƯỢC CONT BL ${codes}`);
                  setAmisAmount(deepCopyJob.amisBookingDepositRefundAmount !== undefined ? deepCopyJob.amisBookingDepositRefundAmount : total); 
              } else {
                  setAmisDesc(deepCopyJob.amisBookingDepositRefundDesc || `Thu tiền của ncc HOÀN CƯỢC CONT BL ${deepCopyJob.jobCode}`);
                  const defaultAmount = deepCopyJob.thuCuoc || 0;
                  setAmisAmount(deepCopyJob.amisBookingDepositRefundAmount !== undefined ? deepCopyJob.amisBookingDepositRefundAmount : defaultAmount); 
              }
          } else if (mode === 'refund_overpayment') {
              // EDIT MODE check via targetRefundId
              const existingRefund = targetRefundId ? deepCopyJob.refunds?.find((r: any) => r.id === targetRefundId) : null;
              
              if (existingRefund) {
                  // LOAD EXISTING DATA (This fixes the 0 amount issue)
                  setAmisDocNo(existingRefund.docNo);
                  setAmisDate(existingRefund.date);
                  setAmisDesc(existingRefund.desc);
                  setAmisAmount(existingRefund.amount);
              } else {
                  // CREATE NEW MODE
                  setAmisDocNo(generateNextDocNo(jobsForCalc, 'UNC'));
                  setAmisDate(new Date().toISOString().split('T')[0]);
                  setAmisDesc(`Chi tiền cho KH HOÀN TIỀN THỪA BL ${deepCopyJob.jobCode} (KIM)`);
                  const status = calculatePaymentStatus(deepCopyJob, allJobs || []);
                  setAmisAmount(Math.max(0, status.lcDiff));
              }
          }
      }
    }
  }, [isOpen, job.id, mode, targetExtensionId, targetRefundId, targetDepositRefundDocNo, customers]);

  const handleOpenQuickAdd = (type: 'MAIN' | 'DEPOSIT' | 'EXTENSION', extId?: string) => {
      setQuickAddTarget({ type, extId });
  };

  const handleSaveQuickCustomer = (newCustomer: Customer) => {
      onAddCustomer?.(newCustomer);
      if (quickAddTarget?.type === 'MAIN') {
          setCustInputVal(newCustomer.code);
          updateCustomerData(newCustomer.id);
      }
      setQuickAddTarget(null);
  };

  const handleOtherSubModeChange = (subMode: 'local' | 'deposit') => {
      setOtherSubMode(subMode);
      const invPlaceholder = formData.localChargeInvoice || 'XXX';
      if (subMode === 'deposit') setAmisDesc(`Thu tiền của KH CƯỢC CONT BL ${invPlaceholder}`);
      else setAmisDesc(invoiceInputMode === 'bl' ? `Thu tiền của KH theo hoá đơn XXX BL ${invPlaceholder} (LH MB)` : `Thu tiền của KH theo hoá đơn ${invPlaceholder} (LH MB)`);
  };

  const getDisplayValues = () => {
      let currentTotalReceivable = 0; 
      let mainJobReceivable = 0;      
      let currentCustomer = '';
      let currentInvoice = '';

      if (mode === 'local' || mode === 'other') {
          // Use FULL MERGED string for Input display
          currentInvoice = formData.localChargeInvoice || ''; 
          
          currentTotalReceivable = (formData.localChargeTotal || 0) + addedJobs.reduce((sum, j) => sum + (j.localChargeTotal || 0), 0);
          mainJobReceivable = formData.localChargeTotal || 0;
          currentCustomer = formData.customerId || '';
      } else if (mode === 'deposit' || mode === 'deposit_refund') {
          const mainDeps = (formData.jobDeposits || []).reduce((sum, d) => sum + (d.amount || 0), 0);
          mainJobReceivable = (formData.thuCuoc || 0) + mainDeps;
          currentTotalReceivable = mainJobReceivable + addedJobs.reduce((sum, j) => {
              const jDeps = (j.jobDeposits || []).reduce((s, d) => s + (d.amount || 0), 0);
              return sum + (j.thuCuoc || 0) + jDeps;
          }, 0);
          currentCustomer = formData.maKhCuocId || '';
          currentInvoice = 'N/A'; 
      } else if (mode === 'extension') {
          // Use FULL MERGED string for Input display
          currentInvoice = newExtension.invoice;
          
          currentTotalReceivable = newExtension.total;
          let mainPart = 0;
          (formData.extensions || []).forEach(e => { if (selectedMergedExtIds.has(e.id)) mainPart += e.total; });
          mainJobReceivable = mainPart;
          currentCustomer = newExtension.customerId;
      }
      const customerName = customers.find(c => c.id === currentCustomer || c.code === currentCustomer)?.name || '';
      return { currentTotalReceivable, mainJobReceivable, currentCustomer, customerName, currentInvoice };
  };

  const display = getDisplayValues();
  const relevantAdditionalReceipts = additionalReceipts.filter(r => {
      if (mode === 'extension') return r.type === 'extension' && r.extensionId && selectedMergedExtIds.has(r.extensionId);
      if (mode === 'local') return r.type === 'local';
      if (mode === 'deposit') return r.type === 'deposit';
      if (mode === 'other') return r.type === otherSubMode;
      return false;
  });

  const currentMainAmount = mode === 'extension' ? newExtension.amisAmount : amisAmount;
  const totalPaidAdditional = relevantAdditionalReceipts.reduce((sum, r) => sum + r.amount, 0);
  const totalCollected = currentMainAmount + totalPaidAdditional;
  const remaining = display.currentTotalReceivable - totalCollected;

  const handleAmountChange = (val: number) => {
      if (mode === 'extension') setNewExtension(prev => ({ ...prev, amisAmount: val }));
      else setAmisAmount(val);
  };

  const handleMainDateChange = (val: string) => {
      if (mode === 'extension') setNewExtension(prev => ({ ...prev, amisDate: val }));
      else setAmisDate(val);
  };

  const handleCustomerChange = (val: string) => {
      setCustInputVal(val);
      setShowSuggestions(true);
      updateCustomerData(val);
  };

  const handleSelectCustomer = (customer: Customer) => {
      setCustInputVal(customer.code);
      updateCustomerData(customer.id);
      
      if (mode === 'local' || mode === 'other' || mode === 'refund_overpayment') {
          setFormData(prev => ({ ...prev, customerName: customer.name }));
      }

      setShowSuggestions(false);
  };

  const updateCustomerData = (val: string) => {
      if (mode === 'local' || mode === 'other' || mode === 'refund_overpayment') setFormData(prev => ({ ...prev, customerId: val }));
      else if (mode === 'deposit' || mode === 'deposit_refund') setFormData(prev => ({ ...prev, maKhCuocId: val }));
      else if (mode === 'extension') setNewExtension(prev => ({ ...prev, customerId: val }));
  };

  const handleInvoiceChange = (val: string) => {
      if (mode === 'local') { 
          // Update the Merged Result Directly
          setFormData(prev => ({ ...prev, localChargeInvoice: val }));
          
          // Reverse extract main invoice part for table consistency
          const parts = String(val ?? '').split('+').map(s => s.trim());
          const extraInvoices = addedJobs.map(j => String(j.localChargeInvoice ?? '').trim()).filter(Boolean);
          const mainParts = parts.filter(p => !extraInvoices.includes(p));
          setMainJobInvoice(mainParts.join('+'));
      }
      else if (mode === 'other') {
          // For 'other', it acts as single job usually
          setMainJobInvoice(val);
          setFormData(prev => ({ ...prev, localChargeInvoice: val }));
          const invPlaceholder = val || 'XXX';
          if (otherSubMode === 'deposit') setAmisDesc(`Thu tiền của KH CƯỢC CONT BL ${invPlaceholder}`);
          else setAmisDesc(invoiceInputMode === 'bl' ? `Thu tiền của KH theo hoá đơn XXX BL ${invPlaceholder} (LH MB)` : `Thu tiền của KH theo hoá đơn ${invPlaceholder} (LH MB)`);
      }
      else if (mode === 'extension') { 
          // Update Merged Result Directly
          setNewExtension(prev => ({ ...prev, invoice: val }));
          
          const parts = val.split('+').map(s => s.trim());
          // Approximate reverse for table display (simpler for extension)
          setMainExtensionInvoice(parts.length > 0 ? parts[0] : val);
      }
  };

  const handleAddNewReceipt = () => {
      setIsAddingReceipt(true);
      const currentMainDoc = mode === 'extension' ? newExtension.amisDocNo : amisDocNo;
      const existingInSession = [currentMainDoc, ...additionalReceipts.map(r => r.docNo)].filter(Boolean);
      const nextDoc = generateNextDocNo(allJobs || [], 'NTTK', 5, [...(usedDocNos || []), ...existingInSession]);
      const firstSelectedExtId = (formData.extensions || []).find(e => selectedMergedExtIds.has(e.id))?.id;
      setNewReceipt({ amount: Math.max(0, remaining), date: new Date().toISOString().split('T')[0], docNo: nextDoc, desc: mode === 'extension' ? newExtension.amisDesc : amisDesc, extensionId: firstSelectedExtId });
  };

  const handleSaveNewReceipt = () => {
      if (!newReceipt.amount || !newReceipt.docNo) return;
      const receipt: AdditionalReceipt = {
          id: `rcpt-${Date.now()}`,
          type: mode === 'other' ? otherSubMode : (mode === 'deposit' ? 'deposit' : (mode === 'extension' ? 'extension' : 'local')),
          date: newReceipt.date || '', docNo: newReceipt.docNo || '', desc: newReceipt.desc || '', amount: newReceipt.amount || 0,
          extensionId: mode === 'extension' ? newReceipt.extensionId : undefined,
          account: newReceipt.account
      };
      setAdditionalReceipts(prev => [...prev, receipt]);
      setIsAddingReceipt(false);
  };

  const handleSubmit = (e: React.FormEvent) => {
    e.preventDefault();

    // -- VALIDATION > 5 MILLION (CA NHAN) --
    // Compute total maps per Day for Cá nhân for the active Customer
    const custId = mode === 'deposit' ? formData.maKhCuocId : (mode === 'extension' ? newExtension.customerId : formData.customerId);
    
    let isExceeding = false;
    
    if (custId && allJobs && (mode === 'local' || mode === 'extension')) {
      const dailyTotals: Record<string, number> = {};
      
      const formJobIds = new Set([formData.id, ...addedJobs.map(j => j.id)]);

      allJobs.forEach(j => {
          if (formJobIds.has(j.id)) return;
          
          if (j.customerId === custId) {
             if (j.amisLcAccount === 'Cá nhân' && j.localChargeDate) {
                 dailyTotals[j.localChargeDate] = (dailyTotals[j.localChargeDate] || 0) + Number(j.amisLcAmount || 0);
             }
             (j.extensions || []).forEach(ext => {
                 if (ext.amisAccount === 'Cá nhân' && ext.amisDate) {
                     dailyTotals[ext.amisDate] = (dailyTotals[ext.amisDate] || 0) + Number(ext.amisAmount || 0);
                 }
             });
             (j.additionalReceipts || []).forEach(r => {
                 if (r.account === 'Cá nhân' && r.date && (r.type === 'local' || r.type === 'extension')) {
                     dailyTotals[r.date] = (dailyTotals[r.date] || 0) + Number(r.amount || 0);
                 }
             });
          }
      });
      
      if (mode === 'extension') {
          if (newExtension.amisAccount === 'Cá nhân' && newExtension.amisDate) {
              dailyTotals[newExtension.amisDate] = (dailyTotals[newExtension.amisDate] || 0) + Number(newExtension.amisAmount || 0);
          }
      } else if (mode === 'local') {
          if (amisAccount === 'Cá nhân' && amisDate) {
              dailyTotals[amisDate] = (dailyTotals[amisDate] || 0) + Number(amisAmount || 0);
          }
      }
      
      additionalReceipts.forEach(r => {
          if (r.account === 'Cá nhân' && r.date && (r.type === 'local' || r.type === 'extension')) {
              dailyTotals[r.date] = (dailyTotals[r.date] || 0) + Number(r.amount || 0);
          }
      });

      for (const date in dailyTotals) {
          if (dailyTotals[date] > 5000000) {
              isExceeding = true;
              break;
          }
      }
    }

    if (isExceeding) {
        if (!window.confirm("Lưu ý: Xuất hoá đơn tách ngày cho các hoá đơn thanh toán từ tài khoản cá nhân (tổng thu trong ngày > 5 triệu).\n\nBạn có muốn tiếp tục lưu?")) {
            return;
        }
    }
    // -- END VALIDATION --

    const removedJobs = initialAddedJobs.filter(initial => !addedJobs.some(current => current.id === initial.id));
    const mergedList = [formData, ...addedJobs]; 

    if (mode === 'extension') {
        const currentDocNo = newExtension.amisDocNo;
        const inputInv = String(newExtension.invoice ?? '');
        // If input is a specific invoice (not a merged string/placeholder), apply it to the extensions
        const shouldUpdateInvoice = !inputInv.includes('+') && !inputInv.includes('XXX BL');

        mergedList.forEach((job, idx) => {
            const isMain = idx === 0;
            const updatedExtensions = (job.extensions || []).map(ext => {
                if (selectedMergedExtIds.has(ext.id)) {
                    return {
                        ...ext,
                        amisDocNo: currentDocNo,
                        amisDesc: newExtension.amisDesc,
                        amisAmount: isMain && ext.id === (job.extensions?.find(e => selectedMergedExtIds.has(e.id))?.id) ? newExtension.amisAmount : undefined,
                        amisAccount: newExtension.amisAccount,
                        customerId: isMain ? newExtension.customerId : ext.customerId,
                        
                        // UPDATE INVOICE HERE
                        invoice: shouldUpdateInvoice ? inputInv : ext.invoice,
                        
                        invoiceDate: newExtension.amisDate, 
                        amisDate: newExtension.amisDate,    
                        date: newExtension.amisDate         
                    };
                }
                return ext;
            });
            onSave({ ...job, extensions: updatedExtensions, additionalReceipts: isMain ? additionalReceipts : job.additionalReceipts });
        });

        if (originalGroupDocNo) {
             removedJobs.forEach(remJob => {
                  const cleanedExtensions = (remJob.extensions || []).map(ext => {
                      if (ext.amisDocNo === originalGroupDocNo) return { ...ext, amisDocNo: '', amisDesc: '', amisAmount: 0 };
                      return ext;
                  });
                  onSave({ ...remJob, extensions: cleanedExtensions });
             });
        }
    } else if (mode === 'local' || mode === 'other' || mode === 'deposit') {
        const isDeposit = mode === 'deposit';
        mergedList.forEach((job, index) => {
            const isMainJob = index === 0;
            const updates: any = {};
            if (isDeposit) {
                updates.amisDepositDocNo = amisDocNo;
                updates.amisDepositDesc = amisDesc;
                updates.amisDepositAmount = isMainJob ? amisAmount : undefined;
                updates.amisDepositAccount = amisAccount;
                updates.ngayThuCuoc = amisDate;
            } else {
                updates.amisLcDocNo = amisDocNo;
                updates.amisLcDesc = amisDesc;
                updates.amisLcAmount = isMainJob ? amisAmount : undefined;
                updates.amisLcAccount = amisAccount;
                updates.localChargeDate = amisDate;
                
                if (isMainJob) {
                    const inputInv = String(formData.localChargeInvoice ?? '');
                    const calculatedMerge = generateMergedInvoiceString(mainJobInvoice, job.jobCode, addedJobs, false, new Set());
                    
                    if (inputInv === calculatedMerge) {
                        updates.localChargeInvoice = mainJobInvoice || `XXX BL ${job.jobCode}`;
                    } else if (inputInv.includes('+') && inputInv.includes('XXX')) {
                         updates.localChargeInvoice = `XXX BL ${job.jobCode}`;
                    } else {
                         updates.localChargeInvoice = inputInv;
                    }
                }
            }
            if (index === 0) updates.additionalReceipts = additionalReceipts;
            onSave({ ...job, ...updates });
        });
        removedJobs.forEach(remJob => {
            const clearUpdates: any = isDeposit ? { amisDepositDocNo: '', amisDepositDesc: '', amisDepositAmount: 0 } : { amisLcDocNo: '', amisLcDesc: '', amisLcAmount: 0 };
            onSave({ ...remJob, ...clearUpdates });
        });
    } else if (mode === 'deposit_refund_thu') {
        mergedList.forEach((j, index) => {
            const isMainJob = index === 0;
            const updates: Partial<JobData> = {
                amisBookingDepositRefundDocNo: amisDocNo,
                amisBookingDepositRefundDesc: amisDesc,
                amisBookingDepositRefundDate: amisDate,
                amisBookingDepositRefundAmount: isMainJob ? amisAmount : undefined,
                amisBookingDepositRefundAccount: amisAccount,
            };
            // Clear any mistaken legacy setting of this NTTK receipt in Job's Chi Hoàn fields
            if (j.amisDepositRefundDocNo === amisDocNo || (j.amisDepositRefundDocNo && j.amisDepositRefundDocNo.startsWith('NTTK'))) {
                updates.amisDepositRefundDocNo = '';
                updates.amisDepositRefundDesc = '';
                updates.amisDepositRefundDate = '';
                updates.amisDepositRefundAmount = 0;
            }
            onSave({ ...j, ...updates });
        });
        removedJobs.forEach(remJob => onSave({
            ...remJob,
            amisBookingDepositRefundDocNo: '',
            amisBookingDepositRefundDesc: '',
            amisBookingDepositRefundDate: '',
            amisBookingDepositRefundAmount: 0
        }));
    } else if (mode === 'deposit_refund') {
        if (selectedDepositKeys.size === 0) {
            setFormError('Vui lòng chọn ít nhất 1 phiếu cược để lập phiếu chi hoàn cược.');
            return;
        }
        setFormError('');
        let assignedPrimaryAmount = false;

        mergedList.forEach((j) => {
            const updatedJob: JobData = { ...j };
            const mainKey = `${j.id}::main`;
            const isMainSelected = selectedDepositKeys.has(mainKey);
            const rootOwnedByThisVoucher = Boolean(originalGroupDocNo && j.amisDepositRefundDocNo === originalGroupDocNo);

            if (isMainSelected) {
                updatedJob.amisDepositRefundDocNo = amisDocNo;
                updatedJob.amisDepositRefundDesc = amisDesc;
                updatedJob.amisDepositRefundDate = amisDate;
                updatedJob.amisDepositRefundAccount = amisAccount;
                updatedJob.amisDepositRefundAmount = !assignedPrimaryAmount ? amisAmount : undefined;
                if (!assignedPrimaryAmount) assignedPrimaryAmount = true;
                updatedJob.ngayChiHoan = amisDate;
                updatedJob.ngayThuHoan = amisDate;
            } else if (rootOwnedByThisVoucher) {
                updatedJob.amisDepositRefundDocNo = '';
                updatedJob.amisDepositRefundDesc = '';
                updatedJob.amisDepositRefundDate = '';
                updatedJob.amisDepositRefundAmount = 0;
                updatedJob.ngayChiHoan = '';
                updatedJob.ngayThuHoan = '';
            }

            if (j.jobDeposits && j.jobDeposits.length > 0) {
                updatedJob.jobDeposits = j.jobDeposits.map(dep => {
                    const depKey = `${j.id}::${dep.id}`;
                    const isDepSelected = selectedDepositKeys.has(depKey);
                    const depOwnedByThisVoucher = Boolean(originalGroupDocNo && dep.amisDepositRefundDocNo === originalGroupDocNo);

                    if (isDepSelected) {
                        const depAmt = !assignedPrimaryAmount ? amisAmount : undefined;
                        if (!assignedPrimaryAmount) assignedPrimaryAmount = true;
                        return {
                            ...dep,
                            dateOut: amisDate,
                            amisDepositRefundDocNo: amisDocNo,
                            amisDepositRefundDesc: amisDesc,
                            amisDepositRefundDate: amisDate,
                            amisDepositRefundAccount: amisAccount,
                            amisDepositRefundAmount: depAmt,
                        };
                    } else if (depOwnedByThisVoucher) {
                        return {
                            ...dep,
                            dateOut: '',
                            amisDepositRefundDocNo: '',
                            amisDepositRefundDesc: '',
                            amisDepositRefundDate: '',
                            amisDepositRefundAccount: '',
                            amisDepositRefundAmount: 0,
                        };
                    }
                    return dep;
                });
            }

            onSave(updatedJob);
        });

        if (originalGroupDocNo) {
            removedJobs.forEach(remJob => {
                const cleanedJob: JobData = { ...remJob };
                if (cleanedJob.amisDepositRefundDocNo === originalGroupDocNo) {
                    cleanedJob.amisDepositRefundDocNo = '';
                    cleanedJob.amisDepositRefundDesc = '';
                    cleanedJob.amisDepositRefundDate = '';
                    cleanedJob.amisDepositRefundAmount = 0;
                    cleanedJob.ngayChiHoan = '';
                    cleanedJob.ngayThuHoan = '';
                }
                if (cleanedJob.jobDeposits && cleanedJob.jobDeposits.length > 0) {
                    cleanedJob.jobDeposits = cleanedJob.jobDeposits.map(dep =>
                        dep.amisDepositRefundDocNo === originalGroupDocNo
                            ? {
                                ...dep,
                                dateOut: '',
                                amisDepositRefundDocNo: '',
                                amisDepositRefundDesc: '',
                                amisDepositRefundDate: '',
                                amisDepositRefundAccount: '',
                                amisDepositRefundAmount: 0,
                            }
                            : dep
                    );
                }
                onSave(cleanedJob);
            });
        }
    } else if (mode === 'refund_overpayment') {
        let updatedRefunds = [...(formData.refunds || [])];
        
        if (targetRefundId) {
             // UPDATE existing refund
             updatedRefunds = updatedRefunds.map(r => r.id === targetRefundId ? { ...r, date: amisDate, docNo: amisDocNo, amount: amisAmount, desc: amisDesc } : r);
        } else {
             // CREATE new refund
             const newRef = { id: Date.now().toString(), date: amisDate, docNo: amisDocNo, amount: amisAmount, desc: amisDesc };
             updatedRefunds.push(newRef);
        }
        
        onSave({ ...formData, refunds: updatedRefunds });
    }
    onClose();
  };

  const handleAddJob = () => {
      if (!allJobs) return;
      const found = allJobs.find(j => j.jobCode.trim().toLowerCase() === searchJobCode.trim().toLowerCase() && j.id !== formData.id);
      if (!found) {
          setFormError("Không tìm thấy Job Code này!");
          return;
      }
      if (addedJobs.some(j => j.id === found.id)) {
          setFormError("Job này đã được thêm!");
          return;
      }
      setFormError('');
      const newAddedJobs = [...addedJobs, found];
      setAddedJobs(newAddedJobs);
      setSearchJobCode('');
      
      if (mode === 'extension') {
          const newSet = new Set<string>(selectedMergedExtIds);
          (found.extensions || []).forEach(e => { if (!e.amisDocNo) newSet.add(e.id); });
          setSelectedMergedExtIds(newSet);
          recalculateMerge(mainExtensionInvoice, newAddedJobs, newSet);
      } else if (mode === 'deposit_refund') {
          const newSet = new Set<string>(selectedDepositKeys);
          const entries = getJobDepositEntries(found);
          const unrefundedWithAmt = entries.filter(e => !e.refundDocNo && e.amount > 0);
          if (unrefundedWithAmt.length > 0) {
              unrefundedWithAmt.forEach(e => newSet.add(e.key));
          } else {
              entries.filter(e => !e.refundDocNo).forEach(e => newSet.add(e.key));
          }
          setSelectedDepositKeys(newSet);
          recalculateDepositRefundMerge(formData, newAddedJobs, newSet);
      } else if (mode === 'deposit_refund_thu' || mode === 'deposit') {
          recalculateDepositRelatedMerge(formData, newAddedJobs);
      } else { 
          recalculateMerge(mainJobInvoice, newAddedJobs); 
      }
  };

  const handleRemoveAddedJob = (id: string) => {
      const jobToRemove = addedJobs.find(j => j.id === id);
      const newAddedJobs = addedJobs.filter(j => j.id !== id);
      setAddedJobs(newAddedJobs);
      
      if (mode === 'extension') {
          const newSet = new Set<string>(selectedMergedExtIds);
          if (jobToRemove?.extensions) jobToRemove.extensions.forEach(e => newSet.delete(e.id));
          setSelectedMergedExtIds(newSet);
          recalculateMerge(mainExtensionInvoice, newAddedJobs, newSet);
      } else if (mode === 'deposit_refund') {
          const newSet = new Set<string>(selectedDepositKeys);
          Array.from(newSet).forEach(k => {
              if (k.startsWith(`${id}::`)) newSet.delete(k);
          });
          setSelectedDepositKeys(newSet);
          recalculateDepositRefundMerge(formData, newAddedJobs, newSet);
      } else if (mode === 'deposit_refund_thu' || mode === 'deposit') {
          recalculateDepositRelatedMerge(formData, newAddedJobs);
      } else {
          recalculateMerge(mainJobInvoice, newAddedJobs);
      }
  };

  const handleToggleMergedExtension = (extId: string, isChecked: boolean) => {
      const newSet = new Set<string>(selectedMergedExtIds);
      if (isChecked) newSet.add(extId); else newSet.delete(extId);
      setSelectedMergedExtIds(newSet);
      recalculateMerge(mainExtensionInvoice, addedJobs, newSet);
  };

  const handleToggleDepositItem = (depKey: string, isChecked: boolean) => {
      const newSet = new Set<string>(selectedDepositKeys);
      if (isChecked) newSet.add(depKey); else newSet.delete(depKey);
      setSelectedDepositKeys(newSet);
      setFormError('');
      recalculateDepositRefundMerge(formData, addedJobs, newSet);
  };

  if (!isOpen) return null;
  const isRedTheme = mode === 'deposit_refund' || mode === 'refund_overpayment';
  const getTitle = () => {
    switch (mode) {
        case 'local': return 'Thu Tiền Local Charge';
        case 'other': return 'Thu Tiền Khác';
        case 'deposit': return 'Thu Tiền Cược';
        case 'deposit_refund': return 'Chi Hoàn Cược';
        case 'deposit_refund_thu': return 'Thu Hoàn Cược';
        case 'extension': return 'Thu Tiền Gia Hạn';
        case 'refund_overpayment': return 'Chi Hoàn Tiền Thừa';
    }
  };

  return createPortal(
    <div className="fixed inset-0 bg-slate-900/60 backdrop-blur-sm z-[100] flex items-center justify-center p-4">
      <div className="bg-white rounded-2xl shadow-2xl w-full max-w-2xl animate-in zoom-in-95 duration-200 flex flex-col max-h-[90vh] border border-slate-200">
        
        <div className={`px-6 py-4 border-b border-slate-100 flex justify-between items-center rounded-t-2xl ${isRedTheme ? 'bg-red-50' : 'bg-blue-50'}`}>
            <div className="flex items-center space-x-3">
            <div className={`p-2 rounded-lg shadow-sm border ${isRedTheme ? 'bg-red-100 text-red-700 border-red-200' : 'bg-blue-100 text-blue-700 border-blue-200'}`}>
                {mode === 'deposit_refund' ? <RotateCcw className="w-5 h-5" /> : mode === 'refund_overpayment' ? <HandCoins className="w-5 h-5" /> : <FileText className="w-5 h-5" />}
            </div>
            <div>
                <h2 className="text-lg font-bold text-slate-800">{getTitle()}</h2>
                <p className="text-xs text-slate-500 font-medium mt-0.5">Job: <span className="font-bold text-blue-700">{job.jobCode}</span></p>
            </div>
            </div>
            <button onClick={onClose} className="text-slate-400 hover:text-red-500 hover:bg-white p-2 rounded-full transition-all"><X className="w-5 h-5" /></button>
        </div>

        <div className="overflow-y-auto p-6 custom-scrollbar bg-slate-50">
            <form onSubmit={handleSubmit} className="space-y-6">
            
            {(mode === 'local' || mode === 'other' || mode === 'extension' || mode === 'deposit_refund' || mode === 'deposit') && (
                <div className={`p-4 rounded-xl border shadow-sm mb-4 ${mode === 'deposit_refund' ? 'bg-red-50/70 border-red-200' : 'bg-blue-50 border-blue-200'}`}>
                    <div className="flex items-center justify-between mb-3">
                        <h3 className={`text-xs font-bold uppercase flex items-center ${mode === 'deposit_refund' ? 'text-red-800' : 'text-blue-800'}`}>
                            <Layers className="w-4 h-4 mr-2" />
                            {mode === 'deposit_refund' ? 'Chọn Phiếu Cược & Gộp Job (Chi hoàn cùng phiếu)' : 'Gộp Job (Thu cùng phiếu)'}
                        </h3>
                        {mode === 'deposit_refund' && (
                            <span className="text-[11px] font-bold text-red-700 bg-white px-2 py-0.5 rounded border border-red-200">
                                Đã chọn {selectedDepositKeys.size} phiếu cược
                            </span>
                        )}
                    </div>
                    <div className="flex gap-2 mb-3">
                        <div className="relative flex-1">
                            <Search className="absolute left-2.5 top-2.5 w-4 h-4 text-slate-400" />
                            <input type="text" value={searchJobCode} onChange={(e) => { setSearchJobCode(e.target.value); if (formError) setFormError(''); }} onKeyDown={(e) => e.key === 'Enter' && (e.preventDefault(), handleAddJob())} placeholder="Nhập Job Code để gộp..." className="w-full pl-9 pr-4 py-2 bg-white border rounded-lg text-sm font-medium focus:ring-2 focus:ring-blue-500 outline-none" />
                        </div>
                        <button type="button" onClick={handleAddJob} className={`text-white px-3 py-2 rounded-lg text-sm font-bold shadow-sm ${mode === 'deposit_refund' ? 'bg-red-600 hover:bg-red-700' : 'bg-blue-600 hover:bg-blue-700'}`}>Thêm</button>
                    </div>
                    {formError && (
                        <div className="mb-3 px-3 py-2 rounded-lg bg-red-100 border border-red-300 text-xs font-bold text-red-700">
                            {formError}
                        </div>
                    )}
                    {[formData, ...addedJobs].length > 0 && (
                        <div className={`bg-white rounded-lg border overflow-hidden ${mode === 'deposit_refund' ? 'border-red-100' : 'border-blue-100'}`}>
                            <table className="w-full text-xs text-left">
                                <thead className={`font-bold ${mode === 'deposit_refund' ? 'bg-red-100/50 text-red-800' : 'bg-blue-100/50 text-blue-800'}`}>
                                    <tr>
                                        <th className="px-3 py-2">Job Code</th>
                                        {(mode === 'local' || mode === 'other') && <th className="px-3 py-2">Invoice</th>}
                                        <th className={`px-3 py-2 ${mode === 'deposit_refund' || mode === 'extension' ? 'text-left' : 'text-right'}`}>
                                            {mode === 'deposit_refund' ? 'Chọn phiếu cược hoàn' : 'Chi tiết'}
                                        </th>
                                        <th className="px-3 py-2 w-8"></th>
                                    </tr>
                                </thead>
                                <tbody className={`divide-y ${mode === 'deposit_refund' ? 'divide-red-50' : 'divide-blue-50'}`}>
                                    {[formData, ...addedJobs].map(j => {
                                        const isMain = j.id === formData.id;
                                        return (
                                        <tr key={j.id} className={`group ${isMain ? (mode === 'deposit_refund' ? 'bg-red-50/30' : 'bg-blue-50/40') : ''}`}>
                                            <td className="px-3 py-2 font-medium align-top pt-3 whitespace-nowrap">{j.jobCode} {isMain && <span className={`ml-1.5 text-[10px] px-1.5 py-0.5 rounded border font-bold ${mode === 'deposit_refund' ? 'bg-red-100 text-red-700 border-red-200' : 'bg-blue-100 text-blue-700 border-blue-200'}`}>CHÍNH</span>}</td>
                                            
                                            {(mode === 'local' || mode === 'other') && (
                                                <td className="px-3 py-2 align-top pt-3 text-slate-500">
                                                    {/* FOR MAIN JOB: Use the separate state 'mainJobInvoice' to show pure invoice (e.g. 0461) */}
                                                    {isMain ? (mainJobInvoice || 'N/A') : (j.localChargeInvoice || 'N/A')}
                                                </td>
                                            )}

                                            <td className="px-3 py-2">
                                                {mode === 'extension' ? (
                                                    <div className="space-y-1">
                                                        {(j.extensions || []).map(ext => {
                                                            const currentDoc = newExtension.amisDocNo;
                                                            const isPaidAlready = !!ext.amisDocNo && ext.amisDocNo !== currentDoc;
                                                            return (
                                                                <label key={ext.id} className={`flex items-center gap-2 p-1 rounded transition-colors ${isPaidAlready ? 'opacity-60 cursor-not-allowed bg-slate-50' : 'cursor-pointer hover:bg-slate-50'}`}>
                                                                    <input type="checkbox" checked={selectedMergedExtIds.has(ext.id)} disabled={isPaidAlready} onChange={(e) => handleToggleMergedExtension(ext.id, e.target.checked)} className="w-3.5 h-3.5 rounded text-blue-600 focus:ring-blue-500 border-gray-300" />
                                                                    <div className="flex-1 text-[11px] flex items-center justify-between">
                                                                        <div><span className="font-bold text-slate-700">HĐ: {ext.invoice || 'N/A'}</span> <span className="mx-1 text-slate-300">|</span> <span className="text-blue-600 font-medium">{new Intl.NumberFormat('en-US').format(ext.total)}</span></div>
                                                                        {isPaidAlready && <div className="flex items-center text-orange-600 font-bold text-[9px] uppercase ml-2 bg-orange-50 px-1 rounded border border-orange-100"><Lock className="w-2.5 h-2.5 mr-0.5" /> Đã thu ({ext.amisDocNo})</div>}
                                                                    </div>
                                                                </label>
                                                            )
                                                        })}
                                                    </div>
                                                ) : mode === 'deposit_refund' ? (
                                                    <div className="space-y-1">
                                                        {getJobDepositEntries(j).map(entry => {
                                                            const isRefundedOther = Boolean(entry.refundDocNo && (!originalGroupDocNo || entry.refundDocNo !== originalGroupDocNo));
                                                            const isChecked = selectedDepositKeys.has(entry.key);
                                                            return (
                                                                <label key={entry.key} className={`flex items-center gap-2 p-1.5 rounded-lg border transition-colors ${isRefundedOther ? 'opacity-60 cursor-not-allowed bg-slate-50 border-slate-100' : isChecked ? 'cursor-pointer bg-red-50/60 border-red-200' : 'cursor-pointer border-transparent hover:bg-slate-50'}`}>
                                                                    <input
                                                                        type="checkbox"
                                                                        checked={isChecked}
                                                                        disabled={isRefundedOther}
                                                                        onChange={(e) => handleToggleDepositItem(entry.key, e.target.checked)}
                                                                        className="w-3.5 h-3.5 rounded text-red-600 focus:ring-red-500 border-gray-300"
                                                                    />
                                                                    <div className="flex-1 text-[11px] flex items-center justify-between gap-2">
                                                                        <div className="flex items-center flex-wrap gap-1.5">
                                                                            <span className="font-bold text-slate-800">{entry.label}</span>
                                                                            {entry.dateIn && (
                                                                                <span className="text-[10px] text-slate-500">({formatDateVN(entry.dateIn)})</span>
                                                                            )}
                                                                            <span className="text-slate-300">|</span>
                                                                            <span className="text-red-600 font-bold">{new Intl.NumberFormat('en-US').format(entry.amount)} VND</span>
                                                                        </div>
                                                                        {isRefundedOther && (
                                                                            <div className="flex items-center text-orange-600 font-bold text-[9px] uppercase bg-orange-50 px-1.5 py-0.5 rounded border border-orange-200 shrink-0">
                                                                                <Lock className="w-2.5 h-2.5 mr-0.5" /> Đã hoàn ({entry.refundDocNo})
                                                                            </div>
                                                                        )}
                                                                    </div>
                                                                </label>
                                                            );
                                                        })}
                                                    </div>
                                                ) : <div className="text-right pt-1 font-bold text-slate-700">{new Intl.NumberFormat('en-US').format(mode === 'deposit' ? j.thuCuoc : j.localChargeTotal || 0)}</div>}
                                            </td>
                                            <td className="px-3 py-2 text-center align-top pt-2">{!isMain && <button type="button" onClick={() => handleRemoveAddedJob(j.id)} className="text-red-400 hover:text-red-600"><Trash2 className="w-3.5 h-3.5" /></button>}</td>
                                        </tr>
                                    )})}
                                </tbody>
                            </table>
                        </div>
                    )}
                </div>
            )}

            {mode === 'other' && (
                <div className="bg-slate-100 p-3 rounded-xl border border-slate-200 flex items-center justify-between">
                    <div className="flex items-center gap-2">
                        <div className={`p-2 rounded-lg ${otherSubMode === 'deposit' ? 'bg-purple-100 text-purple-600' : 'bg-blue-100 text-blue-600'}`}>{otherSubMode === 'deposit' ? <Anchor className="w-5 h-5" /> : <DollarSign className="w-5 h-5" />}</div>
                        <div><Label>Phân loại thu khác</Label><p className="text-xs text-slate-500">{otherSubMode === 'deposit' ? 'Thu tiền cược vỏ (Deposit)' : 'Thu tiền hàng / phí dịch vụ'}</p></div>
                    </div>
                    <div className="flex bg-white rounded-lg p-1 border border-slate-200 shadow-sm">
                        <button type="button" onClick={() => handleOtherSubModeChange('local')} className={`px-3 py-1.5 text-xs font-bold rounded-md transition-all ${otherSubMode === 'local' ? 'bg-blue-100 text-blue-700 shadow-sm' : 'text-slate-400 hover:text-slate-600'}`}>Doanh Thu</button>
                        <button type="button" onClick={() => handleOtherSubModeChange('deposit')} className={`px-3 py-1.5 text-xs font-bold rounded-md transition-all ${otherSubMode === 'deposit' ? 'bg-purple-100 text-purple-700 shadow-sm' : 'text-slate-400 hover:text-slate-600'}`}>Thu Cược</button>
                    </div>
                </div>
            )}

            <div className="bg-white p-5 rounded-xl border border-slate-200 shadow-sm">
                <h3 className="text-sm font-bold text-slate-800 mb-4 flex items-center uppercase tracking-wide"><User className="w-4 h-4 text-slate-500 mr-2" /> Thông tin nợ (Invoice)</h3>
                <div className="grid grid-cols-1 md:grid-cols-2 gap-5 mb-4">
                        <div className="relative group">
                            <Label>Mã Đối Tượng</Label>
                            <div className="flex gap-2">
                                <input type="text" value={custInputVal} onChange={(e) => handleCustomerChange(e.target.value)} onFocus={() => setShowSuggestions(true)} onBlur={() => setTimeout(() => setShowSuggestions(false), 200)} className="w-full px-3 py-2 bg-slate-50 border border-slate-300 rounded-lg text-sm font-bold text-slate-900 focus:outline-none focus:ring-2 focus:ring-blue-500" placeholder="Nhập mã đối tượng..." autoComplete="off" />
                                {onAddCustomer && <button type="button" onClick={() => handleOpenQuickAdd('MAIN')} className="bg-blue-50 text-blue-600 px-3 rounded-lg border border-blue-200 hover:bg-blue-100 flex items-center"><Plus className="w-4 h-4" /></button>}
                            </div>
                            {showSuggestions && custInputVal && filteredCustomers.length > 0 && (
                                <ul className="absolute z-50 w-full bg-white border border-slate-200 rounded-xl shadow-xl max-h-60 overflow-y-auto mt-1 left-0 py-1">
                                    {filteredCustomers.map(c => (
                                        <li key={c.id} onMouseDown={() => handleSelectCustomer(c)} className="px-4 py-2 text-sm cursor-pointer hover:bg-blue-50 border-b border-slate-50 last:border-0"><div className="font-bold text-blue-700">{c.code}</div><div className="text-xs text-slate-500 truncate">{c.name}</div></li>
                                    ))}
                                </ul>
                            )}
                        </div>
                        <div><Label>Tên Đối Tượng</Label><input type="text" value={display.customerName} readOnly className="w-full px-3 py-2 bg-slate-100 border border-slate-200 rounded-lg text-sm text-slate-600 font-medium" /></div>
                </div>
                {mode !== 'deposit' && mode !== 'deposit_refund' && mode !== 'refund_overpayment' && (
                    <div className="w-full">
                        <Label>{invoiceInputMode === 'bl' ? 'Số BL' : 'Số Hóa Đơn (Invoice)'}</Label>
                        <input type="text" required value={display.currentInvoice} onChange={(e) => handleInvoiceChange(e.target.value)} className="w-full px-3 py-2 bg-white border border-slate-300 rounded-lg text-sm font-medium focus:outline-none focus:ring-2 focus:ring-blue-500 text-slate-900" placeholder={invoiceInputMode === 'bl' ? "Nhập số BL..." : "Nhập số hóa đơn..."} />
                    </div>
                )}
            </div>

            <div className={`bg-white rounded-xl border-2 shadow-sm relative overflow-hidden ${isRedTheme ? 'border-red-100' : 'border-blue-100'}`}>
                <div className={`px-5 py-3 border-b flex justify-between items-center ${isRedTheme ? 'bg-red-50 border-red-100' : 'bg-blue-50 border-blue-100'}`}><h3 className={`text-sm font-bold flex items-center uppercase ${isRedTheme ? 'text-red-800' : 'text-blue-800'}`}><Receipt className="w-4 h-4 mr-2" /> Phiếu Thu/Chi (Gốc)</h3><span className={`text-[10px] px-2 py-0.5 rounded font-bold ${isRedTheme ? 'bg-red-200 text-red-800' : 'bg-blue-200 text-blue-800'}`}>MAIN</span></div>
                <div className="p-5 space-y-4">
                    <div className="grid grid-cols-2 gap-5">
                        <div><Label>Ngày Chứng Từ</Label><DateInput value={mode === 'extension' ? newExtension.amisDate : amisDate} onChange={handleMainDateChange} /></div>
                        <div><Label>Số Chứng Từ (AMIS)</Label><input type="text" value={mode === 'extension' ? newExtension.amisDocNo : amisDocNo} onChange={(e) => { if(mode === 'extension') setNewExtension(prev => ({...prev, amisDocNo: e.target.value})); else setAmisDocNo(e.target.value); }} className={`w-full px-3 py-2 bg-white border border-slate-300 rounded-lg text-sm font-bold focus:outline-none focus:ring-2 ${isRedTheme ? 'text-red-800 focus:ring-red-500' : 'text-blue-800 focus:ring-blue-500'}`} /></div>
                    </div>
                    <div className={`grid gap-5 ${mode === 'local' || mode === 'extension' ? 'grid-cols-2' : 'grid-cols-1'}`}>
                        <div><Label>{isRedTheme ? 'Tổng tiền chi' : 'Tổng tiền thu'}</Label><div className="relative"><input type="text" required value={currentMainAmount ? new Intl.NumberFormat('en-US').format(currentMainAmount) : ''} onChange={(e) => { const val = Number(e.target.value.replace(/,/g, '')); if (!isNaN(val)) handleAmountChange(val); }} className={`w-full pl-4 pr-14 py-2 bg-white border border-slate-300 rounded-lg text-sm font-bold focus:outline-none focus:ring-2 text-right ${isRedTheme ? 'text-red-700 focus:ring-red-500' : 'text-blue-700 focus:ring-blue-500'}`} placeholder="0" /><span className="absolute right-3 top-1/2 -translate-y-1/2 text-xs font-bold text-slate-400">VND</span></div></div>
                        {(mode === 'local' || mode === 'extension') && (
                            <div><Label>Tài Khoản</Label><select value={mode === 'extension' ? newExtension.amisAccount : amisAccount} onChange={(e) => { if(mode === 'extension') setNewExtension(prev => ({...prev, amisAccount: e.target.value})); else setAmisAccount(e.target.value); }} className={`w-full px-3 py-2 bg-white border border-slate-300 rounded-lg text-sm font-bold focus:outline-none focus:ring-2 ${isRedTheme ? 'text-red-800 focus:ring-red-500' : 'text-blue-800 focus:ring-blue-500'}`}><option value="Công ty">Công ty</option><option value="Cá nhân">Cá nhân</option></select></div>
                        )}
                    </div>
                    <div><Label>Diễn giải</Label><textarea value={mode === 'extension' ? newExtension.amisDesc : amisDesc} onChange={(e) => { if(mode === 'extension') setNewExtension(prev => ({...prev, amisDesc: e.target.value})); else setAmisDesc(e.target.value); }} rows={2} className="w-full px-3 py-2 bg-slate-50 border border-slate-200 rounded-lg text-sm text-slate-700 resize-none focus:outline-none focus:ring-2 focus:ring-blue-500" /></div>
                </div>
            </div>

            {mode !== 'deposit_refund' && mode !== 'refund_overpayment' && (
            <div className="bg-emerald-50/50 p-5 rounded-xl border border-emerald-100 shadow-sm">
                <div className="flex justify-between items-center mb-4"><h3 className="text-sm font-bold text-emerald-800 flex items-center uppercase"><History className="w-4 h-4 mr-2" /> Các lần thu thêm (Additional)</h3>{!isAddingReceipt && <button type="button" onClick={handleAddNewReceipt} className="text-xs bg-emerald-600 text-white px-3 py-1.5 rounded-lg hover:bg-emerald-700 font-bold flex items-center shadow-sm"><Plus className="w-3 h-3 mr-1" /> Thêm phiếu</button>}</div>
                <div className="space-y-3">
                    {relevantAdditionalReceipts.map((rcpt, idx) => (
                        <div key={rcpt.id} className="bg-white p-4 rounded-xl border border-emerald-100 shadow-sm relative"><div className="absolute top-3 right-3 flex items-center gap-2"><span className="bg-emerald-100 text-emerald-700 text-[10px] font-bold px-2 py-0.5 rounded">Phiếu #{idx + 2}</span><button type="button" onClick={() => setAdditionalReceipts(prev => prev.filter(r => r.id !== rcpt.id))} className="text-slate-300 hover:text-red-500"><Trash2 className="w-4 h-4" /></button></div><div className={`grid gap-4 mb-2 ${mode === 'local' || mode === 'extension' ? 'grid-cols-3' : 'grid-cols-2'}`}><div><span className="block text-[10px] text-slate-400 font-bold uppercase">Ngày CT</span><span className="text-sm font-medium text-slate-700">{formatDateVN(rcpt.date)}</span></div><div><span className="block text-[10px] text-slate-400 font-bold uppercase">Số CT</span><span className="text-sm font-bold text-slate-800">{rcpt.docNo}</span></div>{(mode === 'local' || mode === 'extension') && <div><span className="block text-[10px] text-slate-400 font-bold uppercase">Tài khoản</span><span className="text-sm font-medium text-slate-700">{rcpt.account || 'Công ty'}</span></div>}</div><div className="mb-2"><span className="block text-[10px] text-slate-400 font-bold uppercase">Số tiền</span><span className="text-lg font-bold text-emerald-600">{new Intl.NumberFormat('en-US').format(rcpt.amount)} VND</span></div><div><span className="block text-[10px] text-slate-400 font-bold uppercase">Diễn giải</span><p className="text-xs text-slate-600 truncate">{rcpt.desc}</p></div></div>
                    ))}
                    {relevantAdditionalReceipts.length === 0 && !isAddingReceipt && <div className="text-center py-4 text-slate-400 text-xs italic border-2 border-dashed border-emerald-100 rounded-xl">Chưa có phiếu thu thêm nào</div>}
                </div>
                {isAddingReceipt && (
                    <div className="bg-white p-4 rounded-xl border-2 border-emerald-200 mt-4 animate-in zoom-in-95 shadow-lg"><div className="grid grid-cols-2 gap-3 mb-3"><div><Label>Ngày</Label><DateInput value={newReceipt.date || ''} onChange={(val) => setNewReceipt(prev => ({...prev, date: val}))} /></div><div><Label>Số chứng từ</Label><input type="text" value={newReceipt.docNo} onChange={e => setNewReceipt(prev => ({...prev, docNo: e.target.value}))} className="w-full px-3 py-2 border rounded-lg text-sm font-bold focus:ring-2 focus:ring-emerald-500 outline-none" /></div></div><div className={`grid gap-3 mb-3 ${mode === 'local' || mode === 'extension' ? 'grid-cols-2' : 'grid-cols-1'}`}><div><Label>Số tiền</Label><input type="text" value={newReceipt.amount ? new Intl.NumberFormat('en-US').format(newReceipt.amount) : ''} onChange={e => { const val = Number(e.target.value.replace(/,/g, '')); if(!isNaN(val)) setNewReceipt(prev => ({...prev, amount: val})); }} className="w-full px-3 py-2 border rounded-lg text-sm font-bold text-right text-emerald-700 focus:ring-2 focus:ring-emerald-500 outline-none" /></div>{(mode === 'local' || mode === 'extension') && <div><Label>Tài Khoản</Label><select value={newReceipt.account || 'Công ty'} onChange={e => setNewReceipt(prev => ({...prev, account: e.target.value}))} className="w-full px-3 py-2 border rounded-lg text-sm font-bold focus:ring-2 focus:ring-emerald-500 outline-none"><option value="Công ty">Công ty</option><option value="Cá nhân">Cá nhân</option></select></div>}</div><div className="mb-3"><Label>Diễn giải</Label><input type="text" value={newReceipt.desc} onChange={e => setNewReceipt(prev => ({...prev, desc: e.target.value}))} className="w-full px-3 py-2 border rounded-lg text-sm" /></div><div className="flex justify-end gap-2"><button type="button" onClick={() => setIsAddingReceipt(false)} className="text-xs px-3 py-2 bg-slate-100 rounded-lg text-slate-600 font-bold hover:bg-slate-200">Hủy</button><button type="button" onClick={handleSaveNewReceipt} className="text-xs px-3 py-2 bg-emerald-600 text-white rounded-lg font-bold hover:bg-emerald-700 shadow-sm">Lưu phiếu</button></div></div>
                )}
                <div className="mt-4 pt-3 border-t border-emerald-200/60"><div className="flex justify-between items-center text-sm mb-1"><span className="text-emerald-900 font-medium">Tổng thực thu (Lần 1 + Thêm):</span><span className="text-emerald-700 font-bold">{new Intl.NumberFormat('en-US').format(totalCollected)} VND</span></div>{mode !== 'other' && (<div className="flex justify-between items-center text-sm"><span className="text-slate-500 font-medium">Còn lại phải thu:</span><span className={`font-bold ${remaining > 0 ? 'text-red-500' : 'text-slate-400'}`}>{new Intl.NumberFormat('en-US').format(remaining)} VND</span></div>)}</div>
            </div>
            )}

            </form>
        </div>

        <div className="px-6 py-4 bg-white border-t border-slate-200 rounded-b-2xl flex justify-end space-x-3">
            <button onClick={onClose} className="px-5 py-2.5 rounded-lg text-sm font-bold text-slate-700 bg-white border border-slate-300 hover:bg-slate-50 transition-colors">Hủy bỏ</button>
            <button onClick={handleSubmit} className={`px-5 py-2.5 rounded-lg text-sm font-bold text-white shadow-md hover:shadow-lg transition-all flex items-center transform active:scale-95 duration-100 ${isRedTheme ? 'bg-red-700 hover:bg-red-800' : 'bg-blue-700 hover:bg-blue-800'}`}><Save className="w-4 h-4 mr-2" /> Lưu Thay Đổi</button>
        </div>
      </div>
      <CustomerModal isOpen={!!quickAddTarget} onClose={() => setQuickAddTarget(null)} onSave={handleSaveQuickCustomer} />
    </div>,
    document.body
  );
};
