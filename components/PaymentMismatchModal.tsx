import React, { useMemo, useEffect } from 'react';
import {
  AlertTriangle,
  CheckCircle2,
  X,
  Unlink,
  Trash2,
  FileText,
  Edit2,
  Wrench
} from 'lucide-react';
import { JobData } from '../types';
import {
  analyzePaymentMismatch,
  formatDateVN,
  PaymentCategoryDiagnostic,
  PaymentDiagnosticItem
} from '../utils';
import { useNotification } from '../contexts/NotificationContext';

interface PaymentMismatchModalProps {
  isOpen: boolean;
  onClose: () => void;
  job: JobData | null;
  allJobs: JobData[];
  customReceipts: any[];
  onEditJob: (job: JobData) => void;
  onOpenJobEditModal: (job: JobData) => void;
  onOpenQuickReceive: (job: JobData, mode: 'local' | 'deposit') => void;
  onUnlinkCustomReceipt?: (receiptId: string, jobId: string, jobCode: string) => void;
  onDeleteCustomReceipt?: (receiptId: string) => void;
}

const fmtCurrency = (val: number): string =>
  new Intl.NumberFormat('vi-VN').format(Math.round(val || 0));

export const PaymentMismatchModal: React.FC<PaymentMismatchModalProps> = ({
  isOpen,
  onClose,
  job,
  allJobs,
  customReceipts,
  onEditJob,
  onOpenJobEditModal,
  onOpenQuickReceive,
  onUnlinkCustomReceipt,
  onDeleteCustomReceipt
}) => {
  const { confirm } = useNotification();

  const analysis = useMemo(() => {
    if (!job) return null;
    return analyzePaymentMismatch(job, allJobs, customReceipts);
  }, [job, allJobs, customReceipts]);

  useEffect(() => {
    if (!isOpen) return;
    const handleKeyDown = (e: KeyboardEvent) => {
      if (e.key === 'Escape') onClose();
    };
    window.addEventListener('keydown', handleKeyDown);
    return () => window.removeEventListener('keydown', handleKeyDown);
  }, [isOpen, onClose]);

  if (!isOpen || !job || !analysis) return null;

  const handleUnlinkCustom = async (item: PaymentDiagnosticItem) => {
    if (!item.customReceiptId || !onUnlinkCustomReceipt) return;
    const ok = await confirm(
      `Gỡ liên kết phiếu ngầm${item.docNo ? ` (${item.docNo})` : ''} số tiền ${fmtCurrency(item.amount)} đ khỏi Job ${job.jobCode}? Phiếu gốc ở Thu khác/Ngân hàng sẽ vẫn được giữ nguyên.`,
      'Gỡ phiếu ngầm khỏi Job'
    );
    if (!ok) return;
    onUnlinkCustomReceipt(item.customReceiptId, job.id, job.jobCode);
  };

  const handleDeleteCustom = async (item: PaymentDiagnosticItem) => {
    if (!item.customReceiptId || !onDeleteCustomReceipt) return;
    const ok = await confirm(
      `Xoá vĩnh viễn phiếu thu ngầm${item.docNo ? ` (${item.docNo})` : ''} số tiền ${fmtCurrency(item.amount)} đ khỏi hệ thống? Thao tác này sẽ xoá phiếu khỏi Thu khác / Auto Payment.`,
      'Xác nhận xoá phiếu thu ngầm'
    );
    if (!ok) return;
    onDeleteCustomReceipt(item.customReceiptId);
  };

  const handleDeleteAdditional = async (item: PaymentDiagnosticItem) => {
    if (!item.additionalReceiptId) return;
    const ok = await confirm(
      `Xoá phiếu thu thêm${item.docNo ? ` (${item.docNo})` : ''} số tiền ${fmtCurrency(item.amount)} đ khỏi Job ${job.jobCode}?`,
      'Xác nhận xoá phiếu thu thêm'
    );
    if (!ok) return;
    const nextAdditional = (job.additionalReceipts || []).filter(
      (r) => r.id !== item.additionalReceiptId
    );
    onEditJob({ ...job, additionalReceipts: nextAdditional });
  };

  const handleDeleteRefund = async (item: PaymentDiagnosticItem) => {
    if (!item.refundId) return;
    const ok = await confirm(
      `Xoá phiếu chi hoàn tiền thừa${item.docNo ? ` (${item.docNo})` : ''} số tiền ${fmtCurrency(Math.abs(item.amount))} đ khỏi Job ${job.jobCode}?`,
      'Xác nhận xoá phiếu chi hoàn'
    );
    if (!ok) return;
    const nextRefunds = (job.refunds || []).filter((r) => r.id !== item.refundId);
    onEditJob({ ...job, refunds: nextRefunds });
  };

  const handleMatchMainAmount = async (category: 'local' | 'deposit') => {
    if (category === 'local') {
      const ok = await confirm(
        `Cập nhật số tiền phiếu thu gốc (${job.amisLcDocNo || 'AMIS'}) thành đúng Amount của Job (${fmtCurrency(job.localChargeTotal || 0)} đ)?`,
        'Khớp số tiền Local Charge'
      );
      if (!ok) return;
      onEditJob({ ...job, amisLcAmount: job.localChargeTotal || 0 });
    } else {
      const expectedDep = (job.thuCuoc || 0) + (job.jobDeposits || []).reduce((s, d) => s + (d.amount || 0), 0);
      const ok = await confirm(
        `Cập nhật số tiền phiếu thu cược gốc (${job.amisDepositDocNo || 'AMIS'}) thành đúng tiền cược (${fmtCurrency(expectedDep)} đ)?`,
        'Khớp số tiền Cược'
      );
      if (!ok) return;
      onEditJob({ ...job, amisDepositAmount: expectedDep });
    }
  };

  const renderCategorySection = (
    title: string,
    category: 'local' | 'deposit',
    diag: PaymentCategoryDiagnostic
  ) => {
    const canQuickMatchMain =
      diag.hasMismatch &&
      diag.items.length === 1 &&
      diag.items[0].source === 'main' &&
      diag.expected > 0;

    return (
      <div className="border border-slate-200 rounded-xl overflow-hidden bg-white">
        <div className="px-4 py-3 bg-slate-50 border-b border-slate-200 flex items-center justify-between gap-3">
          <div className="flex items-center gap-2">
            <span className="text-sm font-bold text-slate-900">{title}</span>
            <span className="text-xs text-slate-400">·</span>
            <span
              className={`text-xs font-semibold ${
                diag.hasMismatch ? 'text-amber-700' : 'text-emerald-700'
              }`}
            >
              {diag.hasMismatch
                ? diag.diff > 0
                  ? `Dư ${fmtCurrency(diag.diff)} đ`
                  : `Thiếu ${fmtCurrency(Math.abs(diag.diff))} đ`
                : 'Đã khớp (0 đ)'}
            </span>
          </div>
          <div className="flex items-center gap-2">
            {canQuickMatchMain && (
              <button
                type="button"
                onClick={() => handleMatchMainAmount(category)}
                className="inline-flex items-center gap-1 px-2.5 py-1 text-xs font-semibold text-teal-700 bg-teal-50 hover:bg-teal-100 border border-teal-200 rounded-md transition-colors whitespace-nowrap cursor-pointer"
              >
                <Wrench className="w-3.5 h-3.5" />
                Khớp theo Amount
              </button>
            )}
            <button
              type="button"
              onClick={() => {
                onClose();
                onOpenQuickReceive(job, category);
              }}
              className="inline-flex items-center gap-1 px-2.5 py-1 text-xs font-semibold text-blue-700 bg-white hover:bg-blue-50 border border-slate-200 rounded-md transition-colors whitespace-nowrap cursor-pointer"
            >
              <FileText className="w-3.5 h-3.5" />
              Mở phiếu thu
            </button>
          </div>
        </div>

        {/* 3-Column Comparison Strip */}
        <div className="grid grid-cols-3 divide-x divide-slate-200 border-b border-slate-200 text-xs">
          <div className="p-3">
            <div className="text-slate-500">Phải thu trên Job</div>
            <div className="mt-0.5 text-sm font-bold text-slate-900 font-mono tabular-nums">
              {fmtCurrency(diag.expected)} đ
            </div>
          </div>
          <div className="p-3">
            <div className="text-slate-500">Hệ thống tính đã thu</div>
            <div className="mt-0.5 text-sm font-bold text-slate-900 font-mono tabular-nums">
              {fmtCurrency(diag.totalCollected)} đ
            </div>
          </div>
          <div className="p-3">
            <div className="text-slate-500">Chênh lệch</div>
            <div
              className={`mt-0.5 text-sm font-bold font-mono tabular-nums ${
                !diag.hasMismatch
                  ? 'text-emerald-700'
                  : diag.diff > 0
                  ? 'text-amber-700'
                  : 'text-rose-600'
              }`}
            >
              {diag.diff > 0 ? '+' : diag.diff < 0 ? '-' : ''}
              {fmtCurrency(Math.abs(diag.diff))} đ
            </div>
          </div>
        </div>

        {/* Contributing Receipts List */}
        {diag.items.length === 0 ? (
          <div className="px-4 py-5 text-xs text-slate-500 text-center">
            Chưa có phiếu thu nào được hệ thống ghi nhận cho mục này.
          </div>
        ) : (
          <div className="divide-y divide-slate-100">
            {diag.items.map((item) => (
              <div
                key={item.id}
                className={`px-4 py-3 flex flex-col sm:flex-row sm:items-start justify-between gap-3 ${
                  item.isHiddenSource ? 'bg-amber-50/70' : 'bg-white'
                }`}
              >
                <div className="min-w-0 space-y-1">
                  <div className="flex flex-wrap items-center gap-x-2 gap-y-0.5">
                    <span
                      className={`text-xs font-bold ${
                        item.isHiddenSource
                          ? 'text-amber-800'
                          : item.source === 'refund'
                          ? 'text-purple-700'
                          : 'text-slate-900'
                      }`}
                    >
                      {item.label}
                    </span>
                    {item.docNo && (
                      <>
                        <span className="text-slate-300">·</span>
                        <span className="text-xs font-mono font-semibold text-blue-700">
                          {item.docNo}
                        </span>
                      </>
                    )}
                    {item.date && (
                      <>
                        <span className="text-slate-300">·</span>
                        <span className="text-xs font-mono text-slate-500">
                          {formatDateVN(item.date)}
                        </span>
                      </>
                    )}
                    {item.invoice && (
                      <>
                        <span className="text-slate-300">·</span>
                        <span className="text-xs text-slate-600">
                          HĐ: <strong className="font-mono">{item.invoice}</strong>
                        </span>
                      </>
                    )}
                  </div>

                  {item.desc && (
                    <div className="text-xs text-slate-600 break-words">
                      Diễn giải: {item.desc}
                    </div>
                  )}

                  {item.matchReason && (
                    <div
                      className={`text-xs ${
                        item.isHiddenSource
                          ? 'text-amber-800 font-medium'
                          : 'text-slate-500'
                      }`}
                    >
                      Lý do cộng vào Job: {item.matchReason}
                    </div>
                  )}
                </div>

                <div className="flex sm:flex-col items-center sm:items-end justify-between gap-2 shrink-0">
                  <div className="text-right">
                    <div
                      className={`text-sm font-bold font-mono tabular-nums whitespace-nowrap ${
                        item.isHiddenSource
                          ? 'text-amber-800'
                          : item.amount < 0
                          ? 'text-purple-700'
                          : 'text-slate-900'
                      }`}
                    >
                      {item.amount > 0 ? '+' : ''}
                      {fmtCurrency(item.amount)} đ
                    </div>
                    {item.rawAmount !== undefined && (
                      <div className="text-[11px] text-slate-400 font-mono tabular-nums">
                        Gốc phiếu: {fmtCurrency(item.rawAmount)} đ
                      </div>
                    )}
                  </div>

                  {/* Action Buttons */}
                  <div className="flex items-center gap-1.5">
                    {item.source === 'custom_receipt' && item.customReceiptId && (
                      <>
                        {onUnlinkCustomReceipt && (
                          <button
                            type="button"
                            onClick={() => handleUnlinkCustom(item)}
                            className="inline-flex items-center gap-1 px-2 py-1 text-[11px] font-semibold text-amber-800 bg-white hover:bg-amber-100 border border-amber-300 rounded-md transition-colors whitespace-nowrap cursor-pointer"
                            title="Bỏ khớp phiếu này khỏi Job hiện tại nhưng giữ lại phiếu trong hệ thống"
                          >
                            <Unlink className="w-3 h-3" />
                            Gỡ khỏi Job
                          </button>
                        )}
                        {onDeleteCustomReceipt && (
                          <button
                            type="button"
                            onClick={() => handleDeleteCustom(item)}
                            className="inline-flex items-center gap-1 px-2 py-1 text-[11px] font-semibold text-rose-700 bg-white hover:bg-rose-50 border border-rose-200 rounded-md transition-colors whitespace-nowrap cursor-pointer"
                            title="Xoá vĩnh viễn phiếu thu ngầm này"
                          >
                            <Trash2 className="w-3 h-3" />
                            Xoá phiếu
                          </button>
                        )}
                      </>
                    )}

                    {item.source === 'additional' && item.additionalReceiptId && (
                      <button
                        type="button"
                        onClick={() => handleDeleteAdditional(item)}
                        className="inline-flex items-center gap-1 px-2 py-1 text-[11px] font-semibold text-rose-700 bg-white hover:bg-rose-50 border border-rose-200 rounded-md transition-colors whitespace-nowrap cursor-pointer"
                      >
                        <Trash2 className="w-3 h-3" />
                        Xoá phiếu thêm
                      </button>
                    )}

                    {item.source === 'refund' && item.refundId && (
                      <button
                        type="button"
                        onClick={() => handleDeleteRefund(item)}
                        className="inline-flex items-center gap-1 px-2 py-1 text-[11px] font-semibold text-rose-700 bg-white hover:bg-rose-50 border border-rose-200 rounded-md transition-colors whitespace-nowrap cursor-pointer"
                      >
                        <Trash2 className="w-3 h-3" />
                        Xoá phiếu hoàn
                      </button>
                    )}
                  </div>
                </div>
              </div>
            ))}
          </div>
        )}
      </div>
    );
  };

  const showLcSection =
    analysis.lc.hasMismatch || analysis.lc.expected > 0 || analysis.lc.items.length > 0;
  const showDepositSection =
    analysis.deposit.hasMismatch ||
    analysis.deposit.expected > 0 ||
    analysis.deposit.items.length > 0;

  return (
    <div
      className="fixed inset-0 z-[70] bg-slate-900/50 backdrop-blur-[2px] flex items-center justify-center p-4"
      onClick={onClose}
    >
      <div
        className="w-full max-w-3xl max-h-[88vh] bg-white rounded-xl border border-slate-200 shadow-2xl flex flex-col overflow-hidden"
        onClick={(e) => e.stopPropagation()}
      >
        {/* Header */}
        <div className="px-5 py-4 border-b border-slate-200 flex items-center justify-between gap-3">
          <div className="min-w-0">
            <div className="flex items-center gap-2">
              {analysis.status.hasMismatch ? (
                <AlertTriangle className="w-5 h-5 text-amber-600 shrink-0" />
              ) : (
                <CheckCircle2 className="w-5 h-5 text-emerald-600 shrink-0" />
              )}
              <h2 className="text-base font-bold text-slate-900 truncate">
                Nguyên nhân cảnh báo thanh toán
              </h2>
            </div>
            <div className="mt-1 text-xs text-slate-500 flex flex-wrap items-center gap-x-2 gap-y-0.5">
              <span>
                Job: <strong className="text-blue-700 font-mono">{job.jobCode}</strong>
              </span>
              {job.localChargeInvoice && (
                <>
                  <span className="text-slate-300">·</span>
                  <span>
                    HĐ: <strong className="text-slate-800 font-mono">{job.localChargeInvoice}</strong>
                  </span>
                </>
              )}
              {job.customerName && (
                <>
                  <span className="text-slate-300">·</span>
                  <span className="truncate max-w-[280px]">{job.customerName}</span>
                </>
              )}
            </div>
          </div>

          <button
            type="button"
            onClick={onClose}
            className="p-1.5 text-slate-400 hover:text-slate-700 hover:bg-slate-100 rounded-lg transition-colors cursor-pointer shrink-0"
          >
            <X className="w-4 h-4" />
          </button>
        </div>

        {/* Body */}
        <div className="flex-1 overflow-y-auto p-5 space-y-4 bg-slate-50/50">
          {/* Diagnosis Summary */}
          {analysis.status.hasMismatch ? (
            <div className="p-4 rounded-xl bg-amber-50 border border-amber-200 space-y-2">
              <div className="text-xs font-bold uppercase tracking-wider text-amber-900">
                Chẩn đoán nguyên nhân lệch tiền
              </div>
              <ul className="space-y-1.5 text-xs text-amber-900 list-disc pl-4">
                {analysis.reasons.map((reason, i) => (
                  <li key={i} className="leading-relaxed">
                    {reason}
                  </li>
                ))}
              </ul>
            </div>
          ) : (
            <div className="p-4 rounded-xl bg-emerald-50 border border-emerald-200 flex items-center gap-2.5 text-xs font-semibold text-emerald-800">
              <CheckCircle2 className="w-4 h-4 text-emerald-600 shrink-0" />
              <span>
                Đã hết lệch tiền! Tổng số tiền thu khớp với giá trị trên Job, cảnh báo đã được gỡ bỏ.
              </span>
            </div>
          )}

          {showLcSection && renderCategorySection('Local Charge', 'local', analysis.lc)}

          {showDepositSection && renderCategorySection('Tiền Cược (Deposit)', 'deposit', analysis.deposit)}
        </div>

        {/* Footer */}
        <div className="px-5 py-3.5 border-t border-slate-200 bg-white flex items-center justify-between gap-3">
          <button
            type="button"
            onClick={() => {
              onClose();
              onOpenJobEditModal(job);
            }}
            className="inline-flex items-center gap-1.5 px-3 py-2 text-xs font-semibold text-slate-700 bg-white hover:bg-slate-50 border border-slate-200 rounded-lg transition-colors cursor-pointer"
          >
            <Edit2 className="w-3.5 h-3.5" />
            Sửa chi tiết Job
          </button>

          <button
            type="button"
            onClick={onClose}
            className="px-4 py-2 text-xs font-semibold text-white bg-slate-900 hover:bg-slate-800 rounded-lg transition-colors cursor-pointer"
          >
            Đóng
          </button>
        </div>
      </div>
    </div>
  );
};
