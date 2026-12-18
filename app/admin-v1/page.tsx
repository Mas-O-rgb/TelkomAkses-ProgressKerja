// Menandai file ini sebagai Client Component di Next.js App Router
'use client';

// Mengimpor hook React dan Suspense untuk state, efek samping, callback, serta fallback render
import React, { Suspense, useCallback, useEffect, useState } from 'react';
// Mengimpor hook navigasi halaman di Next.js App Router
import { useRouter } from 'next/navigation';
// Mengimpor komponen footer halaman
import Footer from '@/components/Footer';
// Mengimpor komponen header halaman
import Header from '@/components/Header';
// Mengimpor komponen grafik monitoring progress
import ProgressCharts from '@/components/ProgressCharts';
// Mengimpor komponen form input target beserta tipe data form-nya
import ProgressForm, { TargetFormData } from '@/componentsv1/ProgressFormv1';
// Mengimpor komponen tabel progress beserta tipe data Task
import ProgressTable, { Task } from '@/componentsv1/ProgressTablev1';
// Mengimpor instance client Supabase untuk akses database dan storage
import { supabase } from '@/lib/supabaseClient';
// Mengimpor daftar PIC, helper status/tanggal, serta helper peta warna kategori terpusat
import {
  DAFTAR_PIC,
  buildCategoryColorMapFromTasks,
  calculateTaskStatus,
  getCategoryTheme,
  getTodayJakarta,
  resolveCompletedAt,
} from '@/utils/helpers';

// ==================== TIPE DATA & KONSTANTA ====================

// Struktur data baris profil dari tabel `profiles` di Supabase
interface ProfileRow {
  // ID unik akun
  id: string;
  // Peran akun ('admin' atau 'pic')
  role: string;
  // Nama PIC yang tampil di dropdown dan grafik
  nama_user: string | null;
}

// Struktur data baris target dari tabel `progress_targets` di Supabase
interface ProgressTargetRow {
  // ID unik target
  id: number;
  // Nama kategori target
  kategori: string;
  // Judul atau rincian target
  nama_target: string;
  // Tanggal mulai target (YYYY-MM-DD)
  waktu_mulai: string;
  // Tanggal jatuh tempo target (YYYY-MM-DD)
  tenggat_waktu: string;
  // Persentase progres target (0 - 110 untuk kategori metric)
  progress: number;
  // Nama PIC yang bertanggung jawab
  pic: string;
  // Riwayat keterangan atau catatan target
  keterangan: string | null;
  // Riwayat URL dokumen terunggah
  dokumen: string | null;
  // Tanggal penyelesaian saat progres menyentuh 100% (YYYY-MM-DD)
  completed_at?: string | null;
  // Nilai target kuantitas
  target?: number | null;
  // Nilai realisasi/aktual kuantitas
  aktual?: number | null;
}

// Tipe form yang diperluas dengan field opsional target & aktual untuk rumus Metric V1
type MetricFormData = TargetFormData & {
  target?: number | string | null;
  aktual?: number | string | null;
};

// Tipe Task yang diperluas dengan field opsional target & aktual untuk rumus Metric V1
type MetricTask = Task & {
  target?: number | string | null;
  aktual?: number | string | null;
};

interface MetricProgressInput {
  kategori?: string | null;
  target?: number | string | null;
  aktual?: number | string | null;
  tenggatWaktu?: string | null;
  completedAt?: string | null;
  fallbackProgress?: number;
}

// Batas skor maksimal (cap) untuk penilaian berbasis kuantitas (Metric)
const METRIC_MAX_CAP = 110;
// Penalti poin jika target kuantitas tercapai tetapi penyelesaian melewati Due Date
const METRIC_LATE_PENALTY = 10;

