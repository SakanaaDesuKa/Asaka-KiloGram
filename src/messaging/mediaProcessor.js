import fs from 'fs';
import path from 'path';
import { spawn } from 'child_process';
import crypto from 'crypto';
import webp from 'node-webpmux';
import { logger as defaultLogger } from '../core/logger.js';
import { makeSticker } from './stickerLib.js';

const localTmpDir = path.resolve(process.cwd(), 'tmp');
process.env.TMPDIR = localTmpDir;
process.env.TEMP = localTmpDir;
process.env.TMP = localTmpDir;

const DEFAULT_TMP_CLEANUP_INTERVAL_MS = 10 * 60 * 1000;

const RESOLUTION_PRESETS = {
  '2160p': 2160,
  '4k': 2160,
  '1440p': 1440,
  '2k': 1440,
  '1080p': 1080,
  'fhd': 1080,
  '720p': 720,
  'hd': 720,
  '480p': 480,
  'sd': 480,
  '360p': 360,
  '240p': 240,
};

function gcd(a, b) {
  let x = Math.abs(Math.round(a)) || 0;
  let y = Math.abs(Math.round(b)) || 0;
  while (y) {
    const t = y;
    y = x % y;
    x = t;
  }
  return x || 1;
}

export function formatBytes(bytes) {
  const num = Number(bytes) || 0;
  if (num <= 0) return '0 B';
  const units = ['B', 'KB', 'MB', 'GB', 'TB'];
  const idx = Math.min(Math.floor(Math.log(num) / Math.log(1024)), units.length - 1);
  const val = num / Math.pow(1024, idx);
  return `${val.toFixed(idx === 0 ? 0 : 2)} ${units[idx]}`;
}

export function formatDuration(seconds) {
  const sec = Number(seconds);
  if (!Number.isFinite(sec) || sec <= 0) return '00:00';
  const hrs = Math.floor(sec / 3600);
  const mins = Math.floor((sec % 3600) / 60);
  const secs = Math.floor(sec % 60);
  const ms = Math.round((sec - Math.floor(sec)) * 100);
  const pad = (n) => String(n).padStart(2, '0');
  const base = hrs > 0 ? `${pad(hrs)}:${pad(mins)}:${pad(secs)}` : `${pad(mins)}:${pad(secs)}`;
  return ms > 0 ? `${base}.${pad(ms)}` : base;
}

function formatBitrate(bps) {
  const num = Number(bps) || 0;
  if (num <= 0) return '0 bps';
  if (num >= 1_000_000) return `${(num / 1_000_000).toFixed(2)} Mbps`;
  if (num >= 1_000) return `${(num / 1_000).toFixed(0)} kbps`;
  return `${num} bps`;
}

function computeAspectRatio(width, height, rawDar) {
  if (rawDar && typeof rawDar === 'string' && rawDar !== '0:1' && rawDar !== 'N/A' && rawDar.includes(':')) {
    return rawDar;
  }
  if (!width || !height) return null;
  const divisor = gcd(width, height);
  return `${Math.round(width / divisor)}:${Math.round(height / divisor)}`;
}

function parseFrameRate(rateStr) {
  if (!rateStr || typeof rateStr !== 'string') return 0;
  if (rateStr.includes('/')) {
    const [num, den] = rateStr.split('/').map(Number);
    if (num && den) return Number((num / den).toFixed(2));
    return 0;
  }
  const parsed = Number(rateStr);
  return Number.isFinite(parsed) ? Number(parsed.toFixed(2)) : 0;
}

