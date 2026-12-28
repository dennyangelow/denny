// lib/mail-error.ts — v1
// retryLater=true: проблемът е в настройката или лимита, не в адреса/писмото.
// Автоматизациите отлагат такова писмо, без да хабят опит.
export class MailError extends Error {
  constructor(message: string, public retryLater = false) {
    super(message)
    this.name = 'MailError'
  }
}
