import type {
  ProjectionOptions,
  VaultCredential,
  VaultInventory,
  VaultRosterFile,
} from '../../../src/claustrum/index.ts'

type Project = (
  previous: VaultRosterFile | undefined,
  inventory: VaultInventory,
  options?: ProjectionOptions,
) => VaultRosterFile

const login = (
  name: string,
  accountIdentity?: string,
  extra: Partial<VaultCredential> = {},
): VaultCredential => ({
  credentialId: `oauth:test:${name}`,
  credentialType: 'oauth',
  state: 'active',
  ...(accountIdentity !== undefined && { accountIdentity }),
  ...extra,
})
const list = (
  credentials: readonly VaultCredential[],
  skipped: VaultInventory['skipped'] = [],
): VaultInventory => ({ view: 'v', credentials, skipped })

/** Lists projected one after another; row 0 is switched off after `declineAt`. */
const scenarios: Record<
  string,
  { lists: VaultInventory[]; declineAt?: number; options?: ProjectionOptions }
> = {
  'an identity gains an organization': {
    lists: [
      list([login('a', 'person'), login('b', 'person'), login('c', 'other')]),
      list([
        login('a', 'person:org-1'),
        login('b', 'person'),
        login('c', 'other:org-2'),
      ]),
      list([login('a', 'person:org-1'), login('b', 'person:org-1')]),
    ],
    declineAt: 0,
  },
  'an identity is learned, forgotten and replaced': {
    lists: [
      list([login('a'), login('b', 'person', { state: 'expired' })]),
      list([login('a', 'person'), login('b', 'person')]),
      list([login('a'), login('b', 'other')]),
      list([login('a', 'third')]),
    ],
  },
  'unreadable records keep their rows': {
    lists: [
      list([login('a', 'person'), login('b', 'person'), login('c', 'other')]),
      list(
        [login('b', 'person:org-1')],
        [{ credentialId: 'oauth:test:a', reason: 'empty state' }],
      ),
      list([login('c', 'other')], [{ reason: 'empty credential id' }]),
    ],
    declineAt: 0,
  },
  'an account splits into seats': {
    lists: [
      list([login('a', 'shared'), login('b', 'shared')]),
      list([
        login('a', 'shared', { personId: 'user-a' }),
        login('b', 'shared', { personId: 'user-b' }),
        login('c', 'shared'),
        login('d'),
      ]),
      list([
        login('b', 'shared', { personId: 'user-b' }),
        login('c', 'shared', { personId: 'user-a' }),
      ]),
    ],
    declineAt: 1,
    options: { groupByPerson: true },
  },
}

/** Every projection of every scenario, as the JSON a roster file would hold. */
export function projectScenarios(
  project: Project,
  options: ProjectionOptions = {},
): Record<string, unknown[]> {
  return Object.fromEntries(
    Object.entries(scenarios).map(([name, scenario]) => {
      let roster: VaultRosterFile | undefined
      const steps = scenario.lists.map((inventory, index) => {
        const next = project(roster, inventory, {
          now: index + 1,
          ...scenario.options,
          ...options,
        })
        const [first, ...rest] = next.rows
        const step = JSON.parse(JSON.stringify(next))
        roster =
          index === scenario.declineAt && first
            ? {
                ...next,
                rows: [
                  {
                    ...first,
                    enabled: false,
                    quota: { checkedAt: 1 } as never,
                  },
                  ...rest,
                ],
                declined: [
                  {
                    credentialId: first.credentialId,
                    accountIdentity: first.accountIdentity,
                    ...(first.personId !== undefined && {
                      personId: first.personId,
                    }),
                  },
                ],
              }
            : next
        return step
      })
      return [name, steps]
    }),
  )
}