function detectMagicMime(buf) {
  if (!Buffer.isBuffer(buf) || buf.length < 4) {
    return { mimeType: 'application/octet-stream', ext: 'bin', mediaType: 'unknown' };
  }
  if (buf[0] === 0xff && buf[1] === 0xd8 && buf[2] === 0xff) {
    return { mimeType: 'image/jpeg', ext: 'jpg', mediaType: 'image' };
  }
  if (buf[0] === 0x89 && buf[1] === 0x50 && buf[2] === 0x4e && buf[3] === 0x47) {
    return { mimeType: 'image/png', ext: 'png', mediaType: 'image' };
  }
  if (buf.slice(0, 3).toString('ascii') === 'GIF') {
    return { mimeType: 'image/gif', ext: 'gif', mediaType: 'image' };
  }
  if (buf.slice(0, 4).toString('ascii') === 'RIFF' && buf.slice(8, 12).toString('ascii') === 'WEBP') {
    return { mimeType: 'image/webp', ext: 'webp', mediaType: 'image' };
  }
  if (buf.slice(0, 4).toString('ascii') === 'RIFF' && buf.slice(8, 12).toString('ascii') === 'WAVE') {
    return { mimeType: 'audio/wav', ext: 'wav', mediaType: 'audio' };
  }
  if (buf.slice(0, 4).toString('ascii') === 'OggS') {
    return { mimeType: 'audio/ogg', ext: 'ogg', mediaType: 'audio' };
  }
  if (buf.slice(0, 4).toString('ascii') === 'fLaC') {
    return { mimeType: 'audio/flac', ext: 'flac', mediaType: 'audio' };
  }
  if (buf.slice(0, 3).toString('ascii') === 'ID3' || (buf[0] === 0xff && (buf[1] & 0xe0) === 0xe0)) {
    return { mimeType: 'audio/mpeg', ext: 'mp3', mediaType: 'audio' };
  }
  if (buf.length >= 12 && buf.slice(4, 8).toString('ascii') === 'ftyp') {
    const brand = buf.slice(8, 12).toString('ascii').trim().toLowerCase();
    if (brand === 'avif' || brand === 'avis') {
      return { mimeType: 'image/avif', ext: 'avif', mediaType: 'image' };
    }
    if (brand === 'm4a' || brand === 'M4A ') {
      return { mimeType: 'audio/mp4', ext: 'm4a', mediaType: 'audio' };
    }
    return { mimeType: 'video/mp4', ext: 'mp4', mediaType: 'video' };
  }
  if (buf[0] === 0x1a && buf[1] === 0x45 && buf[2] === 0xdf && buf[3] === 0xa3) {
    return { mimeType: 'video/webm', ext: 'webm', mediaType: 'video' };
  }
  return { mimeType: 'application/octet-stream', ext: 'bin', mediaType: 'unknown' };
}

export class MediaProcessor {
  constructor(options = {}) {
    this.logger = options.logger || defaultLogger;
    this.tmpDir = options.tmpDir ? path.resolve(options.tmpDir) : localTmpDir;
    this.defaultPack = options.pack || 'Asaka-KiloGram';
    this.defaultAuthor = options.author || 'Asaka';

    const envAutoClean = process.env.AUTO_CLEAN_TMP;
    this.autoCleanTmp =
      options.autoCleanTmp !== undefined
        ? Boolean(options.autoCleanTmp)
        : envAutoClean !== undefined
          ? envAutoClean !== 'false' && envAutoClean !== '0'
          : true;

    const envInterval = Number(process.env.TMP_CLEANUP_INTERVAL_MS);
    this.tmpCleanupIntervalMs =
      (options.tmpCleanupMinutes ? Number(options.tmpCleanupMinutes) * 60_000 : null) ||
      Number(options.tmpCleanupIntervalMs) ||
      (envInterval > 0 ? envInterval : DEFAULT_TMP_CLEANUP_INTERVAL_MS);

    this.cleanupTimer = null;
    this.ensureTmpDir();

    if (this.autoCleanTmp) {
      this.startAutoCleanTmp(this.tmpCleanupIntervalMs);
    }
  }

  // Force OS and child processes (FFmpeg/Sharp/Node) to use the local project tmp directory.
  ensureTmpDir() {
    process.env.TMPDIR = this.tmpDir;
    process.env.TEMP = this.tmpDir;
    process.env.TMP = this.tmpDir;

    if (!fs.existsSync(this.tmpDir)) {
      fs.mkdirSync(this.tmpDir, { recursive: true });
    }
  }

  startAutoCleanTmp(intervalMs = this.tmpCleanupIntervalMs) {
    this.stopAutoCleanTmp();
    const resolvedInterval = Number(intervalMs) > 0 ? Number(intervalMs) : DEFAULT_TMP_CLEANUP_INTERVAL_MS;
    this.tmpCleanupIntervalMs = resolvedInterval;
    this.autoCleanTmp = true;

    this.cleanupTimer = setInterval(() => {
      const removed = this.cleanupAllTmp();
      if (removed > 0) {
        this.logger.debug('MEDIA', `Auto-cleanup tmp menghapus ${removed} berkas sementara.`);
      }
    }, resolvedInterval);

    if (this.cleanupTimer.unref) {
      this.cleanupTimer.unref();
    }
  }

  stopAutoCleanTmp() {
    if (this.cleanupTimer) {
      clearInterval(this.cleanupTimer);
      this.cleanupTimer = null;
    }
    this.autoCleanTmp = false;
  }

  configureTmpCleanup(config = {}) {
    if (typeof config === 'boolean') {
      if (config) {
        this.startAutoCleanTmp(this.tmpCleanupIntervalMs);
      } else {
        this.stopAutoCleanTmp();
      }
      return;
    }

    const interval =
      (config.minutes ? Number(config.minutes) * 60_000 : null) ||
      Number(config.intervalMs || config.tmpCleanupIntervalMs) ||
      this.tmpCleanupIntervalMs;

    if (config.enabled === false || config.autoCleanTmp === false) {
      this.stopAutoCleanTmp();
    } else {
      this.startAutoCleanTmp(interval);
    }
  }

