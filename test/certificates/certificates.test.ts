import { expect, test } from 'bun:test'
import { certificateFailure } from '../../src/certificates/index.js'
import { hasUnsafeWording } from '../../src/limits/index.js'

const failure = (fields: Record<string, unknown>) =>
  Object.assign(new TypeError('fetch failed'), fields)

test('names the way out for a company certificate, wherever the runtime puts the code', () => {
  const code = 'UNABLE_TO_VERIFY_LEAF_SIGNATURE'
  const expected = {
    problem: 'untrusted' as const,
    code,
    message:
      "This computer's network checks HTTPS with a certificate that Pi doesn't trust. Set NODE_EXTRA_CA_CERTS to your company's root certificate file and restart Pi. (UNABLE_TO_VERIFY_LEAF_SIGNATURE)",
  }
  for (const error of [
    failure({ code }),
    failure({ cause: failure({ code }) }),
    failure({ code: 'ECONNRESET', cause: { cause: { code } } }),
  ])
    expect(certificateFailure(error, 'Pi')).toEqual(expected)
})

test('an expired certificate and one for another address get their own text', () => {
  for (const [code, problem] of [
    ['CERT_HAS_EXPIRED', 'expired'],
    ['CERT_NOT_YET_VALID', 'expired'],
    ['ERR_TLS_CERT_ALTNAME_INVALID', 'wrong_host'],
  ] as const) {
    const found = certificateFailure(failure({ code }), 'OpenCode')
    expect(found).toMatchObject({ code, problem })
    expect(found?.message).toEndWith(` (${code})`)
    expect(found?.message).not.toContain('NODE_EXTRA_CA_CERTS')
  }
})

test('any other error is left alone', () => {
  const loop = failure({})
  loop.cause = loop
  const hostile = {
    get code(): string {
      throw new Error('no')
    },
  }
  for (const error of [
    undefined,
    'UNABLE_TO_VERIFY_LEAF_SIGNATURE',
    failure({ code: 'ECONNREFUSED' }),
    failure({ message: 'CERT_HAS_EXPIRED' }),
    loop,
    hostile,
  ])
    expect(certificateFailure(error, 'Pi')).toBeUndefined()
})

test('no text makes a host send the request again', () => {
  for (const code of [
    'UNABLE_TO_VERIFY_LEAF_SIGNATURE',
    'SELF_SIGNED_CERT_IN_CHAIN',
    'DEPTH_ZERO_SELF_SIGNED_CERT',
    'UNABLE_TO_GET_ISSUER_CERT',
    'UNABLE_TO_GET_ISSUER_CERT_LOCALLY',
    'CERT_HAS_EXPIRED',
    'CERT_NOT_YET_VALID',
    'ERR_TLS_CERT_ALTNAME_INVALID',
  ]) {
    const message = certificateFailure(failure({ code }), 'Pi')?.message
    expect(message).toBeString()
    expect({ code, unsafe: hasUnsafeWording(message as string) }).toEqual({
      code,
      unsafe: false,
    })
  }
})
