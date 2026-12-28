---
title: API-Token-Lifecycle für CI/CD verwalten
description: mittwald API-Tokens, die von Pipelines verwendet werden, prüfen und ihre Rotation und Stilllegung planen
useCases:
  - identity-001-manage-api-tokens
destructive: false
---

## Copy-Paste-Prompt {#copy-paste-prompt}

```text
Help me manage mittwald API tokens for CI/CD.

Do this:
1) list existing API tokens,
2) identify stale or over-permissioned tokens,
3) recommend role and expiry date for a new pipeline token with least privilege,
4) provide a rotation plan and retirement list.

Do not try to create or delete tokens. I will do that in the mStudio.
```

## Was der Agent automatisch tun wird {#what-agent-will-do}

- Bestehende Tokens inventarisieren.
- Risiko markieren (Alter, Scope, Inaktivität).
- Rolle und Ablaufdatum für das Ersatz-Token empfehlen.

## Was du (Mensch) noch tun musst {#what-you-must-do}

- Neues Token im mStudio erstellen. Mit einem API-Token ist das [über die API nicht möglich](/docs/v2/api/intro#obtaining-an-api-token).
- Neues Token im CI-Secret-Manager speichern.
- Zeitpunkt für die Umstellung bestätigen.
- Altes Token im mStudio löschen.

## Verifizierungs-Prompt {#verification-prompt}

```text
Re-list API tokens and show which token is active for CI, which one is pending retirement, and whether scope is least-privilege.
```

## Rollback/Cleanup-Prompt {#rollback-cleanup-prompt}

```text
If the new token rollout failed, mark the new token as unused and keep the previous token active until a new cutover window.
```
