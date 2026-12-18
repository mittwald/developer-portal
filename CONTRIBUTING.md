# mittwald Developer Portal -- Contribution guide

## How We Write Docs

Good documentation is clear, concrete, and welcoming—for every reader, not just experts.
Our best guides feel like they’re written by your past self for someone brand new (and curious, but occasionally confused).

**Our documentation principles:**

- **Empathy:**
  Write from the perspective of someone new to the project. If any step or term requires background knowledge, briefly introduce or link it.
- **No “Magic Steps”:**
  Don’t assume “everyone just knows”; if there are exceptions, limitations, or special cases, mention them or provide a link.
- **Assumptions Are Bugs:**
  If you write “simply”, “as usual”, or “just”, double check: is something being skipped?
- **Consistency:**
  Use the same terms throughout and stick to our tone (“du” in German, informal but clear in English).
- **Concrete Examples:**
  Prefer one fully worked, real-world example over several hand-wavey ones.
- **Beginner’s Mind:**
  Review your docs as if you have never seen the code or platform before. What would confuse you?
- **Collaboration:**
  If you trip over docs, make a note and suggest an improvement—or even just open an issue with your confusion.
- **Document Gaps:**
  If you uncover any “forbidden knowledge” or mistakes only an expert could know, *write it down for future contributors*.
- **Respect the Reader’s Focus:**
  Avoid leaving readers guessing by referencing “exceptions” or “special rules” without links, examples, or lists.

**Remember:**
Every bit of clear, concrete documentation you contribute saves time and frustration for the next team member—even if that person is you!

If you’re unsure about something, ask for feedback: your “stupid question” might be the most valuable thing for future docs.

## Contributing docs

The main documentation files are written in [Markdown][md] or [MDX][mdx] (also have a look at the [Docusaurus-specific Markdown features][docu-md]). You can find the documentation files in the following folders:

- [`docs/`][docs-en] for the English documentation.
- [`i18n/de/docusaurus-plugin-content-docs/current/`][docs-de] for the German documentation.

When making documentation changes, please remember to update both the English and German versions (when applicable) in the same pull request. If you are not comfortable authoring in one of these languages, feel free to still open a partial pull request and ask for help with translation.

Also, have a look at the official [Docusaurus documentation on internationalization][docu-i18n] for more information.

## Building locally

