Usage Limits `personId` samples (v1.1: corrected to the live `usage.get` shape, `{"completeProviders": [...], "result": [rows]}`; constructed, not recorded live; provider-usage 0.18.0, commons branch `provider-usage/person-id`).

- `usage-get-two-seats.reply.json`: two ChatGPT Business seats in one workspace. Same `provider` and `account`, different `personId` and `credentialRef`. They are two allowances: never merge them.
- `usage-get-person-unknown.reply.json`: the same workspace while the vault doesn't know the person yet. `personId` is absent; that never means "same person as another entry".

Reader check: decode both with your live decoder. Confirm `personId` is accepted (or ignored, if you don't use it), and say whether you key Codex rows on `account` alone.
