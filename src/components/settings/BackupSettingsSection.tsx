import React, { useRef, useState } from 'react';
import {
  AlertTriangle,
  CheckCircle2,
  Clock,
  Download,
  FileJson,
  HardDrive,
  Upload,
  X,
} from 'lucide-react';
import { exportFullBackup } from '@/lib/exportData';
import {
  getBackupMeta,
  getBackupReminderState,
  parseAndValidateBackupJson,
  recordBackupCompleted,
  setBackupIntervalDays,
  type BackupPreviewSummary,
} from '@/lib/backupManager';
import { importCustomerNotes } from '@/lib/customerNotes';
import { importMultipleTemplates } from '@/lib/studioCustomTemplates';
import { formatDateShort } from '@/lib/format';
import { SettingsAccordionHeader } from './SettingsPrimitives';

interface BackupSettingsSectionProps {
  expanded: boolean;
  onToggle: () => void;
  lang: 'bn' | 'en';
  title: string;
  exportCsvLabel: string;
  exportJsonLabel: string;
  errorGenericLabel: string;
  isOwner: boolean;
  maskPhone: boolean;
  showToast: (msg: string, opts?: { variant?: 'success' | 'error' | 'info' }) => void;
}

export const BackupSettingsSection: React.FC<BackupSettingsSectionProps> = ({
  expanded,
  onToggle,
  lang,
  title,
  exportCsvLabel,
  exportJsonLabel,
  errorGenericLabel,
  isOwner,
  maskPhone,
  showToast,
}) => {
  const isBn = lang === 'bn';
  const fileRef = useRef<HTMLInputElement | null>(null);
  const [meta, setMeta] = useState(() => getBackupMeta());
  const [preview, setPreview] = useState<BackupPreviewSummary | null>(null);
  const [previewOpen, setPreviewOpen] = useState(false);

  const reminder = getBackupReminderState(meta);

  const handleIntervalChange = (days: 7 | 14 | 30) => {
    setMeta(setBackupIntervalDays(days));
    showToast(
      isBn
        ? `ব্যাকআপ রিমাইন্ডার ${days} দিনে সেট হয়েছে`
        : `Backup reminder set to every ${days} days`,
    );
  };

  const handleExport = async (format: 'csv' | 'json') => {
    try {
      const res = await exportFullBackup(isOwner, format, maskPhone);
      setMeta(recordBackupCompleted(format));
      showToast(
        res === 'shared'
          ? isBn
            ? `${format === 'csv' ? 'Excel' : 'JSON'} ফাইল শেয়ারের জন্য প্রস্তুত`
            : `${format.toUpperCase()} ready to share`
          : isBn
            ? `${format === 'csv' ? 'Excel (CSV)' : 'JSON ব্যাকআপ'} ডাউনলোড হয়েছে`
            : `${format.toUpperCase()} backup exported`,
      );
    } catch {
      showToast(errorGenericLabel, { variant: 'error' });
    }
  };

  const handleFilePick = async (file: File | undefined) => {
    if (!file) return;
    try {
      const text = await file.text();
      const summary = parseAndValidateBackupJson(text);
      setPreview(summary);
      setPreviewOpen(true);
    } catch {
      showToast(isBn ? 'ফাইল পড়া যায়নি' : 'Could not read file', { variant: 'error' });
    }
  };

  const handleRestoreSafeLocal = () => {
    if (!preview?.valid) return;
    let notesRestored = 0;
    let templatesRestored = 0;
    if (preview.rawCustomerNotes) {
      notesRestored = importCustomerNotes(preview.rawCustomerNotes);
    }
    if (preview.rawCustomTemplates) {
      templatesRestored = importMultipleTemplates(preview.rawCustomTemplates);
    }
    setPreviewOpen(false);
    showToast(
      isBn
        ? `নিরাপদ রিস্টোর সম্পন্ন: ${notesRestored}টি CRM নোট, ${templatesRestored}টি টেমপ্লেট যুক্ত হয়েছে`
        : `Safe restore done: ${notesRestored} CRM notes, ${templatesRestored} templates merged`,
    );
  };

  return (
    <div>
      <input
        ref={fileRef}
        type="file"
        accept="application/json,.json"
        className="hidden"
        onChange={(e) => {
          void handleFilePick(e.target.files?.[0]);
          e.target.value = '';
        }}
      />

      <SettingsAccordionHeader
        expanded={expanded}
        onClick={onToggle}
        icon={<HardDrive className="w-4 h-4" />}
        title={title}
        subtitle={
          reminder.overdue
            ? isBn
              ? 'ব্যাকআপের সময় হয়েছে'
              : 'Backup due'
            : meta.lastBackupAt
              ? `${isBn ? 'সর্বশেষ' : 'Last'}: ${formatDateShort(meta.lastBackupAt, lang)}`
              : 'Excel (CSV) · JSON'
        }
      />

      {expanded && (
        <div className="px-3.5 pb-3.5 pt-2.5 border-t border-[var(--border-subtle)] bg-[var(--surface-2)]/35 space-y-3">
          {/* Backup Reminder Status */}
          <div
            className={`p-2.5 rounded-xl border text-[11.5px] flex items-start gap-2 ${
              reminder.overdue
                ? 'bg-amber-500/12 border-amber-500/35 text-amber-800 dark:text-amber-300'
                : 'bg-emerald-500/10 border-emerald-500/30 text-emerald-800 dark:text-emerald-300'
            }`}
          >
            {reminder.overdue ? (
              <AlertTriangle className="w-4 h-4 shrink-0 mt-0.5" />
            ) : (
              <CheckCircle2 className="w-4 h-4 shrink-0 mt-0.5" />
            )}
            <div className="space-y-0.5 min-w-0 flex-1">
              <div className="font-bold">
                {reminder.overdue
                  ? meta.lastBackupAt
                    ? isBn
                      ? `সর্বশেষ ব্যাকআপ ${reminder.daysSinceLast} দিন আগে — এখন নতুন ব্যাকআপ নিন`
                      : `Last backup was ${reminder.daysSinceLast} days ago — backup due`
                    : isBn
                      ? 'এখনো কোনো ব্যাকআপ নেওয়া হয়নি'
                      : 'No backup recorded yet'
                  : isBn
                    ? `ব্যাকআপ সুরক্ষিত · পরবর্তী রিমাইন্ডার ${reminder.daysRemaining} দিন পর`
                    : `Backed up · next reminder in ${reminder.daysRemaining}d`}
              </div>
              {meta.lastBackupAt && (
                <div className="text-[10.5px] opacity-85 flex items-center gap-1 tabular-nums">
                  <Clock className="w-3 h-3" />
                  <span>
                    {formatDateShort(meta.lastBackupAt, lang)} ({meta.lastFormat?.toUpperCase() || 'JSON'})
                  </span>
                </div>
              )}
            </div>
          </div>

          {/* Reminder Interval Picker */}
          <div className="flex items-center justify-between gap-2 text-[11.5px]">
            <span className="font-semibold text-[var(--text-soft)]">
              {isBn ? 'ব্যাকআপ রিমাইন্ডার' : 'Reminder interval'}
            </span>
            <div className="inline-flex rounded-lg bg-[var(--surface)] border border-[var(--border)] p-0.5 gap-0.5">
              {([7, 14, 30] as const).map((days) => (
                <button
                  key={days}
                  type="button"
                  onClick={() => handleIntervalChange(days)}
                  className={`px-2.5 py-1 rounded-md text-[11px] font-bold cursor-pointer ${
                    meta.intervalDays === days
                      ? 'bg-[var(--primary)] text-white'
                      : 'text-[var(--text-soft)]'
                  }`}
                >
                  {days}
                  {isBn ? ' দিন' : 'd'}
                </button>
              ))}
            </div>
          </div>

          {/* Export Buttons */}
          <div className="grid grid-cols-2 gap-2">
            <button
              type="button"
              onClick={() => void handleExport('csv')}
              className="py-2.5 rounded-xl bg-[var(--surface)] border border-[var(--border)] text-xs font-bold flex items-center justify-center gap-1.5 cursor-pointer tactile text-emerald-700 dark:text-emerald-400"
            >
              <Download className="w-4 h-4 shrink-0" />
              <span>{exportCsvLabel}</span>
            </button>
            <button
              type="button"
              onClick={() => void handleExport('json')}
              className="py-2.5 rounded-xl bg-[var(--surface)] border border-[var(--border)] text-xs font-bold flex items-center justify-center gap-1.5 cursor-pointer tactile"
            >
              <Download className="w-4 h-4 text-[var(--primary)]" />
              <span>{exportJsonLabel}</span>
            </button>
          </div>

          {/* Safe Restore Preview Trigger */}
          <button
            type="button"
            onClick={() => fileRef.current?.click()}
            className="w-full py-2.5 rounded-xl bg-[var(--surface)] border border-dashed border-[var(--border-strong)] text-xs font-bold flex items-center justify-center gap-1.5 cursor-pointer text-[var(--text)] hover:border-[var(--primary)]"
          >
            <Upload className="w-4 h-4 text-[var(--primary)]" />
            <span>
              {isBn ? 'ব্যাকআপ ফাইল যাচাই ও নিরাপদ রিস্টোর প্রিভিউ' : 'Inspect & Safe Restore Preview (JSON)'}
            </span>
          </button>
        </div>
      )}

      {/* Safe Restore Preview Modal */}
      {previewOpen && preview && (
        <div
          role="dialog"
          aria-modal="true"
          onClick={() => setPreviewOpen(false)}
          className="fixed inset-0 z-50 bg-black/50 backdrop-blur-[2px] flex items-end sm:items-center justify-center p-0 sm:p-4"
        >
          <div
            onClick={(e) => e.stopPropagation()}
            className="w-full sm:max-w-md bg-[var(--surface)] border border-[var(--border)] rounded-t-3xl sm:rounded-3xl p-4 space-y-3 shadow-2xl"
          >
            <div className="flex items-center justify-between gap-2">
              <h3 className="text-sm font-extrabold flex items-center gap-1.5 text-[var(--text)]">
                <FileJson className="w-4 h-4 text-[var(--primary)]" />
                <span>{isBn ? 'ব্যাকআপ রিস্টোর প্রিভিউ' : 'Backup Restore Preview'}</span>
              </h3>
              <button
                type="button"
                onClick={() => setPreviewOpen(false)}
                className="w-8 h-8 rounded-full bg-[var(--surface-2)] flex items-center justify-center cursor-pointer"
              >
                <X className="w-4 h-4" />
              </button>
            </div>

            {!preview.valid ? (
              <div className="p-3 rounded-xl bg-rose-500/12 border border-rose-500/35 text-xs text-rose-700 dark:text-rose-300 font-semibold">
                {preview.error}
              </div>
            ) : (
              <>
                {preview.exportedAt && (
                  <p className="text-[11px] text-[var(--text-muted)] tabular-nums">
                    {isBn ? 'তৈরির তারিখ: ' : 'Exported at: '}
                    {formatDateShort(preview.exportedAt, lang)}
                  </p>
                )}

                <div className="grid grid-cols-2 gap-2 text-xs tabular-nums">
                  <div className="p-2.5 rounded-xl bg-[var(--surface-2)]">
                    <div className="text-[10.5px] text-[var(--text-muted)]">{isBn ? 'অর্ডার' : 'Orders'}</div>
                    <div className="text-base font-extrabold">{preview.ordersCount}</div>
                  </div>
                  <div className="p-2.5 rounded-xl bg-[var(--surface-2)]">
                    <div className="text-[10.5px] text-[var(--text-muted)]">{isBn ? 'প্রোডাক্ট' : 'Products'}</div>
                    <div className="text-base font-extrabold">{preview.productsCount}</div>
                  </div>
                  <div className="p-2.5 rounded-xl bg-[var(--surface-2)]">
                    <div className="text-[10.5px] text-[var(--text-muted)]">{isBn ? 'সেভ মেসেজ' : 'Saved Messages'}</div>
                    <div className="text-base font-extrabold">{preview.savedMessagesCount}</div>
                  </div>
                  <div className="p-2.5 rounded-xl bg-[var(--surface-2)]">
                    <div className="text-[10.5px] text-[var(--text-muted)]">{isBn ? 'CRM নোট ও টেমপ্লেট' : 'Notes & Templates'}</div>
                    <div className="text-base font-extrabold">
                      {preview.customerNotesCount} / {preview.customTemplatesCount}
                    </div>
                  </div>
                </div>

                {preview.sampleOrderNumbers.length > 0 && (
                  <div className="text-[11px] text-[var(--text-soft)] tabular-nums">
                    {isBn ? 'নমুনা অর্ডার নং: ' : 'Sample orders: '}
                    {preview.sampleOrderNumbers.map((n) => `#${n}`).join(', ')}
                  </div>
                )}

                <p className="text-[11px] text-[var(--text-muted)] leading-relaxed">
                  {isBn
                    ? 'নিরাপত্তার জন্য মূল ডাটাবেসের অর্ডার স্বয়ংক্রিয়ভাবে ওভাররাইট করা হয় না। নিচের বাটনে ক্লিক করলে শুধু CRM নোট ও কাস্টম স্টুডিও টেমপ্লেট নিরাপদে মার্জ হবে।'
                    : 'To prevent accidental overwrites, cloud database orders are not wiped automatically. Confirming below safely merges CRM notes and custom studio templates.'}
                </p>

                <div className="grid grid-cols-2 gap-2 pt-1">
                  <button
                    type="button"
                    onClick={() => setPreviewOpen(false)}
                    className="h-10 rounded-xl bg-[var(--surface-2)] text-xs font-bold cursor-pointer"
                  >
                    {isBn ? 'বাতিল' : 'Cancel'}
                  </button>
                  <button
                    type="button"
                    disabled={preview.customerNotesCount === 0 && preview.customTemplatesCount === 0}
                    onClick={handleRestoreSafeLocal}
                    className="h-10 rounded-xl bg-[var(--primary)] text-white text-xs font-bold cursor-pointer disabled:opacity-45"
                  >
                    {isBn ? 'নিরাপদে মার্জ করুন' : 'Merge Safely'}
                  </button>
                </div>
              </>
            )}
          </div>
        </div>
      )}
    </div>
  );
};