// Nama pengunggah bawaan untuk aksi pembaruan dari sisi admin
const ADMIN_UPLOADER_NAME = 'Hendra Hadiyatna Djatnika';
// Nama bucket penyimpanan file di Supabase Storage
const STORAGE_BUCKET_NAME = 'dokumen-progress';
// Nama tabel utama data target di database Supabase
const TARGET_TABLE_NAME = 'progress_targets';
// Nama tabel profil akun/PIC di database Supabase
const PROFILES_TABLE_NAME = 'profiles';

// Nilai awal state form tambah/edit target (PIC opsional / kosong secara default)
const INITIAL_FORM_STATE: MetricFormData = {
  kategori: '',
  namaTarget: '',
  waktuMulai: '',
  tenggatWaktu: '',
  progress: 0,
  pic: '',
  keterangan: '',
  dokumen: null,
  target: '',
  aktual: '',
};

// ==================== HELPER MURNI ====================

// Mengonversi input angka menjadi number valid atau null jika kosong/tidak valid
const toNullableNumber = (val: number | string | null | undefined): number | null => {
  if (val === undefined || val === null || String(val).trim() === '') {
    return null;
  }
  const num = Number(val);
  return Number.isFinite(num) ? num : null;
};

const isMetricCategory = (kategori?: string | null): boolean => {
  return (kategori || '').trim().toLowerCase() === 'metric';
};

const shouldUseMetricFormula = (
  kategori?: string | null,
  target?: number | string | null,
  aktual?: number | string | null
): boolean => {
  const targetNum = toNullableNumber(target);
  const aktualNum = toNullableNumber(aktual);
  const hasValidNumbers =
    targetNum !== null && targetNum > 0 && aktualNum !== null && aktualNum >= 0;
  return isMetricCategory(kategori) || hasValidNumbers;
};

/**
 * Menghitung skor progres (%) otomatis untuk Target & Aktual:
 * - Proporsional: (Aktual / Target) * 100% jika di bawah target
 * - Di atas 100% hingga cap 110% jika melebihi target
 * - Penalti keterlambatan jika tercapai namun melewati Due Date
 */
const calculateMetricProgress = ({
  kategori,
  target,
  aktual,
  tenggatWaktu,
  completedAt,
  fallbackProgress = 0,
}: MetricProgressInput): number => {
  if (!shouldUseMetricFormula(kategori, target, aktual)) {
    return Math.max(0, Number(fallbackProgress) || 0);
  }

  const targetNum = toNullableNumber(target);
  const aktualNum = toNullableNumber(aktual);

  if (targetNum === null || targetNum <= 0 || aktualNum === null || aktualNum < 0) {
    return 0;
  }

  // Skor dasar berbasis rasio pencapaian kuantitas
  let score = (aktualNum / targetNum) * 100;

  // Terapkan batas atas (cap) 110%
  if (score > METRIC_MAX_CAP) {
    score = METRIC_MAX_CAP;
  }

  // Cek apakah melewati Due Date (menggunakan tanggal selesai jika ada, atau tanggal hari ini)
  const todayStr = getTodayJakarta();
  const effectiveFinishDate = completedAt || todayStr;
  const isLate = Boolean(
    tenggatWaktu && effectiveFinishDate && effectiveFinishDate > tenggatWaktu
  );

  // Jika target tercapai (aktual >= target) namun melewati Due Date, kurangi skor sesuai penalti
  if (aktualNum >= targetNum && isLate) {
    score = Math.max(0, score - METRIC_LATE_PENALTY);
  }

  const boundedScore = Math.min(METRIC_MAX_CAP, Math.max(0, score));
    return Math.round((boundedScore + Number.EPSILON) * 100) / 100;
};

// Mengonversi baris data Supabase (snake_case) menjadi objek Task (camelCase)
const mapRowToTask = (row: ProgressTargetRow): MetricTask => ({
  id: row.id,
  kategori: row.kategori,
  namaTarget: row.nama_target,
  waktuMulai: row.waktu_mulai,
  tenggatWaktu: row.tenggat_waktu,
  progress: row.progress,
  pic: row.pic,
  keterangan: row.keterangan || '',
  dokumen: row.dokumen || 'Upluad File',
  completedAt: row.completed_at || null,
  target: row.target ?? null,
  aktual: row.aktual ?? null,
});

