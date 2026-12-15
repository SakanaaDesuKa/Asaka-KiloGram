import { EventEmitter } from 'events';

export interface ConnectionOptions {
  sessionName?: string;
  autoReconnect?: boolean;
  baileysLogLevel?: 'fatal' | 'error' | 'warn' | 'info' | 'debug' | 'trace' | 'silent';
  pairingNumber?: string | number;
  authType?: 'pairing' | 'qr';
  browser?: [string, string, string];
  silent?: boolean;
  idleTimeoutMs?: number;
  maxConsecutiveRestarts?: number;
  messageDelay?: 'auto' | number | false;
  stickerPackName?: string;
  stickerAuthorName?: string;
  autoCleanTmp?: boolean;
  tmpCleanupIntervalMs?: number;
  tmpCleanupMinutes?: number;
  tmpDir?: string;
  version?: [number, number, number];
  authStrategy?: 'multifile' | 'sqlite';
  autoConnect?: boolean;
  baileysAutoReconnect?: boolean;
  autoImportGroupHistory?: boolean;
  recentMessageCache?: { maxMessages?: number; ttlMs?: number };
  noiseCertificateRoot?: { publicKey: Uint8Array; serial?: number };
  customSocketConfig?: Record<string, any>;
}

export interface SenderInfo {
  senderPn: string;
  senderLid: string;
  pnJid: string;
  lidJid: string;
  cleanPn: string;
  remoteJid: string;
  isGroup: boolean;
  isNewsletter: boolean;
  fromMe: boolean;
}

export interface ResolvedIdentity {
  pn: string | null;
  lid: string | null;
  exists: boolean;
  isGroup: boolean;
  isNewsletter: boolean;
  isBot: boolean;
}

export interface ParsedQuotedMessage {
  key: {
    remoteJid: string;
    fromMe: boolean;
    id: string;
    participant?: string;
  };
  participant: string;
  message: Record<string, any> | null;
  rawMessage: Record<string, any>;
  type: string | null;
  content: any;
  text: string;
  isViewOnce: boolean;
  isEphemeral: boolean;
  isMedia: boolean;
  mimetype: string | null;
}

export interface ParsedMessage {
  type: string | null;
  content: any;
  message: Record<string, any> | null;
  text: string;
  caption: string;
  isEphemeral: boolean;
  ephemeralExpiration: number;
  isViewOnce: boolean;
  wrapperType: string | null;
  wrappers: string[];
  isMedia: boolean;
  mimetype: string | null;
  contextInfo: Record<string, any> | null;
  quoted: ParsedQuotedMessage | null;
}

export interface ExtractedViewOnce {
  isViewOnce: boolean;
  fromQuoted: boolean;
  wrapperType: string;
  mediaType: string | null;
  content: any;
  message: Record<string, any>;
  caption: string;
  mimetype: string | null;
  key: Record<string, any> | null;
}

export interface ImageCompressOptions {
  percent?: number;
  quality?: number;
  keepResolution?: boolean;
  scalePercent?: number;
  resolution?: '2160p' | '1440p' | '1080p' | '720p' | '480p' | '360p' | '240p' | number | string;
  width?: number;
  height?: number;
  maxWidth?: number;
  maxHeight?: number;
  format?: 'jpeg' | 'jpg' | 'webp' | 'png';
}

export interface VideoCompressOptions {
  percent?: number;
  crf?: number;
  codec?: 'h264' | 'h265' | 'hevc' | 'libx264' | 'libx265';
  keepResolution?: boolean;
  scalePercent?: number;
  resolution?: '2160p' | '1440p' | '1080p' | '720p' | '480p' | '360p' | '240p' | number | string;
  width?: number;
  height?: number;
  maxWidth?: number;
  maxHeight?: number;
  fps?: number;
  preset?: string;
  maxBitrate?: number | string;
  audioBitrate?: string;
  removeAudio?: boolean;
}

