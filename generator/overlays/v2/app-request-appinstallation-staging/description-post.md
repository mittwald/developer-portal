## Usage notes {#usage-notes}

### Preconditions {#preconditions}

A staging can only be requested if the source app installation

- is deployed and was installed successfully,
- is not a staging installation itself,
- has no pending conversion,
- does not have a staging installation yet, and
- belongs to an app that allows staging (`stagingAllowed`, as returned by the <OperationLink operation="app-get-app" /> operation).

Otherwise, the request is rejected, in most cases with `412 Precondition Failed`. A staging installation cannot be the source of another staging. Once it has been promoted or detached, it is a regular app installation and can have a staging installation of its own.

### Copied data {#copied-data}

The staging installation is always created in the project of the source installation. It receives its own copies of the following data:

- the files in the installation directory of the source,
- each linked MySQL database, copied into a **new** database with its own database user and linked to the staging installation; the staging installation does not share the databases of the source,
- the desired app version, the installed system software versions (as desired versions), the user inputs (with `host` replaced by `domain`, see below), the request handler and the custom document root,
- the cronjobs of the source, with their paths rewritten to the installation path of the staging installation.

Redis databases are not linked to app installations, so they are not copied.

### The `domain` parameter {#domain}

The `host` user input of the staging installation is set to `domain`. If `domain` has no scheme, `https://` is prepended.

This operation does not create an ingress. After the files have been copied, it looks for an existing ingress in the project whose hostname matches `domain` and points its root path (`/`) to the staging installation:

- If the root path already has a target (another app installation, a container, a redirect), that target is overwritten.
- If no ingress matches, nothing happens, and no error is returned.

To make the staging installation reachable at `domain`, create the ingress with the <OperationLink operation="ingress-create-ingress" /> operation before requesting the staging. When the staging installation is deleted, all ingress paths pointing to it are reset to the default page, but the ingress itself is not deleted.

### The `installationPath` parameter {#installation-path}

If `installationPath` is omitted, it defaults to `/<slug>-<random>`, where `<slug>` is the slugified `description` (at most 20 characters, or `app` if the slug is empty).

An explicitly provided path is normalized (a leading `/` or `html/` and a trailing `/` are stripped). It must be a single path segment, must not start with `.` and must not be used by another app installation in the project.

### Determining when the staging installation is ready {#readiness}

The response contains the ID of the new staging installation. It is returned immediately; the installation itself is created asynchronously. Use the <OperationLink operation="app-get-appinstallation" /> operation to check its status.

The `phase` of the staging installation reaches `ready` once the files have been copied. The ingress assignment for `domain` and the copying of the cronjobs run right after that, so there is a short window in which `phase` is `ready` but these two steps are not done yet.

### Finding the staging installation of an app installation {#finding-the-staging}

There is no dedicated operation or filter for this. Since a staging installation is always created in the project of its source, and a source can have at most one staging installation, you can find it by listing the app installations of the project with the <OperationLink operation="app-list-appinstallations" /> operation and selecting the one whose `sourceAppInstallationId` equals the ID of the source.

## Related API endpoints {#related-api-endpoints}

<OperationList operation="app-promote-appinstallation-staging" />

<OperationList operation="app-detach-appinstallation-staging" />
