import crypto from 'crypto';
import {
  generateWAMessage,
  generateWAMessageFromContent,
  prepareWAMessageMedia,
  generateMessageID,
} from '@whiskeysockets/baileys';
import { logger as defaultLogger } from '../core/logger.js';
import { mediaProcessor as defaultMediaProcessor } from './mediaProcessor.js';
import { rateLimiter as defaultRateLimiter } from './rateLimiter.js';
import { jidNormalizedUser, toPnJid } from '../identity/jidUtils.js';

export class MessageBuilder {
  constructor(options = {}) {
    this.logger = options.logger || defaultLogger;
    this.mediaProcessor = options.mediaProcessor || defaultMediaProcessor;
    this.rateLimiter = options.rateLimiter || defaultRateLimiter;
  }

  async _sendWithLimit(sock, rawJid, content, opts = {}) {
    if (!sock?.sendMessage) {
      throw new Error('Socket WhatsApp belum terhubung.');
    }

    const jid = jidNormalizedUser(rawJid);
    await this.rateLimiter.acquire(jid);

    try {
      const result = await sock.sendMessage(jid, content, opts);
      this.rateLimiter.recordSuccess(jid);

      // Cache outgoing message payload so editMessage and getMessage can reference it later.
      if (result?.key?.id && result?.message) {
        if (sock.messageCache?.set && typeof sock.messageCache.set === 'function') {
          sock.messageCache.set(result.key.id, result.message);
        }
      }

      return result;
    } catch (err) {
      this.rateLimiter.recordFailure(jid, err);
      throw err;
    }
  }

  async sendText(sock, jid, text, opts = {}) {
    return this._sendWithLimit(sock, jid, { text: String(text || '') }, opts);
  }

  async sendImg(sock, jid, src, caption = '', opts = {}) {
    const buffer = await this.mediaProcessor.toBuffer(src);
    return this._sendWithLimit(
      sock,
      jid,
      {
        image: buffer,
        caption: caption || undefined,
        ...opts.contentOptions,
      },
      opts
    );
  }

  async sendVideo(sock, jid, src, caption = '', opts = {}) {
    const { buffer, mimetype } = await this.mediaProcessor.processVideo(src);
    return this._sendWithLimit(
      sock,
      jid,
      {
        video: buffer,
        mimetype: mimetype || 'video/mp4',
        caption: caption || undefined,
        ...opts.contentOptions,
      },
      opts
    );
  }

  async sendvid(sock, jid, src, caption = '', opts = {}) {
    return this.sendVideo(sock, jid, src, caption, opts);
  }

  async sendVoice(sock, jid, src, opts = {}) {
    const { buffer, mimetype, ptt } = await this.mediaProcessor.processVoice(src);
    return this._sendWithLimit(
      sock,
      jid,
      {
        audio: buffer,
        mimetype,
        ptt,
        ...opts.contentOptions,
      },
      opts
    );
  }

  async sendAudio(sock, jid, src, opts = {}) {
    const buffer = await this.mediaProcessor.toBuffer(src);
    return this._sendWithLimit(
      sock,
      jid,
      {
        audio: buffer,
        mimetype: opts.mimetype || 'audio/mp4',
        ptt: false,
        ...opts.contentOptions,
      },
      opts
    );
  }

  async sendSticker(sock, jid, src, opts = {}) {
    const stickerBuffer = await this.mediaProcessor.createSticker(src, opts);
    return this._sendWithLimit(
      sock,
      jid,
      {
        sticker: stickerBuffer,
        ...opts.contentOptions,
      },
      opts
    );
  }

  async sendsticker(sock, jid, src, opts = {}) {
    return this.sendSticker(sock, jid, src, opts);
  }

  // Send multiple stickers sequentially with a short pause to avoid burst throttling.
  async sendPackSticker(sock, jid, arraySrc = [], opts = {}) {
    if (!Array.isArray(arraySrc) || arraySrc.length === 0) {
      throw new Error('Daftar sticker (arraySrc) harus berupa array yang tidak kosong.');
    }

    const results = [];
    for (let i = 0; i < arraySrc.length; i++) {
      const src = arraySrc[i];
      const res = await this.sendSticker(sock, jid, src, opts);
      results.push(res);
      if (i < arraySrc.length - 1) {
        await new Promise((resolve) => setTimeout(resolve, 800));
      }
    }
    return results;
  }

