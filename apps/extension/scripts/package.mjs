// Assemble the built files into one folder per browser, each with its own manifest.
import { cpSync, mkdirSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';

const root = join(dirname(fileURLToPath(import.meta.url)), '..');
const build = join(root, 'dist/build');
const { version } = JSON.parse(readFileSync(join(root, 'package.json'), 'utf8'));

// The popup holds the GitHub token, so it may only talk to the services it actually needs.
const csp = [
  "default-src 'self'",
  "script-src 'self'",
  "style-src 'self' 'unsafe-inline'",
  "font-src 'self' data:",
  "img-src 'self' data: blob: https:",
  [
    "connect-src 'self'",
    'https://api.github.com',
    'https://*.githubusercontent.com',
    'https://arxiv.org',
    'https://huggingface.co',
    'https://api.openalex.org',
    'https://api.crossref.org',
    'https://www.youtube.com',
    'https://*.github.io',
  ].join(' '),
  "object-src 'none'",
  "base-uri 'self'",
  "form-action 'none'",
].join('; ');

const icons = { 16: 'icons/16.png', 32: 'icons/32.png', 48: 'icons/48.png', 128: 'icons/128.png' };

const common = {
  manifest_version: 3,
  name: 'SortMyReadings',
  version,
  description:
    'Save the paper, repo, video or page you are on to your SortMyReadings library, and see at a glance what you have already saved.',
  icons,
  action: {
    default_popup: 'popup.html',
    default_title: 'Save to SortMyReadings',
    default_icon: icons,
  },
  // tabs: to show "✓" on pages already in your library (checked here, never sent anywhere).
  // activeTab + scripting: to read the title and meta tags of the page you ask to save.
  permissions: ['storage', 'tabs', 'activeTab', 'scripting', 'contextMenus', 'alarms'],
  commands: {
    _execute_action: {
      suggested_key: { default: 'Alt+Shift+S' },
      description: 'Save the page you are on',
    },
  },
  content_security_policy: { extension_pages: csp },
};

const targets = {
  chrome: {
    ...common,
    minimum_chrome_version: '116',
    background: { service_worker: 'background.js' },
  },
  firefox: {
    ...common,
    background: { scripts: ['background.js'] },
    browser_specific_settings: {
      gecko: { id: 'sortmyreadings@localhost', strict_min_version: '128.0' },
    },
  },
};

for (const [name, manifest] of Object.entries(targets)) {
  const out = join(root, 'dist', name);
  rmSync(out, { recursive: true, force: true });
  mkdirSync(out, { recursive: true });
  cpSync(build, out, { recursive: true });
  writeFileSync(join(out, 'manifest.json'), JSON.stringify(manifest, null, 2) + '\n');
  console.log(`dist/${name}`);
}
