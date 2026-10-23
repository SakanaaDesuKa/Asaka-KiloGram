import fs from 'fs';
import path from 'path';
import { useMultiFileAuthState, makeCacheableSignalKeyStore } from '@whiskeysockets/baileys';
import { logger as defaultLogger } from './logger.js';

export class AuthManager {
  constructor(options = {}) {
    this.logger = options.logger || defaultLogger;
  }

  // Isolate relative session paths against process.cwd().
  resolveSessionPath(sessionPath = 'session') {
    if (path.isAbsolute(sessionPath)) {
      return path.normalize(sessionPath);
    }
    return path.join(process.cwd(), sessionPath);
  }

  async initAuth(sessionName = 'session', pinoLogger) {
    const sessionPath = this.resolveSessionPath(sessionName);

    if (!fs.existsSync(sessionPath)) {
      fs.mkdirSync(sessionPath, { recursive: true });
    }

    const { state, saveCreds } = await useMultiFileAuthState(sessionPath);

    const effectivePino = pinoLogger || this.logger.createPino('silent');
    const cachedState = {
      creds: state.creds,
      keys: makeCacheableSignalKeyStore(state.keys, effectivePino),
    };

    return {
      state: cachedState,
      rawState: state,
      saveCreds,
      clearSession: () => this.clearSession(sessionPath),
      sessionPath,
    };
  }

  // Wipe session directory on permanent 401 logout so next boot starts clean.
  clearSession(sessionPath) {
    const resolved = this.resolveSessionPath(sessionPath);
    try {
      if (fs.existsSync(resolved)) {
        fs.rmSync(resolved, { recursive: true, force: true });
        this.logger.warn('AUTH', `Sesi di ${resolved} telah berhasil dihapus karena logout permanen.`);
      }
    } catch (err) {
      this.logger.error('AUTH', `Gagal menghapus folder sesi ${resolved}:`, err.message);
    }
  }
}

export const authManager = new AuthManager();
export default authManager;
