import React, { useState, useMemo, useEffect } from 'react';
import {
  Plus,
  Pencil,
  Trash2,
  Repeat,
  ChevronLeft,
  ChevronRight,
  Calendar,
  X,
  Check,
  RotateCcw,
  PiggyBank
} from 'lucide-react';
import { InvestmentRecord, InvestmentStatus, InvestmentTerm } from '../types';
import { formatDateVN, getPaginationRange } from '../utils';
import { useNotification } from '../contexts/NotificationContext';

interface InvestmentPageProps {
  investments: InvestmentRecord[];
  onUpdateInvestments: (items: InvestmentRecord[]) => void;
}

const ITEMS_PER_PAGE = 10;
const MONTHLY_RATE = 0.03; // 100 triệu / 1 tháng = 3 triệu (3%/tháng)

interface TermConfig {
  value: InvestmentTerm;
  label: string;
  daysForProfit: number;
  addDays?: number;
  addMonths?: number;
}

const TERM_OPTIONS: TermConfig[] = [
  { value: '1_week', label: '1 tuần', daysForProfit: 7, addDays: 7 },
  { value: '2_weeks', label: '2 tuần', daysForProfit: 14, addDays: 14 },
  { value: '3_weeks', label: '3 tuần', daysForProfit: 21, addDays: 21 },
  { value: '1_month', label: '1 tháng', daysForProfit: 30, addMonths: 1 },
  { value: '2_months', label: '2 tháng', daysForProfit: 60, addMonths: 2 }
];

const STATUS_OPTIONS: { value: InvestmentStatus; label: string }[] = [
  { value: 'pending', label: 'Chờ nhận lãi' },
  { value: 'interest_received', label: 'Đã thu lãi' },
  { value: 'withdrawn', label: 'Đã rút toàn bộ' }
];

const getTodayISO = (): string => {
  const now = new Date();
  const y = now.getFullYear();
  const m = String(now.getMonth() + 1).padStart(2, '0');
  const d = String(now.getDate()).padStart(2, '0');
  return `${y}-${m}-${d}`;
};

const parseLocalDate = (iso: string): Date => {
  const [y, m, d] = iso.split('-').map(Number);
  return new Date(y, (m || 1) - 1, d || 1);
};

const toISODate = (date: Date): string => {
  const y = date.getFullYear();
  const m = String(date.getMonth() + 1).padStart(2, '0');
  const d = String(date.getDate()).padStart(2, '0');
  return `${y}-${m}-${d}`;
};

const calculateCollectionDate = (depositDate: string, term: InvestmentTerm): string => {
  if (!depositDate) return '';
  const cfg = TERM_OPTIONS.find((t) => t.value === term) || TERM_OPTIONS[3];
  const base = parseLocalDate(depositDate);

  if (cfg.addDays) {
    base.setDate(base.getDate() + cfg.addDays);
    return toISODate(base);
  }

  if (cfg.addMonths) {
    const origDay = base.getDate();
    base.setDate(1);
    base.setMonth(base.getMonth() + cfg.addMonths);
    const maxDay = new Date(base.getFullYear(), base.getMonth() + 1, 0).getDate();
    base.setDate(Math.min(origDay, maxDay));
    return toISODate(base);
  }

  return depositDate;
};

const calculateExpectedProfit = (amount: number, term: InvestmentTerm): number => {
  if (!amount || amount <= 0) return 0;
  const cfg = TERM_OPTIONS.find((t) => t.value === term) || TERM_OPTIONS[3];
  return Math.round(amount * MONTHLY_RATE * (cfg.daysForProfit / 30));
};

const getTermLabel = (term: InvestmentTerm): string => {
  return TERM_OPTIONS.find((t) => t.value === term)?.label || '1 tháng';
};

