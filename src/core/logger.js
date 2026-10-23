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
  return '3.1.0';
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
  white: '\x1b[97m',
  gray: '\x1b[90m',

  // High-contrast solid background badges with bright white bold foreground text.
  badgeGreen: '\x1b[48;5;28;97;1m',
  badgeRed: '\x1b[48;5;160;97;1m',
  badgeAmber: '\x1b[48;5;166;97;1m',
  badgeBlue: '\x1b[48;5;25;97;1m',
  badgeCyan: '\x1b[48;5;30;97;1m',
  badgePurple: '\x1b[48;5;61;97;1m',
  badgeMagenta: '\x1b[48;5;126;97;1m',
  badgeTeal: '\x1b[48;5;29;97;1m',
  badgeSlate: '\x1b[48;5;240;97;1m',
  badgeDark: '\x1b[48;5;236;97;1m',
};

const TAG_BADGES = {
  SISTEM: { bg: COLORS.badgeCyan, text: COLORS.cyan },
  WATCHDOG: { bg: COLORS.badgeAmber, text: COLORS.yellow },
  NET: { bg: COLORS.badgeBlue, text: COLORS.blue },
  AUTH: { bg: COLORS.badgePurple, text: COLORS.magenta },
  MSG: { bg: COLORS.badgeMagenta, text: COLORS.magenta },
  MEDIA: { bg: COLORS.badgeTeal, text: COLORS.cyan },
  GROUP: { bg: COLORS.badgeTeal, text: COLORS.green },
  LIMIT: { bg: COLORS.badgeAmber, text: COLORS.yellow },
  ERROR: { bg: COLORS.badgeRed, text: COLORS.red },
  SUCCESS: { bg: COLORS.badgeGreen, text: COLORS.green },
  WARN: { bg: COLORS.badgeAmber, text: COLORS.yellow },
  DEBUG: { bg: COLORS.badgeSlate, text: COLORS.gray },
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
    return `${COLORS.badgeDark} ${h}:${m}:${s} ${COLORS.reset}`;
  }

  badge(text, style = 'info') {
    const palette = {
      success: COLORS.badgeGreen,
      error: COLORS.badgeRed,
      warn: COLORS.badgeAmber,
      info: COLORS.badgeBlue,
      cyan: COLORS.badgeCyan,
      purple: COLORS.badgePurple,
      dark: COLORS.badgeDark,
    };
    const bg = palette[style] || COLORS.badgeBlue;
    return `${bg} ${text} ${COLORS.reset}`;
  }

  formatTag(rawTag, level = 'info') {
    const upper = String(rawTag || 'SISTEM').toUpperCase().trim();
    const centered = upper.slice(0, 8).padStart(Math.floor((8 + Math.min(upper.length, 8)) / 2), ' ').padEnd(8, ' ');

    if (level === 'error') {
      return `${COLORS.badgeRed} ${centered} ${COLORS.reset}`;
    }
    if (level === 'warn') {
      return `${COLORS.badgeAmber} ${centered} ${COLORS.reset}`;
    }
    if (level === 'success') {
      return `${COLORS.badgeGreen} ${centered} ${COLORS.reset}`;
    }

    const cfg = TAG_BADGES[upper] || { bg: COLORS.badgeCyan, text: COLORS.cyan };
    return `${cfg.bg} ${centered} ${COLORS.reset}`;
  }

  formatMessage(level, tag, args) {
    const rawText = args
      .map((a) => (typeof a === 'string' ? a : a instanceof Error ? a.message : JSON.stringify(a)))
      .join(' ');

    if (level === 'error') {
      return `${COLORS.badgeRed} FAIL ${COLORS.reset} ${COLORS.red}${COLORS.bold}${rawText}${COLORS.reset}`;
    }
    if (level === 'warn') {
      return `${COLORS.badgeAmber} WARN ${COLORS.reset} ${COLORS.yellow}${rawText}${COLORS.reset}`;
    }
    if (level === 'success' || String(tag).toUpperCase() === 'SUCCESS') {
      return `${COLORS.badgeGreen} DONE ${COLORS.reset} ${COLORS.green}${COLORS.bold}${rawText}${COLORS.reset}`;
    }
    if (level === 'debug') {
      return `${COLORS.gray}${rawText}${COLORS.reset}`;
    }
    return `${COLORS.white}${rawText}${COLORS.reset}`;
  }

  printBox(title, lines = [], theme = 'info') {
    if (this.silent) return;

    const themes = {
      success: { border: COLORS.green, badge: COLORS.badgeGreen },
      error: { border: COLORS.red, badge: COLORS.badgeRed },
      warn: { border: COLORS.yellow, badge: COLORS.badgeAmber },
      info: { border: COLORS.cyan, badge: COLORS.badgeBlue },
    };
    const { border, badge } = themes[theme] || themes.info;
    const rowList = Array.isArray(lines) ? lines : [String(lines)];
    const contentWidths = rowList.map((r) => stripAnsi(r).length);
    const titleStr = ` ${String(title || 'INFO').toUpperCase()} `;
    const width = Math.max(46, titleStr.length + 4, ...contentWidths.map((w) => w + 4));

    const hrTop = `${border}${COLORS.bold}╭${'─'.repeat(width + 2)}╮${COLORS.reset}`;
    const hrMid = `${border}${COLORS.bold}├${'─'.repeat(width + 2)}┤${COLORS.reset}`;
    const hrBot = `${border}${COLORS.bold}╰${'─'.repeat(width + 2)}╯${COLORS.reset}`;

    const makeRow = (content) => {
      const visibleLen = stripAnsi(content).length;
      const padLen = Math.max(0, width - visibleLen);
      return `${border}${COLORS.bold}│  ${COLORS.reset}${content}${' '.repeat(padLen)}${border}${COLORS.bold}│${COLORS.reset}`;
    };

    const headerRow = makeRow(`${badge}${titleStr}${COLORS.reset}`);
    const bodyRows = rowList.map((line) => makeRow(line));

    console.log(['', hrTop, headerRow, hrMid, ...bodyRows, hrBot, ''].join('\n'));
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

    const width = 48;
    const makeRow = (content) => {
      const visibleLen = stripAnsi(content).length;
      const padLen = Math.max(0, width - visibleLen);
      return `${COLORS.cyan}${COLORS.bold}│  ${COLORS.reset}${content}${' '.repeat(padLen)}${COLORS.cyan}${COLORS.bold}│${COLORS.reset}`;
    };

    const hrTop = `${COLORS.cyan}${COLORS.bold}╭${'─'.repeat(width + 2)}╮${COLORS.reset}`;
    const hrMid = `${COLORS.cyan}${COLORS.bold}├${'─'.repeat(width + 2)}┤${COLORS.reset}`;
    const hrBot = `${COLORS.cyan}${COLORS.bold}╰${'─'.repeat(width + 2)}╯${COLORS.reset}`;

    const titleBadge = `${COLORS.badgeBlue} ASAKA - KILOGRAM ${COLORS.reset}`;
    const versionBadge = `${COLORS.badgeGreen} v${version} ${COLORS.reset}`;
    const statusBadge = `${COLORS.badgeCyan} BAILEYS V7 ${COLORS.reset}`;

    const banner = [
      '',
      hrTop,
      makeRow(`${titleBadge} ${versionBadge} ${statusBadge}`),
      makeRow(`${COLORS.dim}Resilient WhatsApp Multi-Device Framework${COLORS.reset}`),
      hrMid,
      makeRow(`${COLORS.badgeDark} ENGINE   ${COLORS.reset}  ${COLORS.green}${COLORS.bold}Baileys Multi-Device v7${COLORS.reset}`),
      makeRow(`${COLORS.badgeDark} CLIENT   ${COLORS.reset}  ${COLORS.yellow}${clientType}${COLORS.reset}`),
      makeRow(`${COLORS.badgeDark} RUNTIME  ${COLORS.reset}  ${COLORS.cyan}${runtime}${COLORS.reset}`),
      makeRow(`${COLORS.badgeDark} PLATFORM ${COLORS.reset}  ${COLORS.magenta}${platform}${COLORS.reset}`),
      makeRow(`${COLORS.badgeDark} LICENSE  ${COLORS.reset}  ${COLORS.white}MIT (Asaka)${COLORS.reset}`),
      hrBot,
      '',
    ].join('\n');

    console.log(banner);
  }

  log(level, tag, ...args) {
    if (this.silent || this.level === 'silent') return;

    const effectiveLevel = level === 'success' ? 'info' : level;
    if (this.customLogger && typeof this.customLogger[effectiveLevel] === 'function') {
      this.customLogger[effectiveLevel](`[${tag}]`, ...args);
      return;
    }

    if (this.onEvent) {
      this.onEvent({ level, tag, args, timestamp: Date.now() });
    }

    const time = this.getTimestamp();
    const tagFormatted = this.formatTag(tag, level);
    const bodyFormatted = this.formatMessage(level, tag, args);

    switch (level) {
      case 'error':
        console.error(`${time} ${tagFormatted} ${bodyFormatted}`);
        break;
      case 'warn':
        if (this.level !== 'error') {
          console.warn(`${time} ${tagFormatted} ${bodyFormatted}`);
        }
        break;
      case 'debug':
        if (this.level === 'debug') {
          console.debug(`${time} ${tagFormatted} ${bodyFormatted}`);
        }
        break;
      default:
        if (this.level !== 'warn' && this.level !== 'error') {
          console.log(`${time} ${tagFormatted} ${bodyFormatted}`);
        }
        break;
    }
  }

  info(tag, ...args) {
    this.log('info', tag, ...args);
  }

  success(tag, ...args) {
    this.log('success', tag || 'SUCCESS', ...args);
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
