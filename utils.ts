
import { JobData, BookingSummary, AdditionalReceipt } from './types';

export const formatDateVN = (dateStr: any) => {
  if (!dateStr) return '';
  // Force convert to string to prevent crashes if value is number/object
  const str = String(dateStr);
  
  // Handle yyyy-mm-dd
  if (str.includes('-')) {
    const [y, m, d] = str.split('-');
    return `${d}/${m}/${y}`;
  }
  return str;
};

export const parseDateVN = (str: string): string | null => {
  if (!str) return null;
  // match d/m/y or dd/mm/yyyy
  const parts = str.split('/');
  if (parts.length === 3) {
    const d = parts[0].padStart(2, '0');
    const m = parts[1].padStart(2, '0');
    const y = parts[2];
    
    // Basic validation
    if (y.length !== 4) return null;
    
    const iso = `${y}-${m}-${d}`;
    const date = new Date(iso);
    if (isNaN(date.getTime())) return null;
    
    return iso;
  }
  return null;
};

export const calculateBookingSummary = (jobs: JobData[], bookingId: string): BookingSummary | null => {
  const bookingJobs = jobs.filter(j => j.booking === bookingId);
  if (bookingJobs.length === 0) return null;

  const firstJob = bookingJobs[0];
  
  // ROBUST DATA MERGE FOR COST DETAILS
  // Prevents undefined errors when data is malformed
  const rawDetails = (firstJob.bookingCostDetails || {}) as any;
  const safeDetails = {
    localCharge: rawDetails.localCharge || { invoice: '', date: '', net: 0, vat: 0, total: 0 },
    additionalLocalCharges: Array.isArray(rawDetails.additionalLocalCharges) ? rawDetails.additionalLocalCharges : [],
    extensionCosts: Array.isArray(rawDetails.extensionCosts) ? rawDetails.extensionCosts : [],
    deposits: Array.isArray(rawDetails.deposits) ? rawDetails.deposits : [],
    manualDemurragePaid: rawDetails.manualDemurragePaid,
    demurrageNote: rawDetails.demurrageNote,
    mscRefundToMB: rawDetails.mscRefundToMB,
    mscNote: rawDetails.mscNote
  };

  const summary: BookingSummary = {
    bookingId: firstJob.booking,
    month: firstJob.month,
    year: firstJob.year,
    line: firstJob.line,
    jobCount: 0,
    totalCost: 0,
    totalSell: 0,
    totalProfit: 0,
    totalCont20: 0,
    totalCont40: 0,
    jobs: [],
    costDetails: safeDetails
  };

  bookingJobs.forEach(job => {
    summary.jobCount++;
    summary.totalCost += job.cost; // Updated to use Cost instead of chiPayment
    summary.totalSell += job.sell;
    summary.totalProfit += job.profit;
    summary.totalCont20 += job.cont20;
    summary.totalCont40 += job.cont40;
    summary.jobs.push(job);
  });

  return summary;
};

export const getPaginationRange = (currentPage: number, totalPages: number) => {
  const delta = 2;
  const range = [];
  const rangeWithDots: (number | string)[] = [];
  let l;

  range.push(1);
  for (let i = currentPage - delta; i <= currentPage + delta; i++) {
    if (i < totalPages && i > 1) {
      range.push(i);
    }
  }
  range.push(totalPages);

  for (const i of range) {
    if (l) {
      if (i - l === 2) {
        rangeWithDots.push(l + 1);
      } else if (i - l !== 1) {
        rangeWithDots.push('...');
      }
    }
    rangeWithDots.push(i);
    l = i;
  }

  return rangeWithDots;
};

// --- AUTO INCREMENT DOCUMENT NUMBER HELPER ---
export const generateNextDocNo = (jobs: JobData[], prefix: string, padding: number = 5, extraDocs: string[] = []): string => {
  let max = 0;
  // Regex to match prefix followed by digits (case insensitive)
  const regex = new RegExp(`^${prefix}(\\d+)$`, 'i');

  const checkValue = (val?: string) => {
    if (!val) return;
    const match = val.match(regex);
    if (match) {
      const num = parseInt(match[1], 10);
      if (!isNaN(num) && num > max) max = num;
    }
  };

  jobs.forEach(j => {
    checkValue(j.amisLcDocNo);
    checkValue(j.amisDepositDocNo);
    checkValue(j.amisDepositRefundDocNo);
    checkValue(j.amisPaymentDocNo);
    checkValue(j.amisDepositOutDocNo);
    checkValue(j.amisExtensionPaymentDocNo);

    if (j.extensions) {
      j.extensions.forEach(ext => checkValue(ext.amisDocNo));
    }

    if (j.jobDeposits) {
      j.jobDeposits.forEach(dep => checkValue(dep.amisDepositRefundDocNo));
    }
    
    // Check refunds
    if (j.refunds) {
        j.refunds.forEach(r => checkValue(r.docNo));
    }
  });

  // Check extra docs (e.g. Thu Khác, Custom Receipts)
  if (extraDocs && extraDocs.length > 0) {
      extraDocs.forEach(doc => checkValue(doc));
  }

  // Return next number with padding (e.g. UNC00001)
  const nextNum = max + 1;
  return `${prefix}${String(nextNum).padStart(padding, '0')}`;
};

