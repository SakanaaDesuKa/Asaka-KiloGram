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
  version?: [number, number, number];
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

  sendText(jid: string, text: string, opts?: Record<string, any>): Promise<any>;
  sendImg(jid: string, src: Buffer | string, caption?: string, opts?: Record<string, any>): Promise<any>;
  sendVideo(jid: string, src: Buffer | string, caption?: string, opts?: Record<string, any>): Promise<any>;
  sendvid(jid: string, src: Buffer | string, caption?: string, opts?: Record<string, any>): Promise<any>;
  sendVoice(jid: string, src: Buffer | string, opts?: Record<string, any>): Promise<any>;
  sendAudio(jid: string, src: Buffer | string, opts?: Record<string, any>): Promise<any>;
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
  rejectCall(callId: string, callFrom: string): Promise<any>;
}

export declare class Logger {
  constructor(options?: Record<string, any>);
  info(tag: string, ...args: any[]): void;
  success(tag: string, ...args: any[]): void;
  warn(tag: string, ...args: any[]): void;
  error(tag: string, ...args: any[]): void;
  debug(tag: string, ...args: any[]): void;
}

export declare class AuthManager {
  constructor(options?: Record<string, any>);
  initAuth(sessionName?: string, pinoLogger?: any): Promise<any>;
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
