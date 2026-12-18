## Usage notes {#usage-notes}

### Which ID to use {#app-installation-id}

`appInstallationId` is the ID of the **staging** installation, as returned by the <OperationLink operation="app-request-appinstallation-staging" /> operation. The request is rejected with `412 Precondition Failed` if that app installation is not a staging installation.

### What happens to both installations {#effects}

Each installation keeps its own files and databases. Changes made to the source installation after the staging installation was created are not carried over.

After a successful promotion,

- the staging installation is a regular app installation: `staging` is `false`, and `sourceAppInstallationId` is unset.
- the source installation is renamed to `Archiv: <description>`. If that name is already taken in the project, a suffix (`-2`, `-3`, …) is appended. The name is truncated to 80 characters.
- the source installation has no ingress paths pointing to it anymore. It is not deleted; use the <OperationLink operation="app-uninstall-appinstallation" /> operation to delete it once you no longer need it.

### Determining when the promotion is complete {#completion}

This operation returns `204` once the promotion has been requested; the promotion itself runs asynchronously. Use the <OperationLink operation="app-get-appinstallation" /> operation on the staging installation to check its status: once `staging` is `false` and `sourceAppInstallationId` is unset, the promotion has completed. The `phase` of the source installation does not change during a promotion.

:::caution

The API does not expose whether a promotion is in progress. If a promotion fails, the app installation remains a staging installation, so a client polling for `staging` to become `false` cannot tell a running promotion from a failed one. A promotion or detachment can be requested again after a failure.

A failed promotion is not rolled back. If it fails after the source installation has been renamed, the source installation may already be named `Archiv: …`.

:::

## Related API endpoints {#related-api-endpoints}

<OperationList operation="app-request-appinstallation-staging" />

<OperationList operation="app-detach-appinstallation-staging" />
