// Tauri's generated MSI lookup compares DisplayName + Publisher exactly.
// Match the old label too, without weakening the publisher or msiexec checks.
import { readFileSync, writeFileSync } from 'node:fs';

const page = 'pages/reinstall.nsh';
const source = readFileSync(page, 'utf8');
const current = 'StrCmp "$WixDisplayName$WixPublisher" "${PRODUCTNAME}${MANUFACTURER}" 0 wix_loop';
const legacy = 'StrCmp "$WixDisplayName$WixPublisher" "${INSTALLNAME}${MANUFACTURER}" +2';
if (source.split(current).length !== 2) throw new Error('Review updated Tauri MSI detection');
if (!source.includes(legacy)) writeFileSync(page, source.replace(current, () => `${legacy}\n    ${current}`));
