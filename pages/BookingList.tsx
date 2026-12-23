
import React, { useMemo, useState, useEffect, useRef } from 'react';
import { JobData, BookingSummary, BookingCostDetails, Customer, ShippingLine } from '../types';
import { BookingDetailModal } from '../components/BookingDetailModal';
import { calculateBookingSummary, getPaginationRange } from '../utils';
import { ChevronLeft, ChevronRight, ChevronDown, Filter, MoreVertical, Eye, Edit, Anchor, DollarSign, Banknote, ShoppingBag, Search, AlertCircle, X } from 'lucide-react';
import { MONTHS, YEARS } from '../constants';
import { PaymentVoucherModal } from '../components/PaymentVoucherModal';
import { PurchaseInvoiceModal } from '../components/PurchaseInvoiceModal';
import { JobModal } from '../components/JobModal';
import { useNotification } from '../contexts/NotificationContext';

interface BookingListProps {
  jobs: JobData[];
  onEditJob: (job: JobData | JobData[]) => void;
  initialBookingId?: string | null;
  onClearTargetBooking?: () => void;
  customers: Customer[];
  lines: ShippingLine[];
  onAddCustomer: (c: Customer) => void;
  onAddLine: (l: string) => void;
  customReceipts: any[];
}

export const BookingList: React.FC<BookingListProps> = ({ 
    jobs, onEditJob, initialBookingId, onClearTargetBooking, 
    customers, lines, onAddCustomer, onAddLine, customReceipts
}) => {
  const { alert, confirm } = useNotification();
  const [selectedBooking, setSelectedBooking] = useState<BookingSummary | null>(null);
  const [currentPage, setCurrentPage] = useState(1);
  const [filterMonth, setFilterMonth] = useState('');
  const [filterYear, setFilterYear] = useState(''); // ADDED
  const [filterLine, setFilterLine] = useState('');
  const [filterBooking, setFilterBooking] = useState('');
  const [showMobileFilters, setShowMobileFilters] = useState(false);
  const [showBookingList, setShowBookingList] = useState(false);
  const [isTypingBookingSearch, setIsTypingBookingSearch] = useState(false);
  const bookingDropdownRef = useRef<HTMLDivElement>(null);
  const [activeMenuId, setActiveMenuId] = useState<string | null>(null);
  const [selectedRowId, setSelectedRowId] = useState<string | null>(null); // State for highlighting row

  const activeFilterCount = [filterBooking, filterYear, filterMonth, filterLine].filter(
    (v) => String(v || '').trim() !== ''
  ).length;

  const clearFilters = () => {
    setFilterBooking('');
    setFilterYear('');
    setFilterMonth('');
    setFilterLine('');
    setIsTypingBookingSearch(false);
  };
  
  // Job Modal State
  const [editingJob, setEditingJob] = useState<JobData | null>(null);
  const [isJobModalOpen, setIsJobModalOpen] = useState(false);

  // Payment Voucher State
  const [paymentModalOpen, setPaymentModalOpen] = useState(false);
  const [paymentType, setPaymentType] = useState<'local' | 'deposit' | 'extension' | 'refund'>('local');
  const [targetBookingForPayment, setTargetBookingForPayment] = useState<BookingSummary | null>(null);
  const [paymentModalInitialDocNo, setPaymentModalInitialDocNo] = useState<string | undefined>(undefined);

  // Purchase Invoice State
  const [purchaseModalOpen, setPurchaseModalOpen] = useState(false);
  const [targetBookingForPurchase, setTargetBookingForPurchase] = useState<BookingSummary | null>(null);

  const ITEMS_PER_PAGE = 10;

  useEffect(() => {
    const handleClickOutside = (event: MouseEvent) => {
      if (activeMenuId && !(event.target as Element).closest('.action-menu-container')) {
        setActiveMenuId(null);
      }
      if (bookingDropdownRef.current && !bookingDropdownRef.current.contains(event.target as Node)) {
        setShowBookingList(false);
      }
    };
    document.addEventListener('mousedown', handleClickOutside);
    return () => document.removeEventListener('mousedown', handleClickOutside);
  }, [activeMenuId]);

  useEffect(() => {
    setCurrentPage(1);
  }, [filterMonth, filterYear, filterLine, filterBooking]);

  const allFilteredBookings = useMemo(() => {
    // 1. Filter Jobs First
    let filteredJobs = jobs;
    if (filterYear) filteredJobs = filteredJobs.filter(j => Number(j.year) === Number(filterYear));
    if (filterMonth) filteredJobs = filteredJobs.filter(j => String(j.month) === String(filterMonth));
    if (filterLine) filteredJobs = filteredJobs.filter(j => j.line === filterLine);

    // 2. Extract Booking IDs from filtered jobs
    const bookingIds = Array.from(new Set(filteredJobs.map(j => j.booking).filter((b): b is string => !!b)));
    
    // 3. Calculate Summary using Filtered Jobs List
    // Note: calculateBookingSummary usually takes all jobs to find siblings, but here we want to respect the year.
    // If a booking spans years (unlikely but possible), this filters view to selected year only.
    const summaries = bookingIds.map((id: string) => calculateBookingSummary(filteredJobs, id)).filter((b): b is BookingSummary => !!b);

    return summaries.sort((a, b) => {
      const yearDiff = Number(b.year) - Number(a.year);
      if (yearDiff !== 0) return yearDiff;
      
      const monthDiff = Number(b.month) - Number(a.month);
      if (monthDiff !== 0) return monthDiff;

      const bookingA = String(a.bookingId || '').toLowerCase();
      const bookingB = String(b.bookingId || '').toLowerCase();
      return bookingA.localeCompare(bookingB);
    });
  }, [jobs, filterMonth, filterYear, filterLine]);

  // Bookings in selected Year/Month/Line that have not created a Local Charge payment voucher
  const unpaidLcBookings = useMemo(() => {
    return allFilteredBookings.filter(b => {
      const hasMainLcPayment = b.jobs.some(j => Boolean(j.amisPaymentDocNo && j.amisPaymentDocNo.trim()));
      const hasAddLcPayment = (b.costDetails.additionalLocalCharges || []).some(item => Boolean(item.amisDocNo && item.amisDocNo.trim()));
      return !hasMainLcPayment && !hasAddLcPayment;
    });
  }, [allFilteredBookings]);

  const dropdownUnpaidLcBookings = useMemo(() => {
    if (!isTypingBookingSearch || !filterBooking.trim()) return unpaidLcBookings;
    const q = filterBooking.toLowerCase().trim();
    return unpaidLcBookings.filter(b =>
      String(b.bookingId || '').toLowerCase().includes(q) ||
      String(b.line || '').toLowerCase().includes(q)
    );
  }, [unpaidLcBookings, filterBooking, isTypingBookingSearch]);

  const bookingData = useMemo(() => {
    if (!filterBooking) return allFilteredBookings;
    const searchLower = filterBooking.toLowerCase();
    return allFilteredBookings.filter(s => String(s.bookingId || '').toLowerCase().includes(searchLower));
  }, [allFilteredBookings, filterBooking]);

  const totalPages = Math.ceil(bookingData.length / ITEMS_PER_PAGE);
  const paginatedData = bookingData.slice((currentPage - 1) * ITEMS_PER_PAGE, currentPage * ITEMS_PER_PAGE);
  const paginationRange = getPaginationRange(currentPage, totalPages);

  const totals = useMemo(() => {
    return bookingData.reduce((acc, b) => {
      // Formula: Target = Cost - (Kimberry + CIC + PSC + EMC + Other)
      const target = b.jobs.reduce((sum, j) => {
         const kimberry = (j.cont20 * 250000) + (j.cont40 * 500000);
         const otherFees = (j.feeCic || 0) + (j.feePsc || 0) + (j.feeEmc || 0) + (j.feeOther || 0);
         return sum + (j.cost - kimberry - otherFees);
      }, 0);

      const addNet = (b.costDetails.additionalLocalCharges || []).reduce((s, e) => s + (e.net || 0), 0);
      const actualNet = (b.costDetails.localCharge.net || 0) + addNet;
      const diff = actualNet - target;

      return {
        sell: acc.sell + b.totalSell,
        cost: acc.cost + b.totalCost, // Note: totalCost in summary is basically sum of job.cost
        profit: acc.profit + b.totalProfit,
        cont20: acc.cont20 + b.totalCont20,
        cont40: acc.cont40 + b.totalCont40,
        diff: acc.diff + diff
      };
    }, { sell: 0, cost: 0, profit: 0, cont20: 0, cont40: 0, diff: 0 });
  }, [bookingData]);

  useEffect(() => {
    if (initialBookingId && bookingData.length > 0) {
      const found = bookingData.find(b => b.bookingId === initialBookingId);
      if (found) {
          setSelectedBooking(found);
          setSelectedRowId(initialBookingId); // Highlight
      }
      if (onClearTargetBooking) onClearTargetBooking();
    }
  }, [initialBookingId, bookingData, onClearTargetBooking]);

  const handleOpenBooking = (booking: BookingSummary) => {
      setSelectedBooking(booking);
      setSelectedRowId(booking.bookingId);
  };

  const handleSaveDetails = (updatedDetails: BookingCostDetails, shouldClose: boolean = true) => {
    if (!selectedBooking) return;
    selectedBooking.jobs.forEach(job => {
        const updatedJob = { ...job, bookingCostDetails: updatedDetails };
        onEditJob(updatedJob);
    });
    
    // Update local state to reflect changes even if modal stays open
    setSelectedBooking(prev => prev ? { ...prev, costDetails: updatedDetails } : null);
    
    if (shouldClose) {
       setSelectedBooking(null);
    }
  };

  const handleMenuAction = async (booking: BookingSummary, action: string) => {
    setActiveMenuId(null);
    setPaymentModalInitialDocNo(undefined);
    
    if (action === 'view' || action === 'edit') {
        setSelectedBooking(booking);
        setSelectedRowId(booking.bookingId); // Highlight when viewed/edited
    } 
    else if (action === 'payment-lc') {
        setTargetBookingForPayment(booking);
        setPaymentType('local');
        setPaymentModalOpen(true);
    } 
    else if (action === 'payment-deposit') {
        // Validation: Check if deposits exist
        const hasDeposits = booking.costDetails.deposits && booking.costDetails.deposits.length > 0;
        
        if (!hasDeposits) {
            if (await confirm("Booking này chưa có thông tin Cược (Deposit). Bạn có muốn mở chi tiết Booking để cập nhật không?", "Thông báo")) {
                setSelectedBooking(booking);
                setSelectedRowId(booking.bookingId); // Highlight
            }
            return;
        }

        setTargetBookingForPayment(booking);
        setPaymentType('deposit');
        setPaymentModalOpen(true);
    } 
    else if (action === 'payment-ext') {
        // Validation: Check if extension costs exist
        const extensionCosts = booking.costDetails.extensionCosts || [];
        
        if (extensionCosts.length === 0) {
            if (await confirm("Booking này chưa có thông tin Gia Hạn. Bạn có muốn mở chi tiết Booking để thêm không?", "Thông báo")) {
                setSelectedBooking(booking);
                setSelectedRowId(booking.bookingId); // Highlight
            }
            return;
        }

        setTargetBookingForPayment(booking);
        setPaymentType('extension');
        setPaymentModalOpen(true);
    } 
    else if (action === 'payment-refund') {
        setTargetBookingForPayment(booking);
        setPaymentType('refund');
        setPaymentModalOpen(true);
    }
    else if (action === 'purchase') {
        setTargetBookingForPurchase(booking);
        setPurchaseModalOpen(true);
    }
  };
  
  const handleSavePayment = (data: any) => {
      // Save data back to jobs in the booking
      if (targetBookingForPayment) {
          targetBookingForPayment.jobs.forEach(job => {
              const updatedJob = { ...job };
              
              if (paymentType === 'local') {
                  if (data.selectedLocalChargeIds) {
                      // 1. Update Main Local Charge
                      if (data.selectedLocalChargeIds.includes('MAIN_LC')) {
                          updatedJob.amisPaymentDocNo = data.docNo;
                          updatedJob.amisPaymentDesc = data.paymentContent;
                          updatedJob.amisPaymentDate = data.date;
                      } else if (data.originalDocNo && updatedJob.amisPaymentDocNo === data.originalDocNo) {
                          // Deselected Main
                          updatedJob.amisPaymentDocNo = '';
                          updatedJob.amisPaymentDesc = '';
                          updatedJob.amisPaymentDate = '';
                      }

                      // 2. Update Additional Local Charges
                      if (updatedJob.bookingCostDetails && updatedJob.bookingCostDetails.additionalLocalCharges) {
                          updatedJob.bookingCostDetails.additionalLocalCharges = updatedJob.bookingCostDetails.additionalLocalCharges.map(item => {
                              if (data.selectedLocalChargeIds.includes(item.id)) {
                                  return { ...item, amisDocNo: data.docNo, amisDesc: data.paymentContent, amisDate: data.date };
                              } else if (data.originalDocNo && item.amisDocNo === data.originalDocNo) {
                                  return { ...item, amisDocNo: undefined, amisDesc: undefined, amisDate: undefined };
                              }
                              return item;
                          });
                      }
                  } else {
                      // Fallback
                      updatedJob.amisPaymentDocNo = data.docNo;
                      updatedJob.amisPaymentDesc = data.paymentContent;
                      updatedJob.amisPaymentDate = data.date;
                  }
              } else if (paymentType === 'deposit') {
                  updatedJob.amisDepositOutDocNo = data.docNo;
                  updatedJob.amisDepositOutDesc = data.paymentContent;
                  updatedJob.amisDepositOutDate = data.date;
              } else if (paymentType === 'refund') {
                  // Booking's Thu Hoàn Cược (Receipt from carrier / vendor)
                  updatedJob.amisBookingDepositRefundDocNo = data.docNo;
                  updatedJob.amisBookingDepositRefundDesc = data.paymentContent;
                  updatedJob.amisBookingDepositRefundDate = data.date;
                  updatedJob.amisBookingDepositRefundAmount = data.amount;
                  updatedJob.amisBookingDepositRefundAccount = data.account;
                  
                  // Clear any mistaken legacy setting of this NTTK receipt in Job's Chi Hoàn fields
                  if (updatedJob.amisDepositRefundDocNo === data.docNo || (updatedJob.amisDepositRefundDocNo && updatedJob.amisDepositRefundDocNo.startsWith('NTTK'))) {
                      updatedJob.amisDepositRefundDocNo = '';
                      updatedJob.amisDepositRefundDesc = '';
                      updatedJob.amisDepositRefundDate = '';
                      updatedJob.amisDepositRefundAmount = 0;
                  }

                  // Update dateIn on bookingCostDetails.deposits
                  if (updatedJob.bookingCostDetails && updatedJob.bookingCostDetails.deposits) {
                      updatedJob.bookingCostDetails.deposits = updatedJob.bookingCostDetails.deposits.map(d => ({
                          ...d,
                          dateIn: d.dateIn || data.date
                      }));
                  }
              } else if (paymentType === 'extension') {
                  // For extensions, we primarily use the detailed structure in bookingCostDetails.
                  // We can update the legacy Job fields as a "last used" reference, but core logic is in details.
                  updatedJob.amisExtensionPaymentDocNo = data.docNo;
                  updatedJob.amisExtensionPaymentDesc = data.paymentContent;
                  updatedJob.amisExtensionPaymentDate = data.date;
                  
                  // Update specific extension lines based on selection array
                  if (updatedJob.bookingCostDetails && updatedJob.bookingCostDetails.extensionCosts) {
                      const currentDocNo = data.docNo; // The DocNo being created/edited
                      
                      updatedJob.bookingCostDetails.extensionCosts = updatedJob.bookingCostDetails.extensionCosts.map(ext => {
                          // Case 1: This specific extension ID was selected in the modal
                          if (data.selectedExtensionIds && data.selectedExtensionIds.includes(ext.id)) {
                              return {
                                  ...ext,
                                  amisDocNo: currentDocNo,
                                  amisDesc: data.paymentContent,
                                  amisDate: data.date
                              };
                          } 
                          // Case 2: This extension was NOT selected, but it was previously assigned to this specific DocNo.
                          // It means the user deselected it. We must clear it.
                          // IMPORTANT: We only clear if `amisDocNo` matched what we started editing (or creating).
                          // Since we usually create new or edit specific, if we are in "Create New" mode, originalDocNo is undefined.
                          // If we are in "Edit" mode, originalDocNo matches the voucher we opened.
                          else if (data.originalDocNo && ext.amisDocNo === data.originalDocNo) {
                              return {
                                  ...ext,
                                  amisDocNo: '',
                                  amisDesc: '',
                                  amisDate: ''
                              };
                          }
                          // Case 3: Other items (locked or unrelated) -> Keep as is
                          return ext;
                      });
                  }
              }
              onEditJob(updatedJob);
          });
          alert("Đã lưu thông tin phiếu chi thành công!", "Thành công");
      }
  };

  const handleSavePurchase = (data: any) => {
      console.log("Saved Purchase Invoice Data:", data);
      alert("Đã lưu thông tin phiếu mua hàng (Dữ liệu tạm thời).", "Thành công");
  };

  // --- JOB MODAL HANDLERS ---
  const handleViewJob = (jobId: string) => {
      const job = jobs.find(j => j.id === jobId);
      if (job) {
          // Deep copy to avoid reference issues
          setEditingJob(JSON.parse(JSON.stringify(job)));
          setIsJobModalOpen(true);
      }
  };

  const handleSaveJob = (updatedJob: JobData, newCustomer?: Customer) => {
      if (newCustomer) onAddCustomer(newCustomer);
      
      // 1. Update Global State
      onEditJob(updatedJob);
      
      // 2. Update Local Booking View if open to reflect changes immediately
      if (selectedBooking) {
          setSelectedBooking(prev => {
              if (!prev) return null;
              
              const updatedJobs = prev.jobs.map(j => j.id === updatedJob.id ? updatedJob : j);
              
              // Recalculate totals for the modal view
              return {
                  ...prev,
                  jobs: updatedJobs,
                  totalSell: updatedJobs.reduce((s, j) => s + j.sell, 0),
                  totalCost: updatedJobs.reduce((s, j) => s + j.cost, 0),
                  totalProfit: updatedJobs.reduce((s, j) => s + j.profit, 0),
                  totalCont20: updatedJobs.reduce((s, j) => s + j.cont20, 0),
                  totalCont40: updatedJobs.reduce((s, j) => s + j.cont40, 0),
              };
          });
      }
      
      setIsJobModalOpen(false);
  };

  const handleBatchUpdateJobs = (updatedJobs: JobData[]) => {
      if (!updatedJobs || updatedJobs.length === 0) return;

      // 1. Update Global State & Trigger Server Persistence
      onEditJob(updatedJobs);

      // 2. Immediately reflect updated Job Cost & Profit in open BookingDetailModal
      const updatedMap = new Map(updatedJobs.map(j => [j.id, j]));
      setSelectedBooking(prev => {
          if (!prev) return null;
          const nextJobs = prev.jobs.map(j => updatedMap.get(j.id) || j);
          return {
              ...prev,
              jobs: nextJobs,
              totalSell: nextJobs.reduce((s, j) => s + j.sell, 0),
              totalCost: nextJobs.reduce((s, j) => s + j.cost, 0),
              totalProfit: nextJobs.reduce((s, j) => s + j.profit, 0),
              totalCont20: nextJobs.reduce((s, j) => s + j.cont20, 0),
              totalCont40: nextJobs.reduce((s, j) => s + j.cont40, 0),
          };
      });
  };

  const formatCurrency = (val: number) => 
    new Intl.NumberFormat('vi-VN', { style: 'currency', currency: 'VND', maximumFractionDigits: 0 }).format(val);

  return (
    <div className="w-full h-full pb-10">
      <div className="flex flex-col md:flex-row justify-between items-stretch md:items-end gap-3 md:gap-4 mb-4 md:mb-6 px-2">
        <div className="flex items-center justify-between gap-2">
          <div className="min-w-0">
            <h1 className="text-xl md:text-2xl font-bold text-slate-800 truncate">Quản lý Booking</h1>
            <p className="hidden md:block text-sm text-slate-500 mt-1">Danh sách tổng hợp Booking và chi tiết hóa đơn chi phí</p>
          </div>

          {/* Mobile Filter Toggle Icon */}
          <button
            type="button"
            onClick={() => setShowMobileFilters(prev => !prev)}
            title="Bộ lọc Booking"
            aria-label="Mở bộ lọc Booking"
            className={`relative md:hidden p-2.5 rounded-lg border shadow-sm transition-colors shrink-0 ${
              showMobileFilters || activeFilterCount > 0
                ? 'bg-teal-50 border-teal-300 text-teal-700'
                : 'bg-white border-slate-200 text-slate-700 hover:bg-slate-50'
            }`}
          >
            <Filter className="w-4 h-4" />
            {activeFilterCount > 0 && (
              <span className="absolute -top-1.5 -right-1.5 min-w-[18px] h-[18px] px-1 rounded-full bg-teal-600 text-white text-[10px] font-bold flex items-center justify-center">
                {activeFilterCount}
              </span>
            )}
          </button>
        </div>

        <div
          className={`${
            showMobileFilters ? 'flex' : 'hidden'
          } md:flex flex-col md:flex-row md:items-center gap-3 md:space-x-0 bg-white md:bg-transparent p-4 md:p-0 rounded-xl md:rounded-none border border-slate-200 md:border-none shadow-sm md:shadow-none`}
        >
           {/* Mobile Filter Panel Header */}
           <div className="flex items-center justify-between md:hidden pb-1 border-b border-slate-100">
             <span className="text-xs font-bold uppercase tracking-wide text-slate-600 flex items-center gap-1.5">
               <Filter className="w-3.5 h-3.5 text-teal-600" /> Bộ lọc Booking
             </span>
             <div className="flex items-center gap-2">
               {activeFilterCount > 0 && (
                 <button
                   type="button"
                   onClick={clearFilters}
                   className="text-xs text-red-500 hover:text-red-700 font-medium"
                 >
                   Xóa lọc
                 </button>
               )}
               <button
                 type="button"
                 onClick={() => setShowMobileFilters(false)}
                 className="p-1 rounded text-slate-400 hover:text-slate-600 hover:bg-slate-100"
                 aria-label="Đóng bộ lọc"
               >
                 <X className="w-4 h-4" />
               </button>
             </div>
           </div>

           <div ref={bookingDropdownRef} className="relative w-full md:w-auto">
               <div className="glass-panel px-3 py-2 flex items-center space-x-2 rounded-lg text-slate-700 border border-slate-200 md:border-transparent">
                   <Search className="w-4 h-4 text-slate-500 shrink-0" />
                   <input 
                      type="text"
                      placeholder="Tìm Booking..."
                      value={filterBooking}
                      onChange={(e) => {
                        setFilterBooking(e.target.value);
                        setIsTypingBookingSearch(true);
                      }}
                      className="bg-transparent border-none text-sm font-medium focus:ring-0 outline-none flex-1 md:flex-none w-full md:w-44 placeholder-slate-400 text-slate-700"
                   />
                   {filterBooking && (
                     <button
                       type="button"
                       onClick={() => {
                         setFilterBooking('');
                         setIsTypingBookingSearch(false);
                       }}
                       className="text-slate-400 hover:text-slate-600 p-0.5 rounded transition-colors"
                       title="Xóa tìm kiếm"
                     >
                       <X className="w-3.5 h-3.5" />
                     </button>
                   )}
                   <button
                     type="button"
                     onClick={() => {
                       setIsTypingBookingSearch(false);
                       setShowBookingList(prev => !prev);
                     }}
                     className={`flex items-center gap-1 text-slate-500 hover:text-teal-700 p-0.5 rounded transition-colors shrink-0 ${showBookingList ? 'text-teal-700' : ''}`}
                     title={`Danh sách Booking chưa tạo phiếu chi Local Charge (${unpaidLcBookings.length})`}
                   >
                     <span className={`text-[10px] font-bold px-1.5 py-0.5 rounded-md ${unpaidLcBookings.length > 0 ? 'bg-red-100 text-red-600' : 'bg-slate-100 text-slate-400'}`}>
                       {unpaidLcBookings.length}
                     </span>
                     <ChevronDown className={`w-4 h-4 transition-transform duration-150 ${showBookingList ? 'rotate-180' : ''}`} />
                   </button>
               </div>

               {showBookingList && (
                 <div className="absolute top-full left-0 mt-1.5 w-full md:w-80 bg-white rounded-xl shadow-xl border border-slate-200 z-[70] overflow-hidden animate-in fade-in zoom-in-95 duration-100">
                   <div className="px-3 py-2 bg-slate-50 border-b border-slate-100 flex items-center justify-between">
                     <span className="text-[11px] font-bold text-slate-600 uppercase tracking-wide">
                       Chưa tạo phiếu chi LC
                     </span>
                     <span className="text-[11px] font-bold text-red-600">
                       {dropdownUnpaidLcBookings.length} booking
                     </span>
                   </div>
                   <div className="max-h-64 overflow-y-auto divide-y divide-slate-100">
                     {dropdownUnpaidLcBookings.length > 0 ? (
                       dropdownUnpaidLcBookings.map((b) => (
                         <button
                           key={`${b.bookingId}-${b.year}-${b.month}`}
                           type="button"
                           onClick={() => {
                             setFilterBooking(b.bookingId);
                             setIsTypingBookingSearch(false);
                             setShowBookingList(false);
                           }}
                           className={`w-full text-left px-3 py-2.5 hover:bg-teal-50 transition-colors flex items-center justify-between gap-2 text-xs ${filterBooking === b.bookingId ? 'bg-teal-50/70' : ''}`}
                         >
                           <div className="flex flex-col min-w-0">
                             <span className="font-bold text-blue-700 truncate">{b.bookingId}</span>
                             <span className="text-[11px] text-slate-500 truncate">
                               T{b.month}/{b.year}{b.line ? ` • ${b.line}` : ''} • {b.jobCount} Job
                             </span>
                           </div>
                           <span className="text-[11px] font-semibold text-red-600 shrink-0">
                             {formatCurrency(b.totalCost)}
                           </span>
                         </button>
                       ))
                     ) : (
                       <div className="px-4 py-6 text-center text-xs text-slate-400 italic">
                         Không có booking nào chưa tạo phiếu chi Local Charge
                       </div>
                     )}
                   </div>
                 </div>
               )}
           </div>

           <div className="glass-panel px-3 md:px-4 py-2 grid grid-cols-3 md:flex md:items-center gap-2 md:space-x-2 rounded-lg text-slate-700 border border-slate-200 md:border-transparent">
               <Filter className="hidden md:block w-4 h-4 text-slate-500" />
               <select
                  value={filterYear}
                  onChange={(e) => setFilterYear(e.target.value)}
                  className="bg-slate-50 md:bg-transparent border border-slate-200 md:border-none rounded md:rounded-none px-2 py-1.5 md:p-0 text-sm font-bold focus:ring-0 outline-none cursor-pointer w-full md:w-auto md:min-w-[70px] text-blue-700"
               >
                 <option value="">Tất cả năm</option>
                 {YEARS.map(y => <option key={y} value={y}>{y}</option>)}
               </select>
               <select
                  value={filterMonth}
                  onChange={(e) => setFilterMonth(e.target.value)}
                  className="bg-slate-50 md:bg-transparent border border-slate-200 md:border-none rounded md:rounded-none px-2 py-1.5 md:p-0 text-sm font-medium focus:ring-0 outline-none cursor-pointer w-full md:w-auto md:min-w-[120px] text-slate-700"
               >
                 <option value="">Tất cả tháng</option>
                 {MONTHS.map(m => <option key={m.value} value={m.value}>{m.label}</option>)}
               </select>
               <select
                  value={filterLine}
                  onChange={(e) => setFilterLine(e.target.value)}
                  className="bg-slate-50 md:bg-transparent border border-slate-200 md:border-none rounded md:rounded-none px-2 py-1.5 md:p-0 text-sm font-medium focus:ring-0 outline-none cursor-pointer w-full md:w-auto md:min-w-[100px] text-slate-700"
               >
                 <option value="">Tất cả Line</option>
                 {lines.map(l => <option key={l.id} value={l.code}>{l.code}</option>)}
               </select>
           </div>
        </div>
      </div>

      <div className="glass-panel rounded-2xl overflow-hidden mx-2 shadow-sm">
        <div className="overflow-x-auto pb-32">
          <table className="w-full text-sm text-left">
            <thead className="bg-white/40 text-slate-600 border-b border-white/40">
              <tr>
                <th className="px-3 md:px-6 py-3 md:py-4 font-bold uppercase text-[10px] tracking-wider whitespace-nowrap">Tháng/Năm</th>
                <th className="px-3 md:px-6 py-3 md:py-4 font-bold uppercase text-[10px] tracking-wider">Booking</th>
                <th className="hidden md:table-cell px-6 py-4 font-bold uppercase text-[10px] tracking-wider">Line</th>
                <th className="hidden md:table-cell px-6 py-4 font-bold uppercase text-[10px] tracking-wider text-center">Số Job</th>
                <th className="hidden md:table-cell px-6 py-4 font-bold uppercase text-[10px] tracking-wider text-right">Tổng Thu</th>
                <th className="hidden md:table-cell px-6 py-4 font-bold uppercase text-[10px] tracking-wider text-right">Tổng Chi</th>
                <th className="hidden md:table-cell px-6 py-4 font-bold uppercase text-[10px] tracking-wider text-right">Chênh lệch</th>
                <th className="hidden md:table-cell px-6 py-4 font-bold uppercase text-[10px] tracking-wider text-right">Profit</th>
                <th className="hidden md:table-cell px-6 py-4 font-bold uppercase text-[10px] tracking-wider text-center">Cont</th>
                <th className="hidden md:table-cell px-2 py-4 w-12"></th>
                <th className="px-2 md:px-6 py-3 md:py-4 font-bold uppercase text-[10px] tracking-wider text-center w-14 md:w-16">Chức năng</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-white/40">
              {paginatedData.map((booking) => {
                const target = booking.jobs.reduce((sum, j) => {
                   const kimberry = (j.cont20 * 250000) + (j.cont40 * 500000);
                   const otherFees = (j.feeCic || 0) + (j.feePsc || 0) + (j.feeEmc || 0) + (j.feeOther || 0);
                   return sum + (j.cost - kimberry - otherFees);
                }, 0);

                const addNet = (booking.costDetails.additionalLocalCharges || []).reduce((s, e) => s + (e.net || 0), 0);
                const actualNet = (booking.costDetails.localCharge.net || 0) + addNet;
                const diff = actualNet - target;
                
                const lc = booking.costDetails.localCharge;
                const missingLcFile = (lc.hasInvoice !== false) && !lc.fileUrl;
                
                const missingAddLcFile = (booking.costDetails.additionalLocalCharges || []).some(
                    item => (item.hasInvoice !== false) && !item.fileUrl
                );

                const missingExtFile = (booking.costDetails.extensionCosts || []).some(
                    item => !item.fileUrl
                );

                const hasMissingFile = missingLcFile || missingAddLcFile || missingExtFile;

                const hasBookingExt = booking.costDetails.extensionCosts && booking.costDetails.extensionCosts.length > 0;
                const hasJobExt = booking.jobs.some(j => j.extensions && j.extensions.length > 0);
                const hasExtension = hasBookingExt || hasJobExt;
                const allExtLocked = hasExtension && 
                    (!hasBookingExt || booking.costDetails.extensionCosts!.every(e => e.locked)) && 
                    (!hasJobExt || booking.jobs.every(j => !j.extensions || j.extensions.every(e => e.locked)));

                return (
                  <tr 
                    key={booking.bookingId} 
                    className={`transition-colors group ${selectedRowId === booking.bookingId ? 'bg-yellow-50 hover:bg-yellow-100' : 'hover:bg-white/40'}`}
                  >
                    <td className="px-3 md:px-6 py-3 md:py-4 font-medium text-slate-500 cursor-pointer whitespace-nowrap" onClick={() => handleOpenBooking(booking)}>T{booking.month}/{booking.year}</td>
                    <td className="px-3 md:px-6 py-3 md:py-4 text-blue-700 font-bold cursor-pointer hover:underline" onClick={() => handleOpenBooking(booking)}>
                        <div className="flex items-center">
                            {hasExtension && (
                                <span className={`inline-block w-2 h-2 mr-2 rounded-full shadow-sm flex-shrink-0 ${allExtLocked ? 'bg-green-500' : 'bg-orange-500'}`} title={allExtLocked ? "Gia hạn đã khóa" : "Có gia hạn"}></span>
                            )}
                            <span className="break-all md:truncate">{booking.bookingId}</span>
                        </div>
                    </td>
                    <td className="hidden md:table-cell px-6 py-4 text-slate-600">{booking.line}</td>
                    <td className="hidden md:table-cell px-6 py-4 text-center"><span className="bg-slate-100/80 text-slate-600 px-2 py-1 rounded-md text-[10px] font-bold border border-slate-200/50">{booking.jobCount}</span></td>
                    <td className="hidden md:table-cell px-6 py-4 text-right text-slate-600">{formatCurrency(booking.totalSell)}</td>
                    <td className="hidden md:table-cell px-6 py-4 text-right font-medium text-red-600">{formatCurrency(booking.totalCost)}</td>
                    <td className={`hidden md:table-cell px-6 py-4 text-right font-bold ${diff !== 0 ? 'text-orange-600' : 'text-slate-300'}`}>{formatCurrency(diff)}</td>
                    <td className={`hidden md:table-cell px-6 py-4 text-right font-bold ${booking.totalProfit >= 0 ? 'text-emerald-600' : 'text-red-500'}`}>{formatCurrency(booking.totalProfit)}</td>
                    <td className="hidden md:table-cell px-6 py-4 text-center text-slate-500">
                       <div className="flex flex-col text-[10px] items-center gap-1">
                          {booking.totalCont20 > 0 && <span className="px-1.5 py-0.5 bg-blue-100/50 text-blue-700 rounded border border-blue-200/50">{booking.totalCont20} x 20'</span>}
                          {booking.totalCont40 > 0 && <span className="px-1.5 py-0.5 bg-purple-100/50 text-purple-700 rounded border border-purple-200/50">{booking.totalCont40} x 40'</span>}
                          {booking.totalCont20 === 0 && booking.totalCont40 === 0 && <span>-</span>}
                       </div>
                    </td>
                    <td className="hidden md:table-cell px-2 py-4 text-center">
                        {hasMissingFile && (
                            <div title="Thiếu file đính kèm Hóa đơn (Local Charge / Gia hạn)" className="flex justify-center">
                                <AlertCircle className="w-4 h-4 text-purple-600" />
                            </div>
                        )}
                    </td>
                    <td className="px-2 md:px-6 py-3 md:py-4 text-center relative action-menu-container">
                       <button onClick={(e) => { e.stopPropagation(); setActiveMenuId(activeMenuId === booking.bookingId ? null : booking.bookingId); }} className={`p-1.5 rounded-full hover:bg-white/50 transition-all ${activeMenuId === booking.bookingId ? 'bg-white shadow-md text-teal-600' : 'text-slate-400 hover:text-slate-600'}`}>
                         <MoreVertical className="w-4 h-4" />
                       </button>
                       {activeMenuId === booking.bookingId && (
                         <div className="absolute right-8 top-0 mt-0 w-60 glass-panel bg-white/95 rounded-xl shadow-xl border border-white/20 z-[60] py-1 text-left animate-in fade-in zoom-in-95 duration-100">
                           <div className="px-3 py-2 border-b border-slate-100 text-[10px] font-bold text-slate-400 uppercase tracking-wider">Thao tác Booking</div>
                           <button onClick={() => handleMenuAction(booking, 'view')} className="w-full text-left px-4 py-2.5 text-xs text-slate-700 hover:bg-teal-50 flex items-center transition-colors"><Eye className="w-4 h-4 mr-2.5 text-teal-500" /> Xem chi tiết</button>
                           <button onClick={() => handleMenuAction(booking, 'edit')} className="w-full text-left px-4 py-2.5 text-slate-700 hover:bg-blue-50 flex items-center transition-colors"><Edit className="w-4 h-4 mr-2.5 text-blue-500" /> Chỉnh sửa</button>
                           <div className="border-t border-slate-100 my-1"></div>
                           <button onClick={() => handleMenuAction(booking, 'payment-lc')} className="w-full text-left px-4 py-2.5 text-xs text-red-600 hover:bg-red-50 flex items-center transition-colors font-medium"><Banknote className="w-4 h-4 mr-2.5" /> Phiếu chi Local Charge</button>
                           <button onClick={() => handleMenuAction(booking, 'payment-deposit')} className="w-full text-left px-4 py-2.5 text-xs text-indigo-600 hover:bg-indigo-50 flex items-center transition-colors font-medium"><Anchor className="w-4 h-4 mr-2.5" /> Chi Cược (Deposit)</button>
                           <button onClick={() => handleMenuAction(booking, 'payment-ext')} className="w-full text-left px-4 py-2.5 text-xs text-orange-600 hover:bg-orange-50 flex items-center transition-colors font-medium"><DollarSign className="w-4 h-4 mr-2.5" /> Chi Gia Hạn</button>
                           <button onClick={() => handleMenuAction(booking, 'payment-refund')} className="w-full text-left px-4 py-2.5 text-xs text-emerald-600 hover:bg-emerald-50 flex items-center transition-colors font-medium"><Banknote className="w-4 h-4 mr-2.5" /> Thu Hoàn (Deposit)</button>
                           <button onClick={() => handleMenuAction(booking, 'purchase')} className="w-full text-left px-4 py-2.5 text-xs text-teal-600 hover:bg-teal-50 flex items-center transition-colors font-medium rounded-b-xl"><ShoppingBag className="w-4 h-4 mr-2.5" /> Phiếu mua hàng</button>
                         </div>
                       )}
                    </td>
                  </tr>
                );
              })}
            </tbody>
            {bookingData.length > 0 && (
              <tfoot className="hidden md:table-footer-group bg-white/30 border-t border-white/40 font-bold text-slate-800 text-xs uppercase">
                <tr>
                  <td colSpan={4} className="px-6 py-4 text-right">Tổng cộng (Tất cả):</td>
                  <td className="px-6 py-4 text-right text-blue-600">{formatCurrency(totals.sell)}</td>
                  <td className="px-6 py-4 text-right text-red-600">{formatCurrency(totals.cost)}</td>
                  <td className={`px-6 py-4 text-right ${totals.diff !== 0 ? 'text-orange-600' : 'text-slate-400'}`}>{formatCurrency(totals.diff)}</td>
                  <td className={`px-6 py-4 text-right ${totals.profit >= 0 ? 'text-emerald-600' : 'text-red-600'}`}>{formatCurrency(totals.profit)}</td>
                  <td colSpan={3}></td>
                </tr>
              </tfoot>
            )}
          </table>
        </div>
         {totalPages > 1 && (
          <div className="px-3 md:px-6 py-3 md:py-4 border-t border-white/40 bg-white/30 flex flex-col sm:flex-row gap-2 sm:gap-0 justify-between items-center text-xs text-slate-600">
            <div>Trang {currentPage} / {totalPages} (Tổng {bookingData.length} bookings)</div>
            <div className="flex space-x-1.5">
              <button onClick={() => setCurrentPage(p => Math.max(1, p - 1))} disabled={currentPage === 1} className="p-1.5 rounded-lg border border-white/60 hover:bg-white/60 disabled:opacity-50 transition-colors"><ChevronLeft className="w-4 h-4" /></button>
              {paginationRange.map((page, idx) => (
                 page === '...' ? <span key={`dots-${idx}`} className="px-2 py-1.5">...</span> : 
                 <button key={page} onClick={() => setCurrentPage(page as number)} className={`px-3 py-1.5 rounded-lg border border-white/60 font-medium transition-colors ${currentPage === page ? 'bg-teal-600 text-white border-teal-600 shadow-md' : 'bg-white/40 hover:bg-white/80 text-slate-700'}`}>{page}</button>
              ))}
              <button onClick={() => setCurrentPage(p => Math.min(totalPages, p + 1))} disabled={currentPage === totalPages} className="p-1.5 rounded-lg border border-white/60 hover:bg-white/60 disabled:opacity-50 transition-colors"><ChevronRight className="w-4 h-4" /></button>
            </div>
          </div>
        )}
      </div>

      {selectedBooking && (
        <BookingDetailModal 
            booking={selectedBooking} 
            onClose={() => setSelectedBooking(null)} 
            onSave={handleSaveDetails} 
            onViewJob={handleViewJob} 
            onBatchUpdateJobs={handleBatchUpdateJobs}
            onViewPayment={(docNo, type) => {
                setTargetBookingForPayment(selectedBooking);
                setPaymentType(type as any);
                setPaymentModalInitialDocNo(docNo);
                setPaymentModalOpen(true);
            }}
        />
      )}

      {/* Payment Voucher Modal */}
      {paymentModalOpen && targetBookingForPayment && (
          <PaymentVoucherModal 
             isOpen={paymentModalOpen}
             onClose={() => setPaymentModalOpen(false)}
             booking={targetBookingForPayment}
             type={paymentType}
             onSave={handleSavePayment}
             allJobs={jobs}
             initialDocNo={paymentModalInitialDocNo}
             extraDocNos={customReceipts.map(r => r.docNo).filter(Boolean)}
          />
      )}

      {/* Purchase Invoice Modal */}
      {purchaseModalOpen && targetBookingForPurchase && (
          <PurchaseInvoiceModal 
             isOpen={purchaseModalOpen}
             onClose={() => setPurchaseModalOpen(false)}
             booking={targetBookingForPurchase}
             onSave={handleSavePurchase}
             lines={lines}
          />
      )}

      {/* Job Modal for Editing/Viewing via BookingDetail */}
      {isJobModalOpen && (
        <JobModal
            isOpen={isJobModalOpen}
            onClose={() => setIsJobModalOpen(false)}
            onSave={handleSaveJob}
            initialData={editingJob}
            customers={customers}
            lines={lines}
            onAddLine={onAddLine}
            onViewBookingDetails={() => {}} // No need to re-open booking from here
            existingJobs={jobs}
            onAddCustomer={onAddCustomer} // Added
        />
      )}
    </div>
  );
};
