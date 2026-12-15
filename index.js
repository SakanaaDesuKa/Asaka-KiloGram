/**
 * Asaka-KiloGram (v3.1)
 * Resilient WhatsApp multi-device framework wrapping Baileys v7.
 *
 * @license MIT
 * @copyright 2026 Asaka
 */

import { BaileysConnection } from './src/core/BaileysConnection.js';
import { ConnectionGuard, connectionGuard } from './src/core/connectionGuard.js';
import { AuthManager, authManager } from './src/core/authManager.js';
import { Logger, logger, getLibraryVersion } from './src/core/logger.js';

import {
  MessageBuilder,
  messageBuilder,
  unwrapMessage,
  parseMessage,
  extractViewOnce,
} from './src/messaging/messageBuilder.js';
import {
  MediaProcessor,
  mediaProcessor,
  compressImage,
  compressVideo,
  transcodeVideo,
  convertH265ToH264,
  convertH264ToH265,
  compressMedia,
  getMediaInfo,
  inspectMedia,
  probeMedia,
  formatBytes,
  formatDuration,
} from './src/messaging/mediaProcessor.js';
import { RateLimiter, rateLimiter } from './src/messaging/rateLimiter.js';

import { LidPnResolver, lidPnResolver } from './src/identity/lidPnResolver.js';
import {
  normalizeJid,
  isSameJid,
  toPnJid,
  toLidJid,
  extractPhoneNumber,
  extractSenderInfo,
  getJidType,
  jidDecode,
  jidEncode,
  jidNormalizedUser,
  areJidsSameUser,
  isPnUser,
  isLidUser,
  isHostedPnUser,
  isHostedLidUser,
  isJidMetaAI,
  isJidBroadcast,
  isJidGroup,
  isJidNewsletter,
  isJidStatusBroadcast,
} from './src/identity/jidUtils.js';

import { GroupMetadataCache, groupMetadataCache } from './src/groups/groupMetadataCache.js';
import { watchAndReload } from './src/utils/hotReload.js';

import {
  Browsers,
  DisconnectReason,
  downloadMediaMessage,
  proto,
  generateWAMessage,
  generateWAMessageFromContent,
  prepareWAMessageMedia,
  generateMessageID,
  fetchLatestWaWebVersion,
  fetchLatestBaileysVersion,
  useSqliteAuthState,
  migrateAuthState,
  DEFAULT_CONNECTION_CONFIG,
} from '@whiskeysockets/baileys';

import {
  Button,
  ButtonV2,
  Carousel,
  AIRich,
  Toolkit,
  VERSION,
  VERSION as interactiveVersion,
} from './src/builder/MessageBuilder.js';

import {
  makeSticker,
  createStickerWithWatermark,
  buildExifBuffer,
  injectExif,
  writeExif,
  stickerLib,
} from './src/messaging/stickerLib.js';

// Renders interactive HTML inside WhatsApp without triggering attachment download warnings.
async function sendWebview(sock, jid, htmlPayload, options = {}) {
  return messageBuilder.sendWebview(sock, jid, htmlPayload, options);
}

const sendWebView = sendWebview;

const libVersion = getLibraryVersion();
const libraryVersion = libVersion;

export {
  BaileysConnection,
  ConnectionGuard,
  connectionGuard,
  AuthManager,
  authManager,
  Logger,
  logger,
  libVersion,
  libraryVersion,
  getLibraryVersion,
  MessageBuilder,
  messageBuilder,
  unwrapMessage,
  parseMessage,
  extractViewOnce,
  MediaProcessor,
  mediaProcessor,
  compressImage,
  compressVideo,
  transcodeVideo,
  convertH265ToH264,
  convertH264ToH265,
  compressMedia,
  getMediaInfo,
  inspectMedia,
  probeMedia,
  formatBytes,
  formatDuration,
  RateLimiter,
  rateLimiter,
  Button,
  ButtonV2,
  Carousel,
  AIRich,
  Toolkit,
  VERSION,
  interactiveVersion,
  sendWebview,
  sendWebView,
  makeSticker,
  createStickerWithWatermark,
  buildExifBuffer,
  injectExif,
  writeExif,
  stickerLib,
  LidPnResolver,
  lidPnResolver,
  normalizeJid,
  isSameJid,
  toPnJid,
  toLidJid,
  extractPhoneNumber,
  extractSenderInfo,
  getJidType,
  jidDecode,
  jidEncode,
  jidNormalizedUser,
  areJidsSameUser,
  isPnUser,
  isLidUser,
  isHostedPnUser,
  isHostedLidUser,
  isJidMetaAI,
  isJidBroadcast,
  isJidGroup,
  isJidNewsletter,
  isJidStatusBroadcast,
  GroupMetadataCache,
  groupMetadataCache,
  watchAndReload,
  Browsers,
  DisconnectReason,
  downloadMediaMessage,
  proto,
  generateWAMessage,
  generateWAMessageFromContent,
  prepareWAMessageMedia,
  generateMessageID,
  fetchLatestWaWebVersion,
  fetchLatestBaileysVersion,
  useSqliteAuthState,
  migrateAuthState,
  DEFAULT_CONNECTION_CONFIG,
};

export default BaileysConnection;
