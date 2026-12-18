## Usage notes {#usage-notes}

### Which ID to use {#app-installation-id}

`appInstallationId` is the ID of the **staging** installation, as returned by the <OperationLink operation="app-request-appinstallation-staging" /> operation. `description` becomes the new description of the detached app installation.

### State after detaching {#effects}

After detaching, the app installation is a regular app installation: `staging` is `false`, and `sourceAppInstallationId` is unset. It keeps its own linked databases (the copies made when the staging installation was created), its cronjobs, its domain (the `host` user input) and its ingress paths. The source installation is not changed.

### Determining when the detachment is complete {#completion}

This operation returns `204` once the detachment has been requested; the detachment itself runs asynchronously. Use the <OperationLink operation="app-get-appinstallation" /> operation to check its status: once `staging` is `false` and `sourceAppInstallationId` is unset, the detachment has completed.

While a promotion or detachment of the staging installation is in progress, another detachment, promotion or deletion of it is rejected with `412 Precondition Failed`.

## Related API endpoints {#related-api-endpoints}

<OperationList operation="app-request-appinstallation-staging" />

<OperationList operation="app-promote-appinstallation-staging" />