  getTmpFilePath(extension = 'tmp') {
    this.ensureTmpDir();
    const ext = extension.startsWith('.') ? extension.slice(1) : extension;
    const randomName = `kilogram_${Date.now()}_${crypto.randomBytes(4).toString('hex')}.${ext}`;
    return path.join(this.tmpDir, randomName);
  }

  async cleanupTmpFile(filePath) {
    if (!filePath) return;
    try {
      if (fs.existsSync(filePath)) {
        await fs.promises.unlink(filePath);
      }
    } catch (err) {
      this.logger.debug('SISTEM', `Gagal membersihkan file tmp ${filePath}: ${err.message}`);
    }
  }

  cleanupAllTmp(maxAgeMs = 0) {
    let removedCount = 0;
    try {
      if (fs.existsSync(this.tmpDir)) {
        const now = Date.now();
        const files = fs.readdirSync(this.tmpDir);
        for (const file of files) {
          const fullPath = path.join(this.tmpDir, file);
          try {
            if (maxAgeMs > 0) {
              const stat = fs.statSync(fullPath);
              if (now - stat.mtimeMs < maxAgeMs) continue;
            }
            fs.unlinkSync(fullPath);
            removedCount++;
          } catch {}
        }
      }
    } catch (err) {
      this.logger.debug('SISTEM', `Error membersihkan folder tmp: ${err.message}`);
    }
    return removedCount;
  }

  async toBuffer(source) {
    if (!source) {
      throw new Error('Sumber media tidak boleh kosong.');
    }

    if (Buffer.isBuffer(source)) {
      return source;
    }

    if (typeof source === 'string') {
      const trimmed = source.trim();

      if (/^https?:\/\//i.test(trimmed)) {
        const response = await fetch(trimmed, {
          headers: {
            'User-Agent': 'Mozilla/5.0 (Linux; Android 10; Mobile) AppleWebKit/537.36 Chrome/120.0.0.0',
          },
        });
        if (!response.ok) {
          throw new Error(`Gagal mengunduh media dari URL: HTTP ${response.status} ${response.statusText}`);
        }
        const arrayBuf = await response.arrayBuffer();
        return Buffer.from(arrayBuf);
      }

      const resolved = path.isAbsolute(trimmed) ? trimmed : path.join(process.cwd(), trimmed);
      if (fs.existsSync(resolved)) {
        return await fs.promises.readFile(resolved);
      }

      if (trimmed.startsWith('data:')) {
        const base64Part = trimmed.split(',')[1];
        return Buffer.from(base64Part, 'base64');
      }

      if (/^[A-Za-z0-9+/=]+$/.test(trimmed) && trimmed.length > 100) {
        return Buffer.from(trimmed, 'base64');
      }
    }

    throw new Error('Format sumber media tidak dikenali (harus Buffer, path lokal, atau URL).');
  }

  runProcess(command, args) {
    return new Promise((resolve, reject) => {
      const proc = spawn(command, args);
      let stdout = '';
      let stderr = '';

      proc.stdout.on('data', (data) => {
        stdout += data.toString();
      });

      proc.stderr.on('data', (data) => {
        stderr += data.toString();
      });

      proc.on('error', (err) => {
        reject(new Error(`Gagal menjalankan ${command}: ${err.message}`));
      });

      proc.on('close', (code) => {
        if (code === 0) {
          resolve({ stdout, stderr });
        } else {
          reject(new Error(`${command} keluar dengan kode ${code}: ${stderr.slice(-300)}`));
        }
      });
    });
  }

  async probeVideoCodec(filePath) {
    try {
      const { stdout } = await this.runProcess('ffprobe', [
        '-v',
        'error',
        '-select_streams',
        'v:0',
        '-show_entries',
        'stream=codec_name',
        '-of',
        'default=noprint_wrappers=1:nokey=1',
        filePath,
      ]);
      return stdout.trim().toLowerCase();
    } catch (err) {
      this.logger.debug('MSG', `ffprobe gagal membaca codec: ${err.message}`);
      return 'unknown';
    }
  }

