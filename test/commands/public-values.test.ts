import { beforeEach, describe, expect } from 'bun:test'
import {
  type ActionOutcome,
  type CommandMenuOptions,
  createTextRedactor,
} from '../../src/commands/index.js'
import { lifetimeHooks } from '../fixtures/lifetime-hooks.js'
import { apply, type MenuScenario, menuScenario, notes } from './helpers.js'

const hooks = lifetimeHooks()
const { afterEach, it } = hooks

let m: MenuScenario
beforeEach(async () => {
  m = await menuScenario()
})
afterEach(() => m.cleanup())

const MASK = '***REDACTED***'
// A vault enrollment request id: 32 hex digits, a public handle.
const REQUEST_ID = 'c0ffee00'.repeat(4)
// Another 32-hex run nobody vouched for.
const UNLISTED = '0123456789abcdef'.repeat(2)
// The shape of an enrollment request secret: 64 hex digits.
const REQUEST_SECRET = 'a1'.repeat(32)
// A provider key a plugin's own pattern recognises; also a long hex run.
const PROVIDER_KEY = 'ab12'.repeat(10)

/** A cache section whose one action returns `outcome`. */
function withOutcome(
  outcome: ActionOutcome,
  extra: Partial<CommandMenuOptions> = {},
) {
  return m.menu({
    cache: {
      title: 'Cache',
      build: () => ({
        actions: [{ id: 'go', label: 'Go', run: async () => outcome }],
      }),
    },
    ...extra,
  })
}

async function go(menu: ReturnType<typeof withOutcome>) {
  return apply(menu, notes().invocation, { sectionId: 'cache', actionId: 'go' })
}

describe('public values in command payloads', () => {
  it('a request id listed as public shows in full while an unlisted hex run in the same text is masked', async () => {
    const result = await go(
      withOutcome({
        ok: true,
        text: `Run: ck auth enroll approve --request-id ${REQUEST_ID}\nUnrelated: ${UNLISTED}`,
        publicValues: [REQUEST_ID],
      }),
    )
    expect(result.text).toBe(
      `Run: ck auth enroll approve --request-id ${REQUEST_ID}\nUnrelated: ${MASK}`,
    )
    // The list itself never travels to the host or into the log.
    expect(JSON.stringify(result)).not.toContain('publicValues')
    expect(m.warnings).toEqual([
      {
        message: 'secret-shaped text masked in a command payload',
        data: { command: 'acme', fields: ['payload.text'] },
      },
    ])
    expect(JSON.stringify(m.warnings)).not.toContain(REQUEST_ID)
  })

  it('a refused outcome may name public values too', async () => {
    const result = await go(
      withOutcome({
        ok: false,
        code: 'pending-approval',
        text: `Request ${REQUEST_ID} is waiting for approval.`,
        publicValues: [REQUEST_ID],
      }),
    )
    expect(result).toMatchObject({
      ok: false,
      code: 'pending-approval',
      text: `Request ${REQUEST_ID} is waiting for approval.`,
    })
  })

  it('an outcome’s public values do not unmask the same value elsewhere in the menu', async () => {
    const menu = m.menu({
      cache: {
        title: 'Cache',
        build: () => ({
          lines: [`Pending ${REQUEST_ID}`],
          actions: [
            {
              id: 'go',
              label: 'Go',
              run: async () => ({
                ok: true,
                text: `Approve ${REQUEST_ID}`,
                publicValues: [REQUEST_ID],
              }),
            },
          ],
        }),
      },
    })
    const result = await apply(menu, notes().invocation, {
      sectionId: 'cache',
      actionId: 'go',
    })
    expect(result.text).toBe(`Approve ${REQUEST_ID}`)
    const cache = result.menu.sections.find((s) => s.id === 'cache')
    expect(cache?.lines).toEqual([`Pending ${MASK}`])
  })

  it('a section’s public values show in its own strings only, and never travel', async () => {
    const menu = m.menu({
      cache: {
        title: 'Cache',
        build: () => ({
          lines: [`Pending ${REQUEST_ID}`, `Other ${UNLISTED}`],
          facts: { request: REQUEST_ID },
          publicValues: [REQUEST_ID],
        }),
      },
      diagnostics: {
        title: 'Diagnostics',
        build: () => ({ lines: [`Pending ${REQUEST_ID}`] }),
      },
    })
    const payload = await menu.open(notes().invocation)
    const cache = payload.menu.sections.find((s) => s.id === 'cache')
    const diagnostics = payload.menu.sections.find(
      (s) => s.id === 'diagnostics',
    )
    expect(cache?.lines).toEqual([`Pending ${REQUEST_ID}`, `Other ${MASK}`])
    expect(cache?.facts).toEqual({ request: REQUEST_ID })
    expect(diagnostics?.lines).toEqual([`Pending ${MASK}`])
    expect(JSON.stringify(payload)).not.toContain('publicValues')
  })

  it('a 64-hex value listed as public stays masked', async () => {
    const result = await go(
      withOutcome({
        ok: true,
        text: `secret ${REQUEST_SECRET} upper ${REQUEST_SECRET.toUpperCase()} id ${REQUEST_ID}`,
        publicValues: [
          REQUEST_SECRET,
          REQUEST_SECRET.toUpperCase(),
          REQUEST_ID,
        ],
      }),
    )
    expect(result.text).toBe(`secret ${MASK} upper ${MASK} id ${REQUEST_ID}`)
  })

  it('a listed value that matches a token pattern stays masked', async () => {
    const result = await go(
      withOutcome(
        {
          ok: true,
          text: `key ${PROVIDER_KEY}, Bearer ${REQUEST_ID}, request_secret=${REQUEST_ID}`,
          publicValues: [PROVIDER_KEY, REQUEST_ID],
        },
        { redaction: { extraValuePatterns: [/\b(?:ab12){10}\b/] } },
      ),
    )
    expect(result.text).toBe(`key ${MASK}, ${MASK}, ${MASK}`)
  })

  it('a listed value a plugin pattern matches on its own stays masked even where the pattern misses it in context', () => {
    // This pattern only matches a whole string, so within a sentence it
    // never fires; the value is still token-shaped and is not spared.
    const redact = createTextRedactor({
      extraValuePatterns: [/^(?:ab12){10}$/],
    })
    expect(redact(`Key ${PROVIDER_KEY} is listed.`, [PROVIDER_KEY])).toBe(
      `Key ${MASK} is listed.`,
    )
  })

  it('without public values the output is the same as before', () => {
    const redact = createTextRedactor({
      extraValuePatterns: [/\bAQ\.[\w-]+/],
    })
    const text = `approve --request-id ${REQUEST_ID}, Bearer abc.def, client_secret=s3cr3t, key AQ.Ab8RN6Lq0synthetic, sk-live-1, ${REQUEST_SECRET}`
    const today = `approve --request-id ${MASK}, ${MASK}, ${MASK}, key ${MASK}, ${MASK}, ${MASK}`
    expect(redact(text)).toBe(today)
    expect(redact(text, undefined)).toBe(today)
    expect(redact(text, [])).toBe(today)
    // A list with nothing eligible in it changes nothing either.
    expect(redact(text, [REQUEST_SECRET, 'not-hex', ''])).toBe(today)
  })
})
