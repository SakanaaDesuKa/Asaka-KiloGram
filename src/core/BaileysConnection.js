import { EventEmitter } from 'events';
import { spawn } from 'child_process';
import fs from 'fs';
import makeWASocket, {
  Browsers,
  DEFAULT_CONNECTION_CONFIG,
  DisconnectReason,
  downloadMediaMessage,
  fetchLatestWaWebVersion,
  fetchLatestBaileysVersion,
} from '@whiskeysockets/baileys';
import qrcode from 'qrcode-terminal';

import { Logger, logger as defaultLogger } from './logger.js';
import { AuthManager } from './authManager.js';
import { ConnectionGuard } from './connectionGuard.js';
import { lidPnResolver as defaultLidPnResolver } from '../identity/lidPnResolver.js';
import { groupMetadataCache as defaultGroupMetadataCache } from '../groups/groupMetadataCache.js';
import { RateLimiter } from '../messaging/rateLimiter.js';
import { MediaProcessor } from '../messaging/mediaProcessor.js';
import {
  MessageBuilder,
  unwrapMessage,
  parseMessage,
  extractViewOnce,
} from '../messaging/messageBuilder.js';
import { normalizeJid, extractPhoneNumber, extractSenderInfo } from '../identity/jidUtils.js';

class RetryCounterCache {
  constructor(ttlMs = 300_000) {
    this.ttlMs = ttlMs;
    this.map = new Map();
  }
  get(key) {
    const item = this.map.get(key);
    if (!item) return undefined;
    if (Date.now() > item.exp) {
      this.map.delete(key);
      return undefined;
    }
    return item.val;
  }
  set(key, val) {
    this.map.set(key, { val, exp: Date.now() + this.ttlMs });
  }
  del(key) {
    this.map.delete(key);
  }
}

export class BaileysConnection extends EventEmitter {
  constructor(options = {}) {
    super();

    this.options = options;
    this.sessionName = options.sessionName || 'session';
    this.autoReconnect = options.autoReconnect !== false;
    this.baileysLogLevel = options.baileysLogLevel || 'silent';
    this.pairingNumber = options.pairingNumber || null;
    this.authType = options.authType || 'qr';
    this.authStrategy = options.authStrategy || 'multifile';
    this.autoConnect = options.autoConnect === true;
    this.baileysAutoReconnect = options.baileysAutoReconnect ?? false;
    this.browser = options.browser || Browsers.windows('Chrome');

    if (options.logger instanceof Logger) {
      this.logger = options.logger;
    } else if (options.logger) {
      this.logger = new Logger({ customLogger: options.logger, silent: options.silent });
    } else {
      this.logger = new Logger({ silent: options.silent });
    }

    this.authManager = options.authManager || new AuthManager({
      logger: this.logger,
      authStrategy: this.authStrategy,
    });
    this.connectionGuard = new ConnectionGuard({
      logger: this.logger,
      idleTimeoutMs: options.idleTimeoutMs || 240_000,
      maxConsecutiveRestarts: options.maxConsecutiveRestarts || 15,
    });
    this.lidPnResolver = options.lidPnResolver || defaultLidPnResolver;
    this.groupMetadataCache = options.groupMetadataCache || defaultGroupMetadataCache;
    this.rateLimiter = options.rateLimiter || new RateLimiter({
      logger: this.logger,
      messageDelay: options.messageDelay !== undefined ? options.messageDelay : 'auto',
    });
    this.mediaProcessor = options.mediaProcessor || new MediaProcessor({
      logger: this.logger,
      pack: options.stickerPackName,
      author: options.stickerAuthorName,
      autoCleanTmp: options.autoCleanTmp,
      tmpCleanupIntervalMs: options.tmpCleanupIntervalMs,
      tmpCleanupMinutes: options.tmpCleanupMinutes,
      tmpDir: options.tmpDir,
    });
    this.messageBuilder = new MessageBuilder({
      logger: this.logger,
      mediaProcessor: this.mediaProcessor,
      rateLimiter: this.rateLimiter,
    });

    // Baileys v7 requires getMessage and retry cache for poll decryption and message retries.
    this.messageCache = new Map();
    this.msgRetryCounterCache = new RetryCounterCache();

    this.sock = null;
    this.authState = null;
    this.saveCreds = null;
    this.clearSession = null;
    this.isConnecting = false;
    this.isConnected = false;
    this.hasBeenConnected = false;
    this.isManualDisconnect = false;
    this.isReconnecting = false;
    this.pairingRequested = false;
    this.pairingPromise = null;
    this.isNewLogin = false;
    this.isPairingAuth = false;
    this.consecutive401s = 0;

    this.heartbeatInterval = null;
    this.wakeLockAcquired = false;

    this.setupTermuxWakeLock();
    this.setupGracefulShutdown();
    this.connectionGuard.installGlobalCrashGuards();
  }

