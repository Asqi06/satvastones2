/**
 * SATVASTONES CREATOR & AFFILIATE AUTHENTICATION ENGINE
 * Domain-separated HMAC-SHA256 creator session tokens and PBKDF2-SHA256 PIN verification.
 */

import {
  generateSalt,
  hashCustomerPassword,
  verifyCustomerPassword
} from './customer-auth';

export { generateSalt };

export async function hashCreatorPin(pin: string, salt: string): Promise<string> {
  return hashCustomerPassword(pin.trim(), salt);
}

export async function verifyCreatorPin(pin: string, salt: string, storedHash: string): Promise<boolean> {
  return verifyCustomerPassword(pin.trim(), salt, storedHash);
}

function strToBuf(str: string): Uint8Array {
  return new TextEncoder().encode(str);
}

function toBase64Url(buffer: ArrayBuffer | Uint8Array): string {
  const bytes = buffer instanceof Uint8Array ? buffer : new Uint8Array(buffer);
  let binary = '';
  for (let i = 0; i < bytes.byteLength; i++) {
    binary += String.fromCharCode(bytes[i]);
  }
  return btoa(binary).replace(/\+/g, '-').replace(/\//g, '_').replace(/=+$/, '');
}

function fromBase64Url(str: string): Uint8Array {
  str = str.replace(/-/g, '+').replace(/_/g, '/');
  while (str.length % 4) str += '=';
  const binary = atob(str);
  const bytes = new Uint8Array(binary.length);
  for (let i = 0; i < binary.length; i++) {
    bytes[i] = binary.charCodeAt(i);
  }
  return bytes;
}

/**
 * Resolve creator token signing key with cryptographic domain separation.
 * Prefers dedicated CREATOR_SESSION_SECRET when configured; otherwise derives an
 * isolated subkey from ADMIN_SESSION_SECRET so creator tokens cannot validate on admin routes.
 */
async function resolveCreatorSigningKey(env?: any): Promise<CryptoKey | null> {
  const dedicated = typeof env?.CREATOR_SESSION_SECRET === 'string' ? env.CREATOR_SESSION_SECRET.trim() : '';
  if (dedicated.length >= 32) {
    return crypto.subtle.importKey(
      'raw',
      strToBuf(dedicated),
      { name: 'HMAC', hash: 'SHA-256' },
      false,
      ['sign', 'verify']
    );
  }

  const adminSecret = typeof env?.ADMIN_SESSION_SECRET === 'string' ? env.ADMIN_SESSION_SECRET.trim() : '';
  if (adminSecret.length < 32) {
    return null;
  }

  const rootKey = await crypto.subtle.importKey(
    'raw',
    strToBuf(adminSecret),
    { name: 'HMAC', hash: 'SHA-256' },
    false,
    ['sign']
  );
  const derivedBytes = await crypto.subtle.sign(
    'HMAC',
    rootKey,
    strToBuf('satvastones-creator-session-v1')
  );
  return crypto.subtle.importKey(
    'raw',
    derivedBytes,
    { name: 'HMAC', hash: 'SHA-256' },
    false,
    ['sign', 'verify']
  );
}

export interface CreatorSessionInfo {
  valid: boolean;
  creatorId?: string;
  code?: string;
  name?: string;
}

export async function createCreatorToken(
  creator: { id: string; code: string; name: string },
  env?: any
): Promise<string | null> {
  const signingKey = await resolveCreatorSigningKey(env);
  if (!signingKey) return null;

  const header = { alg: 'HS256', typ: 'JWT' };
  const nowSec = Math.floor(Date.now() / 1000);
  const payload = {
    sub: creator.id,
    code: String(creator.code || '').toUpperCase().trim(),
    name: creator.name,
    role: 'CREATOR',
    iss: 'satvastones.in',
    iat: nowSec,
    exp: nowSec + 7 * 24 * 60 * 60, // 7 days
    nonce: crypto.randomUUID()
  };

  const headerEnc = toBase64Url(strToBuf(JSON.stringify(header)));
  const payloadEnc = toBase64Url(strToBuf(JSON.stringify(payload)));
  const dataToSign = `${headerEnc}.${payloadEnc}`;

  const signature = await crypto.subtle.sign('HMAC', signingKey, strToBuf(dataToSign));
  return `${dataToSign}.${toBase64Url(signature)}`;
}

export async function verifyCreatorToken(token: string, env?: any): Promise<CreatorSessionInfo> {
  try {
    if (!token || typeof token !== 'string') return { valid: false };
    const parts = token.split('.');
    if (parts.length !== 3) return { valid: false };

    const signingKey = await resolveCreatorSigningKey(env);
    if (!signingKey) return { valid: false };

    const [headerEnc, payloadEnc, sigEnc] = parts;
    const dataToVerify = `${headerEnc}.${payloadEnc}`;
    const signatureBytes = fromBase64Url(sigEnc);

    const isValid = await crypto.subtle.verify(
      'HMAC',
      signingKey,
      signatureBytes,
      strToBuf(dataToVerify)
    );
    if (!isValid) return { valid: false };

    const payload = JSON.parse(new TextDecoder().decode(fromBase64Url(payloadEnc)));
    const nowSec = Math.floor(Date.now() / 1000);
    if (payload.exp && payload.exp < nowSec) return { valid: false };
    if (payload.role !== 'CREATOR' || !payload.sub || !payload.code) return { valid: false };

    return {
      valid: true,
      creatorId: String(payload.sub),
      code: String(payload.code).toUpperCase().trim(),
      name: String(payload.name || '')
    };
  } catch {
    return { valid: false };
  }
}

export async function getAuthCreator(request: Request, env?: any): Promise<CreatorSessionInfo | null> {
  const authHeader = request.headers.get('Authorization') || '';
  let token = '';

  if (authHeader.startsWith('Bearer ')) {
    token = authHeader.substring(7).trim();
  } else {
    const cookieHeader = request.headers.get('Cookie') || '';
    const match = cookieHeader.match(/satva_creator_session=([^;]+)/);
    if (match) token = match[1].trim();
  }

  if (!token) return null;
  const info = await verifyCreatorToken(token, env);
  return info.valid ? info : null;
}
