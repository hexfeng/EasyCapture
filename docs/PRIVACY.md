# EasyCapture privacy statement

EasyCapture processes screenshots, page metadata, and annotations locally inside the Chrome extension. It does not transmit this data to a server, create an account, run analytics, or use remote code.

The extension accesses the active tab only after the user invokes a capture. Image data is stored temporarily in extension-origin IndexedDB, settings are stored in `chrome.storage.local`, and active task/result metadata is stored in `chrome.storage.session`. Temporary images are removed after success, cancellation, capture failure, or extension startup cleanup. Failed save/copy operations retain only the images required for an explicit retry.

Solid redaction is rendered into the final PNG. If a final redaction object exists, the unredacted original is not saved unless the user explicitly chooses to retain it before finishing.

Requested permissions are limited to `activeTab`, `scripting`, `downloads`, `storage`, `offscreen`, and `clipboardWrite`. EasyCapture does not request host permissions, `tabs`, `desktopCapture`, `debugger`, notifications, or unlimited storage.
