# Changelog

All notable changes to **`spitfire-audio-tool`** (`spau.tool`) are documented in this file.

## [Unreleased] - 2026-12-25

### Added
- **Zero-Dependency PKZIP & XML Backup (`src-mjs.dev/zip.mjs`, `src-mjs.dev/backup-store.mjs`, `src-mjs.dev/backup.mjs`)**:
  - Added pure Node.js PKZIP reader/writer built on `node:zlib` (`crc32`, `deflateRawSync`, `inflateRawSync`) with Zip Slip path validation.
  - Added `spau.tool backup` (`create`, `list`, `diff`, `restore`, `prune`) storing deduplicated `*.settings` snapshots in `<etc_dir>/../backups` (configurable via `backup_dir` / `SPITFIRE_BACKUP_DIR`).
  - Wired automatic pre-mutation snapshots (`auto_backup`, default `true`) before `mem`, `mmap`, `voices`, `lazy`, and `pitch-voices` modify live `.settings` files.
  - Added end-to-end tests in `src-mjs.testing/backup-zip.test.mjs`.

## [Unreleased] - 2026-12-09

### Added
- **Library Config Path Verifier (`src-mjs.dev/paths.mjs`)**:
  - Added `spau.tool paths` to parse `%APPDATA%\Spitfire Audio\Settings\Spitfire.properties` (or a custom JSON path) and verify that configured `config`, `patches`, `presets`, and `samples` directories exist on disk (`--missing`, `--json`).
  - Added disclaimer noting not to change paths unless plugins fail to load, as Spitfire Audio may leave legacy or intentionally unused paths in `Spitfire.properties`.
- **Memory Mapping Manager (`src-mjs.dev/mmap.mjs`)**:
  - Added `spau.tool mmap` (`status`, `set <0|1|off|on> [target...]`) to inspect and bulk-toggle `defaultToggleMemoryMap` across `.settings` files that contain the property, with `aliases.conf` support.
- **Voice Limit Manager (`src-mjs.dev/voices.mjs`)**:
  - Added `spau.tool voices` (`status`, `set <limit> [target...]`) to inspect and bulk-update `defaultVoiceLimit` across `.settings` files that contain the property, with `aliases.conf` support.
- **Lazy Technique Preload Manager (`src-mjs.dev/lazy.mjs`)**:
  - Added `spau.tool lazy` (`status`, `set <0|1|off|on> [target...]`) to inspect and bulk-toggle `defaultLazyTechniquePreload` across `.settings` files that contain the property, with `aliases.conf` support.

### Changed
- **Code Style (`src-mjs.dev/mem.mjs`)**:
  - Converted all remaining camelCase functions and `as` import aliases in `mem.mjs` to `libag` `snake_case` topic-prefixed naming (`mem_*`, `juce_*`, `conf_*`, `rc_*`).
- **Documentation (`README.md`)**:
  - Updated project description and documented `spau.tool paths`, `spau.tool mmap`, and `spau.tool voices`.

### Removed
- Removed `TODO.md` after completing the `mem.mjs` naming conversion.

## [1.0.0] - 2026-11-18

### Added
- **Core JUCE XML Patcher (`src-mjs.dev/juce-xml.mjs`)**:
  - Lossless, zero-dependency reader and surgical updater for JUCE `<PROPERTIES>` `.settings` files (`defaultPreloadSize` and `defaultBufferSize`).
  - Only writes to disk when values actually change, preserving exact XML headers, attribute formatting, and line endings.
- **Column-Aligned Configuration System (`src-mjs.dev/conf.mjs`)**:
  - Automatic column-aligned `.conf` parser and formatter (`# plugin , preload , buffer` and `# alias , settings_file`).
  - Per-plugin tag resolution with automatic fallback to `default.conf` (plus `*` wildcard support).
- **Runtime `.rc` Configuration (`src-mjs.dev/rc.mjs`)**:
  - Support for `.spitfirememrc` / `.spfmrc` (searched in current working directory, project root, and `~`, or via `SPITFIRE_RC`) so machine-specific paths (`etc_dir`, `appdata_dir`, `default_tag`) are never hardcoded.
  - Added `.spitfirememrc.example` and `.gitignore`.
- **CLI Commands (`src-mjs.dev/cli.mjs`)**:
  - `init`: Imports live `%APPDATA%\Spitfire Audio\Settings\*.settings` values into `default.conf` and seeds short plugin aliases in `aliases.conf`.
  - `status`: Displays active tag, resolved `.rc` paths, live XML values, active tag target, and drift status (`OK`, `OK (default)`, `DRIFT`).
  - `set` / `unset` / `get`: Per-plugin (or `*`) preload and buffer updates with `(y/n)` confirmation prompt when modifying `default.conf`.
  - `tag` (`list`, `use`, `create`, `sync`) and top-level `use <tag>`: Tag creation, profile switching, and syncing live UI tweaks back into `.conf`.
  - `alias` (`list`, `set`, `rm`): Short CLI alias management for `.settings` files.
- **Shell & Windows Launchers (`sh/`)**:
  - Added `.sh` and `.cmd` launchers for `spfm`, `spitfiremem`, and `spitfire-mem-tool`.
- **Documentation**:
  - Added `README.md` explaining JUCE preload/buffer mechanics, `.spitfirememrc` resolution, `.conf` format, and CLI usage.
