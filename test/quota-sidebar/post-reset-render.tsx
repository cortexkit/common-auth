import type { ProjectedQuota } from '@cortexkit/common-auth/quota'
import {
  type AccountView,
  SidebarFrame,
} from '@cortexkit/common-auth/quota-sidebar'
import { NOW } from './cases.js'
import { appearance, capture, theme } from './render-support.js'

const quota: ProjectedQuota = {
  scope: 'all',
  limits: [
    {
      kind: 'reading',
      scope: 'all',
      label: 'primary',
      windowMinutes: 300,
      remainingPercent: 0,
      checkedAt: NOW,
      resetsAt: new Date(NOW + 60_000).toISOString(),
    },
  ],
}
const account: AccountView = {
  id: 'one',
  label: 'account',
  status: { text: 'ready', tone: 'success' },
  blocked: false,
  indicatorTone: 'accent',
  quota,
  groups: [],
}

for (const now of [NOW, NOW + 120_000]) {
  const frame = await capture(
    () => (
      <SidebarFrame
        header={{ badge: 'TEST' }}
        accounts={[account]}
        theme={theme}
        appearance={appearance}
        now={now}
        showQuota={true}
        collapsed={true}
        onToggle={() => {}}
      />
    ),
    42,
  )
  const line = frame.chars.split('\n').find((row) => row.includes('account'))
  if (line === undefined) throw new Error('Missing account row')
  console.log(line.trim())
}
