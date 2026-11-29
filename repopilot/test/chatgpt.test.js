'use strict';

const test = require('node:test');
const assert = require('node:assert/strict');
const crypto = require('crypto');
const fs = require('fs');
const http = require('http');
const os = require('os');
const path = require('path');
const authTestDirectory = path.join(os.tmpdir(), `repopilot-chatgpt-auth-${process.pid}`);
const authTestPath = path.join(authTestDirectory, 'auth.json');
process.env.REPOPILOT_AUTH_PATH = authTestPath;
const chatgpt = require('../lib/chatgpt-plan');
const auth = require('../lib/chatgpt-auth');
const { verifyIdToken } = auth;

function modelResponse(models) {
  return new Response(JSON.stringify({ models }), { status: 200, headers: { 'Content-Type': 'application/json' } });
}

function event(data) { return `data: ${JSON.stringify(data)}\n\n`; }

test('streams GPT-6 Luna Responses output with plan usage privacy settings', async () => {
  let request;
  const answer = JSON.stringify({ summary: 'The lookup returns no item.', evidence: [], plan: ['Return 404.'], patchDraft: null });
  const stream = event({ type: 'response.output_text.delta', delta: answer }) + event({ type: 'response.completed', response: { output: [] } });
  const result = await chatgpt.analyze('Find the missing item bug', [{ path: 'lib/items.js', content: '1: return items.find(...)' }], {
    token: 'oauth-access-token', forceModels: true,
    fetch: async (url, options = {}) => {
      if (url.endsWith('/models')) return modelResponse([{ slug: 'gpt-6-luna', display_name: 'GPT-6 Luna', visibility: 'list' }]);
      request = { url, options };
      return new Response(stream, { status: 200, headers: { 'Content-Type': 'text/event-stream' } });
    }
  });
  assert.equal(result, answer);
  assert.equal(request.url, 'https://api.openai.com/v1/responses');
  assert.equal(request.options.headers.Authorization, 'Bearer oauth-access-token');
  const body = JSON.parse(request.options.body);
  assert.equal(body.model, 'gpt-6-luna');
  assert.equal(body.stream, true);
  assert.equal(body.store, false);
  assert.equal('temperature' in body, false);
});

test('does not call Responses when GPT-6 Luna is absent from the account model list', async () => {
  let inferenceCalls = 0;
  await assert.rejects(() => chatgpt.analyze('task', [], {
    token: 'oauth-access-token', forceModels: true,
    fetch: async (url) => {
      if (url.endsWith('/models')) return modelResponse([{ slug: 'gpt-6-terra', visibility: 'list' }]);
      inferenceCalls += 1;
      return new Response('', { status: 500 });
    }
  }), /not available to this signed-in ChatGPT account/);
  assert.equal(inferenceCalls, 0);
});

test('maps plan usage limit events to a clear user-facing error', async () => {
  await assert.rejects(() => chatgpt.analyze('task', [], {
    token: 'oauth-access-token', forceModels: true,
    fetch: async (url) => url.endsWith('/models')
      ? modelResponse([{ slug: 'gpt-6-luna', visibility: 'list' }])
      : new Response(event({ type: 'response.failed', response: { error: { code: 'subscription_sharing_usage_limit_exceeded' } } }), { status: 200 })
  }), /usage limit was reached/);
});

test('validates OAuth ID-token signature, issuer, audience, expiry, and nonce', async () => {
  const pair = crypto.generateKeyPairSync('rsa', { modulusLength: 2048 });
  const jwk = { ...pair.publicKey.export({ format: 'jwk' }), kid: 'repo-pilot-test-key', alg: 'RS256' };
  const encode = (value) => Buffer.from(JSON.stringify(value)).toString('base64url');
  const header = encode({ alg: 'RS256', kid: jwk.kid });
  const claims = encode({ iss: 'https://auth.openai.com', aud: 'repo-pilot-client', sub: 'account-123', exp: Math.floor(Date.now() / 1000) + 300, nonce: 'nonce-123' });
  const signingInput = `${header}.${claims}`;
  const signature = crypto.sign('RSA-SHA256', Buffer.from(signingInput), pair.privateKey).toString('base64url');
  const token = `${signingInput}.${signature}`;
  const fakeFetch = async (url) => url.includes('openid-configuration')
    ? new Response(JSON.stringify({ issuer: 'https://auth.openai.com', authorization_endpoint: 'https://auth.openai.com/authorize', jwks_uri: 'https://auth.openai.com/jwks', revocation_endpoint: 'https://auth.openai.com/revoke' }), { status: 200 })
    : new Response(JSON.stringify({ keys: [jwk] }), { status: 200 });

  const verified = await verifyIdToken(token, 'repo-pilot-client', 'nonce-123', fakeFetch);
  assert.equal(verified.sub, 'account-123');
  await assert.rejects(() => verifyIdToken(token, 'repo-pilot-client', 'wrong-nonce', fakeFetch), /nonce did not match/);
});

