import Phaser from 'phaser';
import { DEPTH, GAME, SCENES } from '@/config/game';
import { TUNING } from '@/config/physics';
import { resolveTheme } from '@/config/theme';
import { createBackground } from '@/core/background';
import { bus } from '@/core/EventBus';
import {
  playCoin,
  playComplete,
  playEcho,
  playHurt,
  playJump,
  playSpring,
  playStomp,
} from '@/core/sfx';
import { TEX } from '@/core/textures';
import { createPlayer } from '@/content/player';
import type { Coin } from '@/entities/Coin';
import type { Door } from '@/entities/Door';
import type { Enemy } from '@/entities/Enemy';
import type { MovingPlatform } from '@/entities/MovingPlatform';
import type { Npc } from '@/entities/Npc';
import type { Plate } from '@/entities/Plate';
import type { Player } from '@/entities/Player';
import type { Spring } from '@/entities/Spring';
import { getLevel, nextLevel } from '@/levels/worlds';
import { EchoBuffer, type EchoPlayback } from '@/systems/EchoBuffer';
import { gameState } from '@/systems/GameState';
import { input } from '@/systems/InputManager';
import { LevelManager } from '@/systems/LevelManager';
import { save } from '@/systems/SaveManager';
import { TuningPanel } from '@/ui/TuningPanel';
import { rectsOverlap, type RectBounds } from '@/utils/math';
import type { LevelDef, RunResult } from '@/types';

export interface WorldGroups {
  coins: Phaser.Physics.Arcade.Group;
  enemies: Phaser.Physics.Arcade.Group;
  npcs: Phaser.Physics.Arcade.StaticGroup;
  springs: Phaser.Physics.Arcade.StaticGroup;
  hazards: Phaser.Physics.Arcade.StaticGroup;
  platforms: Phaser.Physics.Arcade.Group;
  doors: Phaser.Physics.Arcade.StaticGroup;
  plates: Plate[];
}

interface GameSceneData {
  levelId?: string;
}

/**
 * The level scene: builds the world, owns the player, and resolves every
 * interaction (collect, stomp, hurt, bounce, finish).
 *
 * Deliberately flat — you can read it top to bottom. Systems live in
 * `src/systems` so this file stays about *rules*, not plumbing.
 */
export class GameScene extends Phaser.Scene {
  groups!: WorldGroups;
  level!: LevelManager;
  player!: Player;
  levelDef!: LevelDef;

  private finished = false;
  private dying = false;
  private tuning?: TuningPanel;
  /** Last-seen platform positions, so we can compute their per-frame motion. */
  private platformPrev = new Map<MovingPlatform, { x: number; y: number }>();
  private echoBuffer = new EchoBuffer(3000);
  private echoPlayback?: EchoPlayback;
  private ghost?: Phaser.GameObjects.Sprite;
  private playerOnOneway = false;
  private dropThroughMs = 0;
  private onEchoKey = (): void => {
    this.spawnEcho();
  };
  private onPlayerJumped = (): void => {
    playJump();
    this.spawnJumpLines();
  };

  constructor() {
    super(SCENES.GAME);
  }

  create(data: GameSceneData): void {
    const levelId = data.levelId ?? gameState.currentLevelId;
    const def = getLevel(levelId);
    if (!def) {
      this.scene.start(SCENES.LEVEL_SELECT);
      return;
    }

    this.levelDef = def;
    this.finished = false;
    this.dying = false;
    this.playerOnOneway = false;
    this.dropThroughMs = 0;
    this.platformPrev.clear();
    this.clearEcho();
    gameState.startLevel(def.id);
    input.clearTransient();

    this.physics.world.gravity.y = TUNING.gravity;

    const theme = resolveTheme(def.theme);
    createBackground(this, theme, (def.map[0]?.length ?? 0) * GAME.TILE_SIZE);

    this.groups = {
      coins: this.physics.add.group({ allowGravity: false }),
      enemies: this.physics.add.group(),
      npcs: this.physics.add.staticGroup(),
      springs: this.physics.add.staticGroup(),
      hazards: this.physics.add.staticGroup(),
      platforms: this.physics.add.group({ allowGravity: false }),
      doors: this.physics.add.staticGroup(),
      plates: [],
    };

    this.level = new LevelManager(this, def);
    this.level.build();

    const spawn = this.level.tileToWorld(def.playerStart.x, def.playerStart.y);
    this.player = createPlayer(this, spawn.x, spawn.y);
    this.player.on('jumped', this.onPlayerJumped);

    this.setupCamera();
    this.setupCollisions();

    // HUD is a parallel scene so it never scrolls or fades with the camera.
    this.scene.launch(SCENES.HUD, { levelId: def.id });
    this.scene.bringToTop(SCENES.HUD);

    bus.emit('level:started', {
      levelId: def.id,
      name: def.name,
      hint: def.hint,
      lives: gameState.lives,
      coins: gameState.coins,
      score: gameState.score,
    });

    this.bindKeys();

    this.events.once('shutdown', () => {
      this.input.keyboard?.off('keydown-E', this.onEchoKey);
      this.player?.off('jumped', this.onPlayerJumped);
      this.clearEcho();
      this.scene.stop(SCENES.HUD);
      this.tuning?.destroy();
      this.tuning = undefined;
    });
  }

