import Phaser from 'phaser';
import { DEPTH, GAME } from '@/config/game';
import type { GameScene } from '@/scenes/GameScene';
import type { RectBounds } from '@/utils/math';

export interface PlateOptions {
  id?: string;
}

const PLATE_WIDTH = 28;
const UNPRESSED_HEIGHT = 8;
const PRESSED_HEIGHT = 4;
const SENSOR_HEIGHT = 12;

/**
 * Pressure plate entity. Pressed while the player or Echo ghost overlaps it.
 */
export class Plate extends Phaser.GameObjects.Rectangle {
  readonly id: string;
  private readonly floorY: number;
  private pressed = false;

  constructor(scene: GameScene, x: number, y: number, options: PlateOptions = {}) {
    const floorY = y + GAME.TILE_SIZE / 2;
    super(scene, x, floorY - UNPRESSED_HEIGHT / 2, PLATE_WIDTH, UNPRESSED_HEIGHT, 0xf59e0b);

    this.id = options.id ?? 'default';
    this.floorY = floorY;

    this.setDepth(DEPTH.hazards);
    this.setStrokeStyle(1, 0x78350f, 0.9);
    scene.add.existing(this);
    scene.groups.plates.push(this);
  }

  get isPressed(): boolean {
    return this.pressed;
  }

  /** Fixed floor-anchored sensor box used for simple AABB overlap checks. */
  overlapRect(): RectBounds {
    return {
      x: this.x - PLATE_WIDTH / 2,
      y: this.floorY - SENSOR_HEIGHT,
      width: PLATE_WIDTH,
      height: SENSOR_HEIGHT,
    };
  }

  setPressed(pressed: boolean): void {
    if (this.pressed === pressed) return;
    this.pressed = pressed;

    const height = pressed ? PRESSED_HEIGHT : UNPRESSED_HEIGHT;
    this.setSize(PLATE_WIDTH, height);
    this.setDisplaySize(PLATE_WIDTH, height);
    this.setY(this.floorY - height / 2);
    this.setFillStyle(pressed ? 0x7ef2d0 : 0xf59e0b);
    this.setStrokeStyle(1, pressed ? 0x1b6b58 : 0x78350f, 0.9);
  }
}