  // Acquire Termux wake-lock to prevent Android Doze from suspending the background process.
  setupTermuxWakeLock() {
    const isTermux =
      Boolean(process.env.TERMUX_VERSION) ||
      fs.existsSync('/data/data/com.termux/files/usr/bin/termux-wake-lock');

    if (isTermux && !this.wakeLockAcquired) {
      try {
        const proc = spawn('/data/data/com.termux/files/usr/bin/termux-wake-lock', [], {
          detached: true,
          stdio: 'ignore',
        });
        proc.unref();
        this.wakeLockAcquired = true;
        this.logger.info('SISTEM', 'Termux Wake-Lock diaktifkan (mencegah Android Doze/sleep).');
      } catch (err) {
        this.logger.debug('SISTEM', `Gagal mengaktifkan wake-lock: ${err.message}`);
      }
    }
  }

  releaseTermuxWakeLock() {
    if (this.wakeLockAcquired) {
      try {
        spawn('/data/data/com.termux/files/usr/bin/termux-wake-unlock', [], {
          detached: true,
          stdio: 'ignore',
        });
        this.wakeLockAcquired = false;
      } catch {}
    }
  }

  // Keep mobile carrier NAT bindings alive with periodic presence updates every 45s.
  startHeartbeat() {
    this.stopHeartbeat();
    this.heartbeatInterval = setInterval(async () => {
      if (this.sock && this.isConnected) {
        try {
          await this.sock.sendPresenceUpdate('available');
        } catch (err) {
          this.logger.debug('NET', `Heartbeat presence error: ${err.message}`);
        }
      }
    }, 45_000);

    if (this.heartbeatInterval.unref) {
      this.heartbeatInterval.unref();
    }
  }

  stopHeartbeat() {
    if (this.heartbeatInterval) {
      clearInterval(this.heartbeatInterval);
      this.heartbeatInterval = null;
    }
  }

  setCacheAdapter(adapter) {
    this.lidPnResolver.setCacheAdapter(adapter);
  }

  getSocket() {
    return this.sock;
  }

  async connectWithPairing(phoneNumber, opts = {}) {
    this.authType = 'pairing';
    this.isPairingAuth = true;
    this.pairingRequested = false;
    this.pairingPromise = null;
    this.pairingNumber = String(phoneNumber || '').replace(/\D/g, '');
    if (!this.pairingNumber) {
      throw new Error('Nomor telepon pairing tidak valid.');
    }
    this.options = { ...this.options, ...opts };
    await this._initConnection();

    if (this.authState?.creds?.registered) {
      return null;
    }

    if (this.pairingPromise) {
      return await this.pairingPromise;
    }
    return null;
  }

  async connectWithQR(opts = {}) {
    this.authType = 'qr';
    this.isPairingAuth = false;
    this.pairingNumber = null;
    this.options = { ...this.options, ...opts };
    return this._initConnection();
  }

  async _initConnection() {
    if (this.isConnecting) return;
    this.isConnecting = true;
    this.isManualDisconnect = false;
    this.pairingRequested = false;

    const clientDesc = Array.isArray(this.browser)
      ? `${this.browser[1]} (${this.browser[0]})`
      : 'Chrome (Windows)';
    this.logger.printBanner({ client: clientDesc });
    this.logger.info('SISTEM', `Menyiapkan sesi '${this.sessionName}'...`);

    const pinoLogger = this.logger.createPino(this.baileysLogLevel);
    const { state, saveCreds, clearSession } = await this.authManager.initAuth(
      this.sessionName,
      pinoLogger,
      { authStrategy: this.authStrategy }
    );

    this.authState = state;
    this.saveCreds = saveCreds;
    this.clearSession = clearSession;

    await this._createSocket();
  }