export interface MediaInfo {
  fileName: string;
  filePath: string | null;
  extension: string;
  mimeType: string;
  mediaType: 'video' | 'audio' | 'image' | 'unknown';
  sizeBytes: number;
  sizeFormatted: string;
  createdAt: string;
  modifiedAt: string;
  dateFormatted: string;
  width: number | null;
  height: number | null;
  resolution: string | null;
  aspectRatio: string | null;
  fps: number;
  fpsFormatted: string | null;
  totalFrames: number;
  durationSeconds: number;
  durationFormatted: string;
  bitrate: number;
  bitrateFormatted: string;
  codec: string | null;
  videoCodec: string | null;
  videoProfile: string | null;
  pixelFormat: string | null;
  colorSpace: string | null;
  hasAlpha: boolean;
  isAnimated: boolean;
  audioCodec: string | null;
  sampleRate: number | null;
  channels: number | null;
  channelLayout: string | null;
  hasVideo: boolean;
  hasAudio: boolean;
  containerFormat: string;
  tags: Record<string, any>;
}

export interface StickerWatermarkOptions {
  type?: 'text' | 'image';
  text?: string;
  image?: Buffer | string;
  opacity?: number;
  color?: string;
  width?: number;
}

export interface StickerOptions {
  pack?: string;
  packname?: string;
  author?: string;
  emojis?: string[];
  categories?: string[];
  aspect?: '1:1' | 'auto';
  watermark?: string | StickerWatermarkOptions;
  watermarkText?: string;
  watermarkImage?: Buffer | string;
  watermarkOpacity?: number;
  watermarkColor?: string;
  watermarkWidth?: number;
  sound?: Buffer | { url: string | URL } | { stream: any };
  [key: string]: any;
}

export declare class BaileysConnection extends EventEmitter {
  sock: any;
  constructor(options?: ConnectionOptions);
  getSocket(): any;
  setCacheAdapter(adapter: { get(key: string): Promise<any>; set(key: string, value: any): Promise<any> }): void;
  connectWithPairing(phoneNumber: string | number, opts?: Record<string, any>): Promise<string | null>;
  connectWithQR(opts?: Record<string, any>): Promise<void>;
  disconnect(reason?: string): Promise<void>;
  configureTmpCleanup(config?: boolean | { enabled?: boolean; autoCleanTmp?: boolean; intervalMs?: number; tmpCleanupIntervalMs?: number; minutes?: number }): void;
  cleanupTmp(maxAgeMs?: number): number;

  unwrapMessage(input: any): Record<string, any> | null;
  parseMessage(input: any): ParsedMessage;
  extractViewOnce(input: any): ExtractedViewOnce | null;
  downloadViewOnce(input: any): Promise<{ buffer: Buffer; mediaType: string | null; mimetype: string | null; caption: string; wrapperType: string; fromQuoted: boolean; content: any; message: Record<string, any> }>;
  readViewOnce(input: any): Promise<{ buffer: Buffer; mediaType: string | null; mimetype: string | null; caption: string; wrapperType: string; fromQuoted: boolean; content: any; message: Record<string, any> }>;

  compressImage(source: Buffer | string, options?: ImageCompressOptions): Promise<any>;
  compressVideo(source: Buffer | string, options?: VideoCompressOptions): Promise<any>;
  transcodeVideo(source: Buffer | string, options?: VideoCompressOptions): Promise<any>;
  convertH265ToH264(source: Buffer | string, options?: VideoCompressOptions): Promise<any>;
  convertH264ToH265(source: Buffer | string, options?: VideoCompressOptions): Promise<any>;
  compressMedia(source: Buffer | string, options?: ImageCompressOptions & VideoCompressOptions): Promise<any>;
  getMediaInfo(source: Buffer | string | Record<string, any>, options?: { fileName?: string }): Promise<MediaInfo>;
  inspectMedia(source: Buffer | string | Record<string, any>, options?: { fileName?: string }): Promise<MediaInfo>;
  probeMedia(source: Buffer | string | Record<string, any>, options?: { fileName?: string }): Promise<MediaInfo>;

