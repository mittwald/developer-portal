# AGENTS.md - Development Guidelines for mittwald Developer Portal

This file contains guidelines for agentic coding assistants working on the mittwald Developer Portal codebase. Follow these conventions to maintain consistency with the existing codebase.

## Skills

Content-specific guidelines live as agent skills in `.agents/skills/` (also reachable as
`.claude/skills/`, which is a symlink). Read the relevant `SKILL.md` before writing or reviewing
documentation:

- [`writing-documentation`](.agents/skills/writing-documentation/SKILL.md) — baseline rules for
  everything under `docs/` and `i18n/de/docusaurus-plugin-content-docs/`
- [`writing-api-guides`](.agents/skills/writing-api-guides/SKILL.md) — API how-to guides in
  `docs/api/howtos`
- [`writing-app-guides`](.agents/skills/writing-app-guides/SKILL.md) — app and database deployment
  guides in `docs/guides/apps` and `docs/platform/databases`
- [`writing-app-task-guides`](.agents/skills/writing-app-task-guides/SKILL.md) — app overview
  pages, integration, local development and operations guides in app folders under
  `docs/guides/apps/<app>/`
- [`extending-api-reference`](.agents/skills/extending-api-reference/SKILL.md) — how the
  generated API reference is built and extended via `generator/overlays` (YAML overlays,
  description and example overrides, tag index pages)

The files in `.github/instructions/` map these skills onto GitHub Copilot's path-based `applyTo`
mechanism; the skills themselves are the single source of truth.

## Build, Lint, and Test Commands

### Development Setup

```bash
npm install                    # Install all dependencies
npm start                      # Start development server on localhost:3000
npm run start:no-reference     # Same, without the generated API reference (much faster)
npm run build                  # Build production release
npm run serve                  # Serve production build locally
```

`npm run start:no-reference` (or `SKIP_REFERENCE=1 npm start`) skips the ~630
generated v2 reference pages and the v1 docs, and works without having run
`npm run generate`. Use it when working on guides; links into the reference
404 locally. It only affects `docusaurus start`: builds ignore `SKIP_REFERENCE`
and always contain the complete reference. See `CONTRIBUTING.md` for details.

### Code Generation

```bash
npm run generate               # Build OpenAPI reference documentation
npm run generate:changelog     # Generate API changelog entries (requires OPENAI_API_KEY)
npm run generate:cli           # Generate CLI documentation
npm run generate:translations  # Generate translation files (requires OPENAI_API_KEY)
```

`npm run generate` also generates summaries and descriptions for API operations
that do not have them yet, and persists them in `generator/overlays/v2/overlay-ai.yaml`.
This step requires `OPENAI_API_KEY` and is skipped without it (or with `--no-ai`),
in which case the overlay is used as checked into the repository. Values that are
already present in the overlay are never regenerated, and the manually maintained
`overlay.yaml` takes precedence over the generated one.

The generation uses mittwald's AI hosting (`https://llm.aihosting.mittwald.de/v1`)
by default; override it with `OPENAI_BASE_URL`. The model (`OPENAI_MODEL`) and the
number of parallel requests (`OPENAI_CONCURRENCY`) are configurable as well.

### Code Quality

