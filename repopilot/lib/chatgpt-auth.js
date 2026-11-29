'use strict';

const crypto = require('crypto');
const fs = require('fs');
const http = require('http');
const os = require('os');
const path = require('path');

const DISCOVERY_URL = 'https://auth.openai.com/.well-known/openid-configuration';
const TOKEN_URL = 'https://auth.openai.com/api/accounts/oauth/token';
const RESOURCE = 'https://api.openai.com/v1';
const REQUIRED_SCOPES = ['openid', 'profile', 'email', 'offline_access', 'resource.invoke', 'chatgpt.tokens.use.direct'];
const AUTH_PATH = process.env.REPOPILOT_AUTH_PATH || path.join(process.env.LOCALAPPDATA || path.join(os.homedir(), '.local', 'share'), 'RepoPilot', 'chatgpt-auth.json');

let discoveryCache;
let jwksCache;
let refreshInFlight;
let pendingLogin;
let lastLoginError = '';

function storagePath() { return AUTH_PATH; }

function readStore() {
  try { return JSON.parse(fs.readFileSync(storagePath(), 'utf8')); } catch (_error) { return null; }
}

function writeStore(value) {
  const file = storagePath();
  const directory = path.dirname(file);
  fs.mkdirSync(directory, { recursive: true });
  if (process.platform !== 'win32') fs.chmodSync(directory, 0o700);
  const temporary = `${file}.${process.pid}.${crypto.randomBytes(5).toString('hex')}.tmp`;
  fs.writeFileSync(temporary, JSON.stringify(value), { encoding: 'utf8', mode: 0o600, flag: 'wx' });
  if (process.platform !== 'win32') fs.chmodSync(temporary, 0o600);
  fs.renameSync(temporary, file);
}

function clearStore() {
  try { fs.unlinkSync(storagePath()); } catch (error) { if (error.code !== 'ENOENT') throw error; }
}

function stableHostId() {
  const saved = readStore();
  if (saved && saved.ext_agent_host_id) return saved.ext_agent_host_id;
  const hostId = `urn:uuid:${crypto.randomUUID()}`;
  writeStore({ ext_agent_host_id: hostId });
  return hostId;
}

async function getDiscovery(fetchImpl = fetch) {
  if (discoveryCache) return discoveryCache;
  const response = await fetchImpl(DISCOVERY_URL);
  if (!response.ok) throw new Error('Could not load OpenAI sign-in configuration. Check your connection.');
  const discovery = await response.json();
  if (!discovery.authorization_endpoint || !discovery.jwks_uri || !discovery.revocation_endpoint) {
    throw new Error('OpenAI sign-in configuration is incomplete. Try again later.');
  }
  discoveryCache = discovery;
  return discovery;
}

async function getJwks(uri, fetchImpl = fetch) {
  if (jwksCache && jwksCache.uri === uri && jwksCache.expiresAt > Date.now()) return jwksCache.keys;
  const response = await fetchImpl(uri);
  if (!response.ok) throw new Error('Could not validate the OpenAI sign-in response. Try again.');
  const body = await response.json();
  jwksCache = { uri, keys: body.keys || [], expiresAt: Date.now() + 60 * 60 * 1000 };
  return jwksCache.keys;
}

function decodePart(part) {
  return JSON.parse(Buffer.from(part, 'base64url').toString('utf8'));
}

