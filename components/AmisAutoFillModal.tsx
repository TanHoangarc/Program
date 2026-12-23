import React, { useEffect, useMemo, useState } from 'react';
import {
  X,
  Send,
  Download,
  CheckCircle2,
  AlertTriangle,
  RefreshCw,
  ExternalLink,
  Puzzle,
  Sparkles,
  FileSpreadsheet,
} from 'lucide-react';
import { Customer } from '../types';
import {
  AMIS_EXTENSION_VERSION,
  AMIS_VOUCHER_URL,
  AmisVoucherLinePayload,
  AmisVoucherPayload,
  downloadAmisExtensionZip,
} from '../utils/amisExtensionGenerator';

export interface DebitFeeRowInput {
  id: string;
  fee: string;
  unit: string;
  quantity: number;
  price: number;
  vat: number;
  total: number;
  jobCode: string;
}

interface AmisAutoFillModalProps {
  isOpen: boolean;
  initialTab?: 'fill' | 'setup';
  onClose: () => void;
  extensionVersion: string | null;
  onRecheckExtension: () => void;
  customers?: Customer[];
  defaultCustomerCode: string;
  defaultCustomerName: string;
  defaultBillCode: string;
  defaultProjectCode: string;
  vessel: string;
  pol: string;
  pod: string;
  rows: DebitFeeRowInput[];
  expectedTotal: number;
}

