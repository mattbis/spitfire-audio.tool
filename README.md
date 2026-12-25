# spitfire-audio-tool (`spau.tool`)

A zero-dependency Node.js CLI tool to manage **Spitfire Audio** plugin memory settings (`defaultPreloadSize` and `defaultBufferSize`) across multiple project profiles ("tags") and provide bulk changes for per project configuration.

---

## Why This Exists

### 1. Memory & Buffer Management (`spau.tool mem`)
Spitfire Audio's in-house JUCE-based sampler plugins store global per-library preferences in `%APPDATA%\Spitfire Audio\Settings\*.settings` as XML `<PROPERTIES>`:

```xml
<PROPERTIES>
  <VALUE name="defaultPreloadSize" val="18880"/>
  <VALUE name="defaultBufferSize" val="198500"/>
</PROPERTIES>
```

* **`defaultPreloadSize` (Audio Samples in RAM per zone/mic):** Controls how many samples of the initial attack of every sample zone are permanently pinned in RAM. In massive orchestral templates with many separate plugin instances (e.g. one instance per articulation/technique), default preload values (`18880`+) can consume gigabytes of idle RAM. Lowering this (e.g. `3000`–`4000`) drastically reduces the project's RAM footprint.
* **`defaultBufferSize` (Audio Samples per streaming voice):** Controls the disk-streaming ring buffer size in JUCE's background stream thread.

Instead of swapping entire `.settings` files (which risks clobbering plugin updates, window scaling, default presets, or newly added JUCE properties), **`spau.tool mem` surgically patches only `defaultPreloadSize` and `defaultBufferSize` in-place**, and only writes to disk when a value actually changes.

### 2. Stopping Excessive Plugin Logging (`spau.tool logging`)
On huge projects with many Spitfire Audio plugin instances, the plugins write a ton of unnecessary logs into `%APPDATA%\com.spitfireaudio`. `spau.tool logging block-windows` removes access to that directory using Windows ACLs (`icacls`), preventing the plugins from writing log spam.

### 3. Verifying Library Config Paths (`spau.tool paths`)
Spitfire Audio's main application stores all configured library paths (`config`, `patches`, `presets`, `samples`) as JSON in `%APPDATA%\Spitfire Audio\Settings\Spitfire.properties`. `spau.tool paths` parses that file and checks whether every configured directory actually exists on disk.

---

## Directory Structure

```text
spitfire-audio.tool/
├── sh/
│   ├── spau.tool.sh / spau.tool.cmd              # Short CLI launcher
│   └── spitfire-audio-tool.sh / .cmd             # Full-named CLI launcher
├── src-mjs.dev/
│   ├── backup.mjs                                # Zip backup, diff, restore & prune CLI
│   ├── backup-store.mjs                          # Content-hashed snapshot & archive store
│   ├── cli.mjs                                   # CLI command router
│   ├── conf.mjs                                  # Column-aligned .conf parser/writer
│   ├── juce-xml.mjs                              # Lossless JUCE <PROPERTIES> XML reader/patcher
│   ├── lazy.mjs                                  # JUCE defaultLazyTechniquePreload manager
│   ├── logging.mjs                               # Plugin logging directory ACL manager
│   ├── mem.mjs                                   # Preload/buffer tag & alias manager
│   ├── mmap.mjs                                  # JUCE defaultToggleMemoryMap manager
│   ├── paths.mjs                                 # Spitfire.properties library path verifier
│   ├── pitch-voices.mjs                          # JUCE defaultPitchStretchVoiceLimit manager
│   ├── rc.mjs                                    # Runtime .spitfireaudiorc / .spaurc config loader
│   ├── voices.mjs                                # JUCE defaultVoiceLimit manager
│   └── zip.mjs                                   # Zero-dependency PKZIP reader/writer (node:zlib)
├── src-mjs.testing/
│   └── backup-zip.test.mjs                       # PKZIP & backup workflow tests
├── doc/
│   └── settings-reference.md                     # Reference for all .settings XML tags
├── .spitfireaudiorc.example                      # Template runtime path configuration
└── package.json
```

---

## Configuration (`.spitfireaudiorc` / `.spaurc`)

No personal paths are hardcoded in the source code. At startup, `spau.tool` resolves paths in the following priority order:

1. **Environment variables:** `SPITFIRE_ETC_DIR`, `SPITFIRE_APPDATA_DIR`, `SPITFIRE_BACKUP_DIR`, `SPITFIRE_AUTO_BACKUP`, `SPITFIRE_RC`
2. **`.spitfireaudiorc` (or `.spaurc`, with `.spitfirememrc` / `.spfmrc` fallback)** searched in:
   * Current working directory
   * Project root directory (`spitfire-audio.tool/.spitfireaudiorc`)
   * User home directory (`~/.spitfireaudiorc`)
3. **Cross-platform fallback defaults:**
   * `etc_dir`: `~/.spitfiremem/settings`
   * `appdata_dir`: `%APPDATA%\Spitfire Audio\Settings` (Windows) or `~/Library/Application Support/Spitfire Audio/Settings` (macOS)
   * `backup_dir`: `<etc_dir>/../backups` (e.g. `~/.spitfiremem/backups`)
   * `auto_backup`: `true` (takes a deduplicated `.zip` snapshot before mutating live `.settings` files)

### Example `.spitfireaudiorc`

```ini
# key        , value
etc_dir      , I:\etc\au\spitfire\settings
appdata_dir  , %APPDATA%\Spitfire Audio\Settings
backup_dir   , I:\etc\au\spitfire\backups
auto_backup  , true
default_tag  , default
```