  override update(time: number, delta: number): void {
    if (!this.level || !this.player) return;

    // Live-tunable gravity.
    this.physics.world.gravity.y = TUNING.gravity;

    if (this.finished || this.dying) return;

    if (this.dropThroughMs > 0) {
      this.dropThroughMs = Math.max(0, this.dropThroughMs - delta);
    }
    if (this.playerOnOneway && input.down && input.consumeJump()) {
      this.dropThroughMs = 200;
      this.player.body.setVelocityY(Math.max(this.player.body.velocity.y, 40));
    }
    this.playerOnOneway = false;

    this.player.update(time, delta);
    this.carryRiders();
    this.updateEcho(delta);
    this.updatePlatesAndDoors();

    if (this.player.y > this.level.heightPx + 120) this.killPlayer();
  }

  /* ------------------------------------------------------------- setup */

  private setupCamera(): void {
    const cam = this.cameras.main;
    cam.setBounds(0, 0, this.level.widthPx, Math.max(this.level.heightPx, GAME.HEIGHT));
    cam.startFollow(this.player, true, 0.14, 0.14);
    cam.setDeadzone(150, 90);
    cam.fadeIn(220, 0, 0, 0);
  }

  private setupCollisions(): void {
    this.physics.add.collider(this.player, this.level.solids);
    this.physics.add.collider(
      this.player,
      this.level.oneways,
      () => {
        if (this.player.body.blocked.down) this.playerOnOneway = true;
      },
      () => this.dropThroughMs <= 0,
    );
    this.physics.add.collider(this.player, this.groups.platforms);
    this.physics.add.collider(this.player, this.groups.doors);

    this.physics.add.collider(this.groups.enemies, this.level.solids);
    this.physics.add.collider(this.groups.enemies, this.level.oneways);
    this.physics.add.collider(this.groups.enemies, this.groups.platforms);
    this.physics.add.collider(this.groups.enemies, this.groups.doors);
    this.physics.add.collider(this.groups.enemies, this.groups.enemies);

    this.physics.add.overlap(this.player, this.groups.coins, (_p, object) => {
      this.handleCoin(object as Coin);
    });

    this.physics.add.overlap(this.player, this.groups.enemies, (_p, object) => {
      this.handleEnemy(object as Enemy);
    });

    this.physics.add.overlap(this.player, this.groups.hazards, () => {
      this.killPlayer();
    });

    this.physics.add.overlap(this.player, this.groups.springs, (_p, object) => {
      this.handleSpring(object as Spring);
    });

    this.physics.add.overlap(this.player, this.groups.npcs, (_p, object) => {
      (object as Npc).talk(this.time.now);
    });

    if (this.level.goal) {
      this.physics.add.overlap(this.player, this.level.goal, () => {
        this.completeLevel();
      });
    }
  }

  private bindKeys(): void {
    this.input.keyboard?.on('keydown-ESC', () => this.pauseGame());
    this.input.keyboard?.on('keydown-P', () => this.pauseGame());
    this.input.keyboard?.on('keydown-R', () => {
      if (!this.finished) this.scene.restart({ levelId: this.levelDef.id });
    });
    this.input.keyboard?.on('keydown-E', this.onEchoKey);
    this.input.keyboard?.on('keydown-BACKTICK', () => {
      if (!this.tuning) this.tuning = new TuningPanel(this);
      this.tuning.toggle();
    });
  }

  /* ------------------------------------------------------- interaction */

