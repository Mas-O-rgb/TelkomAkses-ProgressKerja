// Menandakan modul ini dieksekusi di sisi browser karena menggunakan Web API FileReader
'use client';

/**
 * Mengonversi objek File (ukuran dan kualitas asli) menjadi string Base64 murni
 * tanpa awalan Data URL (`data:<mime>;base64,`) agar siap didekode oleh Google Apps Script.
 */
function fileToBase64(file: File): Promise<string> {
  return new Promise((resolve, reject) => {
    const reader = new FileReader();

    // Dipanggil setelah proses pembacaan file ke format Data URL selesai
    reader.onload = () => {
      const result = reader.result;
      if (typeof result !== 'string') {
        reject(new Error('Gagal membaca file menjadi Base64.'));
        return;
      }

      // Memisahkan metadata tipe file dan hanya mengambil string Base64 setelah tanda koma
      const base64Part = result.includes(',') ? result.split(',')[1] : result;
      resolve(base64Part);
    };

    // Menangani kegagalan pembacaan file dari perangkat pengguna
    reader.onerror = () => {
      reject(new Error('Terjadi kesalahan saat membaca file.'));
    };

    // Memulai pembacaan file secara asinkron
    reader.readAsDataURL(file);
  });
}

/**
 * Mengunggah file evidence dengan ukuran aslinya ke folder khusus PIC di Google Drive
 * melalui endpoint Google Apps Script Web App, lalu mengembalikan URL file (`viewUrl`).
 */
export async function uploadEvidenceViaAppsScript(
  originalFile: File,
  customFileName?: string,
  picName?: string
): Promise<string> {
  // Mengambil URL deployment Web App Apps Script dari environment variable publik
  const scriptUrl = process.env.NEXT_PUBLIC_GDRIVE_SCRIPT_URL;
  if (!scriptUrl) {
    throw new Error('Konfigurasi NEXT_PUBLIC_GDRIVE_SCRIPT_URL belum diatur.');
  }

  // Mengubah file asli menjadi string Base64 tanpa kompresi
  const base64Data = await fileToBase64(originalFile);

  // Menambahkan timestamp di depan nama file asli agar tidak menimpa file bernama sama
  const finalFileName = customFileName || originalFile.name;

  // Mengirim HTTP POST menggunakan header `text/plain` agar browser tidak memicu
  // preflight CORS (OPTIONS) yang tidak didukung oleh Google Apps Script
  const response = await fetch(scriptUrl, {
    method: 'POST',
    headers: {
      'Content-Type': 'text/plain;charset=utf-8',
    },
    body: JSON.stringify({
      fileName: finalFileName,
      mimeType: originalFile.type || 'application/octet-stream',
      base64Data,
      picName: picName || '', // Dikirim ke Apps Script untuk menentukan nama subfolder PIC
    }),
  });

  // Memastikan server Google Apps Script merespons dengan status HTTP 2xx
  if (!response.ok) {
    throw new Error(`Gagal menghubungi Google Apps Script (status ${response.status}).`);
  }

  // Mengurai respons JSON dari Apps Script dan memvalidasi status keberhasilannya
  const data = await response.json();
  if (!data.success || !data.viewUrl) {
    throw new Error(data.error || 'Google Apps Script gagal menyimpan file ke Drive.');
  }

  // Mengembalikan tautan Google Drive untuk disimpan ke kolom evidence di database Supabase
  return data.viewUrl as string;
}