export const AmisAutoFillModal: React.FC<AmisAutoFillModalProps> = ({
  isOpen,
  initialTab = 'fill',
  onClose,
  extensionVersion,
  onRecheckExtension,
  customers = [],
  defaultCustomerCode,
  defaultCustomerName,
  defaultBillCode,
  defaultProjectCode,
  vessel,
  pol,
  pod,
  rows,
  expectedTotal,
}) => {
  const [activeTab, setActiveTab] = useState<'fill' | 'setup'>(initialTab);
  const [customerCode, setCustomerCode] = useState(defaultCustomerCode);
  const [customerName, setCustomerName] = useState(defaultCustomerName);
  const [billCode, setBillCode] = useState(defaultBillCode);
  const [projectCode, setProjectCode] = useState(defaultProjectCode);
  const [description, setDescription] = useState('');
  const [voucherDate, setVoucherDate] = useState('');
  const [includeTopNote, setIncludeTopNote] = useState(true);
  const [includeBottomNotes, setIncludeBottomNotes] = useState(true);
  const [autoClickAdd, setAutoClickAdd] = useState(true);
  const [clearExistingRows, setClearExistingRows] = useState(true);

  const [isSending, setIsSending] = useState(false);
  const [isDownloading, setIsDownloading] = useState(false);
  const [feedback, setFeedback] = useState<{ type: 'success' | 'error'; text: string } | null>(null);

  useEffect(() => {
    if (!isOpen) return;
    setActiveTab(initialTab);
    setCustomerCode(defaultCustomerCode);
    setCustomerName(defaultCustomerName);
    setBillCode(defaultBillCode);
    setProjectCode(defaultProjectCode);
    const cleanName = (defaultCustomerName || '').trim();
    const cleanBill = (defaultBillCode || '').trim();
    setDescription(
      cleanName || cleanBill
        ? `Bán hàng ${cleanName}${cleanBill ? ` BILL ${cleanBill}` : ''}`.trim()
        : ''
    );
    setVoucherDate('');
    setIncludeTopNote(Boolean(cleanBill));
    setIncludeBottomNotes(Boolean(vessel.trim() || pol.trim() || pod.trim()));
    setFeedback(null);
    onRecheckExtension();
  }, [
    isOpen,
    initialTab,
    defaultCustomerCode,
    defaultCustomerName,
    defaultBillCode,
    defaultProjectCode,
    vessel,
    pol,
    pod,
  ]);

  const bottomNotesList = useMemo(() => {
    const list: string[] = [];
    if (vessel.trim()) list.push(`Vessel/Voy: ${vessel.trim()}`);
    if (pol.trim()) list.push(`POL: ${pol.trim()}`);
    if (pod.trim()) list.push(`POD: ${pod.trim()}`);
    return list;
  }, [vessel, pol, pod]);

  const hasBothContTypes = useMemo(() => {
    const units = rows.map((r) => String(r.unit || '').trim().toLowerCase());
    const has20 = units.some((u) => u.includes('cont') && u.includes('20'));
    const has40 = units.some((u) => u.includes('cont') && u.includes('40'));
    return has20 && has40;
  }, [rows]);

  const handleCustomerCodeChange = (val: string) => {
    setCustomerCode(val);
    const matched = customers.find(
      (c) => c.code?.trim().toLowerCase() === val.trim().toLowerCase()
    );
    if (matched) {
      setCustomerName(matched.name);
      const cleanBill = billCode.trim();
      setDescription(`Bán hàng ${matched.name}${cleanBill ? ` BILL ${cleanBill}` : ''}`);
    }
  };

  const handleDownloadExtension = async () => {
    try {
      setIsDownloading(true);
      await downloadAmisExtensionZip();
      setFeedback({
        type: 'success',
        text: 'Đã tải gói Extension AMIS (.zip). Hãy giải nén và cài vào chrome://extensions theo hướng dẫn.',
      });
    } catch (err: any) {
      setFeedback({
        type: 'error',
        text: err?.message || 'Không thể tạo tệp Extension ZIP.',
      });
    } finally {
      setIsDownloading(false);
    }
  };

  const handleSendToAmis = () => {
    if (!extensionVersion) {
      setActiveTab('setup');
      setFeedback({
        type: 'error',
        text: 'Chưa phát hiện Extension trên Chrome. Hãy tải và cài gói Extension trước, sau đó tải lại trang (F5).',
      });
      return;
    }

    if (!customerCode.trim()) {
      setFeedback({
        type: 'error',
        text: 'Vui lòng nhập Mã khách hàng trước khi gửi sang AMIS.',
      });
      return;
    }

    if (rows.length === 0) {
      setFeedback({
        type: 'error',
        text: 'Bảng Tính Fee đang trống, chưa có dòng phí nào để gửi sang AMIS.',
      });
      return;
    }

    setIsSending(true);
    setFeedback(null);

    const requestId = `kb_amis_${Date.now()}_${Math.random().toString(36).slice(2, 8)}`;
    const cleanBill = billCode.trim();
    const items: AmisVoucherLinePayload[] = rows.map((r) => ({
      itemCode: r.fee,
      unit: r.unit,
      quantity: r.quantity,
      unitPrice: r.price,
      vatRate: String(r.vat),
      projectCode: projectCode.trim() || r.jobCode,
      projectName: cleanBill || r.jobCode,
    }));

    const payload: AmisVoucherPayload = {
      customerCode: customerCode.trim(),
      customerName: customerName.trim(),
      billCode: cleanBill,
      projectCode: projectCode.trim(),
      projectName: cleanBill,
      description: description.trim(),
      voucherDate: voucherDate.trim() || undefined,
      topNote: includeTopNote && cleanBill ? `B/L: ${cleanBill}` : undefined,
      bottomNotes: includeBottomNotes ? bottomNotesList : [],
      items,
      expectedTotal,
      autoClickAdd,
      clearExistingRows,
      fillContainerUnit: hasBothContTypes,
    };

    let settled = false;
    const timeoutId = window.setTimeout(() => {
      if (settled) return;
      settled = true;
      window.removeEventListener('message', handleResult);
      setIsSending(false);
      setFeedback({
        type: 'error',
        text: 'Extension không phản hồi. Hãy tải lại (F5) cả trang Kimberry và tab AMIS rồi thử lại.',
      });
    }, 12000);

    const handleResult = (event: MessageEvent) => {
      if (event.source !== window || !event.data || event.data.type !== 'KIMBERRY_AMIS_FILL_RESULT') {
        return;
      }
      if (event.data.requestId && event.data.requestId !== requestId) return;
      if (settled) return;
      settled = true;
      window.clearTimeout(timeoutId);
      window.removeEventListener('message', handleResult);
      setIsSending(false);

      if (event.data.ok) {
        setFeedback({
          type: 'success',
          text: 'Đã gửi dữ liệu sang tab MISA AMIS và đang tự động điền chứng từ!',
        });
      } else {
        setFeedback({
          type: 'error',
          text: event.data.error || 'Không gửi được dữ liệu sang tab AMIS.',
        });
      }
    };

    window.addEventListener('message', handleResult);
    window.postMessage(
      {
        type: 'KIMBERRY_AMIS_FILL',
        requestId,
        payload,
      },
      '*'
    );
  };

  if (!isOpen) return null;

  return (
    <div
      className="fixed inset-0 z-[80] bg-slate-900/60 backdrop-blur-sm flex items-center justify-center p-3 sm:p-5 overflow-y-auto"
      onClick={onClose}
    >
      <div
        className="bg-white w-full max-w-3xl rounded-2xl shadow-2xl border border-slate-200 overflow-hidden my-auto max-h-[92vh] flex flex-col"
        onClick={(e) => e.stopPropagation()}
      >
        {/* Header */}
        <div className="bg-gradient-to-r from-emerald-700 via-teal-700 to-cyan-700 px-5 py-4 text-white flex items-center justify-between gap-3 shrink-0">
          <div className="flex items-center gap-3 min-w-0">
            <div className="w-10 h-10 rounded-xl bg-white/15 border border-white/25 flex items-center justify-center shrink-0">
              <Sparkles className="w-5 h-5 text-emerald-200" />
            </div>
            <div className="min-w-0">
              <h3 className="font-bold text-base sm:text-lg leading-tight truncate">
                Tự động nhập Chứng từ bán hàng MISA AMIS
              </h3>
              <p className="text-xs text-emerald-100/90 truncate">
                Kết nối trực tiếp tới actapp.misa.vn/app/SA/SAVoucher (AMIS tự cấp số chứng từ)
              </p>
            </div>
          </div>
          <button
            type="button"
            onClick={onClose}
            className="p-1.5 rounded-lg text-white/80 hover:text-white hover:bg-white/15 transition-colors cursor-pointer"
            aria-label="Đóng"
          >
            <X className="w-5 h-5" />
          </button>
        </div>

        {/* Status Bar + Tabs */}
        <div className="px-5 py-3 bg-slate-50 border-b border-slate-200 flex flex-wrap items-center justify-between gap-2 shrink-0">
          <div className="flex items-center gap-2">
            <button
              type="button"
              onClick={() => setActiveTab('fill')}
              className={`px-3 py-1.5 rounded-lg text-xs font-bold transition-colors cursor-pointer flex items-center gap-1.5 ${
                activeTab === 'fill'
                  ? 'bg-emerald-600 text-white shadow-sm'
                  : 'bg-white text-slate-600 border border-slate-200 hover:bg-slate-100'
              }`}
            >
              <FileSpreadsheet className="w-3.5 h-3.5" />
              Dữ liệu gửi AMIS
            </button>
            <button
              type="button"
              onClick={() => setActiveTab('setup')}
              className={`px-3 py-1.5 rounded-lg text-xs font-bold transition-colors cursor-pointer flex items-center gap-1.5 ${
                activeTab === 'setup'
                  ? 'bg-emerald-600 text-white shadow-sm'
                  : 'bg-white text-slate-600 border border-slate-200 hover:bg-slate-100'
              }`}
            >
              <Puzzle className="w-3.5 h-3.5" />
              Cài Extension Chrome
            </button>
          </div>

          <div className="flex items-center gap-2">
            {extensionVersion ? (
              <span className="inline-flex items-center gap-1.5 text-xs font-semibold text-emerald-700 bg-emerald-50 border border-emerald-200 px-2.5 py-1 rounded-lg">
                <CheckCircle2 className="w-3.5 h-3.5" />
                Extension v{extensionVersion} đã sẵn sàng
              </span>
            ) : (
              <span className="inline-flex items-center gap-1.5 text-xs font-semibold text-amber-700 bg-amber-50 border border-amber-200 px-2.5 py-1 rounded-lg">
                <AlertTriangle className="w-3.5 h-3.5" />
                Chưa cài Extension
              </span>
            )}
            <button
              type="button"
              onClick={onRecheckExtension}
              className="p-1.5 rounded-lg bg-white border border-slate-200 text-slate-500 hover:text-emerald-700 hover:border-emerald-300 transition-colors cursor-pointer"
              title="Kiểm tra lại kết nối Extension"
            >
              <RefreshCw className="w-3.5 h-3.5" />
            </button>
          </div>
        </div>

        {/* Body */}
        <div className="p-5 overflow-y-auto flex-1 space-y-4">
          {feedback && (
            <div
              className={`p-3 rounded-xl text-xs font-medium flex items-start gap-2 border ${
                feedback.type === 'success'
                  ? 'bg-emerald-50 border-emerald-200 text-emerald-800'
                  : 'bg-red-50 border-red-200 text-red-700'
              }`}
            >
              {feedback.type === 'success' ? (
                <CheckCircle2 className="w-4 h-4 shrink-0 mt-0.5 text-emerald-600" />
              ) : (
                <AlertTriangle className="w-4 h-4 shrink-0 mt-0.5 text-red-500" />
              )}
              <span>{feedback.text}</span>
            </div>
          )}

          {activeTab === 'fill' ? (
            <>
              {!extensionVersion ? (
                <div className="bg-amber-50 border border-amber-200 rounded-xl p-3.5 flex flex-col sm:flex-row sm:items-center justify-between gap-3">
                  <div className="text-xs text-amber-900 space-y-0.5">
                    <p className="font-bold">Cần cài Extension Chrome (chỉ làm 1 lần, mất 30 giây)</p>
                    <p className="text-amber-800/90">
                      Tải gói tiện ích nội bộ rồi cài vào Chrome để tự động điền trực tiếp sang tab MISA AMIS.
                    </p>
                  </div>
                  <button
                    type="button"
                    onClick={() => setActiveTab('setup')}
                    className="shrink-0 px-3 py-2 rounded-lg bg-amber-600 hover:bg-amber-700 text-white text-xs font-bold flex items-center gap-1.5 cursor-pointer"
                  >
                    <Download className="w-3.5 h-3.5" />
                    Tải &amp; Cài ngay
                  </button>
                </div>
              ) : extensionVersion !== AMIS_EXTENSION_VERSION ? (
                <div className="bg-blue-50 border border-blue-200 rounded-xl p-3 flex flex-col sm:flex-row sm:items-center justify-between gap-3">
                  <div className="text-xs text-blue-900 space-y-0.5">
                    <p className="font-bold">
                      Đã có bản cập nhật Extension v{AMIS_EXTENSION_VERSION} (đang dùng v{extensionVersion})
                    </p>
                    <p className="text-blue-800/90">
                      Bản mới hỗ trợ tự điền rõ ĐVT <strong>Cont 20&apos; / Cont 40&apos;</strong> khi bảng có 2 loại cont, cùng <strong>Upload Cost (Booking)</strong> và <strong>Load KML</strong>. Tải lại ZIP giải nén đè rồi bấm Tải lại (↻) trên chrome://extensions.
                    </p>
                  </div>
                  <button
                    type="button"
                    onClick={handleDownloadExtension}
                    disabled={isDownloading}
                    className="shrink-0 px-3 py-2 rounded-lg bg-blue-600 hover:bg-blue-700 text-white text-xs font-bold flex items-center gap-1.5 cursor-pointer"
                  >
                    <Download className="w-3.5 h-3.5" />
                    Cập nhật v{AMIS_EXTENSION_VERSION}
                  </button>
                </div>
              ) : null}

              {/* Form Fields */}
              <div className="grid grid-cols-1 sm:grid-cols-2 gap-3.5">
                <div className="space-y-1">
                  <label className="text-xs font-bold text-slate-600 uppercase tracking-wider">
                    Mã khách hàng (AMIS) *
                  </label>
                  <input
                    type="text"
                    list="kb-amis-customers-list"
                    value={customerCode}
                    onChange={(e) => handleCustomerCodeChange(e.target.value)}
                    placeholder="VD: LKTOANCAUDN"
                    className="w-full px-3 py-2 border border-slate-300 rounded-lg text-sm font-semibold text-slate-800 focus:ring-2 focus:ring-emerald-500 outline-none"
                  />
                  <datalist id="kb-amis-customers-list">
                    {customers.map((c) => (
                      <option key={c.id} value={c.code}>
                        {c.name}
                      </option>
                    ))}
                  </datalist>
                </div>

                <div className="space-y-1">
                  <label className="text-xs font-bold text-slate-600 uppercase tracking-wider">
                    Công trình (Mã khi tạo mới F9)
                  </label>
                  <input
                    type="text"
                    value={projectCode}
                    onChange={(e) => setProjectCode(e.target.value)}
                    placeholder="VD: K2612KMLSHA12170047"
                    className="w-full px-3 py-2 border border-slate-300 rounded-lg text-sm font-mono font-semibold text-slate-800 focus:ring-2 focus:ring-emerald-500 outline-none"
                  />
                  <p className="text-[11px] text-slate-500">
                    Nếu chưa có trên AMIS: tự bấm <strong>+ Thêm mới (F9)</strong> → Mã = <span className="font-mono">{projectCode || '...'}</span>, Tên = <span className="font-mono">{billCode || '...'}</span> → <strong>Cất</strong>.
                  </p>
                </div>

                <div className="sm:col-span-2 space-y-1">
                  <label className="text-xs font-bold text-slate-600 uppercase tracking-wider">
                    Diễn giải
                  </label>
                  <input
                    type="text"
                    value={description}
                    onChange={(e) => setDescription(e.target.value)}
                    placeholder="Bán hàng [Tên KH] BILL [Số HBL/MBL]"
                    className="w-full px-3 py-2 border border-slate-300 rounded-lg text-sm text-slate-800 focus:ring-2 focus:ring-emerald-500 outline-none"
                  />
                </div>

                <div className="space-y-1">
                  <label className="text-xs font-bold text-slate-600 uppercase tracking-wider">
                    Số B/L (Dòng ghi chú đầu)
                  </label>
                  <input
                    type="text"
                    value={billCode}
                    onChange={(e) => setBillCode(e.target.value)}
                    placeholder="VD: KMLSHA12170047"
                    className="w-full px-3 py-2 border border-slate-300 rounded-lg text-sm font-mono text-slate-800 focus:ring-2 focus:ring-emerald-500 outline-none"
                  />
                </div>

                <div className="space-y-1">
                  <label className="text-xs font-bold text-slate-600 uppercase tracking-wider">
                    Ngày chứng từ (Tùy chọn)
                  </label>
                  <input
                    type="text"
                    value={voucherDate}
                    onChange={(e) => setVoucherDate(e.target.value)}
                    placeholder="Để trống = giữ ngày mặc định AMIS"
                    className="w-full px-3 py-2 border border-slate-300 rounded-lg text-sm text-slate-800 focus:ring-2 focus:ring-emerald-500 outline-none"
                  />
                </div>
              </div>

              {/* Checkboxes */}
              <div className="bg-slate-50 border border-slate-200 rounded-xl p-3 grid grid-cols-1 sm:grid-cols-2 gap-2.5 text-xs">
                <label className="flex items-center gap-2 cursor-pointer select-none text-slate-700 font-medium">
                  <input
                    type="checkbox"
                    checked={autoClickAdd}
                    onChange={(e) => setAutoClickAdd(e.target.checked)}
                    className="w-4 h-4 text-emerald-600 rounded border-slate-300"
                  />
                  <span>Tự bấm nút "Thêm" nếu đang ở danh sách Bán hàng</span>
                </label>
                <label className="flex items-center gap-2 cursor-pointer select-none text-slate-700 font-medium">
                  <input
                    type="checkbox"
                    checked={clearExistingRows}
                    onChange={(e) => setClearExistingRows(e.target.checked)}
                    className="w-4 h-4 text-emerald-600 rounded border-slate-300"
                  />
                  <span>Xóa dòng trống mặc định để ghi chú B/L nằm dòng đầu</span>
                </label>
                <label className="flex items-center gap-2 cursor-pointer select-none text-slate-700 font-medium">
                  <input
                    type="checkbox"
                    checked={includeTopNote}
                    onChange={(e) => setIncludeTopNote(e.target.checked)}
                    className="w-4 h-4 text-emerald-600 rounded border-slate-300"
                  />
                  <span>Thêm ghi chú đầu: <strong className="font-mono">B/L: {billCode || '...'}</strong></span>
                </label>
                <label className="flex items-center gap-2 cursor-pointer select-none text-slate-700 font-medium">
                  <input
                    type="checkbox"
                    checked={includeBottomNotes}
                    onChange={(e) => setIncludeBottomNotes(e.target.checked)}
                    disabled={bottomNotesList.length === 0}
                    className="w-4 h-4 text-emerald-600 rounded border-slate-300 disabled:opacity-40"
                  />
                  <span>
                    Thêm ghi chú cuối Vessel/POL/POD ({bottomNotesList.length} dòng)
                  </span>
                </label>
              </div>

              {/* Preview Table */}
              <div className="border border-slate-200 rounded-xl overflow-hidden">
                <div className="bg-slate-100 px-3 py-2 text-xs font-bold text-slate-700 flex items-center justify-between">
                  <span>Xem trước bảng Hàng tiền gửi sang AMIS ({rows.length} dòng phí)</span>
                  <span className="text-red-600">
                    Tổng dự kiến: {expectedTotal.toLocaleString('vi-VN')} đ
                  </span>
                </div>
                <div className="overflow-x-auto max-h-56 overflow-y-auto">
                  <table className="w-full text-xs text-left">
                    <thead className="bg-slate-50 border-b border-slate-200 text-slate-500">
                      <tr>
                        <th className="px-2.5 py-2 w-8">#</th>
                        <th className="px-2.5 py-2">Mã hàng / Ghi chú</th>
                        <th className="px-2.5 py-2 text-center">ĐVT</th>
                        <th className="px-2.5 py-2 text-center">SL</th>
                        <th className="px-2.5 py-2 text-right">Đơn giá</th>
                        <th className="px-2.5 py-2 text-center">% GTGT</th>
                        <th className="px-2.5 py-2">Công trình</th>
                      </tr>
                    </thead>
                    <tbody className="divide-y divide-slate-100">
                      {includeTopNote && billCode.trim() && (
                        <tr className="bg-amber-50/50 italic text-slate-700">
                          <td className="px-2.5 py-1.5 text-slate-400">–</td>
                          <td className="px-2.5 py-1.5 font-medium" colSpan={6}>
                            B/L: {billCode.trim()}
                          </td>
                        </tr>
                      )}
                      {rows.map((r, idx) => (
                        <tr key={r.id}>
                          <td className="px-2.5 py-1.5 text-slate-500">{idx + 1}</td>
                          <td className="px-2.5 py-1.5 font-semibold text-slate-800">{r.fee}</td>
                          <td className={`px-2.5 py-1.5 text-center ${hasBothContTypes && /cont\s*(20|40)/i.test(r.unit) ? 'font-bold text-emerald-700' : 'text-slate-600'}`}>
                            {r.unit}
                          </td>
                          <td className="px-2.5 py-1.5 text-center">{r.quantity}</td>
                          <td className="px-2.5 py-1.5 text-right font-mono">
                            {r.price.toLocaleString('vi-VN')}
                          </td>
                          <td className="px-2.5 py-1.5 text-center">{r.vat}%</td>
                          <td className="px-2.5 py-1.5 font-mono text-slate-600">
                            {projectCode.trim() || r.jobCode}
                          </td>
                        </tr>
                      ))}
                      {includeBottomNotes &&
                        bottomNotesList.map((note, idx) => (
                          <tr key={`bn-${idx}`} className="bg-amber-50/50 italic text-slate-700">
                            <td className="px-2.5 py-1.5 text-slate-400">–</td>
                            <td className="px-2.5 py-1.5" colSpan={6}>
                              {note}
                            </td>
                          </tr>
                        ))}
                    </tbody>
                  </table>
                </div>
              </div>
            </>
          ) : (
            /* Setup Tab */
            <div className="space-y-4">
              <div className="bg-gradient-to-br from-emerald-50 to-teal-50 border border-emerald-200 rounded-xl p-4 flex flex-col sm:flex-row sm:items-center justify-between gap-4">
                <div className="space-y-1">
                  <h4 className="font-bold text-emerald-900 text-sm">
                    Gói tiện ích Chrome: Kimberry → MISA AMIS Auto-Fill
                  </h4>
                  <p className="text-xs text-emerald-800/90">
                    Cài đặt nội bộ trên trình duyệt Chrome của bạn và đồng nghiệp (không ảnh hưởng dữ liệu hay mật khẩu).
                  </p>
                </div>
                <button
                  type="button"
                  onClick={handleDownloadExtension}
                  disabled={isDownloading}
                  className="shrink-0 px-4 py-2.5 rounded-xl bg-emerald-600 hover:bg-emerald-700 text-white font-bold text-xs flex items-center justify-center gap-2 shadow-sm cursor-pointer disabled:opacity-60"
                >
                  <Download className="w-4 h-4" />
                  {isDownloading ? 'Đang tạo ZIP...' : 'Tải gói Extension (.zip)'}
                </button>
              </div>

              <div className="space-y-2.5 text-xs text-slate-700">
                <h5 className="font-bold text-slate-800 uppercase tracking-wider text-[11px]">
                  Hướng dẫn cài đặt nhanh (chỉ làm 1 lần):
                </h5>
                <ol className="space-y-2 list-none">
                  <li className="flex gap-2.5 bg-slate-50 p-2.5 rounded-lg border border-slate-200">
                    <span className="w-5 h-5 rounded-full bg-emerald-600 text-white font-bold flex items-center justify-center shrink-0 text-[11px]">
                      1
                    </span>
                    <span>
                      Bấm nút <strong>Tải gói Extension (.zip)</strong> ở trên rồi <strong>giải nén</strong> ra một thư mục cố định (ví dụ <code className="bg-white px-1.5 py-0.5 rounded border border-slate-200">D:\Kimberry-AMIS-Extension</code>).
                    </span>
                  </li>
                  <li className="flex gap-2.5 bg-slate-50 p-2.5 rounded-lg border border-slate-200">
                    <span className="w-5 h-5 rounded-full bg-emerald-600 text-white font-bold flex items-center justify-center shrink-0 text-[11px]">
                      2
                    </span>
                    <span>
                      Mở tab mới trên Chrome, gõ địa chỉ <code className="bg-white px-1.5 py-0.5 rounded border border-slate-200 font-bold">chrome://extensions</code> rồi nhấn <strong>Enter</strong>.
                    </span>
                  </li>
                  <li className="flex gap-2.5 bg-slate-50 p-2.5 rounded-lg border border-slate-200">
                    <span className="w-5 h-5 rounded-full bg-emerald-600 text-white font-bold flex items-center justify-center shrink-0 text-[11px]">
                      3
                    </span>
                    <span>
                      Bật công tắc <strong>Developer mode</strong> (Chế độ nhà phát triển) ở góc trên bên phải → bấm <strong>Load unpacked</strong> (Tải tiện ích đã giải nén) → chọn thư mục vừa giải nén ở Bước 1.
                    </span>
                  </li>
                  <li className="flex gap-2.5 bg-slate-50 p-2.5 rounded-lg border border-slate-200">
                    <span className="w-5 h-5 rounded-full bg-emerald-600 text-white font-bold flex items-center justify-center shrink-0 text-[11px]">
                      4
                    </span>
                    <span>
                      Nhấn <strong>F5 (tải lại)</strong> cả tab Kimberry và tab MISA AMIS (<code className="bg-white px-1.5 py-0.5 rounded border border-slate-200">actapp.misa.vn/app/SA/SAVoucher</code>). Khi góc trên hiện chữ <strong>Extension đã sẵn sàng</strong> là dùng được ngay!
                    </span>
                  </li>
                </ol>
              </div>
            </div>
          )}
        </div>

        {/* Footer */}
        <div className="px-5 py-3.5 bg-slate-50 border-t border-slate-200 flex flex-wrap items-center justify-between gap-2 shrink-0">
          <a
            href={AMIS_VOUCHER_URL}
            target="_blank"
            rel="noopener noreferrer"
            className="text-xs font-semibold text-teal-700 hover:text-teal-900 flex items-center gap-1.5 px-3 py-2 rounded-lg bg-white border border-slate-200 hover:border-teal-300 transition-colors"
          >
            <ExternalLink className="w-3.5 h-3.5" />
            Mở tab AMIS Bán hàng
          </a>

          <div className="flex items-center gap-2">
            <button
              type="button"
              onClick={onClose}
              className="px-4 py-2 rounded-lg bg-white border border-slate-300 text-slate-700 hover:bg-slate-100 text-xs font-bold cursor-pointer"
            >
              Đóng
            </button>
            {activeTab === 'fill' && (
              <button
                type="button"
                onClick={handleSendToAmis}
                disabled={isSending || rows.length === 0}
                className="px-4 py-2 rounded-lg bg-emerald-600 hover:bg-emerald-700 text-white text-xs font-bold flex items-center gap-1.5 shadow-sm cursor-pointer disabled:opacity-50"
              >
                <Send className="w-3.5 h-3.5" />
                {isSending ? 'Đang gửi sang AMIS...' : 'Gửi & Tự điền sang AMIS'}
              </button>
            )}
          </div>
        </div>
      </div>
    </div>
  );
};
