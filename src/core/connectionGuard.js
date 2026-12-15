import { DisconnectReason } from '@whiskeysockets/baileys';
import { logger as defaultLogger } from './logger.js';

const TRANSIENT_NETWORK_ERRORS = [
  'ETIMEDOUT',
  'ECONNRESET',
  'EPIPE',
  'ENOTFOUND',
  'EAI_AGAIN',
  'socket hang up',
  'Connection Closed',
  'Connection Terminated',
  'Stream Errored',
  'Opening handshake has timed out',
  'WebSocket was closed before the connection was established',
  'pre-key',
  'rate-overlimit',
  'conflict',
];

export class ConnectionGuard {
  constructor(options = {}) {
    this.logger = options.logger || defaultLogger;
    this.idleTimeoutMs = options.idleTimeoutMs || 240_000;
    this.maxConsecutiveRestarts = options.maxConsecutiveRestarts || 15;
    this.stabilizeDelayMs = options.stabilizeDelayMs || 120_000;
    this.initialBackoffMs = options.initialBackoffMs || 2_000;
    this.maxBackoffMs = options.maxBackoffMs || 30_000;
    this.streamConflictDelayMs = options.streamConflictDelayMs || 15_000;

    this.lastActivity = Date.now();
    this.reconnectAttempts = 0;
    this.watchdogInterval = null;
    this.stabilizeTimer = null;
    this.globalGuardsInstalled = false;
  }

  // Absorb transient network rejections and exit cleanly only on fatal disk/memory exhaustion.
  installGlobalCrashGuards() {
    if (this.globalGuardsInstalled) return;
    this.globalGuardsInstalled = true;

    process.on('unhandledRejection', (reason) => {
      const msg = reason?.message || String(reason || '');
      const code = reason?.code || '';

      if (code === 'ENOSPC') {
        this.logger.error('SISTEM', 'FATAL: Disk penuh (ENOSPC). Menghentikan proses secara aman...');
        setTimeout(() => process.exit(1), 1000);
        return;
      }

      if (code === 'ENOMEM') {
        this.logger.error('SISTEM', 'FATAL: Memori habis (ENOMEM). Menghentikan proses secara aman...');
        setTimeout(() => process.exit(1), 1000);
        return;
      }

      const isTransient = TRANSIENT_NETWORK_ERRORS.some(
        (errKey) => msg.includes(errKey) || code === errKey
      );

      if (isTransient) {
        this.logger.debug('NET', `Transient network unhandled rejection diserap: ${msg || code}`);
      } else {
        this.logger.warn('SISTEM', `Unhandled Rejection: ${msg}`, reason?.stack || '');
      }
    });

    process.on('uncaughtException', (err) => {
      const msg = err?.message || String(err || '');
      const code = err?.code || '';

      if (code === 'ENOSPC' || code === 'ENOMEM') {
        this.logger.error('SISTEM', `FATAL: ${code} terdeteksi. Menghentikan proses...`);
        setTimeout(() => process.exit(1), 1000);
        return;
      }

      const isTransient = TRANSIENT_NETWORK_ERRORS.some(
        (errKey) => msg.includes(errKey) || code === errKey
      );

      if (isTransient) {
        this.logger.debug('NET', `Transient network uncaught exception diserap: ${msg || code}`);
      } else {
        this.logger.error('SISTEM', `Uncaught Exception: ${msg}`, err?.stack || '');
      }
    });
  }

  guardWebSocket(ws) {
    if (!ws || typeof ws.on !== 'function') return;

    ws.on('error', (err) => {
      const msg = err?.message || String(err || '');
      const isTransient = TRANSIENT_NETWORK_ERRORS.some((key) => msg.includes(key));
      if (isTransient) {
        this.logger.debug('NET', `WebSocket error diserap: ${msg}`);
      } else {
        this.logger.warn('NET', `WebSocket error: ${msg}`);
      }
    });
  }

  touch() {
    this.lastActivity = Date.now();
  }

  startWatchdog(onIdleTimeout, isConnectedCheck) {
    this.stopWatchdog();
    this.touch();

    this.watchdogInterval = setInterval(() => {
      // Skip idle check while waiting for pairing or initial socket handshake.
      if (typeof isConnectedCheck === 'function' && !isConnectedCheck()) {
        this.touch();
        return;
      }

      const idleTime = Date.now() - this.lastActivity;
      if (idleTime > this.idleTimeoutMs) {
        this.logger.warn(
          'WATCHDOG',
          `Koneksi idle selama ${Math.round(idleTime / 1000)}s (> ${this.idleTimeoutMs / 1000}s). Memulai restart aman...`
        );
        this.touch();
        if (typeof onIdleTimeout === 'function') {
          onIdleTimeout();
        }
      }
    }, 30_000);

    if (this.watchdogInterval.unref) {
      this.watchdogInterval.unref();
    }
  }

  stopWatchdog() {
    if (this.watchdogInterval) {
      clearInterval(this.watchdogInterval);
      this.watchdogInterval = null;
    }
  }

  markConnected() {
    this.touch();
    if (this.stabilizeTimer) {
      clearTimeout(this.stabilizeTimer);
    }
    this.stabilizeTimer = setTimeout(() => {
      if (this.reconnectAttempts > 0) {
        this.logger.info('SISTEM', `Koneksi stabil selama ${this.stabilizeDelayMs / 1000}s. Counter reconnect di-reset ke 0.`);
        this.reconnectAttempts = 0;
      }
    }, this.stabilizeDelayMs);

    if (this.stabilizeTimer.unref) {
      this.stabilizeTimer.unref();
    }
  }

