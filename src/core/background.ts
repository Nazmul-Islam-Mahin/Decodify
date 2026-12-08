import Phaser from 'phaser';
import { DEPTH, GAME } from '@/config/game';
import { seededRandom } from '@/utils/math';
import type { Theme } from '@/types';

/**
 * Cheap parallax backdrop: three layers of shapes at different scroll factors,
 * plus optional theme decorations (ocean bubbles, jungle leaves/vines).
 */
export function createBackground(scene: Phaser.Scene, theme: Theme, widthPx: number): void {
  scene.cameras.main.setBackgroundColor(theme.sky);

  // Sun / moon, pinned to the camera.
  const sun = scene.add
    .graphics()
    .setScrollFactor(0)
    .setDepth(DEPTH.hills - 1);
  sun.fillStyle(0xffffff, 0.18);
  sun.fillCircle(GAME.WIDTH - 150, 110, 80);
  sun.fillStyle(0xffffff, 0.3);
  sun.fillCircle(GAME.WIDTH - 150, 110, 52);

  const farWidth = widthPx * 0.25 + GAME.WIDTH;
  const far = scene.add.graphics().setScrollFactor(0.25, 0).setDepth(DEPTH.hills);
  far.fillStyle(theme.hillFar, 1);
  for (let x = -80; x < farWidth + 200; x += 180) {
    far.fillEllipse(x, GAME.HEIGHT - 6, 340, 220);
  }

  const nearWidth = widthPx * 0.45 + GAME.WIDTH;
  const near = scene.add
    .graphics()
    .setScrollFactor(0.45, 0)
    .setDepth(DEPTH.hills + 1);
  near.fillStyle(theme.hillNear, 1);
  for (let x = 40; x < nearWidth + 200; x += 240) {
    near.fillEllipse(x, GAME.HEIGHT + 18, 420, 210);
  }

  const cloudWidth = widthPx * 0.1 + GAME.WIDTH;
  const clouds = scene.add.graphics().setScrollFactor(0.1, 0).setDepth(DEPTH.clouds);
  clouds.fillStyle(theme.cloud, theme.decoration ? 0.22 : 0.75);
  let seed = 3;
  for (let x = 0; x < cloudWidth + 300; x += 260) {
    const y = 70 + ((seed = (seed * 7 + 5) % 11) / 11) * 110;
    clouds.fillEllipse(x, y, 150, 34);
    clouds.fillEllipse(x + 50, y - 12, 100, 30);
  }

  if (theme.decoration === 'bubbles') {
    drawOceanBubbles(scene, theme, widthPx);
  } else if (theme.decoration === 'vines') {
    drawJungleVines(scene, theme, widthPx);
  }
}

function drawOceanBubbles(scene: Phaser.Scene, theme: Theme, widthPx: number): void {
  const rand = seededRandom(13);
  const span = widthPx * 0.2 + GAME.WIDTH;
  const gfx = scene.add.graphics().setScrollFactor(0.2, 0).setDepth(DEPTH.clouds + 1);

  for (let x = 24; x < span + 120; x += 48) {
    const bx = x + (rand() - 0.5) * 26;
    const by = 40 + rand() * (GAME.HEIGHT - 90);
    const radius = 4 + Math.floor(rand() * 9);

    gfx.fillStyle(theme.cloud, 0.16);
    gfx.fillCircle(bx, by, radius);
    gfx.lineStyle(1.5, 0xe0f2fe, 0.45);
    gfx.strokeCircle(bx, by, radius);
    gfx.fillStyle(0xffffff, 0.55);
    gfx.fillCircle(bx - radius * 0.35, by - radius * 0.35, Math.max(1, radius * 0.22));
  }
}

function drawJungleVines(scene: Phaser.Scene, theme: Theme, widthPx: number): void {
  const rand = seededRandom(14);
  const span = widthPx * 0.3 + GAME.WIDTH;
  const gfx = scene.add.graphics().setScrollFactor(0.3, 0).setDepth(DEPTH.clouds + 1);

  for (let x = 32; x < span + 140; x += 96) {
    const vx = x + (rand() - 0.5) * 32;
    const vineLen = 70 + Math.floor(rand() * 140);

    // Hanging vine stem from the canopy ceiling.
    gfx.lineStyle(3, 0x14532d, 0.75);
    gfx.beginPath();
    gfx.moveTo(vx, 0);
    const sway = (rand() - 0.5) * 18;
    gfx.lineTo(vx + sway * 0.5, vineLen * 0.5);
    gfx.lineTo(vx + sway, vineLen);
    gfx.strokePath();

    // Leaves along the vine.
    for (let y = 18; y < vineLen; y += 24) {
      const side = (Math.floor(y / 24) % 2 === 0 ? 1 : -1) * 7;
      const lx = vx + sway * (y / vineLen) + side;
      gfx.fillStyle(theme.accent, 0.6);
      gfx.fillEllipse(lx, y, 14, 7);
    }
  }

  // Scattered drifting canopy leaves.
  for (let x = 20; x < span + 100; x += 80) {
    const lx = x + rand() * 40;
    const ly = 110 + rand() * (GAME.HEIGHT - 220);
    gfx.fillStyle(theme.cloud, 0.32);
    gfx.fillEllipse(lx, ly, 12, 6);
  }
}