  // Group multiple images/videos into a single WhatsApp album via parent-child messageAssociation.
  async sendAlbum(sock, jid, items = [], options = {}) {
    if (!sock?.user?.id) {
      throw new Error('Socket WhatsApp belum terhubung / terautentikasi.');
    }
    if (!Array.isArray(items) || items.length === 0) {
      throw new Error('Daftar items album harus berupa array dan tidak boleh kosong.');
    }

    const targetJid = jidNormalizedUser(jid);
    await this.rateLimiter.acquire(targetJid);

    try {
      const processedItems = await Promise.all(
        items.map(async (item) => {
          const content = { ...item };
          if (content.image) {
            if (typeof content.image === 'string') {
              content.image = await this.mediaProcessor.toBuffer(content.image);
            }
          } else if (content.video) {
            if (typeof content.video === 'string') {
              content.video = await this.mediaProcessor.toBuffer(content.video);
            }
          }
          return content;
        })
      );

      const messageSecret = new Uint8Array(crypto.randomBytes(32));

      const messageContent = {
        messageContextInfo: {
          messageSecret,
        },
        albumMessage: {
          expectedImageCount: processedItems.filter((a) => a?.image).length,
          expectedVideoCount: processedItems.filter((a) => a?.video).length,
        },
      };

      const generationOptions = {
        userJid: sock.user.id,
        upload: sock.waUploadToServer,
        quoted: options?.quoted || null,
        ephemeralExpiration: options?.quoted?.expiration ?? 0,
      };

      const album = generateWAMessageFromContent(targetJid, messageContent, generationOptions);

      await sock.relayMessage(album.key.remoteJid, album.message, {
        messageId: album.key.id,
        ...options.relayOptions,
      });

      await Promise.all(
        processedItems.map(async (content) => {
          const mediaSecret = new Uint8Array(crypto.randomBytes(32));

          const mediaMsg = await generateWAMessage(
            album.key.remoteJid,
            content,
            {
              upload: sock.waUploadToServer,
              ephemeralExpiration: options?.quoted?.expiration ?? 0,
            }
          );

          mediaMsg.message.messageContextInfo = {
            messageSecret: mediaSecret,
            messageAssociation: {
              associationType: 1,
              parentMessageKey: album.key,
            },
          };

          return sock.relayMessage(
            mediaMsg.key.remoteJid,
            mediaMsg.message,
            {
              messageId: mediaMsg.key.id,
            }
          );
        })
      );

      this.rateLimiter.recordSuccess(targetJid);
      return album;
    } catch (err) {
      this.rateLimiter.recordFailure(targetJid, err);
      throw err;
    }
  }

