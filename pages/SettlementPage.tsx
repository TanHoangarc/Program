import React, { useState, useMemo, useEffect, useRef } from 'react';
import {
  Plus,
  Pencil,
  Trash2,
  FileText,
  Upload,
  Download,
  Eye,
  Search,
  ChevronLeft,
  ChevronRight,
  X,
  Check,
  RotateCcw,
  Loader2,
  Receipt
} from 'lucide-react';
import { SettlementRecord, SettlementStatus } from '../types';
import { formatDateVN, getPaginationRange } from '../utils';
import { useNotification } from '../contexts/NotificationContext';

interface SettlementPageProps {
  settlements: SettlementRecord[];
  onUpdateSettlements: (items: SettlementRecord[]) => void;
  employeeSuggestions?: string[];
}

const ITEMS_PER_PAGE = 10;
const REMOTE_BACKEND_URL = 'https://api.kimberry.id.vn';

const STATUS_OPTIONS: { value: SettlementStatus; label: string }[] = [
  { value: 'unsettled', label: 'Chưa quyết toán' },
  { value: 'settled', label: 'Đã quyết toán' }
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

const readFileAsDataUrl = (file: File): Promise<string> =>
  new Promise((resolve, reject) => {
    const reader = new FileReader();
    reader.onload = () => resolve(String(reader.result || ''));
    reader.onerror = () => reject(new Error('Không thể đọc tệp PDF'));
    reader.readAsDataURL(file);
  });

export const SettlementPage: React.FC<SettlementPageProps> = ({
  settlements,
  onUpdateSettlements,
  employeeSuggestions = []
}) => {
  const { confirm, alert } = useNotification();
  const fileInputRef = useRef<HTMLInputElement | null>(null);

  // Filter & pagination state
  const [searchTerm, setSearchTerm] = useState('');
  const [statusFilter, setStatusFilter] = useState<'all' | SettlementStatus>('all');
  const [employeeFilter, setEmployeeFilter] = useState<string>('all');
  const [currentPage, setCurrentPage] = useState<number>(1);

  // Form modal state
  const [isModalOpen, setIsModalOpen] = useState(false);
  const [editingId, setEditingId] = useState<string | null>(null);
  const [content, setContent] = useState('');
  const [amountInput, setAmountInput] = useState('');
  const [date, setDate] = useState(getTodayISO);
  const [employee, setEmployee] = useState('');
  const [status, setStatus] = useState<SettlementStatus>('unsettled');
  const [pdfFileName, setPdfFileName] = useState('');
  const [pdfUrl, setPdfUrl] = useState('');
  const [isUploadingPdf, setIsUploadingPdf] = useState(false);

  // In-app PDF preview modal state
  const [previewPdf, setPreviewPdf] = useState<{ fileName: string; url: string } | null>(null);

  // Distinct employee options for filter & datalist
  const knownEmployees = useMemo(() => {
    const set = new Set<string>();
    employeeSuggestions.forEach((name) => {
      const clean = name.trim();
      if (clean) set.add(clean);
    });
    settlements.forEach((item) => {
      const clean = (item.employee || '').trim();
      if (clean) set.add(clean);
    });
    return Array.from(set).sort((a, b) => a.localeCompare(b, 'vi'));
  }, [settlements, employeeSuggestions]);

  const filterEmployeeOptions = useMemo(() => {
    const set = new Set<string>();
    settlements.forEach((item) => {
      const clean = (item.employee || '').trim();
      if (clean) set.add(clean);
    });
    return Array.from(set).sort((a, b) => a.localeCompare(b, 'vi'));
  }, [settlements]);

  // Sort newest first & filter
  const filteredSettlements = useMemo(() => {
    const sorted = [...settlements].sort((a, b) => {
      const dateCmp = (b.date || '').localeCompare(a.date || '');
      if (dateCmp !== 0) return dateCmp;
      return (b.createdAt || b.id).localeCompare(a.createdAt || a.id);
    });

    const q = searchTerm.trim().toLowerCase();

    return sorted.filter((item) => {
      if (statusFilter !== 'all' && item.status !== statusFilter) return false;
      if (employeeFilter !== 'all' && (item.employee || '').trim() !== employeeFilter) return false;
      if (q) {
        const haystack = [item.content, item.employee, item.pdfFileName, formatDateVN(item.date)]
          .filter(Boolean)
          .join(' ')
          .toLowerCase();
        if (!haystack.includes(q)) return false;
      }
      return true;
    });
  }, [settlements, searchTerm, statusFilter, employeeFilter]);

  useEffect(() => {
    setCurrentPage(1);
  }, [searchTerm, statusFilter, employeeFilter]);

  // Pagination (10 rows per page)
  const totalPages = Math.max(1, Math.ceil(filteredSettlements.length / ITEMS_PER_PAGE));
  const safePage = Math.min(currentPage, totalPages);
  const paginatedSettlements = useMemo(() => {
    const startIdx = (safePage - 1) * ITEMS_PER_PAGE;
    return filteredSettlements.slice(startIdx, startIdx + ITEMS_PER_PAGE);
  }, [filteredSettlements, safePage]);

  const paginationRange = useMemo(
    () => (totalPages > 1 ? getPaginationRange(safePage, totalPages) : [1]),
    [safePage, totalPages]
  );

  // Summary metrics
  const summary = useMemo(() => {
    let totalAmount = 0;
    let unsettledAmount = 0;
    let settledAmount = 0;
    let unsettledCount = 0;
    let settledCount = 0;
    let pdfCount = 0;

    filteredSettlements.forEach((item) => {
      const amt = item.amount || 0;
      totalAmount += amt;
      if (item.status === 'settled') {
        settledAmount += amt;
        settledCount += 1;
      } else {
        unsettledAmount += amt;
        unsettledCount += 1;
      }
      if (item.pdfUrl) pdfCount += 1;
    });

    return {
      totalAmount,
      unsettledAmount,
      settledAmount,
      unsettledCount,
      settledCount,
      pdfCount
    };
  }, [filteredSettlements]);

  // Escape key closes active modal
  useEffect(() => {
    if (!isModalOpen && !previewPdf) return;
    const handleKeyDown = (e: KeyboardEvent) => {
      if (e.key === 'Escape') {
        if (previewPdf) setPreviewPdf(null);
        else if (isModalOpen) setIsModalOpen(false);
      }
    };
    window.addEventListener('keydown', handleKeyDown);
    return () => window.removeEventListener('keydown', handleKeyDown);
  }, [isModalOpen, previewPdf]);

  const openAddModal = () => {
    setEditingId(null);
    setContent('');
    setAmountInput('');
    setDate(getTodayISO());
    setEmployee('');
    setStatus('unsettled');
    setPdfFileName('');
    setPdfUrl('');
    setIsModalOpen(true);
  };

  const openEditModal = (record: SettlementRecord) => {
    setEditingId(record.id);
    setContent(record.content || '');
    setAmountInput(formatCurrency(record.amount));
    setDate(record.date || getTodayISO());
    setEmployee(record.employee || '');
    setStatus(record.status || 'unsettled');
    setPdfFileName(record.pdfFileName || '');
    setPdfUrl(record.pdfUrl || '');
    setIsModalOpen(true);
  };

  const handlePdfFileSelect = async (file: File | null | undefined) => {
    if (!file) return;
    const isPdf =
      file.type === 'application/pdf' || file.name.toLowerCase().endsWith('.pdf');
    if (!isPdf) {
      await alert('Vui lòng chỉ tải lên tệp định dạng PDF (.pdf).', 'Định dạng không hợp lệ');
      if (fileInputRef.current) fileInputRef.current.value = '';
      return;
    }

    if (file.size > 25 * 1024 * 1024) {
      await alert('Dung lượng tệp PDF tối đa là 25MB.', 'Tệp quá lớn');
      if (fileInputRef.current) fileInputRef.current.value = '';
      return;
    }

    setIsUploadingPdf(true);
    try {
      // 1. Try local Express upload endpoint first (same-origin)
      const localForm = new FormData();
      localForm.append('file', file);
      let uploadedUrl = '';
      let uploadedName = file.name;

      try {
        const res = await fetch('/api/upload-settlement', {
          method: 'POST',
          body: localForm
        });
        if (res.ok) {
          const data = await res.json();
          if (data?.success && data?.url) {
            uploadedUrl = data.url;
            uploadedName = data.fileName || file.name;
          }
        }
      } catch {
        // Fallback below
      }

      // 2. Fallback to remote Kimberry backend if same-origin endpoint unavailable
      if (!uploadedUrl) {
        try {
          const remoteForm = new FormData();
          const safeRemoteName = `${Date.now()}_${file.name.replace(/[/\\?%*:|"<>]/g, '-')}`;
          remoteForm.append('folderPath', 'Settlement');
          remoteForm.append('fileName', safeRemoteName);
          remoteForm.append('file', file);
          const res = await fetch(`${REMOTE_BACKEND_URL}/upload-file`, {
            method: 'POST',
            body: remoteForm
          });
          if (res.ok) {
            const data = await res.json();
            if (data?.success && data?.url) {
              uploadedUrl = data.url.startsWith('http')
                ? data.url
                : `${REMOTE_BACKEND_URL}${data.url.startsWith('/') ? '' : '/'}${data.url}`;
              uploadedName = file.name;
            }
          }
        } catch {
          // Fallback below
        }
      }

      // 3. Offline fallback: inline Data URL for small PDFs (<= 4MB)
      if (!uploadedUrl) {
        if (file.size <= 4 * 1024 * 1024) {
          uploadedUrl = await readFileAsDataUrl(file);
          uploadedName = file.name;
        } else {
          await alert(
            'Không thể tải tệp PDF lên máy chủ. Vui lòng thử lại với tệp nhỏ hơn 4MB hoặc kiểm tra kết nối.',
            'Lỗi tải tệp'
          );
          return;
        }
      }

      setPdfFileName(uploadedName);
      setPdfUrl(uploadedUrl);
    } finally {
      setIsUploadingPdf(false);
      if (fileInputRef.current) fileInputRef.current.value = '';
    }
  };

  const handleSave = async (e: React.FormEvent) => {
    e.preventDefault();
    const trimmedContent = content.trim();
    const parsedAmount = parseInputAmount(amountInput);
    const trimmedEmployee = employee.trim();

    if (!trimmedContent) {
      await alert('Vui lòng nhập nội dung hoá đơn cần quyết toán.', 'Thiếu thông tin');
      return;
    }
    if (parsedAmount <= 0) {
      await alert('Vui lòng nhập số tiền lớn hơn 0.', 'Thiếu thông tin');
      return;
    }
    if (!date) {
      await alert('Vui lòng chọn ngày hoá đơn.', 'Thiếu thông tin');
      return;
    }
    if (!trimmedEmployee) {
      await alert('Vui lòng nhập tên nhân viên.', 'Thiếu thông tin');
      return;
    }

    if (editingId) {
      const updated = settlements.map((item) =>
        item.id === editingId
          ? {
              ...item,
              content: trimmedContent,
              amount: parsedAmount,
              date,
              employee: trimmedEmployee,
              status,
              pdfFileName: pdfFileName || undefined,
              pdfUrl: pdfUrl || undefined
            }
          : item
      );
      onUpdateSettlements(updated);
    } else {
      const newRecord: SettlementRecord = {
        id: `stl_${Date.now()}_${Math.random().toString(36).slice(2, 7)}`,
        content: trimmedContent,
        amount: parsedAmount,
        date,
        employee: trimmedEmployee,
        status,
        pdfFileName: pdfFileName || undefined,
        pdfUrl: pdfUrl || undefined,
        createdAt: new Date().toISOString()
      };
      onUpdateSettlements([newRecord, ...settlements]);
    }

    setIsModalOpen(false);
  };

  const handleDelete = async (record: SettlementRecord) => {
    const ok = await confirm(
      `Bạn có chắc chắn muốn xoá hoá đơn "${record.content}" (${formatCurrency(record.amount)} đ)?`,
      'Xác nhận xoá hoá đơn quyết toán'
    );
    if (!ok) return;
    onUpdateSettlements(settlements.filter((item) => item.id !== record.id));
  };

  const handleInlineStatusChange = (id: string, nextStatus: SettlementStatus) => {
    const updated = settlements.map((item) =>
      item.id === id ? { ...item, status: nextStatus } : item
    );
    onUpdateSettlements(updated);
  };

  const resetFilters = () => {
    setSearchTerm('');
    setStatusFilter('all');
    setEmployeeFilter('all');
  };

  const isFiltered =
    searchTerm.trim() !== '' || statusFilter !== 'all' || employeeFilter !== 'all';

  return (
    <div className="w-full h-full flex flex-col bg-slate-50/70">
      <div className="w-full max-w-[1440px] mx-auto px-4 sm:px-6 py-5 flex flex-col gap-5">
        {/* Top Header */}
        <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3">
          <div>
            <h1 className="text-xl sm:text-2xl font-bold text-slate-900 tracking-tight">
              Quản Lý Quyết Toán
            </h1>
            <p className="text-sm text-slate-500 mt-0.5">
              Danh sách các hoá đơn cần quyết toán · Lưu trữ chứng từ PDF theo nhân viên
            </p>
          </div>
          <button
            type="button"
            onClick={openAddModal}
            className="inline-flex items-center justify-center gap-2 px-4 py-2.5 rounded-lg bg-teal-600 hover:bg-teal-700 text-white text-sm font-semibold shadow-sm transition-colors whitespace-nowrap shrink-0 cursor-pointer"
          >
            <Plus className="w-4 h-4" />
            Thêm hoá đơn quyết toán
          </button>
        </div>

        {/* Summary KPI Strip */}
        <div className="grid grid-cols-2 lg:grid-cols-4 bg-white border border-slate-200 rounded-xl divide-y lg:divide-y-0 lg:divide-x divide-slate-200 overflow-hidden">
          <div className="p-4">
            <div className="text-xs font-medium text-slate-500 uppercase tracking-wider">
              Tổng số tiền
            </div>
            <div className="mt-1.5 text-xl sm:text-2xl font-bold text-slate-900 font-mono tabular-nums">
              {formatCurrency(summary.totalAmount)}
              <span className="text-xs font-sans font-normal text-slate-400 ml-1">đ</span>
            </div>
            <div className="mt-1 text-xs text-slate-500">
              {filteredSettlements.length} hoá đơn trong danh sách
            </div>
          </div>

          <div className="p-4">
            <div className="text-xs font-medium text-slate-500 uppercase tracking-wider">
              Chưa quyết toán
            </div>
            <div className="mt-1.5 text-xl sm:text-2xl font-bold text-amber-700 font-mono tabular-nums">
              {formatCurrency(summary.unsettledAmount)}
              <span className="text-xs font-sans font-normal text-amber-600/70 ml-1">đ</span>
            </div>
            <div className="mt-1 text-xs text-slate-500">
              {summary.unsettledCount} hoá đơn đang chờ
            </div>
          </div>

          <div className="p-4">
            <div className="text-xs font-medium text-slate-500 uppercase tracking-wider">
              Đã quyết toán
            </div>
            <div className="mt-1.5 text-xl sm:text-2xl font-bold text-emerald-700 font-mono tabular-nums">
              {formatCurrency(summary.settledAmount)}
              <span className="text-xs font-sans font-normal text-emerald-600/70 ml-1">đ</span>
            </div>
            <div className="mt-1 text-xs text-slate-500">
              {summary.settledCount} hoá đơn hoàn tất
            </div>
          </div>

          <div className="p-4">
            <div className="text-xs font-medium text-slate-500 uppercase tracking-wider">
              Chứng từ PDF
            </div>
            <div className="mt-1.5 text-xl sm:text-2xl font-bold text-slate-900 font-mono tabular-nums">
              {summary.pdfCount}
              <span className="text-xs font-sans font-normal text-slate-400 ml-1">
                / {filteredSettlements.length}
              </span>
            </div>
            <div className="mt-1 text-xs text-slate-500">
              Hoá đơn đã đính kèm file PDF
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
                  placeholder="Tìm nội dung, nhân viên, file PDF..."
                  className="w-full h-8 pl-9 pr-3 text-xs text-slate-800 bg-white border border-slate-200 rounded-lg focus:outline-none focus:ring-2 focus:ring-teal-500/30 focus:border-teal-500"
                />
              </div>

              {/* Segmented Status Filter */}
              <div className="inline-flex items-center p-0.5 bg-slate-100 rounded-lg border border-slate-200/80">
                {(
                  [
                    { key: 'all', label: 'Tất cả' },
                    { key: 'unsettled', label: 'Chưa quyết toán' },
                    { key: 'settled', label: 'Đã quyết toán' }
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

            <div className="flex items-center gap-2">
              {filterEmployeeOptions.length > 0 && (
                <select
                  value={employeeFilter}
                  onChange={(e) => setEmployeeFilter(e.target.value)}
                  className="h-8 px-2.5 text-xs font-medium text-slate-700 bg-white border border-slate-200 rounded-lg focus:outline-none focus:ring-2 focus:ring-teal-500/30 focus:border-teal-500"
                >
                  <option value="all">Tất cả nhân viên</option>
                  {filterEmployeeOptions.map((emp) => (
                    <option key={emp} value={emp}>
                      {emp}
                    </option>
                  ))}
                </select>
              )}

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
          {filteredSettlements.length === 0 ? (
            <div className="py-16 px-6 text-center flex flex-col items-center justify-center">
              <div className="w-11 h-11 rounded-xl bg-slate-100 text-slate-400 flex items-center justify-center mb-3">
                <Receipt className="w-5 h-5" />
              </div>
              <p className="text-sm font-semibold text-slate-800">
                {settlements.length === 0
                  ? 'Chưa có hoá đơn quyết toán nào'
                  : 'Không có hoá đơn nào phù hợp bộ lọc'}
              </p>
              <p className="text-xs text-slate-500 mt-1 max-w-sm">
                {settlements.length === 0
                  ? 'Nhấn "Thêm hoá đơn quyết toán" để nhập hoá đơn đầu tiên và tải lên chứng từ PDF.'
                  : 'Thử thay đổi từ khoá tìm kiếm, trạng thái hoặc nhân viên.'}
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
                    Thêm hoá đơn quyết toán
                  </button>
                )}
              </div>
            </div>
          ) : (
            <div className="overflow-x-auto">
              <table className="w-full text-sm border-collapse min-w-[880px]">
                <thead>
                  <tr className="bg-slate-50/90 border-b border-slate-200 text-left text-xs font-semibold text-slate-500 uppercase tracking-wider">
                    <th className="py-3 px-4 w-14 text-center">STT</th>
                    <th className="py-3 px-4 whitespace-nowrap">Ngày</th>
                    <th className="py-3 px-4">Nội dung</th>
                    <th className="py-3 px-4 text-right whitespace-nowrap">Số tiền</th>
                    <th className="py-3 px-4 whitespace-nowrap">Nhân viên</th>
                    <th className="py-3 px-4 whitespace-nowrap">File PDF</th>
                    <th className="py-3 px-4 whitespace-nowrap">Trạng thái</th>
                    <th className="py-3 px-4 text-right whitespace-nowrap w-28">Thao tác</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-slate-100">
                  {paginatedSettlements.map((item, idx) => {
                    const rowNumber = (safePage - 1) * ITEMS_PER_PAGE + idx + 1;
                    const isSettled = item.status === 'settled';

                    return (
                      <tr
                        key={item.id}
                        className="bg-white text-slate-800 hover:bg-slate-50/80 transition-colors"
                      >
                        <td className="py-3 px-4 text-center font-mono text-xs tabular-nums text-slate-400">
                          {rowNumber}
                        </td>

                        <td className="py-3 px-4 font-mono text-xs sm:text-sm tabular-nums whitespace-nowrap text-slate-700">
                          {formatDateVN(item.date)}
                        </td>

                        <td className="py-3 px-4 text-sm text-slate-900 font-medium max-w-[300px]">
                          <div className="line-clamp-2" title={item.content}>
                            {item.content}
                          </div>
                        </td>

                        <td className="py-3 px-4 text-right font-mono text-xs sm:text-sm tabular-nums whitespace-nowrap font-semibold text-slate-900">
                          {formatCurrency(item.amount)} đ
                        </td>

                        <td className="py-3 px-4 text-xs sm:text-sm text-slate-700 whitespace-nowrap">
                          {item.employee || <span className="text-slate-300">—</span>}
                        </td>

                        <td className="py-3 px-4 whitespace-nowrap">
                          {item.pdfUrl ? (
                            <div className="inline-flex items-center gap-1.5">
                              <button
                                type="button"
                                onClick={() =>
                                  setPreviewPdf({
                                    fileName: item.pdfFileName || 'hoa-don.pdf',
                                    url: item.pdfUrl!
                                  })
                                }
                                title={`Xem ${item.pdfFileName || 'tệp PDF'}`}
                                className="inline-flex items-center gap-1.5 text-xs font-medium text-teal-700 hover:text-teal-800 hover:underline max-w-[170px] cursor-pointer"
                              >
                                <FileText className="w-3.5 h-3.5 text-rose-500 shrink-0" />
                                <span className="truncate">
                                  {item.pdfFileName || 'Xem PDF'}
                                </span>
                              </button>
                              <a
                                href={item.pdfUrl}
                                download={item.pdfFileName || 'hoa-don.pdf'}
                                title="Tải xuống PDF"
                                className="p-1 text-slate-400 hover:text-slate-700 hover:bg-slate-100 rounded transition-colors"
                              >
                                <Download className="w-3.5 h-3.5" />
                              </a>
                            </div>
                          ) : (
                            <span className="text-xs text-slate-300">Chưa có PDF</span>
                          )}
                        </td>

                        <td className="py-3 px-4 whitespace-nowrap">
                          <select
                            value={item.status}
                            onChange={(e) =>
                              handleInlineStatusChange(item.id, e.target.value as SettlementStatus)
                            }
                            aria-label="Trạng thái quyết toán"
                            className={`text-xs font-medium rounded-md border px-2 py-1 focus:outline-none focus:ring-2 focus:ring-teal-500/30 transition-colors cursor-pointer ${
                              isSettled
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
                              title="Sửa hoá đơn"
                              className="p-1.5 text-slate-500 hover:text-slate-900 hover:bg-slate-100 rounded-md transition-colors cursor-pointer"
                            >
                              <Pencil className="w-3.5 h-3.5" />
                            </button>
                            <button
                              type="button"
                              onClick={() => handleDelete(item)}
                              title="Xoá hoá đơn"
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
                      Tổng kết ({filteredSettlements.length} hoá đơn)
                    </td>
                    <td className="py-3.5 px-4 text-right whitespace-nowrap">
                      <div className="font-mono text-sm font-bold text-slate-900 tabular-nums">
                        {formatCurrency(summary.totalAmount)} đ
                      </div>
                      <div className="text-[11px] text-slate-500 font-normal">
                        Tổng giá trị lọc
                      </div>
                    </td>
                    <td colSpan={4} className="py-3.5 px-4 text-right text-xs text-slate-500">
                      Chưa quyết toán:{' '}
                      <span className="font-mono font-semibold text-amber-700 tabular-nums">
                        {formatCurrency(summary.unsettledAmount)} đ
                      </span>
                      <span className="mx-2 text-slate-300">·</span>
                      Đã quyết toán:{' '}
                      <span className="font-mono font-semibold text-emerald-700 tabular-nums">
                        {formatCurrency(summary.settledAmount)} đ
                      </span>
                    </td>
                  </tr>
                </tfoot>
              </table>
            </div>
          )}

          {/* Pagination Footer (10 rows per page) */}
          {filteredSettlements.length > 0 && (
            <div className="px-4 py-3 border-t border-slate-200 bg-white flex flex-col sm:flex-row items-center justify-between gap-3">
              <div className="text-xs text-slate-500 tabular-nums">
                Hiển thị{' '}
                <span className="font-semibold text-slate-800">
                  {(safePage - 1) * ITEMS_PER_PAGE + 1}–
                  {Math.min(safePage * ITEMS_PER_PAGE, filteredSettlements.length)}
                </span>{' '}
                trong tổng số{' '}
                <span className="font-semibold text-slate-800">{filteredSettlements.length}</span>{' '}
                hoá đơn (10 dòng/trang)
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
                  {editingId ? 'Chỉnh sửa hoá đơn quyết toán' : 'Thêm hoá đơn quyết toán'}
                </h2>
                <p className="text-xs text-slate-500 mt-0.5">
                  Nhập thông tin hoá đơn và đính kèm chứng từ dạng PDF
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
              {/* Nội dung */}
              <div>
                <label className="block text-xs font-semibold text-slate-700 mb-1">
                  Nội dung
                </label>
                <textarea
                  rows={2}
                  required
                  value={content}
                  onChange={(e) => setContent(e.target.value)}
                  placeholder="Ví dụ: Hoá đơn chi phí tiếp khách, văn phòng phẩm, vận chuyển..."
                  className="w-full px-3 py-2 text-sm text-slate-900 bg-white border border-slate-200 rounded-lg focus:outline-none focus:ring-2 focus:ring-teal-500/30 focus:border-teal-500 resize-none"
                />
              </div>

              {/* Số tiền & Ngày */}
              <div className="grid grid-cols-1 sm:grid-cols-2 gap-3.5">
                <div>
                  <label className="block text-xs font-semibold text-slate-700 mb-1">
                    Số tiền (VND)
                  </label>
                  <input
                    type="text"
                    inputMode="numeric"
                    required
                    placeholder="Ví dụ: 2.500.000"
                    value={amountInput}
                    onChange={(e) => setAmountInput(formatInputAmount(e.target.value))}
                    className="w-full h-10 px-3 text-sm font-mono font-semibold text-slate-900 bg-white border border-slate-200 rounded-lg focus:outline-none focus:ring-2 focus:ring-teal-500/30 focus:border-teal-500 tabular-nums"
                  />
                </div>

                <div>
                  <label className="block text-xs font-semibold text-slate-700 mb-1">
                    Ngày
                  </label>
                  <input
                    type="date"
                    required
                    value={date}
                    onChange={(e) => setDate(e.target.value)}
                    className="w-full h-10 px-3 text-sm text-slate-900 bg-white border border-slate-200 rounded-lg focus:outline-none focus:ring-2 focus:ring-teal-500/30 focus:border-teal-500 font-mono"
                  />
                </div>
              </div>

              {/* Nhân viên & Trạng thái */}
              <div className="grid grid-cols-1 sm:grid-cols-2 gap-3.5">
                <div>
                  <label className="block text-xs font-semibold text-slate-700 mb-1">
                    Nhân viên
                  </label>
                  <input
                    type="text"
                    required
                    list="settlement-employee-list"
                    value={employee}
                    onChange={(e) => setEmployee(e.target.value)}
                    placeholder="Nhập tên nhân viên"
                    className="w-full h-10 px-3 text-sm text-slate-900 bg-white border border-slate-200 rounded-lg focus:outline-none focus:ring-2 focus:ring-teal-500/30 focus:border-teal-500"
                  />
                  <datalist id="settlement-employee-list">
                    {knownEmployees.map((emp) => (
                      <option key={emp} value={emp} />
                    ))}
                  </datalist>
                </div>

                <div>
                  <label className="block text-xs font-semibold text-slate-700 mb-1">
                    Trạng thái
                  </label>
                  <select
                    value={status}
                    onChange={(e) => setStatus(e.target.value as SettlementStatus)}
                    className="w-full h-10 px-3 text-sm text-slate-900 bg-white border border-slate-200 rounded-lg focus:outline-none focus:ring-2 focus:ring-teal-500/30 focus:border-teal-500"
                  >
                    {STATUS_OPTIONS.map((opt) => (
                      <option key={opt.value} value={opt.value}>
                        {opt.label}
                      </option>
                    ))}
                  </select>
                </div>
              </div>

              {/* PDF Upload */}
              <div>
                <label className="block text-xs font-semibold text-slate-700 mb-1">
                  File hoá đơn (chỉ định dạng PDF)
                </label>

                <input
                  ref={fileInputRef}
                  type="file"
                  accept=".pdf,application/pdf"
                  onChange={(e) => handlePdfFileSelect(e.target.files?.[0])}
                  className="hidden"
                />

                {pdfUrl ? (
                  <div className="p-3 rounded-lg border border-slate-200 bg-slate-50/70 flex items-center justify-between gap-3">
                    <div className="flex items-center gap-2.5 min-w-0">
                      <FileText className="w-5 h-5 text-rose-500 shrink-0" />
                      <div className="min-w-0">
                        <div className="text-xs font-semibold text-slate-800 truncate">
                          {pdfFileName || 'hoa-don.pdf'}
                        </div>
                        <div className="text-[11px] text-slate-500">Đã tải lên tệp PDF</div>
                      </div>
                    </div>
                    <div className="flex items-center gap-1 shrink-0">
                      <button
                        type="button"
                        onClick={() =>
                          setPreviewPdf({
                            fileName: pdfFileName || 'hoa-don.pdf',
                            url: pdfUrl
                          })
                        }
                        title="Xem trước PDF"
                        className="p-1.5 text-teal-700 hover:bg-teal-50 rounded-md transition-colors cursor-pointer"
                      >
                        <Eye className="w-4 h-4" />
                      </button>
                      <button
                        type="button"
                        onClick={() => fileInputRef.current?.click()}
                        disabled={isUploadingPdf}
                        className="px-2 py-1 text-xs font-medium text-slate-700 hover:bg-white border border-slate-200 rounded-md transition-colors cursor-pointer"
                      >
                        Đổi file
                      </button>
                      <button
                        type="button"
                        onClick={() => {
                          setPdfFileName('');
                          setPdfUrl('');
                        }}
                        title="Gỡ file PDF"
                        className="p-1.5 text-slate-400 hover:text-rose-600 hover:bg-rose-50 rounded-md transition-colors cursor-pointer"
                      >
                        <X className="w-4 h-4" />
                      </button>
                    </div>
                  </div>
                ) : (
                  <button
                    type="button"
                    disabled={isUploadingPdf}
                    onClick={() => fileInputRef.current?.click()}
                    onDragOver={(e) => e.preventDefault()}
                    onDrop={(e) => {
                      e.preventDefault();
                      handlePdfFileSelect(e.dataTransfer.files?.[0]);
                    }}
                    className="w-full py-5 px-4 border border-dashed border-slate-300 hover:border-teal-500 hover:bg-teal-50/30 rounded-lg transition-colors flex flex-col items-center justify-center gap-1.5 text-center cursor-pointer disabled:opacity-60"
                  >
                    {isUploadingPdf ? (
                      <>
                        <Loader2 className="w-5 h-5 text-teal-600 animate-spin" />
                        <span className="text-xs font-medium text-slate-700">
                          Đang tải lên tệp PDF...
                        </span>
                      </>
                    ) : (
                      <>
                        <Upload className="w-5 h-5 text-slate-400" />
                        <span className="text-xs font-semibold text-slate-700">
                          Chọn hoặc kéo thả tệp PDF vào đây
                        </span>
                        <span className="text-[11px] text-slate-400">
                          Chỉ chấp nhận định dạng .pdf (tối đa 25MB)
                        </span>
                      </>
                    )}
                  </button>
                )}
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
                  disabled={isUploadingPdf}
                  className="inline-flex items-center gap-1.5 px-4 py-2 text-xs font-semibold text-white bg-teal-600 hover:bg-teal-700 disabled:opacity-60 rounded-lg shadow-xs transition-colors cursor-pointer"
                >
                  <Check className="w-3.5 h-3.5" />
                  {editingId ? 'Lưu thay đổi' : 'Thêm hoá đơn'}
                </button>
              </div>
            </form>
          </div>
        </div>
      )}

      {/* In-App PDF Preview Modal */}
      {previewPdf && (
        <div
          className="fixed inset-0 z-[60] bg-slate-900/60 backdrop-blur-[2px] flex items-center justify-center p-4"
          onClick={() => setPreviewPdf(null)}
        >
          <div
            className="w-full max-w-4xl h-[85vh] bg-white rounded-xl border border-slate-200 shadow-2xl flex flex-col overflow-hidden"
            onClick={(e) => e.stopPropagation()}
          >
            <div className="px-4 py-3 border-b border-slate-200 flex items-center justify-between gap-3">
              <div className="flex items-center gap-2 min-w-0">
                <FileText className="w-4 h-4 text-rose-500 shrink-0" />
                <span className="text-sm font-semibold text-slate-900 truncate">
                  {previewPdf.fileName}
                </span>
              </div>
              <div className="flex items-center gap-2 shrink-0">
                <a
                  href={previewPdf.url}
                  download={previewPdf.fileName}
                  className="inline-flex items-center gap-1.5 px-3 py-1.5 text-xs font-semibold text-slate-700 bg-slate-100 hover:bg-slate-200 rounded-lg transition-colors whitespace-nowrap"
                >
                  <Download className="w-3.5 h-3.5" />
                  Tải xuống PDF
                </a>
                <button
                  type="button"
                  onClick={() => setPreviewPdf(null)}
                  className="p-1.5 text-slate-400 hover:text-slate-700 hover:bg-slate-100 rounded-lg transition-colors cursor-pointer"
                >
                  <X className="w-4 h-4" />
                </button>
              </div>
            </div>
            <div className="flex-1 bg-slate-100">
              <iframe
                src={previewPdf.url}
                title={previewPdf.fileName}
                className="w-full h-full border-0"
              />
            </div>
          </div>
        </div>
      )}
    </div>
  );
};
