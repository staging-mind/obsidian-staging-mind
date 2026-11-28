# Contributing

This repository is a published copy of the Staging Mind Obsidian plugin. The plugin is developed alongside the rest of
Staging Mind, and each release is copied here by a script, so changes made directly in this repository are replaced by
the next release.

Issues and pull requests are welcome all the same. A pull request that is accepted is applied to the plugin's source and
arrives here with the next release, with credit to you in the release notes.

The files under `src/vendor/domain` are Staging Mind's own rules for reading a vault (front matter, hidden notes, the
secret filter and the account's file layout), copied in so the plugin builds on its own.

## Building

```sh
npm install
npm run typecheck
npm test
npm run build
```

`npm run build` writes `main.js`. Copy it with `manifest.json` into `<your vault>/.obsidian/plugins/staging-mind/`.
