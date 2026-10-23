import {
  jidNormalizedUser,
  isPnUser,
  isLidUser,
  isJidGroup,
  isJidNewsletter,
  isJidMetaAI,
  toPnJid,
  toLidJid,
  extractPhoneNumber,
} from './jidUtils.js';
import { logger as defaultLogger } from '../core/logger.js';

export class LidPnResolver {
  constructor(options = {}) {
    this.logger = options.logger || defaultLogger;
    this.customAdapter = options.cacheAdapter || null;

    this.pnToLid = new Map();
    this.lidToPn = new Map();
  }

  // Adapter must provide async get(key) and set(key, value) methods.
  setCacheAdapter(adapter) {
    if (adapter && typeof adapter.get === 'function' && typeof adapter.set === 'function') {
      this.customAdapter = adapter;
      this.logger.debug('AUTH', 'Custom cache adapter terpasang pada LidPnResolver.');
    }
  }

  async getFromCache(key) {
    if (this.customAdapter) {
      try {
        const val = await this.customAdapter.get(key);
        if (val) return val;
      } catch (err) {
        this.logger.debug('AUTH', `Error membaca cache adapter untuk ${key}:`, err.message);
      }
    }
    return null;
  }

  async setInCache(key, value) {
    if (this.customAdapter) {
      try {
        await this.customAdapter.set(key, value);
      } catch (err) {
        this.logger.debug('AUTH', `Error menulis cache adapter untuk ${key}:`, err.message);
      }
    }
  }

  async registerMapping(rawPn, rawLid) {
    if (!rawPn || !rawLid) return;
    const pn = toPnJid(rawPn);
    const lid = toLidJid(rawLid);

    if (!pn || !lid) return;

    this.pnToLid.set(pn, lid);
    this.lidToPn.set(lid, pn);

    await this.setInCache(`pn:${pn}`, lid);
    await this.setInCache(`lid:${lid}`, pn);
  }

  // Resolve PN to LID across memory cache, Baileys signalRepository, and onWhatsApp fallback.
  async convertPn(pnJidOrNumber, sock) {
    if (!pnJidOrNumber) return null;
    const pn = toPnJid(pnJidOrNumber);
    if (!pn) return null;

    if (this.pnToLid.has(pn)) {
      return this.pnToLid.get(pn);
    }
    const cachedLid = await this.getFromCache(`pn:${pn}`);
    if (cachedLid) {
      this.pnToLid.set(pn, cachedLid);
      return cachedLid;
    }

    if (sock?.signalRepository?.lidMapping?.getLIDForPN) {
      try {
        const lid = await sock.signalRepository.lidMapping.getLIDForPN(pn);
        if (lid) {
          const normLid = toLidJid(lid);
          if (normLid) {
            await this.registerMapping(pn, normLid);
            return normLid;
          }
        }
      } catch (err) {
        this.logger.debug('AUTH', `LID lookup via signalRepository gagal: ${err.message}`);
      }
    }

    if (sock && typeof sock.onWhatsApp === 'function') {
      try {
        const num = extractPhoneNumber(pn);
        if (num) {
          const [res] = await sock.onWhatsApp(num);
          if (res?.exists && res.lid) {
            const normLid = toLidJid(res.lid);
            if (normLid) {
              await this.registerMapping(pn, normLid);
              return normLid;
            }
          }
        }
      } catch (err) {
        this.logger.debug('AUTH', `onWhatsApp lookup gagal: ${err.message}`);
      }
    }

    return null;
  }

  async convertLid(rawLid, sock) {
    if (!rawLid) return null;
    const lid = toLidJid(rawLid);
    if (!lid) return null;

    if (this.lidToPn.has(lid)) {
      return this.lidToPn.get(lid);
    }
    const cachedPn = await this.getFromCache(`lid:${lid}`);
    if (cachedPn) {
      this.lidToPn.set(lid, cachedPn);
      return cachedPn;
    }

    if (sock?.signalRepository?.lidMapping?.getPNForLID) {
      try {
        const pn = await sock.signalRepository.lidMapping.getPNForLID(lid);
        if (pn) {
          const normPn = toPnJid(pn);
          if (normPn) {
            await this.registerMapping(normPn, lid);
            return normPn;
          }
        }
      } catch (err) {
        this.logger.debug('AUTH', `PN lookup via signalRepository gagal: ${err.message}`);
      }
    }

    return null;
  }

  async resolveIdentity(jidOrNumber, sock) {
    const raw = String(jidOrNumber || '').trim();
    const isGroup = isJidGroup(raw);
    const isNewsletter = isJidNewsletter(raw);
    const isBot = isJidMetaAI(raw);

    if (isGroup || isNewsletter || isBot) {
      return {
        pn: raw,
        lid: null,
        exists: true,
        isGroup,
        isNewsletter,
        isBot,
      };
    }

    if (isLidUser(raw)) {
      const lid = jidNormalizedUser(raw);
      const pn = await this.convertLid(lid, sock);
      return {
        pn,
        lid,
        exists: Boolean(pn || lid),
        isGroup: false,
        isNewsletter: false,
        isBot: false,
      };
    }

    const pn = toPnJid(raw);
    const lid = await this.convertPn(pn, sock);
    return {
      pn,
      lid,
      exists: Boolean(pn || lid),
      isGroup: false,
      isNewsletter: false,
      isBot: false,
    };
  }

  // Opportunistically learn PN <-> LID pairs from socket mapping, contact, and message events.
  bindSocketEvents(sock) {
    if (!sock?.ev) return;

    sock.ev.on('lid-mapping.update', (mapping) => {
      if (!mapping) return;
      if (Array.isArray(mapping)) {
        for (const item of mapping) {
          if (item?.pn && item?.lid) {
            this.registerMapping(item.pn, item.lid);
          }
        }
      } else if (mapping.pn && mapping.lid) {
        this.registerMapping(mapping.pn, mapping.lid);
      }
    });

    const handleContacts = (contacts) => {
      if (!Array.isArray(contacts)) return;
      for (const contact of contacts) {
        const id = contact.id;
        const lid = contact.lid;
        const phoneNumber = contact.phoneNumber;

        if (id && isPnUser(id) && lid && isLidUser(lid)) {
          this.registerMapping(id, lid);
        } else if (id && isLidUser(id) && phoneNumber) {
          this.registerMapping(toPnJid(phoneNumber), id);
        }
      }
    };
    sock.ev.on('contacts.upsert', handleContacts);
    sock.ev.on('contacts.update', handleContacts);

    sock.ev.on('messages.upsert', ({ messages }) => {
      if (!Array.isArray(messages)) return;
      for (const msg of messages) {
        const key = msg?.key;
        if (!key) continue;

        const participant = key.participant;
        const participantAlt = key.participantAlt;
        if (participant && participantAlt) {
          if (isLidUser(participant) && isPnUser(participantAlt)) {
            this.registerMapping(participantAlt, participant);
          } else if (isPnUser(participant) && isLidUser(participantAlt)) {
            this.registerMapping(participant, participantAlt);
          }
        }

        const remoteJid = key.remoteJid;
        const remoteJidAlt = key.remoteJidAlt;
        if (remoteJid && remoteJidAlt) {
          if (isLidUser(remoteJid) && isPnUser(remoteJidAlt)) {
            this.registerMapping(remoteJidAlt, remoteJid);
          } else if (isPnUser(remoteJid) && isLidUser(remoteJidAlt)) {
            this.registerMapping(remoteJid, remoteJidAlt);
          }
        }
      }
    });
  }
}

export const lidPnResolver = new LidPnResolver();
export default lidPnResolver;
