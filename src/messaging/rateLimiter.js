import { EventEmitter } from 'events';
import { logger as defaultLogger } from '../core/logger.js';
import { jidNormalizedUser } from '../identity/jidUtils.js';

export class RateLimiter extends EventEmitter {
  constructor(options = {}) {
    super();
    this.logger = options.logger || defaultLogger;

    this.mode = options.messageDelay !== undefined ? options.messageDelay : 'auto';
    this.windowMs = options.windowMs || 10_000;
    this.maxPerJid = options.maxPerJid || 8;
    this.maxNewJids = options.maxNewJids || 4;
    this.burstDelayMs = options.burstDelayMs || 1_200;
    this.circuitBreakerCooldownMs = options.circuitBreakerCooldownMs || 45_000;

    this.jidHistory = new Map();
    this.globalHistory = [];

    this.isCircuitBroken = false;
    this.circuitBrokenUntil = 0;
    this.consecutiveFailures = 0;

    this.cleanupInterval = setInterval(() => this.pruneStaleRecords(), 30_000);
    if (this.cleanupInterval.unref) {
      this.cleanupInterval.unref();
    }
  }

  pruneStaleRecords() {
    const now = Date.now();
    const threshold = now - this.windowMs;

    this.globalHistory = this.globalHistory.filter((entry) => entry.timestamp > threshold);

    for (const [jid, timestamps] of this.jidHistory.entries()) {
      const active = timestamps.filter((t) => t > threshold);
      if (active.length === 0) {
        this.jidHistory.delete(jid);
      } else {
        this.jidHistory.set(jid, active);
      }
    }
  }

  async acquire(rawJid) {
    if (this.mode === false) {
      return;
    }

    const jid = rawJid ? jidNormalizedUser(rawJid) : 'global';
    const now = Date.now();

    if (this.isCircuitBroken) {
      if (now < this.circuitBrokenUntil) {
        const remaining = Math.ceil((this.circuitBrokenUntil - now) / 1000);
        this.logger.warn('LIMIT', `Circuit Breaker aktif (Proteksi Akun). Menunggu jeda ${remaining}s...`);
        await new Promise((resolve) => setTimeout(resolve, this.circuitBrokenUntil - now));
      } else {
        this.isCircuitBroken = false;
        this.consecutiveFailures = 0;
        this.logger.info('LIMIT', 'Circuit breaker pulih, melanjutkan pengiriman.');
      }
    }

    if (typeof this.mode === 'number' && this.mode > 0) {
      await new Promise((resolve) => setTimeout(resolve, this.mode));
      this.recordSend(jid);
      return;
    }

    this.pruneStaleRecords();
    const threshold = now - this.windowMs;

    const jidTimestamps = (this.jidHistory.get(jid) || []).filter((t) => t > threshold);
    const jidCount = jidTimestamps.length;

    const distinctJids = new Set(
      this.globalHistory.filter((entry) => entry.timestamp > threshold).map((entry) => entry.jid)
    );
    const isNewRecipient = !distinctJids.has(jid);

    let requiredDelay = 0;

    if (jidCount >= this.maxPerJid) {
      requiredDelay = Math.max(requiredDelay, this.burstDelayMs);
      this.logger.warn('LIMIT', `Lonjakan pesan ke ${jid} (${jidCount} dlm 10s). Menambahkan rem adaptif ${requiredDelay}ms.`);
    }

    if (isNewRecipient && distinctJids.size >= this.maxNewJids) {
      requiredDelay = Math.max(requiredDelay, this.burstDelayMs * 2);
      this.logger.warn('LIMIT', `Pengiriman ke banyak nomor baru terdeteksi (${distinctJids.size} penerima). Rem adaptif ${requiredDelay}ms diaktifkan.`);
    }

    if (requiredDelay > 0) {
      await new Promise((resolve) => setTimeout(resolve, requiredDelay));
    }

    this.recordSend(jid);
  }

  recordSend(jid) {
    const now = Date.now();
    const timestamps = this.jidHistory.get(jid) || [];
    timestamps.push(now);
    this.jidHistory.set(jid, timestamps);
    this.globalHistory.push({ jid, timestamp: now });
  }

  recordSuccess() {
    this.consecutiveFailures = 0;
  }

  // Pause outgoing queue when WhatsApp signals HTTP 463 (ReachoutTimelock) or repeated delivery failures.
  recordFailure(jid, error) {
    const statusCode = error?.output?.statusCode || error?.status;
    const msg = String(error?.message || error || '');

    const isRestricted =
      statusCode === 463 ||
      /reachout/i.test(msg) ||
      /account_reachout_restricted/i.test(msg) ||
      /rate-overlimit/i.test(msg);

    if (isRestricted) {
      this.triggerCircuitBreaker(
        this.circuitBreakerCooldownMs,
        `Sinyal pembatasan akun terdeteksi (${statusCode || '463'}: ${msg}). Mendinginkan antrean pesan.`
      );
      return;
    }

    this.consecutiveFailures++;
    if (this.consecutiveFailures >= 5) {
      this.triggerCircuitBreaker(
        15_000,
        `Lonjakan 5 kegagalan kirim berturut-turut (${msg}). Mengaktifkan rem pengaman 15 detik.`
      );
    }
  }

  triggerCircuitBreaker(cooldownMs, reason) {
    this.isCircuitBroken = true;
    this.circuitBrokenUntil = Date.now() + cooldownMs;
    this.logger.warn('LIMIT', `[CIRCUIT BREAKER] ${reason}`);
    this.emit('rateLimitWarning', {
      cooldownMs,
      reason,
      until: this.circuitBrokenUntil,
    });
  }

  destroy() {
    if (this.cleanupInterval) {
      clearInterval(this.cleanupInterval);
      this.cleanupInterval = null;
    }
    this.jidHistory.clear();
    this.globalHistory = [];
  }
}

export const rateLimiter = new RateLimiter();
export default rateLimiter;