  // Extract comprehensive file, stream, codec, aspect ratio, FPS, duration, and date metadata via ffprobe.
  async getMediaInfo(source, options = {}) {
    let filePath = null;
    let isTempFile = false;
    let fileStat = null;
    let fileName = options.fileName || null;
    let buffer = null;

    if (typeof source === 'string' && !/^https?:\/\//i.test(source.trim()) && !source.trim().startsWith('data:')) {
      const resolved = path.isAbsolute(source.trim())
        ? source.trim()
        : path.join(process.cwd(), source.trim());
      if (fs.existsSync(resolved)) {
        filePath = resolved;
        fileStat = await fs.promises.stat(resolved);
        fileName = fileName || path.basename(resolved);
        buffer = await fs.promises.readFile(resolved);
      }
    }

    if (!buffer) {
      buffer = await this.toBuffer(source);
      if (typeof source === 'string' && /^https?:\/\//i.test(source.trim())) {
        try {
          const urlObj = new URL(source.trim());
          fileName = fileName || path.basename(urlObj.pathname) || null;
        } catch {}
      }
    }

    const magic = detectMagicMime(buffer);
    const ext = (fileName && path.extname(fileName).slice(1).toLowerCase()) || magic.ext;
    fileName = fileName || `media_${Date.now()}.${ext}`;

    if (!filePath) {
      filePath = this.getTmpFilePath(ext);
      isTempFile = true;
      await fs.promises.writeFile(filePath, buffer);
    }

    try {
      let probeData = { streams: [], format: {} };
      try {
        const { stdout } = await this.runProcess('ffprobe', [
          '-v',
          'quiet',
          '-print_format',
          'json',
          '-show_format',
          '-show_streams',
          filePath,
        ]);
        probeData = JSON.parse(stdout || '{}');
      } catch {}

      const streams = Array.isArray(probeData.streams) ? probeData.streams : [];
      const format = probeData.format || {};
      const videoStream = streams.find((s) => s.codec_type === 'video') || null;
      const audioStream = streams.find((s) => s.codec_type === 'audio') || null;

      let webpMeta = null;
      if (magic.mimeType === 'image/webp') {
        try {
          const wpImg = new webp.Image();
          await wpImg.load(filePath);
          const frameCount = wpImg.hasAnim && Array.isArray(wpImg.frames) ? wpImg.frames.length : 1;
          const totalDelayMs =
            wpImg.hasAnim && Array.isArray(wpImg.frames)
              ? wpImg.frames.reduce((sum, f) => sum + (Number(f.delay) || 66), 0)
              : 0;
          const durationSec = totalDelayMs > 0 ? totalDelayMs / 1000 : 0;
          const computedFps = durationSec > 0 ? Number((frameCount / durationSec).toFixed(2)) : 0;
          let stickerTags = {};
          if (wpImg.exif && wpImg.exif.length > 22) {
            try {
              stickerTags = JSON.parse(wpImg.exif.slice(22).toString('utf8'));
            } catch {}
          }
          webpMeta = {
            width: wpImg.width || null,
            height: wpImg.height || null,
            hasAnim: Boolean(wpImg.hasAnim && frameCount > 1),
            hasAlpha: Boolean(wpImg.hasAlpha),
            totalFrames: frameCount,
            durationSeconds: durationSec,
            fps: computedFps,
            stickerTags,
          };
        } catch {}
      }

      const width = Number(videoStream?.width) || webpMeta?.width || null;
      const height = Number(videoStream?.height) || webpMeta?.height || null;
      const resolution = width && height ? `${width}x${height}` : null;
      const aspectRatio = computeAspectRatio(width, height, videoStream?.display_aspect_ratio);

      let mediaType = magic.mediaType;
      if (mediaType === 'unknown') {
        const fmtName = String(format.format_name || '').toLowerCase();
        if (fmtName.includes('image') || fmtName.includes('png') || fmtName.includes('webp') || fmtName.includes('jpeg')) {
          mediaType = 'image';
        } else if (videoStream && audioStream) {
          mediaType = 'video';
        } else if (audioStream && !videoStream) {
          mediaType = 'audio';
        } else if (videoStream) {
          mediaType = Number(format.duration) > 0.1 ? 'video' : 'image';
        }
      }

      const isImage = mediaType === 'image' && !webpMeta?.hasAnim;
      const fps = webpMeta?.hasAnim
        ? webpMeta.fps
        : !isImage && videoStream
          ? parseFrameRate(videoStream.avg_frame_rate !== '0/0' ? videoStream.avg_frame_rate : videoStream.r_frame_rate)
          : 0;
      const totalFrames = webpMeta
        ? webpMeta.totalFrames
        : Number(videoStream?.nb_frames) || (isImage ? 1 : 0);

      const rawDuration = webpMeta?.hasAnim
        ? webpMeta.durationSeconds
        : Number(format.duration || videoStream?.duration || audioStream?.duration) || 0;
      const durationSeconds = isImage && rawDuration <= 0.08 ? 0 : rawDuration;
      const sizeBytes = fileStat ? fileStat.size : buffer.length;
      const bitrate =
        !isImage &&
        (Number(format.bit_rate || videoStream?.bit_rate || audioStream?.bit_rate) ||
          (durationSeconds > 0 ? Math.round((sizeBytes * 8) / durationSeconds) : 0)) ||
        0;

      const videoCodec = videoStream?.codec_name || (magic.mimeType === 'image/webp' ? 'webp' : null);
      const audioCodec = audioStream?.codec_name || null;
      const primaryCodec = videoCodec || audioCodec || ext;

      const tags = {
        ...(format.tags || {}),
        ...(videoStream?.tags || {}),
        ...(audioStream?.tags || {}),
        ...(webpMeta?.stickerTags || {}),
      };

      const createdAtDate =
        (tags.creation_time && new Date(tags.creation_time)) ||
        (fileStat?.birthtime && fileStat.birthtime.getTime() > 0 ? fileStat.birthtime : fileStat?.mtime) ||
        new Date();
      const modifiedAtDate = fileStat?.mtime || createdAtDate;
      const pixFmt = videoStream?.pix_fmt || null;

      return {
        fileName,
        filePath: isTempFile ? null : filePath,
        extension: ext,
        mimeType: magic.mimeType,
        mediaType,
        sizeBytes,
        sizeFormatted: formatBytes(sizeBytes),
        createdAt: createdAtDate.toISOString(),
        modifiedAt: modifiedAtDate.toISOString(),
        dateFormatted: createdAtDate.toISOString().replace('T', ' ').slice(0, 19) + ' UTC',
        width,
        height,
        resolution,
        aspectRatio,
        fps,
        fpsFormatted: fps > 0 ? `${fps} fps` : null,
        totalFrames,
        durationSeconds: Number(durationSeconds.toFixed(2)),
        durationFormatted: formatDuration(durationSeconds),
        bitrate,
        bitrateFormatted: formatBitrate(bitrate),
        codec: primaryCodec,
        videoCodec,
        videoProfile: videoStream?.profile || null,
        pixelFormat: pixFmt,
        colorSpace: videoStream?.color_space || null,
        hasAlpha: Boolean(
          webpMeta?.hasAlpha ||
            (pixFmt && (pixFmt.includes('rgba') || pixFmt.includes('yuva') || pixFmt.includes('ya')))
        ),
        isAnimated: Boolean(
          webpMeta?.hasAnim || (mediaType === 'video' && durationSeconds > 0) || totalFrames > 1
        ),
        audioCodec,
        sampleRate: audioStream?.sample_rate ? Number(audioStream.sample_rate) : null,
        channels: audioStream?.channels || null,
        channelLayout: audioStream?.channel_layout || null,
        hasVideo: Boolean(videoStream || webpMeta),
        hasAudio: Boolean(audioStream),
        containerFormat: format.format_name || ext,
        tags,
      };
    } finally {
      if (isTempFile) {
        await this.cleanupTmpFile(filePath);
      }
    }
  }