  async _createSocket() {
    const pinoLogger = this.logger.createPino(this.baileysLogLevel);

    let waVersion = this.options.version || null;
    if (!waVersion) {
      try {
        const { version, isLatest } = await Promise.race([
          fetchLatestWaWebVersion(),
          new Promise((_, reject) => setTimeout(() => reject(new Error('WA Web version timeout')), 8000)),
        ]);
        waVersion = version;
        this.logger.debug('NET', `WhatsApp Web version: v${version.join('.')} (isLatest: ${isLatest})`);
      } catch {
        try {
          const { version } = await fetchLatestBaileysVersion();
          waVersion = version;
        } catch {
          waVersion = DEFAULT_CONNECTION_CONFIG?.version || [2, 3000, 1058448691];
        }
      }
    }

    const socketConfig = {
      version: waVersion,
      logger: pinoLogger,
      auth: this.authState,
      browser: this.browser,
      autoConnect: this.autoConnect,
      reconnect: this.baileysAutoReconnect,
      syncFullHistory: false,
      markOnlineOnConnect: true,
      fireInitQueries: true,
      generateHighQualityLinkPreview: true,
      autoImportGroupHistory: this.options.autoImportGroupHistory ?? false,
      msgRetryCounterCache: this.msgRetryCounterCache,
      keepAliveIntervalMs: 25_000,
      connectTimeoutMs: 60_000,
      defaultQueryTimeoutMs: 60_000,
      retryRequestDelayMs: 350,
      maxMsgRetryCount: 5,
      ...(this.options.recentMessageCache ? { recentMessageCache: this.options.recentMessageCache } : {}),
      ...(this.options.noiseCertificateRoot ? { noiseCertificateRoot: this.options.noiseCertificateRoot } : {}),

      // Baileys v7.2+ requires getMessage to match fromMe alongside remoteJid and id.
      getMessage: async (key) => {
        return this._getCachedMessage(key);
      },

      // Serve group metadata from cache to avoid live network fetches on every group send.
      cachedGroupMetadata: async (jid) => {
        return this.groupMetadataCache.get(jid);
      },

      ...this.options.customSocketConfig,
    };

    this.sock = makeWASocket(socketConfig);
    this.sock.messageCache = this.messageCache;

    if (this.sock.ws) {
      this.connectionGuard.guardWebSocket(this.sock.ws);
    }

    this.lidPnResolver.bindSocketEvents(this.sock);
    this.groupMetadataCache.bindSocketEvents(this.sock);

    this.sock.sendAlbum = (jid, items, opts) => this.sendAlbum(jid, items, opts);
    this.sock.sendStickerPack = (jid, packData, opts) => this.sendStickerPack(jid, packData, opts);
    this.sock.unwrapMessage = unwrapMessage;
    this.sock.parseMessage = parseMessage;
    this.sock.extractViewOnce = extractViewOnce;

    this._bindEvents();

    if (!this.autoConnect && typeof this.sock.connect === 'function') {
      this.sock.connect().catch((err) => {
        if (!this.isManualDisconnect) {
          this.logger.debug('NET', `Socket connect lifecycle ended: ${err?.message || err}`);
        }
      });
    }

    this.connectionGuard.startWatchdog(
      () => {
        this.logger.warn('WATCHDOG', 'Idle watchdog memicu restart koneksi...');
        this._reconnect();
      },
      () => this.isConnected
    );

    const isRegistered = Boolean(this.authState?.creds?.registered);
    if (
      this.authType === 'pairing' &&
      this.pairingNumber &&
      !isRegistered &&
      !this.pairingRequested
    ) {
      this.pairingRequested = true;
      this.logger.info('AUTH', `Menyiapkan permintaan Pairing Code untuk +${this.pairingNumber}...`);
      this.pairingPromise = this._requestPairingCodeWithRetry();
    }

    this.isConnecting = false;
  }