  private handleCoin(coin: Coin): void {
    if (!coin.collect()) return;
    playCoin();
    gameState.addCoin();
    this.burst(coin.x, coin.y, 0xffd166, 6);
  }

  private handleEnemy(enemy: Enemy): void {
    if (!enemy.alive) return;

    const player = this.player;
    const stomping = player.body.velocity.y > 40 && player.body.bottom <= enemy.body.top + 18;

    if (stomping) {
      enemy.kill();
      player.bounce();
      playStomp();
      gameState.addScore(enemy.points);
      this.burst(enemy.x, enemy.y, 0x9a6cff, 8);
      this.cameras.main.shake(70, 0.0035);
      return;
    }

    if (!player.hurt(enemy.x, this.time.now)) return;
    playHurt();
    this.burst(player.x, player.y, 0xff6b6b, 5);
    if (!gameState.loseLife()) this.gameOver();
  }

  private handleSpring(spring: Spring): void {
    const player = this.player;
    // Only launch when not already travelling upward: avoids re-triggering.
    if (player.body.velocity.y < -50 || !spring.canTrigger()) return;
    spring.trigger();
    player.springBounce();
    playSpring();
    this.burst(spring.x, spring.y - 8, 0xff8ba5, 6);
  }

  /* ------------------------------------------------------------- state */

  private killPlayer(): void {
    if (this.dying || this.finished) return;
    this.dying = true;

    this.player.kill();
    playHurt();
    const alive = gameState.loseLife();
    this.cameras.main.shake(140, 0.009);

    this.time.delayedCall(780, () => {
      if (alive) this.scene.restart({ levelId: this.levelDef.id });
      else this.gameOver();
    });
  }

  private gameOver(): void {
    if (this.finished) return;
    this.time.delayedCall(120, () => this.finishRun('gameover'));
  }

  private completeLevel(): void {
    if (this.finished || this.dying) return;
    this.finished = true;

    this.player.body.setVelocity(0, 0);
    this.player.body.enable = false;

    save.recordBest(this.levelDef.id, {
      coins: gameState.levelCoins,
      score: gameState.score,
    });

    const next = nextLevel(this.levelDef.id);
    if (next) save.unlock(next.id);

    bus.emit('level:complete', {
      levelId: this.levelDef.id,
      coins: gameState.levelCoins,
      score: gameState.score,
      lives: gameState.lives,
    });

    this.burst(this.player.x, this.player.y - 24, 0x7ef2d0, 18);
    this.cameras.main.flash(180, 255, 255, 255);
    playComplete();

    this.time.delayedCall(550, () => this.finishRun('complete'));
  }

  private finishRun(outcome: RunResult['outcome']): void {
    if (this.finished && outcome === 'gameover') return;
    this.finished = true;

    const result: RunResult = {
      outcome,
      levelId: this.levelDef.id,
      coins: gameState.coins,
      score: gameState.score,
      lives: outcome === 'gameover' ? 0 : gameState.lives,
    };

    this.scene.stop(SCENES.HUD);
    this.scene.start(SCENES.RESULT, result);
  }

  private pauseGame(): void {
    if (this.finished || this.dying) return;
    this.scene.pause();
    this.scene.launch(SCENES.PAUSE, { levelId: this.levelDef.id });
  }

  /* -------------------------------------------------------- platform ride */

  /**
   * Carry whoever stands on a moving platform by its per-frame motion.
   *
   * We cannot use `platform.body.deltaX()` here: Arcade resets its delta after
   * the physics step, so by the time the scene's `update` runs it is always 0.
   * Instead we remember where each platform was last frame and move the rider
   * by the difference.
   */
  private carryRiders(): void {
    const body = this.player.body;
    const seen = new Set<MovingPlatform>();

    for (const child of this.groups.platforms.getChildren()) {
      const platform = child as MovingPlatform;
      const platformBody = platform.body;
      if (!platformBody || !platformBody.enable) continue;

      seen.add(platform);
      const prev = this.platformPrev.get(platform);
      const dx = prev ? platform.x - prev.x : 0;
      const dy = prev ? platform.y - prev.y : 0;
      this.platformPrev.set(platform, { x: platform.x, y: platform.y });
      if (dx === 0 && dy === 0) continue;

      if (!body.blocked.down) continue;
      if (Math.abs(body.bottom - platformBody.top) > 8) continue;
      if (body.right <= platformBody.left || body.left >= platformBody.right) continue;

      this.player.x += dx;
      this.player.y += dy;
    }

    for (const platform of this.platformPrev.keys()) {
      if (!seen.has(platform)) this.platformPrev.delete(platform);
    }
  }

