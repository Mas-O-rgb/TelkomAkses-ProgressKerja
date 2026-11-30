// Menandakan halaman ini berjalan di sisi klien (browser) pada Next.js App Router
'use client';

// Mengimpor hook React untuk mengelola state dan efek samping siklus hidup halaman
import React, { useEffect, useState } from 'react';
// Mengimpor hook navigasi halaman di Next.js App Router
import { useRouter } from 'next/navigation';
// Mengimpor komponen Image bawaan Next.js untuk optimasi logo
import Image from 'next/image';
// Mengimpor ikon UI dari lucide-react
import {
  ArrowLeft,
  CheckCircle2,
  Eye,
  EyeOff,
  KeyRound,
  Loader2,
} from 'lucide-react';
// Mengimpor client Supabase untuk verifikasi sesi pemulihan dan pembaruan password
import { supabase } from '@/lib/supabaseClient';

/**
 * Halaman tersendiri (`/reset-password`) untuk memproses tautan reset password dari email
 * dan mengatur password baru akun pengguna melalui Supabase Auth.
 */
export default function ResetPasswordPage() {
  // Instance router Next.js untuk mengarahkan pengguna kembali ke halaman login utama
  const router = useRouter();

  // Menyimpan nilai password baru dan konfirmasi password baru
  const [password, setPassword] = useState('');
  const [confirmPassword, setConfirmPassword] = useState('');

  // Mengatur apakah input password ditampilkan sebagai teks biasa atau disamarkan
  const [showPassword, setShowPassword] = useState(false);
  const [showConfirm, setShowConfirm] = useState(false);

  // Menyimpan status verifikasi sesi pemulihan, loading awal, pesan status, dan status submit
  const [isReady, setIsReady] = useState(false);
  const [checking, setChecking] = useState(true);
  const [errorMsg, setErrorMsg] = useState('');
  const [successMsg, setSuccessMsg] = useState('');
  const [submitting, setSubmitting] = useState(false);

  // Memeriksa kode/sesi pemulihan saat halaman dimuat dan memantau perubahan status auth
  useEffect(() => {
    // Penanda agar state tidak diubah setelah komponen dilepas dari DOM
    let isMounted = true;

    // Menginisialisasi sesi pemulihan baik dari query `?code=` (PKCE) maupun sesi/hash aktif
    async function initRecoverySession() {
      try {
        // Mengecek parameter `?code=` pada URL jika menggunakan alur PKCE
        const params = new URLSearchParams(window.location.search);
        const code = params.get('code');

        if (code) {
          const { error } = await supabase.auth.exchangeCodeForSession(code);
          if (!isMounted) return;

          if (!error) {
            setIsReady(true);
            setChecking(false);
            return;
          }
        }

        // Mengecek apakah sesi pemulihan sudah terbentuk dari hash URL (`#access_token=...&type=recovery`)
        const { data } = await supabase.auth.getSession();
        if (!isMounted) return;

        if (data.session) {
          setIsReady(true);
        }
      } finally {
        if (isMounted) {
          setChecking(false);
        }
      }
    }

    initRecoverySession();

    // Mendengarkan event autentikasi Supabase saat `PASSWORD_RECOVERY` atau sesi aktif terdeteksi
    const { data: listener } = supabase.auth.onAuthStateChange((event, session) => {
      if (!isMounted) return;
      if (event === 'PASSWORD_RECOVERY' || Boolean(session)) {
        setIsReady(true);
        setChecking(false);
      }
    });

    // Membersihkan flag dan subscription listener saat komponen di-unmount
    return () => {
      isMounted = false;
      listener.subscription.unsubscribe();
    };
  }, []);

  // Memvalidasi input password baru lalu menyimpannya ke akun Supabase Auth
  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    setErrorMsg('');
    setSuccessMsg('');

    // Memastikan panjang password baru minimal 6 karakter
    if (password.length < 6) {
      setErrorMsg('Password baru minimal 6 karakter.');
      return;
    }

    // Memastikan password baru cocok dengan kolom konfirmasi
    if (password !== confirmPassword) {
      setErrorMsg('Konfirmasi password baru tidak cocok.');
      return;
    }

    setSubmitting(true);
    try {
      // Memperbarui password akun pada sesi pemulihan yang sedang aktif
      const { error } = await supabase.auth.updateUser({ password });

      if (error) {
        setErrorMsg(error.message || 'Gagal memperbarui password baru.');
        return;
      }

      // Mengakhiri sesi pemulihan agar pengguna login normal kembali dari halaman pemilihan akun
      await supabase.auth.signOut();
      setPassword('');
      setConfirmPassword('');
      setSuccessMsg('Password berhasil diperbarui. Mengalihkan ke halaman login...');

      // Mengarahkan kembali ke halaman utama setelah pesan sukses tampil singkat
      setTimeout(() => {
        router.replace('/');
        router.refresh();
      }, 1200);
    } catch {
      setErrorMsg('Terjadi kesalahan saat menyimpan password baru.');
    } finally {
      setSubmitting(false);
    }
  };

  return (
    // Kontainer utama halaman tersendiri yang memusatkan kartu form di tengah layar
    <main className="min-h-screen w-full bg-slate-50 text-slate-800 flex flex-col items-center justify-center p-4 sm:p-6">
      <div className="w-full max-w-md bg-white rounded-[28px] shadow-[0_18px_45px_rgba(15,23,42,0.07)] border border-slate-100 p-6 sm:p-8 space-y-6">
        {/* Bagian atas: logo instansi, ikon fitur, dan judul halaman */}
        <div className="flex flex-col items-center text-center space-y-3">
          <Image
            src="/telkom_akses.png"
            alt="Logo Telkom Akses"
            width={160}
            height={56}
            className="h-11 w-auto object-contain"
            priority
          />

          <div className="w-12 h-12 rounded-full bg-rose-50 text-[#ED1E28] flex items-center justify-center">
            <KeyRound className="w-5 h-5" />
          </div>

          <div className="space-y-1">
            <h1 className="text-xl sm:text-2xl font-bold text-slate-800 tracking-tight">
              Atur Password Baru
            </h1>
            <p className="text-xs sm:text-sm text-slate-500">
              Silakan masukkan password baru untuk akun Anda.
            </p>
          </div>
        </div>

        {/* Menampilkan status verifikasi tautan, pesan tautan tidak valid, atau form ubah password */}
        {checking ? (
          <div className="flex flex-col items-center justify-center py-10 space-y-3 text-center">
            <Loader2 className="w-7 h-7 animate-spin text-[#ED1E28]" />
            <p className="text-xs sm:text-sm text-slate-500">
              Memverifikasi tautan reset password...
            </p>
          </div>
        ) : !isReady ? (
          <div className="space-y-4 py-2 text-center">
            <div className="rounded-2xl bg-rose-50/80 border border-rose-200 p-4">
              <p className="text-xs sm:text-sm font-medium text-[#ED1E28]">
                Tautan reset password tidak valid atau sudah kedaluwarsa. Silakan kirim ulang permintaan reset password.
              </p>
            </div>

            <button
              type="button"
              onClick={() => router.replace('/')}
              className="w-full inline-flex items-center justify-center gap-2 px-4 py-2.5 rounded-xl border border-slate-200 bg-white text-xs sm:text-sm font-semibold text-slate-700 hover:bg-slate-50 transition cursor-pointer"
            >
              <ArrowLeft className="w-4 h-4" />
              <span>Kembali ke Halaman Login</span>
            </button>
          </div>
        ) : (
          <form onSubmit={handleSubmit} className="space-y-4">
            {/* Input password baru beserta tombol tampilkan/sembunyikan */}
            <div className="space-y-1.5">
              <label
                htmlFor="new-password"
                className="block text-xs font-semibold text-slate-700"
              >
                Password Baru
              </label>
              <div className="relative">
                <input
                  id="new-password"
                  type={showPassword ? 'text' : 'password'}
                  value={password}
                  onChange={(e) => setPassword(e.target.value)}
                  placeholder="Minimal 6 karakter"
                  required
                  disabled={submitting}
                  className="w-full pr-10 pl-3.5 py-2.5 rounded-xl border border-slate-300 text-sm text-slate-800 placeholder:text-slate-400 focus:outline-none focus:ring-2 focus:ring-[#ED1E28]/25 focus:border-[#ED1E28] disabled:bg-slate-50"
                />
                <button
                  type="button"
                  onClick={() => setShowPassword((prev) => !prev)}
                  disabled={submitting}
                  aria-label={showPassword ? 'Sembunyikan password baru' : 'Tampilkan password baru'}
                  className="absolute right-2.5 top-1/2 -translate-y-1/2 p-1 rounded-md text-slate-400 hover:text-slate-600 disabled:opacity-50"
                >
                  {showPassword ? <EyeOff className="w-4 h-4" /> : <Eye className="w-4 h-4" />}
                </button>
              </div>
            </div>

            {/* Input konfirmasi password baru beserta tombol tampilkan/sembunyikan */}
            <div className="space-y-1.5">
              <label
                htmlFor="confirm-password"
                className="block text-xs font-semibold text-slate-700"
              >
                Konfirmasi Password Baru
              </label>
              <div className="relative">
                <input
                  id="confirm-password"
                  type={showConfirm ? 'text' : 'password'}
                  value={confirmPassword}
                  onChange={(e) => setConfirmPassword(e.target.value)}
                  placeholder="Ulangi password baru"
                  required
                  disabled={submitting}
                  className="w-full pr-10 pl-3.5 py-2.5 rounded-xl border border-slate-300 text-sm text-slate-800 placeholder:text-slate-400 focus:outline-none focus:ring-2 focus:ring-[#ED1E28]/25 focus:border-[#ED1E28] disabled:bg-slate-50"
                />
                <button
                  type="button"
                  onClick={() => setShowConfirm((prev) => !prev)}
                  disabled={submitting}
                  aria-label={showConfirm ? 'Sembunyikan konfirmasi password' : 'Tampilkan konfirmasi password'}
                  className="absolute right-2.5 top-1/2 -translate-y-1/2 p-1 rounded-md text-slate-400 hover:text-slate-600 disabled:opacity-50"
                >
                  {showConfirm ? <EyeOff className="w-4 h-4" /> : <Eye className="w-4 h-4" />}
                </button>
              </div>
            </div>

            {/* Pesan kesalahan validasi/penyimpanan atau konfirmasi sukses */}
            {errorMsg && (
              <p className="text-xs font-medium text-[#ED1E28]">{errorMsg}</p>
            )}
            {successMsg && (
              <div className="flex items-center gap-1.5 text-xs font-medium text-emerald-600">
                <CheckCircle2 className="w-4 h-4 shrink-0" />
                <span>{successMsg}</span>
              </div>
            )}

            {/* Tombol kembali ke login dan tombol simpan password baru */}
            <div className="flex items-center justify-end gap-2 pt-2">
              <button
                type="button"
                onClick={() => router.replace('/')}
                disabled={submitting}
                className="px-4 py-2.5 rounded-xl border border-slate-200 text-xs font-semibold text-slate-700 hover:bg-slate-50 transition disabled:opacity-50 cursor-pointer"
              >
                Batal
              </button>
              <button
                type="submit"
                disabled={submitting}
                className="inline-flex items-center justify-center gap-1.5 px-4 py-2.5 rounded-xl bg-[#ED1E28] text-xs font-semibold text-white hover:bg-[#d1151e] transition disabled:opacity-50 cursor-pointer"
              >
                {submitting ? (
                  <>
                    <Loader2 className="w-3.5 h-3.5 animate-spin" />
                    <span>Menyimpan...</span>
                  </>
                ) : (
                  <span>Simpan Password</span>
                )}
              </button>
            </div>
          </form>
        )}
      </div>
    </main>
  );
}