async function verifyIdToken(token, issuedClientId, expectedNonce, fetchImpl = fetch) {
  if (typeof token !== 'string') throw new Error('OpenAI sign-in did not return an ID token.');
  const segments = token.split('.');
  if (segments.length !== 3) throw new Error('OpenAI sign-in returned an invalid ID token.');
  const header = decodePart(segments[0]);
  const claims = decodePart(segments[1]);
  if (!['RS256', 'ES256'].includes(header.alg) || !header.kid) throw new Error('OpenAI sign-in used an unsupported token signature.');
  const discovery = await getDiscovery(fetchImpl);
  const jwk = (await getJwks(discovery.jwks_uri, fetchImpl)).find((item) => item.kid === header.kid && (!item.alg || item.alg === header.alg));
  if (!jwk) throw new Error('Could not find the OpenAI signing key for this sign-in.');
  const key = crypto.createPublicKey({ key: jwk, format: 'jwk' });
  const signed = Buffer.from(`${segments[0]}.${segments[1]}`);
  const signature = Buffer.from(segments[2], 'base64url');
  const validSignature = header.alg === 'ES256'
    ? crypto.verify('sha256', signed, { key, dsaEncoding: 'ieee-p1363' }, signature)
    : crypto.verify('RSA-SHA256', signed, key, signature);
  const audience = Array.isArray(claims.aud) ? claims.aud : [claims.aud];
  const expiresAt = Number(claims.exp);
  const notBefore = claims.nbf === undefined ? 0 : Number(claims.nbf);
  if (!validSignature || claims.iss !== discovery.issuer || !audience.includes(issuedClientId) || (audience.length > 1 && claims.azp !== issuedClientId) || typeof claims.sub !== 'string' || !claims.sub || !Number.isFinite(expiresAt) || expiresAt <= Date.now() / 1000 || !Number.isFinite(notBefore) || notBefore > Date.now() / 1000) {
    throw new Error('OpenAI sign-in could not be validated. Start sign-in again.');
  }
  if (expectedNonce && claims.nonce !== expectedNonce) throw new Error('OpenAI sign-in nonce did not match. Start sign-in again.');
  return claims;
}

async function postForm(url, form, fetchImpl = fetch) {
  return fetchImpl(url, {
    method: 'POST',
    headers: { 'Content-Type': 'application/x-www-form-urlencoded', Accept: 'application/json' },
    body: new URLSearchParams(form).toString()
  });
}

function tokenExchangeError(status, body) {
  const code = typeof body.error === 'string' ? body.error.replace(/[^a-zA-Z0-9_.-]/g, '').slice(0, 80) : '';
  const description = typeof body.error_description === 'string'
    ? body.error_description.replace(/[\u0000-\u001f\u007f]/g, ' ').trim().slice(0, 240)
    : '';
  const detail = [code, description].filter(Boolean).join(': ');
  return new Error(`OpenAI token exchange failed (HTTP ${status})${detail ? ` — ${detail}` : '. Start sign-in again.'}`);
}

function closePendingLogin() {
  if (!pendingLogin) return;
  clearTimeout(pendingLogin.timer);
  pendingLogin.server.close();
  pendingLogin = null;
}

