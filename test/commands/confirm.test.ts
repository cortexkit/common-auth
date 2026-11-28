import { beforeEach, describe, expect } from 'bun:test'
import {
  type ActionDefinition,
  DEFAULT_IRREVERSIBLE_CONFIRMATION,
  parseApplyRequest,
} from '../../src/commands/index.js'
import { lifetimeHooks } from '../fixtures/lifetime-hooks.js'
import {
  apply,
  type MenuScenario,
  menuScenario,
  notes,
  oauth,
} from './helpers.js'

const hooks = lifetimeHooks()
const { afterEach, it } = hooks

let m: MenuScenario
beforeEach(async () => {
  m = await menuScenario()
})
afterEach(() => m.cleanup())

describe('confirmations and requests', () => {
  it('an irreversible action is refused without a confirmation and carries one even when its definition names none', async () => {
    let wiped = 0
    // Built outside the type checker, as a plain-JS plugin would: the type
    // requires `confirm` on an irreversible action, the menu enforces it.
    const wipe = {
      id: 'wipe',
      label: 'Wipe dumps',
      irreversible: true,
      run: async () => {
        wiped++
        return 'Wiped.'
      },
    } as unknown as ActionDefinition
    const menu = m.menu({
      diagnostics: { title: 'Diagnostics', build: () => ({ actions: [wipe] }) },
    })
    const payload = await menu.open(notes().invocation)
    const shown = payload.menu.sections.find((s) => s.id === 'diagnostics')
    expect(shown?.actions[0]?.confirm).toEqual({
      message: DEFAULT_IRREVERSIBLE_CONFIRMATION,
      irreversible: true,
    })
    const refused = await apply(menu, notes().invocation, {
      sectionId: 'diagnostics',
      actionId: 'wipe',
    })
    expect(refused).toMatchObject({
      ok: false,
      needsConfirmation: true,
      text: DEFAULT_IRREVERSIBLE_CONFIRMATION,
    })
    expect(wiped).toBe(0)
    const done = await apply(menu, notes().invocation, {
      sectionId: 'diagnostics',
      actionId: 'wipe',
      confirmed: true,
    })
    expect(done).toMatchObject({ ok: true, text: 'Wiped.' })
    expect(wiped).toBe(1)
  })

  it('parseApplyRequest keeps a well-formed request and refuses a malformed one', () => {
    expect(
      parseApplyRequest({
        command: 'acme',
        sectionId: 'accounts',
        itemId: 'a',
        actionId: 'remove',
        values: { position: '2', on: true, n: 3, cleared: null },
        confirmed: true,
        sessionId: 's-1',
        extra: 'dropped',
      }),
    ).toEqual({
      command: 'acme',
      sectionId: 'accounts',
      itemId: 'a',
      actionId: 'remove',
      values: { position: '2', on: true, n: 3, cleared: null },
      confirmed: true,
      sessionId: 's-1',
    })
    for (const bad of [
      null,
      [],
      { command: 'acme', sectionId: 'accounts' },
      { command: 'acme', sectionId: 'accounts', actionId: 1 },
      { command: 'acme', sectionId: 'a', actionId: 'b', values: [] },
      { command: 'acme', sectionId: 'a', actionId: 'b', values: { x: {} } },
      { command: 'acme', sectionId: 'a', actionId: 'b', confirmed: 'yes' },
    ])
      expect(parseApplyRequest(bad)).toBeUndefined()
  })

  it('does not remove a replacement account on an earlier confirmation', async () => {
    await m.store.add({
      id: 'account-1',
      credential: oauth('refresh-acctA'),
      identity: 'AcctA',
    })
    const menu = m.menu()
    const { invocation } = notes()
    const payload = await menu.open(invocation)
    const accounts = payload.menu.sections.find(
      (entry) => entry.id === 'accounts',
    )
    const acctA = accounts?.items.find((item) => item.id === 'account-1')
    const remove = acctA?.actions.find((action) => action.label === 'Remove')
    if (!accounts || !acctA || !remove) {
      throw new Error('Missing AcctA removal action')
    }
    expect(acctA.label).toBe('AcctA')
    const request = {
      sectionId: accounts.id,
      itemId: acctA.id,
      actionId: remove.id,
    }
    expect(await apply(menu, invocation, request)).toMatchObject({
      needsConfirmation: true,
      text: 'Remove AcctA? Its stored credential is deleted.',
    })

    await m.store.replace(acctA.id, oauth('refresh-acctB'), {
      identity: 'AcctB',
    })
    const before = await m.store.read()
    if (before.status !== 'ready') throw new Error('Expected a ready pool')
    expect(before.rows.find((row) => row.id === acctA.id)?.identity).toBe(
      'AcctB',
    )

    const result = await apply(menu, invocation, {
      ...request,
      confirmed: true,
    })
    const after = await m.store.read()
    if (after.status !== 'ready') throw new Error('Expected a ready pool')
    expect(after.rows.map((row) => [row.id, row.identity])).toEqual([
      ['account-1', 'AcctB'],
    ])
    expect(result).toMatchObject({ ok: false, code: 'changed' })
    expect(result.menu.sections[0]?.items[0]?.label).toBe('AcctB')
  })

  it('refuses legacy and malformed removal ids without a write', async () => {
    await m.store.add({ id: 'a', credential: oauth('refresh-a') })
    const menu = m.menu()
    const { invocation } = notes()
    const before = await m.s.config()
    for (const actionId of ['remove', 'row:remove:!!!']) {
      expect(
        await apply(menu, invocation, {
          sectionId: 'accounts',
          itemId: 'a',
          actionId,
          confirmed: true,
        }),
      ).toMatchObject({ ok: false, code: 'changed' })
      expect(await m.s.config()).toEqual(before)
    }
  })

  it('fences removal when a replacement lands after the apply rebuild', async () => {
    await m.store.add({
      id: 'a',
      credential: oauth('refresh-a'),
      identity: 'AcctA',
    })
    const remove = m.store.remove.bind(m.store)
    m.store.remove = async (id, options) => {
      await m.store.replace(id, oauth('refresh-b'), { identity: 'AcctB' })
      return remove(id, options)
    }
    const menu = m.menu()
    const { invocation } = notes()
    const payload = await menu.open(invocation)
    const action = payload.menu.sections[0]?.items[0]?.actions.find(
      (entry) => entry.label === 'Remove',
    )
    if (!action) throw new Error('Missing removal action')

    const result = await apply(menu, invocation, {
      sectionId: 'accounts',
      itemId: 'a',
      actionId: action.id,
      confirmed: true,
    })
    expect(result).toMatchObject({ ok: false, code: 'changed' })
    expect(result.menu.sections[0]?.items[0]?.label).toBe('AcctB')
    const load = await m.store.read()
    expect(load).toMatchObject({
      status: 'ready',
      rows: [{ id: 'a', identity: 'AcctB' }],
    })
  })
})
