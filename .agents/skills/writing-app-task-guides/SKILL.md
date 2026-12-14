---
name: writing-app-task-guides
description: Conventions for application-specific task guides inside app folders under docs/guides/apps/<app>/ (and their German counterparts) — the app overview page, integration guides (e.g. Redis or OpenSearch with one specific app), local development guides and operations guides (backups, cron jobs, staging, debugging). Use when authoring or reviewing such a page, when promoting a single app page to a folder, or when moving app-specific sections out of a platform page. Not for "Running <App>" container deployment guides, which follow writing-app-guides.
---

# Writing app task guides

## When to use this skill

These guidelines apply to pages inside an application folder:

- `docs/guides/apps/<app>/**/*.md`, `docs/guides/apps/<app>/**/*.mdx`
- `i18n/de/docusaurus-plugin-content-docs/**/guides/apps/<app>/**/*.md`,
  `i18n/de/docusaurus-plugin-content-docs/**/guides/apps/<app>/**/*.mdx`

They cover three kinds of pages:

- the **app overview page** (`<app>/index.mdx`), a short hub that links the app's guides
- **task guides** that explain how to do one thing with one application, for example "Speeding up
  WordPress with a Redis object cache", "Developing WordPress locally with DDEV" or "Backing up and
  restoring WordPress"
- **operations guides** for one application, often grouped in an `operations/` subfolder

A "Running <App>" guide that deploys an application as a container follows the
`writing-app-guides` skill instead, also when it lives inside an app folder. Flat single-page app
guides (`docs/guides/apps/<app>.md`) follow `writing-app-guides` as well.

Follow the general `writing-documentation` skill in all cases.

## Where content belongs

- **Platform pages** (`docs/platform/...`) are the reference for a service: what it is, how to
  provision it, and its generic configuration.
- **App task guides** answer "how do I do X with application Y". Content that only applies to one
  application belongs under that application's folder, not on a platform page.
- **Cross-application content** stays in the shared sections: `docs/guides/deployment` for
  deployment strategies, `docs/guides/operations` for operations topics that apply to any app.
- Do not duplicate reference content. A task guide summarizes the options and links to the
  platform page for details. For example, a WordPress OpenSearch guide links to the provisioning
  options on the OpenSearch platform page instead of repeating them.

## App folder structure

An application with one guide stays a flat file: `docs/guides/apps/<app>.mdx`. An application with
more than one guide becomes a folder:

```text
docs/guides/apps/wordpress/
├── _category_.yml
├── index.mdx                  # app overview page
├── local-development.mdx
├── redis-object-cache.mdx
└── operations/
    ├── _category_.yml
    ├── backups-and-restore.mdx
    └── cron-jobs.mdx
```

- `_category_.yml` of the app folder links the category to the overview page:

  ```yaml
  label: WordPress
  link:
    type: doc
    id: guides/apps/wordpress/index
  ```

- Omit `position` in the app folder's `_category_.yml` so that applications stay sorted
  alphabetically in the sidebar. Inside the folder, order pages with `sidebar_position` in the
  front matter (the overview page is `1`).
- **Category labels must produce unique translation keys.** Docusaurus derives the key from the
  label (`sidebar.guidesSidebar.category.<label>`), and the build fails when two categories in the
  same sidebar share it. A nested category whose label already exists elsewhere, such as
  "Operations", needs an explicit `key`:

  ```yaml
  label: Operations
  key: wordpress-operations
  link:
    type: generated-index
  ```

- Add the German label for every new category to
  `i18n/de/docusaurus-plugin-content-docs/current.json`, using
  `sidebar.guidesSidebar.category.<key or label>` as the key.
- Do not use numeric filename prefixes, and do not use extra dots in filenames (use underscores or
  hyphens instead).
- Use short, descriptive filenames in English; they become the URL. The app name is already part
  of the path, so do not repeat it (`redis-object-cache.mdx`, not `wordpress-redis.mdx`).

### Promoting a flat page to a folder

`apps/<app>.mdx` and `apps/<app>/index.mdx` both resolve to `/docs/v2/guides/apps/<app>/`:

- If the existing page becomes the overview page, move it to `<app>/index.mdx`. The URL does not
  change and no redirect is needed.
- If the existing page becomes a child page (for example a "Running <App>" guide next to a
  new overview page), the old URL now belongs to the overview page. Do **not** add a redirect for
  it: an `.htaccess` rule would make the overview page unreachable, and the client-side redirect
  plugin ignores redirects from URLs that are still in use. Instead:
  - list the moved guide as the first entry on the overview page, so readers arriving via the old
    URL reach it in one click
  - update internal links to the old page, especially links with anchors (for example
    `/docs/v2/guides/apps/<app>/#prerequisites`), since those anchors no longer exist on the
    overview page