*(Note: `.spitfireaudiorc` is git-ignored so machine-specific paths stay local; see `.spitfireaudiorc.example`).*

---

## Config Files Inside `etc_dir`

All configuration files in `etc_dir` use a clean, automatically column-aligned format:

1. **`default.conf`** — Baseline values imported when you run `spau.tool mem init`. Used as the per-plugin fallback whenever the active tag does not override a specific plugin.
   ```ini
   # plugin                                              , preload , buffer
   Abbey Road One.settings                               , 4000    , 78036
   BBC Symphony Orchestra.settings                       , 18880   , 198500
   ```
2. **`<tag>.conf`** (e.g. `cwd.conf`, `dwd.conf`, `normal.conf`) — Per-project overrides. Only plugins that differ from `default.conf` need to be listed (or use `*` as a wildcard default for that tag).
3. **`aliases.conf`** — Maps short aliases to `.settings` filenames for fast CLI typing:
   ```ini
   # alias  , settings_file
   aro      , Abbey Road One.settings
   bbcso    , BBC Symphony Orchestra.settings
   ewc      , Eric Whitacre Choir.settings
   ```
4. **`active_tag`** — Tracks the currently active tag name.

---

## CLI Usage (`spau.tool`)

You can invoke the tool via `spau.tool` or `spitfire-audio-tool`.

### Path Verification Commands (`spau.tool paths`)

```powershell
# Check all library paths in %APPDATA%\Spitfire Audio\Settings\Spitfire.properties
spau.tool paths

# Show only missing paths
spau.tool paths --missing

# Check a custom config file and output JSON
spau.tool paths path\to\Spitfire.properties --json
```

Exits with code `0` if all paths exist, or `1` if any are missing.

> **Note:** Do not change your paths unless the plugins fail to load — Spitfire Audio's app may leave legacy or intentionally unused paths in `Spitfire.properties`.

### Memory Mapping Commands (`spau.tool mmap`)

```powershell
# Show defaultToggleMemoryMap for all plugins that have it
spau.tool mmap status

# Turn memory mapping off for specific plugins/aliases
spau.tool mmap set off bbcso

# Turn memory mapping off for all plugins that have defaultToggleMemoryMap
spau.tool mmap set off
```

### Voice Limit Commands (`spau.tool voices`)

```powershell
# Show defaultVoiceLimit for all plugins that have it
spau.tool voices status

# Set voice limit for specific plugins/aliases
spau.tool voices set 256 bbcso labs

# Set voice limit for all plugins that have defaultVoiceLimit
spau.tool voices set 128
```

### Logging Commands (`spau.tool logging`)

```bash
# Deny access to %APPDATA%\com.spitfireaudio to stop plugin log spam (Windows)
spau.tool logging block-windows

# Restore access to %APPDATA%\com.spitfireaudio
spau.tool logging unblock-windows

# Show current ACLs on %APPDATA%\com.spitfireaudio
spau.tool logging status

# Open %APPDATA%\com.spitfireaudio in Windows Explorer
spau.tool logging explorer
```

*(Pass `--dir <path>` to target a custom directory instead of `%APPDATA%\com.spitfireaudio`.)*

### Backup & Restore Commands (`spau.tool backup`)

Snapshots live `*.settings` XML files into timestamped `.zip` archives using a zero-dependency `node:zlib` PKZIP reader/writer, with SHA-256 content deduplication and automatic pre-mutation snapshots before live writes.

```powershell
# Create a backup snapshot (skips if live XMLs match latest backup unless --force)
spau.tool backup
spau.tool backup create --note before-update

# List stored backup archives
spau.tool backup list

# Diff live XML properties against latest backup (or by 1-based index / path)
spau.tool backup diff
spau.tool backup diff 1

# Preview or restore from a backup (takes a pre-restore snapshot first)
spau.tool backup restore 1 --dry-run
spau.tool backup restore 1 bbcso

# Keep only the newest N backups
spau.tool backup prune --keep 20
```

### Memory & Tag Commands (`spau.tool mem`)

#### 1. Initialize Baseline & Aliases
```bash
spau.tool mem init
```
Reads all live `*.settings` files from `appdata_dir`, writes `default.conf`, and generates initial short aliases in `aliases.conf`.

#### 2. View Status & Drift Detection
```bash
spau.tool mem status
```
Displays the active tag, resolved `.rc` paths, and a column-aligned table showing every plugin's alias, live XML values, active tag target, and whether the live file is `OK`, `OK (default)`, or in `DRIFT` (modified externally in the plugin UI).

#### 3. Create & Switch Tags (`cwd`, `dwd`, `normal`, `default`)
```bash
# Create a new tag (inherits from default.conf until overridden, or clone with --from <tag|live>)
spau.tool mem tag create cwd
spau.tool mem tag create normal

# Switch active tag and patch any changed .settings files
spau.tool mem use cwd
spau.tool mem use normal
spau.tool mem use default

# List all tags
spau.tool mem tag list
```

#### 4. Set / Unset Values
```bash
# Update active tag & live XML (prompts y/n if on default)
spau.tool mem set bbcso 2000, 198500

# Update a specific tag without switching
spau.tool mem set bbcso 2000, 198500 --tag cwd

# Remove plugin override from tag & revert to default.conf
spau.tool mem unset bbcso --tag cwd

# Show a plugin's live values and values across all tags
spau.tool mem get bbcso
```

#### 5. Manage Aliases
```bash
spau.tool mem alias list
spau.tool mem alias set "BBC Symphony Orchestra.settings" bbcso
spau.tool mem alias rm bbcso
```
