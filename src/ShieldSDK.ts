import {
  EncryptionPartMissingError,
  NoSecretFoundError,
  OTPRequiredError,
  SecretAlreadyExistsError,
} from './errors'
import type {
  CustomAuthOptions,
  EncryptionParameters,
  OpenfortAuthOptions,
  PasskeyEnv,
  Provider,
  RecoveryMethod,
  Share,
  ShieldAuthOptions,
  ShieldOptions,
} from './models'

type Method = 'GET' | 'POST' | 'PUT' | 'DELETE'
type ErrorMapper = (status: number, code?: string) => Error | undefined

type ShareResponse = Pick<Share, 'secret' | 'entropy' | 'reference'> &
  EncryptionParameters & { keychain_id?: string }

interface EncryptionInfo {
  status: string
  encryption_type: string
  passkey_id?: string
  passkey_env?: PasskeyEnv
}

const RETRIES = 3
const sleep = (ms: number) => new Promise((r) => setTimeout(r, ms))

// Same policy as the old axios-retry setup: network errors (any method),
// 429 on idempotent methods, 5xx on any method. Delays 1s, 2s, 4s.
const shouldRetry = (method: Method, status: number) =>
  status >= 500 || (status === 429 && method !== 'POST')

const parse = (text: string) => {
  try {
    return JSON.parse(text)
  } catch {
    return text
  }
}

const clean = (v?: string) => (v?.toLowerCase() !== 'unknown' ? v : undefined)

const ecMissing = (code?: string) =>
  code?.includes('EC_MISSING')
    ? new EncryptionPartMissingError('Encryption part missing')
    : undefined

const readError: ErrorMapper = (status, code) =>
  status === 404
    ? new NoSecretFoundError('No secret found for the given auth options')
    : (ecMissing(code) ??
      (code?.includes('OTP_MISSING')
        ? new OTPRequiredError('Encrypted session should be created with OTP')
        : undefined))

const createError: ErrorMapper = (status, code) =>
  ecMissing(code) ??
  (status === 409
    ? new SecretAlreadyExistsError(
        'Secret already exists for the given auth options',
      )
    : undefined)

const toShare = (d: ShareResponse): Share => ({
  secret: d.secret,
  entropy: d.entropy,
  encryptionParameters: {
    salt: d.salt,
    iterations: d.iterations,
    length: d.length,
    digest: d.digest,
  },
  keychainId: d.keychain_id,
  reference: d.reference,
})

const toBody = (share: Share, auth: ShieldAuthOptions) => ({
  secret: share.secret,
  entropy: share.entropy,
  salt: share.encryptionParameters?.salt,
  iterations: share.encryptionParameters?.iterations,
  length: share.encryptionParameters?.length,
  digest: share.encryptionParameters?.digest,
  encryption_part: auth.encryptionPart || '',
  encryption_session: auth.encryptionSession || '',
  reference: share.reference || '',
  keychain_id: share.keychainId || '',
  passkey_reference: share.passkeyReference
    ? {
        passkey_id: share.passkeyReference.passkeyId,
        passkey_env: share.passkeyReference.passkeyEnv,
      }
    : null,
})

export class ShieldSDK {
  private readonly baseURL: string
  private readonly apiKey: string
  private readonly defaultHeaders: ShieldOptions['defaultHeaders']

  constructor({
    baseURL = 'https://shield.openfort.io',
    apiKey,
    defaultHeaders,
  }: ShieldOptions) {
    this.baseURL = baseURL
    this.apiKey = apiKey
    this.defaultHeaders = defaultHeaders
  }

