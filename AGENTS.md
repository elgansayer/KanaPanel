# KanaPanel — Agent Guide

KanaPanel is an open-source, accessibility-first Japanese manga reader and study tool for low-vision readers and Japanese learners.

## Checks

The project defines three checks in `package.json`:

- `npm test` — unit tests (`tsx --test src/utils/*.test.ts`)
- `npm run lint` — TypeScript type check (`tsc --noEmit`)
- `npm run build` — production Vite build

`.factory/verify.sh` is the merge gate every change must pass before merge. It runs the three commands above from the repository root (installing dependencies with `npm install` if `node_modules` is absent) and exits non-zero on any failure.

```bash
./.factory/verify.sh
```