async function startLogin() {
  if (pendingLogin) closePendingLogin();
  const discovery = await getDiscovery();
  lastLoginError = '';
  const existing = readStore();
  const hostId = stableHostId();
  const state = crypto.randomBytes(32).toString('base64url');
  const nonce = crypto.randomBytes(32).toString('base64url');
  const verifier = crypto.randomBytes(48).toString('base64url');
  const challenge = crypto.createHash('sha256').update(verifier).digest('base64url');

  let finish;
  const completed = new Promise((resolve) => { finish = resolve; });
  const callbackServer = http.createServer(async (request, response) => {
    const url = new URL(request.url, 'http://127.0.0.1');
    if (request.method !== 'GET' || url.pathname !== '/auth/callback') {
      response.writeHead(404); response.end('Not found'); return;
    }
    if (url.searchParams.get('state') !== state) {
      response.writeHead(400, { 'Content-Type': 'text/html; charset=utf-8' });
      response.end('<!doctype html><title>RepoPilot sign-in</title><p>Sign-in could not be verified. Return to RepoPilot and try again.</p><script>window.close()</script>');
      lastLoginError = 'Sign-in state did not match. Start again from RepoPilot.';
      finish({ error: new Error(lastLoginError) });
      closePendingLogin();
      return;
    }
    if (url.searchParams.has('error') || !url.searchParams.get('code')) {
      const message = url.searchParams.get('error') === 'access_denied' ? 'Sign-in was cancelled. You can return to RepoPilot.' : 'Sign-in did not complete. Return to RepoPilot and try again.';
      response.writeHead(400, { 'Content-Type': 'text/html; charset=utf-8' }); response.end(`<!doctype html><title>RepoPilot sign-in</title><p>${message}</p><script>window.close()</script>`);
      lastLoginError = 'ChatGPT sign-in was cancelled or did not complete.';
      finish({ error: new Error(lastLoginError) });
      closePendingLogin();
      return;
    }
    try {
      const callbackClientId = url.searchParams.get('client_id');
      const issuedClientId = existing && existing.client_id ? existing.client_id : callbackClientId;
      if (!issuedClientId || issuedClientId === 'dynamic_agent_client' || (existing && existing.client_id && callbackClientId && callbackClientId !== existing.client_id)) {
        throw new Error('OpenAI did not return the expected app registration. Start sign-in again.');
      }
      const tokenResponse = await postForm(TOKEN_URL, {
        grant_type: 'authorization_code',
        client_id: issuedClientId,
        code: url.searchParams.get('code'),
        code_verifier: verifier,
        redirect_uri: pendingLogin.redirectUri,
        resource: RESOURCE
      });
      const tokenBody = await tokenResponse.json().catch(() => ({}));
      if (!tokenResponse.ok) throw tokenExchangeError(tokenResponse.status, tokenBody);
      const scopes = String(tokenBody.scope || '').split(/\s+/).filter(Boolean);
      if (!scopes.includes('chatgpt.tokens.use.direct') || !scopes.includes('resource.invoke')) {
        throw new Error('Allow RepoPilot to use your ChatGPT plan during sign-in, then try again.');
      }
      const claims = await verifyIdToken(tokenBody.id_token, issuedClientId, nonce);
      if (existing && existing.subject && existing.subject !== claims.sub) throw new Error('The selected ChatGPT account changed during sign-in. Try again and confirm the account.');
      if (!tokenBody.access_token || !tokenBody.refresh_token) throw new Error('OpenAI did not return renewable sign-in credentials. Try again.');
      const credential = {
        ext_agent_host_id: hostId,
        client_id: issuedClientId,
        subject: claims.sub,
        email: typeof claims.email === 'string' ? claims.email : '',
        issuer: claims.iss,
        id_token: tokenBody.id_token,
        access_token: tokenBody.access_token,
        refresh_token: tokenBody.refresh_token,
        scopes,
        expires_at: Date.now() + Number(tokenBody.expires_in || 3600) * 1000
      };
      writeStore(credential);
      response.writeHead(200, { 'Content-Type': 'text/html; charset=utf-8' });
      response.end('<!doctype html><meta charset="utf-8"><title>RepoPilot connected</title><p>RepoPilot is connected with ChatGPT. Return to the app.</p><script>window.close()</script>');
      lastLoginError = '';
      finish({ credential });
    } catch (error) {
      response.writeHead(400, { 'Content-Type': 'text/html; charset=utf-8' });
      response.end('<!doctype html><meta charset="utf-8"><title>RepoPilot sign-in</title><p>RepoPilot could not finish sign-in. Return to the app for details and try again.</p><script>window.close()</script>');
      lastLoginError = error.message || 'RepoPilot could not finish sign-in.';
      finish({ error });
    } finally { closePendingLogin(); }
  });

  await new Promise((resolve, reject) => {
    callbackServer.once('error', reject);
    callbackServer.listen(0, '127.0.0.1', resolve);
  });
  const port = callbackServer.address().port;
  const redirectUri = `http://127.0.0.1:${port}/auth/callback`;
  const authorization = new URL(discovery.authorization_endpoint);
  const clientId = existing && existing.client_id ? existing.client_id : 'dynamic_agent_client';
  const params = {
    client_id: clientId,
    redirect_uri: redirectUri,
    response_type: 'code',
    scope: REQUIRED_SCOPES.join(' '),
    resource: RESOURCE,
    state,
    nonce,
    code_challenge_method: 'S256',
    code_challenge: challenge,
    ext_agent_host_id: hostId
  };
  if (!existing || !existing.client_id) params.agent_name_hint = 'RepoPilot';
  if (existing && existing.id_token) params.id_token_hint = existing.id_token;
  if (existing && existing.email) params.login_hint = existing.email;
  for (const [key, value] of Object.entries(params)) authorization.searchParams.set(key, value);
  const timer = setTimeout(() => {
    lastLoginError = 'Sign-in timed out. Start again from RepoPilot.';
    finish({ error: new Error(lastLoginError) });
    closePendingLogin();
  }, 5 * 60 * 1000);
  if (timer.unref) timer.unref();
  pendingLogin = { server: callbackServer, redirectUri, timer };
  return { authorizationUrl: authorization.toString(), completed };
}

