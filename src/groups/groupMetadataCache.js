import { logger as defaultLogger } from '../core/logger.js';
import {
  jidNormalizedUser,
  isJidGroup,
  isLidUser,
  isPnUser,
  areJidsSameUser,
  extractPhoneNumber,
} from '../identity/jidUtils.js';

export class GroupMetadataCache {
  constructor(options = {}) {
    this.logger = options.logger || defaultLogger;
    this.ttlMs = options.ttlMs || 300_000;
    this.cache = new Map();
  }

  set(jid, metadata, customTtlMs) {
    if (!jid || !metadata) return;
    const normalized = jidNormalizedUser(jid);
    const ttl = customTtlMs || this.ttlMs;
    this.cache.set(normalized, {
      data: metadata,
      expiresAt: Date.now() + ttl,
    });
  }

  get(jid) {
    if (!jid) return undefined;
    const normalized = jidNormalizedUser(jid);
    const entry = this.cache.get(normalized);
    if (!entry) return undefined;

    if (Date.now() > entry.expiresAt) {
      this.cache.delete(normalized);
      return undefined;
    }
    return entry.data;
  }

  delete(jid) {
    if (!jid) return;
    this.cache.delete(jidNormalizedUser(jid));
  }

  clear() {
    this.cache.clear();
  }

  // Keep cached group metadata synchronized with live group and participant events.
  bindSocketEvents(sock) {
    if (!sock?.ev) return;

    sock.ev.on('groups.update', (updates) => {
      if (!Array.isArray(updates)) return;
      for (const update of updates) {
        const jid = update?.id;
        if (!jid) continue;
        const current = this.get(jid);
        if (current) {
          const merged = { ...current, ...update };
          this.set(jid, merged);
          this.logger.debug('GROUP', `Cache metadata diperbarui untuk grup ${jid}`);
        }
      }
    });

    sock.ev.on('group-participants.update', (event) => {
      const { id: jid, participants, action } = event || {};
      if (!jid || !participants || !action) return;

      const current = this.get(jid);
      if (!current || !Array.isArray(current.participants)) {
        this.delete(jid);
        return;
      }

      const participantMap = new Map(current.participants.map((p) => [p.id, p]));

      for (const pJid of participants) {
        if (action === 'add') {
          participantMap.set(pJid, { id: pJid, admin: null });
        } else if (action === 'remove') {
          participantMap.delete(pJid);
        } else if (action === 'promote') {
          const existing = participantMap.get(pJid) || { id: pJid };
          participantMap.set(pJid, { ...existing, admin: 'admin' });
        } else if (action === 'demote') {
          const existing = participantMap.get(pJid) || { id: pJid };
          participantMap.set(pJid, { ...existing, admin: null });
        }
      }

      current.participants = Array.from(participantMap.values());
      current.size = current.participants.length;
      this.set(jid, current);
      this.logger.debug('GROUP', `Partisipan grup ${jid} diperbarui (${action}: ${participants.length})`);
    });

    sock.ev.on('groups.upsert', (newGroups) => {
      if (!Array.isArray(newGroups)) return;
      for (const group of newGroups) {
        if (group?.id) {
          this.set(group.id, group);
        }
      }
    });
  }

  async getGroupMetadata(sock, jid, forceRefresh = false) {
    if (!jid || !isJidGroup(jid)) {
      throw new Error(`JID ${jid} bukan JID grup WhatsApp yang valid.`);
    }

    const norm = jidNormalizedUser(jid);

    if (!forceRefresh) {
      const cached = this.get(norm);
      if (cached) return cached;
    }

    if (!sock?.groupMetadata) {
      throw new Error('Socket tidak siap untuk mengambil groupMetadata.');
    }

    const metadata = await sock.groupMetadata(norm);
    if (metadata) {
      this.set(norm, metadata);
    }
    return metadata;
  }

