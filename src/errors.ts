export class EncryptionPartMissingError extends Error {
  constructor(message: string) {
    super(message)
    this.name = 'EncryptionPartMissingError'
  }
}

export class NoSecretFoundError extends Error {
  constructor(message: string) {
    super(message)
    this.name = 'NoSecretFoundError'
  }
}

export class OTPRequiredError extends Error {
  constructor(message: string) {
    super(message)
    this.name = 'OTPRequiredError'
  }
}

export class SecretAlreadyExistsError extends Error {
  constructor(message: string) {
    super(message)
    this.name = 'SecretAlreadyExistsError'
  }
}
