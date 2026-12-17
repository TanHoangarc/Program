import React, { useState, useRef, useEffect, useMemo } from "react";
import {
  Plus,
  Edit2,
  Trash2,
  Search,
  FileDown,
  Copy,
  FileSpreadsheet,
  Filter,
  X,
  Upload,
  MoreVertical,
  ChevronLeft,
  ChevronRight,
  DollarSign,
  FileText,
  Anchor,
  AlertCircle,
  RotateCcw,
  HandCoins,
  CloudUpload,
} from "lucide-react";
import {
  JobData,
  Customer,
  BookingSummary,
  BookingCostDetails,
  ShippingLine,
} from "../types";
import { JobModal } from "../components/JobModal";
import { BookingDetailModal } from "../components/BookingDetailModal";
import {
  QuickReceiveModal,
  ReceiveMode,
} from "../components/QuickReceiveModal";
import { PaymentMismatchModal } from "../components/PaymentMismatchModal";
import { useNotification } from "../contexts/NotificationContext";
import {
  calculateBookingSummary,
  getPaginationRange,
  formatDateVN,
  calculatePaymentStatus,
} from "../utils";
import { MONTHS, YEARS, BANKS } from "../constants";
import * as XLSX from "xlsx";
import ExcelJS from "exceljs";
import axios from "axios";
import { getAccessToken, googleSignIn, initAuth } from "../utils/auth";
import {
  getFirstSheetTitle,
  getSheetValues,
  clearSheetValues,
  updateSheetValues,
} from "../utils/googleSheets";

const BACKEND_URL = "https://api.kimberry.id.vn";

interface JobEntryProps {
  jobs: JobData[];
  onAddJob: (job: JobData) => void;
  onEditJob: (job: JobData) => void;
  onDeleteJob: (id: string) => void;
  customers: Customer[];
  onAddCustomer: (customer: Customer) => void;
  lines: ShippingLine[];
  onAddLine: (line: string) => void;
  initialJobId?: string | null;
  onClearTargetJob?: () => void;
  customReceipts?: any[];
  onUnlinkCustomReceipt?: (receiptId: string, jobId: string, jobCode: string) => void;
  onDeleteCustomReceipt?: (receiptId: string) => void;
}