  // Wait for WebSocket readiness and Noise handshake completion before requesting a pairing code.
  async _requestPairingCodeWithRetry(maxAttempts = 4, delayMs = 3000) {
    if (this.authState?.creds?.registered) return null;

    const isWsOpen = () => Boolean(
      this.sock?.ws?.isOpen ||
      this.sock?.ws?.socket?.readyState === 1 ||
      this.sock?.ws?.readyState === 1
    );

    const waitForWs = async (timeoutMs = 12000) => {
      const start = Date.now();
      while (Date.now() - start < timeoutMs) {
        if (isWsOpen()) return true;
        await new Promise((r) => setTimeout(r, 300));
      }
      return isWsOpen();
    };

    for (let attempt = 1; attempt <= maxAttempts; attempt++) {
      try {
        if (this.authState?.creds?.registered) return null;

        await waitForWs(12000);
        await new Promise((r) => setTimeout(r, 1500));

        if (this.authState?.creds?.registered) return null;

        const rawCode = await this.sock.requestPairingCode(this.pairingNumber);
        const formattedCode = rawCode?.match(/.{1,4}/g)?.join('-') || rawCode;
        this.logger.printBox(
          'KODE PAIRING WHATSAPP',
          [
            `Nomor Target : +${this.pairingNumber}`,
            `Kode Pairing : ${formattedCode}`,
          ],
          'success'
        );
        this.emit('pairing-code', formattedCode);
        return formattedCode;
      } catch (err) {
        if (this.authState?.creds?.registered) return null;
        this.logger.warn('AUTH', `Percobaan ${attempt}/${maxAttempts} meminta pairing code: ${err.message}`);
        if (attempt < maxAttempts) {
          await new Promise((r) => setTimeout(r, delayMs * attempt));
        } else {
          this.logger.error('AUTH', `Gagal meminta pairing code setelah ${maxAttempts} percobaan: ${err.message}`);
          this.pairingRequested = false;
          this.emit('pairing-error', err);
          return null;
        }
      }
    }
    return null;
  }

  _bindEvents() {
    const sock = this.sock;

    sock.ev.on('creds.update', async (update) => {
      this.connectionGuard.touch();
      if (update?.me?.id) {
        this.logger.info('AUTH', `Identitas bot terdaftar: ${update.me.id}`);
      }
      if (this.saveCreds) {
        try {
          await this.saveCreds();
        } catch (err) {
          this.logger.error('AUTH', 'Gagal menulis creds.json:', err.message);
        }
      }
    });

    // Unwrap ephemeral/viewOnce wrappers on incoming messages and cache up to 1000 payloads.
    sock.ev.on('messages.upsert', ({ messages }) => {
      this.connectionGuard.touch();
      if (Array.isArray(messages)) {
        for (const msg of messages) {
          if (msg?.message) {
            const unwrapped = unwrapMessage(msg.message);
            const parsed = parseMessage(msg);
            Object.defineProperty(msg, 'unwrapped', {
              value: unwrapped,
              writable: true,
              configurable: true,
              enumerable: false,
            });
            Object.defineProperty(msg, 'parsed', {
              value: parsed,
              writable: true,
              configurable: true,
              enumerable: false,
            });
            if (msg?.key?.id) {
              const storeKey = this._buildMessageCacheKey(msg.key);
              this.messageCache.set(storeKey, unwrapped || msg.message);
              if (this.messageCache.size > 1000) {
                const firstKey = this.messageCache.keys().next().value;
                this.messageCache.delete(firstKey);
              }
            }
          }
        }
      }
      this.emit('messages.upsert', { messages });
    });

    const eventsToForward = [
      'messages.update',
      'messages.reaction',
      'messages.delete',
      'message-receipt.update',
      'messaging-history.set',
      'messaging-history.status',
      'presence.update',
      'chats.upsert',
      'chats.update',
      'chats.delete',
      'contacts.update',
      'contacts.upsert',
      'groups.upsert',
      'groups.update',
      'group-participants.update',
      'group.join-request',
      'group.member-tag.update',
      'lid-mapping.update',
      'agent.update',
      'chat-assignment.update',
      'settings.update',
      'message-capping.update',
      'call',
    ];
    for (const evt of eventsToForward) {
      sock.ev.on(evt, (arg) => {
        this.connectionGuard.touch();
        this.emit(evt, arg);
      });
    }

    sock.ev.on('connection.update', async (update) => {
      const { connection, lastDisconnect, qr, isNewLogin } = update;
      this.connectionGuard.touch();
      this.emit('connection.update', update);

      if (isNewLogin) {
        this.isNewLogin = true;
        this.logger.success('AUTH', 'Pairing terverifikasi oleh server WhatsApp. Menyiapkan login...');
      }

      if (qr && this.authType === 'qr') {
        this.logger.info('AUTH', 'Silakan scan QR Code di bawah menggunakan WhatsApp Anda:');
        qrcode.generate(qr, { small: true });
        this.emit('qr', qr);
      }

      if (connection === 'open') {
        this.isConnected = true;
        this.hasBeenConnected = true;
        this.consecutive401s = 0;
        this.isNewLogin = false;
        this.connectionGuard.markConnected();
        this.startHeartbeat();

        sock.sendPresenceUpdate('available').catch(() => {});

        this.logger.success('NET', 'Koneksi WhatsApp berhasil dibuka (STATUS: ONLINE).');
        this.emit('open', { user: sock.user });
        this.emit('ready', { user: sock.user });
      }

      if (connection === 'close') {
        this.isConnected = false;
        this.stopHeartbeat();
        this.emit('close', lastDisconnect);

        if (this.isManualDisconnect) {
          this.logger.info('SISTEM', 'Koneksi ditutup secara manual.');
          return;
        }

        const statusCode = lastDisconnect?.error?.output?.statusCode;
        if (statusCode === 401) {
          this.consecutive401s++;
        }

        const classification = this.connectionGuard.classifyDisconnect(lastDisconnect, {
          isNewLogin: this.isNewLogin,
          isPairingAuth: this.isPairingAuth,
          wasConnected: this.hasBeenConnected,
          consecutive401s: this.consecutive401s,
        });

        this.logger.warn('NET', classification.reasonText);

        if (classification.isLoggedOut) {
          this.logger.error('AUTH', 'Sesi telah logout permanen. Membersihkan folder sesi...');
          if (this.clearSession) {
            this.clearSession();
          }
          this.emit('logout');
          return;
        }

        if (classification.shouldReconnect && this.autoReconnect) {
          this.logger.info('NET', `Menyambungkan kembali dalam ${Math.round(classification.delayMs / 1000)}s...`);
          setTimeout(async () => {
            try {
              await this._reconnect();
            } catch (err) {
              this.logger.error('NET', `Gagal rekoneksi: ${err.message}`);
            }
          }, classification.delayMs);
        }
      }
    });
  }

