# Spitfire Audio `.settings` XML Reference

Spitfire Audio's JUCE-based plugins store per-library preferences in `%APPDATA%\Spitfire Audio\Settings\*.settings` (Windows) or `~/Library/Application Support/Spitfire Audio/Settings/*.settings` (macOS) as `<PROPERTIES>` XML.

This reference documents every `<VALUE name="..." val="..."/>` tag observed in `BBC Symphony Orchestra.settings` and sibling `.settings` files, along with its role and whether `spau.tool` currently manages it.

---

## Memory & Disk Streaming

| Tag | Example | `spau.tool` | Description |
| :--- | :--- | :--- | :--- |
| `defaultPreloadSize` | `2000` | `spau.tool mem` | Number of audio samples from the start of each sample zone pinned in RAM before playback. Lower values save RAM on large orchestral templates; higher values reduce SSD/disk streaming load. |
| `defaultBufferSize` | `2000` | `spau.tool mem` | Disk-streaming ring buffer size (in samples) per streaming voice. Increasing this gives the background stream thread more headroom at a small RAM cost. |
| `defaultToggleMemoryMap` | `1` | `spau.tool mmap` | Enables OS memory-mapping for sample files (`1` = on, `0` = off). Improves disk I/O on some setups, but increases overall RAM usage. Spitfire Audio's own docs note it can usually be left **off** on Windows. |
| `defaultLazyTechniquePreload` | `1` | `spau.tool lazy` | Loads only the active technique/articulation into RAM instead of preloading all techniques in a patch (`1` = on, `0` = off). Major RAM saver on large multi-articulation templates. |
| `defaultUnloadAt0` | `1` | — | Unloads/drops sample voices or articulations from memory when their level/CC hits `0` (`1` = on, `0` = off), saving RAM and CPU. |
| `defaultNumStreamCoreThreads` | `0` | — | Number of dedicated CPU threads for disk streaming (`0` = automatic/default). |
| `defaultShouldStreamNonRealtimeSynchronously` | `0` | — | Forces synchronous disk streaming during offline DAW bounces/exports (`1` = on, `0` = off) to prevent missing samples on fast renders. |

---

## Voices, Pitch & Audio Engine

| Tag | Example | `spau.tool` | Description |
| :--- | :--- | :--- | :--- |
| `defaultVoiceLimit` | `384` | `spau.tool voices` | Maximum simultaneous voices/samples the plugin can play before voice stealing occurs. Higher values prevent cutoffs in dense tutti passages at the cost of CPU/disk load. |
| `defaultOutputCount` | `16` | — | Default number of plugin audio output channels. |
| `defaultMasterTune` | `0.0` | — | Master tuning offset in semitones/cents (`0.0` = concert pitch). |
| `defaultPitchStretchQuality` | `Default` | — | Resampling/pitch-stretch algorithm quality (e.g. `Default`). |
| `defaultPitchStretchVoiceLimit` | `32` | — | Maximum simultaneous voices allowed for pitch-stretched/time-stretched playback. |
| `defaultEnableReverse` | `0` | — | Enables sample reverse playback mode (`1` = on, `0` = off). |

---

## UI & Display

| Tag | Example | `spau.tool` | Description |
| :--- | :--- | :--- | :--- |
| `defaultScale` | `0.8` | — | Plugin GUI scale factor (e.g. `0.8` = 80%, `1.0` = 100%). |
| `defaultOpenGL` | `0` | — | Enables legacy OpenGL GPU rendering for the JUCE UI (`1` = on, `0` = off). Often left `0` on modern Windows/macOS to avoid blank-GUI or multi-monitor glitches. |
| `defaultCollapsed` | `0` | — | Starts the plugin UI in collapsed/compact view (`1` = on, `0` = off). |
| `defaultShowInfo` | `1` | — | Shows the info/help panel in the plugin UI (`1` = on, `0` = off). |
| `defaultShowKeyswitches` | `0` | — | Highlights keyswitch ranges on the on-screen keyboard (`1` = on, `0` = off). |
| `defaultGainAsDecibels` | `1` | — | Displays gain/volume controls in dB rather than percentage/raw units (`1` = dB, `0` = off). |
| `defaultToggleKnobParamMenu` | `1` | — | Enables the right-click parameter menu on UI knobs (`1` = on, `0` = off). |

---

## MIDI, Controls & Behavior

| Tag | Example | `spau.tool` | Description |
| :--- | :--- | :--- | :--- |
| `defaultMiddleCIsC4` | `1` | — | Sets middle C octave numbering (`1` = C4, `0` = C3). |
| `defaultGlobalControllers` | `0` | — | Shares MIDI CC controller assignments globally across patches (`1` = on, `0` = off). |
| `defaultDisableHostAutomation` | `0` | — | Disables DAW host automation for plugin parameters (`1` = disabled, `0` = enabled). |
| `defaultExclusiveGroupMics` | `0` | — | Makes mic channel selection mutually exclusive (selecting one mic unloads/mutes others, `1` = on, `0` = off). |
| `defaultMultiArticTrigger` | `0` | — | Allows triggering multiple articulations simultaneously (`1` = on, `0` = off). |
| `defaultOdestDragType` | `0` | — | Internal drag-and-drop behavior mode for the technique/grid UI. |
| `defaultIgnoreMissingSamples` | `0` | — | Suppresses missing-sample warnings when loading patches (`1` = ignore, `0` = warn). |

---

## Presets

| Tag | Example | `spau.tool` | Description |
| :--- | :--- | :--- | :--- |
| `uniqueDefaultPreset` | `Woodwinds: Bass Flute` | — | Default patch loaded when opening a new instance of the plugin. |
| `uniqueDefaultPreset5` | `Woodwinds: Bass Flute` | — | Default patch for the 5-mic/variant configuration (where applicable). |
| `uniqueDefaultPreset10` | `Woodwinds: Bass Flute` | — | Default patch for the 10-mic/variant configuration (where applicable). |
