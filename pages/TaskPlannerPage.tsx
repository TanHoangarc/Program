import React, { useState, useMemo } from 'react';
import { createPortal } from 'react-dom';
import {
  Calendar,
  CalendarCheck,
  ChevronLeft,
  ChevronRight,
  Plus,
  Search,
  Check,
  Clock,
  AlertCircle,
  Trash2,
  Edit3,
  X,
  List,
  LayoutGrid,
  User,
  CheckCircle2,
  Circle
} from 'lucide-react';
import { TaskRecord, TaskPriority, TaskStatus } from '../types';

interface TaskPlannerPageProps {
  tasks: TaskRecord[];
  onUpdateTasks: (newTasks: TaskRecord[]) => void;
  assigneeSuggestions?: string[];
  currentUsername?: string;
}

const WEEKDAY_LABELS = ['T2', 'T3', 'T4', 'T5', 'T6', 'T7', 'CN'];

const CATEGORY_OPTIONS = [
  'Vận hành',
  'Thanh toán',
  'Chứng từ',
  'Khách hàng',
  'Kế toán',
  'Khác',
];

const PRIORITY_META: Record<TaskPriority, { label: string; textClass: string; bgClass: string; borderClass: string }> = {
  high: {
    label: 'Cao',
    textClass: 'text-red-700',
    bgClass: 'bg-red-50',
    borderClass: 'border-red-200',
  },
  medium: {
    label: 'Trung bình',
    textClass: 'text-amber-700',
    bgClass: 'bg-amber-50',
    borderClass: 'border-amber-200',
  },
  low: {
    label: 'Thấp',
    textClass: 'text-slate-600',
    bgClass: 'bg-slate-50',
    borderClass: 'border-slate-200',
  },
};

const pad2 = (n: number) => String(n).padStart(2, '0');

const toDateKey = (date: Date): string =>
  `${date.getFullYear()}-${pad2(date.getMonth() + 1)}-${pad2(date.getDate())}`;

const parseDateKey = (key: string): Date => {
  const [y, m, d] = key.split('-').map(Number);
  return new Date(y || 2025, (m || 1) - 1, d || 1);
};

const formatDisplayDate = (key: string): string => {
  if (!key) return '';
  const [y, m, d] = key.split('-');
  if (!y || !m || !d) return key;
  return `${d}/${m}/${y}`;
};

const formatFullVietnameseDate = (key: string): string => {
  const d = parseDateKey(key);
  const days = ['Chủ nhật', 'Thứ 2', 'Thứ 3', 'Thứ 4', 'Thứ 5', 'Thứ 6', 'Thứ 7'];
  return `${days[d.getDay()]}, ${pad2(d.getDate())}/${pad2(d.getMonth() + 1)}/${d.getFullYear()}`;
};

const taskSpansDate = (task: TaskRecord, dateKey: string): boolean => {
  const start = task.date;
  const end = task.endDate && task.endDate >= task.date ? task.endDate : task.date;
  return dateKey >= start && dateKey <= end;
};

const isTaskOverdue = (task: TaskRecord, todayKey: string): boolean => {
  if (task.status === 'completed') return false;
  const effectiveEnd = task.endDate && task.endDate >= task.date ? task.endDate : task.date;
  return effectiveEnd < todayKey;
};

const FIXED_SOLAR_HOLIDAYS: Record<string, string> = {
  '01-01': 'Tết Dương lịch',
  '04-30': 'Giải phóng 30/4',
  '05-01': 'Quốc tế Lao động',
  '09-02': 'Quốc khánh 2/9',
};

const LUNAR_HOLIDAYS_BY_DATE: Record<string, string> = {
  // 2024
  '2024-02-09': '30 Tết',
  '2024-02-10': 'Mùng 1 Tết',
  '2024-02-11': 'Mùng 2 Tết',
  '2024-02-12': 'Mùng 3 Tết',
  '2024-02-13': 'Mùng 4 Tết',
  '2024-02-14': 'Mùng 5 Tết',
  '2024-04-18': 'Giỗ Tổ Hùng Vương',
  // 2025
  '2025-01-28': '29 Tết',
  '2025-01-29': 'Mùng 1 Tết',
  '2025-01-30': 'Mùng 2 Tết',
  '2025-01-31': 'Mùng 3 Tết',
  '2025-02-01': 'Mùng 4 Tết',
  '2025-02-02': 'Mùng 5 Tết',
  '2025-04-07': 'Giỗ Tổ Hùng Vương',
  // 2026
  '2026-02-16': '29 Tết',
  '2026-02-17': 'Mùng 1 Tết',
  '2026-02-18': 'Mùng 2 Tết',
  '2026-02-19': 'Mùng 3 Tết',
  '2026-02-20': 'Mùng 4 Tết',
  '2026-02-21': 'Mùng 5 Tết',
  '2026-04-26': 'Giỗ Tổ Hùng Vương',
  // 2027
  '2027-02-05': '29 Tết',
  '2027-02-06': 'Mùng 1 Tết',
  '2027-02-07': 'Mùng 2 Tết',
  '2027-02-08': 'Mùng 3 Tết',
  '2027-02-09': 'Mùng 4 Tết',
  '2027-02-10': 'Mùng 5 Tết',
  '2027-04-16': 'Giỗ Tổ Hùng Vương',
  // 2028
  '2028-01-25': '30 Tết',
  '2028-01-26': 'Mùng 1 Tết',
  '2028-01-27': 'Mùng 2 Tết',
  '2028-01-28': 'Mùng 3 Tết',
  '2028-01-29': 'Mùng 4 Tết',
  '2028-01-30': 'Mùng 5 Tết',
  '2028-04-04': 'Giỗ Tổ Hùng Vương',
  // 2029
  '2029-02-12': '30 Tết',
  '2029-02-13': 'Mùng 1 Tết',
  '2029-02-14': 'Mùng 2 Tết',
  '2029-02-15': 'Mùng 3 Tết',
  '2029-02-16': 'Mùng 4 Tết',
  '2029-02-17': 'Mùng 5 Tết',
  '2029-04-23': 'Giỗ Tổ Hùng Vương',
  // 2030
  '2030-02-02': '30 Tết',
  '2030-02-03': 'Mùng 1 Tết',
  '2030-02-04': 'Mùng 2 Tết',
  '2030-02-05': 'Mùng 3 Tết',
  '2030-02-06': 'Mùng 4 Tết',
  '2030-02-07': 'Mùng 5 Tết',
  '2030-04-12': 'Giỗ Tổ Hùng Vương',
};

const getVietnameseHoliday = (dateKey: string): string | null => {
  if (LUNAR_HOLIDAYS_BY_DATE[dateKey]) return LUNAR_HOLIDAYS_BY_DATE[dateKey];
  const mmdd = dateKey.slice(5);
  return FIXED_SOLAR_HOLIDAYS[mmdd] || null;
};

const sortTasks = (list: TaskRecord[]): TaskRecord[] => {
  const priorityOrder: Record<TaskPriority, number> = { high: 0, medium: 1, low: 2 };
  return [...list].sort((a, b) => {
    if (a.status !== b.status) return a.status === 'upcoming' ? -1 : 1;
    if (a.date !== b.date) return a.date.localeCompare(b.date);
    const timeA = a.time || '99:99';
    const timeB = b.time || '99:99';
    if (timeA !== timeB) return timeA.localeCompare(timeB);
    return priorityOrder[a.priority] - priorityOrder[b.priority];
  });
};

