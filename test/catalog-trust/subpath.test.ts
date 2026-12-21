import { expect, test } from 'bun:test'
import * as catalogTrust from '@cortexkit/common-auth/catalog-trust'
import { hasUnsafeWording } from '../../src/limits/wording.js'

test('catalog-trust public subpath exposes the check, refusal and messages', async () => {
  const pkg = await Bun.file(
    new URL('../../package.json', import.meta.url),
  ).json()
  expect(pkg.exports['./catalog-trust']).toEqual({
    types: './dist/catalog-trust/index.d.ts',
    import: './dist/catalog-trust/index.js',
  })
  expect(Object.keys(catalogTrust).sort()).toEqual([
    'CATALOG_TRUST_REFUSED_MESSAGE',
    'CATALOG_TRUST_UNCHECKED_MESSAGE',
    'CatalogTrustRefusal',
    'createCatalogTrustCheck',
  ])
})

test('fixed catalog trust messages never match a host retry pattern', () => {
  expect(catalogTrust.CATALOG_TRUST_REFUSED_MESSAGE).toBe(
    'The model list this agent was started with is no longer trusted, so nothing was sent. Start the agent again to use the current list.',
  )
  expect(catalogTrust.CATALOG_TRUST_UNCHECKED_MESSAGE).toBe(
    "The model list for this agent can't be checked, so nothing was sent.",
  )
  expect(hasUnsafeWording(catalogTrust.CATALOG_TRUST_REFUSED_MESSAGE)).toBe(
    false,
  )
  expect(hasUnsafeWording(catalogTrust.CATALOG_TRUST_UNCHECKED_MESSAGE)).toBe(
    false,
  )
})

test.each([
  ['withdrawn', catalogTrust.CATALOG_TRUST_REFUSED_MESSAGE],
  ['changed', catalogTrust.CATALOG_TRUST_REFUSED_MESSAGE],
  ['unchecked', catalogTrust.CATALOG_TRUST_UNCHECKED_MESSAGE],
] as const)(
  'throwing a %s refusal preserves its reason and fixed message',
  (reason, message) => {
    const error = new catalogTrust.CatalogTrustRefusal(reason)
    expect(error).toBeInstanceOf(Error)
    expect(error.name).toBe('CatalogTrustRefusal')
    expect(error.reason).toBe(reason)
    expect(error.message).toBe(message)
  },
)