  // Relay a third-party WhatsApp stickerPackMessage with uploaded WebP cover metadata.
  async sendStickerPack(sock, jid, packData = {}, options = {}) {
    if (!sock?.user?.id) {
      throw new Error('Socket WhatsApp belum terhubung / terautentikasi.');
    }

    const {
      name = 'Asaka Sticker Pack',
      publisher = 'Asaka',
      description = '',
      cover,
      stickers = [],
    } = packData;

    if (!Array.isArray(stickers) || stickers.length === 0) {
      throw new Error('packData.stickers harus berupa array stiker dan tidak boleh kosong.');
    }

    const targetJid = jidNormalizedUser(jid);
    await this.rateLimiter.acquire(targetJid);

    try {
      const coverSource = cover || (stickers[0]?.data || stickers[0]?.buffer || stickers[0]?.sticker || stickers[0]);
      if (!coverSource) {
        throw new Error('Cover sticker pack tidak ditemukan (harus berupa Buffer, path lokal, atau URL).');
      }

      const coverBuffer = await this.mediaProcessor.toBuffer(coverSource);

      const mediaMessage = await prepareWAMessageMedia(
        {
          document: coverBuffer,
          mimetype: 'image/webp',
          fileName: 'cover.webp',
        },
        {
          upload: sock.waUploadToServer,
        }
      );

      const docInfo = mediaMessage?.documentMessage;
      if (!docInfo) {
        throw new Error('Gagal mengunggah gambar cover sticker pack ke server WhatsApp.');
      }

      const formattedStickers = await Promise.all(
        stickers.map(async (s) => {
          let data;
          let emojis = [];
          let isAnimated = false;
          let accessibilityLabel = '';
          let isLottie = false;

          if (Buffer.isBuffer(s)) {
            data = s;
          } else if (typeof s === 'string') {
            data = await this.mediaProcessor.toBuffer(s);
          } else if (s && typeof s === 'object') {
            const raw = s.data || s.buffer || s.sticker || s.url;
            if (Buffer.isBuffer(raw)) {
              data = raw;
            } else if (typeof raw === 'string') {
              data = await this.mediaProcessor.toBuffer(raw);
            }
            if (Array.isArray(s.emojis) && s.emojis.length > 0) {
              emojis = s.emojis;
            }
            if (s.isAnimated) isAnimated = true;
            if (s.accessibilityLabel) accessibilityLabel = s.accessibilityLabel;
            if (s.isLottie) isLottie = true;
          }

          if (!data || !Buffer.isBuffer(data)) {
            throw new Error('Setiap stiker dalam packData.stickers harus berupa Buffer, path lokal, atau URL webp.');
          }

          const hash = crypto.createHash('sha256').update(data).digest('base64');
          const safeFileName = hash.replace(/\+/g, '-').replace(/\//g, '_') + '.webp';

          return {
            fileName: safeFileName,
            isAnimated,
            emojis,
            accessibilityLabel,
            isLottie,
            mimetype: 'image/webp',
          };
        })
      );

      const stickerPackId = generateMessageID();
      const quoted = options.quoted || null;

      const stickerPackMessage = {
        stickerPackId,
        name,
        publisher,
        packDescription: description || '',
        stickers: formattedStickers,
        fileLength: docInfo.fileLength,
        fileSha256: docInfo.fileSha256,
        fileEncSha256: docInfo.fileEncSha256,
        mediaKey: docInfo.mediaKey,
        directPath: docInfo.directPath,
        mediaKeyTimestamp: docInfo.mediaKeyTimestamp || Math.floor(Date.now() / 1000).toString(),
        trayIconFileName: `${stickerPackId}.webp`,
        imageDataHash: docInfo.fileSha256.toString('base64'),
        stickerPackSize: docInfo.fileLength,
        stickerPackOrigin: 'THIRD_PARTY',
        contextInfo: options.contextInfo || (quoted ? {
          stanzaId: quoted.key?.id,
          participant: quoted.key?.participant || quoted.key?.remoteJid,
          quotedMessage: quoted.message,
        } : {}),
      };

      const result = await sock.relayMessage(
        targetJid,
        { stickerPackMessage },
        options.relayOptions || {}
      );

      this.rateLimiter.recordSuccess(targetJid);
      return result;
    } catch (err) {
      this.rateLimiter.recordFailure(targetJid, err);
      throw err;
    }
  }

  async sendDoc(sock, jid, src, filename, mime = 'application/octet-stream', caption = '', opts = {}) {
    const buffer = await this.mediaProcessor.toBuffer(src);
    return this._sendWithLimit(
      sock,
      jid,
      {
        document: buffer,
        fileName: filename || 'file.bin',
        mimetype: mime,
        caption: caption || undefined,
        ...opts.contentOptions,
      },
      opts
    );
  }

  async sendPoll(sock, jid, name, options = [], selectableCount = 1, opts = {}) {
    return this._sendWithLimit(
      sock,
      jid,
      {
        poll: {
          name,
          values: options,
          selectableCount: Number(selectableCount) || 1,
        },
      },
      opts
    );
  }

  async sendContact(sock, jid, contactData, opts = {}) {
    let vcard = '';
    let displayName = 'Contact';

    if (typeof contactData === 'string') {
      vcard = contactData;
    } else if (contactData && typeof contactData === 'object') {
      displayName = contactData.displayName || 'Contact';
      const phone = String(contactData.phoneNumber || '').replace(/\D/g, '');
      vcard = [
        'BEGIN:VCARD',
        'VERSION:3.0',
        `FN:${displayName}`,
        `ORG:${contactData.organization || 'Asaka-KiloGram'};`,
        `TEL;type=CELL;type=VOICE;waid=${phone}:+${phone}`,
        'END:VCARD',
      ].join('\n');
    }

    return this._sendWithLimit(
      sock,
      jid,
      {
        contacts: {
          displayName,
          contacts: [{ vcard }],
        },
      },
      opts
    );
  }

  async react(sock, jid, key, emoji) {
    return this._sendWithLimit(sock, jid, {
      react: {
        text: emoji || '',
        key,
      },
    });
  }

  async unreact(sock, jid, key) {
    return this.react(sock, jid, key, '');
  }

  // Edit text, replace media, or update media captions in-place via ProtocolMessage type 14.
  async editMessage(sock, jid, key, content, opts = {}) {
    if (!key || !key.id) {
      throw new Error('Key pesan yang akan diedit wajib disertakan (memiliki id).');
    }

    const targetJid = jidNormalizedUser(jid);

    let editContent = {};
    if (typeof content === 'string') {
      editContent = { text: content };
    } else if (content && typeof content === 'object') {
      editContent = { ...content };
    } else {
      throw new Error('Konten edit pesan harus berupa string atau object.');
    }

    if (editContent.image && typeof editContent.image === 'string') {
      editContent.image = await this.mediaProcessor.toBuffer(editContent.image);
    }
    if (editContent.video && typeof editContent.video === 'string') {
      const processed = await this.mediaProcessor.processVideo(editContent.video);
      editContent.video = processed.buffer;
      editContent.mimetype = processed.mimetype || editContent.mimetype || 'video/mp4';
    }
    if (editContent.audio && typeof editContent.audio === 'string') {
      editContent.audio = await this.mediaProcessor.toBuffer(editContent.audio);
    }
    if (editContent.document && typeof editContent.document === 'string') {
      editContent.document = await this.mediaProcessor.toBuffer(editContent.document);
    }

    const hasNewMedia = Boolean(editContent.image || editContent.video || editContent.audio || editContent.document);

    if (hasNewMedia) {
      const payload = {
        ...editContent,
        edit: key,
        ...opts.contentOptions,
      };
      return this._sendWithLimit(sock, targetJid, payload, opts);
    }

    const captionOrText = editContent.caption !== undefined ? editContent.caption : editContent.text;
    const originalMessage =
      opts.originalMessage ||
      (sock?.messageCache?.get && sock.messageCache.get(key.id)) ||
      (sock?.loadMessage && (await sock.loadMessage(key.id).catch(() => null))) ||
      (sock?.getMessage && (await sock.getMessage(key).catch(() => null)));

    if (originalMessage && typeof originalMessage === 'object') {
      const mediaType = Object.keys(originalMessage).find((k) =>
        ['imageMessage', 'videoMessage', 'documentMessage'].includes(k)
      );

      if (mediaType && originalMessage[mediaType]) {
        const updatedMedia = {
          ...originalMessage[mediaType],
          caption: String(captionOrText || ''),
        };

        const editProtocol = {
          protocolMessage: {
            key,
            type: 14,
            editedMessage: {
              [mediaType]: updatedMedia,
            },
            timestampMs: Date.now(),
          },
        };

        await this.rateLimiter.acquire(targetJid);
        try {
          const res = await sock.relayMessage(targetJid, editProtocol, {
            messageId: sock.generateMessageTag ? sock.generateMessageTag() : undefined,
            additionalAttributes: { edit: '1' },
            ...opts.relayOptions,
          });
          this.rateLimiter.recordSuccess(targetJid);

          if (sock.messageCache?.set) {
            sock.messageCache.set(key.id, {
              ...originalMessage,
              [mediaType]: updatedMedia,
            });
          }

          return res;
        } catch (err) {
          this.rateLimiter.recordFailure(targetJid, err);
          throw err;
        }
      }
    }

    const payload = {
      text: String(captionOrText || ''),
      edit: key,
      ...opts.contentOptions,
    };

    return this._sendWithLimit(sock, targetJid, payload, opts);
  }

  async messageEdit(sock, jid, key, content, opts = {}) {
    return this.editMessage(sock, jid, key, content, opts);
  }

  // Keep bypassDownload disabled so WhatsApp renders the HTML webview without attachment warnings.
  async sendWebview(sock, jid, htmlPayload, options = {}) {
    const { AIRich } = await import('../builder/MessageBuilder.js');
    const { title = 'Interactive View', quoted = null, ...opts } = options;
    const rich = new AIRich(sock, { unsupportedTypeAlert: false });

    if (title) rich.setTitle(title);
    rich.addHtml(htmlPayload);

    return await rich.send(jid, {
      quoted,
      bypassDownload: false,
      forwarded: true,
      ...opts,
    });
  }

  async sendWebView(sock, jid, htmlPayload, options = {}) {
    return this.sendWebview(sock, jid, htmlPayload, options);
  }

  async deleteMessage(sock, jid, key) {
    return this._sendWithLimit(sock, jid, {
      delete: key,
    });
  }

  async sendStatus(sock, content, statusJidList = [], opts = {}) {
    const normList = Array.isArray(statusJidList) ? statusJidList.map(toPnJid) : [];
    return this._sendWithLimit(sock, 'status@broadcast', content, {
      statusJidList: normList.length > 0 ? normList : undefined,
      ...opts,
    });
  }

  async fetchPrivacySettings(sock) {
    return await sock.fetchPrivacySettings();
  }

  async updateLastSeenPrivacy(sock, value) {
    return await sock.updateLastSeenPrivacy(value);
  }

  async updateOnlinePrivacy(sock, value) {
    return await sock.updateOnlinePrivacy(value);
  }

  async updateProfilePicturePrivacy(sock, value) {
    return await sock.updateProfilePicturePrivacy(value);
  }

  async updateStatusPrivacy(sock, value) {
    return await sock.updateStatusPrivacy(value);
  }

  async updateReadReceiptsPrivacy(sock, value) {
    return await sock.updateReadReceiptsPrivacy(value);
  }

  async fetchBlocklist(sock) {
    return await sock.fetchBlocklist();
  }

  async blockUser(sock, jid) {
    return await sock.updateBlockStatus(toPnJid(jid), 'block');
  }

  async unblockUser(sock, jid) {
    return await sock.updateBlockStatus(toPnJid(jid), 'unblock');
  }

  async starMessage(sock, jid, key, star = true) {
    return await sock.chatModify(
      {
        star: {
          messages: [{ id: key.id, fromMe: key.fromMe }],
          star,
        },
      },
      jidNormalizedUser(jid)
    );
  }

  async unstarMessage(sock, jid, key) {
    return this.starMessage(sock, jid, key, false);
  }

  async pinMessage(sock, jid, key, durationSeconds = 86400) {
    return await sock.sendMessage(jidNormalizedUser(jid), {
      pin: {
        type: 1,
        key,
        time: durationSeconds,
      },
    });
  }

  async unpinMessage(sock, jid, key) {
    return await sock.sendMessage(jidNormalizedUser(jid), {
      pin: {
        type: 0,
        key,
      },
    });
  }

  // Require non-empty lastMessages before calling chatModify to prevent forced WhatsApp logout.
  async _safeChatModify(sock, jid, modObject, lastMessages) {
    if (!lastMessages || (Array.isArray(lastMessages) && lastMessages.length === 0)) {
      this.logger.warn(
        'MSG',
        `chatModify dibatalkan: 'lastMessages' tidak boleh kosong/tidak terverifikasi untuk mencegah logout paksa WhatsApp.`
      );
      return false;
    }

    const normJid = jidNormalizedUser(jid);
    return await sock.chatModify(modObject, normJid);
  }

  async archiveChat(sock, jid, lastMessages) {
    return this._safeChatModify(sock, jid, { archive: true, lastMessages }, lastMessages);
  }

  async unarchiveChat(sock, jid, lastMessages) {
    return this._safeChatModify(sock, jid, { archive: false, lastMessages }, lastMessages);
  }

  async muteChat(sock, jid, durationMs, lastMessages) {
    const muteTime = durationMs ? Date.now() + durationMs : 8 * 3600 * 1000;
    return this._safeChatModify(sock, jid, { mute: muteTime, lastMessages }, lastMessages);
  }

  async unmuteChat(sock, jid, lastMessages) {
    return this._safeChatModify(sock, jid, { mute: null, lastMessages }, lastMessages);
  }

  async disappearingMessagesInChat(sock, jid, timerSeconds = 0) {
    return await sock.sendMessage(jidNormalizedUser(jid), {
      disappearingMessagesInChat: timerSeconds,
    });
  }

  async rejectCall(sock, callId, callFrom) {
    if (typeof sock.rejectCall === 'function') {
      return await sock.rejectCall(callId, callFrom);
    }
  }
}

export const messageBuilder = new MessageBuilder();
export default messageBuilder;