Only add redirects as described in [Moving and renaming pages](#moving-and-renaming-pages) for URLs
that are no longer used by any page.

## App overview page

The overview page (`<app>/index.mdx`) is a short task hub, not a guide:

```mdx
---
title: TYPO3
sidebar_label: Overview
sidebar_position: 1
description: >
  Guides for deploying and running TYPO3 on the mittwald cloud platform, and an overview of TYPO3-specific content in the platform documentation.
tags:
  - PHP
  - TYPO3
---

This section collects guides for running TYPO3 on the mittwald cloud platform.

## Guides {#guides}

- [Deploying TYPO3 with Surf](./surf-deployment.md) — deploy a TYPO3 or Neos project from a Git repository with TYPO3 Surf.

## TYPO3 in the platform documentation {#platform-documentation}

- [Redis](/docs/v2/platform/databases/redis/#typo3) — use Redis as a cache backend for TYPO3.
```

- Phrase each entry as a task, followed by an em dash and what the reader achieves.
- Group entries by task once there are more than a handful, for example "Develop locally",
  "Connect services" and "Operate".
- Link platform sections that are specific to the app, with their anchors.
- Only link pages that exist. A PR that adds a guide also adds its entry to the overview page.

## Front matter for task guides

```yaml
---
title: Speeding up WordPress with a Redis object cache
sidebar_label: Redis object cache
sidebar_position: 3
description: >
  Connect WordPress to a managed Redis database with the Redis Object Cache plugin, and check that the cache works.
tags:
  - WordPress
  - Redis
---
```

- **title**: name the application and the task, phrased the way people search for it ("Backing up
  and restoring WordPress", "Replacing WP-Cron with a real cron job"). The German title is phrased
  for German searches as well ("WordPress sichern und wiederherstellen") rather than translated
  word by word.
- **sidebar_label**: short, without the application name, since the sidebar category already
  shows it.
- **description**: one sentence that states what the reader achieves. It is used for search
  result snippets and category cards.
- Use the front matter `title` and do **not** add a markdown H1. (This differs from
  `writing-app-guides`, which uses an H1 for "Running <App>" guides.)

## Document structure

Task guides follow this structure. Every heading has an explicit anchor ID.

1. **Introduction** (no heading): one to three sentences on what the reader achieves and why it is
   useful.
2. **Plan compatibility**: if the task depends on a plan feature, add the `PlanCompatibility`
   component at the top. The available features are defined in
   `src/components/PlanCompatibility/index.tsx` (for example `redis` or `container`).

   ```mdx
   import PlanCompatibility from "@site/src/components/PlanCompatibility";

   <PlanCompatibility features={["redis"]} />
   ```

3. **Prerequisites** (`## Prerequisites {#prerequisites}`): a bullet list of what must exist before
   starting, with links to the guides or platform pages that explain how to get there.
4. **Steps**: one H2 per step, named after what the reader does
   (`## Connect WordPress to Redis {#connect-wordpress}`). When a step can be done in several ways,
   use tabs with the shared `access-mode` group so the reader's choice persists across pages:

   ```mdx
   import Tabs from "@theme/Tabs";
   import TabItem from "@theme/TabItem";

   <Tabs groupId="access-mode">
     <TabItem value="gui" label="mStudio UI">
       ...
     </TabItem>
     <TabItem value="cli" label="CLI">
       ...
     </TabItem>
     <TabItem value="api" label="API">
       ...
     </TabItem>
   </Tabs>
   ```

5. **Verification** (`## Check that it works {#verify}`): how the reader confirms the result, for
   example a command and its expected output.
6. **Troubleshooting** (`## Troubleshooting {#troubleshooting}`, optional): H3 per problem, with
   the symptom in the heading and the fix below it.
7. **Further reading** (`## Further reading {#further-reading}`, optional): the platform reference
   pages and the official documentation of the application, plugin or extension.

### Commands

- Use the `shellsession` code type and the established prompt prefixes: `user@local $` for the
  reader's machine, `user@ssh $` inside an SSH session on the hosting environment, and
  `user@container $` inside a container.
- Look up `mw` commands and flags in the generated CLI reference (`docs/cli/reference/*.md`), and
  API operations in `static/specs/openapi-v2.json`. Do not document flags, options or platform
  behavior (for example authentication or TLS support of a managed service) that you cannot
  confirm from these sources, the platform docs or the tool's source code.

### Operations guides

- Link the shared guides in `docs/guides/operations` (for example backup exclusions or Tideways
  profiling) instead of repeating them. Only document what is specific to the application.
- Prefer commands that can be scripted (`mw backup`, `mw cronjob`, `mw app copy`) and mention the
  mStudio UI alternative.

## Moving content out of a platform page

When an app-specific section of a platform page becomes a task guide:

- Replace the section with a short pointer (one or two sentences plus a link to the new guide).
- Keep the section heading and its anchor so existing links keep working. If the heading has no
  explicit anchor yet, add one that matches the current generated anchor (for example
  `### WordPress {#wordpress}`) in English and German.
- Add the new guide to the app overview page in the same PR.

## Moving and renaming pages

When a page's URL changes:

- Add server-side 301 rules to `static/.htaccess`, one for the English and one for the German URL:

  ```apacheconf
  RedirectMatch 301 ^/docs/v2/guides/deployment/typo3surf/?$ /docs/v2/guides/apps/typo3/surf-deployment/
  RedirectMatch 301 ^/de/docs/v2/guides/deployment/typo3surf/?$ /de/docs/v2/guides/apps/typo3/surf-deployment/
  ```

- Add a client-side entry to the `redirects` list of `@docusaurus/plugin-client-redirects` in
  `docusaurus.config.ts` as a fallback. The plugin runs once per locale build, so one entry covers
  the German URL too.
- Update internal links to the old URL. The build fails on broken links
  (`onBrokenLinks: "throw"`), but links in React components under `src/` are easy to miss, so
  search for them.

## Checklist

- [ ] English and German pages exist, with the same file names, anchors and `sidebar_position`
- [ ] The overview page links the new page
- [ ] New categories have unique labels or keys, and German labels in `current.json`
- [ ] Platform pages keep their anchors and point to the new guide where content moved
- [ ] Moved pages have `.htaccess` and client-side redirects