  sendText(jid: string, text: string, opts?: Record<string, any>): Promise<any>;
  sendImg(jid: string, src: Buffer | string, caption?: string, opts?: Record<string, any>): Promise<any>;
  sendVideo(jid: string, src: Buffer | string, caption?: string, opts?: Record<string, any>): Promise<any>;
  sendvid(jid: string, src: Buffer | string, caption?: string, opts?: Record<string, any>): Promise<any>;
  sendVoice(jid: string, src: Buffer | string, opts?: Record<string, any>): Promise<any>;
  sendAudio(jid: string, src: Buffer | string, opts?: Record<string, any>): Promise<any>;
  sendViewOnce(jid: string, src: Buffer | string, caption?: string, opts?: Record<string, any>): Promise<any>;
  sendEphemeral(jid: string, content: string | Record<string, any>, expirationSeconds?: number, opts?: Record<string, any>): Promise<any>;
  sendSticker(jid: string, src: Buffer | string, opts?: StickerOptions): Promise<any>;
  sendsticker(jid: string, src: Buffer | string, opts?: StickerOptions): Promise<any>;
  sendPackSticker(jid: string, arraySrc: Array<Buffer | string>, opts?: StickerOptions): Promise<any[]>;
  sendAlbum(jid: string, items: Array<{ image?: Buffer | string; video?: Buffer | string; caption?: string }>, opts?: Record<string, any>): Promise<any>;
  sendStickerPack(jid: string, packData: { name?: string; publisher?: string; description?: string; cover?: Buffer | string; stickers: any[] }, opts?: Record<string, any>): Promise<any>;
  sendDoc(jid: string, src: Buffer | string, filename: string, mime?: string, caption?: string, opts?: Record<string, any>): Promise<any>;
  sendPoll(jid: string, name: string, options: string[], selectableCount?: number, opts?: Record<string, any>): Promise<any>;
  sendContact(jid: string, contactData: string | { displayName: string; phoneNumber: string; organization?: string }, opts?: Record<string, any>): Promise<any>;
  react(jid: string, key: any, emoji: string): Promise<any>;
  unreact(jid: string, key: any): Promise<any>;
  editMessage(jid: string, key: any, content: string | Record<string, any>, opts?: Record<string, any>): Promise<any>;
  messageEdit(jid: string, key: any, content: string | Record<string, any>, opts?: Record<string, any>): Promise<any>;
  deleteMessage(jid: string, key: any): Promise<any>;
  sendStatus(content: Record<string, any>, statusJidList?: string[], opts?: Record<string, any>): Promise<any>;
  sendWebview(jid: string, htmlPayload: string, opts?: Record<string, any>): Promise<any>;
  sendWebView(jid: string, htmlPayload: string, opts?: Record<string, any>): Promise<any>;

  normalizeJid(jid: string): string;
  convertPn(pnJidOrNumber: string | number): Promise<string | null>;
  convertLid(lidJid: string): Promise<string | null>;
  resolveIdentity(jidOrNumber: string | number): Promise<ResolvedIdentity>;
  extractSender(m: any): SenderInfo;
  resolveSender(m: any): Promise<SenderInfo>;

  getGroupMetadata(jid: string, forceRefresh?: boolean): Promise<any>;
  updateGroupSubject(jid: string, subject: string): Promise<any>;
  updateGroupDescription(jid: string, description: string): Promise<any>;
  updateGroupSetting(jid: string, setting: 'announcement' | 'not_announcement' | 'locked' | 'unlocked'): Promise<any>;
  getGroupInviteCode(jid: string): Promise<string>;
  revokeGroupInviteCode(jid: string): Promise<string>;
  acceptGroupInvite(code: string): Promise<any>;
  groupParticipantsUpdate(jid: string, participants: string | string[], action: 'add' | 'remove' | 'promote' | 'demote'): Promise<any>;
  groupAdd(jid: string, participants: string | string[]): Promise<any>;
  groupKick(jid: string, participants: string | string[]): Promise<any>;
  groupPromote(jid: string, participants: string | string[]): Promise<any>;
  groupDemote(jid: string, participants: string | string[]): Promise<any>;
  isParticipantAdmin(metadata: any, participantJid: string): boolean;
  isBotAdmin(metadata: any): boolean;
  downloadMediaMessage(message: any): Promise<Buffer>;

  fetchPrivacySettings(): Promise<any>;
  updateLastSeenPrivacy(val: string): Promise<any>;
  updateOnlinePrivacy(val: string): Promise<any>;
  updateProfilePicturePrivacy(val: string): Promise<any>;
  updateStatusPrivacy(val: string): Promise<any>;
  updateReadReceiptsPrivacy(val: string): Promise<any>;
  fetchBlocklist(): Promise<string[]>;
  blockUser(jid: string): Promise<any>;
  unblockUser(jid: string): Promise<any>;
  starMessage(jid: string, key: any, star?: boolean): Promise<any>;
  unstarMessage(jid: string, key: any): Promise<any>;
  pinMessage(jid: string, key: any, durationSeconds?: number): Promise<any>;
  unpinMessage(jid: string, key: any): Promise<any>;
  archiveChat(jid: string, lastMessages: any[]): Promise<any>;
  unarchiveChat(jid: string, lastMessages: any[]): Promise<any>;
  muteChat(jid: string, durationMs: number, lastMessages: any[]): Promise<any>;
  unmuteChat(jid: string, lastMessages: any[]): Promise<any>;
  disappearingMessagesInChat(jid: string, timerSeconds?: number): Promise<any>;
  getSocketStatus(): string;
  getAgents(): Promise<any[]>;
  getChatAssignment(jid: string): Promise<any | undefined>;
  getAssignedChats(agent: string | Record<string, any>): Promise<string[]>;
  assignChat(jid: string, agent: string | Record<string, any>): Promise<void>;
  unassignChat(jid: string): Promise<void>;
  rejectCall(callId: string, callFrom: string): Promise<any>;
}