  async _reconnect() {
    if (this.isReconnecting) return;
    this.isReconnecting = true;

    try {
      this.stopHeartbeat();
      if (this.sock) {
        this.connectionGuard.safelyEndSocket(this.sock, 'ReconnectCycle');
        this.sock = null;
      }

      const pinoLogger = this.logger.createPino(this.baileysLogLevel);
      const { state, saveCreds, clearSession } = await this.authManager.initAuth(
        this.sessionName,
        pinoLogger,
        { authStrategy: this.authStrategy }
      );
      this.authState = state;
      this.saveCreds = saveCreds;
      this.clearSession = clearSession;

      await this._createSocket();
    } finally {
      this.isReconnecting = false;
    }
  }

  async disconnect(reason = 'Manual Disconnect') {
    this.isManualDisconnect = true;
    this.stopHeartbeat();
    this.mediaProcessor.stopAutoCleanTmp();
    this.connectionGuard.destroy();
    if (this.sock) {
      this.connectionGuard.safelyEndSocket(this.sock, reason);
      this.sock = null;
    }
    this.isConnected = false;
    this.releaseTermuxWakeLock();
    this.logger.info('SISTEM', `Koneksi dihentikan: ${reason}`);
  }

  configureTmpCleanup(config = {}) {
    return this.mediaProcessor.configureTmpCleanup(config);
  }

  cleanupTmp(maxAgeMs = 0) {
    return this.mediaProcessor.cleanupAllTmp(maxAgeMs);
  }

  setupGracefulShutdown() {
    const handleSignal = async (signal) => {
      this.logger.info('SISTEM', `Sinyal ${signal} diterima. Memulai graceful shutdown...`);
      try {
        await this.disconnect(signal);
        this.mediaProcessor.cleanupAllTmp();
        this.logger.success('SISTEM', 'Shutdown selesai secara bersih.');
      } catch (err) {
        this.logger.error('SISTEM', `Error saat graceful shutdown: ${err.message}`);
      } finally {
        process.exit(0);
      }
    };

    process.once('SIGINT', () => handleSignal('SIGINT'));
    process.once('SIGTERM', () => handleSignal('SIGTERM'));
  }

  unwrapMessage(input) {
    return unwrapMessage(input);
  }

  parseMessage(input) {
    return parseMessage(input);
  }

  extractViewOnce(input) {
    return extractViewOnce(input);
  }

  async downloadViewOnce(input) {
    const vo = extractViewOnce(input);
    if (!vo) {
      throw new Error('Pesan bukan merupakan viewOnceMessage / viewOnceMessageV2.');
    }
    const syntheticMsg = {
      key: vo.key || input?.key || { remoteJid: '', id: 'vo' },
      message: vo.message,
    };
    const buffer = await this.downloadMediaMessage(syntheticMsg);
    return {
      buffer,
      mediaType: vo.mediaType,
      mimetype: vo.mimetype,
      caption: vo.caption,
      wrapperType: vo.wrapperType,
      fromQuoted: vo.fromQuoted,
      content: vo.content,
      message: vo.message,
    };
  }