  async inspectMedia(source, options = {}) {
    return this.getMediaInfo(source, options);
  }

  async probeMedia(source, options = {}) {
    return this.getMediaInfo(source, options);
  }

  // Compress image via FFmpeg by percentage/quality while preserving or scaling resolution.
  async compressImage(source, options = {}) {
    const inputBuf = await this.toBuffer(source);
    const originalSize = inputBuf.length;
    const magic = detectMagicMime(inputBuf);

    let quality = options.quality !== undefined ? Number(options.quality) : null;
    if (quality === null) {
      const compressPercent = options.percent !== undefined ? Number(options.percent) : 40;
      const clampedPercent = Math.min(Math.max(compressPercent, 1), 95);
      quality = Math.max(5, Math.min(95, Math.round(100 - clampedPercent)));
    } else {
      quality = Math.min(Math.max(Math.round(quality), 5), 100);
    }

    const rawFormat = String(options.format || (magic.ext === 'png' ? 'jpeg' : magic.ext) || 'jpeg').toLowerCase();
    const format = rawFormat === 'jpg' ? 'jpeg' : rawFormat;
    const outExt = format === 'jpeg' ? 'jpg' : format;

    const inputPath = this.getTmpFilePath(magic.ext || 'img');
    const outputPath = this.getTmpFilePath(outExt);

    await fs.promises.writeFile(inputPath, inputBuf);

    try {
      const info = await this.getMediaInfo(inputPath);
      const originalWidth = info.width;
      const originalHeight = info.height;

      const keepResolution =
        options.keepResolution !== undefined
          ? Boolean(options.keepResolution)
          : !(options.width || options.height || options.maxWidth || options.maxHeight || options.scalePercent || options.resolution);

      const vfFilters = [];
      if (!keepResolution && originalWidth && originalHeight) {
        if (options.scalePercent) {
          const factor = Math.min(Math.max(Number(options.scalePercent), 5), 100) / 100;
          const w = Math.max(1, Math.round(originalWidth * factor));
          const h = Math.max(1, Math.round(originalHeight * factor));
          vfFilters.push(`scale=${w}:${h}`);
        } else if (options.resolution) {
          const presetH = RESOLUTION_PRESETS[String(options.resolution).toLowerCase()] || Number(options.resolution);
          if (presetH && presetH > 0) {
            vfFilters.push(`scale=-1:'min(${presetH},ih)'`);
          }
        } else if (options.width || options.height || options.maxWidth || options.maxHeight) {
          const w = Number(options.width || options.maxWidth) || -1;
          const h = Number(options.height || options.maxHeight) || -1;
          vfFilters.push(`scale=${w}:${h}`);
        }
      }

      const args = ['-y', '-i', inputPath];
      if (vfFilters.length > 0) {
        args.push('-vf', vfFilters.join(','));
      }

      let mimetype = 'image/jpeg';
      if (format === 'webp') {
        mimetype = 'image/webp';
        args.push('-c:v', 'libwebp', '-qscale', String(quality));
      } else if (format === 'png') {
        mimetype = 'image/png';
        args.push('-c:v', 'png', '-compression_level', '9');
      } else {
        mimetype = 'image/jpeg';
        const qscale = Math.max(2, Math.min(31, Math.round(2 + ((100 - quality) / 100) * 29)));
        args.push('-c:v', 'mjpeg', '-q:v', String(qscale));
      }

      args.push('-frames:v', '1', outputPath);
      await this.runProcess('ffmpeg', args);

      const outBuffer = await fs.promises.readFile(outputPath);
      const outInfo = await this.getMediaInfo(outputPath);
      const compressedSize = outBuffer.length;
      const savedBytes = Math.max(0, originalSize - compressedSize);
      const savedPercent = originalSize > 0 ? Number(((savedBytes / originalSize) * 100).toFixed(2)) : 0;

      return {
        buffer: outBuffer,
        mimetype,
        format,
        width: outInfo.width || originalWidth,
        height: outInfo.height || originalHeight,
        originalWidth,
        originalHeight,
        originalSize,
        originalSizeFormatted: formatBytes(originalSize),
        compressedSize,
        compressedSizeFormatted: formatBytes(compressedSize),
        savedBytes,
        savedPercent,
        quality,
        keepResolution,
      };
    } finally {
      await this.cleanupTmpFile(inputPath);
      await this.cleanupTmpFile(outputPath);
    }
  }