// --- DATE & JOB MATCHING HELPERS (PREVENT CROSS-JOB / CROSS-DATE COLLISIONS) ---
export const normalizeDateYMD = (dateStr?: string | null): string => {
  if (!dateStr) return '';
  const raw = String(dateStr).trim();
  if (!raw) return '';

  // ISO format: YYYY-MM-DD or YYYY-MM-DDTHH:mm:ss...
  const isoMatch = raw.match(/^(\d{4})[-/](\d{1,2})[-/](\d{1,2})/);
  if (isoMatch) {
    const [, y, m, d] = isoMatch;
    return `${y}-${m.padStart(2, '0')}-${d.padStart(2, '0')}`;
  }

  // VN format: DD/MM/YYYY or DD-MM-YYYY
  const vnMatch = raw.match(/^(\d{1,2})[/\-](\d{1,2})[/\-](\d{4})/);
  if (vnMatch) {
    const [, d, m, y] = vnMatch;
    return `${y}-${m.padStart(2, '0')}-${d.padStart(2, '0')}`;
  }

  return '';
};

export const isSameReceiptDate = (dateA?: string | null, dateB?: string | null): boolean => {
  const normA = normalizeDateYMD(dateA);
  const normB = normalizeDateYMD(dateB);
  if (!normA && !normB) return true;
  if (!normA || !normB) return false;
  return normA === normB;
};

export const doesTextContainJobCode = (text?: string | null, jobCode?: string | null): boolean => {
  const cleanCode = String(jobCode || '').trim();
  if (!text || !cleanCode) return false;
  const escaped = cleanCode.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
  const regex = new RegExp(`(^|[^A-Za-z0-9])${escaped}([^A-Za-z0-9]|$)`, 'i');
  return regex.test(String(text));
};

/**
 * Checks whether a receipt's date is compatible with a job's period (year/month/date),
 * preventing receipts from a completely different year/period from attaching to another job.
 */
export const isReceiptDateCompatibleWithJob = (
  receiptDate?: string | null,
  job?: JobData | null,
  jobRefDate?: string | null
): boolean => {
  if (!job) return false;
  const rNorm = normalizeDateYMD(receiptDate);
  if (!rNorm) return true; // If receipt has no date, rely on explicit job match

  const [rYear, rMonth] = rNorm.split('-').map(Number);
  const rMonthIdx = rYear * 12 + rMonth;

  // Compare against job's year & month (a payment for a job cannot occur > 2 months BEFORE the job's month)
  if (job.year) {
    const jYear = Number(job.year);
    const jMonth = Math.min(12, Math.max(1, Number(job.month) || 1));
    if (!isNaN(jYear) && jYear > 1900) {
      const jMonthIdx = jYear * 12 + jMonth;
      if (rMonthIdx < jMonthIdx - 2) return false;
      // Also guard against receipts from > 18 months after the job month
      if (rMonthIdx > jMonthIdx + 18) return false;
    }
  }

  // If the job already has a concrete reference date (e.g. localChargeDate), reject receipts from a distant year (> 12 months apart)
  const refNorm = normalizeDateYMD(jobRefDate);
  if (refNorm) {
    const [refYear, refMonth] = refNorm.split('-').map(Number);
    const refMonthIdx = refYear * 12 + refMonth;
    if (Math.abs(rMonthIdx - refMonthIdx) > 10) return false;
  }

  return true;
};

// --- PAYMENT STATUS CALCULATION ---
export interface PaymentStatus {
  lcDiff: number;
  depositDiff: number;
  hasMismatch: boolean;
  totalCollectedLC: number;
  totalCollectedDeposit: number;
}