  /* -------------------------------------------------------- echo & gates */

  private spawnEcho(): void {
    if (this.finished || this.dying || !this.player || this.scene.isPaused()) return;
    const playback = this.echoBuffer.createPlayback();
    if (!playback) return;

    this.destroyGhost();
    this.echoPlayback = playback;
    playEcho();

    const first = playback.current();
    this.ghost = this.add
      .sprite(first.x, first.y, this.player.texture.key, first.frame)
      .setScale(this.player.scaleX, this.player.scaleY)
      .setAlpha(0.45)
      .setTint(0x9fe6ff)
      .setFlipX(first.flipX)
      .setDepth(DEPTH.player - 1);
  }

  private updateEcho(delta: number): void {
    this.echoBuffer.record(delta, {
      x: this.player.x,
      y: this.player.y,
      frame: this.player.frame.name,
      flipX: this.player.flipX,
    });

    if (!this.ghost || !this.echoPlayback) return;

    const sample = this.echoPlayback.advance(delta);
    if (!sample) {
      this.destroyGhost();
      return;
    }

    this.ghost.setPosition(sample.x, sample.y);
    this.ghost.setFrame(sample.frame);
    this.ghost.setFlipX(sample.flipX);
  }

  private updatePlatesAndDoors(): void {
    const playerBox = this.spriteRect(this.player);
    const ghostBox = this.ghost ? this.spriteRect(this.ghost) : null;
    const pressedIds = new Set<string>();

    for (const plate of this.groups.plates) {
      const plateBox = plate.overlapRect();
      const pressed =
        rectsOverlap(playerBox, plateBox) ||
        (ghostBox !== null && rectsOverlap(ghostBox, plateBox));
      plate.setPressed(pressed);
      if (pressed) pressedIds.add(plate.id);
    }

    const body = this.player.body;
    const playerBodyBox: RectBounds = {
      x: body.x,
      y: body.y,
      width: body.width,
      height: body.height,
    };

    for (const child of this.groups.doors.getChildren()) {
      const door = child as Door;
      if (pressedIds.has(door.plateId)) {
        door.setOpen(true);
      } else if (!rectsOverlap(playerBodyBox, door.doorRect())) {
        door.setOpen(false);
      }
    }
  }

  private spriteRect(sprite: Phaser.GameObjects.Sprite): RectBounds {
    return {
      x: sprite.x - sprite.displayWidth * sprite.originX,
      y: sprite.y - sprite.displayHeight * sprite.originY,
      width: sprite.displayWidth,
      height: sprite.displayHeight,
    };
  }

  private destroyGhost(): void {
    this.ghost?.destroy();
    this.ghost = undefined;
    this.echoPlayback = undefined;
  }

  private clearEcho(): void {
    this.destroyGhost();
    this.echoBuffer.reset();
  }

  /* ------------------------------------------------------------ effects */

  private spawnJumpLines(): void {
    const footX = this.player.x;
    const footY = this.player.body.bottom;
    const specs = [
      { dx: -10, dy: 2, h: 12, alpha: 0.85 },
      { dx: -3, dy: 5, h: 16, alpha: 0.95 },
      { dx: 4, dy: 4, h: 15, alpha: 0.9 },
      { dx: 10, dy: 1, h: 11, alpha: 0.8 },
    ];

    for (const s of specs) {
      const line = this.add
        .rectangle(footX + s.dx, footY + s.dy, 2, s.h, 0xf0f9ff, s.alpha)
        .setDepth(DEPTH.effects);

      this.tweens.add({
        targets: line,
        y: line.y + 12,
        scaleY: 0.2,
        alpha: 0,
        duration: 210,
        ease: 'Quad.easeOut',
        onComplete: () => line.destroy(),
      });
    }
  }

  private burst(x: number, y: number, tint: number, quantity: number): void {
    const emitter = this.add.particles(x, y, TEX.particle, {
      speed: { min: 60, max: 190 },
      angle: { min: 200, max: 340 },
      lifespan: 420,
      gravityY: 520,
      scale: { start: 0.9, end: 0 },
      alpha: { start: 1, end: 0 },
      tint,
      emitting: false,
    });
    emitter.setDepth(DEPTH.effects);
    emitter.explode(quantity);
    this.time.delayedCall(700, () => emitter.destroy());
  }
}