  // Match participant admin status across both PN and LID representations.
  isParticipantAdmin(metadata, participantJid, client) {
    if (!metadata || !Array.isArray(metadata.participants) || !participantJid) {
      return false;
    }

    const targetNorm = jidNormalizedUser(participantJid);
    const targetPhone = extractPhoneNumber(targetNorm);

    let mappedPn = null;
    let mappedLid = null;
    if (client?.lidPnResolver) {
      if (isLidUser(targetNorm)) {
        mappedPn = client.lidPnResolver.lidToPn.get(targetNorm);
      } else if (isPnUser(targetNorm)) {
        mappedLid = client.lidPnResolver.pnToLid.get(targetNorm);
      }
    }

    const participant = metadata.participants.find((p) => {
      const pId = jidNormalizedUser(p.id);
      if (areJidsSameUser(pId, targetNorm)) return true;
      if (mappedPn && areJidsSameUser(pId, mappedPn)) return true;
      if (mappedLid && areJidsSameUser(pId, mappedLid)) return true;
      if (targetPhone && extractPhoneNumber(pId) === targetPhone) return true;
      if (p.phoneNumber && p.phoneNumber === targetPhone) return true;
      if (p.jid && (areJidsSameUser(p.jid, targetNorm) || (mappedPn && areJidsSameUser(p.jid, mappedPn)))) return true;
      return false;
    });

    return Boolean(participant && (participant.admin === 'admin' || participant.admin === 'superadmin'));
  }

  isBotAdmin(sock, metadata, client) {
    if (!metadata || !Array.isArray(metadata.participants)) {
      return false;
    }

    const botPn = jidNormalizedUser(sock?.user?.id || '');
    const botLid = jidNormalizedUser(sock?.user?.lid || sock?.authState?.creds?.me?.lid || '');
    const botPhone = extractPhoneNumber(botPn);

    const botParticipant = metadata.participants.find((p) => {
      const pId = jidNormalizedUser(p.id);
      if (botPn && areJidsSameUser(pId, botPn)) return true;
      if (botLid && areJidsSameUser(pId, botLid)) return true;
      if (botPhone && extractPhoneNumber(pId) === botPhone) return true;
      if (client?.lidPnResolver?.lidToPn) {
        const cachedPn = client.lidPnResolver.lidToPn.get(pId);
        if (cachedPn && areJidsSameUser(cachedPn, botPn)) return true;
      }
      return false;
    });

    return Boolean(botParticipant && (botParticipant.admin === 'admin' || botParticipant.admin === 'superadmin'));
  }

  async updateGroupSubject(sock, jid, subject) {
    const norm = jidNormalizedUser(jid);
    const res = await sock.groupUpdateSubject(norm, subject);
    const cached = this.get(norm);
    if (cached) {
      cached.subject = subject;
      this.set(norm, cached);
    }
    return res;
  }

  async updateGroupDescription(sock, jid, description) {
    const norm = jidNormalizedUser(jid);
    const res = await sock.groupUpdateDescription(norm, description);
    const cached = this.get(norm);
    if (cached) {
      cached.desc = description;
      this.set(norm, cached);
    }
    return res;
  }

  async updateGroupSetting(sock, jid, setting) {
    const norm = jidNormalizedUser(jid);
    return await sock.groupSettingUpdate(norm, setting);
  }

  async getGroupInviteCode(sock, jid) {
    const norm = jidNormalizedUser(jid);
    return await sock.groupInviteCode(norm);
  }

  async revokeGroupInviteCode(sock, jid) {
    const norm = jidNormalizedUser(jid);
    return await sock.groupRevokeInvite(norm);
  }

  async acceptGroupInvite(sock, code) {
    const cleanCode = code.replace(/https:\/\/chat\.whatsapp\.com\//, '').trim();
    return await sock.groupAcceptInvite(cleanCode);
  }

  async groupParticipantsUpdate(sock, jid, participants, action) {
    const norm = jidNormalizedUser(jid);
    const list = (Array.isArray(participants) ? participants : [participants]).map(jidNormalizedUser);
    return await sock.groupParticipantsUpdate(norm, list, action);
  }

  async groupAdd(sock, jid, participants) {
    return this.groupParticipantsUpdate(sock, jid, participants, 'add');
  }

  async groupKick(sock, jid, participants) {
    return this.groupParticipantsUpdate(sock, jid, participants, 'remove');
  }

  async groupPromote(sock, jid, participants) {
    return this.groupParticipantsUpdate(sock, jid, participants, 'promote');
  }

  async groupDemote(sock, jid, participants) {
    return this.groupParticipantsUpdate(sock, jid, participants, 'demote');
  }
}

export const groupMetadataCache = new GroupMetadataCache();
export default groupMetadataCache;