export interface PaymentDiagnosticItem {
  id: string;
  source: 'main' | 'additional' | 'custom_receipt' | 'refund';
  category: 'local' | 'deposit';
  label: string;
  docNo?: string;
  date?: string;
  invoice?: string;
  desc?: string;
  matchReason?: string;
  amount: number; // signed contribution to collected total
  rawAmount?: number;
  customReceiptId?: string;
  additionalReceiptId?: string;
  refundId?: string;
  isHiddenSource?: boolean;
}

export interface PaymentCategoryDiagnostic {
  expected: number;
  totalCollected: number;
  diff: number;
  hasMismatch: boolean;
  items: PaymentDiagnosticItem[];
}

export interface PaymentMismatchAnalysis {
  status: PaymentStatus;
  isExcluded: boolean;
  excludedReason?: string;
  lc: PaymentCategoryDiagnostic;
  deposit: PaymentCategoryDiagnostic & {
    baseDeposit: number;
    extraDepositsTotal: number;
  };
  reasons: string[];
}

export const analyzePaymentMismatch = (
  job: JobData,
  allJobs?: JobData[],
  customReceipts: any[] = []
): PaymentMismatchAnalysis => {
  const custName = (job.customerName || '').toUpperCase();
  const isLongHoang = custName.includes('LONG HOANG') || custName.includes('LONGHOANG') || custName.includes('LHK');
  const isTCB = job.bank === 'TCB Bank';

  if (isLongHoang || isTCB) {
    return {
      status: {
        lcDiff: 0,
        depositDiff: 0,
        hasMismatch: false,
        totalCollectedLC: 0,
        totalCollectedDeposit: 0
      },
      isExcluded: true,
      excludedReason: isLongHoang ? 'Khách hàng Long Hoàng được miễn kiểm tra lệch tiền.' : 'Ngân hàng TCB Bank được miễn kiểm tra lệch tiền.',
      lc: { expected: job.localChargeTotal || 0, totalCollected: 0, diff: 0, hasMismatch: false, items: [] },
      deposit: {
        expected: (job.thuCuoc || 0) + (job.jobDeposits || []).reduce((sum, d) => sum + (d.amount || 0), 0),
        baseDeposit: job.thuCuoc || 0,
        extraDepositsTotal: (job.jobDeposits || []).reduce((sum, d) => sum + (d.amount || 0), 0),
        totalCollected: 0,
        diff: 0,
        hasMismatch: false,
        items: []
      },
      reasons: []
    };
  }

  const lcItems: PaymentDiagnosticItem[] = [];
  const depositItems: PaymentDiagnosticItem[] = [];
  const reasons: string[] = [];

  const fmtVnd = (n: number) => new Intl.NumberFormat('vi-VN').format(Math.round(Math.abs(n)));

  // ==========================================
  // 1. LOCAL CHARGE
  // ==========================================
  const lcExpected = job.localChargeTotal || 0;
  let lcMain = job.amisLcDocNo ? (job.amisLcAmount !== undefined ? job.amisLcAmount : job.localChargeTotal) : 0;
  let lcMainRaw = lcMain;
  let lcMainMatchReason: string | undefined;

  if (allJobs && job.amisLcDocNo && job.amisLcAmount !== undefined && job.amisLcAmount > lcExpected) {
    // Only group jobs sharing BOTH the exact AMIS docNo AND the exact receipt date (day/month/year)
    const groupJobs = allJobs.filter(j =>
      j.amisLcDocNo === job.amisLcDocNo &&
      isSameReceiptDate(j.localChargeDate, job.localChargeDate)
    );
    const groupTotal = groupJobs.reduce((sum, j) => sum + (j.localChargeTotal || 0), 0);
    if (Math.abs(job.amisLcAmount - groupTotal) < 5000) {
      lcMain = lcExpected;
      lcMainMatchReason = `Phiếu thu gộp ${groupJobs.length} Job cùng ngày (tổng ${fmtVnd(groupTotal)} đ), tự phân bổ đúng phần Job này.`;
    } else if (groupJobs.length > 1) {
      lcMainMatchReason = `Phiếu thu gộp ${groupJobs.length} Job có tổng ghi nhận ${fmtVnd(job.amisLcAmount)} đ nhưng tổng Amount các Job trong nhóm là ${fmtVnd(groupTotal)} đ (lệch > 5.000 đ nên không tự phân bổ).`;
    }
  }

  if (job.amisLcDocNo) {
    lcItems.push({
      id: `lc-main-${job.id}`,
      source: 'main',
      category: 'local',
      label: 'Phiếu thu gốc (AMIS)',
      docNo: job.amisLcDocNo,
      date: job.localChargeDate,
      invoice: job.localChargeInvoice,
      desc: job.amisLcDesc,
      matchReason: lcMainMatchReason,
      amount: lcMain || 0,
      rawAmount: lcMainRaw !== lcMain ? lcMainRaw : undefined
    });
  }

  let lcAdditional = 0;
  (job.additionalReceipts || [])
    .filter(r => r.type === 'local' || r.type === 'other')
    .forEach((r, idx) => {
      const amt = r.amount || 0;
      lcAdditional += amt;
      lcItems.push({
        id: `lc-add-${r.id || idx}`,
        source: 'additional',
        category: 'local',
        label: 'Phiếu thu thêm trên Job',
        docNo: r.docNo,
        date: r.date,
        desc: r.desc,
        amount: amt,
        additionalReceiptId: r.id
      });
    });

  let lcFromCustom = 0;
  let hiddenLcCount = 0;
  let hiddenLcTotal = 0;

  customReceipts.forEach((r, idx) => {
    const isLcType = r.type === 'external' || r.type === 'local' || r.type === 'other';
    if (!isLcType) return;

    const excludedIds = Array.isArray(r.excludedJobIds) ? r.excludedJobIds : [];
    if (excludedIds.includes(job.id)) return;

    // Exclude Long Hoang MB receipts (LH MB) from Kimberry jobs unless explicitly linked by exact jobId
    const descUpper = String(r.desc || '').toUpperCase();
    const isLhMbReceipt = descUpper.includes('(LH MB)');
    const explicitJobIds: string[] = Array.isArray(r.jobIds) ? r.jobIds.map((id: any) => String(id).trim()) : [];
    const hasExplicitJobId = explicitJobIds.length > 0;

    if (isLhMbReceipt && !(hasExplicitJobId && explicitJobIds.includes(String(job.id).trim()))) {
      return;
    }

    let matched = false;
    let allocated = r.amount || 0;
    let reasonText = '';

    if (hasExplicitJobId) {
      if (explicitJobIds.includes(String(job.id).trim())) {
        matched = true;
        reasonText = `Phiếu thu gộp gắn trực tiếp ID của Job "${job.jobCode}"`;
        if (allJobs) {
          const jobsInGroup = allJobs.filter(j => explicitJobIds.includes(String(j.id).trim()));
          const totalExpectedGroup = jobsInGroup.reduce((s, j) => s + (j.localChargeTotal || 0), 0);
          if (Math.abs((r.amount || 0) - totalExpectedGroup) < 5000) {
            allocated = job.localChargeTotal || 0;
            reasonText += ` (tự phân bổ ${fmtVnd(allocated)} đ từ tổng ${fmtVnd(r.amount || 0)} đ)`;
          } else {
            reasonText += ` (tổng phiếu ${fmtVnd(r.amount || 0)} đ khác tổng nhóm ${fmtVnd(totalExpectedGroup)} đ nên cộng toàn bộ vào Job này)`;
          }
        }
      }
    } else if (r.jobCodes && Array.isArray(r.jobCodes) && r.jobCodes.length > 0) {
      const normalizedJobCodes = r.jobCodes.map((c: any) => String(c).trim().toLowerCase());
      const currentJobCode = (job.jobCode || '').trim().toLowerCase();

      if (
        currentJobCode &&
        normalizedJobCodes.includes(currentJobCode) &&
        isReceiptDateCompatibleWithJob(r.date, job, job.localChargeDate)
      ) {
        matched = true;
        reasonText = `Phiếu thu ngầm/gộp có gắn mã Job "${job.jobCode}" trong danh sách jobCodes`;
        if (allJobs) {
          const jobsInGroup = allJobs.filter(j =>
            normalizedJobCodes.includes((j.jobCode || '').trim().toLowerCase()) &&
            isReceiptDateCompatibleWithJob(r.date, j, j.localChargeDate)
          );
          const totalExpectedGroup = jobsInGroup.reduce((s, j) => s + (j.localChargeTotal || 0), 0);
          if (Math.abs((r.amount || 0) - totalExpectedGroup) < 5000) {
            allocated = job.localChargeTotal || 0;
            reasonText += ` (tự phân bổ ${fmtVnd(allocated)} đ từ tổng ${fmtVnd(r.amount || 0)} đ)`;
          } else {
            reasonText += ` (tổng phiếu ${fmtVnd(r.amount || 0)} đ khác tổng nhóm ${fmtVnd(totalExpectedGroup)} đ nên cộng toàn bộ vào Job này)`;
          }
        }
      }
    } else {
      // NEVER match solely by invoice number — invoice numbers can repeat across years, entities, or different jobs.
      // Require exact whole-token jobCode presence in description or invoice string AND compatible date/year.
      const hasJobCodeInDesc = doesTextContainJobCode(r.desc, job.jobCode);
      const hasJobCodeInInv = doesTextContainJobCode(r.invoice, job.jobCode);

      if ((hasJobCodeInDesc || hasJobCodeInInv) && isReceiptDateCompatibleWithJob(r.date, job, job.localChargeDate)) {
        matched = true;
        const parts: string[] = [];
        if (hasJobCodeInDesc) parts.push(`diễn giải chứa mã Job "${job.jobCode}"`);
        if (hasJobCodeInInv) parts.push(`số hoá đơn gắn mã Job "${job.jobCode}"`);
        reasonText = `Phiếu Thu khác / Ngầm tự động khớp do ${parts.join(' và ')}`;
      }
    }

    if (matched) {
      lcFromCustom += allocated;
      hiddenLcCount += 1;
      hiddenLcTotal += allocated;
      lcItems.push({
        id: `lc-custom-${r.id || idx}`,
        source: 'custom_receipt',
        category: 'local',
        label: 'Phiếu thu ngầm (Thu khác / Auto)',
        docNo: r.docNo,
        date: r.date,
        invoice: r.invoice,
        desc: r.desc,
        matchReason: reasonText,
        amount: allocated,
        rawAmount: allocated !== (r.amount || 0) ? (r.amount || 0) : undefined,
        customReceiptId: String(r.id),
        isHiddenSource: true
      });
    }
  });

  let lcRefunds = 0;
  (job.refunds || []).forEach((r, idx) => {
    const amt = r.amount || 0;
    lcRefunds += amt;
    lcItems.push({
      id: `lc-refund-${r.id || idx}`,
      source: 'refund',
      category: 'local',
      label: 'Phiếu chi hoàn tiền thừa',
      docNo: r.docNo,
      date: r.date,
      desc: r.desc,
      amount: -amt,
      refundId: r.id
    });
  });

  const totalCollectedLC = (lcMain || 0) + lcAdditional + lcFromCustom - lcRefunds;
  const lcDiff = totalCollectedLC - lcExpected;
  const lcMismatch = (lcExpected > 0 || totalCollectedLC > 0) && Math.abs(lcDiff) > 10;

  if (lcMismatch) {
    if (hiddenLcCount > 0) {
      reasons.push(
        `Phát hiện ${hiddenLcCount} phiếu thu ngầm (Thu khác / Auto Payment) đang tự động cộng thêm ${fmtVnd(hiddenLcTotal)} đ vào Local Charge của Job này.`
      );
    }
    if (!job.amisLcDocNo && lcExpected > 0 && totalCollectedLC === 0) {
      reasons.push(`Local Charge chưa lập phiếu thu gốc (Số chứng từ AMIS đang trống), còn thiếu ${fmtVnd(lcExpected)} đ.`);
    } else if (job.amisLcDocNo && lcMainRaw !== lcExpected && lcMain === lcMainRaw) {
      reasons.push(
        `Số tiền trên phiếu thu gốc ${job.amisLcDocNo} (${fmtVnd(lcMainRaw)} đ) đang khác với Amount trên Job (${fmtVnd(lcExpected)} đ).`
      );
    }
    if (lcAdditional > 0 && Math.abs((lcMain || 0) - lcExpected) <= 10 && lcDiff > 10) {
      reasons.push(`Phiếu thu gốc đã đủ tiền nhưng có thêm phiếu thu bổ sung (${fmtVnd(lcAdditional)} đ) làm tổng thu bị dư.`);
    }
    if (lcRefunds > 0 && Math.abs(((lcMain || 0) + lcAdditional + lcFromCustom) - lcExpected) <= 10) {
      reasons.push(`Tổng thu đã khớp nhưng có phiếu chi hoàn tiền thừa (-${fmtVnd(lcRefunds)} đ) làm số dư bị âm.`);
    }
    if (reasons.length === 0) {
      reasons.push(
        `Local Charge đang ${lcDiff > 0 ? 'dư' : 'thiếu'} ${fmtVnd(lcDiff)} đ (Hệ thống tính đã thu ${fmtVnd(totalCollectedLC)} đ so với Amount ${fmtVnd(lcExpected)} đ).`
      );
    }
  }

  // ==========================================
  // 2. DEPOSIT (CƯỢC)
  // ==========================================
  const baseDeposit = job.thuCuoc || 0;
  const extraDepositsTotal = (job.jobDeposits || []).reduce((sum, d) => sum + (d.amount || 0), 0);
  const depositExpected = baseDeposit + extraDepositsTotal;

  let depositMain = job.amisDepositDocNo
    ? (job.amisDepositAmount !== undefined ? job.amisDepositAmount : baseDeposit)
    : 0;
  let depositMainRaw = depositMain;
  let depositMainMatchReason: string | undefined;

  if (allJobs && job.amisDepositDocNo && job.amisDepositAmount !== undefined && job.amisDepositAmount > baseDeposit) {
    // Only group jobs sharing BOTH the exact AMIS deposit docNo AND the exact deposit receipt date
    const groupJobs = allJobs.filter(j =>
      j.amisDepositDocNo === job.amisDepositDocNo &&
      isSameReceiptDate(j.ngayThuCuoc, job.ngayThuCuoc)
    );
    const groupTotal = groupJobs.reduce((sum, j) => sum + (j.thuCuoc || 0), 0);
    if (Math.abs(job.amisDepositAmount - groupTotal) < 5000) {
      depositMain = baseDeposit;
      depositMainMatchReason = `Phiếu thu cược gộp ${groupJobs.length} Job cùng ngày (tổng ${fmtVnd(groupTotal)} đ), tự phân bổ đúng phần Job này.`;
    } else if (groupJobs.length > 1) {
      depositMainMatchReason = `Phiếu thu cược gộp ${groupJobs.length} Job có tổng ${fmtVnd(job.amisDepositAmount)} đ khác tổng cược nhóm ${fmtVnd(groupTotal)} đ.`;
    }
  }

  if (job.amisDepositDocNo) {
    depositItems.push({
      id: `dep-main-${job.id}`,
      source: 'main',
      category: 'deposit',
      label: 'Phiếu thu cược gốc (AMIS)',
      docNo: job.amisDepositDocNo,
      date: job.ngayThuCuoc,
      desc: job.amisDepositDesc,
      matchReason: depositMainMatchReason,
      amount: depositMain || 0,
      rawAmount: depositMainRaw !== depositMain ? depositMainRaw : undefined
    });
  }

  let depositAdditional = 0;
  (job.additionalReceipts || [])
    .filter(r => r.type === 'deposit')
    .forEach((r, idx) => {
      const amt = r.amount || 0;
      depositAdditional += amt;
      depositItems.push({
        id: `dep-add-${r.id || idx}`,
        source: 'additional',
        category: 'deposit',
        label: 'Phiếu thu cược thêm trên Job',
        docNo: r.docNo,
        date: r.date,
        desc: r.desc,
        amount: amt,
        additionalReceiptId: r.id
      });
    });

  let depositFromCustom = 0;
  let hiddenDepCount = 0;
  let hiddenDepTotal = 0;

  customReceipts.forEach((r, idx) => {
    const isDepositType = r.type === 'deposit' || Boolean(r.desc && String(r.desc).toUpperCase().includes('CƯỢC'));
    if (!isDepositType) return;

    const excludedIds = Array.isArray(r.excludedJobIds) ? r.excludedJobIds : [];
    if (excludedIds.includes(job.id)) return;

    const explicitJobIds: string[] = Array.isArray(r.jobIds) ? r.jobIds.map((id: any) => String(id).trim()) : [];
    const hasExplicitJobId = explicitJobIds.length > 0;

    let matched = false;
    let allocated = r.amount || 0;
    let reasonText = '';

    if (hasExplicitJobId) {
      if (explicitJobIds.includes(String(job.id).trim())) {
        matched = true;
        reasonText = `Phiếu thu cược gộp gắn trực tiếp ID của Job "${job.jobCode}"`;
        if (allJobs) {
          const jobsInGroup = allJobs.filter(j => explicitJobIds.includes(String(j.id).trim()));
          const totalExpectedGroup = jobsInGroup.reduce((s, j) => s + (j.thuCuoc || 0), 0);
          if (Math.abs((r.amount || 0) - totalExpectedGroup) < 5000) {
            allocated = baseDeposit;
            reasonText += ` (tự phân bổ ${fmtVnd(allocated)} đ)`;
          }
        }
      }
    } else if (r.jobCodes && Array.isArray(r.jobCodes) && r.jobCodes.length > 0) {
      const normalizedJobCodes = r.jobCodes.map((c: any) => String(c).trim().toLowerCase());
      const currentJobCode = (job.jobCode || '').trim().toLowerCase();

      if (
        currentJobCode &&
        normalizedJobCodes.includes(currentJobCode) &&
        isReceiptDateCompatibleWithJob(r.date, job, job.ngayThuCuoc)
      ) {
        matched = true;
        reasonText = `Phiếu thu cược ngầm/gộp gắn mã Job "${job.jobCode}" trong jobCodes`;
        if (allJobs) {
          const jobsInGroup = allJobs.filter(j =>
            normalizedJobCodes.includes((j.jobCode || '').trim().toLowerCase()) &&
            isReceiptDateCompatibleWithJob(r.date, j, j.ngayThuCuoc)
          );
          const totalExpectedGroup = jobsInGroup.reduce((s, j) => s + (j.thuCuoc || 0), 0);
          if (Math.abs((r.amount || 0) - totalExpectedGroup) < 5000) {
            allocated = baseDeposit;
            reasonText += ` (tự phân bổ ${fmtVnd(allocated)} đ)`;
          }
        }
      }
    } else {
      const hasJobCode = doesTextContainJobCode(r.desc, job.jobCode);
      if (hasJobCode && isReceiptDateCompatibleWithJob(r.date, job, job.ngayThuCuoc)) {
        matched = true;
        reasonText = `Phiếu thu cược ngầm khớp do diễn giải chứa mã Job "${job.jobCode}"`;
      }
    }

    if (matched) {
      depositFromCustom += allocated;
      hiddenDepCount += 1;
      hiddenDepTotal += allocated;
      depositItems.push({
        id: `dep-custom-${r.id || idx}`,
        source: 'custom_receipt',
        category: 'deposit',
        label: 'Phiếu thu cược ngầm (Thu khác / Auto)',
        docNo: r.docNo,
        date: r.date,
        invoice: r.invoice,
        desc: r.desc,
        matchReason: reasonText,
        amount: allocated,
        rawAmount: allocated !== (r.amount || 0) ? (r.amount || 0) : undefined,
        customReceiptId: String(r.id),
        isHiddenSource: true
      });
    }
  });

  const totalCollectedDeposit = (depositMain || 0) + depositAdditional + depositFromCustom;
  const depositDiff = totalCollectedDeposit - depositExpected;
  const depositMismatch = (depositExpected > 0 || totalCollectedDeposit > 0) && Math.abs(depositDiff) > 10;

  if (depositMismatch) {
    if (hiddenDepCount > 0) {
      reasons.push(
        `Phát hiện ${hiddenDepCount} phiếu thu cược ngầm đang cộng thêm ${fmtVnd(hiddenDepTotal)} đ vào mục Cược của Job này.`
      );
    } else if (!job.amisDepositDocNo && depositExpected > 0 && totalCollectedDeposit === 0) {
      reasons.push(`Tiền Cược chưa lập phiếu thu gốc (AMIS), còn thiếu ${fmtVnd(depositExpected)} đ.`);
    } else {
      reasons.push(
        `Tiền Cược đang ${depositDiff > 0 ? 'dư' : 'thiếu'} ${fmtVnd(depositDiff)} đ (Đã thu ${fmtVnd(totalCollectedDeposit)} đ so với phải thu ${fmtVnd(depositExpected)} đ).`
      );
    }
  }

  const status: PaymentStatus = {
    lcDiff,
    depositDiff,
    hasMismatch: lcMismatch || depositMismatch,
    totalCollectedLC,
    totalCollectedDeposit
  };

  return {
    status,
    isExcluded: false,
    lc: {
      expected: lcExpected,
      totalCollected: totalCollectedLC,
      diff: lcDiff,
      hasMismatch: lcMismatch,
      items: lcItems
    },
    deposit: {
      expected: depositExpected,
      baseDeposit,
      extraDepositsTotal,
      totalCollected: totalCollectedDeposit,
      diff: depositDiff,
      hasMismatch: depositMismatch,
      items: depositItems
    },
    reasons
  };
};

