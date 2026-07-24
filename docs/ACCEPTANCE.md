# Validation and acceptance

## Automated checks

Run from the repository root:

```powershell
npm run typecheck
npm test
npm run build
npm run test:e2e
```

The automated suite covers manifest permission boundaries, filename safety, DPR/Visual Viewport crop coordinates, 50-state editor history and branching, redaction export policy, overlap-aware long-page placement, extension loading, Popup and Settings behavior, failure feedback, Fabric annotation/undo/redo, high-resolution PNG export, Downloads, and PNG clipboard result reporting.

## Environment-specific evidence

- On Windows, after the extension E2E export, verify the system clipboard contains an image:

```powershell
powershell.exe -NoProfile -STA -Command "Add-Type -AssemblyName System.Windows.Forms; [System.Windows.Forms.Clipboard]::ContainsImage()"
```

- Application-internal Browser automation cannot launch an unpacked extension with custom Chromium arguments, so extension E2E uses Playwright Persistent Context.
- Playwright cannot create the browser-level toolbar click or command activation that grants `activeTab`. Do not add `<all_urls>` for test convenience.

## Manual acceptance still required

- Chrome Stable: toolbar entry and all three shortcuts, three-second preview, hover/focus pause, `E` editing, restricted-page feedback, visible/region/full-page output, and retry behavior.
- Windows and macOS: Downloads, PNG paste into at least two native apps, and shortcut rebinding.
- Display scale: Windows 100%, 125%, 150%, 200%, and macOS Retina.
- Full-page Beta pages: static article, fixed header, lazy images, SPA, infinite growth, and nested scroll container; confirm success cases are complete and failure cases restore scroll/styles.
- Chrome Web Store: unpacked-package inspection, listing text/assets, privacy disclosure, and review result.

Automated checks do not close any item in the manual list.
