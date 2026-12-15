<div align="center">

# ASAKA-KILOGRAM

**Framework WhatsApp Multi-Device berbasis `@whiskeysockets/baileys` v7**  
Dirancang untuk stabilitas jangka panjang di lingkungan **Termux (Android)**, **Linux VPS**, **Pterodactyl Panel**, dan **Docker**.

[![Version](https://img.shields.io/badge/version-3.2.0-0f172a?style=flat-square&labelColor=1e293b)](package.json)
[![Engine](https://img.shields.io/badge/baileys-v7.2.2-0284c7?style=flat-square&labelColor=1e293b)](https://github.com/WhiskeySockets/Baileys)
[![Node](https://img.shields.io/badge/node-%3E%3D20.0.0-16a34a?style=flat-square&labelColor=1e293b)](https://nodejs.org)
[![Platform](https://img.shields.io/badge/platform-Termux%20%7C%20Linux%20%7C%20Docker-4f46e5?style=flat-square&labelColor=1e293b)](#arsitektur--catatan-teknis)
[![License](https://img.shields.io/badge/license-MIT%20(Asaka)-d97706?style=flat-square&labelColor=1e293b)](LICENSE)

[**Instalasi**](#instalasi) &middot;
[**Koneksi**](#koneksi-akun) &middot;
[**Ephemeral & ViewOnce**](#penanganan-ephemeral--viewonce) &middot;
[**Kompresi & Detail Media**](#kompresi--inspeksi-detail-media) &middot;
[**Pengiriman Pesan**](#pengiriman-pesan) &middot;
[**Pesan Interaktif**](docs/MESSAGE_BUILDER.md) &middot;
[**Identitas LID/PN**](#resolusi-identitas-lid-dan-pn) &middot;
[**Referensi API**](#referensi-method)

</div>

---

## Ringkasan Fitur

- **Manajemen Koneksi Tangguh**: Dilengkapi *Watchdog Timer*, *NAT Heartbeat*, filter *transient network error*, serta rekoneksi otomatis berbasis *exponential backoff* dan *jitter*.
- **Penyederhanaan `ephemeralMessage` & `viewOnceMessage` / `V2`**: Membuka bungkusan pesan bersarang secara otomatis (`unwrapMessage`, `parseMessage`, `extractViewOnce`, `downloadViewOnce`, `sendViewOnce`, `sendEphemeral`).
- **Kompresi Media & Konversi H.264 / H.265**: Mendukung kompresi foto dan video berdasarkan persentase, opsi mempertahankan resolusi asli (hanya mengecilkan ukuran file) atau mengubah resolusi, serta konversi dua arah antara H.265 (HEVC) dan H.264.
- **Inspeksi Metadata Media Lengkap (`getMediaInfo`)**: Mengekstrak informasi FPS, rasio aspek (`16:9`, `9:16`, `1:1`), resolusi, durasi, bitrate, codec video/audio, ukuran file, nama file, hingga tanggal pembuatan.
- **Resolusi Identitas Dua Arah (LID dan PN)**: Menangani konversi nomor telepon (`@s.whatsapp.net`) dan *Linked Identity* (`@lid`) secara otomatis melalui *multi-tier cache* dan *event learning*.
- **Pesan Interaktif & HTML Webview**: Mendukung komponen `AIRich`, `Button`, `Carousel`, album media (`sendAlbum`), *sticker pack* pihak ketiga (`sendStickerPack`), dan *mini-app* HTML langsung di dalam chat.

---

## Instalasi

### Pemasangan via GitHub

```bash
npm install github:SakanaaDesuKa/Asaka-KiloGram
```

> [!TIP]
> **Pengguna Pterodactyl / npm 12+ (Kebijakan `EALLOWGIT`)**  
> Versi npm terbaru membatasi pengambilan paket langsung dari repositori Git secara bawaan. Buat berkas **`.npmrc`** di direktori utama proyek (sejajar dengan `package.json`) dengan isi berikut:
> ```ini
> allow-git=all
> ```
> Atau tambahkan variabel lingkungan `NPM_CONFIG_ALLOW_GIT=all` pada konfigurasi *Startup* panel Anda.

### Prasyarat Sistem

- **Node.js**: Versi `20.0.0` atau lebih baru (ES Modules).
- **FFmpeg & FFprobe**: Tersedia pada `PATH` sistem untuk transcoding, kompresi media, inspeksi metadata, dan pembuatan stiker.
  - **Termux (Android)**: `pkg install nodejs-lts ffmpeg`
  - **Debian / Ubuntu**: `sudo apt update && sudo apt install -y ffmpeg`

---

## Koneksi Akun

### Pairing Code (Rekomendasi CLI / Termux)

```javascript
import { BaileysConnection } from 'asaka-kilogram';

const client = new BaileysConnection({
  sessionName: 'session',
  authStrategy: 'multifile',     // 'multifile' (default, Termux-ready) atau 'sqlite' (butuh better-sqlite3)
  autoConnect: false,            // Default: false (event listener terpasang sebelum sock.connect())
  autoCleanTmp: true,            // Default: true (bisa diubah ke false)
  tmpCleanupIntervalMs: 600_000, // Default: 10 menit (600.000 ms), atau gunakan tmpCleanupMinutes: 10
});

// Gunakan format angka saja tanpa tanda '+' atau spasi
await client.connectWithPairing('6281234567890');

client.on('open', ({ user }) => {
  console.log(`Terhubung sebagai: ${user.id}`);
});

client.on('messages.upsert', async ({ messages }) => {
  const m = messages[0];
  if (!m.message || m.key.fromMe) return;

  const jid = m.key.remoteJid;
  // m.parsed otomatis membuka bungkusan ephemeralMessage, viewOnceMessage, dan viewOnceMessageV2
  const { text, type, isViewOnce, isEphemeral } = m.parsed || client.parseMessage(m);

  if (text === '!ping') {
    await client.sendText(jid, 'Pong!');
  }
});
```

### QR Code Terminal

```javascript
import { BaileysConnection } from 'asaka-kilogram';

const client = new BaileysConnection({
  sessionName: 'session',
  autoCleanTmp: true,            // Default: true (bisa diubah ke false)
  tmpCleanupIntervalMs: 600_000, // Default: 10 menit (600.000 ms), atau gunakan tmpCleanupMinutes: 10
});

await client.connectWithQR();
```

---

## Penanganan Ephemeral & ViewOnce

Pesan masuk di WhatsApp sering kali terbungkus di dalam container `ephemeralMessage`, `viewOnceMessage`, `viewOnceMessageV2`, atau `viewOnceMessageV2Extension`. `Asaka-KiloGram` menyederhanakan pembacaan maupun pengirimannya:

```javascript
import { unwrapMessage, parseMessage, extractViewOnce } from 'asaka-kilogram';

client.on('messages.upsert', async ({ messages }) => {
  const m = messages[0];
  if (!m.message) return;

  const jid = m.key.remoteJid;

  // 1. Parsing otomatis (m.parsed juga otomatis tersedia pada setiap event messages.upsert)
  const info = client.parseMessage(m);
  // info.type        -> 'imageMessage' | 'videoMessage' | 'conversation' | dll.
  // info.text        -> teks pesan atau caption media dari lapisan terdalam
  // info.isEphemeral -> true jika pesan sementara (disappearing message)
  // info.isViewOnce  -> true jika pesan sekali lihat (viewOnce / viewOnceV2)
  // info.quoted      -> pesan yang di-reply (sudah di-unwrap otomatis)

  // 2. Membuka dan mengunduh media ViewOnce (baik dari pesan langsung maupun dari reply/quoted)
  if (info.isViewOnce || info.quoted?.isViewOnce) {
    const vo = await client.downloadViewOnce(m);
    // vo.buffer, vo.mediaType, vo.mimetype, vo.caption
    await client.sendImg(jid, vo.buffer, `ViewOnce terbuka: ${vo.caption}`);
  }

  // 3. Mengirim pesan ViewOnce (otomatis mendeteksi gambar, video, atau audio)
  if (info.text === '!vo') {
    await client.sendViewOnce(jid, './rahasia.jpg', 'Pesan sekali lihat');
  }

  // 4. Mengirim pesan Ephemeral (otomatis terhapus setelah durasi detik, misal 86400 = 24 jam)
  if (info.text === '!ephemeral') {
    await client.sendEphemeral(jid, 'Pesan ini otomatis hilang dalam 24 jam.', 86400);
  }
});
```

---

## Kompresi & Inspeksi Detail Media

### 1. Kompresi Gambar & Video (`compressImage`, `compressVideo`, `compressMedia`)

Mendukung kompresi berdasarkan persentase (`percent`), mempertahankan resolusi asli (`keepResolution: true`), mengubah resolusi (`resolution` atau `scalePercent`), serta konversi codec **H.265 (HEVC) ke H.264** maupun **H.264 ke H.265**.

```javascript
// A. Kompresi Foto 60% dengan mempertahankan resolusi asli (hanya mengecilkan ukuran file)
const imgResult = await client.compressImage('./foto_besar.jpg', {
  percent: 60,
  keepResolution: true,
  format: 'jpeg', // 'jpeg' | 'webp' | 'png'
});
// imgResult: { buffer, width, height, originalSizeFormatted, compressedSizeFormatted, savedPercent }

// B. Kompresi Foto sekaligus menurunkan skala resolusi menjadi 50%
const imgScaled = await client.compressImage('./foto_besar.jpg', {
  percent: 50,
  keepResolution: false,
  scalePercent: 50,
});

// C. Kompresi Video 50% dengan mempertahankan resolusi asli
const vidKeepRes = await client.compressVideo('./video.mp4', {
  percent: 50,
  keepResolution: true,
  codec: 'h264', // 'h264' | 'h265'
});

// D. Kompresi Video sekaligus mengubah resolusi ke 720p
const vid720p = await client.compressVideo('./video_4k.mp4', {
  percent: 45,
  resolution: '720p', // '2160p' | '1440p' | '1080p' | '720p' | '480p' | '360p' | '240p'
});

// E. Konversi Video H.265 (HEVC) ke H.264 dan sebaliknya
const toH264 = await client.convertH265ToH264('./video_hevc.mp4', { keepResolution: true });
const toH265 = await client.convertH264ToH265('./video_h264.mp4', { keepResolution: true });
```

### 2. Cek Detail Informasi Media Lengkap (`getMediaInfo` / `inspectMedia`)

Mengekstrak metadata lengkap dari berkas lokal, `Buffer`, URL, maupun langsung dari objek pesan Baileys `m`:

```javascript
const meta = await client.getMediaInfo('./video.mp4');
// Atau langsung dari pesan masuk WhatsApp:
// const meta = await client.getMediaInfo(m);

console.log({
  fileName: meta.fileName,               // 'video.mp4'
  mediaType: meta.mediaType,             // 'video' | 'audio' | 'image'
  mimeType: meta.mimeType,               // 'video/mp4'
  sizeFormatted: meta.sizeFormatted,     // '4.25 MB' (meta.sizeBytes untuk angka byte)
  resolution: meta.resolution,           // '1920x1080' (meta.width, meta.height)
  aspectRatio: meta.aspectRatio,         // '16:9'
  fps: meta.fps,                         // 29.97 (meta.fpsFormatted -> '29.97 fps')
  totalFrames: meta.totalFrames,         // 450
  durationFormatted: meta.durationFormatted, // '00:15.02' (meta.durationSeconds -> 15.02)
  bitrateFormatted: meta.bitrateFormatted,   // '2.35 Mbps'
  videoCodec: meta.videoCodec,           // 'h264' / 'hevc' / 'webp' / 'png'
  audioCodec: meta.audioCodec,           // 'aac' / 'opus' / 'mp3'
  sampleRate: meta.sampleRate,           // 48000
  channels: meta.channels,               // 2 ('stereo')
  dateFormatted: meta.dateFormatted,     // '2026-10-23 15:10:00 UTC' (meta.createdAt, meta.modifiedAt)
});
```

---

## Pengiriman Pesan

### Pesan Teks & Media Dasar

Parameter sumber media (`src`) menerima `Buffer`, path berkas lokal, URL `http/https`, maupun *data URI* Base64.

```javascript
await client.sendText(jid, 'Halo dari Asaka-KiloGram.');

await client.sendImg(jid, './gambar.jpg', 'Keterangan gambar');

// Otomatis transcode ke H.264 (yuv420p) hanya jika codec sumber berupa HEVC/non-H.264
await client.sendVideo(jid, './video.mp4', 'Keterangan video');

// Otomatis konversi ke Ogg/Opus mono (PTT)
await client.sendVoice(jid, './rekaman.mp3');

await client.sendAudio(jid, './lagu.mp3');
```

### Pembuatan Stiker & Watermark (`stickerLib`)

Modul stiker mendukung input gambar statis, video pendek, dan GIF dengan kompresi bertingkat otomatis agar ukuran tetap di bawah batas 500 KB WhatsApp.

```javascript
// Stiker 1:1 (crop tengah otomatis)
await client.sendSticker(jid, './gambar.jpg', {
  pack: 'Asaka Collection',
  author: 'Asaka',
  aspect: '1:1',
});

// Stiker rasio asli tanpa pemotongan (misalnya 9:16 atau 4:3)
await client.sendSticker(jid, './poster.jpg', {
  pack: 'Asaka Collection',
  author: 'Asaka',
  aspect: 'auto',
});

// Stiker dengan watermark teks di sudut kanan bawah
await client.sendSticker(jid, './foto.png', {
  pack: 'Asaka Collection',
  author: 'Asaka',
  aspect: '1:1',
  watermark: {
    type: 'text',
    text: 'Asaka',
    opacity: 0.85,
    color: 'white',
  },
});

// Stiker dengan watermark logo/gambar transparan
await client.sendSticker(jid, './foto.png', {
  pack: 'Asaka Collection',
  author: 'Asaka',
  watermark: {
    type: 'image',
    image: './logo.png',
    opacity: 0.6,
    width: 70,
  },
});

// Pembuatan Buffer stiker secara langsung tanpa mengirim ke chat
import { makeSticker } from 'asaka-kilogram';

const stickerBuffer = await makeSticker(mediaBuffer, 'image/png', {
  pack: 'Asaka Collection',
  author: 'Asaka',
  aspect: '1:1',
  watermarkText: 'Asaka',
});

// Stiker dengan suara (Baileys v7.2.2+, format Ogg Opus / MP4 / M4A, maks. 1 MB & 30 detik)
await client.sendSticker(jid, './gambar.jpg', {
  pack: 'Asaka Collection',
  author: 'Asaka',
  sound: { url: './efek_suara.ogg' },
});

// Kirim daftar stiker secara berurutan dengan jeda aman
await client.sendPackSticker(jid, ['./stiker1.webp', './stiker2.webp']);
```

### Pesan Interaktif (`AIRich`, `Button`, `Carousel`, & `sendWebview`)

Dokumentasi lengkap komponen interaktif tersedia di [**Panduan Interactive Message Builder**](docs/MESSAGE_BUILDER.md).

```javascript
import { AIRich, Button, sendWebview } from 'asaka-kilogram';

// Pesan kaya dengan pembaruan konten secara langsung (live edit)
const rich = new AIRich(client.sock)
  .setTitle('Layanan Bantuan')
  .addText('Pilih kategori layanan yang Anda perlukan:')
  .setFooter('Asaka-KiloGram');

await rich.send(jid);

rich.addText('Daftar opsi telah diperbarui:', { id: 'info' });
rich.addSuggest(['Status Server', 'Dokumentasi', 'Kontak Admin']);
await rich.sendEdit();

// Tombol aksi interaktif
const btn = new Button(client.sock)
  .setBody('Silakan pilih tindakan di bawah ini:')
  .addReply('Mulai Sesi', 'act_start')
  .addCall('Hubungi Admin', '6281234567890');
await btn.send(jid);

// Render antarmuka HTML langsung di dalam pesan WhatsApp
await sendWebview(client.sock, jid, '<h1>Panel Informasi</h1><p>Konten HTML aktif.</p>', {
  title: 'Interactive View',
  quoted: m,
});
```

### Album Media & Sticker Pack Pihak Ketiga

```javascript
// Mengelompokkan beberapa gambar dan video ke dalam satu pesan album
await client.sendAlbum(jid, [
  { image: './foto1.jpg', caption: 'Dokumentasi 1' },
  { image: 'https://example.com/foto2.jpg', caption: 'Dokumentasi 2' },
  { video: './klip.mp4', caption: 'Rekaman Kegiatan' },
], { quoted: m });

// Mengirim paket stiker resmi lengkap dengan sampul dan metadata
await client.sendStickerPack(jid, {
  name: 'Asaka Official Pack',
  publisher: 'Asaka',
  description: 'Koleksi stiker resmi Asaka',
  cover: './cover.webp',
  stickers: [
    { data: './stiker1.webp' },
    { data: './stiker2.webp' },
    './stiker3.webp',
  ],
}, { quoted: m });
```

### Dokumen, Polling, & Kontak

```javascript
await client.sendDoc(jid, './laporan.pdf', 'Laporan.pdf', 'application/pdf', 'Dokumen laporan bulanan');

await client.sendPoll(jid, 'Jadwal pemeliharaan server:', [
  'Sabtu Malam',
  'Minggu Pagi',
], 1);

await client.sendContact(jid, {
  displayName: 'Asaka Support',
  phoneNumber: '6281234567890',
  organization: 'Asaka',
});
```

---

## Aksi Pesan & Chat

### Reaksi, Edit Pesan (Teks & Media), & Hapus Pesan

Method `editMessage` (beserta alias `messageEdit`) mendukung pembaruan pesan teks, penggantian media, maupun pengeditan *caption* media secara langsung tanpa mengunggah ulang berkas asli.

```javascript
await client.react(jid, m.key, '+1');
await client.unreact(jid, m.key);

// Edit pesan teks
await client.editMessage(jid, m.key, 'Teks pesan yang telah diperbarui.');

// Ganti gambar sekaligus memperbarui keterangan
await client.editMessage(jid, m.key, {
  image: './gambar_baru.jpg',
  caption: 'Gambar dan keterangan baru',
});

// Perbarui keterangan (caption) saja pada pesan media yang sudah terkirim
await client.editMessage(jid, m.key, {
  caption: 'Hanya memperbarui teks keterangan',
});

// Tarik pesan untuk semua orang
await client.deleteMessage(jid, m.key);
```

### Pin, Star, Mute, & Archive

```javascript
// Durasi pin dalam detik: 86400 (24 jam), 604800 (7 hari), 2592000 (30 hari)
await client.pinMessage(jid, m.key, 86400);
await client.unpinMessage(jid, m.key);

await client.starMessage(jid, m.key, true);

// Parameter [m] (lastMessages) wajib disertakan agar protokol chatModify aman
await client.muteChat(jid, 8 * 3600 * 1000, [m]);
await client.unmuteChat(jid, [m]);

await client.archiveChat(jid, [m]);
await client.unarchiveChat(jid, [m]);
```

---

## Resolusi Identitas (LID dan PN)

Baileys v7 menggunakan format identitas `@lid` pada grup. `Asaka-KiloGram` menyediakan utilitas ekstraksi dan resolusi dua arah otomatis:

```javascript
// Ekstraksi cepat (sinkron) dari objek pesan masuk
const sender = client.extractSender(m);
// { senderPn, senderLid, pnJid, lidJid, cleanPn, remoteJid, isGroup, isNewsletter, fromMe }

// Resolusi mendalam (asinkron) lengkap dengan pembacaan cache & repositori sinyal
const resolved = await client.resolveSender(m);

// Konversi manual nomor telepon <-> LID
const lid = await client.convertPn('6281234567890');
const pn = await client.convertLid('1234567890@lid');
const identity = await client.resolveIdentity('6281234567890');
```

---

## Manajemen Grup

Metadata grup disimpan dalam memori dengan TTL dan diperbarui secara otomatis setiap kali ada perubahan subjek, deskripsi, atau anggota grup.

```javascript
const metadata = await client.getGroupMetadata(groupJid);

const isUserAdmin = client.isParticipantAdmin(metadata, senderJid);
const isBotAdmin = client.isBotAdmin(metadata);

await client.groupAdd(groupJid, ['6281234567890@s.whatsapp.net']);
await client.groupKick(groupJid, ['6281234567890@s.whatsapp.net']);
await client.groupPromote(groupJid, ['6281234567890@s.whatsapp.net']);
await client.groupDemote(groupJid, ['6281234567890@s.whatsapp.net']);

await client.updateGroupSubject(groupJid, 'Nama Grup Baru');
await client.updateGroupDescription(groupJid, 'Deskripsi terbaru grup');
await client.updateGroupSetting(groupJid, 'announcement');

const inviteCode = await client.getGroupInviteCode(groupJid);
await client.revokeGroupInviteCode(groupJid);
await client.acceptGroupInvite('https://chat.whatsapp.com/xxxx');
```

---

## Referensi Method

| Kategori | Method | Keterangan |
| :--- | :--- | :--- |
| **Koneksi** | `connectWithPairing(number, opts)` | Autentikasi sesi menggunakan 8 digit kode pairing |
| | `connectWithQR(opts)` | Autentikasi sesi menggunakan QR Code di terminal |
| | `disconnect(reason)` | Menutup koneksi soket dan melepaskan *wake-lock* |
| | `getSocket()` | Mengambil instance `WASocket` Baileys aktif |
| | `getSocketStatus()` | Mengecek status siklus hidup soket Baileys aktif |
| **Wrapper & ViewOnce** | `unwrapMessage(m)` | Membuka bungkusan `ephemeralMessage`, `viewOnceMessage`, `viewOnceMessageV2` |
| | `parseMessage(m)` | Mengekstrak tipe, teks, flag `isViewOnce`/`isEphemeral`, dan *quoted* |
| | `extractViewOnce(m)` | Mengekstrak struktur pesan *View Once* dari pesan utama atau *quoted* |
| | `downloadViewOnce(m)` / `readViewOnce(m)` | Mengunduh `Buffer` dan metadata dari pesan *View Once* |
| | `sendViewOnce(jid, src, caption, opts)` | Mengirim gambar, video, atau audio sebagai pesan *View Once* |
| | `sendEphemeral(jid, content, expSeconds, opts)` | Mengirim pesan dengan waktu kedaluwarsa (*ephemeral*) |
| **Tools Media** | `getMediaInfo(src, opts)` / `inspectMedia(src)` | Mengecek FPS, rasio aspek, resolusi, durasi, codec, ukuran, dan tanggal media |
| | `compressImage(src, opts)` | Mengompres foto berdasarkan persentase dengan opsi pertahankan/ubah resolusi |
| | `compressVideo(src, opts)` | Mengompres video berdasarkan persentase, resolusi, dan codec H.264/H.265 |
| | `convertH265ToH264(src, opts)` | Mengonversi video H.265 (HEVC) menjadi H.264 |
| | `convertH264ToH265(src, opts)` | Mengonversi video H.264 menjadi H.265 (HEVC) |
| | `compressMedia(src, opts)` | Kompresi otomatis sesuai deteksi tipe gambar atau video |
| **Pesan & Media** | `sendText(jid, text, opts)` | Mengirim pesan teks |
| | `sendImg(jid, src, caption, opts)` | Mengirim gambar dari Buffer, path lokal, atau URL |
| | `sendVideo(jid, src, caption, opts)` | Mengirim video dengan dukungan auto-transcode H.264 |
| | `sendVoice(jid, src, opts)` | Mengirim rekaman suara PTT (Ogg/Opus mono) |
| | `sendAudio(jid, src, opts)` | Mengirim berkas audio standar |
| | `sendSticker(jid, src, opts)` | Membuat dan mengirim stiker WebP beserta EXIF |
| | `sendPackSticker(jid, arraySrc, opts)` | Mengirim sekumpulan stiker secara berurutan |
| | `sendAlbum(jid, items, opts)` | Mengirim album berisi beberapa gambar dan video |
| | `sendStickerPack(jid, packData, opts)` | Mengirim paket stiker pihak ketiga lengkap dengan sampul |
| | `sendWebview(jid, htmlPayload, opts)` | Mengirim tampilan HTML interaktif di dalam chat |
| | `sendDoc(jid, src, filename, mime, caption, opts)` | Mengirim lampiran dokumen |
| | `sendPoll(jid, name, options, count, opts)` | Mengirim pesan polling |
| | `sendContact(jid, contactData, opts)` | Mengirim kartu kontak (vCard) |
| | `sendStatus(content, statusJidList, opts)` | Mengunggah cerita status WhatsApp |
| | `downloadMediaMessage(message)` | Mengunduh lampiran media pesan menjadi `Buffer` (otomatis *unwrap*) |
| **Aksi Pesan** | `react(jid, key, emoji)` / `unreact(jid, key)` | Memberikan atau menghapus reaksi pada pesan |
| | `editMessage(jid, key, content, opts)` | Mengedit pesan teks, media, atau *caption* media |
| | `deleteMessage(jid, key)` | Menghapus pesan untuk semua orang |
| | `pinMessage(jid, key, durationSeconds)` | Menyematkan pesan di dalam obrolan |
| | `unpinMessage(jid, key)` | Melepas sematan pesan |
| | `starMessage(jid, key, star)` | Menandai atau melepas tanda bintang pesan |
| **Chat & Privasi** | `muteChat(jid, durationMs, lastMsgs)` | Membisukan notifikasi obrolan |
| | `unmuteChat(jid, lastMsgs)` | Mengaktifkan kembali notifikasi obrolan |
| | `archiveChat(jid, lastMsgs)` | Mengarsipkan obrolan |
| | `unarchiveChat(jid, lastMsgs)` | Membuka arsip obrolan |
| | `blockUser(jid)` / `unblockUser(jid)` | Memblokir atau membuka blokir pengguna |
| | `fetchPrivacySettings()` | Mengambil konfigurasi privasi akun |
| **Chat Assignment** | `getAgents()` / `getAssignedChats(agent)` | Mengambil daftar agen WhatsApp Business dan chat yang ditugaskan |
| | `getChatAssignment(jid)` | Melihat agen yang menangani suatu chat |
| | `assignChat(jid, agent)` / `unassignChat(jid)` | Menugaskan atau melepas penugasan chat ke agen |
| **Identitas** | `extractSender(m)` / `resolveSender(m)` | Mengekstrak dan meresolusi identitas pengirim pesan |
| | `convertPn(pnJidOrNumber)` | Mengonversi nomor telepon ke JID LID |
| | `convertLid(lidJid)` | Mengonversi JID LID ke nomor telepon |
| | `resolveIdentity(jidOrNumber)` | Resolusi lengkap PN dan LID |
| **Grup** | `getGroupMetadata(jid, forceRefresh)` | Mengambil metadata grup dari cache atau jaringan |
| | `isParticipantAdmin(metadata, jid)` | Memeriksa status admin peserta (mendukung PN dan LID) |
| | `isBotAdmin(metadata)` | Memeriksa apakah akun bot berstatus admin grup |
| | `groupAdd` / `groupKick` / `groupPromote` / `groupDemote` | Mengelola keanggotaan dan hak admin peserta grup |
| | `updateGroupSubject` / `updateGroupDescription` | Mengubah nama atau deskripsi grup |
| | `getGroupInviteCode` / `revokeGroupInviteCode` | Mengambil atau mengatur ulang tautan undangan grup |
| | `acceptGroupInvite(code)` | Bergabung ke grup melalui kode atau tautan undangan |

---

## Arsitektur & Catatan Teknis

- **Inti Baileys v7.2**: Menggunakan `@whiskeysockets/baileys` versi `^7.2.2` dengan *lifecycle* koneksi `autoConnect: false` (`sock.connect()` / `sock.destroy()`), pencocokan `fromMe` pada `getMessage`, serta dukungan opsional `useSqliteAuthState` dan `migrateAuthState`.
- **Integrasi Termux Wake-Lock**: Saat mendeteksi lingkungan Android Termux, library secara otomatis menjalankan `termux-wake-lock` dan mengirim *presence heartbeat* berkala agar proses tidak dihentikan oleh *Android Doze* atau *carrier NAT timeout*.
- **Tanpa Kompilasi Native (`node-gyp`)**: Seluruh pemrosesan media (stiker, kompresi foto/video, konversi H.265/H.264, dan pembacaan metadata) berbasis FFmpeg/FFprobe sistem sehingga berjalan stabil di arsitektur ARM64 (Termux) maupun x86_64.
- **Penanganan Pairing Handshake 401**: Membedakan penutupan soket sementara (kode `401` saat sinkronisasi awal *companion device*) dari pencabutan sesi permanen, sehingga kredensial yang baru dibuat tidak terhapus secara keliru.

---

## Penafian & Lisensi

Dirilis di bawah lisensi [**MIT License**](LICENSE) &copy; 2026 **Asaka**.  
Modul *Interactive Message Builder* (`src/builder/MessageBuilder.js`) menyertakan atribusi dan ketentuan lisensi asli dari pembuatnya (**NIXCODE / Nixel**).

**Penafian**: Proyek ini merupakan pustaka independen dan tidak berafiliasi dengan, disponsori, atau didukung oleh WhatsApp Inc. maupun Meta Platforms, Inc. Gunakan secara bertanggung jawab dan patuhi ketentuan layanan yang berlaku.
