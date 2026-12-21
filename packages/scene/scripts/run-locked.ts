// node scripts/run-locked.ts <command> [arguments]: on Windows through run-locked.ps1 (the shared PC's mutex
// Hearthpulse.LocalCheck, waiting for the game to close); elsewhere there is neither, so the command runs at once.
import { spawnSync } from 'node:child_process';
import { fileURLToPath } from 'node:url';

const [command = '', ...rest] = process.argv.slice(2);
const windows = process.platform === 'win32';
const script = fileURLToPath(new URL('run-locked.ps1', import.meta.url));
const { status, error } = windows
  ? spawnSync('powershell', ['-NoProfile', '-ExecutionPolicy', 'Bypass', '-File', script, command, ...rest], { stdio: 'inherit' })
  : spawnSync(command, rest, { stdio: 'inherit', env: { ...process.env, HP_LOCKED: '1' } });
if (error) console.error(`run-locked: ${error.message}`);
process.exit(status ?? 1);
