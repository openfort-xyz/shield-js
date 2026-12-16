export enum ShieldAuthProvider {
  OPENFORT = 'openfort',
  CUSTOM = 'custom',
}

export enum OpenfortOAuthProvider {
  ACCELBYTE = 'accelbyte',
  FIREBASE = 'firebase',
  LOOTLOCKER = 'lootlocker',
  SUPABASE = 'supabase',
  PLAYFAB = 'playfab',
  CUSTOM = 'custom',
  OIDC = 'oidc',
  BETTER_AUTH = 'better-auth',
}

export enum OpenfortOAuthTokenType {
  ID_TOKEN = 'idToken',
  CUSTOM_TOKEN = 'customToken',
}

export enum entropy {
  none = 'none',
  user = 'user',
  project = 'project',
  passkey = 'passkey',
}

export interface ShieldAuthOptions {
  authProvider: ShieldAuthProvider
  encryptionPart?: string
  encryptionSession?: string
  externalUserId?: string
  apiKey?: string
  apiSecret?: string
}

export interface OpenfortAuthOptions extends ShieldAuthOptions {
  authProvider: ShieldAuthProvider.OPENFORT
  openfortOAuthProvider?: OpenfortOAuthProvider
  /** Omit for cookie-session projects: Shield then reads the session cookie. */
  openfortOAuthToken?: string
  openfortOAuthTokenType?: OpenfortOAuthTokenType
}

export interface CustomAuthOptions extends ShieldAuthOptions {
  authProvider: ShieldAuthProvider.CUSTOM
  customToken: string
}

export interface EncryptionParameters {
  salt: string
  iterations: number
  length: number
  digest: string
}

export interface PasskeyReference {
  passkeyId?: string
  passkeyEnv?: string
}

export interface Share {
  secret: string
  entropy: entropy
  encryptionParameters?: EncryptionParameters
  keychainId?: string
  reference?: string
  passkeyReference?: PasskeyReference
}

export interface PasskeyEnv {
  name?: string
  os?: string
  osVersion?: string
  device?: string
}

export interface RecoveryMethodDetails {
  passkeyId: string
  passkeyEnv?: PasskeyEnv
}

export interface RecoveryMethod {
  method: string
  details?: RecoveryMethodDetails
}

/** A provider registered on a Shield project (`GET /project/providers`). */
export interface Provider {
  providerId: string
  type: string
}

/**
 * Extra headers merged into every request: a static object, or a function
 * evaluated per request (e.g. a per-flow `traceparent`). SDK-owned headers win.
 */
export type DefaultHeadersProvider =
  | Record<string, string>
  | (() => Record<string, string>)

export interface ShieldOptions {
  baseURL?: string
  apiKey: string
  defaultHeaders?: DefaultHeadersProvider
}
