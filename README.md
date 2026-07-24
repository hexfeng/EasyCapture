# EasyCapture

Local-first Chrome screenshot and lightweight annotation extension built with Manifest V3, React, TypeScript, Fabric.js, and native IndexedDB.

## Development

```powershell
npm install
npm run build
```

Load `dist/` as an unpacked extension from `chrome://extensions`.

Product and engineering references:

- [PRD](./EasyCapture_PRD_Lean.md)
- [Architecture](./docs/ARCHITECTURE.md)
- [Validation and manual acceptance](./docs/ACCEPTANCE.md)
- [Privacy statement](./docs/PRIVACY.md)

## Checks

```powershell
npm run typecheck
npm test
npm run build
npm run test:e2e
```

Chrome 116 or newer is required. Screenshots, page metadata, and annotations remain local.
