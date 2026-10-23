<div align="center">

# PANDUAN INTERACTIVE MESSAGE BUILDER

**Dokumentasi Komponen `AIRich`, `Button`, `ButtonV2`, `Carousel`, dan `HTML Webview`**  
Bagian dari pustaka [**Asaka-KiloGram**](../README.md)

[**Import Modul**](#import-modul) &middot;
[**Alur Kerja Live Edit (`AIRich`)**](#contoh-lengkap-alur-kerja-airich-live-edit) &middot;
[**Button & List Builder**](#button--buttonv2-builder) &middot;
[**Carousel Builder**](#carousel-builder) &middot;
[**HTML Webview**](#html-webview-interaktif)

</div>

---

## Import Modul

`Asaka-KiloGram` mengekspor antarmuka pembangun pesan interaktif untuk menyusun respons kaya (*rich layout*), tombol interaktif, kartu geser horizontal (*carousel*), blok kode, tabel data, widget, serta *HTML Webview*.

```javascript
import {
  AIRich,
  Button,
  ButtonV2,
  Carousel,
  Toolkit,
  sendWebview,
} from 'asaka-kilogram';
```

---

## Contoh Lengkap Alur Kerja `AIRich` (Live Edit)

Contoh di bawah ini memperlihatkan cara membuat satu pesan `AIRich` yang diperbarui secara bertahap menggunakan `sendEdit()`, termasuk penggunaan *loading placeholder*, penyisipan blok kode, tabel, penggabungan item dari instance terpisah (*HScroll*), dan penghapusan bagian sementara.

```javascript
import { BaileysConnection, AIRich } from 'asaka-kilogram';
import { delay } from '@whiskeysockets/baileys';

const client = new BaileysConnection({ sessionName: 'session' });
await client.connectWithPairing('6281234567890');

client.on('messages.upsert', async ({ messages }) => {
  const m = messages[0];
  if (!m.message || m.key.fromMe) return;

  const jid = m.key.remoteJid;
  const text = m.message.conversation || m.message.extendedTextMessage?.text;

  if (text === '!tour') {
    const conn = client.sock;

    const rich = new AIRich(conn)
      .setTitle('Interactive Message Builder')
      .addText('Selamat datang di demonstrasi **Interactive Message Builder**.', { id: 'intro' })
      .setFooter('Asaka-KiloGram');

    await rich.send(jid);
    await delay(1500);

    rich.addText('Seluruh bagian di bawah ini ditambahkan dan diperbarui langsung di dalam pesan yang sama.', {
      insertAt: 'intro',
      id: 'welcome',
    });
    rich.addSuggest(['Mulai Tour', 'Fitur Rich', 'Bantuan']);

    await rich.sendEdit();
    await delay(1800);

    // Menampilkan status memuat (loading state) sebelum media selesai disiapkan
    rich.addText('Contoh status memuat untuk gambar dan video:', {
      insertAt: 'welcome',
      id: 'loading_intro',
    });

    await rich.sendEdit();
    await delay(1500);

    rich.addImage('', {
      status: 'GENERATING',
      update_text: 'Sedang menyiapkan gambar...',
      insertAt: 'loading_intro',
      id: 'image1',
    });

    await rich.sendEdit();
    await delay(2500);

    rich.addImage('https://images.unsplash.com/photo-1579546929518-9e396f3cc809?w=500', {
      replace: 'image1',
    });

    await rich.sendEdit();
    await delay(2000);

    rich.addText('Transisi pemuatan yang sama juga berlaku untuk elemen video.', {
      insertAt: 'image1',
      id: 'video_intro',
    });

    await rich.sendEdit();
    await delay(1500);

    rich.addVideo('', {
      status: 'GENERATING',
      estimatedTime: 3000,
      insertAt: 'video_intro',
      id: 'video1',
    });

    await rich.sendEdit();
    await delay(3000);

    rich.addVideo('https://sample-videos.com/video321/mp4/720/big_buck_bunny_720p_1mb.mp4', {
      replace: 'video1',
    });

    await rich.sendEdit();
    await delay(2000);

    // Menyisipkan blok kode dengan penyorotan sintaks
    rich.addText('Contoh blok kode dengan penyorotan sintaks:', {
      insertAt: 'video1',
      id: 'code_intro',
    });

    await rich.sendEdit();
    await delay(1200);

    rich.addCode(
      'javascript',
      `function sapa(nama) {\n  return \`Halo, \${nama}.\`;\n}\n\nconsole.log(sapa('Pengguna'));`,
      { insertAt: 'code_intro', id: 'code1' }
    );

    await rich.sendEdit();
    await delay(2000);

    // Menyisipkan tabel data
    rich.addText('Contoh tabel data:', {
      insertAt: 'code1',
      id: 'table_intro',
    });

    await rich.sendEdit();
    await delay(1200);

    rich.addTable(
      [
        ['Komponen', 'Fungsi'],
        ['BaileysConnection', 'Manajemen Soket & Sesi'],
        ['AIRich', 'Pesan Interaktif Dinamis'],
      ],
      {
        insertAt: 'table_intro',
        id: 'table1',
      }
    );

    await rich.sendEdit();
    await delay(2000);

    // Menggabungkan item dari instance AIRich terpisah ke dalam tata letak HScroll
    rich.addText('Item juga dapat disusun di instance terpisah lalu digabungkan menggunakan tata letak HScroll:', {
      insertAt: 'table1',
      id: 'mix_intro',
    });

    await rich.sendEdit();
    await delay(1800);

    const subItems = new AIRich(conn)
      .addProduct({
        title: 'Layanan Otomatisasi Bot',
        brand: 'Asaka',
        price: 'Open Source',
        product_url: 'https://example.com/product',
        image_url: 'https://images.unsplash.com/photo-1579546929518-9e396f3cc809?w=500',
      })
      .addPost({
        profile: 'https://images.unsplash.com/photo-1535713875002-d1d0cf377fde?w=100',
        title: 'Arsitektur Modular',
        username: 'asaka.dev',
        verified: true,
        caption: 'Disusun secara terpisah lalu digabungkan ke pesan utama.',
        thumbnail: 'https://images.unsplash.com/photo-1579546929518-9e396f3cc809?w=500',
        url: 'https://example.com/post',
        source_app: 'INSTAGRAM',
      })
      .addReels({
        profile: 'https://images.unsplash.com/photo-1535713875002-d1d0cf377fde?w=100',
        username: 'asaka.dev',
        thumbnail: 'https://images.unsplash.com/photo-1579546929518-9e396f3cc809?w=500',
        url: 'https://example.com/reel',
        verified: true,
      }).items;

    rich.addSection(AIRich.newLayout('HScroll', subItems), {
      insertAt: 'mix_intro',
      id: 'mixed_items',
    });

    await rich.sendEdit();
    await delay(3000);

    rich.addTip(
      'Kartu Produk, Post, dan Reels di atas diekstrak melalui properti .items dan dimasukkan lewat .addSection().',
      { insertAt: 'mixed_items', id: 'mix_explain' }
    );

    await rich.sendEdit();
    await delay(2500);

    // Menambahkan kartu sumber referensi (Source Cards)
    rich.addSource(
      [
        {
          icon: 'https://images.unsplash.com/photo-1535713875002-d1d0cf377fde?w=100',
          url: 'https://example.com/docs',
          title: 'Dokumentasi Teknis',
          subtitle: 'Referensi API Asaka-KiloGram',
        },
      ],
      {
        insertAt: 'mix_explain',
        id: 'source1',
      }
    );

    await rich.sendEdit();
    await delay(1800);

    // Menambahkan widget aksi cepat dan tombol footer
    rich.addWidget(
      {
        title: 'Aksi Cepat',
        sections: [],
        actions: [
          {
            label: 'Informasi Lanjutan',
            kind: 'OTHER',
            state: 'PENDING',
            id: 'info_action',
          },
        ],
      },
      {
        insertAt: 'source1',
        id: 'widget1',
      }
    );

    rich.addFooterAction(
      {
        text: 'Buka Repositori',
        url: 'https://github.com/SakanaaDesuKa/Asaka-KiloGram',
      },
      {
        id: 'footer1',
      }
    );

    await rich.sendEdit();
    await delay(2000);

    // Menambahkan dan menghapus elemen sementara secara dinamis
    rich.addMetadata(
      'Catatan sementara ini akan dihapus pada pembaruan berikutnya.',
      { id: 'temp_note', insertAt: 'source1' }
    );

    await rich.sendEdit();
    await delay(2500);

    rich.delete('temp_note');
    rich.addText(
      'Demonstrasi selesai. Seluruh elemen di atas diperbarui secara langsung dalam satu pesan.',
      { insertAt: 'widget1', id: 'final' }
    );

    await rich.sendEdit();
  }
});
```

---

## Button & ButtonV2 Builder

Digunakan untuk menyusun pesan dengan tombol balasan cepat (*Quick Reply*), panggilan telepon, tautan eksternal, maupun menu pilihan daftar (*Single Select List*).

```javascript
import { Button } from 'asaka-kilogram';

const btn = new Button(client.sock)
  .setBody('Silakan pilih layanan yang ingin diakses:')
  .setFooter('Asaka-KiloGram')
  .addReply('Cek Status', 'id_status')
  .addReply('Panduan Pengguna', 'id_guide')
  .addCall('Hubungi Dukungan', '6281234567890');

btn.addSelection('Buka Daftar Layanan')
  .makeSection('Utilitas Server')
  .makeRow('', 'Monitor Sistem', 'Menampilkan penggunaan CPU dan memori', 'row_monitor')
  .makeRow('', 'Manajemen Sesi', 'Memeriksa status koneksi perangkat', 'row_session');

await btn.send(jid);
```

---

## Carousel Builder

Digunakan untuk menampilkan deretan kartu geser horizontal (*Horizontal Cards*), masing-masing dilengkapi gambar header, teks deskripsi, dan tombol aksi.

```javascript
import { Carousel, Button } from 'asaka-kilogram';

const carousel = new Carousel(client.sock)
  .setBody('Daftar Paket Layanan:');

const card1 = new Button(client.sock)
  .setImage('https://images.unsplash.com/photo-1579546929518-9e396f3cc809?w=500')
  .setBody('Paket Standar: Integrasi Bot & Webhook')
  .setFooter('Paket 01')
  .addReply('Pilih Paket 01', 'select_1');

const card2 = new Button(client.sock)
  .setImage('https://images.unsplash.com/photo-1579546929518-9e396f3cc809?w=500')
  .setBody('Paket Enterprise: Multi-Sesi & Antrean Prioritas')
  .setFooter('Paket 02')
  .addReply('Pilih Paket 02', 'select_2');

const builtCard1 = await card1.build(jid);
const builtCard2 = await card2.build(jid);

carousel.addCard([
  builtCard1.message.interactiveMessage,
  builtCard2.message.interactiveMessage,
]);

await carousel.send(jid);
```

---

## HTML Webview Interaktif

`Asaka-KiloGram` mendukung pengiriman antarmuka **HTML Webview** langsung di dalam ruang obrolan WhatsApp tanpa memicu peringatan unduhan lampiran. Fitur ini dapat dimanfaatkan untuk membuat *mini-app* seperti kalkulator, formulir input, atau dasbor ringkas berbasis HTML, CSS, dan JavaScript.

### 1. Menggunakan Fungsi Helper `sendWebview`

```javascript
import { sendWebview } from 'asaka-kilogram';

const htmlKalkulator = `<!DOCTYPE html>
<html>
<head>
  <meta name="viewport" content="width=device-width, initial-scale=1.0">
  <style>
    * { box-sizing: border-box; -webkit-tap-highlight-color: transparent; }
    body { margin: 0; background: #0f172a; font-family: sans-serif; color: #f8fafc; padding: 16px; }
    .calc { max-width: 320px; margin: auto; background: #1e293b; border-radius: 12px; padding: 16px; }
    .screen { background: #0f172a; border-radius: 8px; padding: 14px; font-size: 24px; text-align: right; margin-bottom: 12px; }
    .grid { display: grid; grid-template-columns: repeat(4, 1fr); gap: 8px; }
    button { padding: 12px; font-size: 18px; border: none; border-radius: 8px; background: #334155; color: #f8fafc; cursor: pointer; }
    button:active { background: #475569; }
    button.op { background: #0284c7; }
  </style>
</head>
<body>
  <div class="calc">
    <div class="screen" id="disp">0</div>
    <div class="grid">
      <button onclick="clearDisp()">C</button>
      <button onclick="press('/')">/</button>
      <button onclick="press('*')">*</button>
      <button onclick="del()">DEL</button>
      <button onclick="press('7')">7</button>
      <button onclick="press('8')">8</button>
      <button onclick="press('9')">9</button>
      <button class="op" onclick="press('-')">-</button>
      <button onclick="press('4')">4</button>
      <button onclick="press('5')">5</button>
      <button onclick="press('6')">6</button>
      <button class="op" onclick="press('+')">+</button>
      <button onclick="press('1')">1</button>
      <button onclick="press('2')">2</button>
      <button onclick="press('3')">3</button>
      <button class="op" onclick="calc()">=</button>
      <button onclick="press('0')" style="grid-column: span 2;">0</button>
      <button onclick="press('.')">.</button>
    </div>
  </div>
  <script>
    let val = '0';
    function update() { document.getElementById('disp').innerText = val; }
    function press(k) { if (val === '0' && k !== '.') val = k; else val += k; update(); }
    function clearDisp() { val = '0'; update(); }
    function del() { val = val.length > 1 ? val.slice(0, -1) : '0'; update(); }
    function calc() { try { val = String(eval(val)); } catch { val = 'Error'; } update(); }
  </script>
</body>
</html>`;

await sendWebview(client.sock, jid, htmlKalkulator, {
  title: 'Kalkulator Interaktif Asaka',
  quoted: m,
});
```

### 2. Menggunakan `AIRich` Builder (`addWebView` / `addHtml`)

```javascript
import { AIRich } from 'asaka-kilogram';

const rich = new AIRich(client.sock, { unsupportedTypeAlert: false })
  .setTitle('Widget Informasi')
  .addWebView('<h2>Status Sistem</h2><p>Seluruh layanan berjalan normal.</p>')
  .setFooter('Asaka-KiloGram');

// Opsi bypassDownload: false diperlukan agar tampilan webview dirender tanpa peringatan unduhan
await rich.send(jid, {
  quoted: m,
  bypassDownload: false,
  forwarded: true,
});
```
