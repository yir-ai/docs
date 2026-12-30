# Contributing to Yir docs

Report unclear or incorrect documentation in [Issues](https://github.com/yir-ai/docs/issues/new?template=documentation.yml). Include the page URL, the relevant text, and your suggested correction. Never include API keys or private request data.

To propose a fix, use **Edit on GitHub** on a documentation page, or fork this repository and open a pull request. English pages live in `docs/` and their Simplified Chinese counterparts in `docs/zh/`. Update both when possible and tell us if you need translation help.

## Choose the source file

Install the dependencies below before running a generator. Regeneration overwrites the generated pages and API references. Report contract errors in an issue with the operation or model ID.

- **Guides** can be edited directly in both languages.
- **Generated model pages** have a source comment near the top. For model-specific guidance, follow the `_notes` path in that comment. Several models may share a note. To change how examples are generated, edit [the generator](scripts/generate-model-pages.mjs) and its [tests](scripts/generate-model-pages.test.mjs). Run `pnpm generate:models` and include any changed pages in your pull request.
- **Chinese API reference translations** live in [the translation dictionary](openapi/i18n/zh.json). Run `pnpm localize:openapi` and include the generated reference with your translation.

## Check your changes

Install Node.js 22 and pnpm 10.26.1. Run the following commands from the repository root.

```sh
pnpm install --frozen-lockfile
pnpm check
pnpm publish:check
```

The checks need no API key or private repository. When testing examples, replace file ID placeholders with distinct IDs for distinct inputs. Submitting a generation request to the live API can incur charges.

Pull requests run checks without production credentials. Merging a change does not deploy it automatically.
