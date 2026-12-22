# Security policy

## Report a vulnerability privately

Please do not report a security problem in a public issue, a discussion or a pull request.

Use the repository's private vulnerability reporting: open the repository's **Security** tab and choose **Report a vulnerability**. This creates a private advisory that only the maintainers and you can see. If the Security tab does not offer it, open a normal issue that says only that you have a security report and asks for a private way to send it. Put no details in that issue.

A good report has the version (from `/health`), how you run the service, the steps to reproduce, what you expected and what happened, and what an attacker could do with it. Do not include real secrets or other people's data.

## What to expect

A report is read, confirmed or answered with questions, fixed in a new version, and then described in `CHANGELOG.md` under Security. Please give a reasonable time to fix a problem before you tell anyone else about it.

## Supported versions

Only the latest released version gets security fixes. Update before you report, if you can.

## What is in scope

The service, the dashboard, the API, the MCP endpoint, the n8n nodes, the SDK and the Docker files in this repository. Problems in a dependency are in scope when they affect this service; the dependency check result of each release is in `docs/SECURITY.md` and `docs/RELEASE.md`.

## What the project already does

How the service protects secrets, outgoing requests, sign in, roles and guests, and what each part of the security checks covers, is in [docs/SECURITY.md](docs/SECURITY.md). The list of every route and the permission it applies is in [docs/ROUTES.md](docs/ROUTES.md).
