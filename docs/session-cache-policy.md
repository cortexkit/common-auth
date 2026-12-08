# Adopting per-session cache policy

`@cortexkit/common-auth/routing-accessor` reads the optional Thalamus bridge;
`@cortexkit/common-auth/cachekeep` supplies the pure `decideCacheKeep` rule. Both
are opt-in additions: importing them does not change `CacheKeepManager`'s legacy
scheduling or bounds. Plugins can use the rule in their own scheduler or opt in
through the manager's per-session adapter hook.

## Read on each decision

Call `sessionCachePolicy(sessionId)` before each request-shaping or keep-warm
decision. It looks up `globalThis[Symbol.for('cortexkit.routing')](sessionId)` and
calls the handle's synchronous `cache()` method without I/O. Never retain a
policy across requests or retain a handle for a future warm. A validated policy
has this shape:

```ts
interface SessionCachePolicy {
  ttl?: 'none' | 'short' | 'long'
  keep_warm?: 'off' | 'hours' | 'always' | 'auto' | 'tool_waits'
  hours?: { from: string; to: string; tz: string }
}
```

`hours` is required only for `hours` mode and forbidden otherwise. The times are
24-hour `HH:MM`, must differ, and may cross midnight. The start is inclusive and
the end exclusive, in the explicit `tz` accepted by `Intl.DateTimeFormat`.
`ttl: 'none'` cannot accompany a warming mode. Unknown fields and invalid values
are rejected. Invalid policies return `null` with a warning once per distinct
shape; failures in getters, accessors or methods cannot break a request.

No handle, a missing/non-function `cache` method or a `null` policy means the
plugin keeps its own settings. An omitted `ttl` or `keep_warm` also leaves that
setting at the plugin's default; common-auth does not invent a default. Core sets
each plan's keep-warm mode, `auto` unless configured otherwise. For a session
whose plan or creating send never carried a cache field, Thalamus returns `null`,
so the plugin keeps its own setting; an explicit `off` comes only from core.
Lifetimes are
requests: apply the lifetime supported by the selected provider route, not a
promise that every route can provide short or long caches. Report the lifetime
actually used.

A provider may support only a subset of modes (or no warming), and keeps that
capability gate itself.

## Map standalone settings without changing defaults

When no session policy applies, map each plugin's current settings to the same
four modes, preserving its existing default:

- **anthropic-auth:** disabled becomes `off`, its clock window becomes `hours`,
  and its existing always-on setting becomes `always`. Supply `auto` with the
  plugin's cache-write and warm prices when that mode is selected.
- **openai-auth:** disabled becomes `off`, its clock window becomes `hours`, and
  `sustain` becomes `always`. Its price-less idle policy becomes `auto` with its
  existing per-model/main/subagent idle bounds.
- **antigravity-auth:** no keep-warm capability maps to `off`; it ignores warming
  modes and reports only real-response touches with an `implicit` lifetime.

Convert legacy whole-hour windows to `HH:MM` and supply the user's configured
time zone explicitly. Do not substitute the runner machine's zone for a planned
window. Standalone defaults remain plugin-owned; no shared setting is added here.

## Schedule with the shared rule

`decideCacheKeep(input)` takes `mode` (and `hours` for `hours`), `now`, `ttlMs`,
`lastRealRequestAt`, optional `lastWarmAt`, and `warmsSinceLastRealRequest`. All
times and the lifetime are milliseconds. It returns:

- `{ action: 'wait', until }`: schedule a decision at that epoch millisecond;
- `{ action: 'warm', at }`: a ping may go now, at the supplied `now`;
- `{ action: 'stop', reason }`: retire the warm plan until a later real request
  establishes new state.