  async readViewOnce(input) {
    return this.downloadViewOnce(input);
  }

  async compressImage(source, options = {}) {
    return this.mediaProcessor.compressImage(source, options);
  }

  async compressVideo(source, options = {}) {
    return this.mediaProcessor.compressVideo(source, options);
  }

  async transcodeVideo(source, options = {}) {
    return this.mediaProcessor.transcodeVideo(source, options);
  }

  async convertH265ToH264(source, options = {}) {
    return this.mediaProcessor.convertH265ToH264(source, options);
  }

  async convertH264ToH265(source, options = {}) {
    return this.mediaProcessor.convertH264ToH265(source, options);
  }

  async compressMedia(source, options = {}) {
    return this.mediaProcessor.compressMedia(source, options);
  }

  // Accept local paths, URLs, Buffers, or raw Baileys message objects for media inspection.
  async getMediaInfo(source, options = {}) {
    if (source && typeof source === 'object' && !Buffer.isBuffer(source) && (source.message || source.key)) {
      const parsed = parseMessage(source);
      const buffer = await this.downloadMediaMessage(source);
      const fileName =
        options.fileName ||
        parsed.content?.fileName ||
        (parsed.type ? `${parsed.type}_${source.key?.id || Date.now()}` : undefined);
      return this.mediaProcessor.getMediaInfo(buffer, { ...options, fileName });
    }
    return this.mediaProcessor.getMediaInfo(source, options);
  }

  async inspectMedia(source, options = {}) {
    return this.getMediaInfo(source, options);
  }

  async probeMedia(source, options = {}) {
    return this.getMediaInfo(source, options);
  }

  async sendText(jid, text, opts) {
    return this.messageBuilder.sendText(this.sock, jid, text, opts);
  }

  async sendImg(jid, src, caption, opts) {
    return this.messageBuilder.sendImg(this.sock, jid, src, caption, opts);
  }

  async sendVideo(jid, src, caption, opts) {
    return this.messageBuilder.sendVideo(this.sock, jid, src, caption, opts);
  }

  async sendvid(jid, src, caption, opts) {
    return this.messageBuilder.sendvid(this.sock, jid, src, caption, opts);
  }

  async sendVoice(jid, src, opts) {
    return this.messageBuilder.sendVoice(this.sock, jid, src, opts);
  }

  async sendAudio(jid, src, opts) {
    return this.messageBuilder.sendAudio(this.sock, jid, src, opts);
  }

  async sendViewOnce(jid, src, caption, opts) {
    return this.messageBuilder.sendViewOnce(this.sock, jid, src, caption, opts);
  }

  async sendEphemeral(jid, content, expirationSeconds, opts) {
    return this.messageBuilder.sendEphemeral(this.sock, jid, content, expirationSeconds, opts);
  }

  async sendSticker(jid, src, opts) {
    return this.messageBuilder.sendSticker(this.sock, jid, src, opts);
  }

  async sendsticker(jid, src, opts) {
    return this.messageBuilder.sendsticker(this.sock, jid, src, opts);
  }

  async sendPackSticker(jid, arraySrc, opts) {
    return this.messageBuilder.sendPackSticker(this.sock, jid, arraySrc, opts);
  }

  async sendAlbum(jid, items = [], opts = {}) {
    return this.messageBuilder.sendAlbum(this.sock, jid, items, opts);
  }

  async sendStickerPack(jid, packData = {}, opts = {}) {
    return this.messageBuilder.sendStickerPack(this.sock, jid, packData, opts);
  }

  async sendDoc(jid, src, filename, mime, caption, opts) {
    return this.messageBuilder.sendDoc(this.sock, jid, src, filename, mime, caption, opts);
  }

  async sendPoll(jid, name, options, selectableCount, opts) {
    return this.messageBuilder.sendPoll(this.sock, jid, name, options, selectableCount, opts);
  }

  async sendContact(jid, contactData, opts) {
    return this.messageBuilder.sendContact(this.sock, jid, contactData, opts);
  }

  async react(jid, key, emoji) {
    return this.messageBuilder.react(this.sock, jid, key, emoji);
  }

  async unreact(jid, key) {
    return this.messageBuilder.unreact(this.sock, jid, key);
  }

