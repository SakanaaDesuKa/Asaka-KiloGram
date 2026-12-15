import fs from 'fs';
import path from 'path';
import {
  useMultiFileAuthState,
  useSqliteAuthState,
  migrateAuthState,
  makeCacheableSignalKeyStore,
} from '@whiskeysockets/baileys';
import { logger as defaultLogger } from './logger.js';

export class AuthManager {
  constructor(options = {}) {
    this.logger = options.logger || defaultLogger;
    this.authStrategy = options.authStrategy || 'multifile';
  }

  // Isolate relative session paths against process.cwd().
  resolveSessionPath(sessionPath = 'session') {
    if (path.isAbsolute(sessionPath)) {
      return path.normalize(sessionPath);
    }
    return path.join(process.cwd(), sessionPath);
  }

  async initAuth(sessionName = 'session', pinoLogger, options = {}) {
    const strategy = options.authStrategy || this.authStrategy || 'multifile';
    const sessionPath = this.resolveSessionPath(sessionName);
    const effectivePino = pinoLogger || this.logger.createPino('silent');

    if (strategy === 'sqlite') {
      const dbPath = sessionPath.endsWith('.db') || sessionPath.endsWith('.sqlite')
        ? sessionPath
        : path.join(sessionPath, 'auth.sqlite');
      const dbDir = path.dirname(dbPath);
      if (!fs.existsSync(dbDir)) {
        fs.mkdirSync(dbDir, { recursive: true });
      }

      try {
        const sqliteAuth = await useSqliteAuthState({ path: dbPath });
        const cachedState = {
          creds: sqliteAuth.state.creds,
          keys: makeCacheableSignalKeyStore(sqliteAuth.state.keys, effectivePino),
        };

        return {
          state: cachedState,
          rawState: sqliteAuth.state,
          saveCreds: sqliteAuth.saveCreds,
          close: sqliteAuth.close,
          clearSession: () => this.clearSession(dbDir),
          sessionPath: dbPath,
          strategy: 'sqlite',
        };
      } catch (err) {
        this.logger.warn(
          'AUTH',
          `Gagal memuat SQLite auth state (${err.message}). Beralih ke multifile auth state...`
        );
      }
    }

    if (!fs.existsSync(sessionPath)) {
      fs.mkdirSync(sessionPath, { recursive: true });
    }

    const { state, saveCreds } = await useMultiFileAuthState(sessionPath);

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
      strategy: 'multifile',
    };
  }

  // Migrate existing multi-file session into SQLite auth state introduced in Baileys v7.1.0+.
  async migrateToSqlite(sessionName = 'session', targetDbPath) {
    const sourcePath = this.resolveSessionPath(sessionName);
    const dbPath = targetDbPath
      ? this.resolveSessionPath(targetDbPath)
      : path.join(sourcePath, 'auth.sqlite');

    const { state: fromState } = await useMultiFileAuthState(sourcePath);
    const toAuth = await useSqliteAuthState({ path: dbPath });

    const result = await migrateAuthState({
      from: fromState,
      to: toAuth.state,
    });
    await toAuth.saveCreds();
    if (typeof toAuth.close === 'function') {
      await toAuth.close();
    }

    return result;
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