async function getAccessToken() {
  let credential = readStore();
  if (!credential || !credential.access_token || !credential.refresh_token || !credential.client_id) {
    const error = new Error('Continue with ChatGPT to analyze a repository. The sample demo works without sign-in.');
    error.status = 401;
    throw error;
  }
  if (credential.expires_at > Date.now() + 90 * 1000) return credential.access_token;
  if (refreshInFlight) return refreshInFlight;
  refreshInFlight = (async () => {
    const tokenResponse = await postForm(TOKEN_URL, {
      grant_type: 'refresh_token', client_id: credential.client_id,
      refresh_token: credential.refresh_token, resource: RESOURCE
    });
    const tokenBody = await tokenResponse.json().catch(() => ({}));
    if (!tokenResponse.ok || !tokenBody.access_token) {
      const error = new Error(tokenBody.error_description || 'ChatGPT sign-in expired. Sign in again to continue.');
      error.status = 401;
      throw error;
    }
    if (tokenBody.id_token) {
      const claims = await verifyIdToken(tokenBody.id_token, credential.client_id, null);
      if (claims.sub !== credential.subject) {
        const identityError = new Error('The refreshed ChatGPT session belongs to a different account. Sign in again.');
        identityError.status = 401;
        throw identityError;
      }
    }
    credential = {
      ...credential,
      access_token: tokenBody.access_token,
      refresh_token: tokenBody.refresh_token || credential.refresh_token,
      id_token: tokenBody.id_token || credential.id_token,
      expires_at: Date.now() + Number(tokenBody.expires_in || 3600) * 1000
    };
    writeStore(credential);
    return credential.access_token;
  })().finally(() => { refreshInFlight = null; });
  return refreshInFlight;
}

async function connectionInfo() {
  const credential = readStore();
  if (!credential || !credential.refresh_token) return { connected: false, error: lastLoginError || undefined };
  try {
    await getAccessToken();
    return { connected: true, email: credential.email || '' };
  } catch (error) {
    return { connected: false, email: credential.email || '', error: error.message };
  }
}

async function signOut() {
  const credential = readStore();
  if (!credential) return { revoked: true };
  let revoked = false;
  try {
    const discovery = await getDiscovery();
    const response = await postForm(discovery.revocation_endpoint, {
      token: credential.refresh_token,
      token_type_hint: 'refresh_token',
      client_id: credential.client_id
    });
    revoked = response.ok;
  } catch (_error) { revoked = false; }
  clearStore();
  if (credential.ext_agent_host_id) writeStore({ ext_agent_host_id: credential.ext_agent_host_id });
  return { revoked };
}

module.exports = { startLogin, getAccessToken, connectionInfo, signOut, verifyIdToken, tokenExchangeError, storagePath, _resetCaches() { discoveryCache = null; jwksCache = null; refreshInFlight = null; pendingLogin = null; lastLoginError = ''; } };