export const JobEntry: React.FC<JobEntryProps> = ({
  jobs,
  onAddJob,
  onEditJob,
  onDeleteJob,
  customers,
  onAddCustomer,
  lines,
  onAddLine,
  initialJobId,
  onClearTargetJob,
  customReceipts = [],
  onUnlinkCustomReceipt,
  onDeleteCustomReceipt,
}) => {
  const { alert, confirm } = useNotification();
  const [isModalOpen, setIsModalOpen] = useState(false);
  const [editingJob, setEditingJob] = useState<JobData | null>(null);
  const [isViewMode, setIsViewMode] = useState(false);
  const [viewingBooking, setViewingBooking] = useState<BookingSummary | null>(
    null,
  );
  const fileInputRef = useRef<HTMLInputElement>(null);
  const [activeMenuId, setActiveMenuId] = useState<string | null>(null);
  const [selectedRowId, setSelectedRowId] = useState<string | null>(null); // State for highlighting row
  const [mismatchModalJobId, setMismatchModalJobId] = useState<string | null>(
    null,
  );

  const [quickReceiveJob, setQuickReceiveJob] = useState<JobData | null>(null);
  const [quickReceiveMode, setQuickReceiveMode] =
    useState<ReceiveMode>("local");
  const [targetExtensionId, setTargetExtensionId] = useState<string | null>(
    null,
  ); // Added State
  const [isQuickReceiveOpen, setIsQuickReceiveOpen] = useState(false);

  const mismatchModalJob = useMemo(
    () => (mismatchModalJobId ? jobs.find((j) => j.id === mismatchModalJobId) || null : null),
    [mismatchModalJobId, jobs],
  );

  const [isSyncing, setIsSyncing] = useState(false);

  useEffect(() => {
    initAuth();
  }, []);

  // Filters
  const [filterJobCode, setFilterJobCode] = useState("");
  const [filterInvoice, setFilterInvoice] = useState("");
  const [filterMonth, setFilterMonth] = useState("");
  const [filterYear, setFilterYear] = useState("");
  const [filterCustomer, setFilterCustomer] = useState("");
  const [filterBooking, setFilterBooking] = useState("");
  const [filterDeposit, setFilterDeposit] = useState("");
  const [filterBank, setFilterBank] = useState("");
  const [showMobileFilters, setShowMobileFilters] = useState(false);

  const activeFilterCount = [
    filterJobCode,
    filterInvoice,
    filterMonth,
    filterYear,
    filterCustomer,
    filterBooking,
    filterDeposit,
    filterBank,
  ].filter((v) => String(v || "").trim() !== "").length;

  // Pagination State
  const [currentPage, setCurrentPage] = useState(1);
  const ITEMS_PER_PAGE = 10;

  useEffect(() => {
    const handleClickOutside = (event: MouseEvent) => {
      if (
        activeMenuId &&
        !(event.target as Element).closest(".action-menu-container")
      ) {
        setActiveMenuId(null);
      }
    };
    document.addEventListener("mousedown", handleClickOutside);
    return () => document.removeEventListener("mousedown", handleClickOutside);
  }, [activeMenuId]);

  // Reset pagination when filters change
  useEffect(() => {
    setCurrentPage(1);
  }, [
    filterJobCode,
    filterInvoice,
    filterMonth,
    filterYear,
    filterCustomer,
    filterBooking,
    filterDeposit,
    filterBank,
  ]);

  // Auto-open Job if ID provided
  useEffect(() => {
    if (initialJobId && jobs.length > 0) {
      const jobToView = jobs.find((j) => j.id === initialJobId);
      if (jobToView) {
        try {
          const safeJob = JSON.parse(JSON.stringify(jobToView));
          setEditingJob(safeJob);
          setIsViewMode(true);
          setIsModalOpen(true);
          setSelectedRowId(initialJobId); // Highlight on auto-open
        } catch (err) {
          console.error("Error parsing job for view", err);
        }
      }
      if (onClearTargetJob) {
        onClearTargetJob();
      }
    }
  }, [initialJobId, jobs, onClearTargetJob]);

  // --- CALCULATE USED DOC NOS (For Auto-Increment in QuickReceive) ---
  const usedDocNos = useMemo(() => {
    const list: string[] = [];

    // 1. From Custom Receipts (Thu Khác)
    if (customReceipts) {
      customReceipts.forEach((r) => {
        if (r.docNo) list.push(r.docNo);
        if (r.additionalReceipts) {
          r.additionalReceipts.forEach((ar: any) => {
            if (ar.docNo) list.push(ar.docNo);
          });
        }
      });
    }

    // 2. From Jobs (Additional Receipts)
    jobs.forEach((j) => {
      if (j.additionalReceipts) {
        j.additionalReceipts.forEach((r) => {
          if (r.docNo) list.push(r.docNo);
        });
      }
    });

    return list;
  }, [customReceipts, jobs]);

  const handleAddNew = () => {
    setEditingJob(null);
    setIsViewMode(false);
    setIsModalOpen(true);
    setSelectedRowId(null); // Clear highlight on add new
  };

  const handleEdit = (job: JobData) => {
    setEditingJob(JSON.parse(JSON.stringify(job)));
    setIsViewMode(false);
    setIsModalOpen(true);
    setActiveMenuId(null);
    setSelectedRowId(job.id); // Highlight
  };

  const handleRowClick = (job: JobData, e: React.MouseEvent) => {
    if ((e.target as Element).closest(".action-menu-container")) return;

    setSelectedRowId(job.id); // Highlight clicked row

    try {
      const safeJob = JSON.parse(JSON.stringify(job));
      setEditingJob(safeJob);
      setIsViewMode(true);
      setIsModalOpen(true);
    } catch (err) {
      console.error("Error parsing job data", err);
      alert("Có lỗi khi mở Job này. Vui lòng kiểm tra lại dữ liệu.", "Lỗi");
    }
  };

  const handleDuplicate = (job: JobData) => {
    const newJob: JobData = {
      ...job,
      id: Date.now().toString(),
      jobCode: `${job.jobCode} (Copy)`,
      booking: job.booking ? `${job.booking}` : "",
    };
    onAddJob(newJob);
    setActiveMenuId(null);
  };

  const handleDelete = async (id: string) => {
    if (await confirm("Bạn có chắc chắn muốn xóa Job này?", "Xác nhận xóa")) {
      onDeleteJob(id);
    }
    setActiveMenuId(null);
  };

  const handleQuickReceive = (
    job: JobData,
    mode: ReceiveMode,
    extId?: string,
  ) => {
    setQuickReceiveJob(job);
    setQuickReceiveMode(mode);
    setTargetExtensionId(extId || null); // Capture specific extension ID
    setIsQuickReceiveOpen(true);
    setActiveMenuId(null);
    setSelectedRowId(job.id); // Highlight when quick receiving
  };

  const handleSaveQuickReceive = (updatedJob: JobData) => {
    onEditJob(updatedJob);
  };

  const handleSave = (job: JobData, newCustomer?: Customer) => {
    if (newCustomer) {
      onAddCustomer(newCustomer);
    }
    if (editingJob) {
      onEditJob(job);
    } else {
      onAddJob(job);
    }
    setIsModalOpen(false);
  };

  const handleViewBookingDetails = (bookingId: string) => {
    const summary = calculateBookingSummary(jobs, bookingId);
    if (summary) {
      setViewingBooking(summary);
    }
  };

  const handleSaveBookingDetails = (updatedDetails: BookingCostDetails) => {
    if (!viewingBooking) return;
    viewingBooking.jobs.forEach((job) => {
      const updatedJob = { ...job, bookingCostDetails: updatedDetails };
      onEditJob(updatedJob);
    });
    if (editingJob && editingJob.booking === viewingBooking.bookingId) {
      setEditingJob((prev) =>
        prev ? { ...prev, bookingCostDetails: updatedDetails } : null,
      );
    }
    setViewingBooking(null);
  };

  const handleImportClick = () => fileInputRef.current?.click();

  const handleFileUpload = (e: React.ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    if (!file) return;

    const reader = new FileReader();
    reader.onload = (evt) => {
      const bstr = evt.target?.result;
      const wb = XLSX.read(bstr, { type: "binary" });
      const wsname = wb.SheetNames[0];
      const ws = wb.Sheets[wsname];
      const data = XLSX.utils.sheet_to_json(ws);

      let addedCount = 0;
      let updatedCount = 0;

      data.forEach((row: any) => {
        const rowJobCode = row["Job"] || row["Job Code"];

        const mappedData: Partial<JobData> = {
          month: row["Tháng"]?.toString() || "1",
          year: row["Năm"] ? Number(row["Năm"]) : new Date().getFullYear(),
          jobCode: rowJobCode || `IMP-${Date.now()}`,
          booking: row["Booking"] || "",
          consol: row["Consol"] || "",
          line: row["Line"] || "",
          customerName: row["Customer"] || "",
          hbl: row["HBL"] || "",
          transit: row["Transit"] || "HCM",
          cost: Number(row["Cost"]) || 0,
          sell: Number(row["Sell"]) || 0,
          profit: Number(row["Profit"]) || 0,
          cont20: Number(row["Cont 20"]) || 0,
          cont40: Number(row["Cont 40"]) || 0,
          chiPayment: Number(row["Chi Payment"]) || 0,
          chiCuoc: Number(row["Chi Cược"]) || 0,
          ngayChiCuoc: row["Ngày Chi Cược"] || "",
          ngayChiHoan: row["Ngày Chi Hoàn"] || "",
          localChargeTotal:
            Number(row["Thu Payment (Local Charge)"]) ||
            Number(row["Thu Payment"]) ||
            0,
          localChargeInvoice: String(
            row["Invoice Thu"] || row["Invoice"] || "",
          ),
          bank: row["Ngân hàng"] || "",
          thuCuoc: Number(row["Thu Cược"]) || 0,
          ngayThuCuoc: row["Ngày Thu Cược"] || "",
          ngayThuHoan: row["Ngày Thu Hoàn"] || "",
          extensions: [],
        };

        const existingJob = jobs.find((j) => j.jobCode === mappedData.jobCode);

        if (existingJob) {
          const updatedJob: JobData = {
            ...existingJob,
            ...mappedData,
            id: existingJob.id,
            extensions: existingJob.extensions || [],
            bookingCostDetails: existingJob.bookingCostDetails,
          };
          onEditJob(updatedJob);
          updatedCount++;
        } else {
          const newJob: JobData = {
            ...(mappedData as JobData),
            id: Date.now().toString() + Math.random().toString().slice(2, 5),
          };
          onAddJob(newJob);
          addedCount++;
        }
      });
      alert(
        `Hoàn tất nhập dữ liệu:\n- Thêm mới: ${addedCount}\n- Cập nhật: ${updatedCount}`,
        "Thành công",
      );
      if (fileInputRef.current) fileInputRef.current.value = "";
    };
    reader.readAsBinaryString(file);
  };

  const handleExportExcel = () => {
    const dataToExport = filteredJobs.map((job) => {
      const extTotal = (job.extensions || []).reduce(
        (sum, ext) => sum + ext.total,
        0,
      );
      const extInvoices = (job.extensions || [])
        .map((ext) => ext.invoice)
        .filter(Boolean)
        .join(", ");
        
      const custName = (job.customerName || "").toUpperCase();
      const isLongHoang =
        custName.includes("LONG HOANG") ||
        custName.includes("LONGHOANG") ||
        custName.includes("LHK");
        
      const finalSell = isLongHoang ? (job.sell || 0) + extTotal : job.sell;

      return {
        Năm: job.year,
        Tháng: job.month,
        "Job Code": job.jobCode,
        Booking: job.booking,
        Consol: job.consol,
        Line: job.line,
        Customer: job.customerName,
        HBL: job.hbl,
        Transit: job.transit,
        Cost: job.cost,
        Sell: finalSell,
        Profit: job.profit,
        "Cont 20": job.cont20,
        "Cont 40": job.cont40,
        "Thu Payment (Local Charge)": job.localChargeTotal,
        "Invoice Thu": job.localChargeInvoice,
        "Ngân hàng": job.bank,
        "Mã KH Cược":
          customers.find((c) => c?.id === job.maKhCuocId)?.code || "",
        "Thu Cược": job.thuCuoc,
        "Ngày Thu Cược": formatDateVN(job.ngayThuCuoc),
        "Ngày Thu Hoàn": formatDateVN(job.ngayThuHoan),
        "Thu Gia Hạn": extTotal,
        "Invoice Gia Hạn": extInvoices,
      };
    });
    const ws = XLSX.utils.json_to_sheet(dataToExport);
    const wb = XLSX.utils.book_new();
    XLSX.utils.book_append_sheet(wb, ws, "Danh Sach Job");
    XLSX.writeFile(wb, `Logistics_Job_Data.xlsx`);
  };

  const handleSyncToGoogleSheets = async () => {
    if (!filterYear) {
      alert(
        "Vui lòng chọn Năm để thực hiện cập nhật lên Google Sheets.",
        "Thông báo",
      );
      return;
    }
    if (!filterMonth) {
      alert(
        "Vui lòng chọn Tháng để thực hiện cập nhật lên Google Sheets.",
        "Thông báo",
      );
      return;
    }
    if (!filterCustomer) {
      alert(
        "Vui lòng chọn Khách hàng để thực hiện cập nhật lên Google Sheets.",
        "Thông báo",
      );
      return;
    }

    if (filteredJobs.length === 0) {
      const ok = await confirm(
        `Không có dữ liệu Job nào hiển thị trên web cho Tháng ${filterMonth}/${filterYear} và Khách hàng đã chọn. Nếu tiếp tục, dữ liệu của Tháng ${filterMonth} trên Google Sheet sẽ bị xóa và không được thêm mới. Bạn có chắc chắn muốn tiếp tục không?`,
        "Xác nhận xóa & cập nhật trống",
      );
      if (!ok) return;
    } else {
      const ok = await confirm(
        `Hệ thống sẽ cập nhật ${filteredJobs.length} Job của Tháng ${filterMonth}/${filterYear} lên Google Sheet.\n\nLưu ý: Toàn bộ dữ liệu hiện tại của "Tháng ${filterMonth}" trên Google Sheet sẽ bị xóa và thay thế bằng dữ liệu mới nhất này.\nCác dữ liệu tháng khác sẽ được giữ nguyên. Bạn có muốn tiếp tục?`,
        "Xác nhận cập nhật Google Sheet",
      );
      if (!ok) return;
    }

    setIsSyncing(true);
    try {
      let token = await getAccessToken();
      if (!token) {
        const authResult = await googleSignIn();
        if (!authResult) {
          throw new Error("Không thể đăng nhập bằng tài khoản Google.");
        }
        token = authResult.accessToken;
      }

      const SPREADSHEET_ID = "1wBP35lmgb1-wXpzFBRbEytSdj-R2TM-PnT0UmnoiXXo";

      const sheetTitle = "KIMBERRY";
      const existingRows = await getSheetValues(
        token,
        SPREADSHEET_ID,
        sheetTitle,
      );

      const targetMonthStr = `Tháng ${filterMonth}`;

      const headerRow =
        existingRows.length > 0
          ? existingRows[0]
          : [
              "Tháng",
              "Job code",
              "Booking",
              "HBL",
              "Line",
              "Cont 20",
              "Cont 40",
              "Sell",
            ];

      const otherRows = existingRows.slice(1).filter((row) => {
        const rowMonth = row[0] ? String(row[0]).trim() : "";
        return rowMonth.toLowerCase() !== targetMonthStr.toLowerCase();
      });

      const newRows = filteredJobs.map((job) => {
        const extTotal = (job.extensions || []).reduce(
          (sum, ext) => sum + ext.total,
          0,
        );
        const custName = (job.customerName || "").toUpperCase();
        const isLongHoang =
          custName.includes("LONG HOANG") ||
          custName.includes("LONGHOANG") ||
          custName.includes("LHK");
        const finalSell = isLongHoang ? (job.sell || 0) + extTotal : (job.sell || 0);

        return [
          `Tháng ${job.month}`,
          job.jobCode || "",
          job.booking || "",
          job.hbl || "",
          job.line || "",
          job.cont20 || 0,
          job.cont40 || 0,
          finalSell,
        ];
      });

      const mergedRows = [headerRow, ...otherRows, ...newRows];

      await clearSheetValues(token, SPREADSHEET_ID, sheetTitle);
      await updateSheetValues(token, SPREADSHEET_ID, sheetTitle, mergedRows);

      alert("Đã cập nhật dữ liệu lên Google Sheets thành công!", "Thành công");
    } catch (err: any) {
      console.error("Lỗi đồng bộ Google Sheets:", err);
      alert(`Đồng bộ thất bại: ${err.message || err}`, "Thất bại");
    } finally {
      setIsSyncing(false);
    }
  };

  const handleExportCongTrinh = async () => {
    if (filteredJobs.length === 0) {
      alert("Không có dữ liệu Job đã lọc để xuất công trình.", "Thông báo");
      return;
    }

    const workbook = new ExcelJS.Workbook();
    let templateBuffer: ArrayBuffer | null = null;

    try {
      const templateFileName = "Cong_Trinh.xlsx";
      const staticUrl = `${BACKEND_URL}/uploads/Invoice/${templateFileName}?v=${Date.now()}`;
      const response = await axios.get(staticUrl, {
        responseType: "arraybuffer",
      });
      templateBuffer = response.data;
    } catch (err) {
      console.warn("Could not load Cong_Trinh.xlsx template from server", err);
    }

    if (templateBuffer) {
      await workbook.xlsx.load(templateBuffer);
    } else {
      workbook.addWorksheet("Cong Trinh");
    }

    const worksheet = workbook.getWorksheet(1);
    if (!worksheet) return;

    const START_ROW = 8;
    const styleRow = templateBuffer ? worksheet.getRow(START_ROW) : null;

    const currentYear = new Date().getFullYear();

    filteredJobs.forEach((job, index) => {
      if (!job.jobCode) return;
      const currentRowIndex = START_ROW + index;
      const excelRow = worksheet.getRow(currentRowIndex);

      if (styleRow && currentRowIndex > START_ROW) {
        for (let i = 1; i <= styleRow.cellCount; i++) {
          const sourceCell = styleRow.getCell(i);
          const targetCell = excelRow.getCell(i);
          targetCell.style = sourceCell.style;
          if (sourceCell.border) targetCell.border = sourceCell.border;
          if (sourceCell.fill) targetCell.fill = sourceCell.fill;
          if (sourceCell.font) targetCell.font = sourceCell.font;
          if (sourceCell.alignment) targetCell.alignment = sourceCell.alignment;
        }
        excelRow.height = styleRow.height;
      }

      const yy = (job.year || currentYear).toString().slice(-2);
      const mm = String(job.month || "").padStart(2, "0");

      const projectCode = `K${yy}${mm}${job.jobCode}`;
      excelRow.getCell(1).value = projectCode;
      excelRow.getCell(2).value = job.jobCode;
      excelRow.commit();
    });

    const buffer = await workbook.xlsx.writeBuffer();
    const fileName = "Cong_Trinh.xlsx";

    try {
      const formData = new FormData();
      const blob = new Blob([buffer], {
        type: "application/vnd.openxmlformats-officedocument.spreadsheetml.sheet",
      });
      formData.append("file", blob, fileName);
      formData.append("targetDir", "E:\\ServerData");
      const response = await axios.post(`${BACKEND_URL}/save-excel`, formData, {
        headers: { "Content-Type": "multipart/form-data" },
      });
      if (response.data?.success) {
        alert(
          `Đã xuất và lưu file "${fileName}" vào E:\\ServerData thành công!`,
          "Thành công",
        );
      } else {
        throw new Error(
          response.data?.message || "Server did not confirm save.",
        );
      }
    } catch (err) {
      console.warn(
        "Không thể lưu trực tiếp vào Server. Đang tải xuống máy...",
        err,
      );
      const blob = new Blob([buffer], {
        type: "application/vnd.openxmlformats-officedocument.spreadsheetml.sheet",
      });
      const url = window.URL.createObjectURL(blob);
      const anchor = document.createElement("a");
      anchor.href = url;
      anchor.download = fileName;
      anchor.click();
      window.URL.revokeObjectURL(url);
    }
  };

  const filteredJobs = useMemo(() => {
    let matches = jobs.filter((job) => {
      const jCode = String(job.jobCode || "");
      const jBooking = String(job.booking || "");

      const matchesYear = filterYear ? job.year === Number(filterYear) : true;
      const matchesJobCode = filterJobCode
        ? jCode.toLowerCase().includes(filterJobCode.toLowerCase())
        : true;
      const searchInv = filterInvoice.trim().toLowerCase();
      const matchesInvoice = !searchInv
        ? true
        : (job.localChargeInvoice &&
            String(job.localChargeInvoice).toLowerCase().includes(searchInv)) ||
          (job.extensions &&
            job.extensions.some(
              (ext) =>
                ext.invoice &&
                String(ext.invoice).toLowerCase().includes(searchInv),
            )) ||
          (job.costDetails?.localCharge?.invoice &&
            String(job.costDetails.localCharge.invoice)
              .toLowerCase()
              .includes(searchInv)) ||
          (job.costDetails?.additionalLocalCharges &&
            job.costDetails.additionalLocalCharges.some(
              (c) =>
                c.invoice && String(c.invoice).toLowerCase().includes(searchInv),
            )) ||
          (job.costDetails?.extensionCosts &&
            job.costDetails.extensionCosts.some(
              (c) =>
                c.invoice && String(c.invoice).toLowerCase().includes(searchInv),
            ));
      const matchesDeposit =
        filterDeposit === "pending"
          ? job.thuCuoc > 0 && !job.ngayThuHoan
          : filterDeposit === "refunded"
            ? !!job.ngayThuHoan
            : true;
      const matchesMonth = filterMonth ? job.month === filterMonth : true;
      const matchesCustomer = filterCustomer
        ? job.customerId === filterCustomer
        : true;
      const matchesBooking = filterBooking
        ? jBooking.toLowerCase().includes(filterBooking.toLowerCase())
        : true;
      const matchesBank = !filterBank
        ? true
        : (job.bank || "").trim().toLowerCase() ===
          filterBank.trim().toLowerCase();

      return (
        matchesJobCode &&
        matchesInvoice &&
        matchesDeposit &&
        matchesMonth &&
        matchesCustomer &&
        matchesBooking &&
        matchesYear &&
        matchesBank
      );
    });

    return matches.sort((a, b) => {
      const yearDiff = (b.year || 0) - (a.year || 0);
      if (yearDiff !== 0) return yearDiff;
      const monthDiff = Number(b.month) - Number(a.month);
      if (monthDiff !== 0) return monthDiff;
      const bookingA = String(a.booking || "").toLowerCase();
      const bookingB = String(b.booking || "").toLowerCase();
      return bookingA.localeCompare(bookingB);
    });
  }, [
    jobs,
    filterJobCode,
    filterInvoice,
    filterDeposit,
    filterMonth,
    filterYear,
    filterCustomer,
    filterBooking,
    filterBank,
  ]);

  const totalPages = Math.ceil(filteredJobs.length / ITEMS_PER_PAGE);
  const paginatedJobs = filteredJobs.slice(
    (currentPage - 1) * ITEMS_PER_PAGE,
    currentPage * ITEMS_PER_PAGE,
  );
  const paginationRange = getPaginationRange(currentPage, totalPages);

  const totals = useMemo(() => {
    return filteredJobs.reduce(
      (acc, job) => ({
        cost: acc.cost + job.cost,
        sell: acc.sell + job.sell,
        profit: acc.profit + job.profit,
        cont20: acc.cont20 + job.cont20,
        cont40: acc.cont40 + job.cont40,
      }),
      { cost: 0, sell: 0, profit: 0, cont20: 0, cont40: 0 },
    );
  }, [filteredJobs]);

  const clearFilters = () => {
    setFilterJobCode("");
    setFilterInvoice("");
    setFilterDeposit("");
    setFilterMonth("");
    setFilterCustomer("");
    setFilterBooking("");
    setFilterBank("");
    setFilterYear(new Date().getFullYear().toString());
  };

  const formatCurrency = (val: number) =>
    new Intl.NumberFormat("vi-VN", {
      style: "currency",
      currency: "VND",
      maximumFractionDigits: 0,
    }).format(val);

  return (
    <div className="w-full h-full pb-10">
      <input
        type="file"
        ref={fileInputRef}
        onChange={handleFileUpload}
        accept=".xlsx, .xls, .csv"
        className="hidden"
      />

      {/* Header */}
      <div className="flex flex-row justify-between items-center gap-2 mb-4 md:mb-6">
        <div className="min-w-0">
          <h1 className="text-xl md:text-2xl font-bold text-gray-900 truncate">
            Quản lý Job
          </h1>
          <p className="hidden md:block text-sm text-gray-500 mt-1">
            Danh sách tất cả các lô hàng và trạng thái
          </p>
        </div>
        <div className="flex items-center space-x-2 shrink-0">
          {/* Mobile Filter Toggle Icon */}
          <button
            type="button"
            onClick={() => setShowMobileFilters((prev) => !prev)}
            title="Bộ lọc"
            aria-label="Mở bộ lọc"
            className={`relative md:hidden p-2 rounded-md border text-sm font-medium flex items-center justify-center shadow-sm transition-colors ${
              showMobileFilters || activeFilterCount > 0
                ? "bg-blue-50 border-blue-300 text-blue-700"
                : "bg-white border-gray-300 text-gray-700 hover:bg-gray-50"
            }`}
          >
            <Filter className="w-4 h-4" />
            {activeFilterCount > 0 && (
              <span className="absolute -top-1.5 -right-1.5 min-w-[18px] h-[18px] px-1 rounded-full bg-blue-600 text-white text-[10px] font-bold flex items-center justify-center">
                {activeFilterCount}
              </span>
            )}
          </button>

          <button
            onClick={handleImportClick}
            className="hidden md:flex px-3 py-2 bg-white border border-gray-300 text-gray-700 rounded-md text-sm font-medium hover:bg-gray-50 items-center shadow-sm"
          >
            <Upload className="w-4 h-4 mr-2" /> Import Excel
          </button>
          <button
            onClick={handleExportExcel}
            className="hidden md:flex px-3 py-2 bg-white border border-gray-300 text-gray-700 rounded-md text-sm font-medium hover:bg-gray-50 items-center shadow-sm font-semibold text-gray-700 hover:text-green-600"
          >
            <FileSpreadsheet className="w-4 h-4 mr-2 text-green-600" /> Xuất
            Excel
          </button>
          <button
            onClick={handleSyncToGoogleSheets}
            disabled={isSyncing}
            title="Cập nhật dữ liệu lên Google Sheets"
            className={`px-2.5 md:px-3 py-2 bg-white border border-gray-300 text-gray-700 rounded-md hover:bg-gray-50 flex items-center shadow-sm transition-all hover:text-green-600 ${
              isSyncing ? "animate-pulse opacity-75" : ""
            }`}
          >
            <CloudUpload
              className={`w-4 h-4 ${
                isSyncing ? "animate-spin text-green-500" : "text-green-600"
              }`}
            />
          </button>
          <button
            onClick={handleExportCongTrinh}
            className="hidden md:flex px-3 py-2 bg-white border border-gray-300 text-gray-700 rounded-md text-sm font-medium hover:bg-gray-50 items-center shadow-sm font-semibold text-gray-700 hover:text-blue-600"
          >
            <FileSpreadsheet className="w-4 h-4 mr-2 text-blue-600" /> Xuất công
            trình
          </button>
          <button
            onClick={handleAddNew}
            className="px-3 md:px-4 py-2 bg-blue-900 text-white rounded-md text-sm font-medium hover:bg-blue-800 flex items-center shadow-sm font-semibold"
          >
            <Plus className="w-4 h-4 mr-1.5 md:mr-2" /> Thêm Job
          </button>
        </div>
      </div>

      {/* Filter Bar (Collapsed behind icon on mobile, always visible on desktop) */}
      <div
        className={`${
          showMobileFilters ? "block" : "hidden"
        } md:block bg-white p-4 md:p-5 rounded-lg border border-gray-200 shadow-sm mb-4 md:mb-6`}
      >
        <div className="flex items-center justify-between mb-3 md:hidden">
          <span className="text-xs font-bold uppercase tracking-wide text-gray-600 flex items-center gap-1.5">
            <Filter className="w-3.5 h-3.5 text-blue-700" /> Bộ lọc Job
          </span>
          <button
            type="button"
            onClick={() => setShowMobileFilters(false)}
            className="p-1 rounded text-gray-400 hover:text-gray-600 hover:bg-gray-100"
            aria-label="Đóng bộ lọc"
          >
            <X className="w-4 h-4" />
          </button>
        </div>
        <div className="grid grid-cols-1 sm:grid-cols-2 md:grid-cols-4 lg:grid-cols-4 xl:grid-cols-8 gap-3">
          <div>
            <label className="block text-xs font-semibold text-gray-500 mb-1">
              Năm
            </label>
            <select
              value={filterYear}
              onChange={(e) => setFilterYear(e.target.value)}
              className="w-full p-2 bg-gray-50 border border-gray-300 rounded text-sm focus:ring-1 focus:ring-blue-900 outline-none font-bold text-blue-700"
            >
              <option value="">Tất cả</option>
              {YEARS.map((y) => (
                <option key={y} value={y}>
                  {y}
                </option>
              ))}
            </select>
          </div>
          <div>
            <label className="block text-xs font-semibold text-gray-500 mb-1">
              Tháng
            </label>
            <select
              value={filterMonth}
              onChange={(e) => setFilterMonth(e.target.value)}
              className="w-full p-2 bg-gray-50 border border-gray-300 rounded text-sm focus:ring-1 focus:ring-blue-900 outline-none"
            >
              <option value="">Tất cả</option>
              {MONTHS.map((m) => (
                <option key={m.value} value={m.value}>
                  {m.label}
                </option>
              ))}
            </select>
          </div>
          <div>
            <label className="block text-xs font-semibold text-gray-500 mb-1">
              Khách hàng
            </label>
            <select
              value={filterCustomer}
              onChange={(e) => setFilterCustomer(e.target.value)}
              className="w-full p-2 bg-gray-50 border border-gray-300 rounded text-sm focus:ring-1 focus:ring-blue-900 outline-none"
            >
              <option value="">Tất cả</option>
              {customers.map((c) => (
                <option key={c.id} value={c.id}>
                  {c.name}
                </option>
              ))}
            </select>
          </div>
          <div>
            <label className="block text-xs font-semibold text-gray-500 mb-1">
              Deposit
            </label>
            <select
              value={filterDeposit}
              onChange={(e) => setFilterDeposit(e.target.value)}
              className="w-full p-2 bg-gray-50 border border-gray-300 rounded text-sm focus:ring-1 focus:ring-blue-900 outline-none"
            >
              <option value="">Tất cả</option>
              <option value="pending">Pending</option>
              <option value="refunded">Refunded</option>
            </select>
          </div>
          <div>
            <label className="block text-xs font-semibold text-gray-500 mb-1">
              Ngân hàng (Thu)
            </label>
            <select
              value={filterBank}
              onChange={(e) => setFilterBank(e.target.value)}
              className="w-full p-2 bg-gray-50 border border-gray-300 rounded text-sm focus:ring-1 focus:ring-blue-900 outline-none"
            >
              <option value="">Tất cả</option>
              <option value="TCB Bank">TCB Bank</option>
              <option value="MB Bank">MB Bank</option>
            </select>
          </div>
          <div>
            <label className="block text-xs font-semibold text-gray-500 mb-1">
              Số Invoice
            </label>
            <input
              type="text"
              placeholder="Tìm Invoice..."
              value={filterInvoice}
              onChange={(e) => setFilterInvoice(e.target.value)}
              className="w-full p-2 bg-gray-50 border border-gray-300 rounded text-sm focus:ring-1 focus:ring-blue-900 outline-none"
            />
          </div>
          <div>
            <label className="block text-xs font-semibold text-gray-500 mb-1">
              Booking
            </label>
            <input
              type="text"
              placeholder="Tìm Booking..."
              value={filterBooking}
              onChange={(e) => setFilterBooking(e.target.value)}
              className="w-full p-2 bg-gray-50 border border-gray-300 rounded text-sm focus:ring-1 focus:ring-blue-900 outline-none"
            />
          </div>
          <div>
            <label className="block text-xs font-semibold text-gray-500 mb-1">
              Job Code
            </label>
            <div className="relative">
              <input
                type="text"
                placeholder="Tìm Job Code..."
                className="w-full p-2 pl-8 bg-blue-50/50 border border-blue-200 rounded text-sm focus:ring-1 focus:ring-blue-900 outline-none font-medium"
                value={filterJobCode}
                onChange={(e) => setFilterJobCode(e.target.value)}
              />
              <Search className="absolute left-2 top-2.5 w-4 h-4 text-blue-400" />
            </div>
          </div>
        </div>
        {(filterMonth ||
          filterYear !== new Date().getFullYear().toString() ||
          filterCustomer ||
          filterBooking ||
          filterJobCode ||
          filterInvoice ||
          filterDeposit ||
          filterBank) && (
          <div className="mt-3 flex justify-end">
            <button
              onClick={clearFilters}
              className="text-xs text-red-500 hover:text-red-700 flex items-center"
            >
              <X className="w-3 h-3 mr-1" /> Xóa bộ lọc
            </button>
          </div>
        )}
      </div>

      {/* Table */}
      <div className="bg-white border border-gray-200 rounded-lg shadow-sm">
        <table className="w-full text-sm text-left">
          <thead className="bg-gray-50 border-b border-gray-200">
            <tr>
              <th className="px-3 md:px-6 py-3 font-semibold text-gray-700 uppercase text-xs whitespace-nowrap">
                Tháng/Năm
              </th>
              <th className="px-3 md:px-6 py-3 font-semibold text-gray-700 uppercase text-xs">
                Job Code
              </th>
              <th className="hidden md:table-cell px-6 py-3 font-semibold text-gray-700 uppercase text-xs">
                Customer
              </th>
              <th className="hidden md:table-cell px-6 py-3 font-semibold text-gray-700 uppercase text-xs">
                Booking
              </th>
              <th className="hidden md:table-cell px-6 py-3 font-semibold text-gray-700 uppercase text-xs">
                Deposit
              </th>
              <th className="hidden md:table-cell px-6 py-3 font-semibold text-gray-700 uppercase text-xs text-right">
                Cost
              </th>
              <th className="hidden md:table-cell px-6 py-3 font-semibold text-gray-700 uppercase text-xs text-right">
                Sell
              </th>
              <th className="hidden md:table-cell px-6 py-3 font-semibold text-gray-700 uppercase text-xs text-right">
                Profit
              </th>
              <th className="hidden md:table-cell px-6 py-3 font-semibold text-gray-700 uppercase text-xs text-center">
                Cont
              </th>
              <th className="px-2 md:px-6 py-3 font-semibold text-gray-700 uppercase text-xs text-center w-12 md:w-16"></th>
            </tr>
          </thead>
          <tbody className="divide-y divide-gray-100">
            {paginatedJobs.length > 0 ? (
              paginatedJobs.map((job) => {
                const paymentStatus = calculatePaymentStatus(
                  job,
                  jobs,
                  customReceipts,
                );

                const custName = (job.customerName || "").toUpperCase();
                const isLongHoang =
                  custName.includes("LONG HOANG") ||
                  custName.includes("LONGHOANG") ||
                  custName.includes("LHK");

                // Helper: Check if invoice is missing or is a placeholder (XXX BL)
                const isInvalidInv = (inv?: any) =>
                  !inv ||
                  String(inv).trim() === "" ||
                  String(inv).toUpperCase().includes("XXX BL");

                // Missing Invoice Logic:
                const hasMissingInvoice =
                  !isLongHoang &&
                  ((job.localChargeTotal > 0 &&
                    isInvalidInv(job.localChargeInvoice)) ||
                    (job.extensions || []).some(
                      (ext) => ext.total > 0 && isInvalidInv(ext.invoice),
                    ));

                return (
                  <tr
                    key={job.id}
                    className={`cursor-pointer group transition-colors ${selectedRowId === job.id ? "bg-yellow-50 hover:bg-yellow-100" : "hover:bg-blue-50/30"}`}
                    onClick={(e) => handleRowClick(job, e)}
                  >
                    <td className="px-3 md:px-6 py-3 text-gray-600 whitespace-nowrap">
                      T{job.month}/{job.year}
                    </td>
                    <td className="px-3 md:px-6 py-3 font-semibold text-blue-700">
                      <div className="flex items-center gap-1.5 md:gap-2">
                        <span className="break-all md:break-normal">{job.jobCode}</span>
                        {paymentStatus.hasMismatch && (
                          <button
                            type="button"
                            onClick={(e) => {
                              e.stopPropagation();
                              setMismatchModalJobId(job.id);
                            }}
                            title="Cảnh báo thanh toán (Lệch tiền) - Nhấn để xem nguyên nhân"
                            className="text-orange-500 hover:text-orange-600 transition-colors cursor-pointer shrink-0"
                          >
                            <AlertCircle className="w-4 h-4" />
                          </button>
                        )}
                        {hasMissingInvoice && (
                          <div
                            title="Thiếu số hóa đơn (Local Charge / Gia hạn)"
                            className="text-yellow-500 shrink-0"
                          >
                            <AlertCircle className="w-4 h-4" />
                          </div>
                        )}
                      </div>
                      {job.localChargeInvoice && (
                        <div className="text-[11px] font-normal text-slate-500 mt-0.5">
                          Inv: <span className="font-medium text-slate-700">{job.localChargeInvoice}</span>
                        </div>
                      )}
                    </td>
                    <td className="hidden md:table-cell px-6 py-3 text-gray-700">
                      <div>{job.customerName}</div>
                      {job.hbl && (
                        <div className="text-[10px] text-orange-600 font-medium bg-orange-50 inline-block px-1 rounded border border-orange-100 mt-0.5">
                          {job.hbl}
                        </div>
                      )}
                    </td>
                    <td className="hidden md:table-cell px-6 py-3 text-gray-500">{job.booking}</td>
                    <td className="hidden md:table-cell px-6 py-3">
                      <div className="flex flex-col gap-1">
                        <span className="text-gray-500 text-xs font-semibold">
                          {job.line}
                        </span>
                        {job.ngayThuHoan ? (
                          <span className="px-2 py-0.5 bg-green-100 text-green-700 text-[10px] font-bold rounded w-fit">
                            Refunded
                          </span>
                        ) : job.thuCuoc > 0 ? (
                          <span className="px-2 py-0.5 bg-orange-100 text-orange-700 text-[10px] font-bold rounded w-fit">
                            Pending
                          </span>
                        ) : null}
                      </div>
                    </td>
                    <td className="hidden md:table-cell px-6 py-3 text-right text-gray-600">
                      {formatCurrency(job.cost)}
                    </td>
                    <td className="hidden md:table-cell px-6 py-3 text-right text-gray-600">
                      <div>{formatCurrency(job.sell)}</div>
                      {job.bank && job.bank.trim() && job.bank !== "--" && (
                        <div className="text-[10px] text-blue-600 font-medium">
                          {job.bank}
                        </div>
                      )}
                    </td>
                    <td
                      className={`hidden md:table-cell px-6 py-3 text-right font-bold ${job.profit >= 0 ? "text-green-600" : "text-red-500"}`}
                    >
                      {formatCurrency(job.profit)}
                    </td>
                    <td className="hidden md:table-cell px-6 py-3 text-center">
                      <div className="flex flex-col gap-1 items-center">
                        {job.cont20 > 0 && (
                          <span className="px-1.5 py-0.5 bg-blue-100 text-blue-800 text-[10px] font-bold rounded">
                            {job.cont20} x 20'
                          </span>
                        )}
                        {job.cont40 > 0 && (
                          <span className="px-1.5 py-0.5 bg-purple-100 text-purple-800 text-[10px] font-bold rounded">
                            {job.cont40} x 40'
                          </span>
                        )}
                      </div>
                    </td>
                    <td className="px-2 md:px-6 py-3 text-center action-menu-container relative">
                      <button
                        onClick={(e) => {
                          e.stopPropagation();
                          setActiveMenuId(
                            activeMenuId === job.id ? null : job.id,
                          );
                        }}
                        className="p-1.5 md:p-1 rounded-full hover:bg-gray-100 text-gray-400 hover:text-gray-600"
                      >
                        <MoreVertical className="w-4 h-4" />
                      </button>

                      {/* Row Hover Actions (Inline - Desktop only) */}
                      <div className="hidden md:flex absolute right-12 top-1/2 -translate-y-1/2 items-center space-x-1 opacity-0 group-hover:opacity-100 transition-opacity bg-white/80 backdrop-blur-[1px] p-1 rounded shadow-sm border border-gray-100">
                        <button
                          onClick={(e) => {
                            e.stopPropagation();
                            handleEdit(job);
                          }}
                          className="p-1.5 text-gray-500 hover:text-blue-700 hover:bg-blue-50 rounded"
                          title="Sửa Job"
                        >
                          <Edit2 className="w-3.5 h-3.5" />
                        </button>
                        <button
                          onClick={(e) => {
                            e.stopPropagation();
                            handleDelete(job.id);
                          }}
                          className="p-1.5 text-gray-500 hover:text-red-700 hover:bg-red-50 rounded"
                          title="Xóa Job"
                        >
                          <Trash2 className="w-3.5 h-3.5" />
                        </button>
                      </div>

                      {activeMenuId === job.id && (
                        <div className="absolute right-8 top-0 mt-2 w-48 bg-white rounded-md shadow-lg border border-gray-100 z-50 py-1 text-left">
                          <button
                            onClick={() => handleDuplicate(job)}
                            className="w-full text-left px-4 py-2 text-xs text-gray-700 hover:bg-gray-50 flex items-center"
                          >
                            <Copy className="w-3 h-3 mr-2" /> Nhân bản
                          </button>
                          <button
                            onClick={() => handleEdit(job)}
                            className="w-full text-left px-4 py-2 text-xs text-gray-700 hover:bg-gray-50 flex items-center"
                          >
                            <Edit2 className="w-3 h-3 mr-2" /> Chỉnh sửa
                          </button>
                          <div className="border-t my-1"></div>
                          <button
                            onClick={() => handleQuickReceive(job, "local")}
                            className="w-full text-left px-4 py-2 text-xs text-blue-700 hover:bg-gray-50 font-medium flex items-center"
                          >
                            <FileText className="w-3 h-3 mr-2" /> Thu Local
                            Charge
                          </button>
                          <button
                            onClick={() => handleQuickReceive(job, "deposit")}
                            className="w-full text-left px-4 py-2 text-xs text-blue-700 hover:bg-gray-50 font-medium flex items-center"
                          >
                            <Anchor className="w-3 h-3 mr-2" /> Thu Cược
                          </button>
                          <button
                            onClick={() => handleQuickReceive(job, "extension")}
                            className="w-full text-left px-4 py-2 text-xs text-blue-700 hover:bg-gray-50 font-medium flex items-center"
                          >
                            <DollarSign className="w-3 h-3 mr-2" /> Thu Gia Hạn
                          </button>
                          <div className="border-t my-1"></div>
                          <button
                            onClick={() =>
                              handleQuickReceive(job, "deposit_refund")
                            }
                            className="w-full text-left px-4 py-2 text-xs text-orange-600 hover:bg-orange-50 font-medium flex items-center"
                          >
                            <RotateCcw className="w-3 h-3 mr-2" /> Chi Hoàn Cược
                          </button>
                          <button
                            onClick={() =>
                              handleQuickReceive(job, "refund_overpayment")
                            }
                            className="w-full text-left px-4 py-2 text-xs text-purple-600 hover:bg-purple-50 font-medium flex items-center"
                          >
                            <HandCoins className="w-3 h-3 mr-2" /> Chi Hoàn Tiền
                            Thừa
                          </button>
                          <div className="border-t my-1"></div>
                          {paymentStatus.hasMismatch && (
                            <button
                              onClick={(e) => {
                                e.stopPropagation();
                                setMismatchModalJobId(job.id);
                                setActiveMenuId(null);
                              }}
                              className="w-full text-left px-4 py-2 text-xs text-amber-700 hover:bg-amber-50 font-semibold flex items-center"
                            >
                              <AlertCircle className="w-3 h-3 mr-2 text-amber-600" /> Nguyên nhân
                            </button>
                          )}
                          <button
                            onClick={() => handleDelete(job.id)}
                            className="w-full text-left px-4 py-2 text-xs text-red-600 hover:bg-red-50 flex items-center"
                          >
                            <Trash2 className="w-3 h-3 mr-2" /> Xóa
                          </button>
                        </div>
                      )}
                    </td>
                  </tr>
                );
              })
            ) : (
              <tr>
                <td
                  colSpan={10}
                  className="px-6 py-12 text-center text-gray-400"
                >
                  Không tìm thấy dữ liệu
                </td>
              </tr>
            )}
          </tbody>
          {/* Footer Totals (Desktop only since financial columns are hidden on mobile) */}
          {filteredJobs.length > 0 && (
            <tfoot className="hidden md:table-footer-group bg-gray-50 border-t border-gray-300 font-bold text-gray-800 text-xs uppercase">
              <tr>
                <td colSpan={5} className="px-6 py-4 text-right">
                  Tổng cộng (Tất cả kết quả lọc):
                </td>
                <td className="px-6 py-4 text-right text-red-600">
                  {formatCurrency(totals.cost)}
                </td>
                <td className="px-6 py-4 text-right text-blue-600">
                  {formatCurrency(totals.sell)}
                </td>
                <td
                  className={`px-6 py-4 text-right ${totals.profit >= 0 ? "text-green-600" : "text-red-600"}`}
                >
                  {formatCurrency(totals.profit)}
                </td>
                <td className="px-6 py-4 text-center">
                  <div className="flex flex-col gap-1 items-center">
                    <span className="text-[10px]">{totals.cont20} x 20'</span>
                    <span className="text-[10px]">{totals.cont40} x 40'</span>
                  </div>
                </td>
                <td></td>
              </tr>
            </tfoot>
          )}
        </table>

        {/* Pagination Controls */}
        {totalPages > 1 && (
          <div className="px-3 md:px-6 py-3 border-t border-gray-200 bg-white flex flex-col sm:flex-row gap-2 sm:gap-0 justify-between items-center text-xs md:text-sm text-gray-600">
            <div>
              Trang {currentPage} / {totalPages} (Tổng {filteredJobs.length}{" "}
              jobs)
            </div>
            <div className="flex space-x-2 items-center">
              <button
                onClick={() => setCurrentPage((p) => Math.max(1, p - 1))}
                disabled={currentPage === 1}
                className="p-1.5 rounded border border-gray-300 hover:bg-gray-50 disabled:opacity-50 disabled:cursor-not-allowed"
              >
                <ChevronLeft className="w-4 h-4" />
              </button>

              <div className="flex space-x-1">
                {paginationRange.map((page, idx) =>
                  page === "..." ? (
                    <span
                      key={`dots-${idx}`}
                      className="px-2 py-1.5 text-gray-400"
                    >
                      ...
                    </span>
                  ) : (
                    <button
                      key={page}
                      onClick={() => setCurrentPage(page as number)}
                      className={`px-3 py-1.5 rounded border text-xs font-medium ${
                        currentPage === page
                          ? "bg-blue-600 text-white border-blue-600"
                          : "bg-white text-gray-700 border-gray-300 hover:bg-gray-50"
                      }`}
                    >
                      {page}
                    </button>
                  ),
                )}
              </div>

              <button
                onClick={() =>
                  setCurrentPage((p) => Math.min(totalPages, p + 1))
                }
                disabled={currentPage === totalPages}
                className="p-1.5 rounded border border-gray-300 hover:bg-gray-50 disabled:opacity-50 disabled:cursor-not-allowed"
              >
                <ChevronRight className="w-4 h-4" />
              </button>
            </div>
          </div>
        )}
      </div>

      {isModalOpen && (
        <JobModal
          isOpen={isModalOpen}
          onClose={() => setIsModalOpen(false)}
          onSave={handleSave}
          initialData={editingJob}
          customers={customers}
          lines={lines}
          onAddLine={onAddLine}
          onViewBookingDetails={handleViewBookingDetails}
          isViewMode={isViewMode}
          onSwitchToEdit={() => setIsViewMode(false)}
          existingJobs={jobs}
          onAddCustomer={onAddCustomer}
          customReceipts={customReceipts}
          onViewReceipt={(job, mode, id) => handleQuickReceive(job, mode, id)} // Updated to pass ID
        />
      )}

      {viewingBooking && (
        <BookingDetailModal
          booking={viewingBooking}
          onClose={() => setViewingBooking(null)}
          onSave={handleSaveBookingDetails}
          zIndex="z-[60]"
        />
      )}
      {isQuickReceiveOpen && quickReceiveJob && (
        <QuickReceiveModal
          isOpen={isQuickReceiveOpen}
          onClose={() => setIsQuickReceiveOpen(false)}
          onSave={handleSaveQuickReceive}
          job={quickReceiveJob}
          mode={quickReceiveMode}
          targetExtensionId={targetExtensionId} // Pass target ID
          customers={customers}
          allJobs={jobs}
          usedDocNos={usedDocNos}
          onAddCustomer={onAddCustomer}
        />
      )}
      {mismatchModalJob && (
        <PaymentMismatchModal
          isOpen={!!mismatchModalJob}
          onClose={() => setMismatchModalJobId(null)}
          job={mismatchModalJob}
          allJobs={jobs}
          customReceipts={customReceipts}
          onEditJob={onEditJob}
          onOpenJobEditModal={(j) => handleEdit(j)}
          onOpenQuickReceive={(j, mode) => handleQuickReceive(j, mode)}
          onUnlinkCustomReceipt={onUnlinkCustomReceipt}
          onDeleteCustomReceipt={onDeleteCustomReceipt}
        />
      )}
    </div>
  );
};