test('shows safe OpenAI token exchange diagnostics without exposing authorization codes', () => {
  assert.equal(auth.tokenExchangeError(400, { error: 'invalid_grant', error_description: 'Code expired or was already used.' }).message,
    'OpenAI token exchange failed (HTTP 400) — invalid_grant: Code expired or was already used.');
  assert.equal(auth.tokenExchangeError(500, {}).message,
    'OpenAI token exchange failed (HTTP 500). Start sign-in again.');
  assert.equal(auth.tokenExchangeError(400, { error: 'bad code\n', error_description: 'bad\u0000request' }).message,
    'OpenAI token exchange failed (HTTP 400) — badcode: bad request');
});

test('completes the ChatGPT plan OAuth flow and revokes local credentials on sign-out', async () => {
  auth._resetCaches();
  fs.mkdirSync(authTestDirectory, { recursive: true });
  fs.writeFileSync(authTestPath, JSON.stringify({ ext_agent_host_id: 'urn:uuid:reused-host-id' }));
  const pair = crypto.generateKeyPairSync('rsa', { modulusLength: 2048 });
  const jwk = { ...pair.publicKey.export({ format: 'jwk' }), kid: 'oauth-flow-test-key', alg: 'RS256' };
  const issuedClientId = 'oaiapp_repopilot_test';
  const originalFetch = global.fetch;
  const fakeFetch = async (url, options = {}) => {
    if (String(url).includes('/.well-known/openid-configuration')) {
      return new Response(JSON.stringify({ issuer: 'https://auth.openai.com', authorization_endpoint: 'https://auth.openai.com/api/accounts/authorize', jwks_uri: 'https://auth.openai.com/jwks', revocation_endpoint: 'https://auth.openai.com/revoke' }), { status: 200 });
    }
    if (String(url).endsWith('/jwks')) return new Response(JSON.stringify({ keys: [jwk] }), { status: 200 });
    if (String(url).endsWith('/oauth/token')) {
      const form = new URLSearchParams(options.body);
      assert.equal(form.get('grant_type'), 'authorization_code');
      assert.ok(form.get('code_verifier'));
      const encode = (value) => Buffer.from(JSON.stringify(value)).toString('base64url');
      const header = encode({ alg: 'RS256', kid: jwk.kid });
      const claims = encode({ iss: 'https://auth.openai.com', aud: issuedClientId, sub: 'test-account', exp: Math.floor(Date.now() / 1000) + 3600, nonce: flowNonce });
      const signingInput = `${header}.${claims}`;
      const signature = crypto.sign('RSA-SHA256', Buffer.from(signingInput), pair.privateKey).toString('base64url');
      return new Response(JSON.stringify({
        access_token: 'test-access-token', refresh_token: 'test-refresh-token',
        id_token: `${signingInput}.${signature}`, expires_in: 3600,
        scope: 'openid profile email offline_access resource.invoke chatgpt.tokens.use.direct'
      }), { status: 200 });
    }
    if (String(url).endsWith('/revoke')) return new Response('', { status: 200 });
    throw new Error(`Unexpected mocked request: ${url}`);
  };

  let flowNonce = '';
  global.fetch = fakeFetch;
  try {
    const login = await auth.startLogin();
    const authorizeUrl = new URL(login.authorizationUrl);
    flowNonce = authorizeUrl.searchParams.get('nonce');
    assert.equal(authorizeUrl.searchParams.get('client_id'), 'dynamic_agent_client');
    assert.equal(authorizeUrl.searchParams.get('agent_name_hint'), 'RepoPilot');
    assert.match(authorizeUrl.searchParams.get('scope'), /chatgpt\.tokens\.use\.direct/);
    const callbackUrl = new URL(authorizeUrl.searchParams.get('redirect_uri'));
    callbackUrl.searchParams.set('code', 'mock-auth-code');
    callbackUrl.searchParams.set('state', authorizeUrl.searchParams.get('state'));
    callbackUrl.searchParams.set('client_id', issuedClientId);
    const callbackStatus = await new Promise((resolve, reject) => {
      http.get(callbackUrl, (response) => {
        response.resume();
        response.on('end', () => resolve(response.statusCode));
      }).on('error', reject);
    });
    assert.equal(callbackStatus, 200);
    const completed = await login.completed;
    assert.equal(completed.credential.client_id, issuedClientId);
    assert.equal((await auth.connectionInfo()).connected, true);
    const result = await auth.signOut();
    assert.equal(result.revoked, true);
    assert.equal((await auth.connectionInfo()).connected, false);
  } finally {
    global.fetch = originalFetch;
    auth._resetCaches();
    try { fs.unlinkSync(authTestPath); } catch (_error) { /* test may have failed before writing */ }
    try { fs.rmdirSync(authTestDirectory); } catch (_error) { /* leave unrelated temp files untouched */ }
  }
});