// Menentukan ucapan sapaan berdasarkan jam lokal saat ini
const getTimeGreeting = (hour: number): string => {
  if (hour >= 4 && hour < 11) return 'Selamat Pagi';
  if (hour >= 11 && hour < 15) return 'Selamat Siang';
  if (hour >= 15 && hour < 18) return 'Selamat Sore';
  return 'Selamat Malam';
};

// Memformat tanggal dan jam saat ini sesuai lokal Indonesia (id-ID)
const formatTimestamp = (): string => {
  const now = new Date();
  return `${now.toLocaleDateString('id-ID')} ${now.toLocaleTimeString('id-ID', {
    hour: '2-digit',
    minute: '2-digit',
  })}`;
};

// Menambahkan entri dokumen baru di bagian paling depan riwayat dokumen dengan pemisah '│'
const appendDocumentHistory = (
  existingDokumen: string | null | undefined,
  newPublicUrl: string,
  uploaderName: string
): string => {
  const newEntry = `[${formatTimestamp()}] ${uploaderName}::${newPublicUrl}`;
  const previousDocs =
    existingDokumen && existingDokumen !== '-' && existingDokumen !== 'Upluad File'
      ? existingDokumen
      : '';

  return previousDocs ? `${newEntry}│${previousDocs}` : newEntry;
};

// ==================== KOMPONEN KONTEN ADMIN V1 ====================

