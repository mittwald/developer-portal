---
title: Manage API Token Lifecycle for CI/CD
description: Review mittwald API tokens used by pipelines and plan their rotation and retirement
useCases:
  - identity-001-manage-api-tokens
destructive: false
---

## Copy-paste prompt {#copy-paste-prompt}

```text
Help me manage mittwald API tokens for CI/CD.

Do this:
1) list existing API tokens,
2) identify stale or over-permissioned tokens,
3) recommend role and expiry date for a new pipeline token with least privilege,
4) provide a rotation plan and retirement list.

Do not try to create or delete tokens. I will do that in the mStudio.
```

## What the agent will do automatically {#what-agent-will-do}

- Inventory existing tokens.
- Flag risk (age, scope, inactivity).
- Recommend role and expiry date for the replacement token.

## What you (human) must still do {#what-you-must-do}

- Create the new token in the mStudio. This is [not possible via the API](/docs/v2/api/intro#obtaining-an-api-token) with an API token.
- Store new token in CI secret manager.
- Confirm cutover timing.
- Delete the old token in the mStudio.

## Verification prompt {#verification-prompt}

```text
Re-list API tokens and show which token is active for CI, which one is pending retirement, and whether scope is least-privilege.
```

## Rollback/cleanup prompt {#rollback-cleanup-prompt}

```text
If the new token rollout failed, mark the new token as unused and keep the previous token active until a new cutover window.
```