The next due time is `last + ttlMs - min(leadMs, ttlMs / 2)`, where `last` is the
later of the real request and the last warm, and `leadMs` defaults to 30 s. This
is 4m30s for a five-minute cache, or 59m30s for a one-hour cache. A longer
`leadMs` (the manager's `planLeadMs`) leaves room for retries. A delayed timer
may still warm, but not at or inside the final `min(5_000, ttlMs / 10)` before
expiry. That cache is considered lost: the rule stops with
**`deadline-missed`**, rather than replaying into a potentially cold cache. For implicit caches, supply the plugin's own estimated
lifetime.

The rule checks any count or cost cap first, then whether a warm can start
before the expiry safety margin, and only then the hours window. `hours` checks
the due time and, when due, the time of the send decision in its explicit zone.
A due time outside the window stops with `outside-hours`, rather than waiting
for the next opening. `hours` and `always` allow 24 warms after a real request,
then stop with `count-cap`. The count is the number already completed: 23 allows
the 24th, 24 refuses the 25th. Real requests reset the count, costs and timestamps
in the caller; warms update only the last-warm time and warm count/cost.

`auto` and `tool_waits` have no shared count cap. Optionally supply **all three** of
`warmCostSoFar`, `nextWarmCost`, and `rewriteCost`, in the same input-token-
equivalent units. These are the plugin's own provider prices; common-auth never
guesses them. Stop with `cost-cap` when
`warmCostSoFar + nextWarmCost >= rewriteCost`, including equality and before the
first warm (`warmCostSoFar: 0`). With any price missing, the helper returns the
timing decision only. For unpriced `auto` or `tool_waits`, the plugin must apply its own idle
bounds.

`off` returns `stop/unsupported` without starting any warming. A non-positive or
non-finite lifetime also returns `unsupported`. A stop decision is not by itself
a reason to report a stop: never send `cache_warm_stopped` for a session that
never actually warmed.

## Recheck liveness before every warm

Immediately before sending a scheduled ping, re-read the routing accessor via
`sessionCachePolicy(sessionId)` and make the decision again. If a plan had been
applying and the handle disappears, its `cache` method disappears, or `cache()`
returns `null`, stop with **`session-ended`** instead of falling back to standalone
settings and continuing an abandoned warm plan. An invalid policy also returns
`null`; conservatively stop an existing planned warm in that case. For sessions
that never had a plan, `null` continues to mean standalone settings.

The caller owns session liveness, provider capability, account/credential checks,
request snapshots, timers and any send-in-flight exclusion. Replay the exact
last real request body after its request-shaping transformations (such as context
trimming and cache markers), rather than shaping it again. A warm is not a new
model step or real-request activity.

## Using CacheKeepManager

Supply `adapter.plan(sessionKey)` to opt in per session, mapping a fresh
`sessionCachePolicy(sessionKey)` to `{ mode, hours?, costs? }`. For priced `auto`,
return `costs: { nextWarm, rewrite }`. The manager never reads the routing
accessor itself. At `track()`, return the lifetime actually applied to the
captured request as `ttlMs` from `adapter.profile`; otherwise the manager's
default `ttlMs` applies. A fresh plan does not change a captured target's lifetime.
An `undefined` plan keeps legacy behaviour for a target that never had a plan;
a previously planned target stops with `session-ended`. Plans bypass the legacy
clock window and schedule their own one-shot due times. Only `auto` without costs
retains legacy idle/profile warm bounds; all targets retain lifetime,
target-count, byte and LRU bounds.

Wire `onWarmed(sessionKey, { at })` to report a successful warm touch with the
applied lifetime and `source: 'warm'`. Use the callback's `at`: the manager
samples its clock after draining the response body and calling `readUsage`, not
when the provider starts answering. Use `onWarmStopped(sessionKey, { at, reason })`
to report retirement.
The manager calls these without awaiting them. It reports a warm only if the
same target is still tracked after `readUsage`, and reports stops only for
targets that have actually warmed. Besides the stop reasons `decideCacheKeep`
returns, it reports `session-ended` (the plan or the session went away),
`evicted` (dropped to make room under the target or byte caps), `stopped` (the
manager was stopped),
`account-changed` (the session now routes to another account), `expired` (an
unplanned target whose cache lapsed), `deadline-missed` (the planned warm could
not start before the safety margin or the target expired), and `idle`. A target
can retire with `deadline-missed` without sending that warm. Real requests reset
count, costs and warm timestamps, but do not erase the fact that a target warmed
earlier in its life.

## Warm only during tool waits

`tool_waits` uses `auto`'s timing and cost cap, but only warms while the session's
run waits on a plan tool call, including one waiting for the person's answer.
Unlike `auto`, it does not warm ordinary idle time. It takes no `hours`.

Read `sessionToolWait(sessionId)` from `@cortexkit/common-auth/routing-accessor`
when a warm is due. It calls the routing handle's synchronous `tool_wait()`
method fresh and returns `{ since }` for the oldest running plan tool call. The
timestamp is a finite positive number in epoch milliseconds. A missing handle or
method, a throw, or an invalid answer returns `null`, just like an explicit
`null` from the bridge. A due warm with no active wait retires with **`run-ended`**;
report the stop only if the session has already warmed. A missing cache plan
still retires with `session-ended`.

For `CacheKeepManager`, pass `toolWait: sessionToolWait` and wire `isTurnActive`
to the plugin's in-flight primary request state. A due warm defers while the
session is held by a primary request, including while that request is waiting
for routing selection. The manager rechecks before sending and does not read
tool state while the turn holds the session. Without `toolWait`, the mode
retires with `run-ended` when due. With prices, compare the cost of the next
warm plus the cost of previous warms for the same `since` against one rewrite.
A new `since` or a real request resets the budget. A scheduler calling
`decideCacheKeep` directly must check the wait and pass in that wait's costs.

## Report after handing the reply to the host

Do not await reports on the request path. For a real response, report its touch
only after the reply has reached the host:

```ts
reportCacheTouch(sessionId, {
  at: providerAnsweredAt, // integer epoch milliseconds
  ttlMs: appliedTtlMs, // number, or 'implicit'
  source: 'response',
})
```

After a session that has warmed stops warming, report the stop:

```ts
reportCacheWarmStopped(sessionId, {
  at: stoppedAt, // integer epoch milliseconds
  reason: 'session-ended',
})
```

Touches become exactly `{ kind: 'cache_touch', at, ttl_ms, source }`, with the
lifetime actually applied by the provider. Stops become exactly
`{ kind: 'cache_warm_stopped', at, reason }`. For both, `at` must be a non-negative
safe integer in epoch milliseconds. A touch needs a finite non-negative `ttlMs`
or `'implicit'`, and `source` must be `'response'` or `'warm'`. The helpers
silently drop reports with invalid fields. `reportCacheWarmStopped` accepts any
string reason. In billing reports, a reason is forwarded only when warming is
off and `isCacheWarmStopReason` recognizes it: `cost-cap`, `count-cap`,
`deadline-missed`, `outside-hours`, `run-ended`, `session-ended`, and
`unsupported`. Both helpers are synchronous
fire-and-forget, absorb bridge failures, and never retry. The bridge itself
retains and resends the newest undelivered touch.