  // Compress and/or transcode video (H.264 <-> H.265) with optional resolution preservation or scaling.
  async compressVideo(source, options = {}) {
    const inputBuf = await this.toBuffer(source);
    const originalSize = inputBuf.length;
    const inputPath = this.getTmpFilePath('in_mp4');
    const outputPath = this.getTmpFilePath('out.mp4');

    await fs.promises.writeFile(inputPath, inputBuf);

    try {
      const info = await this.getMediaInfo(inputPath);
      const originalCodec = info.videoCodec || 'h264';
      const originalWidth = info.width;
      const originalHeight = info.height;

      const requestedCodec = String(options.codec || 'h264').toLowerCase();
      const isH265Target =
        requestedCodec === 'h265' ||
        requestedCodec === 'hevc' ||
        requestedCodec === 'libx265';
      const encoder = isH265Target ? 'libx265' : 'libx264';
      const targetCodecName = isH265Target ? 'hevc' : 'h264';

      const compressPercent =
        options.percent !== undefined
          ? Math.min(Math.max(Number(options.percent), 5), 95)
          : null;

      let crf = options.crf !== undefined ? Number(options.crf) : null;
      if (crf === null) {
        if (compressPercent !== null) {
          const baseCrf = isH265Target ? 22 : 20;
          crf = Math.round(baseCrf + (compressPercent / 100) * 18);
        } else {
          crf = isH265Target ? 28 : 26;
        }
      }

      const keepResolution =
        options.keepResolution !== undefined
          ? Boolean(options.keepResolution)
          : !(options.resolution || options.width || options.height || options.maxWidth || options.maxHeight || options.scalePercent);

      const vfFilters = [];

      if (!keepResolution) {
        if (options.scalePercent && originalWidth && originalHeight) {
          const factor = Math.min(Math.max(Number(options.scalePercent), 10), 100) / 100;
          const w = Math.max(2, Math.floor((originalWidth * factor) / 2) * 2);
          const h = Math.max(2, Math.floor((originalHeight * factor) / 2) * 2);
          vfFilters.push(`scale=${w}:${h}`);
        } else if (options.resolution) {
          const resKey = String(options.resolution).toLowerCase();
          const targetH = RESOLUTION_PRESETS[resKey] || parseInt(resKey, 10);
          if (targetH && targetH > 0) {
            vfFilters.push(`scale=-2:'min(${targetH},ih)'`);
          }
        } else if (options.width || options.height || options.maxWidth || options.maxHeight) {
          const w = Number(options.width || options.maxWidth) || -2;
          const h = Number(options.height || options.maxHeight) || -2;
          const evenW = w > 0 ? Math.floor(w / 2) * 2 : -2;
          const evenH = h > 0 ? Math.floor(h / 2) * 2 : -2;
          vfFilters.push(`scale=${evenW}:${evenH}`);
        }
      } else {
        vfFilters.push('scale=trunc(iw/2)*2:trunc(ih/2)*2');
      }

      if (options.fps && Number(options.fps) > 0) {
        vfFilters.push(`fps=${Number(options.fps)}`);
      }

      const args = [
        '-y',
        '-i',
        inputPath,
        '-c:v',
        encoder,
        '-pix_fmt',
        'yuv420p',
        '-preset',
        options.preset || 'veryfast',
        '-crf',
        String(crf),
      ];

      if (isH265Target) {
        args.push('-tag:v', 'hvc1');
      }

      if (compressPercent !== null && info.bitrate > 0) {
        const targetBitrate = Math.max(
          80_000,
          Math.round(info.bitrate * (1 - compressPercent / 100))
        );
        args.push('-maxrate', String(targetBitrate), '-bufsize', String(targetBitrate * 2));
      } else if (options.maxBitrate) {
        args.push('-maxrate', String(options.maxBitrate), '-bufsize', String(options.maxBitrate));
      }

      if (vfFilters.length > 0) {
        args.push('-vf', vfFilters.join(','));
      }

      if (options.removeAudio === true) {
        args.push('-an');
      } else {
        args.push('-c:a', 'aac', '-b:a', options.audioBitrate || '96k');
      }

      args.push('-movflags', '+faststart', outputPath);

      await this.runProcess('ffmpeg', args);

      const outBuffer = await fs.promises.readFile(outputPath);
      const outInfo = await this.getMediaInfo(outputPath);
      const compressedSize = outBuffer.length;
      const savedBytes = Math.max(0, originalSize - compressedSize);
      const savedPercent = originalSize > 0 ? Number(((savedBytes / originalSize) * 100).toFixed(2)) : 0;

      return {
        buffer: outBuffer,
        mimetype: 'video/mp4',
        codec: outInfo.videoCodec || targetCodecName,
        originalCodec,
        width: outInfo.width || originalWidth,
        height: outInfo.height || originalHeight,
        originalWidth,
        originalHeight,
        fps: outInfo.fps || info.fps,
        durationSeconds: outInfo.durationSeconds || info.durationSeconds,
        originalSize,
        originalSizeFormatted: formatBytes(originalSize),
        compressedSize,
        compressedSizeFormatted: formatBytes(compressedSize),
        savedBytes,
        savedPercent,
        crf,
        keepResolution,
      };
    } finally {
      await this.cleanupTmpFile(inputPath);
      await this.cleanupTmpFile(outputPath);
    }
  }