  private async request<T = void>(
    method: Method,
    path: string,
    auth: ShieldAuthOptions,
    requestId?: string,
    body?: unknown,
    mapError?: ErrorMapper,
  ): Promise<T> {
    const headers = this.headers(auth, requestId)
    if (!headers.has('accept'))
      headers.set('accept', 'application/json, text/plain, */*')
    if (body !== undefined && !headers.has('content-type')) {
      headers.set('content-type', 'application/json')
    }
    const init = { method, headers, body: JSON.stringify(body) }
    for (let attempt = 0; ; attempt++) {
      if (attempt) await sleep(500 * 2 ** attempt)
      let response: Response
      try {
        response = await fetch(this.baseURL + path, init)
      } catch (error) {
        if (attempt < RETRIES) continue
        throw new Error(String(error))
      }
      // A broken response body can follow an acknowledged write. Never replay it.
      const text = await response.text()
      const { status } = response
      if (attempt < RETRIES && shouldRetry(method, status)) continue
      const data = parse(text)
      if (response.ok) return data
      const code = typeof data?.code === 'string' ? data.code : undefined
      const mapped = mapError?.(status, code)
      if (mapped) throw mapped
      // Keep the diagnostic format used by callers of previous SDK versions.
      const reason = status >= 500 ? 'ERR_BAD_RESPONSE' : 'ERR_BAD_REQUEST'
      const detail = data ? JSON.stringify(data) : 'NO_BODY'
      throw new Error(
        `[AxiosError] Request failed with status code ${status}, code=${reason}, status=${status}, body=${detail}`,
      )
    }
  }

  public async keychain(
    auth: ShieldAuthOptions,
    reference?: string,
    requestId?: string,
  ): Promise<Share[]> {
    const query = reference ? `?reference=${reference}` : ''
    const data = await this.request<{ shares: ShareResponse[] }>(
      'GET',
      `/keychain${query}`,
      auth,
      requestId,
    )
    return data.shares.map(toShare)
  }

  public getSecretByReference(
    auth: ShieldAuthOptions,
    reference: string,
    requestId?: string,
  ): Promise<Share> {
    return this.readShare(`/shares/${reference}`, auth, requestId)
  }

  public getSecret(
    auth: ShieldAuthOptions,
    requestId?: string,
  ): Promise<Share> {
    return this.readShare('/shares', auth, requestId)
  }

  private async readShare(
    path: string,
    auth: ShieldAuthOptions,
    requestId?: string,
  ) {
    const data = await this.request<ShareResponse>(
      'GET',
      path,
      auth,
      requestId,
      undefined,
      readError,
    )
    return toShare(data)
  }

  public async updateSecret(
    auth: ShieldAuthOptions,
    share: Share,
    requestId?: string,
  ): Promise<void> {
    const body = toBody(share, auth)
    await this.request('PUT', '/shares', auth, requestId, body, (_, c) =>
      ecMissing(c),
    )
  }

  public async deleteSecret(
    auth: ShieldAuthOptions,
    requestId?: string,
    reference?: string,
  ): Promise<void> {
    const path = reference ? `/shares/${reference}` : '/shares'
    await this.request('DELETE', path, auth, requestId)
  }

  public async preRegister(
    share: Share,
    auth: ShieldAuthOptions,
    requestId?: string,
  ): Promise<void> {
    const body = toBody(share, auth)
    await this.request(
      'POST',
      '/admin/preregister',
      auth,
      requestId,
      body,
      createError,
    )
  }

  public async storeSecret(
    share: Share,
    auth: ShieldAuthOptions,
    requestId?: string,
  ): Promise<void> {
    const body = toBody(share, auth)
    await this.request('POST', '/shares', auth, requestId, body, createError)
  }

  private async encryptionMethods(
    by: 'reference' | 'user',
    auth: ShieldAuthOptions,
    keys: string[],
    requestId?: string,
    reference?: string,
  ): Promise<Map<string, RecoveryMethod>> {
    const listName = by === 'reference' ? 'references' : 'user_ids'
    const path = `/shares/encryption/${by}/bulk`
    const body = { [listName]: keys, reference }
    const data = await this.request<{
      encryption_types: Record<string, EncryptionInfo>
    }>('POST', path, auth, requestId, body)
    const result = new Map<string, RecoveryMethod>()
    for (const key in data.encryption_types) {
      const info = data.encryption_types[key]
      if (info.status !== 'found') continue
      const env = info.passkey_env
      result.set(key, {
        method: info.encryption_type,
        details: info.passkey_id
          ? {
              passkeyId: info.passkey_id,
              passkeyEnv: env && {
                name: clean(env.name),
                os: clean(env.os),
                osVersion: clean(env.osVersion),
                device: clean(env.device),
              },
            }
          : undefined,
      })
    }
    return result
  }

