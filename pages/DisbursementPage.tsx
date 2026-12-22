import React, { useState, useMemo, useEffect } from 'react';
import {
  Plus,
  Pencil,
  Trash2,
  Search,
  ChevronLeft,
  ChevronRight,
  X,
  Check,
  RotateCcw,
  Landmark
} from 'lucide-react';
import { DisbursementRecord, DisbursementStatus, PaymentRequest } from '../types';
import { formatDateVN, getPaginationRange } from '../utils';
import { useNotification } from '../contexts/NotificationContext';

interface DisbursementPageProps {
  disbursements: DisbursementRecord[];
  onUpdateDisbursements: (items: DisbursementRecord[]) => void;
  paymentRequests?: PaymentRequest[];
}

const ITEMS_PER_PAGE = 10;
const DEFAULT_INTEREST_RATE = 9.0;
const INTEREST_PAYMENT_DAY = 25; // Kỳ trả lãi ngân hàng ngày 25 hàng tháng

interface InterestPeriod {
  from: string; // YYYY-MM-DD
  to: string; // YYYY-MM-DD (Ngày trả lãi kỳ này)
  days: number;
  interest: number;
}

interface InterestScheduleResult {
  periods: InterestPeriod[];
  currentPeriod: InterestPeriod | null;
  totalDays: number;
  totalInterest: number;
}

const STATUS_OPTIONS: { value: DisbursementStatus; label: string }[] = [
  { value: 'pending', label: 'Chưa chuyển' },
  { value: 'returned', label: 'Đã chuyển lại TK Thấu chi' }
];

const getTodayISO = (): string => {
  const now = new Date();
  const y = now.getFullYear();
  const m = String(now.getMonth() + 1).padStart(2, '0');
  const d = String(now.getDate()).padStart(2, '0');
  return `${y}-${m}-${d}`;
};

const formatCurrency = (val: number): string => {
  return new Intl.NumberFormat('vi-VN').format(Math.round(val || 0));
};

const formatInputAmount = (val: string): string => {
  const digits = val.replace(/\D/g, '');
  if (!digits) return '';
  return new Intl.NumberFormat('vi-VN').format(Number(digits));
};

const parseInputAmount = (val: string): number => {
  const digits = val.replace(/\D/g, '');
  return digits ? Number(digits) : 0;
};

const parseRate = (val: string): number => {
  const normalized = val.replace(',', '.').replace(/[^0-9.]/g, '');
  const num = parseFloat(normalized);
  return Number.isFinite(num) && num >= 0 ? num : 0;
};

const parseISOParts = (iso?: string): [number, number, number] | null => {
  if (!iso) return null;
  const [y, m, d] = String(iso).split('-').map(Number);
  if (!y || !m || !d) return null;
  return [y, m, d];
};

const diffDaysUTC = (fromISO: string, toISO: string): number => {
  const s = parseISOParts(fromISO);
  const e = parseISOParts(toISO);
  if (!s || !e) return 0;
  const ms = Date.UTC(e[0], e[1] - 1, e[2]) - Date.UTC(s[0], s[1] - 1, s[2]);
  return Math.max(0, Math.round(ms / 86400000));
};

const getNextPaymentDateISO = (fromISO: string): string => {
  const parts = parseISOParts(fromISO);
  if (!parts) return fromISO;
  let [y, m, d] = parts;
  if (d >= INTEREST_PAYMENT_DAY) {
    if (m === 12) {
      y += 1;
      m = 1;
    } else {
      m += 1;
    }
  }
  return `${y}-${String(m).padStart(2, '0')}-${String(INTEREST_PAYMENT_DAY).padStart(2, '0')}`;
};

const calculateInterestByDays = (
  amount: number,
  annualRate: number,
  days: number
): number => {
  if (!amount || amount <= 0 || !annualRate || annualRate <= 0 || days <= 0) return 0;
  return Math.round((amount * (annualRate / 100) * days) / 365);
};

const calculateDailyInterest = (amount: number, annualRate: number): number => {
  if (!amount || amount <= 0 || !annualRate || annualRate <= 0) return 0;
  return Math.round((amount * (annualRate / 100)) / 365);
};

// Tính lịch trả lãi hàng tháng theo chuẩn ngân hàng: chốt ngày 25 hàng tháng, cơ sở 365 ngày/năm
// Công thức từng kỳ: Số tiền × Lãi suất (%/năm) × Số ngày thực tế kỳ / 365
const buildInterestSchedule = (
  startDate: string | undefined,
  endDate: string | undefined,
  amount: number,
  annualRate: number,
  todayISO: string
): InterestScheduleResult => {
  if (!parseISOParts(startDate)) {
    return { periods: [], currentPeriod: null, totalDays: 0, totalInterest: 0 };
  }

  const start = String(startDate);
  const cleanEnd = endDate && parseISOParts(endDate) ? String(endDate) : '';
  const periods: InterestPeriod[] = [];

  if (cleanEnd) {
    if (cleanEnd <= start) {
      const zeroPeriod: InterestPeriod = { from: start, to: cleanEnd, days: 0, interest: 0 };
      return { periods: [zeroPeriod], currentPeriod: zeroPeriod, totalDays: 0, totalInterest: 0 };
    }

    let cursor = start;
    let guard = 0;
    while (cursor < cleanEnd && guard < 240) {
      guard += 1;
      const nextDue = getNextPaymentDateISO(cursor);
      const periodEnd = nextDue < cleanEnd ? nextDue : cleanEnd;
      const days = diffDaysUTC(cursor, periodEnd);
      const interest = calculateInterestByDays(amount, annualRate, days);
      periods.push({ from: cursor, to: periodEnd, days, interest });
      if (periodEnd <= cursor) break;
      cursor = periodEnd;
    }

    const currentPeriod =
      periods.find((p) => p.to >= todayISO) || periods[periods.length - 1] || null;
    const totalDays = periods.reduce((sum, p) => sum + p.days, 0);
    const totalInterest = periods.reduce((sum, p) => sum + p.interest, 0);
    return { periods, currentPeriod, totalDays, totalInterest };
  }

  // Không nhập ngày kết thúc: sinh các kỳ theo ngày 25 đến kỳ hiện tại/gần nhất
  let cursor = start;
  let guard = 0;
  while (guard < 240) {
    guard += 1;
    const nextDue = getNextPaymentDateISO(cursor);
    const days = diffDaysUTC(cursor, nextDue);
    const interest = calculateInterestByDays(amount, annualRate, days);
    periods.push({ from: cursor, to: nextDue, days, interest });
    if (nextDue >= todayISO || nextDue <= cursor) break;
    cursor = nextDue;
  }

  const currentPeriod = periods[periods.length - 1] || null;
  const totalDays = periods.reduce((sum, p) => sum + p.days, 0);
  const totalInterest = periods.reduce((sum, p) => sum + p.interest, 0);
  return { periods, currentPeriod, totalDays, totalInterest };
};