  async transcodeVideo(source, options = {}) {
    return this.compressVideo(source, options);
  }

  async convertH265ToH264(source, options = {}) {
    return this.compressVideo(source, {
      crf: 23,
      ...options,
      codec: 'h264',
    });
  }

  async convertH264ToH265(source, options = {}) {
    return this.compressVideo(source, {
      crf: 26,
      ...options,
      codec: 'h265',
    });
  }

  // Automatically detect whether source is an image or video and run the corresponding compressor.
  async compressMedia(source, options = {}) {
    const buf = await this.toBuffer(source);
    const magic = detectMagicMime(buf);
    if (magic.mediaType === 'video' || options.type === 'video') {
      return this.compressVideo(buf, options);
    }
    return this.compressImage(buf, options);
  }

  // Convert input audio/video into Ogg/Opus mono required for WhatsApp PTT voice notes.
  async processVoice(source) {
    const inputBuf = await this.toBuffer(source);
    const inputPath = this.getTmpFilePath('input_audio');
    const outputPath = this.getTmpFilePath('ogg');

    await fs.promises.writeFile(inputPath, inputBuf);

    try {
      await this.runProcess('ffmpeg', [
        '-y',
        '-i',
        inputPath,
        '-c:a',
        'libopus',
        '-ac',
        '1',
        '-b:a',
        '48k',
        '-avoid_negative_ts',
        'make_zero',
        outputPath,
      ]);

      const buffer = await fs.promises.readFile(outputPath);
      return {
        buffer,
        mimetype: 'audio/ogg; codecs=opus',
        ptt: true,
      };
    } finally {
      await this.cleanupTmpFile(inputPath);
      await this.cleanupTmpFile(outputPath);
    }
  }