  async editMessage(jid, key, content, opts = {}) {
    return this.messageBuilder.editMessage(this.sock, jid, key, content, opts);
  }

  async messageEdit(jid, key, content, opts = {}) {
    return this.editMessage(jid, key, content, opts);
  }

  async deleteMessage(jid, key) {
    return this.messageBuilder.deleteMessage(this.sock, jid, key);
  }

  async sendStatus(content, statusJidList, opts) {
    return this.messageBuilder.sendStatus(this.sock, content, statusJidList, opts);
  }

  async sendWebview(jid, htmlPayload, opts = {}) {
    return this.messageBuilder.sendWebview(this.sock, jid, htmlPayload, opts);
  }

  async sendWebView(jid, htmlPayload, opts = {}) {
    return this.sendWebview(jid, htmlPayload, opts);
  }

  normalizeJid(jid) {
    return normalizeJid(jid);
  }

  async convertPn(pnJidOrNumber) {
    return this.lidPnResolver.convertPn(pnJidOrNumber, this.sock);
  }

  async convertLid(lidJid) {
    return this.lidPnResolver.convertLid(lidJid, this.sock);
  }

  async resolveIdentity(jidOrNumber) {
    return this.lidPnResolver.resolveIdentity(jidOrNumber, this.sock);
  }

  extractSender(m) {
    return extractSenderInfo(m);
  }

  // Resolve missing PN or LID via cache/network and persist learned mapping.
  async resolveSender(m) {
    const info = extractSenderInfo(m);

    if (!info.pnJid && info.lidJid) {
      const pn = await this.convertLid(info.lidJid);
      if (pn) {
        info.pnJid = pn;
        info.senderPn = extractPhoneNumber(pn);
        info.cleanPn = info.senderPn;
      }
    } else if (info.pnJid && !info.lidJid) {
      const lid = await this.convertPn(info.pnJid);
      if (lid) {
        info.lidJid = lid;
        info.senderLid = lid;
      }
    }

    if (info.pnJid && info.lidJid) {
      this.lidPnResolver.registerMapping(info.pnJid, info.lidJid).catch(() => {});
    }

    return info;
  }

  async getGroupMetadata(jid, forceRefresh) {
    return this.groupMetadataCache.getGroupMetadata(this.sock, jid, forceRefresh);
  }

  async updateGroupSubject(jid, subject) {
    return this.groupMetadataCache.updateGroupSubject(this.sock, jid, subject);
  }

  async updateGroupDescription(jid, description) {
    return this.groupMetadataCache.updateGroupDescription(this.sock, jid, description);
  }

  async updateGroupSetting(jid, setting) {
    return this.groupMetadataCache.updateGroupSetting(this.sock, jid, setting);
  }

  async getGroupInviteCode(jid) {
    return this.groupMetadataCache.getGroupInviteCode(this.sock, jid);
  }

  async revokeGroupInviteCode(jid) {
    return this.groupMetadataCache.revokeGroupInviteCode(this.sock, jid);
  }

  async acceptGroupInvite(code) {
    return this.groupMetadataCache.acceptGroupInvite(this.sock, code);
  }

  async groupParticipantsUpdate(jid, participants, action) {
    return this.groupMetadataCache.groupParticipantsUpdate(this.sock, jid, participants, action);
  }

  async groupAdd(jid, participants) {
    return this.groupMetadataCache.groupAdd(this.sock, jid, participants);
  }

  async groupKick(jid, participants) {
    return this.groupMetadataCache.groupKick(this.sock, jid, participants);
  }

  async groupPromote(jid, participants) {
    return this.groupMetadataCache.groupPromote(this.sock, jid, participants);
  }

  async groupDemote(jid, participants) {
    return this.groupMetadataCache.groupDemote(this.sock, jid, participants);
  }

  isParticipantAdmin(metadata, participantJid) {
    return this.groupMetadataCache.isParticipantAdmin(metadata, participantJid, this);
  }

  isBotAdmin(metadata) {
    return this.groupMetadataCache.isBotAdmin(this.sock, metadata, this);
  }

  // Unwrap ephemeral and viewOnce containers before passing the message to Baileys downloadMediaMessage.
  async downloadMediaMessage(message) {
    if (!this.sock) {
      throw new Error('Socket WhatsApp belum terhubung.');
    }
    const unwrapped = unwrapMessage(message);
    const normalizedMsg =
      message?.message && unwrapped
        ? { ...message, message: unwrapped }
        : unwrapped
          ? { key: message?.key || {}, message: unwrapped }
          : message;

    const pinoLogger = this.logger.createPino(this.baileysLogLevel);
    return await downloadMediaMessage(
      normalizedMsg,
      'buffer',
      {},
      {
        logger: pinoLogger,
        reuploadRequest: this.sock.updateMediaMessage,
      }
    );
  }

