# EasyCapture architecture

## Runtime contexts

- **Background service worker** owns capture jobs, `activeTab` capture, rate limits, export coordination, retry state, badges, and lifecycle cleanup.
- **Content script** owns region selection, the three-second preview, full-page scrolling, temporary page styles, fixed-element suppression, cancellation, and restoration.
- **Offscreen document** owns image crop/stitch/thumbnail work, Blob URLs, and system clipboard writes.
- **Popup, Settings, and Editor** are separate Vite entries. The editor loads the source image by job ID and uses Fabric.js for object interaction.

## Data boundaries

- Messages contain only discriminated JSON metadata and IndexedDB Blob keys.
- Screenshot pixels live only in the extension-origin `easycapture` IndexedDB database.
- Settings use `chrome.storage.local`; the active job and last result use `chrome.storage.session`.
- Only one active job is allowed. Completion removes image Blobs; capture failure and cancellation remove temporary Blobs; output failure retains only the data required for retry.

## Capture flow

```text
Popup / command
  -> Background creates CaptureJob
  -> captureVisibleTab
  -> IndexedDB Blob
  -> Content preview or Editor
  -> Offscreen render
  -> Downloads and clipboard run independently
  -> result + cleanup
```

Full-page Beta inserts a Content-owned progress control, records actual scroll positions, waits for layout, captures no faster than every 550 ms, and restores all page changes in `finally`/watchdog paths. It aborts without output at 40 slices, 90 seconds, 32,000 device pixels, 64 million output pixels, nested-scroll pages, or detected infinite growth.

## Privacy rule

The original bitmap remains immutable during editing. Crop and solid redaction are applied only while rendering the final PNG. When any final redaction object exists, the unredacted original is excluded unless the user explicitly checks the retention option. That choice is stored on the job so an output retry cannot weaken the original decision.