  public getEncryptionMethodsBySignerReferencesDetailed(
    auth: ShieldAuthOptions,
    signers: string[],
    requestId?: string,
  ): Promise<Map<string, RecoveryMethod>> {
    return this.encryptionMethods('reference', auth, signers, requestId)
  }

  public getEncryptionMethodsByOwnerIdDetailed(
    auth: ShieldAuthOptions,
    users: string[],
    requestId?: string,
    reference?: string,
  ): Promise<Map<string, RecoveryMethod>> {
    return this.encryptionMethods('user', auth, users, requestId, reference)
  }

  public async getEncryptionMethodsBySignerReferences(
    auth: ShieldAuthOptions,
    signers: string[],
    requestId?: string,
  ): Promise<Map<string, string>> {
    const detailed = await this.encryptionMethods(
      'reference',
      auth,
      signers,
      requestId,
    )
    return new Map([...detailed].map(([k, v]) => [k, v.method]))
  }

  public async getEncryptionMethodsByOwnerId(
    auth: ShieldAuthOptions,
    users: string[],
    requestId?: string,
  ): Promise<Map<string, string>> {
    const detailed = await this.encryptionMethods(
      'user',
      auth,
      users,
      requestId,
    )
    return new Map([...detailed].map(([k, v]) => [k, v.method]))
  }

  public async enable2FA(
    auth: ShieldAuthOptions,
    requestId?: string,
  ): Promise<void> {
    await this.request('POST', '/project/enable-2fa', auth, requestId, {})
  }

  /** Lists providers using the project API key and secret. */
  public async getProjectProviders(
    auth: ShieldAuthOptions,
    requestId?: string,
  ): Promise<Provider[]> {
    const data = await this.request<{
      providers?: { provider_id: string; type: string }[]
    }>('GET', '/project/providers', auth, requestId)
    return (data?.providers ?? []).map((p) => ({
      providerId: p.provider_id,
      type: p.type,
    }))
  }

  /** Sends only the specified provider settings. */
  public async updateProjectProvider(
    auth: ShieldAuthOptions,
    providerId: string,
    update: { publishableKey?: string },
    requestId?: string,
  ): Promise<void> {
    const body = { publishable_key: update.publishableKey }
    const path = `/project/providers/${providerId}`
    await this.request('PUT', path, auth, requestId, body)
  }

  private headers(o: ShieldAuthOptions, requestId?: string): Headers {
    const optional: Record<string, string | undefined> = {
      'x-request-id': requestId,
      'x-user-id': o.externalUserId,
      'x-api-secret': o.apiSecret,
      'x-encryption-part': o.encryptionPart,
      'x-encryption-session': o.encryptionSession,
    }
    // Cookie sessions omit this property and the OAuth headers.
    if ('openfortOAuthToken' in o) {
      const of = o as OpenfortAuthOptions
      optional.Authorization =
        of.openfortOAuthToken && `Bearer ${of.openfortOAuthToken}`
      optional['x-openfort-provider'] = of.openfortOAuthProvider
      optional['x-openfort-token-type'] = of.openfortOAuthTokenType
    }
    if ('customToken' in o) {
      optional.Authorization = `Bearer ${(o as CustomAuthOptions).customToken}`
    }
    const extra =
      typeof this.defaultHeaders === 'function'
        ? this.defaultHeaders()
        : this.defaultHeaders
    const headers = new Headers(extra)
    headers.set('x-api-key', o.apiKey || this.apiKey)
    headers.set('x-auth-provider', o.authProvider)
    for (const [key, value] of Object.entries(optional)) {
      if (value) headers.set(key, value)
    }
    return headers
  }
}