  async fetchPrivacySettings() {
    return this.messageBuilder.fetchPrivacySettings(this.sock);
  }

  async updateLastSeenPrivacy(val) {
    return this.messageBuilder.updateLastSeenPrivacy(this.sock, val);
  }

  async updateOnlinePrivacy(val) {
    return this.messageBuilder.updateOnlinePrivacy(this.sock, val);
  }

  async updateProfilePicturePrivacy(val) {
    return this.messageBuilder.updateProfilePicturePrivacy(this.sock, val);
  }

  async updateStatusPrivacy(val) {
    return this.messageBuilder.updateStatusPrivacy(this.sock, val);
  }

  async updateReadReceiptsPrivacy(val) {
    return this.messageBuilder.updateReadReceiptsPrivacy(this.sock, val);
  }

  async fetchBlocklist() {
    return this.messageBuilder.fetchBlocklist(this.sock);
  }

  async blockUser(jid) {
    return this.messageBuilder.blockUser(this.sock, jid);
  }

  async unblockUser(jid) {
    return this.messageBuilder.unblockUser(this.sock, jid);
  }

  async starMessage(jid, key, star) {
    return this.messageBuilder.starMessage(this.sock, jid, key, star);
  }

  async unstarMessage(jid, key) {
    return this.messageBuilder.unstarMessage(this.sock, jid, key);
  }

  async pinMessage(jid, key, durationSeconds) {
    return this.messageBuilder.pinMessage(this.sock, jid, key, durationSeconds);
  }

  async unpinMessage(jid, key) {
    return this.messageBuilder.unpinMessage(this.sock, jid, key);
  }

  async archiveChat(jid, lastMessages) {
    return this.messageBuilder.archiveChat(this.sock, jid, lastMessages);
  }

  async unarchiveChat(jid, lastMessages) {
    return this.messageBuilder.unarchiveChat(this.sock, jid, lastMessages);
  }

  async muteChat(jid, durationMs, lastMessages) {
    return this.messageBuilder.muteChat(this.sock, jid, durationMs, lastMessages);
  }

  async unmuteChat(jid, lastMessages) {
    return this.messageBuilder.unmuteChat(this.sock, jid, lastMessages);
  }

  async disappearingMessagesInChat(jid, timerSeconds) {
    return this.messageBuilder.disappearingMessagesInChat(this.sock, jid, timerSeconds);
  }

  _buildMessageCacheKey(key = {}) {
    return `${key.remoteJid || ''}:${key.id || ''}:${key.fromMe ? 'me' : 'them'}`;
  }

  _getCachedMessage(key) {
    if (!key?.id) return undefined;
    return this.messageCache.get(this._buildMessageCacheKey(key));
  }

  getSocketStatus() {
    if (typeof this.sock?.getStatus === 'function') {
      return this.sock.getStatus();
    }
    return this.isConnected ? 'open' : 'close';
  }

  async getAgents() {
    if (!this.sock?.getAgents) {
      throw new Error('Socket WhatsApp belum terhubung.');
    }
    return this.sock.getAgents();
  }

  async getChatAssignment(jid) {
    if (!this.sock?.getChatAssignment) {
      throw new Error('Socket WhatsApp belum terhubung.');
    }
    return this.sock.getChatAssignment(normalizeJid(jid));
  }

  async getAssignedChats(agent) {
    if (!this.sock?.getAssignedChats) {
      throw new Error('Socket WhatsApp belum terhubung.');
    }
    return this.sock.getAssignedChats(agent);
  }

  async assignChat(jid, agent) {
    if (!this.sock?.assignChat) {
      throw new Error('Socket WhatsApp belum terhubung.');
    }
    return this.sock.assignChat(normalizeJid(jid), agent);
  }

  async unassignChat(jid) {
    if (!this.sock?.unassignChat) {
      throw new Error('Socket WhatsApp belum terhubung.');
    }
    return this.sock.unassignChat(normalizeJid(jid));
  }

  async rejectCall(callId, callFrom) {
    return this.messageBuilder.rejectCall(this.sock, callId, callFrom);
  }
}

export default BaileysConnection;
