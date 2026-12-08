import Phaser from 'phaser';
import { DEPTH, GAME } from '@/config/game';
import type { GameScene } from '@/scenes/GameScene';
import type { RectBounds } from '@/utils/math';

export interface DoorOptions {
  plateId?: string;
  /** Height in tiles (defaults to 2). */
  height?: number;
}

const DOOR_WIDTH = 24;

/**
 * Linked door entity. Solid when closed, opens when its linked plate is
 * pressed, and never closes while the player's body overlaps it.
 */
export class Door extends Phaser.GameObjects.Rectangle {
  declare body: Phaser.Physics.Arcade.StaticBody;

  readonly plateId: string;
  private open = false;

  constructor(scene: GameScene, x: number, y: number, options: DoorOptions = {}) {
    const heightPx = Math.max(1, options.height ?? 2) * GAME.TILE_SIZE;
    const floorY = y + GAME.TILE_SIZE / 2;
    super(scene, x, floorY - heightPx / 2, DOOR_WIDTH, heightPx, 0x3b4454);

    this.plateId = options.plateId ?? 'default';
    this.setDepth(DEPTH.platforms);
    this.setStrokeStyle(2, 0xef476f, 0.95);

    scene.add.existing(this);
    scene.physics.add.existing(this, true);
    scene.groups.doors.add(this);
  }

  get isOpen(): boolean {
    return this.open;
  }

  /** Door bounds used to prevent closing on top of the player. */
  doorRect(): RectBounds {
    return {
      x: this.x - this.width / 2,
      y: this.y - this.height / 2,
      width: this.width,
      height: this.height,
    };
  }

  setOpen(open: boolean): void {
    if (this.open === open) return;
    this.open = open;
    this.body.enable = !open;
    this.setAlpha(open ? 0.2 : 1);
    this.setFillStyle(open ? 0x7ef2d0 : 0x3b4454);
    this.setStrokeStyle(2, open ? 0x7ef2d0 : 0xef476f, 0.95);
  }
}
