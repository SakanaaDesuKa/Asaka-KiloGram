import pino from 'pino';
import fs from 'fs';
import path from 'path';
import { fileURLToPath } from 'url';

const __filename = fileURLToPath(import.meta.url);
const __dirname = path.dirname(__filename);

export function getLibraryVersion() {
  try {
    const pkgPath = path.resolve(__dirname, '../../package.json');
    if (fs.existsSync(pkgPath)) {
      const pkg = JSON.parse(fs.readFileSync(pkgPath, 'utf8'));
      if (pkg.version) return pkg.version;
    }
  } catch {}
  return '3.0.0';
}

function stripAnsi(str) {
  return String(str || '').replace(/\x1b\[[0-9;]*m/g, '');
}

const COLORS = {
  reset: '\x1b[0m',
  bold: '\x1b[1m',
  dim: '\x1b[2m',
  red: '\x1b[31m',
  green: '\x1b[32m',
  yellow: '\x1b[33m',
  blue: '\x1b[34m',
  magenta: '\x1b[35m',
  cyan: '\x1b[36m',
  white: '\x1b[37m',
  gray: '\x1b[90m',
  bgRed: '\x1b[41m',
  bgGreen: '\x1b[42m',
  bgYellow: '\x1b[43m',
  bgBlue: '\x1b[44m',
  bgCyan: '\x1b[46m',
};

const TAG_COLORS = {
  'SISTEM': `${COLORS.cyan}[ SISTEM ]${COLORS.reset}`,
  'WATCHDOG': `${COLORS.yellow}[WATCHDOG]${COLORS.reset}`,
  'NET': `${COLORS.blue}[  NET   ]${COLORS.reset}`,
  'AUTH': `${COLORS.green}[  AUTH  ]${COLORS.reset}`,
  'MSG': `${COLORS.magenta}[  MSG   ]${COLORS.reset}`,
  'GROUP': `${COLORS.cyan}[ GROUP  ]${COLORS.reset}`,
  'LIMIT': `${COLORS.yellow}[ LIMIT  ]${COLORS.reset}`,
  'ERROR': `${COLORS.red}${COLORS.bold}[ ERROR  ]${COLORS.reset}`,
  'SUCCESS': `${COLORS.green}${COLORS.bold}[SUCCESS ]${COLORS.reset}`,
  'WARN': `${COLORS.yellow}${COLORS.bold}[  WARN  ]${COLORS.reset}`,
  'DEBUG': `${COLORS.gray}[ DEBUG  ]${COLORS.reset}`,
};

export class Logger {
  constructor(options = {}) {
    this.silent = Boolean(options.silent);
    this.level = options.level || 'info';
    this.customLogger = options.customLogger || null;
    this.onEvent = typeof options.onEvent === 'function' ? options.onEvent : null;
  }

  getTimestamp() {
    const now = new Date();
    const pad = (n) => String(n).padStart(2, '0');
    const h = pad(now.getHours());
    const m = pad(now.getMinutes());
    const s = pad(now.getSeconds());
    return `${COLORS.gray}${h}:${m}:${s}${COLORS.reset}`;
  }

  formatTag(rawTag) {
    const upper = String(rawTag || 'SISTEM').toUpperCase().trim();
    return TAG_COLORS[upper] || `${COLORS.cyan}[ ${upper.padEnd(6, ' ').slice(0, 6)} ]${COLORS.reset}`;
  }

  printBanner(customData = {}) {
    if (this.silent) return;

    const version = customData.version || getLibraryVersion();
    const clientType = customData.client || 'Chrome (Windows)';
    const runtime = `Node.js ${process.version}`;
    const isTermux =
      Boolean(process.env.TERMUX_VERSION) ||
      fs.existsSync('/data/data/com.termux/files/usr/bin/termux-wake-lock');
    const platform = isTermux ? 'Android (Termux)' : `${process.platform} (${process.arch})`;

    const width = 44;
    const makeRow = (content) => {
      const visibleLen = stripAnsi(content).length;
      const padLen = Math.max(0, width - visibleLen);
      return `${COLORS.cyan}${COLORS.bold}│  ${COLORS.reset}${content}${' '.repeat(padLen)}${COLORS.cyan}${COLORS.bold}│${COLORS.reset}`;
    };

    const hrTop = `${COLORS.cyan}${COLORS.bold}╭${'─'.repeat(width + 2)}╮${COLORS.reset}`;
    const hrMid = `${COLORS.cyan}${COLORS.bold}├${'─'.repeat(width + 2)}┤${COLORS.reset}`;
    const hrBot = `${COLORS.cyan}${COLORS.bold}╰${'─'.repeat(width + 2)}╯${COLORS.reset}`;

    const banner = [
      '',
      hrTop,
      makeRow(`${COLORS.cyan}${COLORS.bold}ASAKA - KILOGRAM${COLORS.reset}  ${COLORS.yellow}v${version}${COLORS.reset}`),
      makeRow(`${COLORS.dim}Resilient WhatsApp Multi-Device Framework${COLORS.reset}`),
      hrMid,
      makeRow(`${COLORS.white}Engine   : ${COLORS.green}Baileys Multi-Device v7${COLORS.reset}`),
      makeRow(`${COLORS.white}Client   : ${COLORS.yellow}${clientType}${COLORS.reset}`),
      makeRow(`${COLORS.white}Runtime  : ${COLORS.blue}${runtime}${COLORS.reset}`),
      makeRow(`${COLORS.white}Platform : ${COLORS.magenta}${platform}${COLORS.reset}`),
      hrBot,
      '',
    ].join('\n');

    console.log(banner);
  }

  log(level, tag, ...args) {
    if (this.silent || this.level === 'silent') return;

    if (this.customLogger && typeof this.customLogger[level] === 'function') {
      this.customLogger[level](`[${tag}]`, ...args);
      return;
    }

    if (this.onEvent) {
      this.onEvent({ level, tag, args, timestamp: Date.now() });
    }

    const time = this.getTimestamp();
    const tagFormatted = this.formatTag(tag);

    switch (level) {
      case 'error':
        console.error(`${time} ${tagFormatted}`, ...args);
        break;
      case 'warn':
        if (this.level !== 'error') {
          console.warn(`${time} ${tagFormatted}`, ...args);
        }
        break;
      case 'debug':
        if (this.level === 'debug') {
          console.debug(`${time} ${tagFormatted}`, ...args);
        }
        break;
      default:
        if (this.level !== 'warn' && this.level !== 'error') {
          console.log(`${time} ${tagFormatted}`, ...args);
        }
        break;
    }
  }

  info(tag, ...args) {
    this.log('info', tag, ...args);
  }

  success(tag, ...args) {
    this.log('info', tag || 'SUCCESS', ...args);
  }

  warn(tag, ...args) {
    this.log('warn', tag || 'WARN', ...args);
  }

  error(tag, ...args) {
    this.log('error', tag || 'ERROR', ...args);
  }

  debug(tag, ...args) {
    this.log('debug', tag || 'DEBUG', ...args);
  }

  createPino(level = 'silent') {
    return pino({ level });
  }
}

export const logger = new Logger();
export default logger;
