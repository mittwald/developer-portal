## Usage notes {#usage-notes}

### Staging installations {#staging-installations}

An app installation that has a staging installation cannot be deleted. In this case, the request is rejected with `412 Precondition Failed`. Promote, detach or delete the staging installation first, using the <OperationLink operation="app-promote-appinstallation-staging" />, <OperationLink operation="app-detach-appinstallation-staging" /> or this operation. The only exception is deleting the whole project with the <OperationLink operation="project-delete-project" /> operation.

A staging installation itself can be deleted with this operation, unless a promotion or detachment of it is in progress (`412 Precondition Failed`). When a staging installation is deleted, all ingress paths pointing to it are reset to the default page. The ingresses themselves are not deleted.
