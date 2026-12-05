import { execFileSync } from 'node:child_process';

/** Snapshots never run beside the game (task card, «Ограничения»): a run, and each test, stop while Hearthstone.exe is up. */
export default function noGame(): void {
  if (process.platform !== 'win32') return;
  const tasks = execFileSync('tasklist', ['/FI', 'IMAGENAME eq Hearthstone.exe', '/NH', '/FO', 'CSV'], { encoding: 'utf8' });
  if (tasks.toLowerCase().includes('"hearthstone.exe"')) {
    throw new Error('Hearthstone.exe is running: the player\'s snapshots wait until it is closed');
  }
}