export declare class Logger {
  constructor(options?: Record<string, any>);
  badge(text: string, style?: 'success' | 'error' | 'warn' | 'info' | 'cyan' | 'purple' | 'dark'): string;
  printBox(title: string, lines: string | string[], theme?: 'success' | 'error' | 'warn' | 'info'): void;
  printBanner(customData?: Record<string, any>): void;
  info(tag: string, ...args: any[]): void;
  success(tag: string, ...args: any[]): void;
  warn(tag: string, ...args: any[]): void;
  error(tag: string, ...args: any[]): void;
  debug(tag: string, ...args: any[]): void;
}

export declare function unwrapMessage(input: any): Record<string, any> | null;
export declare function parseMessage(input: any): ParsedMessage;
export declare function extractViewOnce(input: any): ExtractedViewOnce | null;
export declare function compressImage(source: Buffer | string, options?: ImageCompressOptions): Promise<any>;
export declare function compressVideo(source: Buffer | string, options?: VideoCompressOptions): Promise<any>;
export declare function transcodeVideo(source: Buffer | string, options?: VideoCompressOptions): Promise<any>;
export declare function convertH265ToH264(source: Buffer | string, options?: VideoCompressOptions): Promise<any>;
export declare function convertH264ToH265(source: Buffer | string, options?: VideoCompressOptions): Promise<any>;
export declare function compressMedia(source: Buffer | string, options?: ImageCompressOptions & VideoCompressOptions): Promise<any>;
export declare function getMediaInfo(source: Buffer | string, options?: { fileName?: string }): Promise<MediaInfo>;
export declare function inspectMedia(source: Buffer | string, options?: { fileName?: string }): Promise<MediaInfo>;
export declare function probeMedia(source: Buffer | string, options?: { fileName?: string }): Promise<MediaInfo>;
export declare function formatBytes(bytes: number): string;
export declare function formatDuration(seconds: number): string;

export declare class AuthManager {
  constructor(options?: Record<string, any>);
  initAuth(sessionName?: string, pinoLogger?: any, options?: { authStrategy?: 'multifile' | 'sqlite' }): Promise<any>;
  migrateToSqlite(sessionName?: string, targetDbPath?: string): Promise<any>;
  clearSession(sessionPath: string): void;
}

export declare class ConnectionGuard {
  constructor(options?: Record<string, any>);
}

export declare class MessageBuilder {
  constructor(options?: Record<string, any>);
}

export declare class MediaProcessor {
  constructor(options?: Record<string, any>);
  toBuffer(source: Buffer | string): Promise<Buffer>;
  processVoice(source: Buffer | string): Promise<{ buffer: Buffer; mimetype: string; ptt: boolean }>;
  processVideo(source: Buffer | string): Promise<{ buffer: Buffer; mimetype: string }>;
  createSticker(source: Buffer | string, metadata?: StickerOptions): Promise<Buffer>;
  compressImage(source: Buffer | string, options?: ImageCompressOptions): Promise<any>;
  compressVideo(source: Buffer | string, options?: VideoCompressOptions): Promise<any>;
  transcodeVideo(source: Buffer | string, options?: VideoCompressOptions): Promise<any>;
  convertH265ToH264(source: Buffer | string, options?: VideoCompressOptions): Promise<any>;
  convertH264ToH265(source: Buffer | string, options?: VideoCompressOptions): Promise<any>;
  compressMedia(source: Buffer | string, options?: ImageCompressOptions & VideoCompressOptions): Promise<any>;
  getMediaInfo(source: Buffer | string, options?: { fileName?: string }): Promise<MediaInfo>;
  inspectMedia(source: Buffer | string, options?: { fileName?: string }): Promise<MediaInfo>;
  probeMedia(source: Buffer | string, options?: { fileName?: string }): Promise<MediaInfo>;
}

