import React, { useEffect, useRef, useState } from 'react';
import { createPortal } from 'react-dom';
import { motion } from 'motion/react';
import {
  Camera,
  Copy,
  Loader2,
  Mail,
  Phone,
  RotateCcw,
  X,
} from 'lucide-react';
import { useQueryClient } from '@tanstack/react-query';
import { useI18n } from '@/i18n';
import { useToast } from '@/hooks/useToast';
import { getMediaUrl, supabase } from '@/lib/supabase';
import { removeMediaPath, uploadDeveloperPhoto } from '@/lib/image';
import { copyTextNativeOrWeb } from '@/lib/native';
import { triggerHaptic } from '@/lib/haptics';
import type { CompanySettings } from '@/types';

interface AboutDeveloperModalProps {
  open: boolean;
  onClose: () => void;
  company: CompanySettings;
  isOwner: boolean;
  appVersion: string;
}

export const DEFAULT_DEVELOPER_PHOTO = '/assets/aistudio/FB_IMG_1795019834565_d362cabf.jpg';
const DEVELOPER_NAME = 'Md Belal Hosen';
const DEVELOPER_PHONE = '+8801518951512';
const DEVELOPER_EMAIL = 'mdbelalhosen5432@gmail.com';

export const AboutDeveloperModal: React.FC<AboutDeveloperModalProps> = ({
  open,
  onClose,
  company,
  isOwner,
  appVersion,
}) => {
  const { lang } = useI18n();
  const isBn = lang === 'bn';
  const { showToast } = useToast();
  const qc = useQueryClient();

  const [uploadingPhoto, setUploadingPhoto] = useState(false);
  const [localPhotoPath, setLocalPhotoPath] = useState<string>(company.developer_photo_path || '');
  const fileInputRef = useRef<HTMLInputElement>(null);

  useEffect(() => {
    setLocalPhotoPath(company.developer_photo_path || '');
  }, [company.developer_photo_path]);

  useEffect(() => {
    if (!open) return;
    const onKeyDown = (e: KeyboardEvent) => {
      if (e.key === 'Escape') onClose();
    };
    window.addEventListener('keydown', onKeyDown);
    return () => window.removeEventListener('keydown', onKeyDown);
  }, [open, onClose]);

  if (!open || typeof document === 'undefined') return null;

  const customPhotoUrl = getMediaUrl(localPhotoPath);
  const displayPhoto = customPhotoUrl || DEFAULT_DEVELOPER_PHOTO;

  const handlePhotoUpload = async (e: React.ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    e.target.value = '';
    if (!file || !isOwner) return;

    setUploadingPhoto(true);
    triggerHaptic('light');
    try {
      const oldPath = localPhotoPath;
      const newPath = await uploadDeveloperPhoto(file);
      const { error } = await supabase
        .from('settings')
        .update({
          company: {
            ...company,
            developer_photo_path: newPath,
          },
        })
        .eq('id', 1);
      if (error) throw error;

      setLocalPhotoPath(newPath);
      if (oldPath && oldPath !== newPath) {
        await removeMediaPath(oldPath);
      }
      await qc.invalidateQueries({ queryKey: ['settings'] });
      triggerHaptic('success');
      showToast(isBn ? 'ছবি আপডেট হয়েছে' : 'Photo updated');
    } catch (err) {
      showToast((err as Error).message || (isBn ? 'ছবি আপলোড ব্যর্থ' : 'Photo upload failed'), {
        variant: 'error',
      });
    } finally {
      setUploadingPhoto(false);
    }
  };

  const handleResetPhoto = async () => {
    if (!isOwner || !localPhotoPath) return;
    setUploadingPhoto(true);
    triggerHaptic('light');
    try {
      const oldPath = localPhotoPath;
      const { error } = await supabase
        .from('settings')
        .update({
          company: {
            ...company,
            developer_photo_path: '',
          },
        })
        .eq('id', 1);
      if (error) throw error;

      setLocalPhotoPath('');
      await removeMediaPath(oldPath);
      await qc.invalidateQueries({ queryKey: ['settings'] });
      showToast(isBn ? 'ডিফল্ট ছবি সেট হয়েছে' : 'Default photo restored');
    } catch (err) {
      showToast((err as Error).message || (isBn ? 'ছবি রিসেট ব্যর্থ' : 'Reset failed'), {
        variant: 'error',
      });
    } finally {
      setUploadingPhoto(false);
    }
  };

  const handleCopy = async (e: React.MouseEvent, value: string, labelBn: string, labelEn: string) => {
    e.preventDefault();
    e.stopPropagation();
    const ok = await copyTextNativeOrWeb(value);
    if (ok) {
      triggerHaptic('success');
      showToast(isBn ? `${labelBn} কপি হয়েছে` : `${labelEn} copied`);
    }
  };

  return createPortal(
    <motion.div
      initial={{ opacity: 0 }}
      animate={{ opacity: 1 }}
      transition={{ duration: 0.14, ease: 'easeOut' }}
      className="fixed inset-0 z-[9999] bg-black/50 backdrop-blur-xs flex items-end sm:items-center justify-center p-3 sm:p-4"
      role="dialog"
      aria-modal="true"
      aria-label={isBn ? 'অ্যাপ ও নির্মাতার পরিচিতি' : 'About App & Developer'}
      onClick={onClose}
    >
      <motion.div
        initial={{ opacity: 0, y: 16 }}
        animate={{ opacity: 1, y: 0 }}
        transition={{ duration: 0.17, ease: [0.22, 1, 0.36, 1] }}
        onClick={(e) => e.stopPropagation()}
        className="w-full max-w-sm max-h-[90vh] overflow-y-auto rounded-3xl glass-modal p-5 pb-[max(24px,env(safe-area-inset-bottom))] space-y-4"
      >
        {/* Header */}
        <div className="flex items-start justify-between gap-3">
          <div>
            <h3 className="text-sm font-extrabold text-slate-900 dark:text-slate-100 leading-tight">
              {isBn ? 'অ্যাপ ও নির্মাতার পরিচিতি' : 'About App & Developer'}
            </h3>
            <p className="text-[11px] font-semibold text-slate-500 dark:text-slate-400 tabular-nums mt-0.5">
              {company.name || 'SheVeils'} · v{appVersion}
            </p>
          </div>

          <button
            type="button"
            onClick={onClose}
            aria-label={isBn ? 'বন্ধ করুন' : 'Close'}
            className="w-8 h-8 rounded-full bg-slate-100 dark:bg-slate-800 text-slate-600 dark:text-slate-300 flex items-center justify-center shrink-0 cursor-pointer tactile"
          >
            <X className="w-4 h-4" />
          </button>
        </div>

        {/* Centered Minimal Developer Card */}
        <div className="flex flex-col items-center text-center pt-1 pb-1 space-y-3">
          <div className="relative">
            <div className="w-24 h-24 rounded-full ring-3 ring-[var(--primary)]/30 overflow-hidden bg-slate-950 shadow-lg">
              <img
                src={displayPhoto}
                alt={DEVELOPER_NAME}
                className="w-full h-full object-cover"
              />
              {uploadingPhoto && (
                <div className="absolute inset-0 bg-black/45 flex items-center justify-center rounded-full">
                  <Loader2 className="w-5 h-5 text-white animate-spin" />
                </div>
              )}
            </div>

            {isOwner && (
              <button
                type="button"
                disabled={uploadingPhoto}
                onClick={() => fileInputRef.current?.click()}
                title={isBn ? 'ছবি পরিবর্তন করুন' : 'Change Photo'}
                className="absolute bottom-0 right-0 w-7 h-7 rounded-full bg-[var(--primary)] text-white shadow-md flex items-center justify-center border-2 border-white dark:border-slate-900 cursor-pointer tactile disabled:opacity-60"
              >
                <Camera className="w-3.5 h-3.5" />
              </button>
            )}

            {isOwner && Boolean(localPhotoPath) && (
              <button
                type="button"
                disabled={uploadingPhoto}
                onClick={handleResetPhoto}
                title={isBn ? 'ডিফল্ট ছবি' : 'Restore Default'}
                className="absolute bottom-0 left-0 w-7 h-7 rounded-full bg-slate-800 text-white shadow-md flex items-center justify-center border-2 border-white dark:border-slate-900 cursor-pointer tactile disabled:opacity-60"
              >
                <RotateCcw className="w-3.5 h-3.5" />
              </button>
            )}

            <input
              ref={fileInputRef}
              type="file"
              accept="image/*"
              onChange={handlePhotoUpload}
              className="hidden"
            />
          </div>

          <h4 className="text-lg font-extrabold text-slate-900 dark:text-slate-100 tracking-tight m-0">
            {DEVELOPER_NAME}
          </h4>
        </div>

        {/* Phone & Gmail */}
        <div className="space-y-2">
          <div className="w-full px-3.5 py-2 rounded-2xl bg-slate-50 dark:bg-slate-800/80 border border-slate-200 dark:border-slate-700 flex items-center justify-between gap-2.5">
            <a
              href={`tel:${DEVELOPER_PHONE}`}
              onClick={() => triggerHaptic('light')}
              className="flex-1 min-w-0 flex items-center gap-2.5 py-0.5 text-xs font-bold text-slate-800 dark:text-slate-100 no-underline tactile"
            >
              <span className="w-8 h-8 rounded-xl bg-emerald-500/12 text-emerald-600 dark:text-emerald-400 flex items-center justify-center shrink-0">
                <Phone className="w-4 h-4" />
              </span>
              <span className="tabular-nums truncate">{DEVELOPER_PHONE}</span>
            </a>
            <button
              type="button"
              onClick={(e) => handleCopy(e, DEVELOPER_PHONE, 'নম্বর', 'Phone')}
              aria-label={isBn ? 'নম্বর কপি' : 'Copy phone'}
              className="w-8 h-8 rounded-xl bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-700 text-slate-500 dark:text-slate-300 flex items-center justify-center shrink-0 cursor-pointer tactile"
            >
              <Copy className="w-3.5 h-3.5" />
            </button>
          </div>

          <div className="w-full px-3.5 py-2 rounded-2xl bg-slate-50 dark:bg-slate-800/80 border border-slate-200 dark:border-slate-700 flex items-center justify-between gap-2.5">
            <a
              href={`mailto:${DEVELOPER_EMAIL}`}
              onClick={() => triggerHaptic('light')}
              className="flex-1 min-w-0 flex items-center gap-2.5 py-0.5 text-xs font-bold text-slate-800 dark:text-slate-100 no-underline tactile"
            >
              <span className="w-8 h-8 rounded-xl bg-blue-500/12 text-blue-600 dark:text-blue-400 flex items-center justify-center shrink-0">
                <Mail className="w-4 h-4" />
              </span>
              <span className="truncate">{DEVELOPER_EMAIL}</span>
            </a>
            <button
              type="button"
              onClick={(e) => handleCopy(e, DEVELOPER_EMAIL, 'জিমেইল', 'Email')}
              aria-label={isBn ? 'জিমেইল কপি' : 'Copy email'}
              className="w-8 h-8 rounded-xl bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-700 text-slate-500 dark:text-slate-300 flex items-center justify-center shrink-0 cursor-pointer tactile"
            >
              <Copy className="w-3.5 h-3.5" />
            </button>
          </div>
        </div>

        {/* Close Button */}
        <button
          type="button"
          onClick={onClose}
          className="w-full py-2.5 rounded-2xl bg-slate-100 dark:bg-slate-800 hover:bg-slate-200 dark:hover:bg-slate-700 text-slate-800 dark:text-slate-100 text-xs font-bold cursor-pointer tactile"
        >
          {isBn ? 'বন্ধ করুন' : 'Close'}
        </button>
      </motion.div>
    </motion.div>,
    document.body,
  );
};
