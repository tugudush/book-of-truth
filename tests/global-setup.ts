import { execFileSync } from 'node:child_process';

/** Regenerates public/data/ once before any suite reads the built payloads. */
export default function setup(): void {
  execFileSync(process.execPath, ['scripts/build-data.mjs'], {
    cwd: process.cwd(),
    stdio: 'inherit',
  });
}
