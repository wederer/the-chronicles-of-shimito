import Phaser from 'phaser';

/** Hitbox inside a sprite frame, for the right-facing art. */
export type BodyBox = { width: number; height: number; offsetX: number; offsetY: number };

type BodySprite = Phaser.Physics.Arcade.Sprite & { body: Phaser.Physics.Arcade.Body };

/** Hitbox x offset for the given facing: the art is mirrored when facing left, so is the box. */
function offsetX(sprite: BodySprite, box: BodyBox, left: boolean) {
  return left ? sprite.width - box.offsetX - box.width : box.offsetX;
}

/** Flips the art and mirrors the hitbox offset to match. */
export function applyFacing(sprite: BodySprite, box: BodyBox, left: boolean) {
  sprite.setFlipX(left);
  sprite.body.setOffset(offsetX(sprite, box, left), box.offsetY);
}

/** Turns around while keeping the hitbox where it is in the world; only the art moves. */
export function turn(sprite: BodySprite, box: BodyBox, left: boolean) {
  const before = sprite.body.offset.x;
  applyFacing(sprite, box, left);
  sprite.x -= sprite.body.offset.x - before;
}

/** Moves the sprite so its hitbox stands with its bottom centre at (x, y). */
export function placeFeetAt(sprite: BodySprite, box: BodyBox, left: boolean, x: number, y: number) {
  sprite.setPosition(
    x - (offsetX(sprite, box, left) + box.width / 2) + sprite.width / 2,
    y - (box.offsetY + box.height) + sprite.height / 2,
  );
  sprite.body.reset(sprite.x, sprite.y);
}

/** Brief white flash when something gets hit. */
export function flashHit(sprite: Phaser.GameObjects.Sprite, ms = 90) {
  sprite.setTintFill(0xffffff);
  sprite.scene.time.delayedCall(ms, () => sprite.active && sprite.clearTint());
}

/** Knocked away from `fromX`: sideways and a little up. */
export function knockback(sprite: BodySprite, fromX: number, force: { x: number; y: number }) {
  const dir = sprite.body.center.x < fromX ? -1 : 1;
  sprite.body.setVelocity(dir * force.x, -force.y);
}