To build this project locally, you will need to have [Node.js](https://nodejs.org/) installed. Compatible versions are declared in the `engines` section in the `package.json` file.

You can use the following commands to build this project locally:

- `npm install` to install dependencies.
- `npm run generate` to build the OpenAPI reference.
- `npm start` to start a development server.
- `npm run start:no-reference` to start a development server without the API reference, which starts considerably faster (see [below](#starting-the-development-server-without-the-api-reference)).
- `npm run build` to build a production release (this may be necessary to work with multi-lingual content).
- `npm run serve` to serve a production release locally.

If you run into unwanted changes of `package-lock.json` in local installations, there is a
high chance that your `node` / `npm` versions are not within the specified boundaries.

Use `nvm` in order to run correct versions, avoiding surprises:

```bash
nvm install 20
nvm use 20

# check versions
node --version
npm --version
```

### Starting the development server without the API reference

The API reference consists of more than 800 generated pages (about 630 for v2 and about 200 for v1), which take up most of the development server's startup time. If you are working on guides or other hand-written content, you can start the development server without them:

```bash
npm run start:no-reference
```

This is the same as `SKIP_REFERENCE=1 npm start`, but also works in shells that cannot set environment variables inline, like the Windows command prompt. In this mode, the development server:

- leaves out the generated v2 API reference pages (`docs/reference/<tag>/`). The reference start page `/docs/v2/reference/` is still there and links to the API reference on developer.mittwald.de instead.
- leaves out the v1 docs entirely. Their URLs (`/docs/v1/...`) show an empty page.
- does not require `npm run generate`: if the generated OpenAPI specs in `src/openapi/` are missing, it uses the snapshots in `static/specs/` instead.

It prints a notice at startup when this mode is active. Links into the API reference, for example those rendered by `<OperationLink />`, lead to "Page not found" locally.

`SKIP_REFERENCE` only applies to the development server (`docusaurus start`). `npm run build` and all other commands ignore it with a warning, so that a build always contains the complete API reference. To check links into the reference, use the regular `npm start` or `npm run build`.

## How-Tos

### Working with the changelog

#### Adding a new changelog entry

The changelog is built using [Docusaurus' blog feature][docu-blog]. You can add a new changelog entry by creating a new markdown file in the `changelog/` directory. The file name should follow the pattern `YYYY-MM-DD-<name>.mdx`. The file should contain a frontmatter section with the following fields:

```yaml
title: Example changelog entry
authors: your-name # see changelog/authors.yml
tags: [apiv2] # see changelog/tags.yml
```

#### Automatic API changelog entries

There is also a Gitlab CI job that will automatically create a changelog entry each day when the OpenAPI specification changed (both v1 and v2 are checked for changes). This job will create a new changelog entry in the `changelog/` directory with the name `YYYY-MM-DD-api-changes-vX.mdx`. To track the API changes, the _last_ OpenAPI specification is saved in the `generator/specs` directory, which will then be compared to the _current_ OpenAPI specification. The comparison is done using the [`oasdiff` tool](https://www.oasdiff.com).

To run the automatic changelog generation locally, you can run the `npm run generate:changelog` command. Note that the changelog generator relies on some AI features for text generation, to you will need a valid OpenAI API key in the `OPENAI_API_KEY` environment variable.

#### Customizing generated changelog entries

Automatically generated changelog entries will **NOT** be changed after they are created (they are identified uniquely by the date and the affected API version). This means that you (as a developer) are free to edit the automatically generated changelog entries to your liking (pay special attention to the AI-generated summary, which may or may not be correct).

### Updating translation files

#### Translating code labels

Translation of components is done using [Docusaurus' built-in translation file handling][docu-i18n]. To update the translation files, you can use the following steps:

```
$ npm run docusaurus write-translations
$ npm run docusaurus write-translations -- -l de
```

#### Translating content

This project contains documentation in English and German.

- English is the "default" language; the files are stored in `docs/`
- German is an additional translations; files are stored in `i18n/de/docusaurus-plugin-content-docs/current/`. Missing content falls back to English

IMPORTANT: Remember to update both locations when making changes.

#### Automated translation with the translation generator script

For translating documentation content (Markdown/MDX files), you can use the translation generator script. This script finds documentation files that don't have translations in the specified target language and uses OpenAI to translate them. The script supports bidirectional translation between languages.

To use the translation generator script:

```
$ ts-node generator/generate-translations.ts [--lang|-l <target-language-code>] [--source|-s <source-language-code>]
```

Options:

- `--lang, -l`: Target language code (default: "de")
- `--source, -s`: Source language code (default: "en")

Examples:

- `ts-node generator/generate-translations.ts`: Translates from English to German
- `ts-node generator/generate-translations.ts -l en -s de`: Translates from German to English

Note: The script requires an OpenAI API key to be set in your environment.

### Overriding OpenAPI definitions

To override specific parts of an OpenAPI definition, you can provide an override document which follows the [OpenAPI Overlay Specification][overlay]. The generator will look for overlay files in `./generator/overlays/<api-version>/overlay.yaml`.

> [!NOTE]
> Always prefer modifying the source OpenAPI specification directly, instead of using an overlay. Only use overlays if you need it **immediately** (regardless of the release cycle of the backend services providing the actual specs), or for changes that explicitly should not affect the spec, but **only** the documentation generated from it (use your own judgement).

### Provide a custom description for an OpenAPI operation

By default, the OpenAPI description pages use the OpenAPI `.description` field of the respective resource. You can override the description with a custom markdown document by placing it in `generator/overlays/<apiVersion>/<operation-id>/description.md`. Please note that you will need to run `npm run generate` for changes to take effect.

### Override an OpenAPI tag index page.

By default, the tag index pages will be generated from the tag description and an auto-generated list of all operations. You can override this index page by providing a custom markdown document at `generator/overlays/<apiVersion>/<tag-name>.mdx`. Please note that you will need to run `npm run generate` for changes to take effect.

### Provide custom usage examples for OpenAPI operations

The usage examples for OpenAPI operations are generated from the OpenAPI specification. You can override the usage examples by providing a custom markdown document at `generator/overlays/<apiVersion>/<operation-id>/example-<language>.md`. Please note that you will need to run `npm run generate` for changes to take effect. Supported languages are `curl`, `javascript`, `php` and `cli`.

[md]: https://www.markdownguide.org
[mdx]: https://mdxjs.com
[docu-md]: https://docusaurus.io/docs/markdown-features
[docu-i18n]: https://docusaurus.io/docs/i18n/introduction
[docu-blog]: https://docusaurus.io/docs/blog
[docs-en]: https://github.com/mittwald/developer-portal/tree/master/docs
[docs-de]: https://github.com/mittwald/developer-portal/tree/master/i18n/de/docusaurus-plugin-content-docs/current
[overlay]: https://spec.openapis.org/overlay/latest.html

### Testing

For small changes to the content present in `mdx` files, a manual build and visual
inspection of the result afterwards is all you need to do.

In case of large changes, it is wise to run tests in order to keep manual testing
effort low. [Install playwright](https://playwright.dev/docs/intro) and run:

```bash
npx playwright test crawler
```

This test will crawl **all** docs pages, looking for plain HTTP errors, but also
for JavaScript errors which may hint entirely broken pages. It takes ~ 40 minutes
to run, so do this only if you have to under the criteria just defined.

As many developers use browser plugins to escalate JavaScript errors to make them more
visible, we should work hard to keep developer docs free from such distracting errors.

If you've worked on a very special page, a single page tester is also available:

```bash
TEST_URL=http://localhost:3000/docs/v2/reference/file/file-create-file npx playwright test tests/single-url.test.ts
```

Remember, this test only checks for technical issues. It does **not** tell you anything
at all about the correctness of your documentation! To achieve that, it is strongly
recommended to go through your guides and apply them yourself at least once. Expect
reviewers to do the same, so doing that directly while writing guides is the best thing to do.

Feel free to expand on those tools as needed, using existing test scripts for reference
and to build upon.

## Caveats

### File names

For docs source files ( `mdx` ), do not use additional `.` characters in filename, as this will cause subtle errors building the page, possibly even causing 404 HTTP errors in certain circumstances, e.g. when reloading a page and/or call pages directly via URL instead of using navigation via react router. Examples:

```
mydocument.final.mxd -> mydocument_final.mxd
```

```
newlibrary_v3.2.mxd -> newlibrary_v3_2.mxd
```

### Translation

#### Anchors

When translating docs, make sure anchors are stable. Do not **translate**
anchors.

A good way to achieve that is to use explicit anchor names instead of
derived ones from markdown headlines.

Instead of ...

```
[My link to interesting anchor](../other-document#interesting-headline)
```

... with source document ...

```
## Interesting headline

Linked content here ...
```

... prefer explicit anchor IDs:

```
## Interesting headline {#interesting-headline}

Linked content here ...
```

and link via stable anchor:

```
[My link to interesting anchor](../other-document#interesting-headline)
```

This allows you to keep anchors stable, even when content changes
or gets translated. Another advantage is that the same technical
anchor id can be used in all translated version, making it easier
to recognize the document structure even if not familiar with the
language.