Formatting is enforced automatically — see [Automated formatting](#automated-formatting).
You only need this command for bulk runs, e.g. after `npm run generate`:

```bash
npm run format                 # Format code with Prettier (docs, i18n, src directories)
```

### Testing

There are currently no automated tests configured in this project. For manual testing:

- Build the site with `npm run build` and check for errors
- Start development server with `npm start` and verify functionality
- Test multi-language support by building with `npm run build`

## Code Style Guidelines

### TypeScript Configuration

- **Strict mode**: `noImplicitAny: true`, `noUnusedParameters: true`, `noUnusedLocals: true`
- **Target**: ES modules with modern TypeScript features
- **Path mapping**: Use `@site/*` for internal imports
- **Extends**: `@tsconfig/docusaurus/tsconfig.json`

### Import Organization

```typescript
// External libraries first
import React, { ReactNode } from "react";
import clsx from "clsx";

// Docusaurus components and utilities
import Translate, { translate } from "@docusaurus/Translate";
import Link from "@docusaurus/Link";

// Internal components (use @site/* mapping)
import FeatureRow from "@site/src/components/FeatureRow";
import Intro from "@site/src/components/Intro";

// Relative imports for co-located files
import compareOperation from "../src/openapi/compareOperation";
```

### Component Patterns

#### Function Components

```typescript
interface ComponentNameProps {
  title: string;
  children?: ReactNode;
  variant?: 'primary' | 'secondary';
}

function ComponentName({ title, children, variant = 'primary' }: ComponentNameProps) {
  return (
    <div className={clsx('component-name', variant && `component-name--${variant}`)}>
      <h3>{title}</h3>
      {children}
    </div>
  );
}

export default ComponentName;
```

#### Class Components (for complex state)

```typescript
class APIDocRenderer {
  private specLoader: SpecLoader = loadSpec;
  private tagFilter: (tag: OpenAPIV3.TagObject) => boolean = () => true;

  constructor(outputPath: (apiVersion: APIVersion, path: string) => string) {
    this.outputPath = outputPath;
  }

  public withSpecLoader(specLoader: SpecLoader): APIDocRenderer {
    const renderer = new APIDocRenderer(this.outputPath);
    renderer.specLoader = specLoader;
    return renderer;
  }
}
```

### Naming Conventions

#### Files and Directories

- **Components**: `PascalCase.tsx` (e.g., `APIFeature.tsx`, `OperationLink.tsx`)
- **Utilities**: `camelCase.ts` (e.g., `compareOperation.ts`, `slugFromTagName.ts`)
- **Directories**: `kebab-case` for components (e.g., `HomepageFeatures/`), `camelCase` for utilities

#### Variables and Functions

- **Constants**: `UPPER_SNAKE_CASE` for exported constants
- **Functions**: `camelCase` for regular functions, `PascalCase` for constructor functions
- **Methods**: `camelCase`, `camelCase` for private methods
- **Props**: Descriptive names, avoid abbreviations unless widely understood

#### Types and Interfaces

```typescript
interface ReferenceLinkProps {
  version: string;
  title: string;
  spec: {
    type: "openapi" | "swagger";
    typeLabel: string;
    url: string;
  };
}

type APIVersion = "v1" | "v2";
type HttpMethods = OpenAPIV3.HttpMethods;
```

### Formatting and Style

#### Prettier Configuration

- **Markdown/MDX**: `printWidth: 80`, `proseWrap: "preserve"`
- **Default**: Standard Prettier defaults
- **Run**: `npm run format` to format docs, i18n, and src directories

#### Automated formatting

Claude Code hooks (configured in `.claude/settings.json`) enforce this for you:

- After every `Write`/`Edit` of a `.md`, `.mdx`, `.ts` or `.tsx` file,
  `.claude/hooks/prettier-format.sh` runs the repository's Prettier over that file.
  Do not follow up an edit with a manual `npm run format` or
  `./node_modules/.bin/prettier --write` on the same file — it is already
  formatted. Never use `npx prettier`: it fetches an unpinned version.
- The hook runs Prettier from the checkout that contains the edited file, so it
  also works in git worktrees under `.claude/worktrees/` (which the main
  checkout's `.gitignore` excludes). A worktree without its own `node_modules`
  uses the main checkout's Prettier.
- If the hook reports that a file was **not** formatted — Prettier missing
  (`npm install` was never run) or Prettier failing to parse the file — fix that
  before continuing. An unformatted file is not an acceptable end state.
- `sed` is blocked for file edits (`sed -i`, `sed … > file`, `sed … | tee file`)
  by `.claude/hooks/block-sed-edits.sh`, because such edits bypass the formatting
  hook. Use the `Edit`/`Write` tools instead. Read-only `sed` in a pipeline is
  still fine.

Agents other than Claude Code do not get these hooks and must run
`npm run format` themselves.

#### Code Structure

```typescript
// Destructuring in function parameters when using multiple props
function ReferenceLink({ version, title, spec }: ReferenceLinkProps) {
  // Early returns for guard clauses
  if (!version) return null;

  // Logical grouping of related operations
  const links = [
    <Link key="ref" to={`/docs/${version}/reference`}>Reference</Link>,
    <Link key="spec" href={spec.url}>{spec.typeLabel}</Link>,
  ];

  return <LinkGroup title={title} links={links} />;
}
```

### Error Handling

#### Asynchronous Operations

```typescript
async function renderAPISpecToFile(
  operationFile: string,
  urlPathWithBase: string,
  method: string,
  spec: OpenAPIV3.OperationObject,
  serverURL: string,
  apiVersion: APIVersion,
) {
  try {
    const rendered = await ejs.renderFile(
      "generator/templates/operation.mdx.ejs",
      {
        // template variables
      },
    );
    fs.writeFileSync(operationFile, rendered, { encoding: "utf-8" });
  } catch (error) {
    console.error(`Failed to render ${operationFile}:`, error);
    throw error;
  }
}
```

#### CLI Scripts

```typescript
(async () => {
  try {
    await mainFunction();
  } catch (err) {
    console.error(err);
    process.exit(1);
  }
})();
```

### Documentation and Comments

#### Component Documentation

```typescript
interface NewBadgeProps {
  /** Display text for the badge */
  children?: ReactNode;
  /** Visual style variant */
  variant?: 'new' | 'beta' | 'experimental';
}

/** Displays a "New" or similar badge next to features */
export function NewBadge({ children = 'New', variant = 'new' }: NewBadgeProps) {
  return (
    <span className={clsx('badge', `badge--${variant}`)}>
      {children}
    </span>
  );
}
```

#### Complex Logic Comments

```typescript
// Strip trailing dot from summary because they are annoying in the sidebar
const summary: string = canonicalizeTitle(operation.summary);

// Determine server URL and base path for API operations
const [serverURL, basePath] = determineServerURLAndBasePath(apiVersion, spec);
```

### File Organization

#### Component Structure

```
src/components/
  ComponentName/
    index.tsx          # Main component export
    styles.module.css  # Component-specific styles
    types.ts           # Component type definitions (if complex)
```

#### Generator Structure

```
generator/
  generate-*.ts       # Main generator scripts
  templates/          # EJS templates
  util/               # Shared utilities
  overlays/           # API specification overrides
```

### Internationalization

#### Anchors

Do not translate anchors indirectly via markdown headlines.
Better use explicit, technical anchor IDs to keep them from being
translated and stable against content changes, e.g. headline
renaming. Visit contribution guide for a more detailed example.

#### Translation Usage

```typescript
import Translate, { translate } from "@docusaurus/Translate";

// In JSX
<Translate id="component.title">Default English Text</Translate>

// In JavaScript
const title = translate({ id: "component.title" });
```

#### Translation Keys

- Use dot notation: `component.section.element`
- Keep keys descriptive and hierarchical
- Update both English and German translations

### Performance Considerations

#### React Optimization

- Use `React.memo` for expensive components
- Prefer functional components with hooks
- Avoid unnecessary re-renders with proper dependency arrays

#### Build Optimization

- Use dynamic imports for large components
- Optimize images and assets
- Leverage Docusaurus's built-in optimizations

### Git and Version Control

#### Commit Messages

- Use conventional commits when possible
- Be descriptive about what changed and why
- Reference issue numbers when applicable

#### Branching

- Feature branches for new functionality
- Bug fix branches for issues
- Keep branches focused on single concerns

## Development Workflow

1. **Setup**: `npm install && npm run generate`
2. **Development**: `npm start` for live development
3. **Code Quality**: edited files are formatted automatically by the Prettier hook;
   run `npm run format` before committing only for files you did not edit through
   the `Write`/`Edit` tools (e.g. generated output)
4. **Testing**: Manual testing + `npm run build` to catch issues
5. **Documentation**: Update both English and German versions
6. **OpenAPI Changes**: Run `npm run generate` after spec updates

## Review and Merge

`master` is protected by a repository ruleset. A pull request can be merged when:

- the `build` status check has passed,
- it has at least one approving review from someone other than the author,
- every changed file that has a code owner in `.github/CODEOWNERS` is approved by one of
  its owners, and
- all review threads are resolved.

Copilot reviews every pull request automatically; its review does not count as an approval.

Code owners (see `.github/CODEOWNERS`):

| Paths (English and German)  | Owner                     |
| --------------------------- | ------------------------- |
| `docs/platform/aihosting/`  | `@mittwald/ai-developers` |
| `docs/agentic-integration/` | `@mittwald/ai-developers` |

The German paths are the same directories under
`i18n/de/docusaurus-plugin-content-docs/current/`. A pull request that only touches these
paths needs one approval from another member of `@mittwald/ai-developers` and can then be
merged by that team without anyone else. Files without a code owner (for example
`sidebars.ts`, `src/` or `static/`) only need the general approval from anyone with write
access; for changes there, ask the portal maintainers for review.

## Key Project Characteristics

- **Framework**: Docusaurus v3 with React 19
- **Language**: TypeScript with strict settings
- **Content**: Multi-language documentation (English + German)
- **APIs**: OpenAPI v1 and v2 specification documentation
- **Build**: Static site generation with client-side routing
- **Deployment**: GitHub Pages with internationalization support