export const calculatePaymentStatus = (
  job: JobData,
  allJobs?: JobData[],
  customReceipts: any[] = []
): PaymentStatus => {
  return analyzePaymentMismatch(job, allJobs, customReceipts).status;
};

/**
 * Đọc số tiền thành chữ tiếng Việt chuẩn hóa hóa đơn (vd: 16066188 -> Mười sáu triệu không trăm sáu mươi sáu nghìn một trăm tám mươi tám đồng.)
 */
export function readVietnameseNumber(num: number): string {
  if (!num || isNaN(num) || num === 0) return 'Không đồng.';
  const digits = ['không', 'một', 'hai', 'ba', 'bốn', 'năm', 'sáu', 'bảy', 'tám', 'chín'];
  const units = ['', 'nghìn', 'triệu', 'tỷ', 'nghìn tỷ', 'triệu tỷ'];

  let n = Math.round(Math.abs(num));
  let groups: number[] = [];
  while (n > 0) {
    groups.push(n % 1000);
    n = Math.floor(n / 1000);
  }

  function readGroup(val: number, isFirstGroup: boolean): string {
    const h = Math.floor(val / 100);
    const t = Math.floor((val % 100) / 10);
    const o = val % 10;
    let res = '';

    if (h > 0 || !isFirstGroup) {
      res += digits[h] + ' trăm ';
    }

    if (t > 1) {
      res += digits[t] + ' mươi ';
      if (o === 1) res += 'mốt ';
      else if (o === 5) res += 'lăm ';
      else if (o > 0) res += digits[o] + ' ';
    } else if (t === 1) {
      res += 'mười ';
      if (o === 5) res += 'lăm ';
      else if (o > 0) res += digits[o] + ' ';
    } else { // t === 0
      if ((h > 0 || !isFirstGroup) && o > 0) {
        res += 'lẻ ' + digits[o] + ' ';
      } else if (o > 0) {
        res += digits[o] + ' ';
      }
    }
    return res.trim();
  }

  const strParts: string[] = [];
  for (let i = groups.length - 1; i >= 0; i--) {
    const g = groups[i];
    if (g > 0) {
      const gStr = readGroup(g, i === groups.length - 1);
      strParts.push(gStr + (units[i] ? ' ' + units[i] : ''));
    }
  }

  let result = strParts.join(' ').replace(/\s+/g, ' ').trim();
  result = result.charAt(0).toUpperCase() + result.slice(1) + ' đồng.';
  return result;
}

