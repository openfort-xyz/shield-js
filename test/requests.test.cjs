const assert = require('node:assert/strict')
const { createServer } = require('node:http')
const test = require('node:test')
const {
  ShieldSDK,
  EncryptionPartMissingError,
  OTPRequiredError,
  SecretAlreadyExistsError,
  NoSecretFoundError,
} = require('../dist')

const cookie = { authProvider: 'openfort', openfortOAuthProvider: 'firebase' }
const share = { entropy: 'project', secret: 'fixture' }

async function server(t, reply) {
  const calls = []
  const http = createServer(async (req, res) => {
    let body = ''
    for await (const chunk of req) body += chunk
    calls.push({
      method: req.method,
      url: req.url,
      headers: req.headers,
      body: body && JSON.parse(body),
    })
    const [status, response] = reply(calls.length)
    res.writeHead(status)
    res.end(response)
  })
  await new Promise((resolve) => http.listen(0, '127.0.0.1', resolve))
  t.after(() => http.close())
  const sdk = new ShieldSDK({
    baseURL: `http://127.0.0.1:${http.address().port}`,
    apiKey: 'project',
    defaultHeaders: () => ({
      'X-Api-Key': 'overridden',
      traceparent: String(calls.length),
    }),
  })
  return { sdk, calls }
}

test('cookie and OAuth requests resolve headers per call and preserve the share format', async (t) => {
  const { sdk, calls } = await server(t, () => [
    200,
    JSON.stringify({ ...share, keychain_id: 'id' }),
  ])
  const result = await sdk.getSecret(cookie, 'first')
  assert.equal(result.keychainId, 'id')
  assert.equal(calls[0].headers['x-api-key'], 'project')
  assert.equal(calls[0].headers['x-request-id'], 'first')
  assert.equal(calls[0].headers.authorization, undefined)
  assert.equal(calls[0].headers['x-openfort-provider'], undefined)
  assert.equal(calls[0].headers['access-control-allow-origin'], undefined)
  await sdk.storeSecret(result, { ...cookie, openfortOAuthToken: 'fixture' })
  assert.equal(calls[1].headers.authorization, 'Bearer fixture')
  assert.equal(calls[1].headers['x-openfort-provider'], 'firebase')
  assert.equal(calls[1].headers.traceparent, '1')
  assert.deepEqual(calls[1].body, {
    ...share,
    keychain_id: 'id',
    reference: '',
    encryption_part: '',
    encryption_session: '',
    passkey_reference: null,
  })
})

test('share errors retain their public classes even for empty and non-JSON responses', async (t) => {
  const responses = [
    [404],
    [428, '{"code":"OTP_MISSING"}'],
    [409, '{"code":"EC_MISSING"}'],
    [409],
    [429, '<html>busy</html>'],
  ]
  const { sdk, calls } = await server(t, (n) => responses[n - 1])
  await assert.rejects(sdk.getSecret(cookie), NoSecretFoundError)
  await assert.rejects(
    sdk.getSecretByReference(cookie, 'ref'),
    OTPRequiredError,
  )
  await assert.rejects(
    sdk.updateSecret(cookie, share),
    EncryptionPartMissingError,
  )
  await assert.rejects(sdk.storeSecret(share, cookie), SecretAlreadyExistsError)
  await assert.rejects(sdk.preRegister(share, cookie), /status=429/)
  assert.equal(calls.length, 5)
})

test('a retried request keeps its original headers', async (t) => {
  const { sdk, calls } = await server(t, (n) =>
    n === 1 ? [503] : [200, JSON.stringify(share)],
  )
  assert.equal((await sdk.getSecret(cookie, 'retry')).entropy, share.entropy)
  assert.equal(calls.length, 2)
  assert.deepEqual(calls[1], calls[0])
})

test('does not replay a successful store if the response body is truncated', async (t) => {
  let attempts = 0
  const http = createServer((req, res) => {
    attempts++
    req.resume()
    res.writeHead(201, {
      'Content-Length': 80,
      'Content-Type': 'application/json',
    })
    res.write('{')
    setTimeout(() => res.destroy(), 40)
  })
  await new Promise((resolve) => http.listen(0, '127.0.0.1', resolve))
  t.after(() => http.close())
  const sdk = new ShieldSDK({
    apiKey: 'fixture',
    baseURL: `http://127.0.0.1:${http.address().port}`,
  })
  await assert.rejects(sdk.storeSecret(share, cookie))
  assert.equal(attempts, 1)
})