  classifyDisconnect(lastDisconnect, context = {}) {
    const error = lastDisconnect?.error;
    const statusCode = error?.output?.statusCode;
    const errorMsg = error?.message || String(error || '');

    const isNewLogin = Boolean(context.isNewLogin);
    const wasConnected = Boolean(context.wasConnected);
    const isPairingAuth = Boolean(context.isPairingAuth);
    const consecutive401s = context.consecutive401s || 0;

    // WhatsApp intentionally drops the socket right after pairing verification to sync credentials.
    if (isNewLogin) {
      this.reconnectAttempts = 0;
      return {
        shouldReconnect: true,
        isLoggedOut: false,
        isStreamConflict: false,
        delayMs: 1500,
        reasonText: 'Pairing terverifikasi. Melakukan restart koneksi otomatis untuk sinkronisasi kredensial...',
      };
    }

    if (statusCode === DisconnectReason.restartRequired || statusCode === 515) {
      return {
        shouldReconnect: true,
        isLoggedOut: false,
        isStreamConflict: false,
        delayMs: 1200,
        reasonText: 'Restart Required (515): Menyambungkan kembali soket WhatsApp.',
      };
    }

    if (statusCode === DisconnectReason.loggedOut || statusCode === 401 || statusCode === 516) {
      // Initial pairing handshake may emit temporary 401 before companion session completes.
      // Only treat 401 as permanent logout if previously connected or repeated beyond threshold.
      if (!wasConnected || isPairingAuth) {
        if (consecutive401s <= 2) {
          return {
            shouldReconnect: true,
            isLoggedOut: false,
            isStreamConflict: false,
            delayMs: 2000,
            reasonText: 'Koneksi pairing terputus (401 handshake sementara). Menyambungkan ulang dengan kredensial tersimpan...',
          };
        }
      }

      return {
        shouldReconnect: false,
        isLoggedOut: true,
        isStreamConflict: false,
        delayMs: 0,
        reasonText: 'Logged Out (401): Sesi tidak valid atau telah dicabut dari WhatsApp.',
      };
    }

    const isStreamConflict =
      statusCode === DisconnectReason.connectionReplaced ||
      statusCode === 440 ||
      /stream replaced/i.test(errorMsg);

    if (isStreamConflict) {
      this.reconnectAttempts++;
      return {
        shouldReconnect: true,
        isLoggedOut: false,
        isStreamConflict: true,
        delayMs: this.streamConflictDelayMs,
        reasonText: `Stream Conflict (440): Akun dibuka di perangkat lain. Menunggu jeda ${this.streamConflictDelayMs / 1000}s...`,
      };
    }

    this.reconnectAttempts++;
    if (this.reconnectAttempts > this.maxConsecutiveRestarts) {
      this.logger.error('SISTEM', `FATAL: Melebihi batas maksimum reconnect (${this.maxConsecutiveRestarts}x). Menghentikan proses.`);
      process.exit(1);
    }

    const jitter = Math.floor(Math.random() * 1000);
    const exponential = this.initialBackoffMs * Math.pow(1.3, Math.min(this.reconnectAttempts, 6));
    const delayMs = Math.min(this.maxBackoffMs, Math.round(exponential)) + jitter;

    const reasonName = Object.entries(DisconnectReason).find(([, val]) => val === statusCode)?.[0] || 'Unknown';

    return {
      shouldReconnect: true,
      isLoggedOut: false,
      isStreamConflict: false,
      delayMs,
      reasonText: `Disconnect ${statusCode || 'N/A'} (${reasonName}): ${errorMsg || 'Koneksi terputus'}. Reconnect dalam ${Math.round(delayMs / 1000)}s...`,
    };
  }

  // Detach listeners before closing socket to prevent event leaks across reconnect cycles.
  safelyEndSocket(sock, tag = 'SafeDisconnect', mode = 'destroy') {
    if (!sock) return;

    try {
      if (sock.ws && typeof sock.ws.removeAllListeners === 'function') {
        sock.ws.removeAllListeners('error');
        sock.ws.removeAllListeners('close');
      }

      const reasonErr = new Error(tag);
      if (mode === 'disconnect' && typeof sock.disconnect === 'function') {
        Promise.resolve(sock.disconnect(reasonErr)).catch(() => {});
        return;
      }

      if (typeof sock.destroy === 'function') {
        Promise.resolve(sock.destroy(reasonErr)).catch(() => {});
      } else if (typeof sock.end === 'function') {
        Promise.resolve(sock.end(reasonErr)).catch(() => {});
      }

      if (sock.ws && typeof sock.ws.close === 'function') {
        try {
          sock.ws.close();
        } catch {}
      }
    } catch (err) {
      this.logger.debug('SISTEM', `safelyEndSocket [${tag}] non-fatal error: ${err.message}`);
    }
  }

  destroy() {
    this.stopWatchdog();
    if (this.stabilizeTimer) {
      clearTimeout(this.stabilizeTimer);
      this.stabilizeTimer = null;
    }
  }
}

export const connectionGuard = new ConnectionGuard();
export default connectionGuard;