  // Bypass transcoding when already H.264; transcode HEVC/other codecs to H.264 yuv420p for WhatsApp playback.
  async processVideo(source) {
    const inputBuf = await this.toBuffer(source);
    const inputPath = this.getTmpFilePath('mp4');
    await fs.promises.writeFile(inputPath, inputBuf);

    try {
      const codec = await this.probeVideoCodec(inputPath);
      const isH265 = codec === 'hevc' || codec === 'h265';

      if (!isH265 && (codec === 'h264' || codec === 'avc1')) {
        return {
          buffer: inputBuf,
          mimetype: 'video/mp4',
        };
      }

      this.logger.info('MEDIA', `Transcoding video (${codec || 'non-h264'} -> H.264 yuv420p)...`);
      const outputPath = this.getTmpFilePath('mp4');

      try {
        await this.runProcess('ffmpeg', [
          '-y',
          '-i',
          inputPath,
          '-c:v',
          'libx264',
          '-pix_fmt',
          'yuv420p',
          '-preset',
          'ultrafast',
          '-c:a',
          'aac',
          '-movflags',
          '+faststart',
          outputPath,
        ]);

        const buffer = await fs.promises.readFile(outputPath);
        return {
          buffer,
          mimetype: 'video/mp4',
        };
      } finally {
        await this.cleanupTmpFile(outputPath);
      }
    } finally {
      await this.cleanupTmpFile(inputPath);
    }
  }

  createExifBuffer(metadata = {}) {
    const pack = metadata.pack || this.defaultPack;
    const author = metadata.author || this.defaultAuthor;
    const categories = Array.isArray(metadata.categories) ? metadata.categories : [];

    const json = {
      'sticker-pack-id': metadata.id || `asaka_${Date.now()}`,
      'sticker-pack-name': pack,
      'sticker-pack-publisher': author,
      'emojis': categories,
    };

    const jsonBuffer = Buffer.from(JSON.stringify(json), 'utf8');
    const exifAttr = Buffer.from([
      0x49, 0x49, 0x2A, 0x00, 0x08, 0x00, 0x00, 0x00,
      0x01, 0x00, 0x41, 0x57, 0x07, 0x00, 0x00, 0x00,
      0x00, 0x00, 0x16, 0x00, 0x00, 0x00,
    ]);

    const exif = Buffer.concat([exifAttr, jsonBuffer]);
    exif.writeUIntLE(jsonBuffer.length, 14, 4);
    return exif;
  }

  async createSticker(source, metadata = {}) {
    const inputBuf = await this.toBuffer(source);

    let mime = metadata.mimetype || metadata.mime || 'image/jpeg';
    if (inputBuf.length > 4) {
      if (inputBuf[0] === 0xff && inputBuf[1] === 0xd8) mime = 'image/jpeg';
      else if (inputBuf[0] === 0x89 && inputBuf[1] === 0x50 && inputBuf[2] === 0x4e && inputBuf[3] === 0x47) mime = 'image/png';
      else if (inputBuf.slice(0, 4).toString('ascii') === 'RIFF' && inputBuf.slice(8, 12).toString('ascii') === 'WEBP') mime = 'image/webp';
      else if (inputBuf.slice(0, 3).toString('ascii') === 'GIF') mime = 'image/gif';
      else if (inputBuf.slice(4, 8).toString('ascii') === 'ftyp') mime = 'video/mp4';
    }

    const pack = metadata.pack || metadata.packname || this.defaultPack;
    const author = metadata.author || this.defaultAuthor;

    return await makeSticker(inputBuf, mime, {
      pack,
      author,
      emojis: metadata.categories || metadata.emojis,
      ...metadata,
    });
  }
}

export const mediaProcessor = new MediaProcessor();

export const compressImage = (source, options) => mediaProcessor.compressImage(source, options);
export const compressVideo = (source, options) => mediaProcessor.compressVideo(source, options);
export const transcodeVideo = (source, options) => mediaProcessor.transcodeVideo(source, options);
export const convertH265ToH264 = (source, options) => mediaProcessor.convertH265ToH264(source, options);
export const convertH264ToH265 = (source, options) => mediaProcessor.convertH264ToH265(source, options);
export const compressMedia = (source, options) => mediaProcessor.compressMedia(source, options);
export const getMediaInfo = (source, options) => mediaProcessor.getMediaInfo(source, options);
export const inspectMedia = (source, options) => mediaProcessor.inspectMedia(source, options);
export const probeMedia = (source, options) => mediaProcessor.probeMedia(source, options);

export default mediaProcessor;