const formatRate = (rate: number): string => {
  const safe = Number.isFinite(rate) ? rate : DEFAULT_INTEREST_RATE;
  return Number.isInteger(safe) ? `${safe.toFixed(1)}` : `${safe}`;
};

export const DisbursementPage: React.FC<DisbursementPageProps> = ({
  disbursements,
  onUpdateDisbursements,
  paymentRequests = []
}) => {
  const { confirm, alert } = useNotification();
  const todayISO = getTodayISO();

  // Filter & pagination state
  const [searchTerm, setSearchTerm] = useState('');
  const [statusFilter, setStatusFilter] = useState<'all' | DisbursementStatus>('all');
  const [currentPage, setCurrentPage] = useState<number>(1);

  // Form modal state
  const [isModalOpen, setIsModalOpen] = useState(false);
  const [editingId, setEditingId] = useState<string | null>(null);
  const [startDate, setStartDate] = useState<string>(getTodayISO);
  const [booking, setBooking] = useState<string>('');
  const [amountInput, setAmountInput] = useState<string>('');
  const [interestRateInput, setInterestRateInput] = useState<string>('9.0');
  const [endDate, setEndDate] = useState<string>('');
  const [status, setStatus] = useState<DisbursementStatus>('pending');
  const [note, setNote] = useState<string>('');
  const [autoLoadedPaymentInfo, setAutoLoadedPaymentInfo] = useState<{ count: number; total: number } | null>(null);

  // Map Booking -> pending payment requests (chờ thanh toán) from PaymentPage
  const pendingPaymentsByBooking = useMemo(() => {
    const map = new Map<string, { count: number; total: number }>();
    (Array.isArray(paymentRequests) ? paymentRequests : []).forEach((req) => {
      if (!req || req.status !== 'pending') return;
      const key = req.booking != null ? String(req.booking).trim().toUpperCase() : '';
      if (!key) return;
      const amt = Number(req.amount) || 0;
      const existing = map.get(key);
      if (existing) {
        existing.count += 1;
        existing.total += amt;
      } else {
        map.set(key, { count: 1, total: amt });
      }
    });
    return map;
  }, [paymentRequests]);

  // Sorted & filtered records (newest startDate first)
  const filteredDisbursements = useMemo(() => {
    const safeList = Array.isArray(disbursements) ? disbursements : [];
    const sorted = [...safeList].sort((a, b) => {
      const dateCmp = String(b.startDate || '').localeCompare(String(a.startDate || ''));
      if (dateCmp !== 0) return dateCmp;
      return String(b.createdAt || b.id || '').localeCompare(String(a.createdAt || a.id || ''));
    });

    const q = searchTerm.trim().toLowerCase();

    return sorted.filter((item) => {
      if (statusFilter !== 'all' && item.status !== statusFilter) return false;
      if (q) {
        const haystack = [
          item.booking != null ? String(item.booking) : '',
          item.note != null ? String(item.note) : '',
          formatDateVN(item.startDate),
          item.endDate ? formatDateVN(item.endDate) : ''
        ]
          .filter(Boolean)
          .join(' ')
          .toLowerCase();
        if (!haystack.includes(q)) return false;
      }
      return true;
    });
  }, [disbursements, searchTerm, statusFilter]);

  useEffect(() => {
    setCurrentPage(1);
  }, [searchTerm, statusFilter]);

  // Pagination (10 rows / page)
  const totalPages = Math.max(1, Math.ceil(filteredDisbursements.length / ITEMS_PER_PAGE));
  const safePage = Math.min(currentPage, totalPages);
  const paginatedDisbursements = useMemo(() => {
    const startIdx = (safePage - 1) * ITEMS_PER_PAGE;
    return filteredDisbursements.slice(startIdx, startIdx + ITEMS_PER_PAGE);
  }, [filteredDisbursements, safePage]);

  const paginationRange = useMemo(
    () => (totalPages > 1 ? getPaginationRange(safePage, totalPages) : [1]),
    [safePage, totalPages]
  );

  // Summary metrics
  const summary = useMemo(() => {
    let totalAmount = 0;
    let pendingAmount = 0;
    let returnedAmount = 0;
    let pendingCount = 0;
    let returnedCount = 0;
    let pendingInterest = 0;
    let totalInterest = 0;

    filteredDisbursements.forEach((item) => {
      const amt = item.amount || 0;
      const rate = Number.isFinite(item.interestRate) ? item.interestRate : DEFAULT_INTEREST_RATE;
      const schedule = buildInterestSchedule(item.startDate, item.endDate, amt, rate, todayISO);
      const nearestInterest = schedule.currentPeriod?.interest || 0;

      totalAmount += amt;
      totalInterest += nearestInterest;

      if (item.status === 'returned') {
        returnedAmount += amt;
        returnedCount += 1;
      } else {
        pendingAmount += amt;
        pendingCount += 1;
        pendingInterest += nearestInterest;
      }
    });

    return {
      totalAmount,
      pendingAmount,
      returnedAmount,
      pendingCount,
      returnedCount,
      pendingInterest,
      totalInterest
    };
  }, [filteredDisbursements, todayISO]);

  // Live modal preview (chốt lãi ngày 25 hàng tháng theo chuẩn ngân hàng: Số tiền × Lãi suất × Số ngày / 365)
  const numericAmount = parseInputAmount(amountInput);
  const numericRate = parseRate(interestRateInput);
  const previewSchedule = useMemo(
    () => buildInterestSchedule(startDate, endDate, numericAmount, numericRate, todayISO),
    [startDate, endDate, numericAmount, numericRate, todayISO]
  );
  const previewDailyInterest = useMemo(
    () => calculateDailyInterest(numericAmount, numericRate),
    [numericAmount, numericRate]
  );

  // Escape key closes modal
  useEffect(() => {
    if (!isModalOpen) return;
    const handleKeyDown = (e: KeyboardEvent) => {
      if (e.key === 'Escape') setIsModalOpen(false);
    };
    window.addEventListener('keydown', handleKeyDown);
    return () => window.removeEventListener('keydown', handleKeyDown);
  }, [isModalOpen]);

  const openAddModal = () => {
    setEditingId(null);
    setStartDate(getTodayISO());
    setBooking('');
    setAmountInput('');
    setInterestRateInput('9.0');
    setEndDate('');
    setStatus('pending');
    setNote('');
    setAutoLoadedPaymentInfo(null);
    setIsModalOpen(true);
  };

  const openEditModal = (record: DisbursementRecord) => {
    setEditingId(record.id);
    setStartDate(String(record.startDate || '') || getTodayISO());
    setBooking(record.booking != null ? String(record.booking) : '');
    setAmountInput(formatCurrency(record.amount));
    setInterestRateInput(
      formatRate(Number.isFinite(record.interestRate) ? record.interestRate : DEFAULT_INTEREST_RATE)
    );
    setEndDate(record.endDate != null ? String(record.endDate) : '');
    setStatus(record.status || 'pending');
    setNote(record.note != null ? String(record.note) : '');
    setAutoLoadedPaymentInfo(null);
    setIsModalOpen(true);
  };

  const handleBookingInputChange = (rawVal: string) => {
    const upper = rawVal.toUpperCase();
    setBooking(upper);
    const key = upper.trim();
    const matched = key ? pendingPaymentsByBooking.get(key) : undefined;
    if (matched && matched.total > 0) {
      setAmountInput(formatCurrency(matched.total));
      setAutoLoadedPaymentInfo(matched);
    } else {
      setAutoLoadedPaymentInfo(null);
    }
  };

  const handleSave = async (e: React.FormEvent) => {
    e.preventDefault();
    const trimmedBooking = booking.trim().toUpperCase();
    const parsedAmount = parseInputAmount(amountInput);
    const parsedRate = parseRate(interestRateInput);

    if (!startDate) {
      await alert('Vui lòng chọn ngày bắt đầu.', 'Thiếu thông tin');
      return;
    }
    if (!trimmedBooking) {
      await alert('Vui lòng nhập số Booking.', 'Thiếu thông tin');
      return;
    }
    if (parsedAmount <= 0) {
      await alert('Vui lòng nhập số tiền lớn hơn 0.', 'Thiếu thông tin');
      return;
    }
    if (parsedRate <= 0 || parsedRate > 100) {
      await alert('Vui lòng nhập lãi suất hợp lệ (từ 0.1 đến 100%/năm).', 'Thông tin không hợp lệ');
      return;
    }
    if (endDate && endDate < startDate) {
      await alert('Ngày kết thúc không được nhỏ hơn ngày bắt đầu.', 'Thông tin không hợp lệ');
      return;
    }

    const schedule = buildInterestSchedule(startDate, endDate, parsedAmount, parsedRate, todayISO);
    const monthlyInterest = schedule.currentPeriod?.interest || 0;

    if (editingId) {
      const updated = disbursements.map((item) =>
        item.id === editingId
          ? {
              ...item,
              startDate,
              booking: trimmedBooking,
              amount: parsedAmount,
              interestRate: parsedRate,
              endDate: endDate || '',
              monthlyInterest,
              status,
              note: note.trim()
            }
          : item
      );
      onUpdateDisbursements(updated);
    } else {
      const newRecord: DisbursementRecord = {
        id: `dsb_${Date.now()}_${Math.random().toString(36).slice(2, 7)}`,
        startDate,
        booking: trimmedBooking,
        amount: parsedAmount,
        interestRate: parsedRate,
        endDate: endDate || '',
        monthlyInterest,
        status,
        note: note.trim(),
        createdAt: new Date().toISOString()
      };
      onUpdateDisbursements([newRecord, ...disbursements]);
    }

    setIsModalOpen(false);
  };

  const handleDelete = async (record: DisbursementRecord) => {
    const ok = await confirm(
      `Bạn có chắc chắn muốn xoá khoản giải ngân Booking "${record.booking}" (${formatCurrency(record.amount)} đ)?`,
      'Xác nhận xoá khoản giải ngân'
    );
    if (!ok) return;
    onUpdateDisbursements(disbursements.filter((item) => item.id !== record.id));
  };

  const handleInlineStatusChange = (id: string, nextStatus: DisbursementStatus) => {
    const updated = disbursements.map((item) => {
      if (item.id !== id) return item;
      const nextEndDate =
        nextStatus === 'returned' && !item.endDate ? getTodayISO() : item.endDate || '';
      return {
        ...item,
        status: nextStatus,
        endDate: nextEndDate
      };
    });
    onUpdateDisbursements(updated);
  };

  const resetFilters = () => {
    setSearchTerm('');
    setStatusFilter('all');
  };

  const isFiltered = searchTerm.trim() !== '' || statusFilter !== 'all';

  return (
    <div className="w-full h-full flex flex-col bg-slate-50/70">
      <div className="w-full max-w-[1440px] mx-auto px-4 sm:px-6 py-5 flex flex-col gap-5">
        {/* Top Header */}
        <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3">
          <div>
            <h1 className="text-xl sm:text-2xl font-bold text-slate-900 tracking-tight">
              Quản Lý Giải Ngân
            </h1>
            <p className="text-sm text-slate-500 mt-0.5">
              Theo dõi danh sách các khoản tiền thanh toán từ tài khoản Thấu chi · Lãi suất chuẩn 9.0%/năm (kỳ trả lãi ngày 25 hàng tháng, cơ sở 365 ngày)
            </p>
          </div>
          <button
            type="button"
            onClick={openAddModal}
            className="inline-flex items-center justify-center gap-2 px-4 py-2.5 rounded-lg bg-teal-600 hover:bg-teal-700 text-white text-sm font-semibold shadow-sm transition-colors whitespace-nowrap shrink-0 cursor-pointer"
          >
            <Plus className="w-4 h-4" />
            Thêm mới
          </button>
        </div>

        {/* Summary KPI Strip */}
        <div className="grid grid-cols-2 lg:grid-cols-4 bg-white border border-slate-200 rounded-xl divide-y lg:divide-y-0 lg:divide-x divide-slate-200 overflow-hidden">
          <div className="p-4">
            <div className="text-xs font-medium text-slate-500 uppercase tracking-wider">
              Tổng tiền giải ngân
            </div>
            <div className="mt-1.5 text-xl sm:text-2xl font-bold text-slate-900 font-mono tabular-nums">
              {formatCurrency(summary.totalAmount)}
              <span className="text-xs font-sans font-normal text-slate-400 ml-1">đ</span>
            </div>
            <div className="mt-1 text-xs text-slate-500">
              {filteredDisbursements.length} khoản trong danh sách
            </div>
          </div>

          <div className="p-4">
            <div className="text-xs font-medium text-slate-500 uppercase tracking-wider">
              Chưa chuyển lại TK Thấu chi
            </div>
            <div className="mt-1.5 text-xl sm:text-2xl font-bold text-amber-700 font-mono tabular-nums">
              {formatCurrency(summary.pendingAmount)}
              <span className="text-xs font-sans font-normal text-amber-600/70 ml-1">đ</span>
            </div>
            <div className="mt-1 text-xs text-slate-500">
              {summary.pendingCount} khoản đang sử dụng
            </div>
          </div>

          <div className="p-4">
            <div className="text-xs font-medium text-slate-500 uppercase tracking-wider">
              Đã chuyển lại TK Thấu chi
            </div>
            <div className="mt-1.5 text-xl sm:text-2xl font-bold text-emerald-700 font-mono tabular-nums">
              {formatCurrency(summary.returnedAmount)}
              <span className="text-xs font-sans font-normal text-emerald-600/70 ml-1">đ</span>
            </div>
            <div className="mt-1 text-xs text-slate-500">
              {summary.returnedCount} khoản đã hoàn trả
            </div>
          </div>

          <div className="p-4">
            <div className="text-xs font-medium text-slate-500 uppercase tracking-wider">
              Lãi kỳ gần nhất (chưa chuyển)
            </div>
            <div className="mt-1.5 text-xl sm:text-2xl font-bold text-rose-700 font-mono tabular-nums">
              {formatCurrency(summary.pendingInterest)}
              <span className="text-xs font-sans font-normal text-rose-600/70 ml-1">đ</span>
            </div>
            <div className="mt-1 text-xs text-slate-500 font-mono tabular-nums">
              Tổng danh sách: {formatCurrency(summary.totalInterest)} đ
            </div>
          </div>
        </div>

        {/* Main Table Surface */}
        <div className="bg-white border border-slate-200 rounded-xl overflow-hidden flex flex-col">
          {/* Filter Toolbar */}
          <div className="px-4 py-3 border-b border-slate-200 flex flex-wrap items-center justify-between gap-3 bg-white">
            <div className="flex flex-wrap items-center gap-2.5 flex-1 min-w-[240px]">
              {/* Search input */}
              <div className="relative flex-1 max-w-xs min-w-[200px]">
                <Search className="w-4 h-4 text-slate-400 absolute left-3 top-1/2 -translate-y-1/2 pointer-events-none" />
                <input
                  type="text"
                  value={searchTerm}
                  onChange={(e) => setSearchTerm(e.target.value)}
                  placeholder="Tìm số Booking, ngày, ghi chú..."
                  className="w-full h-8 pl-9 pr-3 text-xs text-slate-800 bg-white border border-slate-200 rounded-lg focus:outline-none focus:ring-2 focus:ring-teal-500/30 focus:border-teal-500"
                />
              </div>

              {/* Segmented Status Filter */}
              <div className="inline-flex items-center p-0.5 bg-slate-100 rounded-lg border border-slate-200/80">
                {(
                  [
                    { key: 'all', label: 'Tất cả' },
                    { key: 'pending', label: 'Chưa chuyển' },
                    { key: 'returned', label: 'Đã chuyển lại TK Thấu chi' }
                  ] as const
                ).map((tab) => (
                  <button
                    key={tab.key}
                    type="button"
                    onClick={() => setStatusFilter(tab.key)}
                    className={`px-3 py-1.5 text-xs font-semibold rounded-md transition-colors whitespace-nowrap shrink-0 cursor-pointer ${
                      statusFilter === tab.key
                        ? 'bg-white text-slate-900 shadow-xs'
                        : 'text-slate-600 hover:text-slate-900'
                    }`}
                  >
                    {tab.label}
                  </button>
                ))}
              </div>
            </div>

            {isFiltered && (
              <button
                type="button"
                onClick={resetFilters}
                className="inline-flex items-center gap-1 h-8 px-2.5 text-xs font-medium text-slate-600 hover:text-slate-900 bg-slate-100 hover:bg-slate-200/70 rounded-lg transition-colors whitespace-nowrap shrink-0 cursor-pointer"
              >
                <RotateCcw className="w-3.5 h-3.5" />
                Đặt lại
              </button>
            )}
          </div>

          {/* Data Table */}
          {filteredDisbursements.length === 0 ? (
            <div className="py-16 px-6 text-center flex flex-col items-center justify-center">
              <div className="w-11 h-11 rounded-xl bg-slate-100 text-slate-400 flex items-center justify-center mb-3">
                <Landmark className="w-5 h-5" />
              </div>
              <p className="text-sm font-semibold text-slate-800">
                {disbursements.length === 0
                  ? 'Chưa có khoản giải ngân nào'
                  : 'Không có khoản giải ngân nào phù hợp bộ lọc'}
              </p>
              <p className="text-xs text-slate-500 mt-1 max-w-sm">
                {disbursements.length === 0
                  ? 'Nhấn "Thêm mới" để ghi nhận khoản tiền thanh toán giải ngân đầu tiên và theo dõi lãi hàng tháng.'
                  : 'Thử thay đổi số Booking tìm kiếm hoặc đặt lại bộ lọc trạng thái.'}
              </p>
              <div className="mt-4 flex items-center gap-2">
                {isFiltered ? (
                  <button
                    type="button"
                    onClick={resetFilters}
                    className="inline-flex items-center gap-1.5 px-3.5 py-2 text-xs font-semibold text-slate-700 bg-white border border-slate-200 hover:bg-slate-50 rounded-lg transition-colors cursor-pointer"
                  >
                    <RotateCcw className="w-3.5 h-3.5" />
                    Xem tất cả
                  </button>
                ) : (
                  <button
                    type="button"
                    onClick={openAddModal}
                    className="inline-flex items-center gap-1.5 px-4 py-2 text-xs font-semibold text-white bg-teal-600 hover:bg-teal-700 rounded-lg transition-colors cursor-pointer"
                  >
                    <Plus className="w-3.5 h-3.5" />
                    Thêm mới
                  </button>
                )}
              </div>
            </div>
          ) : (
            <div className="overflow-x-auto">
              <table className="w-full text-sm border-collapse min-w-[980px]">
                <thead>
                  <tr className="bg-slate-50/90 border-b border-slate-200 text-left text-xs font-semibold text-slate-500 uppercase tracking-wider">
                    <th className="py-3 px-4 w-12 text-center">STT</th>
                    <th className="py-3 px-4 whitespace-nowrap">Ngày bắt đầu</th>
                    <th className="py-3 px-4 whitespace-nowrap">Booking</th>
                    <th className="py-3 px-4 text-right whitespace-nowrap">Số tiền</th>
                    <th className="py-3 px-4 text-right whitespace-nowrap">Lãi suất</th>
                    <th className="py-3 px-4 whitespace-nowrap">Ngày kết thúc</th>
                    <th className="py-3 px-4 text-right whitespace-nowrap">Lãi hàng tháng</th>
                    <th className="py-3 px-4 whitespace-nowrap">Trạng thái</th>
                    <th className="py-3 px-4 text-right whitespace-nowrap w-28">Chức năng</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-slate-100">
                  {paginatedDisbursements.map((item, idx) => {
                    const rowNumber = (safePage - 1) * ITEMS_PER_PAGE + idx + 1;
                    const isReturned = item.status === 'returned';
                    const rate = Number.isFinite(item.interestRate)
                      ? item.interestRate
                      : DEFAULT_INTEREST_RATE;
                    const schedule = buildInterestSchedule(
                      item.startDate,
                      item.endDate,
                      item.amount,
                      rate,
                      todayISO
                    );
                    const currentPeriod = schedule.currentPeriod;
                    const nearestInterest = currentPeriod?.interest || 0;

                    return (
                      <tr
                        key={item.id}
                        className={`transition-colors ${
                          isReturned
                            ? 'bg-slate-50/60 text-slate-600 hover:bg-slate-100/70'
                            : 'bg-white text-slate-800 hover:bg-slate-50/80'
                        }`}
                      >
                        <td className="py-3 px-4 text-center font-mono text-xs tabular-nums text-slate-400">
                          {rowNumber}
                        </td>

                        <td className="py-3 px-4 font-mono text-xs sm:text-sm tabular-nums whitespace-nowrap text-slate-700">
                          {formatDateVN(item.startDate)}
                        </td>

                        <td className="py-3 px-4 whitespace-nowrap">
                          <div className="font-mono text-xs sm:text-sm font-semibold text-slate-900">
                            {item.booking}
                          </div>
                          {item.note && (
                            <div
                              className="text-[11px] text-slate-400 truncate max-w-[190px]"
                              title={item.note}
                            >
                              {item.note}
                            </div>
                          )}
                        </td>

                        <td className="py-3 px-4 text-right font-mono text-xs sm:text-sm tabular-nums whitespace-nowrap font-semibold text-slate-900">
                          {formatCurrency(item.amount)} đ
                        </td>

                        <td className="py-3 px-4 text-right font-mono text-xs sm:text-sm tabular-nums whitespace-nowrap text-slate-700">
                          {formatRate(rate)}%/năm
                        </td>

                        <td className="py-3 px-4 whitespace-nowrap">
                          {item.endDate ? (
                            <span className="font-mono text-xs sm:text-sm tabular-nums text-slate-700">
                              {formatDateVN(item.endDate)}
                            </span>
                          ) : (
                            <span className="text-xs text-slate-400">—</span>
                          )}
                        </td>

                        <td className="py-3 px-4 text-right whitespace-nowrap">
                          <div
                            className={`font-mono text-xs sm:text-sm tabular-nums font-semibold ${
                              isReturned ? 'text-slate-600' : 'text-rose-700'
                            }`}
                          >
                            {formatCurrency(nearestInterest)} đ
                          </div>
                          {currentPeriod && (
                            <div className="text-[11px] text-slate-400 font-mono tabular-nums">
                              {currentPeriod.days} ngày · trả {formatDateVN(currentPeriod.to)}
                            </div>
                          )}
                        </td>

                        <td className="py-3 px-4 whitespace-nowrap">
                          <select
                            value={item.status}
                            onChange={(e) =>
                              handleInlineStatusChange(
                                item.id,
                                e.target.value as DisbursementStatus
                              )
                            }
                            aria-label="Trạng thái giải ngân"
                            className={`text-xs font-medium rounded-md border px-2 py-1 focus:outline-none focus:ring-2 focus:ring-teal-500/30 transition-colors cursor-pointer ${
                              isReturned
                                ? 'bg-emerald-50/70 border-emerald-200 text-emerald-700'
                                : 'bg-amber-50/70 border-amber-200 text-amber-800'
                            }`}
                          >
                            {STATUS_OPTIONS.map((opt) => (
                              <option key={opt.value} value={opt.value}>
                                {opt.label}
                              </option>
                            ))}
                          </select>
                        </td>

                        <td className="py-3 px-4 text-right whitespace-nowrap">
                          <div className="inline-flex items-center justify-end gap-1">
                            <button
                              type="button"
                              onClick={() => openEditModal(item)}
                              title="Sửa khoản giải ngân"
                              className="p-1.5 text-slate-500 hover:text-slate-900 hover:bg-slate-100 rounded-md transition-colors cursor-pointer"
                            >
                              <Pencil className="w-3.5 h-3.5" />
                            </button>
                            <button
                              type="button"
                              onClick={() => handleDelete(item)}
                              title="Xoá khoản giải ngân"
                              className="p-1.5 text-slate-400 hover:text-rose-600 hover:bg-rose-50 rounded-md transition-colors cursor-pointer"
                            >
                              <Trash2 className="w-3.5 h-3.5" />
                            </button>
                          </div>
                        </td>
                      </tr>
                    );
                  })}
                </tbody>

                {/* Footer Summary */}
                <tfoot>
                  <tr className="bg-slate-50 border-t-2 border-slate-200">
                    <td
                      colSpan={3}
                      className="py-3.5 px-4 text-xs font-bold uppercase tracking-wider text-slate-700"
                    >
                      Tổng kết ({filteredDisbursements.length} khoản)
                    </td>
                    <td className="py-3.5 px-4 text-right whitespace-nowrap">
                      <div className="font-mono text-sm font-bold text-slate-900 tabular-nums">
                        {formatCurrency(summary.totalAmount)} đ
                      </div>
                      <div className="text-[11px] text-slate-500 font-normal">
                        Tổng giải ngân
                      </div>
                    </td>
                    <td colSpan={2} className="py-3.5 px-4 text-xs text-slate-500 whitespace-nowrap">
                      Chưa chuyển:{' '}
                      <span className="font-mono font-semibold text-amber-700 tabular-nums">
                        {formatCurrency(summary.pendingAmount)} đ
                      </span>
                    </td>
                    <td className="py-3.5 px-4 text-right whitespace-nowrap">
                      <div className="font-mono text-sm font-bold text-rose-700 tabular-nums">
                        {formatCurrency(summary.pendingInterest)} đ
                      </div>
                      <div className="text-[11px] text-slate-500 font-normal">
                        Lãi kỳ gần nhất (chưa chuyển)
                      </div>
                    </td>
                    <td colSpan={2} className="py-3.5 px-4 text-right text-xs text-slate-500 whitespace-nowrap">
                      Đã chuyển lại:{' '}
                      <span className="font-mono font-semibold text-emerald-700 tabular-nums">
                        {formatCurrency(summary.returnedAmount)} đ
                      </span>
                    </td>
                  </tr>
                </tfoot>
              </table>
            </div>
          )}

          {/* Pagination Footer (10 rows per page) */}
          {filteredDisbursements.length > 0 && (
            <div className="px-4 py-3 border-t border-slate-200 bg-white flex flex-col sm:flex-row items-center justify-between gap-3">
              <div className="text-xs text-slate-500 tabular-nums">
                Hiển thị{' '}
                <span className="font-semibold text-slate-800">
                  {(safePage - 1) * ITEMS_PER_PAGE + 1}–
                  {Math.min(safePage * ITEMS_PER_PAGE, filteredDisbursements.length)}
                </span>{' '}
                trong tổng số{' '}
                <span className="font-semibold text-slate-800">
                  {filteredDisbursements.length}
                </span>{' '}
                khoản (10 dòng/trang)
              </div>

              {totalPages > 1 && (
                <div className="flex items-center gap-1">
                  <button
                    type="button"
                    disabled={safePage === 1}
                    onClick={() => setCurrentPage((p) => Math.max(1, p - 1))}
                    className="p-1.5 rounded-md border border-slate-200 text-slate-600 hover:bg-slate-50 disabled:opacity-40 disabled:cursor-not-allowed transition-colors cursor-pointer"
                    aria-label="Trang trước"
                  >
                    <ChevronLeft className="w-4 h-4" />
                  </button>

                  {paginationRange.map((page, index) =>
                    page === '...' ? (
                      <span key={`dots-${index}`} className="px-2 text-xs text-slate-400">
                        ...
                      </span>
                    ) : (
                      <button
                        key={page}
                        type="button"
                        onClick={() => setCurrentPage(Number(page))}
                        className={`min-w-[30px] h-7 px-2 text-xs font-semibold rounded-md transition-colors tabular-nums cursor-pointer ${
                          safePage === page
                            ? 'bg-teal-600 text-white'
                            : 'text-slate-600 hover:bg-slate-100'
                        }`}
                      >
                        {page}
                      </button>
                    )
                  )}

                  <button
                    type="button"
                    disabled={safePage === totalPages}
                    onClick={() => setCurrentPage((p) => Math.min(totalPages, p + 1))}
                    className="p-1.5 rounded-md border border-slate-200 text-slate-600 hover:bg-slate-50 disabled:opacity-40 disabled:cursor-not-allowed transition-colors cursor-pointer"
                    aria-label="Trang sau"
                  >
                    <ChevronRight className="w-4 h-4" />
                  </button>
                </div>
              )}
            </div>
          )}
        </div>
      </div>

      {/* Add / Edit Modal */}
      {isModalOpen && (
        <div
          className="fixed inset-0 z-50 bg-slate-900/45 backdrop-blur-[2px] flex items-center justify-center p-4"
          onClick={() => setIsModalOpen(false)}
        >
          <div
            className="w-full max-w-lg bg-white rounded-xl border border-slate-200 shadow-2xl overflow-hidden"
            onClick={(e) => e.stopPropagation()}
          >
            <div className="px-5 py-4 border-b border-slate-200 flex items-center justify-between">
              <div>
                <h2 className="text-base font-bold text-slate-900">
                  {editingId ? 'Chỉnh sửa khoản giải ngân' : 'Thêm khoản giải ngân mới'}
                </h2>
                <p className="text-xs text-slate-500 mt-0.5">
                  Kỳ trả lãi định kỳ ngày 25 hàng tháng · Công thức: Dư nợ × Lãi suất × Số ngày / 365
                </p>
              </div>
              <button
                type="button"
                onClick={() => setIsModalOpen(false)}
                className="p-1.5 text-slate-400 hover:text-slate-700 hover:bg-slate-100 rounded-lg transition-colors cursor-pointer"
              >
                <X className="w-4 h-4" />
              </button>
            </div>

            <form onSubmit={handleSave} className="p-5 space-y-4">
              {/* Row 1: Ngày bắt đầu & Ngày kết thúc (thẳng hàng) */}
              <div className="grid grid-cols-1 sm:grid-cols-2 gap-3.5 items-start">
                <div>
                  <label className="block text-xs font-semibold text-slate-700 mb-1 whitespace-nowrap">
                    Ngày bắt đầu <span className="text-rose-500">*</span>
                  </label>
                  <input
                    type="date"
                    required
                    value={startDate}
                    onChange={(e) => setStartDate(e.target.value)}
                    className="w-full h-10 px-3 text-sm text-slate-900 bg-white border border-slate-200 rounded-lg focus:outline-none focus:ring-2 focus:ring-teal-500/30 focus:border-teal-500 font-mono"
                  />
                </div>

                <div>
                  <label className="block text-xs font-semibold text-slate-700 mb-1 whitespace-nowrap">
                    Ngày kết thúc
                  </label>
                  <input
                    type="date"
                    value={endDate}
                    min={startDate || undefined}
                    onChange={(e) => setEndDate(e.target.value)}
                    className="w-full h-10 px-3 text-sm text-slate-900 bg-white border border-slate-200 rounded-lg focus:outline-none focus:ring-2 focus:ring-teal-500/30 focus:border-teal-500 font-mono"
                  />
                </div>
              </div>

              {/* Row 2: Booking */}
              <div>
                <label className="block text-xs font-semibold text-slate-700 mb-1">
                  Booking <span className="text-rose-500">*</span>
                </label>
                <input
                  type="text"
                  required
                  value={booking}
                  onChange={(e) => handleBookingInputChange(e.target.value)}
                  placeholder="Nhập số Booking..."
                  className="w-full h-10 px-3 text-sm font-mono font-semibold text-slate-900 bg-white border border-slate-200 rounded-lg focus:outline-none focus:ring-2 focus:ring-teal-500/30 focus:border-teal-500"
                />
                {autoLoadedPaymentInfo && (
                  <p className="text-[11px] text-teal-700 mt-1 font-medium">
                    Đã tự động lấy số tiền từ {autoLoadedPaymentInfo.count} lệnh chờ thanh toán ({formatCurrency(autoLoadedPaymentInfo.total)} đ)
                  </p>
                )}
              </div>

              {/* Row 3: Số tiền & Lãi suất */}
              <div className="grid grid-cols-1 sm:grid-cols-2 gap-3.5 items-start">
                <div>
                  <label className="block text-xs font-semibold text-slate-700 mb-1">
                    Số tiền (VND) <span className="text-rose-500">*</span>
                  </label>
                  <input
                    type="text"
                    inputMode="numeric"
                    required
                    placeholder="Ví dụ: 100.000.000"
                    value={amountInput}
                    onChange={(e) => {
                      setAmountInput(formatInputAmount(e.target.value));
                      setAutoLoadedPaymentInfo(null);
                    }}
                    className="w-full h-10 px-3 text-sm font-mono font-semibold text-slate-900 bg-white border border-slate-200 rounded-lg focus:outline-none focus:ring-2 focus:ring-teal-500/30 focus:border-teal-500 tabular-nums"
                  />
                </div>

                <div>
                  <label className="block text-xs font-semibold text-slate-700 mb-1">
                    Lãi suất (%/năm) <span className="text-rose-500">*</span>
                  </label>
                  <div className="relative">
                    <input
                      type="text"
                      inputMode="decimal"
                      required
                      placeholder="9.0"
                      value={interestRateInput}
                      onChange={(e) => {
                        const clean = e.target.value.replace(',', '.').replace(/[^0-9.]/g, '');
                        setInterestRateInput(clean);
                      }}
                      className="w-full h-10 pl-3 pr-16 text-sm font-mono font-semibold text-slate-900 bg-white border border-slate-200 rounded-lg focus:outline-none focus:ring-2 focus:ring-teal-500/30 focus:border-teal-500 tabular-nums"
                    />
                    <span className="absolute right-3 top-1/2 -translate-y-1/2 text-xs font-medium text-slate-400 pointer-events-none">
                      %/năm
                    </span>
                  </div>
                </div>
              </div>

              {/* Live Interest Calculation Preview */}
              <div className="p-3.5 rounded-lg bg-slate-50 border border-slate-200 space-y-2.5">
                <div className="flex items-center justify-between gap-4">
                  <div>
                    <div className="text-[11px] font-semibold uppercase tracking-wider text-slate-500">
                      Lãi phải trả kỳ gần nhất
                      {previewSchedule.currentPeriod
                        ? ` (${previewSchedule.currentPeriod.days} ngày · ${formatDateVN(previewSchedule.currentPeriod.to)})`
                        : ''}
                    </div>
                    <div className="text-base font-bold font-mono text-rose-700 tabular-nums mt-0.5">
                      {formatCurrency(previewSchedule.currentPeriod?.interest || 0)} đ
                    </div>
                  </div>
                  <div className="text-right border-l border-slate-200 pl-4 shrink-0">
                    <div className="text-[11px] font-semibold uppercase tracking-wider text-slate-500">
                      Lãi / ngày
                    </div>
                    <div className="text-sm font-bold font-mono text-slate-800 tabular-nums mt-0.5">
                      {formatCurrency(previewDailyInterest)} đ
                    </div>
                  </div>
                </div>

                {endDate && previewSchedule.periods.length > 1 && (
                  <div className="pt-2 border-t border-slate-200/80">
                    <div className="flex items-center justify-between text-[11px] text-slate-500 mb-1.5">
                      <span className="font-semibold uppercase tracking-wider">
                        Lịch trả lãi ({previewSchedule.periods.length} kỳ · {previewSchedule.totalDays} ngày)
                      </span>
                      <span className="font-mono font-semibold text-slate-700 tabular-nums">
                        Tổng: {formatCurrency(previewSchedule.totalInterest)} đ
                      </span>
                    </div>
                    <div className="max-h-28 overflow-y-auto space-y-1 pr-1">
                      {previewSchedule.periods.map((p, idx) => (
                        <div
                          key={`${p.from}-${p.to}-${idx}`}
                          className="flex items-center justify-between text-[11px] font-mono tabular-nums text-slate-600"
                        >
                          <span>
                            Kỳ {idx + 1}: {formatDateVN(p.from)} → {formatDateVN(p.to)} ({p.days} ngày)
                          </span>
                          <span className="font-semibold text-slate-800">
                            {formatCurrency(p.interest)} đ
                          </span>
                        </div>
                      ))}
                    </div>
                  </div>
                )}
              </div>

              {/* Row 4: Trạng thái & Ghi chú */}
              <div className="grid grid-cols-1 sm:grid-cols-2 gap-3.5">
                <div>
                  <label className="block text-xs font-semibold text-slate-700 mb-1">
                    Trạng thái
                  </label>
                  <select
                    value={status}
                    onChange={(e) => {
                      const next = e.target.value as DisbursementStatus;
                      setStatus(next);
                      if (next === 'returned' && !endDate) {
                        setEndDate(getTodayISO());
                      }
                    }}
                    className="w-full h-10 px-3 text-sm text-slate-900 bg-white border border-slate-200 rounded-lg focus:outline-none focus:ring-2 focus:ring-teal-500/30 focus:border-teal-500"
                  >
                    {STATUS_OPTIONS.map((opt) => (
                      <option key={opt.value} value={opt.value}>
                        {opt.label}
                      </option>
                    ))}
                  </select>
                </div>

                <div>
                  <label className="block text-xs font-semibold text-slate-700 mb-1">
                    Ghi chú (tuỳ chọn)
                  </label>
                  <input
                    type="text"
                    value={note}
                    onChange={(e) => setNote(e.target.value)}
                    placeholder="Ghi chú thêm..."
                    className="w-full h-10 px-3 text-sm text-slate-900 bg-white border border-slate-200 rounded-lg focus:outline-none focus:ring-2 focus:ring-teal-500/30 focus:border-teal-500"
                  />
                </div>
              </div>

              {/* Modal Actions */}
              <div className="pt-3 border-t border-slate-100 flex items-center justify-end gap-2">
                <button
                  type="button"
                  onClick={() => setIsModalOpen(false)}
                  className="px-4 py-2 text-xs font-semibold text-slate-600 hover:text-slate-900 hover:bg-slate-100 rounded-lg transition-colors cursor-pointer"
                >
                  Huỷ
                </button>
                <button
                  type="submit"
                  className="inline-flex items-center gap-1.5 px-4 py-2 text-xs font-semibold text-white bg-teal-600 hover:bg-teal-700 rounded-lg shadow-xs transition-colors cursor-pointer"
                >
                  <Check className="w-3.5 h-3.5" />
                  {editingId ? 'Lưu thay đổi' : 'Thêm mới'}
                </button>
              </div>
            </form>
          </div>
        </div>
      )}
    </div>
  );
};