export const TaskPlannerPage: React.FC<TaskPlannerPageProps> = ({
  tasks,
  onUpdateTasks,
  assigneeSuggestions = [],
  currentUsername = '',
}) => {
  const todayKey = useMemo(() => toDateKey(new Date()), []);
  const now = useMemo(() => new Date(), []);

  const [viewYear, setViewYear] = useState(now.getFullYear());
  const [viewMonth, setViewMonth] = useState(now.getMonth()); // 0-11
  const [selectedDateKey, setSelectedDateKey] = useState(todayKey);
  const [viewMode, setViewMode] = useState<'calendar' | 'list'>('calendar');
  const [statusFilter, setStatusFilter] = useState<'all' | 'upcoming' | 'overdue' | 'completed'>('all');
  const [searchQuery, setSearchQuery] = useState('');
  const [sideTab, setSideTab] = useState<'day' | 'upcoming' | 'completed'>('day');

  // Modal state
  const [isModalOpen, setIsModalOpen] = useState(false);
  const [editingTask, setEditingTask] = useState<TaskRecord | null>(null);
  const [confirmDeleteId, setConfirmDeleteId] = useState<string | null>(null);

  // Form state
  const [formTitle, setFormTitle] = useState('');
  const [formDescription, setFormDescription] = useState('');
  const [formDate, setFormDate] = useState(todayKey);
  const [formEndDate, setFormEndDate] = useState('');
  const [formTime, setFormTime] = useState('');
  const [formPriority, setFormPriority] = useState<TaskPriority>('medium');
  const [formCategory, setFormCategory] = useState('Vận hành');
  const [formAssignee, setFormAssignee] = useState('');
  const [formStatus, setFormStatus] = useState<TaskStatus>('upcoming');
  const [formError, setFormError] = useState('');

  // Filtered tasks
  const filteredTasks = useMemo(() => {
    const q = searchQuery.trim().toLowerCase();
    return tasks.filter((t) => {
      if (statusFilter === 'upcoming' && (t.status !== 'upcoming' || isTaskOverdue(t, todayKey))) {
        return false;
      }
      if (statusFilter === 'overdue' && !isTaskOverdue(t, todayKey)) {
        return false;
      }
      if (statusFilter === 'completed' && t.status !== 'completed') {
        return false;
      }
      if (q) {
        const hay = `${t.title} ${t.description || ''} ${t.category || ''} ${t.assignee || ''}`.toLowerCase();
        if (!hay.includes(q)) return false;
      }
      return true;
    });
  }, [tasks, statusFilter, searchQuery, todayKey]);

  // Calendar grid (6 rows x 7 columns = 42 cells, Monday first)
  const calendarCells = useMemo(() => {
    const firstOfMonth = new Date(viewYear, viewMonth, 1);
    const startOffset = (firstOfMonth.getDay() + 6) % 7; // Monday = 0, Sunday = 6
    const startDate = new Date(viewYear, viewMonth, 1 - startOffset);

    const cells: Array<{
      dateKey: string;
      day: number;
      isCurrentMonth: boolean;
      isToday: boolean;
      isWeekend: boolean;
      holidayName: string | null;
    }> = [];
    for (let i = 0; i < 42; i++) {
      const d = new Date(startDate.getFullYear(), startDate.getMonth(), startDate.getDate() + i);
      const dateKey = toDateKey(d);
      const dayOfWeek = d.getDay();
      cells.push({
        dateKey,
        day: d.getDate(),
        isCurrentMonth: d.getMonth() === viewMonth && d.getFullYear() === viewYear,
        isToday: dateKey === todayKey,
        isWeekend: dayOfWeek === 0 || dayOfWeek === 6,
        holidayName: getVietnameseHoliday(dateKey),
      });
    }
    return cells;
  }, [viewYear, viewMonth, todayKey]);

  // Map dateKey -> tasks for the visible 42-day grid
  const tasksByDate = useMemo(() => {
    const map: Record<string, TaskRecord[]> = {};
    for (const cell of calendarCells) {
      const matched = filteredTasks.filter((t) => taskSpansDate(t, cell.dateKey));
      if (matched.length > 0) {
        map[cell.dateKey] = sortTasks(matched);
      }
    }
    return map;
  }, [calendarCells, filteredTasks]);

  // Metrics for the viewed month + overall active queue
  const metrics = useMemo(() => {
    const monthStart = `${viewYear}-${pad2(viewMonth + 1)}-01`;
    const lastDay = new Date(viewYear, viewMonth + 1, 0).getDate();
    const monthEnd = `${viewYear}-${pad2(viewMonth + 1)}-${pad2(lastDay)}`;

    const monthTasks = tasks.filter((t) => {
      const end = t.endDate && t.endDate >= t.date ? t.endDate : t.date;
      return t.date <= monthEnd && end >= monthStart;
    });

    const totalInMonth = monthTasks.length;
    const upcomingCount = tasks.filter((t) => t.status === 'upcoming' && !isTaskOverdue(t, todayKey)).length;
    const overdueCount = tasks.filter((t) => isTaskOverdue(t, todayKey)).length;
    const completedCount = tasks.filter((t) => t.status === 'completed').length;

    return { totalInMonth, upcomingCount, overdueCount, completedCount };
  }, [tasks, viewYear, viewMonth, todayKey]);

  // Selected day tasks
  const selectedDayTasks = useMemo(() => {
    return sortTasks(filteredTasks.filter((t) => taskSpansDate(t, selectedDateKey)));
  }, [filteredTasks, selectedDateKey]);

  // Upcoming & overdue queue (for side panel & list view)
  const upcomingQueue = useMemo(() => {
    return sortTasks(filteredTasks.filter((t) => t.status === 'upcoming'));
  }, [filteredTasks]);

  const completedList = useMemo(() => {
    return [...filteredTasks.filter((t) => t.status === 'completed')].sort((a, b) => {
      const cmp = (b.completedAt || b.date).localeCompare(a.completedAt || a.date);
      return cmp !== 0 ? cmp : b.date.localeCompare(a.date);
    });
  }, [filteredTasks]);

  const handlePrevMonth = () => {
    if (viewMonth === 0) {
      setViewMonth(11);
      setViewYear((y) => y - 1);
    } else {
      setViewMonth((m) => m - 1);
    }
  };

  const handleNextMonth = () => {
    if (viewMonth === 11) {
      setViewMonth(0);
      setViewYear((y) => y + 1);
    } else {
      setViewMonth((m) => m + 1);
    }
  };

  const handleJumpToday = () => {
    const t = new Date();
    setViewYear(t.getFullYear());
    setViewMonth(t.getMonth());
    setSelectedDateKey(toDateKey(t));
    setSideTab('day');
  };

  const openCreateModal = (dateKey?: string) => {
    const targetDate = dateKey || selectedDateKey || todayKey;
    setEditingTask(null);
    setConfirmDeleteId(null);
    setFormTitle('');
    setFormDescription('');
    setFormDate(targetDate);
    setFormEndDate('');
    setFormTime('');
    setFormPriority('medium');
    setFormCategory('Vận hành');
    setFormAssignee(currentUsername || '');
    setFormStatus('upcoming');
    setFormError('');
    setIsModalOpen(true);
  };

  const openEditModal = (task: TaskRecord) => {
    setEditingTask(task);
    setConfirmDeleteId(null);
    setFormTitle(task.title);
    setFormDescription(task.description || '');
    setFormDate(task.date);
    setFormEndDate(task.endDate && task.endDate !== task.date ? task.endDate : '');
    setFormTime(task.time || '');
    setFormPriority(task.priority || 'medium');
    setFormCategory(task.category || 'Vận hành');
    setFormAssignee(task.assignee || '');
    setFormStatus(task.status);
    setFormError('');
    setIsModalOpen(true);
  };

  const handleSaveTask = (e: React.FormEvent) => {
    e.preventDefault();
    const title = formTitle.trim();
    if (!title) {
      setFormError('Vui lòng nhập tên công việc.');
      return;
    }
    if (!formDate) {
      setFormError('Vui lòng chọn ngày thực hiện.');
      return;
    }
    if (formEndDate && formEndDate < formDate) {
      setFormError('Ngày kết thúc không được nhỏ hơn ngày bắt đầu.');
      return;
    }

    const nowIso = new Date().toISOString();
    if (editingTask) {
      const updated: TaskRecord = {
        ...editingTask,
        title,
        description: formDescription.trim() || undefined,
        date: formDate,
        endDate: formEndDate && formEndDate > formDate ? formEndDate : undefined,
        time: formTime || undefined,
        priority: formPriority,
        category: formCategory || undefined,
        assignee: formAssignee.trim() || undefined,
        status: formStatus,
        completedAt:
          formStatus === 'completed'
            ? editingTask.completedAt || nowIso
            : undefined,
      };
      onUpdateTasks(tasks.map((t) => (t.id === editingTask.id ? updated : t)));
    } else {
      const created: TaskRecord = {
        id: `task_${Date.now()}_${Math.random().toString(36).slice(2, 7)}`,
        title,
        description: formDescription.trim() || undefined,
        date: formDate,
        endDate: formEndDate && formEndDate > formDate ? formEndDate : undefined,
        time: formTime || undefined,
        priority: formPriority,
        category: formCategory || undefined,
        assignee: formAssignee.trim() || undefined,
        status: formStatus,
        completedAt: formStatus === 'completed' ? nowIso : undefined,
        createdAt: nowIso,
      };
      onUpdateTasks([...tasks, created]);
      const d = parseDateKey(formDate);
      setViewYear(d.getFullYear());
      setViewMonth(d.getMonth());
      setSelectedDateKey(formDate);
    }

    setIsModalOpen(false);
    setEditingTask(null);
  };

  const handleToggleComplete = (task: TaskRecord, e?: React.MouseEvent) => {
    if (e) e.stopPropagation();
    const nextStatus: TaskStatus = task.status === 'completed' ? 'upcoming' : 'completed';
    const updated: TaskRecord = {
      ...task,
      status: nextStatus,
      completedAt: nextStatus === 'completed' ? new Date().toISOString() : undefined,
    };
    onUpdateTasks(tasks.map((t) => (t.id === task.id ? updated : t)));
  };

  const handleDeleteTask = (id: string) => {
    onUpdateTasks(tasks.filter((t) => t.id !== id));
    setConfirmDeleteId(null);
    if (editingTask?.id === id) {
      setIsModalOpen(false);
      setEditingTask(null);
    }
  };

  const uniqueAssignees = useMemo(() => {
    const set = new Set<string>();
    assigneeSuggestions.forEach((a) => {
      if (a && a.trim()) set.add(a.trim());
    });
    tasks.forEach((t) => {
      if (t.assignee && t.assignee.trim()) set.add(t.assignee.trim());
    });
    return Array.from(set);
  }, [assigneeSuggestions, tasks]);

  const renderTaskRow = (task: TaskRecord, showDate = true) => {
    const overdue = isTaskOverdue(task, todayKey);
    const done = task.status === 'completed';
    const prio = PRIORITY_META[task.priority || 'medium'];

    return (
      <div
        key={task.id}
        onClick={() => openEditModal(task)}
        className={`group flex items-start gap-3 px-3.5 py-3 border-b border-[#DCECE0] last:border-b-0 hover:bg-[#E7F4EA]/80 transition-colors cursor-pointer ${
          done ? 'bg-[#EAF5EC]/55' : 'bg-[#F3FAF4]'
        }`}
      >
        <button
          type="button"
          onClick={(e) => handleToggleComplete(task, e)}
          aria-label={done ? 'Đánh dấu chưa hoàn thành' : 'Đánh dấu hoàn thành'}
          className={`mt-0.5 w-5 h-5 rounded-md border flex items-center justify-center shrink-0 transition-colors ${
            done
              ? 'bg-emerald-600 border-emerald-600 text-white'
              : overdue
              ? 'border-red-400 hover:border-red-600 bg-white'
              : 'border-emerald-400/70 hover:border-emerald-700 bg-white'
          }`}
        >
          {done && <Check className="w-3.5 h-3.5 stroke-[2.5]" />}
        </button>

        <div className="flex-1 min-w-0">
          <div className="flex items-start justify-between gap-2">
            <p
              className={`text-sm font-semibold leading-snug break-words ${
                done ? 'line-through text-slate-400' : 'text-slate-900'
              }`}
            >
              {task.title}
            </p>
            <button
              type="button"
              onClick={(e) => {
                e.stopPropagation();
                openEditModal(task);
              }}
              className="opacity-100 sm:opacity-0 sm:group-hover:opacity-100 p-1 text-slate-400 hover:text-slate-700 rounded transition-opacity shrink-0"
              aria-label="Sửa công việc"
            >
              <Edit3 className="w-3.5 h-3.5" />
            </button>
          </div>

          {task.description && (
            <p className={`text-xs mt-0.5 line-clamp-2 ${done ? 'text-slate-400' : 'text-slate-500'}`}>
              {task.description}
            </p>
          )}

          <div className="flex flex-wrap items-center gap-x-2 gap-y-0.5 mt-1.5 text-xs text-slate-500 tabular-nums">
            {showDate && (
              <span className={overdue ? 'text-red-600 font-semibold' : ''}>
                {formatDisplayDate(task.date)}
                {task.endDate && task.endDate > task.date ? ` – ${formatDisplayDate(task.endDate)}` : ''}
              </span>
            )}
            {task.time && (
              <>
                {showDate && <span aria-hidden="true">·</span>}
                <span>{task.time}</span>
              </>
            )}
            {task.category && (
              <>
                {(showDate || task.time) && <span aria-hidden="true">·</span>}
                <span>{task.category}</span>
              </>
            )}
            {task.assignee && (
              <>
                <span aria-hidden="true">·</span>
                <span>{task.assignee}</span>
              </>
            )}
            <span aria-hidden="true">·</span>
            <span className={`font-medium ${done ? 'text-emerald-700' : overdue ? 'text-red-600' : prio.textClass}`}>
              {done ? 'Hoàn thành' : overdue ? 'Quá hạn' : `Ưu tiên ${prio.label.toLowerCase()}`}
            </span>
          </div>
        </div>
      </div>
    );
  };

  return (
    <div className="w-full max-w-[1600px] mx-auto px-3 sm:px-6 py-4 sm:py-6 space-y-5">
      {/* Top Bar Header */}
      <div className="flex flex-col sm:flex-row sm:items-end justify-between gap-3">
        <div>
          <h1 className="text-xl sm:text-2xl font-bold tracking-tight text-slate-900">
            Kế hoạch công việc
          </h1>
          <p className="text-xs sm:text-sm text-slate-500 mt-0.5">
            Theo dõi lịch trình sắp tới, công việc quá hạn và tiến độ hoàn thành theo lịch.
          </p>
        </div>

        <button
          type="button"
          onClick={() => openCreateModal(selectedDateKey)}
          className="inline-flex items-center justify-center gap-2 px-4 py-2.5 h-10 bg-slate-900 hover:bg-slate-800 text-white text-sm font-semibold rounded-xl transition-colors whitespace-nowrap shrink-0 self-start sm:self-auto"
        >
          <Plus className="w-4 h-4" />
          <span>Tạo công việc</span>
        </button>
      </div>

      {/* Flat Summary Metrics Strip (Single-Elevation, Hairline Dividers, Tabular Numerals) */}
      <div className="bg-white border border-slate-200 rounded-xl grid grid-cols-2 lg:grid-cols-4 divide-y lg:divide-y-0 divide-x divide-slate-200">
        <div className="px-4 py-3.5">
          <div className="text-xs font-medium text-slate-500">Tháng {viewMonth + 1}/{viewYear}</div>
          <div className="mt-1 flex items-baseline gap-2">
            <span className="text-2xl font-bold text-slate-900 tabular-nums">{metrics.totalInMonth}</span>
            <span className="text-xs text-slate-400">kế hoạch</span>
          </div>
        </div>
        <div className="px-4 py-3.5">
          <div className="text-xs font-medium text-slate-500">Sắp tới</div>
          <div className="mt-1 flex items-baseline gap-2">
            <span className="text-2xl font-bold text-indigo-700 tabular-nums">{metrics.upcomingCount}</span>
            <span className="text-xs text-slate-400">đang chờ</span>
          </div>
        </div>
        <div className="px-4 py-3.5">
          <div className="text-xs font-medium text-slate-500">Quá hạn</div>
          <div className="mt-1 flex items-baseline gap-2">
            <span className={`text-2xl font-bold tabular-nums ${metrics.overdueCount > 0 ? 'text-red-600' : 'text-slate-900'}`}>
              {metrics.overdueCount}
            </span>
            <span className="text-xs text-slate-400">cần xử lý</span>
          </div>
        </div>
        <div className="px-4 py-3.5">
          <div className="text-xs font-medium text-slate-500">Đã hoàn thành</div>
          <div className="mt-1 flex items-baseline gap-2">
            <span className="text-2xl font-bold text-emerald-600 tabular-nums">{metrics.completedCount}</span>
            <span className="text-xs text-slate-400">xong</span>
          </div>
        </div>
      </div>

      {/* Controls Toolbar */}
      <div className="bg-white border border-slate-200 rounded-xl px-3.5 py-3 flex flex-col lg:flex-row lg:items-center justify-between gap-3">
        {/* Month Navigation */}
        <div className="flex items-center justify-between sm:justify-start gap-2">
          <div className="flex items-center border border-slate-200 rounded-lg overflow-hidden bg-white">
            <button
              type="button"
              onClick={handlePrevMonth}
              className="w-9 h-9 flex items-center justify-center text-slate-600 hover:bg-slate-100 transition-colors"
              aria-label="Tháng trước"
            >
              <ChevronLeft className="w-4 h-4" />
            </button>
            <div className="px-3.5 text-sm font-bold text-slate-900 tabular-nums whitespace-nowrap min-w-[136px] text-center">
              Tháng {viewMonth + 1}, {viewYear}
            </div>
            <button
              type="button"
              onClick={handleNextMonth}
              className="w-9 h-9 flex items-center justify-center text-slate-600 hover:bg-slate-100 transition-colors"
              aria-label="Tháng sau"
            >
              <ChevronRight className="w-4 h-4" />
            </button>
          </div>

          <button
            type="button"
            onClick={handleJumpToday}
            className="px-3 h-9 text-xs font-semibold text-slate-700 bg-white border border-slate-200 hover:bg-slate-50 rounded-lg transition-colors whitespace-nowrap shrink-0"
          >
            Hôm nay
          </button>
        </div>

        {/* Filter Tabs + Search + View Mode */}
        <div className="flex flex-col sm:flex-row items-stretch sm:items-center gap-2.5">
          {/* Status Filter Segmented Buttons */}
          <div className="flex items-center gap-1 p-1 bg-slate-100 rounded-lg overflow-x-auto">
            {(
              [
                { id: 'all', label: 'Tất cả' },
                { id: 'upcoming', label: 'Sắp tới' },
                { id: 'overdue', label: 'Quá hạn' },
                { id: 'completed', label: 'Hoàn thành' },
              ] as const
            ).map((tab) => (
              <button
                key={tab.id}
                type="button"
                onClick={() => setStatusFilter(tab.id)}
                className={`px-2.5 py-1.5 text-xs font-semibold rounded-md transition-colors whitespace-nowrap shrink-0 ${
                  statusFilter === tab.id
                    ? 'bg-white text-slate-900 shadow-sm'
                    : 'text-slate-600 hover:text-slate-900'
                }`}
              >
                {tab.label}
              </button>
            ))}
          </div>

          {/* Search */}
          <div className="relative flex-1 sm:w-52">
            <Search className="w-4 h-4 text-slate-400 absolute left-3 top-1/2 -translate-y-1/2 pointer-events-none" />
            <input
              type="text"
              value={searchQuery}
              onChange={(e) => setSearchQuery(e.target.value)}
              placeholder="Tìm công việc..."
              className="w-full pl-9 pr-8 h-9 text-sm bg-white border border-slate-200 rounded-lg outline-none focus:ring-2 focus:ring-slate-900/10 focus:border-slate-400"
            />
            {searchQuery && (
              <button
                type="button"
                onClick={() => setSearchQuery('')}
                className="absolute right-2.5 top-1/2 -translate-y-1/2 text-slate-400 hover:text-slate-600"
                aria-label="Xóa tìm kiếm"
              >
                <X className="w-3.5 h-3.5" />
              </button>
            )}
          </div>

          {/* View Switch */}
          <div className="flex items-center gap-1 p-1 bg-slate-100 rounded-lg self-end sm:self-auto shrink-0">
            <button
              type="button"
              onClick={() => setViewMode('calendar')}
              className={`px-2.5 py-1.5 text-xs font-semibold rounded-md inline-flex items-center gap-1.5 transition-colors whitespace-nowrap ${
                viewMode === 'calendar' ? 'bg-white text-slate-900 shadow-sm' : 'text-slate-600 hover:text-slate-900'
              }`}
            >
              <LayoutGrid className="w-3.5 h-3.5" />
              <span>Lịch</span>
            </button>
            <button
              type="button"
              onClick={() => setViewMode('list')}
              className={`px-2.5 py-1.5 text-xs font-semibold rounded-md inline-flex items-center gap-1.5 transition-colors whitespace-nowrap ${
                viewMode === 'list' ? 'bg-white text-slate-900 shadow-sm' : 'text-slate-600 hover:text-slate-900'
              }`}
            >
              <List className="w-3.5 h-3.5" />
              <span>Danh sách</span>
            </button>
          </div>
        </div>
      </div>

      {/* Main Content Area */}
      {viewMode === 'calendar' ? (
        <div className="grid grid-cols-1 xl:grid-cols-[1fr_340px] gap-5 items-start">
          {/* LARGE CALENDAR BOARD */}
          <div className="bg-white border border-slate-200 rounded-xl overflow-hidden">
            {/* Weekday Header Row */}
            <div className="grid grid-cols-7 border-b border-slate-200 bg-slate-50/80">
              {WEEKDAY_LABELS.map((label, idx) => (
                <div
                  key={label}
                  className={`py-2.5 text-center text-xs font-bold tracking-wide ${
                    idx >= 5
                      ? 'bg-[#FBF2DC] text-amber-900'
                      : 'text-slate-700'
                  }`}
                >
                  {label}
                </div>
              ))}
            </div>

            {/* 6x7 Day Grid */}
            <div className="grid grid-cols-7 divide-x divide-y divide-slate-200/80 border-b border-slate-200/80">
              {calendarCells.map((cell) => {
                const cellTasks = tasksByDate[cell.dateKey] || [];
                const isSelected = cell.dateKey === selectedDateKey;
                const isHoliday = Boolean(cell.holidayName);
                const overdueInCell = cellTasks.filter((t) => isTaskOverdue(t, todayKey)).length;
                const upcomingInCell = cellTasks.filter((t) => t.status === 'upcoming' && !isTaskOverdue(t, todayKey)).length;
                const completedInCell = cellTasks.filter((t) => t.status === 'completed').length;

                const cellSurfaceClass = isHoliday
                  ? cell.isCurrentMonth
                    ? 'bg-red-50/85 hover:bg-red-100/70'
                    : 'bg-red-50/45 text-red-400 hover:bg-red-50/70'
                  : cell.isWeekend
                  ? cell.isCurrentMonth
                    ? 'bg-[#FDF8E8] hover:bg-[#F8EED2]'
                    : 'bg-[#FBF6E8]/70 text-amber-800/50 hover:bg-[#F7EED4]/80'
                  : cell.isCurrentMonth
                  ? 'bg-white hover:bg-slate-50/80'
                  : 'bg-slate-50/70 text-slate-400 hover:bg-slate-100/60';

                return (
                  <div
                    key={cell.dateKey}
                    onClick={() => {
                      setSelectedDateKey(cell.dateKey);
                      setSideTab('day');
                    }}
                    onDoubleClick={() => openCreateModal(cell.dateKey)}
                    className={`group relative min-h-[72px] sm:min-h-[118px] lg:min-h-[138px] p-1.5 sm:p-2 transition-colors cursor-pointer flex flex-col ${cellSurfaceClass} ${
                      isSelected
                        ? isHoliday
                          ? 'ring-2 ring-inset ring-red-600'
                          : 'ring-2 ring-inset ring-slate-900'
                        : ''
                    }`}
                  >
                    {/* Date Number + Holiday Name + Hover Quick Add */}
                    <div className="flex items-center justify-between gap-1 mb-1">
                      <div className="flex items-center gap-1 min-w-0">
                        <span
                          className={`w-6 h-6 sm:w-7 sm:h-7 rounded-full flex items-center justify-center text-xs sm:text-[13px] font-bold tabular-nums shrink-0 ${
                            cell.isToday
                              ? isHoliday
                                ? 'bg-red-600 text-white'
                                : 'bg-slate-900 text-white'
                              : isHoliday
                              ? cell.isCurrentMonth
                                ? 'text-red-600'
                                : 'text-red-400'
                              : cell.isWeekend
                              ? cell.isCurrentMonth
                                ? 'text-amber-900'
                                : 'text-amber-800/45 font-medium'
                              : cell.isCurrentMonth
                              ? 'text-slate-800'
                              : 'text-slate-400 font-medium'
                          }`}
                        >
                          {cell.day}
                        </span>
                        {cell.holidayName && (
                          <span
                            className="hidden md:inline text-[10px] font-semibold text-red-600 truncate leading-tight"
                            title={cell.holidayName}
                          >
                            {cell.holidayName}
                          </span>
                        )}
                      </div>

                      <button
                        type="button"
                        onClick={(e) => {
                          e.stopPropagation();
                          setSelectedDateKey(cell.dateKey);
                          openCreateModal(cell.dateKey);
                        }}
                        className="hidden sm:flex opacity-0 group-hover:opacity-100 w-6 h-6 rounded-md items-center justify-center text-slate-500 hover:text-slate-900 hover:bg-black/5 transition-all shrink-0"
                        title={`Thêm công việc ngày ${formatDisplayDate(cell.dateKey)}`}
                        aria-label={`Thêm công việc ngày ${formatDisplayDate(cell.dateKey)}`}
                      >
                        <Plus className="w-3.5 h-3.5" />
                      </button>
                    </div>

                    {/* Mobile/Small Tablet Holiday Label */}
                    {cell.holidayName && (
                      <div className="md:hidden text-[9px] font-semibold text-red-600 truncate leading-tight mb-0.5">
                        {cell.holidayName}
                      </div>
                    )}

                    {/* Desktop/Tablet: Full Inline Task Items */}
                    <div className="hidden sm:flex flex-col gap-1 flex-1 min-w-0">
                      {cellTasks.slice(0, 3).map((task) => {
                        const done = task.status === 'completed';
                        const overdue = isTaskOverdue(task, todayKey);
                        return (
                          <div
                            key={task.id}
                            onClick={(e) => {
                              e.stopPropagation();
                              openEditModal(task);
                            }}
                            className={`flex items-center gap-1.5 px-1.5 py-1 rounded-md border text-[11px] leading-tight transition-colors ${
                              done
                                ? 'bg-emerald-100/75 border-emerald-300/80 text-emerald-900'
                                : overdue
                                ? 'bg-red-50 border-red-200 text-red-800'
                                : task.priority === 'high'
                                ? 'bg-amber-50 border-amber-200 text-amber-900'
                                : 'bg-[#EEF8F0] border-[#C6E3CC] text-emerald-950'
                            } hover:brightness-95`}
                            title={`${task.time ? `${task.time} · ` : ''}${task.title}`}
                          >
                            <button
                              type="button"
                              onClick={(e) => handleToggleComplete(task, e)}
                              className="shrink-0 flex items-center justify-center"
                              aria-label={done ? 'Bỏ hoàn thành' : 'Hoàn thành'}
                            >
                              {done ? (
                                <CheckCircle2 className="w-3.5 h-3.5 text-emerald-600" />
                              ) : overdue ? (
                                <AlertCircle className="w-3.5 h-3.5 text-red-600" />
                              ) : (
                                <Circle className="w-3.5 h-3.5 text-emerald-600/70 hover:text-emerald-800" />
                              )}
                            </button>
                            <span
                              className={`truncate font-medium ${
                                done ? 'line-through opacity-75' : ''
                              }`}
                            >
                              {task.time ? <span className="font-mono text-[10px] mr-1 opacity-75">{task.time}</span> : null}
                              {task.title}
                            </span>
                          </div>
                        );
                      })}

                      {cellTasks.length > 3 && (
                        <button
                          type="button"
                          onClick={(e) => {
                            e.stopPropagation();
                            setSelectedDateKey(cell.dateKey);
                            setSideTab('day');
                          }}
                          className="text-left px-1.5 py-0.5 text-[11px] font-semibold text-slate-600 hover:text-slate-900 tabular-nums"
                        >
                          +{cellTasks.length - 3} việc khác
                        </button>
                      )}
                    </div>

                    {/* Mobile: Compact Numeric State Indicators (Zero overflow) */}
                    {cellTasks.length > 0 && (
                      <div className="sm:hidden mt-auto flex flex-wrap items-center gap-1 pt-1">
                        {overdueInCell > 0 && (
                          <span className="text-[10px] font-bold text-red-600 tabular-nums leading-none">
                            !{overdueInCell}
                          </span>
                        )}
                        {upcomingInCell > 0 && (
                          <span className="text-[10px] font-bold text-emerald-800 tabular-nums leading-none">
                            •{upcomingInCell}
                          </span>
                        )}
                        {completedInCell > 0 && (
                          <span className="text-[10px] font-bold text-emerald-600 tabular-nums leading-none">
                            ✓{completedInCell}
                          </span>
                        )}
                      </div>
                    )}
                  </div>
                );
              })}
            </div>

            {/* Subtle Calendar Footer Legend */}
            <div className="px-4 py-2.5 bg-slate-50/70 flex flex-wrap items-center justify-between gap-2 text-xs text-slate-600">
              <div className="flex flex-wrap items-center gap-x-4 gap-y-1.5">
                <span className="inline-flex items-center gap-1.5">
                  <span className="w-3 h-3 rounded-sm bg-[#FDF8E8] border border-amber-300/80 inline-block" />
                  <span>Cuối tuần (T7/CN)</span>
                </span>
                <span className="inline-flex items-center gap-1.5 text-red-700 font-medium">
                  <span className="w-3 h-3 rounded-sm bg-red-100 border border-red-300 inline-block" />
                  <span>Ngày lễ</span>
                </span>
                <span className="inline-flex items-center gap-1.5">
                  <Circle className="w-3.5 h-3.5 text-emerald-600" /> Sắp tới
                </span>
                <span className="inline-flex items-center gap-1.5">
                  <AlertCircle className="w-3.5 h-3.5 text-red-600" /> Quá hạn
                </span>
                <span className="inline-flex items-center gap-1.5">
                  <CheckCircle2 className="w-3.5 h-3.5 text-emerald-600" /> Hoàn thành
                </span>
              </div>
              <span className="hidden sm:inline text-[11px] text-slate-400">
                Nhấp đúp vào ngày bất kỳ để tạo nhanh công việc
              </span>
            </div>
          </div>

          {/* SIDE OVERVIEW PANEL — CREAM GREEN THEME (Day Detail / Upcoming / Completed) */}
          <div className="bg-[#F3FAF4] border border-[#CFE5D5] rounded-xl overflow-hidden flex flex-col">
            {/* Panel Tabs */}
            <div className="p-2 border-b border-[#CFE5D5] bg-[#E5F2E8] grid grid-cols-3 gap-1">
              <button
                type="button"
                onClick={() => setSideTab('day')}
                className={`py-2 px-2 text-xs font-semibold rounded-lg transition-colors whitespace-nowrap ${
                  sideTab === 'day' ? 'bg-white text-emerald-950 shadow-sm' : 'text-emerald-900/70 hover:text-emerald-950'
                }`}
              >
                Theo ngày
              </button>
              <button
                type="button"
                onClick={() => setSideTab('upcoming')}
                className={`py-2 px-2 text-xs font-semibold rounded-lg transition-colors whitespace-nowrap tabular-nums ${
                  sideTab === 'upcoming' ? 'bg-white text-emerald-950 shadow-sm' : 'text-emerald-900/70 hover:text-emerald-950'
                }`}
              >
                Sắp tới ({upcomingQueue.length})
              </button>
              <button
                type="button"
                onClick={() => setSideTab('completed')}
                className={`py-2 px-2 text-xs font-semibold rounded-lg transition-colors whitespace-nowrap tabular-nums ${
                  sideTab === 'completed' ? 'bg-white text-emerald-950 shadow-sm' : 'text-emerald-900/70 hover:text-emerald-950'
                }`}
              >
                Xong ({completedList.length})
              </button>
            </div>

            {sideTab === 'day' && (
              <>
                <div className="px-4 py-3 border-b border-[#DCECE0] bg-[#ECF6EE] flex items-center justify-between gap-2">
                  <div className="min-w-0">
                    <div className="text-xs font-medium text-emerald-900/65">Lịch trong ngày</div>
                    <div className="text-sm font-bold text-slate-900 truncate tabular-nums">
                      {formatFullVietnameseDate(selectedDateKey)}
                    </div>
                    {getVietnameseHoliday(selectedDateKey) && (
                      <div className="text-xs font-semibold text-red-600 mt-0.5">
                        Ngày lễ: {getVietnameseHoliday(selectedDateKey)}
                      </div>
                    )}
                  </div>
                  <button
                    type="button"
                    onClick={() => openCreateModal(selectedDateKey)}
                    className="w-8 h-8 rounded-lg bg-emerald-800 hover:bg-emerald-900 text-white flex items-center justify-center shrink-0 transition-colors"
                    title="Thêm công việc cho ngày này"
                    aria-label="Thêm công việc cho ngày này"
                  >
                    <Plus className="w-4 h-4" />
                  </button>
                </div>

                <div className="max-h-[540px] overflow-y-auto">
                  {selectedDayTasks.length > 0 ? (
                    selectedDayTasks.map((task) => renderTaskRow(task, false))
                  ) : (
                    <div className="px-5 py-10 text-center">
                      <Calendar className="w-8 h-8 text-emerald-700/35 mx-auto mb-2" />
                      <p className="text-sm font-semibold text-slate-800">Chưa có kế hoạch nào</p>
                      <p className="text-xs text-slate-600 mt-1">
                        Tạo công việc cho ngày {formatDisplayDate(selectedDateKey)} để dễ theo dõi.
                      </p>
                      <button
                        type="button"
                        onClick={() => openCreateModal(selectedDateKey)}
                        className="mt-4 inline-flex items-center gap-1.5 px-3.5 py-2 text-xs font-semibold text-emerald-950 bg-[#E2F1E6] hover:bg-[#D4EAD9] rounded-lg transition-colors"
                      >
                        <Plus className="w-3.5 h-3.5" />
                        <span>Thêm việc cho ngày này</span>
                      </button>
                    </div>
                  )}
                </div>
              </>
            )}

            {sideTab === 'upcoming' && (
              <div className="max-h-[600px] overflow-y-auto">
                {upcomingQueue.length > 0 ? (
                  upcomingQueue.map((task) => renderTaskRow(task, true))
                ) : (
                  <div className="px-5 py-10 text-center">
                    <CalendarCheck className="w-8 h-8 text-emerald-700/35 mx-auto mb-2" />
                    <p className="text-sm font-semibold text-slate-800">Không có việc sắp tới</p>
                    <p className="text-xs text-slate-600 mt-1">
                      Tất cả công việc đã được hoàn thành hoặc chưa có kế hoạch mới.
                    </p>
                  </div>
                )}
              </div>
            )}

            {sideTab === 'completed' && (
              <div className="max-h-[600px] overflow-y-auto">
                {completedList.length > 0 ? (
                  completedList.map((task) => renderTaskRow(task, true))
                ) : (
                  <div className="px-5 py-10 text-center">
                    <CheckCircle2 className="w-8 h-8 text-emerald-700/35 mx-auto mb-2" />
                    <p className="text-sm font-semibold text-slate-800">Chưa có việc hoàn thành</p>
                    <p className="text-xs text-slate-600 mt-1">
                      Tích chọn ô vuông bên trái mỗi công việc khi đã xong.
                    </p>
                  </div>
                )}
              </div>
            )}
          </div>
        </div>
      ) : (
        /* CHRONOLOGICAL LIST VIEW — CREAM GREEN THEME */
        <div className="grid grid-cols-1 lg:grid-cols-2 gap-5 items-start">
          {/* Upcoming & Overdue Column */}
          <div className="bg-[#F3FAF4] border border-[#CFE5D5] rounded-xl overflow-hidden">
            <div className="px-4 py-3 border-b border-[#CFE5D5] bg-[#E5F2E8] flex items-center justify-between">
              <div className="flex items-center gap-2">
                <Clock className="w-4 h-4 text-emerald-800" />
                <h2 className="text-sm font-bold text-emerald-950">
                  Công việc sắp tới & quá hạn
                </h2>
              </div>
              <span className="text-xs font-semibold text-emerald-900/75 tabular-nums">
                {upcomingQueue.length} việc
              </span>
            </div>
            <div>
              {upcomingQueue.length > 0 ? (
                upcomingQueue.map((task) => renderTaskRow(task, true))
              ) : (
                <div className="px-6 py-12 text-center">
                  <CalendarCheck className="w-8 h-8 text-emerald-700/35 mx-auto mb-2" />
                  <p className="text-sm font-semibold text-slate-800">Chưa có công việc sắp tới</p>
                  <button
                    type="button"
                    onClick={() => openCreateModal(todayKey)}
                    className="mt-3 inline-flex items-center gap-1.5 px-3.5 py-2 text-xs font-semibold text-white bg-emerald-800 hover:bg-emerald-900 rounded-lg transition-colors"
                  >
                    <Plus className="w-3.5 h-3.5" />
                    <span>Tạo công việc đầu tiên</span>
                  </button>
                </div>
              )}
            </div>
          </div>

          {/* Completed Column */}
          <div className="bg-[#F3FAF4] border border-[#CFE5D5] rounded-xl overflow-hidden">
            <div className="px-4 py-3 border-b border-[#CFE5D5] bg-[#E5F2E8] flex items-center justify-between">
              <div className="flex items-center gap-2">
                <CheckCircle2 className="w-4 h-4 text-emerald-700" />
                <h2 className="text-sm font-bold text-emerald-950">Công việc đã hoàn thành</h2>
              </div>
              <span className="text-xs font-semibold text-emerald-900/75 tabular-nums">
                {completedList.length} việc
              </span>
            </div>
            <div>
              {completedList.length > 0 ? (
                completedList.map((task) => renderTaskRow(task, true))
              ) : (
                <div className="px-6 py-12 text-center">
                  <CheckCircle2 className="w-8 h-8 text-emerald-700/35 mx-auto mb-2" />
                  <p className="text-sm font-semibold text-slate-800">Chưa có công việc hoàn thành</p>
                  <p className="text-xs text-slate-600 mt-1">
                    Các công việc đánh dấu xong sẽ tự động chuyển sang đây để lưu vết.
                  </p>
                </div>
              )}
            </div>
          </div>
        </div>
      )}

      {/* CREATE / EDIT TASK MODAL */}
      {isModalOpen &&
        createPortal(
          <div
            className="fixed inset-0 bg-slate-900/55 backdrop-blur-sm z-[120] flex items-center justify-center p-4"
            onClick={() => setIsModalOpen(false)}
          >
            <div
              className="bg-white rounded-2xl shadow-2xl w-full max-w-xl max-h-[90dvh] flex flex-col border border-slate-200 overflow-hidden"
              onClick={(e) => e.stopPropagation()}
            >
              {/* Modal Header */}
              <div className="px-5 py-4 border-b border-slate-200 flex items-center justify-between gap-3 shrink-0">
                <div>
                  <h2 className="text-base font-bold text-slate-900">
                    {editingTask ? 'Cập nhật công việc' : 'Tạo kế hoạch công việc'}
                  </h2>
                  <p className="text-xs text-slate-500 mt-0.5">
                    Lên lịch ngày thực hiện để theo dõi trên bảng lịch.
                  </p>
                </div>
                <button
                  type="button"
                  onClick={() => setIsModalOpen(false)}
                  className="w-9 h-9 rounded-lg flex items-center justify-center text-slate-400 hover:text-slate-700 hover:bg-slate-100 transition-colors"
                  aria-label="Đóng"
                >
                  <X className="w-5 h-5" />
                </button>
              </div>

              {/* Modal Form */}
              <form onSubmit={handleSaveTask} className="p-5 space-y-4 overflow-y-auto">
                <div>
                  <label className="block text-xs font-bold text-slate-700 mb-1.5">
                    Tên công việc <span className="text-red-500">*</span>
                  </label>
                  <input
                    type="text"
                    value={formTitle}
                    onChange={(e) => setFormTitle(e.target.value)}
                    placeholder="Ví dụ: Chốt công nợ khách hàng tháng 12, Kiểm tra Booking..."
                    className="w-full px-3.5 h-10 rounded-xl border border-slate-300 text-base sm:text-sm outline-none focus:ring-2 focus:ring-slate-900/10 focus:border-slate-500"
                    autoFocus
                  />
                </div>

                <div className="grid grid-cols-1 sm:grid-cols-3 gap-3 items-end">
                  <div>
                    <label className="block text-xs font-bold text-slate-700 mb-1.5 whitespace-nowrap">
                      Ngày thực hiện <span className="text-red-500">*</span>
                    </label>
                    <input
                      type="date"
                      value={formDate}
                      onChange={(e) => setFormDate(e.target.value)}
                      className="w-full px-3 h-10 rounded-xl border border-slate-300 text-base sm:text-sm tabular-nums outline-none focus:ring-2 focus:ring-slate-900/10 focus:border-slate-500"
                    />
                  </div>

                  <div>
                    <label className="block text-xs font-bold text-slate-700 mb-1.5 whitespace-nowrap">
                      Đến ngày
                    </label>
                    <input
                      type="date"
                      value={formEndDate}
                      min={formDate}
                      onChange={(e) => setFormEndDate(e.target.value)}
                      className="w-full px-3 h-10 rounded-xl border border-slate-300 text-base sm:text-sm tabular-nums outline-none focus:ring-2 focus:ring-slate-900/10 focus:border-slate-500"
                    />
                  </div>

                  <div>
                    <label className="block text-xs font-bold text-slate-700 mb-1.5 whitespace-nowrap">
                      Giờ (tùy chọn)
                    </label>
                    <input
                      type="time"
                      value={formTime}
                      onChange={(e) => setFormTime(e.target.value)}
                      className="w-full px-3 h-10 rounded-xl border border-slate-300 text-base sm:text-sm tabular-nums outline-none focus:ring-2 focus:ring-slate-900/10 focus:border-slate-500"
                    />
                  </div>
                </div>

                <div className="grid grid-cols-1 sm:grid-cols-2 gap-3 items-end">
                  <div>
                    <label className="block text-xs font-bold text-slate-700 mb-1.5 whitespace-nowrap">
                      Mức ưu tiên
                    </label>
                    <div className="grid grid-cols-3 gap-1.5">
                      {(['low', 'medium', 'high'] as TaskPriority[]).map((p) => (
                        <button
                          key={p}
                          type="button"
                          onClick={() => setFormPriority(p)}
                          className={`h-9 px-2 rounded-lg border text-xs font-semibold flex items-center justify-center whitespace-nowrap transition-colors ${
                            formPriority === p
                              ? 'bg-slate-900 text-white border-slate-900'
                              : 'bg-white text-slate-700 border-slate-200 hover:bg-slate-50'
                          }`}
                        >
                          {PRIORITY_META[p].label}
                        </button>
                      ))}
                    </div>
                  </div>

                  <div>
                    <label className="block text-xs font-bold text-slate-700 mb-1.5 whitespace-nowrap">
                      Trạng thái
                    </label>
                    <div className="grid grid-cols-2 gap-1.5">
                      <button
                        type="button"
                        onClick={() => setFormStatus('upcoming')}
                        className={`h-9 px-2 rounded-lg border text-xs font-semibold whitespace-nowrap transition-colors ${
                          formStatus === 'upcoming'
                            ? 'bg-indigo-600 text-white border-indigo-600'
                            : 'bg-white text-slate-700 border-slate-200 hover:bg-slate-50'
                        }`}
                      >
                        Sắp tới
                      </button>
                      <button
                        type="button"
                        onClick={() => setFormStatus('completed')}
                        className={`h-9 px-2 rounded-lg border text-xs font-semibold whitespace-nowrap transition-colors ${
                          formStatus === 'completed'
                            ? 'bg-emerald-600 text-white border-emerald-600'
                            : 'bg-white text-slate-700 border-slate-200 hover:bg-slate-50'
                        }`}
                      >
                        Hoàn thành
                      </button>
                    </div>
                  </div>
                </div>

                <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                  <div>
                    <label className="block text-xs font-bold text-slate-700 mb-1.5">
                      Nhóm công việc
                    </label>
                    <select
                      value={formCategory}
                      onChange={(e) => setFormCategory(e.target.value)}
                      className="w-full px-3 h-10 rounded-xl border border-slate-300 bg-white text-base sm:text-sm outline-none focus:ring-2 focus:ring-slate-900/10 focus:border-slate-500"
                    >
                      {CATEGORY_OPTIONS.map((cat) => (
                        <option key={cat} value={cat}>
                          {cat}
                        </option>
                      ))}
                    </select>
                  </div>

                  <div>
                    <label className="block text-xs font-bold text-slate-700 mb-1.5">
                      Người phụ trách
                    </label>
                    <div className="relative">
                      <User className="w-4 h-4 text-slate-400 absolute left-3 top-1/2 -translate-y-1/2 pointer-events-none" />
                      <input
                        type="text"
                        list="kb-task-assignees"
                        value={formAssignee}
                        onChange={(e) => setFormAssignee(e.target.value)}
                        placeholder="Nhập tên người thực hiện..."
                        className="w-full pl-9 pr-3 h-10 rounded-xl border border-slate-300 text-base sm:text-sm outline-none focus:ring-2 focus:ring-slate-900/10 focus:border-slate-500"
                      />
                      <datalist id="kb-task-assignees">
                        {uniqueAssignees.map((name) => (
                          <option key={name} value={name} />
                        ))}
                      </datalist>
                    </div>
                  </div>
                </div>

                <div>
                  <label className="block text-xs font-bold text-slate-700 mb-1.5">
                    Ghi chú chi tiết
                  </label>
                  <textarea
                    rows={3}
                    value={formDescription}
                    onChange={(e) => setFormDescription(e.target.value)}
                    placeholder="Nội dung chi tiết, mã job/booking liên quan hoặc ghi chú cần nhớ..."
                    className="w-full px-3.5 py-2.5 rounded-xl border border-slate-300 text-base sm:text-sm outline-none focus:ring-2 focus:ring-slate-900/10 focus:border-slate-500 resize-none"
                  />
                </div>

                {formError && (
                  <div className="p-3 rounded-xl bg-red-50 border border-red-200 text-red-700 text-xs font-medium flex items-center gap-2">
                    <AlertCircle className="w-4 h-4 shrink-0" />
                    <span>{formError}</span>
                  </div>
                )}

                {/* Modal Footer Actions */}
                <div className="pt-2 border-t border-slate-100 flex items-center justify-between gap-2">
                  <div>
                    {editingTask && (
                      confirmDeleteId === editingTask.id ? (
                        <div className="flex items-center gap-1.5">
                          <button
                            type="button"
                            onClick={() => handleDeleteTask(editingTask.id)}
                            className="px-3 h-9 rounded-lg bg-red-600 hover:bg-red-700 text-white text-xs font-bold transition-colors"
                          >
                            Xác nhận xóa
                          </button>
                          <button
                            type="button"
                            onClick={() => setConfirmDeleteId(null)}
                            className="px-2.5 h-9 rounded-lg bg-slate-100 hover:bg-slate-200 text-slate-600 text-xs font-semibold transition-colors"
                          >
                            Thôi
                          </button>
                        </div>
                      ) : (
                        <button
                          type="button"
                          onClick={() => setConfirmDeleteId(editingTask.id)}
                          className="inline-flex items-center gap-1.5 px-3 h-9 rounded-lg text-red-600 hover:bg-red-50 text-xs font-semibold transition-colors"
                        >
                          <Trash2 className="w-4 h-4" />
                          <span>Xóa</span>
                        </button>
                      )
                    )}
                  </div>

                  <div className="flex items-center gap-2">
                    <button
                      type="button"
                      onClick={() => setIsModalOpen(false)}
                      className="px-4 h-10 rounded-xl border border-slate-200 bg-white hover:bg-slate-50 text-slate-700 text-sm font-semibold transition-colors"
                    >
                      Hủy
                    </button>
                    <button
                      type="submit"
                      className="px-5 h-10 rounded-xl bg-slate-900 hover:bg-slate-800 text-white text-sm font-semibold transition-colors"
                    >
                      {editingTask ? 'Lưu thay đổi' : 'Lưu kế hoạch'}
                    </button>
                  </div>
                </div>
              </form>
            </div>
          </div>,
          document.body
        )}
    </div>
  );
};
