// biome-ignore lint/performance/noBarrelFile: This is the main entry point for the library
export {
  EncryptionPartMissingError,
  NoSecretFoundError,
  OTPRequiredError,
  SecretAlreadyExistsError,
} from './errors'
export {
  type CustomAuthOptions,
  type DefaultHeadersProvider,
  type EncryptionParameters,
  entropy,
  type OpenfortAuthOptions,
  OpenfortOAuthProvider,
  OpenfortOAuthTokenType,
  type PasskeyEnv,
  type PasskeyReference,
  type Provider,
  type RecoveryMethod,
  type RecoveryMethodDetails,
  type Share,
  type ShieldAuthOptions,
  ShieldAuthProvider,
  type ShieldOptions,
} from './models'
export { ShieldSDK } from './ShieldSDK'
