import { readFileSync } from 'node:fs';
import { defineConfig } from 'vite';
import react from '@vitejs/plugin-react';
import { modelEditorServer, srcTagBabel } from './dev/modelEditorPlugin';

// https://vite.dev/config/
//
// `base` must match the GitHub Pages subpath. For a project site the app is
// served from https://<user>.github.io/<repo>/, so assets need that prefix in
// production. In dev we keep '/'. Override via the BASE_PATH env var if needed.
const base = process.env.BASE_PATH ?? '/';

/** Which version of the game this is (in the bug reports): the commit and the day it was built. */
function version(): string {
  const read = (file: string) => readFileSync(new URL(`.git/${file}`, import.meta.url), 'utf8').trim();
  const commit = () => {
    const head = read('HEAD');
    if (!head.startsWith('ref: ')) return head;
    const ref = head.slice(5);
    try {
      return read(ref);
    } catch {
      return read('packed-refs').split('\n').find((l) => l.endsWith(` ${ref}`)) ?? '?';
    }
  };
  let id = '?';
  try {
    id = commit().slice(0, 7);
  } catch {
    // (Built from a copy without its git folder.)
  }
  return `${id} (${new Date().toISOString().slice(0, 10)})`;
}

export default defineConfig(({ command }) => ({
  base,
  define: { __VERSION__: JSON.stringify(version()) },
  plugins: [
    // Dev only: tag model elements with their source location and serve the
    // model editor's read/write endpoints (see dev/modelEditorPlugin.ts).
    react(command === 'serve' ? { babel: { plugins: [srcTagBabel] } } : {}),
    modelEditorServer(),
  ],
}));