/**
 * Tra cứu tự động thông tin công ty và địa chỉ theo Mã số thuế (MST)
 */
export async function lookupCompanyTaxInfo(taxCode: string): Promise<{ name: string; address: string } | null> {
  const cleanMst = String(taxCode || '').trim();
  if (!cleanMst || cleanMst.length < 8) return null;

  // 1. Thử gọi trực tiếp API xinvoice (CORS enabled, tốc độ cực nhanh)
  try {
    const res = await fetch(`https://api.xinvoice.vn/gdt-api/tax-payer/${encodeURIComponent(cleanMst)}`);
    if (res.ok) {
      const data = await res.json();
      if (data && data.address) {
        let addr = String(data.address).trim();
        const lower = addr.toLowerCase();
        if (!lower.includes("việt nam") && !lower.includes("viet nam") && !lower.includes("vietnam")) {
          if (addr.endsWith(",")) addr = addr.slice(0, -1);
          addr += ", Việt Nam";
        }
        return { name: data.name || '', address: addr };
      }
    }
  } catch {
    // Thử bước tiếp theo
  }

  // 2. Thử qua backend proxy nội bộ (/api/lookup-tax/:mst)
  try {
    const res = await fetch(`/api/lookup-tax/${encodeURIComponent(cleanMst)}`);
    if (res.ok) {
      const data = await res.json();
      if (data && data.address) {
        return { name: data.name || '', address: data.address };
      }
    }
  } catch {
    // Thử bước tiếp theo
  }

  // 3. Thử qua VietQR
  try {
    const res = await fetch(`https://api.vietqr.io/v2/business/${encodeURIComponent(cleanMst)}`);
    if (res.ok) {
      const data = await res.json();
      if (data && data.code === "00" && data.data?.address) {
        let addr = String(data.data.address).trim();
        const lower = addr.toLowerCase();
        if (!lower.includes("việt nam") && !lower.includes("viet nam") && !lower.includes("vietnam")) {
          if (addr.endsWith(",")) addr = addr.slice(0, -1);
          addr += ", Việt Nam";
        }
        return { name: data.data.name || '', address: addr };
      }
    }
  } catch {
    // Kết thúc
  }

  return null;
}