const getWeekBounds = (anchorDate: Date): { start: Date; end: Date; startISO: string; endISO: string } => {
  const start = new Date(anchorDate.getFullYear(), anchorDate.getMonth(), anchorDate.getDate());
  const day = start.getDay(); // 0 = Sunday, 1 = Monday ...
  const diffToMonday = day === 0 ? -6 : 1 - day;
  start.setDate(start.getDate() + diffToMonday);
  const end = new Date(start.getFullYear(), start.getMonth(), start.getDate() + 6);
  return {
    start,
    end,
    startISO: toISODate(start),
    endISO: toISODate(end)
  };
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

type FilterMode = 'all' | 'week' | 'month';
type DateFieldFilter = 'depositDate' | 'collectionDate';
type ModalMode = 'add' | 'edit' | 'reinvest';

export const InvestmentPage: React.FC<InvestmentPageProps> = ({
  investments,
  onUpdateInvestments
}) => {
  const { confirm, alert } = useNotification();

  // Filter state
  const [filterMode, setFilterMode] = useState<FilterMode>('all');
  const [dateFieldFilter, setDateFieldFilter] = useState<DateFieldFilter>('depositDate');
  const [statusFilter, setStatusFilter] = useState<'all' | InvestmentStatus>('all');
  const [weekAnchor, setWeekAnchor] = useState<Date>(() => new Date());
  const [selectedMonth, setSelectedMonth] = useState<number>(() => new Date().getMonth() + 1);
  const [selectedYear, setSelectedYear] = useState<number>(() => new Date().getFullYear());
  const [currentPage, setCurrentPage] = useState<number>(1);

  // Modal state
  const [isModalOpen, setIsModalOpen] = useState(false);
  const [modalMode, setModalMode] = useState<ModalMode>('add');
  const [editingId, setEditingId] = useState<string | null>(null);
  const [sourceRecord, setSourceRecord] = useState<InvestmentRecord | null>(null);

  // Form fields
  const [depositDate, setDepositDate] = useState<string>(getTodayISO);
  const [amountInput, setAmountInput] = useState<string>('');
  const [term, setTerm] = useState<InvestmentTerm>('1_month');
  const [status, setStatus] = useState<InvestmentStatus>('pending');
  const [note, setNote] = useState<string>('');
  const [markSourceInterestReceived, setMarkSourceInterestReceived] = useState<boolean>(true);

  const weekBounds = useMemo(() => getWeekBounds(weekAnchor), [weekAnchor]);

  const availableYears = useMemo(() => {
    const currentYear = new Date().getFullYear();
    const yearSet = new Set<number>([currentYear - 1, currentYear, currentYear + 1]);
    investments.forEach((item) => {
      if (item.depositDate) {
        const y = Number(item.depositDate.slice(0, 4));
        if (!isNaN(y) && y > 2000) yearSet.add(y);
      }
      if (item.collectionDate) {
        const y = Number(item.collectionDate.slice(0, 4));
        if (!isNaN(y) && y > 2000) yearSet.add(y);
      }
    });
    return Array.from(yearSet).sort((a, b) => b - a);
  }, [investments]);

  // Sorted & Filtered data (newest first so older records paginate to later pages)
  const filteredInvestments = useMemo(() => {
    const sorted = [...investments].sort((a, b) => {
      const dateCmp = (b.depositDate || '').localeCompare(a.depositDate || '');
      if (dateCmp !== 0) return dateCmp;
      return (b.createdAt || b.id).localeCompare(a.createdAt || a.id);
    });

    return sorted.filter((item) => {
      if (statusFilter !== 'all' && item.status !== statusFilter) {
        return false;
      }

      const targetDate = item[dateFieldFilter] || item.depositDate;
      if (!targetDate) return filterMode === 'all';

      if (filterMode === 'week') {
        return targetDate >= weekBounds.startISO && targetDate <= weekBounds.endISO;
      }

      if (filterMode === 'month') {
        const prefix = `${selectedYear}-${String(selectedMonth).padStart(2, '0')}`;
        return targetDate.startsWith(prefix);
      }

      return true;
    });
  }, [investments, filterMode, dateFieldFilter, statusFilter, weekBounds, selectedMonth, selectedYear]);

  // Reset to page 1 when filters change
  useEffect(() => {
    setCurrentPage(1);
  }, [filterMode, dateFieldFilter, statusFilter, weekBounds.startISO, selectedMonth, selectedYear]);

  // Pagination
  const totalPages = Math.max(1, Math.ceil(filteredInvestments.length / ITEMS_PER_PAGE));
  const safePage = Math.min(currentPage, totalPages);
  const paginatedInvestments = useMemo(() => {
    const startIdx = (safePage - 1) * ITEMS_PER_PAGE;
    return filteredInvestments.slice(startIdx, startIdx + ITEMS_PER_PAGE);
  }, [filteredInvestments, safePage]);

  const paginationRange = useMemo(
    () => (totalPages > 1 ? getPaginationRange(safePage, totalPages) : [1]),
    [safePage, totalPages]
  );

  // Summary metrics across the currently filtered set
  const summary = useMemo(() => {
    let activePrincipal = 0;
    let pendingProfit = 0;
    let receivedProfit = 0;
    let activeExpectedProfit = 0;
    let totalFilteredProfit = 0;
    let activeCount = 0;
    let pendingCount = 0;
    let withdrawnCount = 0;

    filteredInvestments.forEach((item) => {
      totalFilteredProfit += item.expectedProfit || 0;
      if (item.status === 'withdrawn') {
        withdrawnCount += 1;
      } else {
        activeCount += 1;
        activePrincipal += item.amount || 0;
        activeExpectedProfit += item.expectedProfit || 0;
        if (item.status === 'pending') {
          pendingCount += 1;
          pendingProfit += item.expectedProfit || 0;
        } else if (item.status === 'interest_received') {
          receivedProfit += item.expectedProfit || 0;
        }
      }
    });

    return {
      activePrincipal,
      pendingProfit,
      receivedProfit,
      activeExpectedProfit,
      totalFilteredProfit,
      activeCount,
      pendingCount,
      withdrawnCount
    };
  }, [filteredInvestments]);

  // Modal live preview
  const numericAmount = parseInputAmount(amountInput);
  const previewCollectionDate = useMemo(
    () => calculateCollectionDate(depositDate, term),
    [depositDate, term]
  );
  const previewProfit = useMemo(
    () => calculateExpectedProfit(numericAmount, term),
    [numericAmount, term]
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

  // Handlers
  const openAddModal = () => {
    setModalMode('add');
    setEditingId(null);
    setSourceRecord(null);
    setDepositDate(getTodayISO());
    setAmountInput('');
    setTerm('1_month');
    setStatus('pending');
    setNote('');
    setIsModalOpen(true);
  };

  const openEditModal = (record: InvestmentRecord) => {
    setModalMode('edit');
    setEditingId(record.id);
    setSourceRecord(null);
    setDepositDate(record.depositDate || getTodayISO());
    setAmountInput(formatCurrency(record.amount));
    setTerm(record.term || '1_month');
    setStatus(record.status || 'pending');
    setNote(record.note || '');
    setIsModalOpen(true);
  };

  const openReinvestModal = (record: InvestmentRecord) => {
    setModalMode('reinvest');
    setEditingId(null);
    setSourceRecord(record);
    setDepositDate(record.collectionDate || getTodayISO());
    setAmountInput(formatCurrency(record.amount));
    setTerm(record.term || '1_month');
    setStatus('pending');
    setNote(`Gửi tiếp từ khoản ${formatDateVN(record.depositDate)}`);
    setMarkSourceInterestReceived(record.status === 'pending');
    setIsModalOpen(true);
  };

  const handleSave = async (e: React.FormEvent) => {
    e.preventDefault();
    const parsedAmount = parseInputAmount(amountInput);

    if (!depositDate) {
      await alert('Vui lòng chọn ngày gửi tiền.', 'Thiếu thông tin');
      return;
    }
    if (parsedAmount <= 0) {
      await alert('Vui lòng nhập số tiền gửi lớn hơn 0.', 'Thiếu thông tin');
      return;
    }

    const computedCollectionDate = calculateCollectionDate(depositDate, term);
    const computedProfit = calculateExpectedProfit(parsedAmount, term);

    if (modalMode === 'edit' && editingId) {
      const updated = investments.map((item) =>
        item.id === editingId
          ? {
              ...item,
              depositDate,
              amount: parsedAmount,
              term,
              collectionDate: computedCollectionDate,
              expectedProfit: computedProfit,
              status,
              note: note.trim()
            }
          : item
      );
      onUpdateInvestments(updated);
    } else {
      const newRecord: InvestmentRecord = {
        id: `inv_${Date.now()}_${Math.random().toString(36).slice(2, 7)}`,
        depositDate,
        amount: parsedAmount,
        term,
        collectionDate: computedCollectionDate,
        expectedProfit: computedProfit,
        status,
        note: note.trim(),
        parentId: modalMode === 'reinvest' && sourceRecord ? sourceRecord.id : undefined,
        createdAt: new Date().toISOString()
      };

      let nextList = [...investments];
      if (modalMode === 'reinvest' && sourceRecord && markSourceInterestReceived && sourceRecord.status === 'pending') {
        nextList = nextList.map((item) =>
          item.id === sourceRecord.id ? { ...item, status: 'interest_received' as InvestmentStatus } : item
        );
      }

      onUpdateInvestments([newRecord, ...nextList]);
    }

    setIsModalOpen(false);
  };

  const handleDelete = async (record: InvestmentRecord) => {
    const ok = await confirm(
      `Bạn có chắc chắn muốn xoá khoản gửi ${formatCurrency(record.amount)} đ ngày ${formatDateVN(record.depositDate)}?`,
      'Xác nhận xoá khoản đầu tư'
    );
    if (!ok) return;
    onUpdateInvestments(investments.filter((item) => item.id !== record.id));
  };

  const handleInlineStatusChange = (id: string, nextStatus: InvestmentStatus) => {
    const updated = investments.map((item) =>
      item.id === id ? { ...item, status: nextStatus } : item
    );
    onUpdateInvestments(updated);
  };

  const shiftWeek = (deltaWeeks: number) => {
    setWeekAnchor((prev) => {
      const next = new Date(prev.getFullYear(), prev.getMonth(), prev.getDate() + deltaWeeks * 7);
      return next;
    });
  };

  const resetFilters = () => {
    setFilterMode('all');
    setDateFieldFilter('depositDate');
    setStatusFilter('all');
    setWeekAnchor(new Date());
    setSelectedMonth(new Date().getMonth() + 1);
    setSelectedYear(new Date().getFullYear());
  };

  const isFiltered = filterMode !== 'all' || statusFilter !== 'all';

  return (
    <div className="w-full h-full flex flex-col bg-slate-50/70">
      <div className="w-full max-w-[1440px] mx-auto px-4 sm:px-6 py-5 flex flex-col gap-5">
        {/* Top Header */}
        <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3">
          <div>
            <h1 className="text-xl sm:text-2xl font-bold text-slate-900 tracking-tight">
              Quản Lý Đầu Tư
            </h1>
            <p className="text-sm text-slate-500 mt-0.5">
              Theo dõi các lần gửi tiền sinh lời · Lãi suất chuẩn 3%/tháng (100 triệu = 3 triệu/tháng)
            </p>
          </div>
          <button
            type="button"
            onClick={openAddModal}
            className="inline-flex items-center justify-center gap-2 px-4 py-2.5 rounded-lg bg-teal-600 hover:bg-teal-700 text-white text-sm font-semibold shadow-sm transition-colors whitespace-nowrap shrink-0 cursor-pointer"
          >
            <Plus className="w-4 h-4" />
            Thêm tiền gửi mới
          </button>
        </div>

        {/* Summary KPI Strip — flat hairline-bordered grid, zero pills, tabular numerals */}
        <div className="grid grid-cols-2 lg:grid-cols-4 bg-white border border-slate-200 rounded-xl divide-y lg:divide-y-0 lg:divide-x divide-slate-200 overflow-hidden">
          <div className="p-4">
            <div className="text-xs font-medium text-slate-500 uppercase tracking-wider">
              Vốn đang gửi
            </div>
            <div className="mt-1.5 text-xl sm:text-2xl font-bold text-slate-900 font-mono tabular-nums">
              {formatCurrency(summary.activePrincipal)}
              <span className="text-xs font-sans font-normal text-slate-400 ml-1">đ</span>
            </div>
            <div className="mt-1 text-xs text-slate-500">
              {summary.activeCount} khoản đang hoạt động
            </div>
          </div>

          <div className="p-4">
            <div className="text-xs font-medium text-slate-500 uppercase tracking-wider">
              Lợi nhuận dự kiến
            </div>
            <div className="mt-1.5 text-xl sm:text-2xl font-bold text-teal-700 font-mono tabular-nums">
              +{formatCurrency(summary.pendingProfit)}
              <span className="text-xs font-sans font-normal text-teal-600/70 ml-1">đ</span>
            </div>
            <div className="mt-1 text-xs text-slate-500">
              {summary.pendingCount} khoản chờ nhận lãi
            </div>
          </div>

          <div className="p-4">
            <div className="text-xs font-medium text-slate-500 uppercase tracking-wider">
              Lợi nhuận đã thu
            </div>
            <div className="mt-1.5 text-xl sm:text-2xl font-bold text-emerald-700 font-mono tabular-nums">
              +{formatCurrency(summary.receivedProfit)}
              <span className="text-xs font-sans font-normal text-emerald-600/70 ml-1">đ</span>
            </div>
            <div className="mt-1 text-xs text-slate-500">
              Từ các khoản đã chốt lãi
            </div>
          </div>

          <div className="p-4">
            <div className="text-xs font-medium text-slate-500 uppercase tracking-wider">
              Tổng số lần gửi
            </div>
            <div className="mt-1.5 text-xl sm:text-2xl font-bold text-slate-900 font-mono tabular-nums">
              {filteredInvestments.length}
            </div>
            <div className="mt-1 text-xs text-slate-500">
              {summary.activeCount} hoạt động · {summary.withdrawnCount} đã rút toàn bộ
            </div>
          </div>
        </div>

        {/* Main Table Surface */}
        <div className="bg-white border border-slate-200 rounded-xl overflow-hidden flex flex-col">
          {/* Filter Toolbar */}
          <div className="px-4 py-3 border-b border-slate-200 flex flex-wrap items-center justify-between gap-3 bg-white">
            <div className="flex flex-wrap items-center gap-2.5">
              {/* Segmented Filter Mode */}
              <div className="inline-flex items-center p-0.5 bg-slate-100 rounded-lg border border-slate-200/80">
                {(
                  [
                    { key: 'all', label: 'Tất cả' },
                    { key: 'week', label: 'Theo tuần' },
                    { key: 'month', label: 'Theo tháng' }
                  ] as const
                ).map((tab) => (
                  <button
                    key={tab.key}
                    type="button"
                    onClick={() => setFilterMode(tab.key)}
                    className={`px-3 py-1.5 text-xs font-semibold rounded-md transition-colors whitespace-nowrap shrink-0 cursor-pointer ${
                      filterMode === tab.key
                        ? 'bg-white text-slate-900 shadow-xs'
                        : 'text-slate-600 hover:text-slate-900'
                    }`}
                  >
                    {tab.label}
                  </button>
                ))}
              </div>

              {/* Week Navigator */}
              {filterMode === 'week' && (
                <div className="inline-flex items-center gap-1 border border-slate-200 rounded-lg px-1.5 py-1 bg-slate-50/70">
                  <button
                    type="button"
                    onClick={() => shiftWeek(-1)}
                    className="p-1 text-slate-500 hover:text-slate-900 hover:bg-white rounded transition-colors cursor-pointer"
                    title="Tuần trước"
                  >
                    <ChevronLeft className="w-4 h-4" />
                  </button>
                  <span className="px-2 text-xs font-medium text-slate-700 font-mono tabular-nums whitespace-nowrap">
                    {formatDateVN(weekBounds.startISO)} – {formatDateVN(weekBounds.endISO)}
                  </span>
                  <button
                    type="button"
                    onClick={() => shiftWeek(1)}
                    className="p-1 text-slate-500 hover:text-slate-900 hover:bg-white rounded transition-colors cursor-pointer"
                    title="Tuần sau"
                  >
                    <ChevronRight className="w-4 h-4" />
                  </button>
                  <button
                    type="button"
                    onClick={() => setWeekAnchor(new Date())}
                    className="ml-1 px-2 py-0.5 text-xs font-medium text-teal-700 hover:bg-teal-50 rounded transition-colors whitespace-nowrap cursor-pointer"
                  >
                    Tuần này
                  </button>
                </div>
              )}

              {/* Month / Year Picker */}
              {filterMode === 'month' && (
                <div className="inline-flex items-center gap-1.5">
                  <select
                    value={selectedMonth}
                    onChange={(e) => setSelectedMonth(Number(e.target.value))}
                    className="h-8 px-2.5 text-xs font-medium text-slate-700 bg-white border border-slate-200 rounded-lg focus:outline-none focus:ring-2 focus:ring-teal-500/30 focus:border-teal-500"
                  >
                    {Array.from({ length: 12 }, (_, idx) => idx + 1).map((m) => (
                      <option key={m} value={m}>
                        Tháng {m}
                      </option>
                    ))}
                  </select>
                  <select
                    value={selectedYear}
                    onChange={(e) => setSelectedYear(Number(e.target.value))}
                    className="h-8 px-2.5 text-xs font-medium text-slate-700 bg-white border border-slate-200 rounded-lg focus:outline-none focus:ring-2 focus:ring-teal-500/30 focus:border-teal-500 font-mono"
                  >
                    {availableYears.map((y) => (
                      <option key={y} value={y}>
                        {y}
                      </option>
                    ))}
                  </select>
                  <button
                    type="button"
                    onClick={() => {
                      const now = new Date();
                      setSelectedMonth(now.getMonth() + 1);
                      setSelectedYear(now.getFullYear());
                    }}
                    className="px-2 py-1 text-xs font-medium text-teal-700 hover:bg-teal-50 rounded-md transition-colors whitespace-nowrap cursor-pointer"
                  >
                    Tháng này
                  </button>
                </div>
              )}

              {/* Date criterion when filtering by week or month */}
              {filterMode !== 'all' && (
                <select
                  value={dateFieldFilter}
                  onChange={(e) => setDateFieldFilter(e.target.value as DateFieldFilter)}
                  className="h-8 px-2.5 text-xs font-medium text-slate-600 bg-white border border-slate-200 rounded-lg focus:outline-none focus:ring-2 focus:ring-teal-500/30 focus:border-teal-500"
                  title="Lọc theo tiêu chí ngày"
                >
                  <option value="depositDate">Lọc theo ngày gửi</option>
                  <option value="collectionDate">Lọc theo ngày thu</option>
                </select>
              )}
            </div>

            <div className="flex items-center gap-2">
              <select
                value={statusFilter}
                onChange={(e) => setStatusFilter(e.target.value as 'all' | InvestmentStatus)}
                className="h-8 px-2.5 text-xs font-medium text-slate-700 bg-white border border-slate-200 rounded-lg focus:outline-none focus:ring-2 focus:ring-teal-500/30 focus:border-teal-500"
              >
                <option value="all">Tất cả trạng thái</option>
                {STATUS_OPTIONS.map((opt) => (
                  <option key={opt.value} value={opt.value}>
                    {opt.label}
                  </option>
                ))}
              </select>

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
          </div>

          {/* Data Table */}
          {filteredInvestments.length === 0 ? (
            <div className="py-16 px-6 text-center flex flex-col items-center justify-center">
              <div className="w-11 h-11 rounded-xl bg-slate-100 text-slate-400 flex items-center justify-center mb-3">
                <PiggyBank className="w-5 h-5" />
              </div>
              <p className="text-sm font-semibold text-slate-800">
                {investments.length === 0
                  ? 'Chưa có khoản gửi tiền sinh lời nào'
                  : 'Không có khoản đầu tư nào phù hợp bộ lọc'}
              </p>
              <p className="text-xs text-slate-500 mt-1 max-w-sm">
                {investments.length === 0
                  ? 'Nhấn "Thêm tiền gửi mới" để ghi nhận lần gửi đầu tiên và theo dõi lợi nhuận dự kiến.'
                  : 'Thử thay đổi khoảng thời gian theo tuần/tháng hoặc đặt lại bộ lọc trạng thái.'}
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
                    Thêm tiền gửi mới
                  </button>
                )}
              </div>
            </div>
          ) : (
            <div className="overflow-x-auto">
              <table className="w-full text-sm border-collapse min-w-[860px]">
                <thead>
                  <tr className="bg-slate-50/90 border-b border-slate-200 text-left text-xs font-semibold text-slate-500 uppercase tracking-wider">
                    <th className="py-3 px-4 w-14 text-center">STT</th>
                    <th className="py-3 px-4 whitespace-nowrap">Ngày gửi</th>
                    <th className="py-3 px-4 text-right whitespace-nowrap">Số tiền gửi</th>
                    <th className="py-3 px-4 whitespace-nowrap">Ngày thu</th>
                    <th className="py-3 px-4 text-right whitespace-nowrap">Lợi nhuận</th>
                    <th className="py-3 px-4 whitespace-nowrap">Trạng thái</th>
                    <th className="py-3 px-4">Ghi chú</th>
                    <th className="py-3 px-4 text-right whitespace-nowrap w-40">Thao tác</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-slate-100">
                  {paginatedInvestments.map((item, idx) => {
                    const rowNumber = (safePage - 1) * ITEMS_PER_PAGE + idx + 1;
                    const isWithdrawn = item.status === 'withdrawn';
                    const isReceived = item.status === 'interest_received';
                    const isOverdue =
                      item.status === 'pending' &&
                      item.collectionDate &&
                      item.collectionDate <= getTodayISO();

                    return (
                      <tr
                        key={item.id}
                        className={`transition-colors ${
                          isWithdrawn
                            ? 'bg-slate-100/90 text-slate-400 hover:bg-slate-100'
                            : 'bg-white text-slate-800 hover:bg-slate-50/80'
                        }`}
                      >
                        <td className="py-3 px-4 text-center font-mono text-xs tabular-nums text-slate-400">
                          {rowNumber}
                        </td>

                        <td className="py-3 px-4 font-mono text-xs sm:text-sm tabular-nums whitespace-nowrap">
                          {formatDateVN(item.depositDate)}
                        </td>

                        <td
                          className={`py-3 px-4 text-right font-mono text-xs sm:text-sm tabular-nums whitespace-nowrap font-semibold ${
                            isWithdrawn ? 'text-slate-400 line-through decoration-slate-300' : 'text-slate-900'
                          }`}
                        >
                          {formatCurrency(item.amount)} đ
                        </td>

                        <td className="py-3 px-4 whitespace-nowrap">
                          <div className="flex items-center gap-1.5">
                            <span
                              className={`font-mono text-xs sm:text-sm tabular-nums ${
                                isWithdrawn
                                  ? 'text-slate-400'
                                  : isOverdue
                                  ? 'text-amber-700 font-semibold'
                                  : 'text-slate-800'
                              }`}
                            >
                              {formatDateVN(item.collectionDate)}
                            </span>
                            <span className="text-xs text-slate-400">
                              · {getTermLabel(item.term)}
                            </span>
                          </div>
                        </td>

                        <td
                          className={`py-3 px-4 text-right font-mono text-xs sm:text-sm tabular-nums whitespace-nowrap font-semibold ${
                            isWithdrawn
                              ? 'text-slate-400'
                              : isReceived
                              ? 'text-emerald-700'
                              : 'text-teal-700'
                          }`}
                        >
                          +{formatCurrency(item.expectedProfit)} đ
                        </td>

                        <td className="py-3 px-4 whitespace-nowrap">
                          <select
                            value={item.status}
                            onChange={(e) =>
                              handleInlineStatusChange(item.id, e.target.value as InvestmentStatus)
                            }
                            aria-label="Trạng thái khoản gửi"
                            className={`text-xs font-medium rounded-md border px-2 py-1 focus:outline-none focus:ring-2 focus:ring-teal-500/30 transition-colors cursor-pointer ${
                              isWithdrawn
                                ? 'bg-slate-200/70 border-slate-300 text-slate-500'
                                : isReceived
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

                        <td
                          className={`py-3 px-4 text-xs max-w-[220px] truncate ${
                            isWithdrawn ? 'text-slate-400' : 'text-slate-600'
                          }`}
                          title={item.note || ''}
                        >
                          {item.note || <span className="text-slate-300">—</span>}
                        </td>

                        <td className="py-3 px-4 text-right whitespace-nowrap">
                          <div className="inline-flex items-center justify-end gap-1">
                            <button
                              type="button"
                              onClick={() => openReinvestModal(item)}
                              title="Tiếp tục gửi thêm"
                              className={`inline-flex items-center gap-1 px-2 py-1 text-xs font-medium rounded-md transition-colors cursor-pointer ${
                                isWithdrawn
                                  ? 'text-slate-500 hover:text-teal-700 hover:bg-white'
                                  : 'text-teal-700 hover:bg-teal-50'
                              }`}
                            >
                              <Repeat className="w-3.5 h-3.5" />
                              <span>Gửi tiếp</span>
                            </button>
                            <button
                              type="button"
                              onClick={() => openEditModal(item)}
                              title="Sửa khoản gửi"
                              className="p-1.5 text-slate-500 hover:text-slate-900 hover:bg-slate-100 rounded-md transition-colors cursor-pointer"
                            >
                              <Pencil className="w-3.5 h-3.5" />
                            </button>
                            <button
                              type="button"
                              onClick={() => handleDelete(item)}
                              title="Xoá khoản gửi"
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

                {/* Footer Summary: Tổng kết lợi nhuận dự kiến ở cuối bảng */}
                <tfoot>
                  <tr className="bg-slate-50 border-t-2 border-slate-200">
                    <td colSpan={2} className="py-3.5 px-4 text-xs font-bold uppercase tracking-wider text-slate-700">
                      Tổng kết ({filteredInvestments.length} khoản)
                    </td>
                    <td className="py-3.5 px-4 text-right whitespace-nowrap">
                      <div className="font-mono text-sm font-bold text-slate-900 tabular-nums">
                        {formatCurrency(summary.activePrincipal)} đ
                      </div>
                      <div className="text-[11px] text-slate-500 font-normal">
                        Vốn đang gửi (chưa rút)
                      </div>
                    </td>
                    <td className="py-3.5 px-4 text-xs text-slate-500 whitespace-nowrap">
                      Lợi nhuận dự kiến
                    </td>
                    <td className="py-3.5 px-4 text-right whitespace-nowrap">
                      <div className="font-mono text-sm font-bold text-teal-700 tabular-nums">
                        +{formatCurrency(summary.pendingProfit)} đ
                      </div>
                      <div className="text-[11px] text-slate-500 font-normal">
                        Chờ nhận · Đã thu +{formatCurrency(summary.receivedProfit)} đ
                      </div>
                    </td>
                    <td colSpan={3} className="py-3.5 px-4 text-right text-xs text-slate-500">
                      Tổng lãi chưa rút:{' '}
                      <span className="font-mono font-semibold text-slate-800 tabular-nums">
                        +{formatCurrency(summary.activeExpectedProfit)} đ
                      </span>
                    </td>
                  </tr>
                </tfoot>
              </table>
            </div>
          )}

          {/* Pagination Footer (10 rows per page) */}
          {filteredInvestments.length > 0 && (
            <div className="px-4 py-3 border-t border-slate-200 bg-white flex flex-col sm:flex-row items-center justify-between gap-3">
              <div className="text-xs text-slate-500 tabular-nums">
                Hiển thị{' '}
                <span className="font-semibold text-slate-800">
                  {(safePage - 1) * ITEMS_PER_PAGE + 1}–
                  {Math.min(safePage * ITEMS_PER_PAGE, filteredInvestments.length)}
                </span>{' '}
                trong tổng số{' '}
                <span className="font-semibold text-slate-800">{filteredInvestments.length}</span>{' '}
                lần gửi (10 dòng/trang)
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

      {/* Add / Edit / Reinvest Modal */}
      {isModalOpen && (
        <div
          className="fixed inset-0 z-50 bg-slate-900/45 backdrop-blur-[2px] flex items-center justify-center p-4"
          onClick={() => setIsModalOpen(false)}
        >
          <div
            className="w-full max-w-lg bg-white rounded-xl border border-slate-200 shadow-2xl overflow-hidden"
            onClick={(e) => e.stopPropagation()}
          >
            {/* Modal Header */}
            <div className="px-5 py-4 border-b border-slate-200 flex items-center justify-between">
              <div>
                <h2 className="text-base font-bold text-slate-900">
                  {modalMode === 'edit'
                    ? 'Chỉnh sửa khoản gửi tiền'
                    : modalMode === 'reinvest'
                    ? 'Tiếp tục gửi thêm'
                    : 'Thêm tiền gửi mới'}
                </h2>
                <p className="text-xs text-slate-500 mt-0.5">
                  Lợi nhuận tự động tính theo mức 100 triệu / 1 tháng = 3 triệu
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
              {/* Reinvest Reference Strip */}
              {modalMode === 'reinvest' && sourceRecord && (
                <div className="p-3 rounded-lg bg-slate-50 border border-slate-200 text-xs space-y-2">
                  <div className="flex items-center justify-between text-slate-600">
                    <span>
                      Khoản trước: <strong className="text-slate-800">{formatDateVN(sourceRecord.depositDate)}</strong> ·{' '}
                      {getTermLabel(sourceRecord.term)}
                    </span>
                    <span className="font-mono font-semibold text-slate-800 tabular-nums">
                      {formatCurrency(sourceRecord.amount)} đ
                    </span>
                  </div>
                  <div className="flex flex-wrap items-center gap-1.5 pt-1">
                    <button
                      type="button"
                      onClick={() => setAmountInput(formatCurrency(sourceRecord.amount))}
                      className="px-2 py-1 bg-white border border-slate-200 hover:border-teal-500 hover:text-teal-700 rounded text-[11px] font-medium text-slate-700 transition-colors cursor-pointer"
                    >
                      Giữ nguyên gốc ({formatCurrency(sourceRecord.amount)})
                    </button>
                    <button
                      type="button"
                      onClick={() =>
                        setAmountInput(
                          formatCurrency(sourceRecord.amount + sourceRecord.expectedProfit)
                        )
                      }
                      className="px-2 py-1 bg-white border border-slate-200 hover:border-teal-500 hover:text-teal-700 rounded text-[11px] font-medium text-slate-700 transition-colors cursor-pointer"
                    >
                      Gốc + Lãi ({formatCurrency(sourceRecord.amount + sourceRecord.expectedProfit)})
                    </button>
                    <button
                      type="button"
                      onClick={() => setAmountInput('')}
                      className="px-2 py-1 bg-white border border-slate-200 hover:border-teal-500 hover:text-teal-700 rounded text-[11px] font-medium text-slate-700 transition-colors cursor-pointer"
                    >
                      Nhập số mới
                    </button>
                  </div>
                </div>
              )}

              {/* Row 1: Deposit Date & Term */}
              <div className="grid grid-cols-1 sm:grid-cols-2 gap-3.5">
                <div>
                  <div className="flex items-center justify-between mb-1">
                    <label className="block text-xs font-semibold text-slate-700">
                      Ngày gửi
                    </label>
                    {modalMode === 'reinvest' && depositDate !== getTodayISO() && (
                      <button
                        type="button"
                        onClick={() => setDepositDate(getTodayISO())}
                        className="text-[11px] font-medium text-teal-700 hover:underline cursor-pointer"
                      >
                        Dùng hôm nay
                      </button>
                    )}
                  </div>
                  <div className="relative">
                    <input
                      type="date"
                      required
                      value={depositDate}
                      onChange={(e) => setDepositDate(e.target.value)}
                      className="w-full h-10 px-3 text-sm text-slate-900 bg-white border border-slate-200 rounded-lg focus:outline-none focus:ring-2 focus:ring-teal-500/30 focus:border-teal-500 font-mono"
                    />
                  </div>
                </div>

                <div>
                  <label className="block text-xs font-semibold text-slate-700 mb-1">
                    Kỳ hạn (Ngày thu)
                  </label>
                  <select
                    value={term}
                    onChange={(e) => setTerm(e.target.value as InvestmentTerm)}
                    className="w-full h-10 px-3 text-sm text-slate-900 bg-white border border-slate-200 rounded-lg focus:outline-none focus:ring-2 focus:ring-teal-500/30 focus:border-teal-500"
                  >
                    {TERM_OPTIONS.map((opt) => (
                      <option key={opt.value} value={opt.value}>
                        {opt.label}
                      </option>
                    ))}
                  </select>
                </div>
              </div>

              {/* Row 2: Amount */}
              <div>
                <div className="flex items-center justify-between mb-1">
                  <label className="block text-xs font-semibold text-slate-700">
                    Số tiền gửi (VND)
                  </label>
                  <div className="flex items-center gap-1">
                    {[50_000_000, 100_000_000, 200_000_000].map((preset) => (
                      <button
                        key={preset}
                        type="button"
                        onClick={() => setAmountInput(formatCurrency(preset))}
                        className="px-1.5 py-0.5 text-[11px] font-medium text-slate-500 hover:text-teal-700 hover:bg-teal-50 rounded transition-colors cursor-pointer"
                      >
                        {preset / 1_000_000}tr
                      </button>
                    ))}
                  </div>
                </div>
                <input
                  type="text"
                  inputMode="numeric"
                  required
                  placeholder="Ví dụ: 100.000.000"
                  value={amountInput}
                  onChange={(e) => setAmountInput(formatInputAmount(e.target.value))}
                  className="w-full h-10 px-3 text-sm font-mono font-semibold text-slate-900 bg-white border border-slate-200 rounded-lg focus:outline-none focus:ring-2 focus:ring-teal-500/30 focus:border-teal-500 tabular-nums"
                />
              </div>

              {/* Computed Preview Box */}
              <div className="grid grid-cols-2 gap-3 p-3.5 rounded-lg bg-teal-50/50 border border-teal-200/70">
                <div>
                  <div className="text-[11px] font-medium text-slate-500 flex items-center gap-1">
                    <Calendar className="w-3.5 h-3.5 text-teal-600" />
                    Ngày thu dự kiến
                  </div>
                  <div className="mt-1 text-sm font-bold text-slate-900 font-mono tabular-nums">
                    {previewCollectionDate ? formatDateVN(previewCollectionDate) : '—'}
                  </div>
                </div>
                <div className="text-right">
                  <div className="text-[11px] font-medium text-slate-500">
                    Lợi nhuận dự kiến ({getTermLabel(term)})
                  </div>
                  <div className="mt-1 text-sm font-bold text-teal-700 font-mono tabular-nums">
                    +{formatCurrency(previewProfit)} đ
                  </div>
                </div>
              </div>

              {/* Row 3: Status & Note */}
              <div className="grid grid-cols-1 sm:grid-cols-2 gap-3.5">
                <div>
                  <label className="block text-xs font-semibold text-slate-700 mb-1">
                    Trạng thái
                  </label>
                  <select
                    value={status}
                    onChange={(e) => setStatus(e.target.value as InvestmentStatus)}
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
                    placeholder="VD: Gửi đợt 1, tái tục..."
                    className="w-full h-10 px-3 text-sm text-slate-900 bg-white border border-slate-200 rounded-lg focus:outline-none focus:ring-2 focus:ring-teal-500/30 focus:border-teal-500"
                  />
                </div>
              </div>

              {/* Optional toggle when reinvesting from a pending record */}
              {modalMode === 'reinvest' && sourceRecord?.status === 'pending' && (
                <label className="flex items-center gap-2 text-xs text-slate-700 cursor-pointer select-none pt-1">
                  <input
                    type="checkbox"
                    checked={markSourceInterestReceived}
                    onChange={(e) => setMarkSourceInterestReceived(e.target.checked)}
                    className="w-4 h-4 rounded border-slate-300 text-teal-600 focus:ring-teal-500"
                  />
                  <span>
                    Đồng thời chuyển khoản trước ({formatDateVN(sourceRecord.depositDate)}) sang{' '}
                    <strong>Đã thu lãi</strong>
                  </span>
                </label>
              )}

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
                  {modalMode === 'edit'
                    ? 'Lưu thay đổi'
                    : modalMode === 'reinvest'
                    ? 'Xác nhận gửi tiếp'
                    : 'Thêm khoản gửi'}
                </button>
              </div>
            </form>
          </div>
        </div>
      )}
    </div>
  );
};
