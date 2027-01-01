# KanaPanel design system

KanaPanel helps low-vision readers and language learners work through a comic one panel at a time. Keep the panel, its text and the next reading action easy to find. Menus, controls and dialogue must work for any supported language.

## Foundations

The reader uses the same React controls in the browser and in the Android and iOS apps packaged by Capacitor. [The foundation stylesheet](src/ui/foundations/tokens.css) defines the reader's four palettes and its shared control and focus metrics. [The app stylesheet](src/index.css) applies them to the document and buttons. [The website stylesheet](src/website/website.css) adds its own font, text sizes and dark-theme accent, and the [public front page](site/) has its own layout.

| Role | KanaPanel source | How to use it |
| --- | --- | --- |
| Screen, surface, raised surface | `--reader-bg`, `--reader-surface`, `--reader-surface-elevated` | Give overlay and raised content a visible boundary in each theme. |
| Text and supporting text | `--reader-text`, `--reader-text-muted` | Keep supporting text legible. Check real text over its actual background. |
| Primary action and its text | `--reader-accent`, `--reader-accent-fg` | Use the pair together. Give the primary action a stable place and a clear verb. |
| Border and focus | `--reader-border`, `--reader-focus`, `--ui-focus-width`, `--ui-focus-offset` | Check focus against both the control and its surroundings. |
| Control typography and layout | `--ui-control-font-size`, `--ui-control-font-weight`, `--ui-control-line-height`, `--ui-control-radius`, `--ui-space-small` | Let translated labels wrap and containers grow as text grows. |
| Control target | `--ui-control-min-size` | Preserve the 48 CSS pixel minimum on shared controls, including icon-only actions. Verify spacing between touch targets. |
| Reader text and panels | `--reader-word-*`, `--reader-panel-bg` | Use these roles in the comic reader. Distinguish selections by a second cue as well as colour. |
| Motion | `prefers-reduced-motion` and `--ui-reduced-motion-duration` | Check that focus, state changes and progress are understandable with motion reduced. |

The canonical [display examples](src/ui/foundations/display-samples.v1.json) are original synthetic text created for these tests and available under CC0-1.0. Version 1 exercises Arabic, Thai, Japanese ruby, Simplified and Traditional Chinese, Hangul, Devanagari, Latin combining marks and system fallback with an undetermined language. Shima Sanpo can copy the fixture and verify its SHA-256 digest.

The base UI uses Plus Jakarta Sans with script-specific fallbacks. The website uses Atkinson Hyperlegible Next. Reader text has separate font and sizing settings so someone can enlarge dialogue without losing navigation. Use logical CSS properties and test long labels in the actual interface. Keep keyboard focus visible and give icon-only actions an accessible name.

## Component inventory

[The shared React components](src/ui/components) combine the current visual styles with React Aria behaviour where appropriate. Pass translated labels from the screen that owns the task. Keep screen-specific persistence, asynchronous work and navigation in that screen.

| Component | Use it for |
| --- | --- |
| `Button` | A named action. Use the primary variant for the main action in a group. Use a link for navigation to another address. |
| `IconButton` | A compact symbol with a translated accessible name and a full-size hit target. |
| `Switch` | A setting that takes effect immediately and exposes its current on or off state. Give it the same label in both states. |
| `TabList`, `Tab` | Linked content views with one Tab stop, directional arrow keys and Home and End. |
| `TextArea` | A multiline input that follows the direction of what the reader types. |
| `TextField` | A single-line input with a persistent label and an optional description. |
| `Select` | A labelled choice from a list. Keep the native picker for simple choices. |
| `Status` | Readable feedback for a change, error or result. Include a message that makes sense without colour. |
| `EmptyState` | A clear explanation and a relevant next action when a screen has no items. |

Build new repeated patterns from these controls once there are real call sites with the same needs. [The existing Sheet](src/components/Sheet.tsx) owns stacked overlays, focus return, IME handling and browser and Android Back. [The panel stream](src/components/PanelStream.tsx) owns comic navigation and reading interactions. Treat both as behavioural references when adopting shared UI.

## Sharing with Renshuu-Islands

The Renshuu-Islands repository calls its product Shima Sanpo. Its root `DESIGN.md`, Android `Theme.kt` and `Components.kt`, and `android/docs/DESIGN-MEMORY.md` describe its Material 3 implementation, design roles and token export workflow. The apps can share the names and intent of design roles, behaviour for common controls, accessibility fixtures and review criteria. The palettes, typography and reading and practice flows are product decisions.

| Shared role | KanaPanel CSS | Shima Sanpo design role |
| --- | --- | --- |
| Screen and raised surfaces | `--reader-bg`, `--reader-surface`, `--reader-surface-elevated` | `bg`, `surface1`, `surface2` |
| Primary and supporting text | `--reader-text`, `--reader-text-muted` | `textPrimary`, `textSecondary` |
| Primary action | `--reader-accent`, `--reader-accent-fg` | `primary`, `onPrimary` |
| Structural border | `--reader-border` | `borderSubtle` |
| Control geometry | `--ui-control-radius`, `--ui-control-min-size` | `rounded` roles and platform touch target rules |

When a component gains a second implementation, specify its public behaviour first. Record the accessible name, state, keyboard and touch behaviour, label wrapping and what happens when disabled. Use actual screens in both projects to check whether the contract holds. The [Compose Multiplatform migration prompt](docs/COMPOSE_MULTIPLATFORM_MIGRATION_PROMPT.md) describes how to carry the contract across frameworks and when to extract a shared implementation.

## Preview and verification

Run `npx vite` from the KanaPanel root and open `/dev/components/` on the local address. The showcase uses the shared foundation and production components with local examples. It has its own development HTML entry, outside the web and mobile bundles. Use the controls at the top to try the four themes, English, Thai, Arabic RTL and 200% text.

Run `node dev/components/test.mjs` to exercise the showcase in Chrome. Set `CHROME` to its executable path when it differs from `/usr/bin/google-chrome`. The test checks keyboard order, focus, labelled and disabled controls, app translations, reduced motion and layout at 320 CSS pixels with 200% text. Browser automation supplements checks in the installed apps. Use TalkBack and VoiceOver to confirm spoken names and state, reading order, and gestures. For a new or modified overlay, check keyboard and native Back, focus restoration and behaviour while typing with an IME. Use KanaPanel's own sample comic for screenshots and recordings.

## Reader interface coverage

The same component implementations serve the browser and Capacitor packages. The library, gallery, import and edit forms, account and legal sheets, study and Islands, chapter and bookmark navigation, reader layouts and administrative views use the shared controls for regular actions and fields. Their action labels, surfaces and layouts remain owned by each flow.

Sheet dismissal and reader gestures stay in their existing owners. Image-positioned bubble targets and inline dictionary words retain native buttons with their own geometry. The emergency screen uses native buttons to minimize dependencies after a rendering failure. Inputs for files, labelled consent and batch selection, radio choices and ranges keep their native semantics.

Font weight is the existing reading preference with regular as its default. The preview follows the open comic's selected script when a suitable line is available. Short synthetic examples use the same script options when no dialogue is open. Without an open comic, the choices and sample use the reader's language. Reading text keeps its language tag. The browser resolves mixed-script direction when the first letter uses a different script, and numbers and punctuation alone follow the line language. The main panel text, its selectable copy, the transcript and picture-zoom text share the reading style. Reading aids, translations and saved-card hierarchy keep their distinct sizing and emphasis. Changes affect text rendering only and require no data migration or coordinated Shima Sanpo release.
