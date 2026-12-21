// What the shots need to know of the machine they run on: its GPU backend, its browser and whether the game is running.
import { execFileSync } from 'node:child_process';
import { join } from 'node:path';
import { chromium } from 'playwright-core';

/** ANGLE's backend on the real GPU. Without a flag headless Chromium on a Mac draws with SwiftShader (low quality). */
export const ANGLE = process.platform === 'darwin' ? 'metal' : 'd3d11';
export const GPU_ARGS = [`--use-angle=${ANGLE}`, '--enable-gpu', '--ignore-gpu-blocklist'];

/** CHROME, else Playwright's own Chromium (on Windows the one the measurements were made with). */
export function browserPath(): string {
  if (process.env.CHROME) return process.env.CHROME;
  return process.platform === 'win32'
    ? join(process.env.LOCALAPPDATA ?? '', 'ms-playwright', 'chromium-1255', 'chrome-win64', 'chrome.exe')
    : chromium.executablePath();
}

/** Hearthstone.exe is running (or the process list cannot be read: then it counts as running). */
export function gameRunning(): boolean {
  try {
    if (process.platform === 'win32') {
      return /hearthstone\.exe/i.test(execFileSync('tasklist', ['/FI', 'IMAGENAME eq Hearthstone.exe', '/NH', '/FO', 'CSV'], { encoding: 'utf8' }));
    }
    return /hearthstone/i.test(execFileSync('ps', ['-A', '-o', 'comm='], { encoding: 'utf8' }));
  } catch {
    return true;
  }
}
