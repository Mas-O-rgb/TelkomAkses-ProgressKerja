// Menandakan halaman ini berjalan di sisi klien (browser) pada Next.js App Router
'use client';

// Mengimpor hook React untuk mengelola state dan efek samping siklus hidup halaman
import React, { useEffect, useState } from 'react';
// Mengimpor hook navigasi halaman di Next.js App Router
import { useRouter } from 'next/navigation';
// Mengimpor ikon UI dari lucide-react
import { Eye, EyeOff, KeyRound, Loader2 } from 'lucide-react';
// Mengimpor client Supabase untuk menukar kode/sesi pemulihan dan memperbarui password
import { supabase } from '@/lib/supabaseClient';

/**
 * Halaman khusus untuk mengatur password baru setelah pengguna mengklik
 * tautan reset password dari email Supabase Auth.
 */
export default function ResetPasswordPage() {
  // Instance router Next.js untuk mengarahkan pengguna kembali ke halaman login
  const router = useRouter();

  // Menyimpan nilai input password baru dan konfirmasi password baru
  const [password, setPassword] = useState('');
  const [confirmPassword, setConfirmPassword] = useState('');

  // Mengatur apakah password ditampilkan sebagai teks biasa atau disamarkan
  const [showPassword, setShowPassword] = useState(false);
  const [showConfirm, setShowConfirm] = useState(false);

  // Menyimpan status kesiapan sesi recovery, proses pengecekan, pesan umpan balik, dan status submit
  const [isReady, setIsReady] = useState(false);
  const [checking, setChecking] = useState(true);
  const [errorMsg, setErrorMsg] = useState('');
  const [successMsg, setSuccessMsg] = useState('');
  const [submitting, setSubmitting] = useState(false);

  // Memeriksa token/sesi pemulihan password saat halaman dimuat dan memantau event auth Supabase
  useEffect(() => {
    // Penanda agar pembaruan state tidak dijalankan setelah komponen di-unmount
    let isMounted = true;

    // Menginisialisasi sesi recovery baik dari query ?code= (PKCE) maupun sesi/hash aktif
    async function initRecoverySession() {
      try {
        // Mengecek apakah URL membawa parameter ?code= untuk ditukar menjadi sesi aktif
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

        // Mengecek sesi aktif yang terbentuk dari fragment/hash URL (#access_token=...&type=recovery)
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

    // Mendengarkan perubahan status autentikasi saat event PASSWORD_RECOVERY atau sesi aktif terdeteksi
    const { data: listener } = supabase.auth.onAuthStateChange((event, session) => {
      if (!isMounted) return;
      if (event === 'PASSWORD_RECOVERY' || Boolean(session)) {
        setIsReady(true);
        setChecking(false);
      }
    });

    // Membersihkan listener dan flag isMounted saat halaman dilepas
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

    // Memastikan panjang password baru memenuhi syarat minimal
    if (password.length < 6) {
      setErrorMsg('Password baru minimal 6 karakter.');
      return;
    }

    // Memastikan password baru cocok dengan kolom konfirmasi
    if (password !== confirmPassword) {
      setErrorMsg('Konfirmasi password tidak cocok.');
      return;
    }

    setSubmitting(true);
    try {
      // Memperbarui password akun yang sedang aktif pada sesi recovery
      const { error } = await supabase.auth.updateUser({ password });

      if (error) {
        setErrorMsg(error.message || 'Gagal memperbarui password.');
        return;
      }

      // Mengakhiri sesi recovery agar pengguna masuk kembali secara normal lewat halaman pilih akun
      await supabase.auth.signOut();
      setSuccessMsg('Password berhasil diubah. Mengarahkan ke halaman login...');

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
    // Kontainer utama halaman reset password yang terpusat di tengah layar
    <main className="min-h-screen bg-slate-50 flex items-center justify-center p-4">
      <div className="w-full max-w-md rounded-2xl bg-white border border-slate-200 shadow-lg p-6 space-y-5">
        {/* Header halaman reset password */}
        <div className="flex items-center gap-3">
          <div className="w-10 h-10 rounded-full bg-rose-50 text-[#ED1E28] flex items-center justify-center shrink-0">
            <KeyRound className="w-5 h-5" />
          </div>
          <div>
            <h1 className="text-base font-bold text-slate-800">Reset Password</h1>
            <p className="text-xs text-slate-500">
              Masukkan password baru untuk akun Anda
            </p>
          </div>
        </div>

        {/* Menampilkan status verifikasi tautan, pesan tautan tidak valid, atau form password baru */}
        {checking ? (
          <div className="flex items-center gap-2 py-6 text-xs text-slate-500">
            <Loader2 className="w-4 h-4 animate-spin text-[#ED1E28]" />
            <span>Memverifikasi tautan reset password...</span>
          </div>
        ) : !isReady ? (
          <div className="space-y-3 py-2">
            <p className="text-xs font-medium text-[#ED1E28]">
              Tautan reset password tidak valid atau sudah kedaluwarsa. Silakan kirim ulang email reset password.
            </p>
            <button
              type="button"
              onClick={() => router.replace('/')}
              className="px-4 py-2 rounded-xl border border-slate-200 text-xs font-semibold text-slate-700 hover:bg-slate-50 cursor-pointer"
            >
              Kembali ke Halaman Login
            </button>
          </div>
        ) : (
          <form onSubmit={handleSubmit} className="space-y-4">
            {/* Input password baru beserta tombol tampilkan/sembunyikan */}
            <div className="space-y-1.5">
              <label className="block text-xs font-semibold text-slate-700">
                Password Baru
              </label>
              <div className="relative">
                <input
                  type={showPassword ? 'text' : 'password'}
                  value={password}
                  onChange={(e) => setPassword(e.target.value)}
                  placeholder="Minimal 6 karakter"
                  required
                  disabled={submitting}
                  className="w-full pr-10 pl-3.5 py-2.5 rounded-xl border border-slate-300 text-sm text-slate-800 focus:outline-none focus:ring-2 focus:ring-[#ED1E28]/25 focus:border-[#ED1E28]"
                />
                <button
                  type="button"
                  onClick={() => setShowPassword((prev) => !prev)}
                  className="absolute right-2.5 top-1/2 -translate-y-1/2 p-1 text-slate-400 hover:text-slate-600"
                >
                  {showPassword ? <EyeOff className="w-4 h-4" /> : <Eye className="w-4 h-4" />}
                </button>
              </div>
            </div>

            {/* Input konfirmasi password baru beserta tombol tampilkan/sembunyikan */}
            <div className="space-y-1.5">
              <label className="block text-xs font-semibold text-slate-700">
                Konfirmasi Password Baru
              </label>
              <div className="relative">
                <input
                  type={showConfirm ? 'text' : 'password'}
                  value={confirmPassword}
                  onChange={(e) => setConfirmPassword(e.target.value)}
                  placeholder="Ulangi password baru"
                  required
                  disabled={submitting}
                  className="w-full pr-10 pl-3.5 py-2.5 rounded-xl border border-slate-300 text-sm text-slate-800 focus:outline-none focus:ring-2 focus:ring-[#ED1E28]/25 focus:border-[#ED1E28]"
                />
                <button
                  type="button"
                  onClick={() => setShowConfirm((prev) => !prev)}
                  className="absolute right-2.5 top-1/2 -translate-y-1/2 p-1 text-slate-400 hover:text-slate-600"
                >
                  {showConfirm ? <EyeOff className="w-4 h-4" /> : <Eye className="w-4 h-4" />}
                </button>
              </div>
            </div>

            {/* Pesan error validasi/penyimpanan atau pesan sukses */}
            {errorMsg && (
              <p className="text-xs font-medium text-[#ED1E28]">{errorMsg}</p>
            )}
            {successMsg && (
              <p className="text-xs font-medium text-emerald-600">{successMsg}</p>
            )}

            {/* Tombol batal dan simpan password baru */}
            <div className="flex items-center justify-end gap-2 pt-2">
              <button
                type="button"
                onClick={() => router.replace('/')}
                disabled={submitting}
                className="px-4 py-2 rounded-xl border border-slate-200 text-xs font-semibold text-slate-700 hover:bg-slate-50 disabled:opacity-50"
              >
                Batal
              </button>
              <button
                type="submit"
                disabled={submitting}
                className="inline-flex items-center justify-center gap-1.5 px-4 py-2 rounded-xl bg-[#ED1E28] text-xs font-semibold text-white hover:bg-[#d1151e] disabled:opacity-50 cursor-pointer"
              >
                {submitting ? (
                  <>
                    <Loader2 className="w-3.5 h-3.5 animate-spin" />
                    Menyimpan...
                  </>
                ) : (
                  'Simpan Password'
                )}
              </button>
            </div>
          </form>
        )}
      </div>
    </main>
  );
}