export declare class RateLimiter extends EventEmitter {
  constructor(options?: Record<string, any>);
  acquire(rawJid: string): Promise<void>;
}

export declare class LidPnResolver {
  constructor(options?: Record<string, any>);
}

export declare class GroupMetadataCache {
  constructor(options?: Record<string, any>);
}

export declare class AIRich {
  items: any[];
  constructor(sock: any, options?: Record<string, any>);
  setTitle(title: string): this;
  setFooter(footer: string): this;
  addText(text: string, opts?: Record<string, any>): this;
  addSuggest(suggestions: string[], opts?: Record<string, any>): this;
  addImage(url: string, opts?: Record<string, any>): this;
  addVideo(url: string, opts?: Record<string, any>): this;
  addCode(language: string, code: string, opts?: Record<string, any>): this;
  addTable(rows: string[][], opts?: Record<string, any>): this;
  addProduct(product: Record<string, any>, opts?: Record<string, any>): this;
  addPost(post: Record<string, any>, opts?: Record<string, any>): this;
  addReels(reels: Record<string, any> | Array<Record<string, any>>, opts?: Record<string, any>): this;
  addSection(section: any, opts?: Record<string, any>): this;
  addTip(text: string, opts?: Record<string, any>): this;
  addSource(sources: Array<Record<string, any>>, opts?: Record<string, any>): this;
  addWidget(widget: Record<string, any>, opts?: Record<string, any>): this;
  addFooterAction(action: Record<string, any>, opts?: Record<string, any>): this;
  addMetadata(text: string, opts?: Record<string, any>): this;
  addHtml(html: string, opts?: Record<string, any>): this;
  addWebView(html: string, opts?: Record<string, any>): this;
  delete(id: string): this;
  send(jid: string, opts?: Record<string, any>): Promise<any>;
  sendEdit(opts?: Record<string, any>): Promise<any>;
  static newLayout(type: string, items: any[]): any;
}

export declare class Button {
  constructor(sock: any, options?: Record<string, any>);
  setImage(src: Buffer | string): this;
  setVideo(src: Buffer | string): this;
  setTitle(title: string): this;
  setBody(body: string): this;
  setFooter(footer: string): this;
  addReply(displayText: string, id: string): this;
  addCall(displayText: string, phoneNumber: string): this;
  addUrl(displayText: string, url: string): this;
  addCopy(displayText: string, copyCode: string): this;
  addSelection(title: string): any;
  build(jid: string, opts?: Record<string, any>): Promise<any>;
  send(jid: string, opts?: Record<string, any>): Promise<any>;
}

export declare class ButtonV2 extends Button {}

export declare class Carousel {
  constructor(sock: any, options?: Record<string, any>);
  setBody(body: string): this;
  setFooter(footer: string): this;
  addCard(cards: any | any[]): this;
  send(jid: string, opts?: Record<string, any>): Promise<any>;
}

export declare const Toolkit: Record<string, any>;
export declare const VERSION: string;
export declare const interactiveVersion: string;
export declare const libVersion: string;
export declare const libraryVersion: string;
export declare function getLibraryVersion(): string;
export declare function sendWebview(sock: any, jid: string, htmlPayload: string, options?: Record<string, any>): Promise<any>;
export declare function sendWebView(sock: any, jid: string, htmlPayload: string, options?: Record<string, any>): Promise<any>;
export declare function makeSticker(mediaBuffer: Buffer, mime?: string | StickerOptions, metadata?: StickerOptions): Promise<Buffer>;
export declare function createStickerWithWatermark(mediaBuffer: Buffer, mime?: string | StickerOptions, options?: StickerOptions): Promise<Buffer>;
export declare function buildExifBuffer(packName?: string, author?: string, emojis?: string[]): Buffer;
export declare function injectExif(buf: Buffer, exifData: Buffer): Buffer;
export declare function writeExif(webpPath: string, packName: string, author: string, emojis?: string[]): Promise<string>;
export declare const stickerLib: Record<string, any>;
export declare function watchAndReload(dirPath: string, callback: (filename: string, eventType: string) => void, opts?: Record<string, any>): { close: () => void };

export default BaileysConnection;
