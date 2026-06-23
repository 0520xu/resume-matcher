import { createHash } from 'crypto';

export function cleanText(text) {
  return text.trim().replace(/\s+/g, ' ');
}

export function contentHash(text) {
  return createHash('sha256').update(cleanText(text)).digest('hex');
}

export function maskSensitive(str, type) {
  if (!str) return str;
  switch (type) {
    case 'api_key': {
      if (str.length <= 6) return '******';
      return str.slice(0, 3) + '****...****' + str.slice(-4);
    }
    case 'password':
      return '******';
    case 'phone': {
      if (str.length < 7) return '******';
      return str.slice(0, 3) + '****' + str.slice(-4);
    }
    case 'id_card': {
      if (str.length < 10) return '******';
      return str.slice(0, 6) + '****' + str.slice(-4);
    }
    default:
      return str;
  }
}
