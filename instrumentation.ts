import { installLogRedaction } from '@/lib/security/log-redaction'

// Next.js runs this once per server start, before any request is handled.
export function register() {
  installLogRedaction()
}
