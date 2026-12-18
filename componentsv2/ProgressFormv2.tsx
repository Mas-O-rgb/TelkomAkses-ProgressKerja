// Menandai file ini sebagai Client Component di Next.js App Router
'use client';

// Mengimpor hook React untuk state, efek samping, dan referensi mutable
import React, { useEffect, useRef, useState } from 'react';
// Mengimpor ikon UI dari lucide-react
import { Loader2, Plus, X } from 'lucide-react';
// Mengimpor tipe Task dari komponen tabel progress
import type { Task } from '@/components/ProgressTable';
// Mengimpor daftar PIC bawaan sebagai fallback pilihan PIC
import { DAFTAR_PIC } from '@/utils/helpers';
// Mengimpor helper kompresi & upload file evidence ke Google Drive via Apps Script
import { uploadEvidenceViaAppsScript } from '@/lib/uploadEvidenceAppsScript';

// ==================== TIPE DATA & KONSTANTA ====================

// Mendefinisikan struktur data input pada form tambah/edit target
export interface TargetFormData {
  // Kategori target
  kategori: string;
  // Nama atau rincian target
  namaTarget: string;
  // Tanggal mulai target (YYYY-MM-DD)
  waktuMulai: string;
  // Tanggal tenggat waktu / due date target (YYYY-MM-DD)
  tenggatWaktu: string;
  // Persentase progres target (0 - 100)
  progress: number;
  // Nama PIC yang bertanggung jawab
  pic: string;
  // Catatan atau keterangan tambahan (opsional)
  keterangan: string;
  // File dokumen baru (File) atau URL Google Drive yang sudah ada (string / null)
  dokumen: File | string | null;
}

// Mendefinisikan props komponen ProgressForm
interface ProgressFormProps {
  // Nilai input formulir saat ini
  formData: TargetFormData;
  // Setter untuk memperbarui nilai input formulir
  setFormData: React.Dispatch<React.SetStateAction<TargetFormData>>;
  // Data target yang sedang diedit (null jika sedang menambah target baru)
  currentTask: Task | null;
  // Handler submit formulir ke induk/database setelah dokumen diproses
  onSubmit: (e: React.FormEvent, resolvedDokumen?: string | null) => void | Promise<void>;
  // Handler mereset formulir kembali ke nilai awal
  onReset: () => void;
  // Status proses penyimpanan data dari induk (menonaktifkan tombol saat submit)
  loading: boolean;
  // Penanda apakah pengguna memiliki hak akses admin
  isAdmin?: boolean;
  // Daftar nama PIC dinamis dari database (opsional)
  picOptions?: string[];
  // Kontrol status buka/tutup modal dari komponen induk
  isOpen?: boolean;
  // Setter status buka/tutup modal dari komponen induk
  setIsOpen?: React.Dispatch<React.SetStateAction<boolean>>;
  // Mengatur apakah tombol pemicu modal di luar komponen ditampilkan
  showHeaderBar?: boolean;
}

// Daftar opsi persentase progres yang dapat dipilih pada dropdown
const PROGRESS_OPTIONS = [0, 10, 20, 30, 40, 50, 60, 70, 80, 90, 100];

// Kelas styling seragam untuk input teks, tanggal, dan select pada form
const FIELD_INPUT_CLASS =
  'w-full px-3 py-2 bg-white border border-slate-300 rounded-lg text-xs focus:outline-none focus:ring-2 focus:ring-[#ED1E28]/30 focus:border-[#ED1E28]';

// ==================== KOMPONEN FORM ====================

/**
 * Komponen modal formulir tambah dan edit target khusus admin,
 * mendukung kontrol buka/tutup dari luar maupun internal serta unggah evidence ke Google Drive.
 */
