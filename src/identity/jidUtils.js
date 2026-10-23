import {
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
} from '@whiskeysockets/baileys';

export function normalizeJid(jid) {
  if (!jid) return '';
  return jidNormalizedUser(jid);
}

// Always compare JIDs with areJidsSameUser instead of strict string equality to handle device suffixes.
export function isSameJid(jid1, jid2) {
  if (!jid1 || !jid2) return false;
  return areJidsSameUser(jid1, jid2);
}

export function toPnJid(input) {
  if (!input) return '';
  const str = String(input).trim();
  if (str.endsWith('@lid') || isLidUser(str)) return '';
  if (str.endsWith('@s.whatsapp.net')) {
    return normalizeJid(str);
  }
  const cleanNumber = str.replace(/\D/g, '');
  if (!cleanNumber) return '';
  return `${cleanNumber}@s.whatsapp.net`;
}

export function toLidJid(input) {
  if (!input) return '';
  const str = String(input).trim();
  if (str.endsWith('@s.whatsapp.net') || isPnUser(str)) return '';
  if (str.endsWith('@lid')) {
    return normalizeJid(str);
  }
  const cleanNumber = str.replace(/\D/g, '');
  if (!cleanNumber) return '';
  return `${cleanNumber}@lid`;
}

// Reject LID, group, newsletter, and broadcast JIDs so LID digits are never mistaken for phone numbers.
export function extractPhoneNumber(jidOrNumber) {
  if (!jidOrNumber) return '';
  const str = String(jidOrNumber).trim();
  if (str.endsWith('@lid') || isLidUser(str) || isJidGroup(str) || isJidNewsletter(str) || isJidBroadcast(str)) {
    return '';
  }
  const decoded = jidDecode(str);
  if (decoded) {
    if (decoded.server === 's.whatsapp.net') {
      return decoded.user;
    }
    return '';
  }
  if (!str.includes('@')) {
    return str.replace(/\D/g, '');
  }
  return '';
}

// Extract both PN and LID sender candidates across group (participant/participantAlt) and private chats.
export function extractSenderInfo(m) {
  if (!m || !m.key) {
    return {
      senderPn: '',
      senderLid: '',
      pnJid: '',
      lidJid: '',
      cleanPn: '',
      remoteJid: '',
      isGroup: false,
      isNewsletter: false,
      fromMe: false,
    };
  }

  const key = m.key;
  const remoteJid = key.remoteJid || '';
  const fromMe = Boolean(key.fromMe);
  const isGroup = remoteJid.endsWith('@g.us');
  const isNewsletter = remoteJid.endsWith('@newsletter');

  const candidates = isGroup
    ? [key.participantAlt, key.participant, key.participantLid]
    : [key.remoteJidAlt, remoteJid, key.participantLid];

  let pnJid = '';
  let lidJid = '';

  for (const c of candidates) {
    if (!c || typeof c !== 'string') continue;
    const norm = normalizeJid(c);
    if (norm.endsWith('@s.whatsapp.net') && !pnJid) {
      pnJid = norm;
    } else if (norm.endsWith('@lid') && !lidJid) {
      lidJid = norm;
    }
  }

  const cleanPn = extractPhoneNumber(pnJid);

  return {
    senderPn: cleanPn,
    senderLid: lidJid,
    pnJid,
    lidJid,
    cleanPn,
    remoteJid,
    isGroup,
    isNewsletter,
    fromMe,
  };
}

export function getJidType(jid) {
  if (!jid) return 'unknown';
  const norm = normalizeJid(jid);
  if (isJidStatusBroadcast(norm)) return 'status';
  if (isJidGroup(norm)) return 'group';
  if (isJidNewsletter(norm)) return 'newsletter';
  if (isJidBroadcast(norm)) return 'broadcast';
  if (isJidMetaAI(norm)) return 'meta-ai';
  if (isPnUser(norm) || isHostedPnUser(norm)) return 'pn';
  if (isLidUser(norm) || isHostedLidUser(norm)) return 'lid';
  return 'unknown';
}

export {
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
};
