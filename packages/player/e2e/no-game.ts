import { execFileSync } from 'node:child_process';
import type { Page } from '@playwright/test';

// Snapshots never run beside the game (task card, «Ограничения»): the run does not start, a test does not start, and a
// running test stops within 5 s once Hearthstone.exe is up.

export function gameRunning(): boolean {
  if (process.platform !== 'win32') return false;
  const tasks = execFileSync('tasklist', ['/FI', 'IMAGENAME eq Hearthstone.exe', '/NH', '/FO', 'CSV'], { encoding: 'utf8' });
  return tasks.toLowerCase().includes('"hearthstone.exe"');
}

export default function noGame(): void {
  if (gameRunning()) throw new Error('Hearthstone.exe is running: the player\'s snapshots wait until it is closed');
}

/** Closes the page (the test fails) as soon as the game starts; call the result to stop watching. */
export function watchNoGame(page: Page): () => void {
  const timer = setInterval(() => {
    if (gameRunning()) void page.close();
  }, 5000);
  return () => { clearInterval(timer); };
}