export default function ProgressForm({
  formData,
  setFormData,
  currentTask,
  onSubmit,
  onReset,
  loading,
  isAdmin = true,
  picOptions,
  isOpen: externalIsOpen,
  setIsOpen: externalSetIsOpen,
  showHeaderBar = false,
}: ProgressFormProps) {
  // --- STATE & VARIABEL TURUNAN ---

  // State internal buka/tutup modal jika tidak dikontrol penuh dari luar
  const [internalIsOpen, setInternalIsOpen] = useState(false);
  // Menandakan proses unggah file evidence ke Google Drive sedang berjalan
  const [uploadingEvidence, setUploadingEvidence] = useState(false);
  // Menyimpan pesan error jika unggah file ke Google Drive gagal
  const [uploadError, setUploadError] = useState('');
  // Ref untuk melacak apakah proses submit baru saja selesai
  const wasSubmittingRef = useRef(false);

  // Menggabungkan status loading dari proses upload Drive maupun proses simpan data induk
  const isBusy = loading || uploadingEvidence;

  // Menentukan status modal aktif (prioritas state dari parent jika tersedia)
  const isModalOpen = externalIsOpen !== undefined ? externalIsOpen : internalIsOpen;
  // Menentukan setter modal aktif (prioritas setter dari parent jika tersedia)
  const setModalOpen = externalSetIsOpen ?? setInternalIsOpen;

  // Menggunakan daftar PIC dari database jika tersedia, atau fallback ke DAFTAR_PIC
  const daftarPicTersedia =
    picOptions && picOptions.length > 0 ? picOptions : DAFTAR_PIC;

  // Menentukan label tombol submit sesuai status upload/loading dan mode tambah/edit
  const submitButtonLabel = uploadingEvidence
    ? 'Mengunggah ke Drive...'
    : loading
      ? 'Menyimpan Data...'
      : currentTask
        ? 'Update Target'
        : 'Tambah Target';

  // --- EFEK SAMPING ---

  // Membuka modal secara otomatis saat target dipilih untuk diedit
  useEffect(() => {
    if (currentTask) {
      setModalOpen(true);
    }
  }, [currentTask, setModalOpen]);

  // Menutup modal secara otomatis setelah submit selesai dan form berhasil direset
  useEffect(() => {
    if (loading) {
      wasSubmittingRef.current = true;
      return;
    }

    if (wasSubmittingRef.current) {
      wasSubmittingRef.current = false;
      if (!formData.namaTarget) {
        setModalOpen(false);
      }
    }
  }, [loading, formData.namaTarget, setModalOpen]);

  // --- GUARD & HANDLER ---

  // Menyembunyikan seluruh komponen jika bukan tampilan admin
  if (!isAdmin) return null;

  // Menutup modal dan mereset nilai form selama tidak sedang proses simpan/upload
  const handleCloseModal = () => {
    if (isBusy) return;
    setUploadError('');
    setModalOpen(false);
    onReset();
  };

  // Mengunggah file evidence ke Google Drive terlebih dahulu (jika user memilih File baru),
  // lalu meneruskan URL Google Drive ke formData dan handler onSubmit milik induk
  const handleFormSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    if (isBusy) return;

    setUploadError('');

    let resolvedDokumen: string | null =
      typeof formData.dokumen === 'string' ? formData.dokumen : null;

    // Jika pengguna memilih file baru pada input dokumen, upload ke Google Drive via Apps Script
    if (formData.dokumen instanceof File) {
      setUploadingEvidence(true);
      try {
        // Mengirim file beserta nama PIC ke Google Apps Script agar masuk ke subfolder PIC
        const driveUrl = await uploadEvidenceViaAppsScript(
          formData.dokumen,
          undefined,
          formData.pic
        );

        resolvedDokumen = driveUrl;

        // Memperbarui formData.dokumen menjadi string URL Drive agar konsisten di state form
        setFormData((prev) => ({
          ...prev,
          dokumen: driveUrl,
        }));
      } catch (err: unknown) {
        const message =
          err instanceof Error
            ? err.message
            : 'Gagal mengunggah dokumen evidence ke Google Drive.';
        setUploadError(message);
        setUploadingEvidence(false);
        return;
      }
      setUploadingEvidence(false);
    }

    // Meneruskan submit ke handler induk (sertakan resolvedDokumen agar langsung bisa dipakai)
    await onSubmit(e, resolvedDokumen);
  };

  // --- RENDER UTAMA ---

  return (
    <>
      {/* Tombol pemicu modal opsional jika showHeaderBar diaktifkan */}
      {showHeaderBar && (
        <div className="flex items-center justify-end">
          <button
            type="button"
            onClick={() => setModalOpen(true)}
            className="inline-flex items-center gap-1.5 px-4 py-2 bg-[#ED1E28] hover:bg-[#d41922] text-white rounded-lg text-xs font-bold cursor-pointer transition-all shadow-xs"
          >
            <Plus size={14} />
            <span>Tambah Target</span>
          </button>
        </div>
      )}

      {/* Modal pop-up formulir tambah atau edit target */}
      {isModalOpen && (
        <div
          onClick={handleCloseModal}
          className="fixed inset-0 z-50 flex items-center justify-center bg-black/45 backdrop-blur-xs p-4"
        >
          {/* Kontainer kartu modal (mencegah klik di dalam menutup backdrop) */}
          <div
            onClick={(e) => e.stopPropagation()}
            className="bg-white p-6 rounded-xl shadow-2xl border border-slate-200 w-full max-w-5xl overflow-hidden animate-in fade-in zoom-in-95 duration-150 flex flex-col max-h-[90vh]"
          >
            {/* Header modal dengan judul mode dan tombol tutup */}
            <div className="flex items-center justify-between pb-3 mb-4 border-b border-slate-100 shrink-0">
              <h2 className="text-xs font-bold text-slate-700 uppercase tracking-wider">
                {currentTask ? 'Edit Target' : 'Tambah Target Baru'}
              </h2>
              <button
                type="button"
                onClick={handleCloseModal}
                disabled={isBusy}
                aria-label="Tutup form"
                className="p-1 text-slate-400 hover:text-slate-700 hover:bg-slate-100 rounded-lg cursor-pointer disabled:opacity-50"
              >
                <X size={16} />
              </button>
            </div>

            {/* Formulir utama input data target */}
            <form onSubmit={handleFormSubmit} className="space-y-4 overflow-y-auto pr-1">
              {/* Baris 1: Kategori, Rincian Target, Waktu Mulai, dan Due Date */}
              <div className="grid grid-cols-1 sm:grid-cols-4 lg:grid-cols-2 gap-4">
                {/* Input kategori target */}
                <div>
                  <label className="block text-xs font-bold text-slate-600 uppercase mb-1">
                    Kategori <span className="text-[#ED1E28]">*</span>
                  </label>
                  <input
                    type="text"
                    placeholder="Contoh: QMS, HSE..."
                    value={formData.kategori}
                    onChange={(e) => setFormData({ ...formData, kategori: e.target.value })}
                    className={FIELD_INPUT_CLASS}
                  />
                </div>

                {/* Input rincian/nama target */}
                <div>
                  <label className="block text-xs font-bold text-slate-600 uppercase mb-1">
                    Rincian Target <span className="text-[#ED1E28]">*</span>
                  </label>
                  <input
                    type="text"
                    placeholder="Ketik rincian target..."
                    value={formData.namaTarget}
                    onChange={(e) => setFormData({ ...formData, namaTarget: e.target.value })}
                    className={FIELD_INPUT_CLASS}
                  />
                </div>

                {/* Input tanggal mulai target */}
                <div>
                  <label className="block text-xs font-bold text-slate-600 uppercase mb-1">
                    Waktu Mulai <span className="text-[#ED1E28]">*</span>
                  </label>
                  <input
                    type="date"
                    value={formData.waktuMulai}
                    onChange={(e) => setFormData({ ...formData, waktuMulai: e.target.value })}
                    className={FIELD_INPUT_CLASS}
                  />
                </div>

                {/* Input tanggal tenggat waktu / due date */}
                <div>
                  <label className="block text-xs font-bold text-slate-600 uppercase mb-1">
                    Due Date <span className="text-[#ED1E28]">*</span>
                  </label>
                  <input
                    type="date"
                    value={formData.tenggatWaktu}
                    onChange={(e) => setFormData({ ...formData, tenggatWaktu: e.target.value })}
                    className={FIELD_INPUT_CLASS}
                  />
                </div>
              </div>

              {/* Baris 2: Progress, PIC, Keterangan, dan Unggah Dokumen */}
              <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-4 items-start">
                {/* Dropdown persentase progres */}
                <div>
                  <label className="block text-xs font-bold text-slate-600 uppercase mb-1">
                    Progress (%)
                  </label>
                  <select
                    value={formData.progress}
                    onChange={(e) =>
                      setFormData({ ...formData, progress: Number(e.target.value) })
                    }
                    className={FIELD_INPUT_CLASS}
                  >
                    {PROGRESS_OPTIONS.map((progressValue) => (
                      <option key={progressValue} value={progressValue}>
                        {progressValue}%
                      </option>
                    ))}
                  </select>
                </div>

                {/* Dropdown pemilihan PIC */}
                <div>
                  <label className="block text-xs font-bold text-slate-600 uppercase mb-1">
                    PIC
                  </label>
                  <select
                    name="pic"
                    value={formData.pic}
                    onChange={(e) => setFormData((prev) => ({ ...prev, pic: e.target.value }))}
                    className="w-full px-3 py-2 text-sm border border-slate-300 rounded-lg focus:outline-none focus:ring-2 focus:ring-red-500/20 focus:border-red-500 bg-white"
                  >
                    <option value=""> </option>
                    {(picOptions && picOptions.length > 0 ? picOptions : DAFTAR_PIC).map((picName) => (
                      <option key={picName} value={picName}>
                        {picName}
                      </option>
                    ))}
                  </select>
                </div>

                {/* Input catatan/keterangan tambahan (mengembang saat fokus) */}
                <div>
                  <label className="block text-xs font-bold text-slate-600 uppercase mb-1">
                    Keterangan / Catatan{' '}
                    <span className="text-[10px] text-slate-400 font-normal ml-0.5 align-baseline">
                      (Opsional)
                    </span>
                  </label>
                  <textarea
                    rows={1}
                    placeholder="Catatan tambahan..."
                    value={formData.keterangan || ''}
                    onChange={(e) => setFormData({ ...formData, keterangan: e.target.value })}
                    className={`${FIELD_INPUT_CLASS} transition-all duration-200 focus:h-20 resize-none`}
                  />
                </div>

                {/* Input unggah file dokumen evidence ke Google Drive */}
                <div>
                  <label className="block text-xs font-bold text-slate-600 uppercase mb-1">
                    Dokumen{' '}
                    <span className="text-[10px] text-slate-400 font-normal ml-0.5 align-baseline">
                      (Opsional)
                    </span>
                  </label>
                  <input
                    type="file"
                    onChange={(e) => {
                      setUploadError('');
                      setFormData({ ...formData, dokumen: e.target.files?.[0] || null });
                    }}
                    className="w-full px-2 py-1.5 bg-white border border-slate-300 rounded-lg text-xs text-slate-600 file:mr-2 file:py-1 file:px-2 file:rounded-md file:border-0 file:text-xs file:font-semibold file:bg-[#ED1E28] file:text-white hover:file:bg-[#d41922] cursor-pointer"
                  />
                  {/* Menampilkan tautan Google Drive jika dokumen sudah berupa URL */}
                  {typeof formData.dokumen === 'string' && formData.dokumen && (
                    <a
                      href={formData.dokumen}
                      target="_blank"
                      rel="noopener noreferrer"
                      className="inline-block mt-1 text-[11px] font-medium text-[#ED1E28] hover:underline truncate max-w-full"
                    >
                      Lihat dokumen di Google Drive
                    </a>
                  )}
                </div>
              </div>

              {/* Menampilkan pesan error jika upload ke Google Drive gagal */}
              {uploadError && (
                <p className="text-xs font-medium text-[#ED1E28]">{uploadError}</p>
              )}

              {/* Footer formulir: tombol batal dan tombol simpan/update */}
              <div className="flex justify-end gap-2 pt-2 border-t border-slate-100">
                <button
                  type="button"
                  onClick={handleCloseModal}
                  disabled={isBusy}
                  className="px-4 py-2 bg-slate-200 hover:bg-slate-300 text-slate-700 rounded-lg text-xs font-bold cursor-pointer transition-all disabled:opacity-50"
                >
                  Batal
                </button>
                <button
                  type="submit"
                  onMouseDown={(e) => e.preventDefault()}
                  disabled={isBusy}
                  className="inline-flex items-center gap-2 px-4 py-2 bg-[#ED1E28] hover:bg-[#d41922] disabled:bg-slate-400 text-white rounded-lg text-xs font-bold cursor-pointer disabled:cursor-not-allowed transition-all shadow-sm"
                >
                  {isBusy && <Loader2 size={14} className="animate-spin" />}
                  {submitButtonLabel}
                </button>
              </div>
            </form>
          </div>
        </div>
      )}
    </>
  );
}