// Komponen utama konten dashboard admin v1 untuk menguji rumus otomatis Target & Aktual
function AdminDashboardContent() {
  // Instance router Next.js untuk navigasi atau redirect
  const router = useRouter();

  // State daftar seluruh target yang ditampilkan di grafik dan tabel
  const [tasks, setTasks] = useState<MetricTask[]>([]);
  // State buka/tutup modal pop-up tambah/edit target
  const [isAddModalOpen, setIsAddModalOpen] = useState(false);
  // State target yang sedang dipilih untuk diedit (null jika mode tambah baru)
  const [currentTask, setCurrentTask] = useState<MetricTask | null>(null);
  // State filter kategori aktif pada tabel ('ALL' untuk semua kategori)
  const [filterKategori, setFilterKategori] = useState('ALL');
  // State kata kunci pencarian pada tabel
  const [searchTerm, setSearchTerm] = useState('');
  // State indikator loading saat memuat data awal
  const [loading, setLoading] = useState(true);
  // State indikator proses submit/update agar tombol tidak ditekan ganda
  const [isSubmitting, setIsSubmitting] = useState(false);
  // State nilai input pada form tambah/edit target
  const [formData, setFormData] = useState<MetricFormData>(INITIAL_FORM_STATE);
  // State nama admin yang sedang login
  const [adminName, setAdminName] = useState('Administrator');
  // State teks sapaan waktu dinamis sesuai jam
  const [greeting, setGreeting] = useState('Selamat Datang');
  // State daftar nama PIC dinamis yang diambil dari tabel profiles
  const [picOptions, setPicOptions] = useState<string[]>([]);

  // --- FUNGSI PENGAMBILAN & SINKRONISASI DATA ---

  // Mengambil seluruh data target dari Supabase (silent=true agar tidak memunculkan spinner loading)
  const fetchTasks = useCallback(async (silent = false) => {
    if (!silent) {
      setLoading(true);
    }

    const { data } = await supabase
      .from(TARGET_TABLE_NAME)
      .select('*')
      .order('id', { ascending: false });

    if (data) {
      setTasks((data as ProgressTargetRow[]).map(mapRowToTask));
    }

    if (!silent) {
      setLoading(false);
    }
  }, []);

  // Mengambil daftar nama PIC unik dari tabel profiles agar PIC baru otomatis tersedia di form
  const fetchPicOptions = useCallback(async () => {
    const { data, error } = await supabase
      .from(PROFILES_TABLE_NAME)
      .select('id, role, nama_user')
      .eq('role', 'pic')
      .order('nama_user', { ascending: true });

    if (error) {
      console.error('Gagal mengambil daftar PIC:', error.message);
      return;
    }

    const names = Array.from(
      new Set(
        ((data as ProfileRow[] | null) || [])
          .map((item) => item.nama_user?.trim() || '')
          .filter((name) => name.length > 0)
      )
    );

    setPicOptions(names);
  }, []);

  // Mengembalikan form ke kondisi awal dengan PIC kosong secara default
  const resetForm = useCallback(() => {
    setCurrentTask(null);
    setFormData({
      ...INITIAL_FORM_STATE,
      pic: '',
    });
  }, []);

  // --- EFEK SAMPING (SESSION, SAPAAN WAKTU, OTOMATISASI METRIC & REALTIME) ---

  // Memuat nama admin dari sessionStorage dan memperbarui sapaan waktu tiap 1 menit
  useEffect(() => {
    const storedName = sessionStorage.getItem('userName');
    if (storedName) {
      setAdminName(storedName);
    }

    const syncGreeting = () => {
      setGreeting(getTimeGreeting(new Date().getHours()));
    };

    syncGreeting();
    const interval = setInterval(syncGreeting, 60000);

    return () => clearInterval(interval);
  }, []);

  // Menghitung progress otomatis saat nilai Target/Aktual/Due Date berubah
  useEffect(() => {
    if (!shouldUseMetricFormula(formData.kategori, formData.target, formData.aktual)) return;

    const autoProgress = calculateMetricProgress({
      kategori: formData.kategori,
      target: formData.target,
      aktual: formData.aktual,
      tenggatWaktu: formData.tenggatWaktu,
      completedAt: currentTask?.completedAt,
      fallbackProgress: 0,
    });

    setFormData((prev) =>
      prev.progress === autoProgress ? prev : { ...prev, progress: autoProgress }
    );
  }, [
    formData.kategori,
    formData.target,
    formData.aktual,
    formData.tenggatWaktu,
    currentTask?.completedAt,
  ]);

  // Memeriksa hak akses admin, memuat data awal, dan berlangganan perubahan Realtime Supabase
  useEffect(() => {
    const role = sessionStorage.getItem('userRole');
    if (role !== 'admin') {
      router.push('/');
      return;
    }

    fetchTasks();
    fetchPicOptions();

    const channel = supabase
      .channel('admin-v1-dashboard-realtime')
      .on(
        'postgres_changes',
        { event: '*', schema: 'public', table: TARGET_TABLE_NAME },
        (payload) => {
          const eventType = payload.eventType;

          if (eventType === 'INSERT') {
            const insertedTask = mapRowToTask(payload.new as ProgressTargetRow);
            setTasks((prev) => [insertedTask, ...prev]);
          } else if (eventType === 'UPDATE') {
            const updatedRow = payload.new as ProgressTargetRow;
            setTasks((prev) =>
              prev.map((task) =>
                task.id === updatedRow.id
                  ? {
                      ...task,
                      kategori: updatedRow.kategori,
                      namaTarget: updatedRow.nama_target,
                      waktuMulai: updatedRow.waktu_mulai,
                      tenggatWaktu: updatedRow.tenggat_waktu,
                      progress: updatedRow.progress,
                      pic: updatedRow.pic,
                      keterangan: updatedRow.keterangan || '',
                      dokumen: updatedRow.dokumen || task.dokumen,
                      completedAt: updatedRow.completed_at ?? null,
                      target: updatedRow.target ?? null,
                      aktual: updatedRow.aktual ?? null,
                    }
                  : task
              )
            );
          } else if (eventType === 'DELETE') {
            const deletedId = (payload.old as { id: number }).id;
            setTasks((prev) => prev.filter((task) => task.id !== deletedId));
          }
        }
      )
      .subscribe();

    return () => {
      supabase.removeChannel(channel);
    };
  }, [router, fetchTasks, fetchPicOptions]);

  // --- HANDLER AKSI CRUD & SESI ---

  // Mengunggah file ke Supabase Storage lalu mengembalikan URL publiknya
  const uploadDocumentToStorage = async (file: File, prefix?: string): Promise<string | null> => {
    const fileExt = file.name.split('.').pop();
    const uniqueToken = `${Date.now()}_${Math.random().toString(36).substring(2)}`;
    const fileName = prefix ? `${prefix}_${uniqueToken}.${fileExt}` : `${uniqueToken}.${fileExt}`;

    const { error: uploadError } = await supabase.storage
      .from(STORAGE_BUCKET_NAME)
      .upload(fileName, file);

    if (uploadError) {
      console.error('Gagal mengunggah file:', uploadError);
      alert('Gagal mengunggah dokumen ke server.');
      return null;
    }

    const { data: publicUrlData } = supabase.storage
      .from(STORAGE_BUCKET_NAME)
      .getPublicUrl(fileName);

    return publicUrlData.publicUrl;
  };

  // Menangani submit form tambah target baru atau simpan perubahan target yang diedit
  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();

    if (!formData.namaTarget || !formData.waktuMulai || !formData.tenggatWaktu) {
      alert('Mohon isi Nama Target, Waktu Mulai, dan Due Date!');
      return;
    }

    setIsSubmitting(true);

    try {
      let dokumenUrl = typeof currentTask?.dokumen === 'string' ? currentTask.dokumen : null;

      if (formData.dokumen && typeof formData.dokumen !== 'string') {
        const uploadedUrl = await uploadDocumentToStorage(formData.dokumen);
        if (!uploadedUrl) return;
        dokumenUrl = uploadedUrl;
      }

      const targetNum = toNullableNumber(formData.target);
      const aktualNum = toNullableNumber(formData.aktual);

      const effectiveProgress = shouldUseMetricFormula(
        formData.kategori,
        targetNum,
        aktualNum
      )
        ? calculateMetricProgress({
            kategori: formData.kategori,
            target: targetNum,
            aktual: aktualNum,
            tenggatWaktu: formData.tenggatWaktu,
            completedAt: currentTask?.completedAt,
            fallbackProgress: formData.progress,
          })
        : formData.progress;

      const nextCompletedAt = resolveCompletedAt(effectiveProgress, currentTask?.completedAt);

      const payload = {
        kategori: formData.kategori,
        nama_target: formData.namaTarget,
        waktu_mulai: formData.waktuMulai,
        tenggat_waktu: formData.tenggatWaktu,
        target: targetNum,
        aktual: aktualNum,
        progress: effectiveProgress,
        completed_at: nextCompletedAt,
        status: calculateTaskStatus(formData.tenggatWaktu, effectiveProgress, nextCompletedAt),
        pic: formData.pic,
        keterangan: formData.keterangan,
        dokumen: dokumenUrl,
      };

      const { error } = currentTask
        ? await supabase.from(TARGET_TABLE_NAME).update(payload).eq('id', currentTask.id)
        : await supabase.from(TARGET_TABLE_NAME).insert([payload]);

      if (error) {
        console.error(currentTask ? 'Gagal update data:' : 'Gagal tambah data:', error);
        alert('Gagal menyimpan data: ' + error.message);
      } else {
        resetForm();
        await fetchTasks(true);
      }
    } finally {
      setIsSubmitting(false);
    }
  };

  // Menangani pembaruan data target langsung dari baris tabel atau balasan riwayat
  const handleUpdateTask = async (updatedTask: MetricTask) => {
    setIsSubmitting(true);

    try {
      let finalDokumenUrl = updatedTask.dokumen || '-';

      if (updatedTask.fileDokumen) {
        const uploadedUrl = await uploadDocumentToStorage(updatedTask.fileDokumen, 'admin');
        if (!uploadedUrl) return;
        finalDokumenUrl = appendDocumentHistory(
          updatedTask.dokumen,
          uploadedUrl,
          ADMIN_UPLOADER_NAME
        );
      }

      const targetNum = toNullableNumber(updatedTask.target);
      const aktualNum = toNullableNumber(updatedTask.aktual);

      const effectiveProgress = shouldUseMetricFormula(
        updatedTask.kategori,
        targetNum,
        aktualNum
      )
        ? calculateMetricProgress({
            kategori: updatedTask.kategori,
            target: targetNum,
            aktual: aktualNum,
            tenggatWaktu: updatedTask.tenggatWaktu,
            completedAt: updatedTask.completedAt,
            fallbackProgress: updatedTask.progress,
          })
        : updatedTask.progress;

      const nextCompletedAt = resolveCompletedAt(effectiveProgress, updatedTask.completedAt);

      const { error } = await supabase
        .from(TARGET_TABLE_NAME)
        .update({
          kategori: updatedTask.kategori,
          nama_target: updatedTask.namaTarget,
          waktu_mulai: updatedTask.waktuMulai,
          tenggat_waktu: updatedTask.tenggatWaktu,
          target: targetNum,
          aktual: aktualNum,
          progress: effectiveProgress,
          completed_at: nextCompletedAt,
          status: calculateTaskStatus(
            updatedTask.tenggatWaktu,
            effectiveProgress,
            nextCompletedAt
          ),
          pic: updatedTask.pic,
          keterangan: updatedTask.keterangan,
          dokumen: finalDokumenUrl,
        })
        .eq('id', updatedTask.id);

      if (error) {
        alert('Gagal memperbarui data: ' + error.message);
      } else {
        await fetchTasks(true);
      }
    } catch (err: unknown) {
      const message = err instanceof Error ? err.message : String(err);
      alert('Terjadi kesalahan: ' + message);
    } finally {
      setIsSubmitting(false);
    }
  };

  // Menghapus target berdasarkan ID setelah konfirmasi pengguna
  const handleDelete = async (taskId: number) => {
    if (!confirm('Apakah Anda yakin ingin menghapus target ini?')) return;

    const { error } = await supabase.from(TARGET_TABLE_NAME).delete().eq('id', taskId);

    if (error) {
      console.error('Gagal menghapus data:', error);
    } else if (currentTask?.id === taskId) {
      resetForm();
    }
  };

  // Menghapus data sesi dan kembali ke halaman pemilihan akun/login
  const handleLogout = () => {
    sessionStorage.clear();
    router.push('/');
  };

  // Menandai riwayat keterangan pada target tertentu sebagai sudah dibaca oleh admin
  const handleMarkAsRead = async (taskId: number, cleanedKeterangan: string) => {
    setTasks((prev) =>
      prev.map((task) => (task.id === taskId ? { ...task, keterangan: cleanedKeterangan } : task))
    );

    const { error } = await supabase
      .from(TARGET_TABLE_NAME)
      .update({ keterangan: cleanedKeterangan })
      .eq('id', taskId);

    if (error) {
      console.error('Gagal memperbarui status baca:', error.message);
    }
  };

  // --- AGREGASI DATA GRAFIK & WARNA KATEGORI TERPUSAT ---

  const categoryColorMap = buildCategoryColorMapFromTasks(tasks);

  const countByField = (field: 'kategori' | 'pic') => {
    const counts = tasks.reduce<Record<string, number>>((acc, task) => {
      const rawKey = (task[field] || '').trim();
      if (!rawKey) return acc;
      acc[rawKey] = (acc[rawKey] || 0) + 1;
      return acc;
    }, {});

    return Object.keys(counts).map((key) => {
      const theme = field === 'kategori' ? getCategoryTheme(key, categoryColorMap) : undefined;
      return {
        name: key,
        value: counts[key],
        jumlah: counts[key],
        ...(theme ? { color: theme.hex, hex: theme.hex, badgeClass: theme.badgeClass } : {}),
      };
    });
  };

  const statusCounts = tasks.reduce<Record<string, number>>((acc, task) => {
    const status = calculateTaskStatus(task.tenggatWaktu, task.progress, task.completedAt);
    acc[status] = (acc[status] || 0) + 1;
    return acc;
  }, {});

  const pieDataStatusFormatted = Object.keys(statusCounts).map((statusKey) => ({
    name: statusKey,
    value: statusCounts[statusKey],
  }));

  const picStatusMap: Record<
    string,
    {
      'BELUM DIKERJAKAN': number;
      'ON PROGRESS': number;
      'OVERDUE': number;
      'SUDAH SELESAI': number;
    }
  > = {};

  tasks.forEach((task) => {
    const picKey = task.pic || 'Tanpa PIC';
    const statusText = calculateTaskStatus(task.tenggatWaktu, task.progress, task.completedAt);

    if (!picStatusMap[picKey]) {
      picStatusMap[picKey] = {
        'BELUM DIKERJAKAN': 0,
        'ON PROGRESS': 0,
        'OVERDUE': 0,
        'SUDAH SELESAI': 0,
      };
    }

    if (statusText in picStatusMap[picKey]) {
      picStatusMap[picKey][statusText as keyof (typeof picStatusMap)[string]] += 1;
    }
  });

  const stackedDataPicStatus = Object.keys(picStatusMap).map((picKey) => ({
    name: picKey,
    ...picStatusMap[picKey],
  }));

  const kategoriChartData = countByField('kategori');

  // --- RENDER HALAMAN ---

  return (
    <div className="min-h-screen bg-slate-50 text-slate-800 font-sans flex flex-col">
      {/* Header halaman admin dengan sapaan dan tombol logout */}
      <Header
        title="Monitoring Progress Kerja (V1)"
        subtitle={`${greeting}, ${adminName}`}
        role="admin"
        onLogout={handleLogout}
      />

      {/* Konten utama dashboard admin v1 */}
      <main className="max-w-[96%] mx-auto px-0 pt-24 pb-12 space-y-8 flex-1 w-full">
        {/* Grafik ringkasan status, kategori target, tren deadline, dan performa per PIC */}
        <ProgressCharts
          pieDataStatus={pieDataStatusFormatted}
          pieDataKategori={kategoriChartData}
          stackedDataPicStatus={stackedDataPicStatus}
          tasks={tasks}
          loading={loading}
          categoryColorMap={categoryColorMap}
        />

        {/* Modal/form tambah atau edit target oleh admin */}
        <ProgressForm
          formData={formData}
          setFormData={setFormData}
          currentTask={currentTask}
          onSubmit={handleSubmit}
          onReset={resetForm}
          loading={isSubmitting}
          isAdmin={true}
          picOptions={picOptions}
          isOpen={isAddModalOpen}
          setIsOpen={setIsAddModalOpen}
          showHeaderBar={false}
        />

        {/* Indikator loading atau tabel daftar target */}
        {loading ? (
          <div className="text-center py-8 text-slate-500 text-sm">Memuat data...</div>
        ) : (
          <ProgressTable
            tasks={tasks}
            filterKategori={filterKategori}
            setFilterKategori={setFilterKategori}
            searchTerm={searchTerm}
            setSearchTerm={setSearchTerm}
            onUpdateTask={handleUpdateTask}
            onDelete={handleDelete}
            onMarkAsRead={handleMarkAsRead}
            onOpenAddModal={() => setIsAddModalOpen(true)}
            categoryColorMap={categoryColorMap}
          />
        )}
      </main>

      {/* Footer halaman */}
      <Footer />
    </div>
  );
}

// Membungkus AdminDashboardContent dengan Suspense untuk mendukung Next.js App Router
export default function AdminDashboardV1() {
  return (
    <Suspense
      fallback={
        <div className="min-h-screen bg-slate-900 flex items-center justify-center text-white text-xs">
          Memuat Panel Admin V1...
        </div>
      }
    >
      <AdminDashboardContent />
    </Suspense>
  );
}