import { DASH, ENEMY, GNAW, HOOK, LOG, PHYSICS, PLAYER, SHURIKEN, SWIM, SWORD, TOUCH } from '../config';

/** One value of config.ts that the settings menu can change. */
export type Param = {
  id: string; // where it is in config.ts, e.g. "HOOK.range"
  label: string;
  unit: string;
  min: number;
  max: number;
  step: number;
  fallback: number; // the value in config.ts
  restart: boolean; // only read when the level starts
  get(): number;
  set(v: number): void;
};
export type Group = { title: string; groups?: Group[]; params?: Param[] };

type Options = { restart?: boolean; step?: number };

/** Makes the params of one config object. */
function of<T extends object>(path: string, obj: T) {
  return (key: { [K in keyof T]: T[K] extends number ? K : never }[keyof T] & string, label: string, unit: string, min: number, max: number, o: Options = {}): Param => {
    const values = obj as Record<string, number>;
    return {
      id: `${path}.${key}`,
      label,
      unit,
      min,
      max,
      step: o.step ?? 1,
      fallback: values[key],
      restart: o.restart ?? false,
      get: () => values[key],
      set: (v) => (values[key] = v),
    };
  };
}

const R = { restart: true };
const physics = of('PHYSICS', PHYSICS);
const player = of('PLAYER', PLAYER);
const knock = of('PLAYER.knockback', PLAYER.knockback);
const sword = of('SWORD', SWORD);
const reach = of('SWORD.reach', SWORD.reach);
const dash = of('DASH', DASH);
const shuriken = of('SHURIKEN', SHURIKEN);
const gnaw = of('GNAW', GNAW);
const log = of('LOG', LOG);
const hook = of('HOOK', HOOK);
const swim = of('SWIM', SWIM);
const touch = of('TOUCH', TOUCH);
const enemy = of('ENEMY', ENEMY);
const eKnock = of('ENEMY.knockback', ENEMY.knockback);
const eJump = of('ENEMY.jump', ENEMY.jump);
const eSword = of('ENEMY.sword', ENEMY.sword);
const eReach = of('ENEMY.sword.reach', ENEMY.sword.reach);
const eBlock = of('ENEMY.block', ENEMY.block);

const kind = (k: 'purple' | 'black') => {
  const p = of(`ENEMY.kinds.${k}`, ENEMY.kinds[k]);
  return [p('hp', 'Health', 'hp', 1, 20, R), p('walkSpeed', 'Walking speed on patrol', 'px/s', 0, 400), p('throwIntervalMs', 'Time between throws', 'ms', 100, 6000, { step: 50 })];
};

export const SETTINGS: Group = {
  title: 'Settings',
  groups: [
    {
      title: 'Running',
      params: [
        player('maxRunSpeed', 'Top speed', 'px/s', 50, 1200, { step: 10 }),
        player('groundAccel', 'Acceleration on the ground', 'px/s²', 100, 15000, { step: 100 }),
        player('groundDecel', 'Braking on the ground', 'px/s²', 100, 15000, { step: 100 }),
        player('turnAccel', 'Turning around', 'px/s²', 100, 20000, { step: 100 }),
        player('airAccel', 'Acceleration in the air', 'px/s²', 0, 10000, { step: 100 }),
        player('airDecel', 'Braking in the air', 'px/s²', 0, 10000, { step: 100 }),
      ],
    },
    {
      title: 'Jumping and falling',
      params: [
        player('jumpSpeed', 'Jump strength', 'px/s', 100, 2000, { step: 10 }),
        player('jumpCutFactor', 'Speed kept when Space is released early', '×', 0, 1, { step: 0.05 }),
        physics('gravity', 'Gravity', 'px/s²', 200, 6000, { step: 50 }),
        player('fallGravityFactor', 'Extra gravity while falling', '×', 1, 4, { step: 0.05 }),
        player('maxFallSpeed', 'Top falling speed', 'px/s', 100, 2500, { step: 10 }),
        player('coyoteMs', 'Can still jump after leaving an edge for', 'ms', 0, 500),
        player('jumpBufferMs', 'Jump pressed too early still counts for', 'ms', 0, 500),
      ],
    },
    {
      title: 'Dash',
      params: [
        dash('speed', 'Speed', 'px/s', 100, 3000, { step: 10 }),
        dash('durationMs', 'Duration', 'ms', 20, 1500, { step: 10 }),
        dash('cooldownMs', 'Cooldown', 'ms', 0, 5000, { step: 10 }),
        dash('damage', 'Damage', 'hp', 0, 10),
        dash('graceMs', 'Cannot be hurt after the dash for', 'ms', 0, 2000, { step: 10 }),
        dash('exitVerticalSpeed', 'Up/down speed kept after the dash', 'px/s', 0, 1500, { step: 10 }),
      ],
    },
    {
      title: 'Hookshot',
      groups: [
        {
          title: 'Shooting',
          params: [
            hook('range', 'Distance', 'px', 50, 2000, { step: 10 }),
            hook('speed', 'Flying speed', 'px/s', 100, 6000, { step: 50 }),
            hook('returnSpeed', 'Return speed', 'px/s', 100, 8000, { step: 50 }),
          ],
        },
        {
          title: 'Swinging and letting go',
          params: [
            hook('swingAccel', 'Acceleration with A/D while swinging', 'px/s²', 0, 5000, { step: 50 }),
            hook('flingDecel', 'How quickly extra speed fades after letting go', 'px/s²', 0, 5000, { step: 50 }),
          ],
        },
        {
          title: 'Pulling yourself in',
          params: [
            hook('reelAccelMs', 'Duration of acceleration (until top speed)', 'ms', 10, 3000, { step: 10 }),
            hook('reelSpeed', 'Top speed', 'px/s', 50, 3000, { step: 10 }),
            hook('arriveDistance', 'Lets go this close to the hook', 'px', 10, 400),
            hook('blockedMs', 'Lets go when stuck for', 'ms', 10, 2000, { step: 10 }),
          ],
        },
        {
          title: 'Pulling enemies',
          params: [
            hook('enemyPullSpeed', 'Speed', 'px/s', 50, 3000, { step: 10 }),
            hook('enemyPullMs', 'Gives up after', 'ms', 50, 5000, { step: 50 }),
            hook('enemyStopDistance', 'Stops this far from you', 'px', 0, 400),
            hook('enemyStunMs', 'Enemy is dazed afterwards for', 'ms', 0, 5000, { step: 50 }),
          ],
        },
      ],
    },
    {
      title: 'Wood',
      groups: [
        {
          title: 'Summoning logs',
          params: [
            log('range', 'Distance', 'px', 20, 2000, { step: 10 }),
            log('lifetimeMs', 'Lifetime', 'ms', 200, 60000, { step: 100 }),
            log('warnMs', 'Blinks before vanishing for', 'ms', 0, 5000, { step: 50 }),
            log('width', 'Width', 'px', 20, 600),
            log('height', 'Height', 'px', 10, 300),
          ],
        },
        {
          title: 'Gnawing trees',
          params: [
            gnaw('msPerWood', 'Time per piece of wood', 'ms', 50, 10000, { step: 50 }),
            gnaw('woodPerTree', 'Wood per tree', 'pieces', 1, 30, R),
            gnaw('reachX', 'Reach sideways', 'px', 10, 300),
            gnaw('reachY', 'Reach up and down', 'px', 5, 300),
          ],
        },
      ],
    },
    {
      title: 'Swimming',
      params: [
        swim('speed', 'Speed', 'px/s', 20, 1200, { step: 10 }),
        swim('accel', 'Acceleration', 'px/s²', 100, 10000, { step: 100 }),
        swim('floatSpeed', 'Floating up', 'px/s', 0, 600),
        swim('leapSpeed', 'Leap out of the water', 'px/s', 100, 2000, { step: 10 }),
        swim('surfaceDepth', 'How deep you can be and still leap', 'px', 0, 200),
      ],
    },
    {
      title: 'Sword',
      params: [
        sword('damage', 'Damage', 'hp', 0, 20),
        sword('durationMs', 'Duration of the slash', 'ms', 20, 1500, { step: 5 }),
        sword('activeMs', 'Part of it that can hit', 'ms', 10, 1500, { step: 5 }),
        sword('cooldownMs', 'Cooldown', 'ms', 0, 5000, { step: 10 }),
        reach('width', 'Reach: width', 'px', 10, 500),
        reach('height', 'Reach: height', 'px', 10, 500),
        reach('x', 'Reach: starts this far in front', 'px', -100, 200),
        reach('y', 'Reach: top edge (negative is up)', 'px', -300, 100),
      ],
    },
    {
      title: 'Shurikens',
      params: [
        shuriken('speed', 'Speed', 'px/s', 100, 3000, { step: 10 }),
        shuriken('gravity', 'Gravity', 'px/s²', 0, 4000, { step: 10 }),
        shuriken('cooldownMs', 'Cooldown', 'ms', 0, 5000, { step: 10 }),
        shuriken('scale', 'Size', '×', 0.5, 8, { step: 0.1, restart: true }),
        shuriken('spinSpeed', 'Spin', 'rad/s', 0, 80),
        shuriken('stuckLifetimeMs', 'Stays stuck in walls for', 'ms', 500, 30000, { step: 100 }),
      ],
    },
    {
      title: 'Health and getting hit',
      params: [
        player('maxHp', 'Hearts', 'hearts', 1, 20, R),
        player('hurtMs', 'No control after a hit for', 'ms', 0, 3000, { step: 10 }),
        player('invulnerableMs', 'Cannot be hurt again for', 'ms', 0, 10000, { step: 50 }),
        knock('x', 'Knocked back sideways', 'px/s', 0, 2000, { step: 10 }),
        knock('y', 'Knocked up', 'px/s', 0, 2000, { step: 10 }),
      ],
    },
    {
      title: 'Enemies',
      groups: [
        { title: 'Purple ninja', params: kind('purple') },
        { title: 'Black ninja', params: kind('black') },
        {
          title: 'Seeing and throwing',
          params: [
            enemy('sightX', 'Sight sideways', 'px', 0, 3000, { step: 10 }),
            enemy('sightY', 'Sight up and down', 'px', 0, 1000, { step: 10 }),
            enemy('memoryMs', 'Remembers you for', 'ms', 0, 30000, { step: 100 }),
            enemy('reactionMs', 'Time before the first throw', 'ms', 0, 5000, { step: 10 }),
            enemy('telegraphMs', 'Red dot before a throw', 'ms', 0, 5000, { step: 10 }),
            enemy('shurikenSpeed', 'Shuriken speed', 'px/s', 50, 2000, { step: 10 }),
          ],
        },
        {
          title: 'Moving and jumping',
          params: [
            enemy('chaseSpeed', 'Black: chasing speed', 'px/s', 0, 1000, { step: 5 }),
            enemy('chaseStopX', 'Black: stops this close to you', 'px', 0, 300),
            enemy('keepDistance', 'Purple: keeps this distance', 'px', 0, 1000, { step: 5 }),
            enemy('retreatSpeed', 'Purple: speed when backing off', 'px/s', 0, 1000, { step: 5 }),
            enemy('hopSpeed', 'Hop over obstacles', 'px/s', 0, 1500, { step: 10 }),
            enemy('hopCooldownMs', 'Time between hops', 'ms', 50, 10000, { step: 50 }),
            eJump('maxRise', 'Highest jump', 'px', 0, 400, R),
            eJump('maxDrop', 'Deepest drop', 'px', 0, 600, R),
            eJump('maxReach', 'Longest jump', 'px', 0, 600, R),
            eJump('maxSpeedX', 'Fastest jump sideways', 'px/s', 50, 1000, R),
          ],
        },
        {
          title: 'Sword and blocking',
          params: [
            eSword('rangeX', 'Attacks this close, sideways', 'px', 0, 400),
            eSword('rangeY', 'Attacks this close, up and down', 'px', 0, 400),
            eSword('telegraphMs', 'Red dot before a slash', 'ms', 0, 5000, { step: 10 }),
            eSword('activeMs', 'Duration of the slash', 'ms', 20, 1500, { step: 5 }),
            eSword('cooldownMs', 'Cooldown', 'ms', 0, 10000, { step: 50 }),
            eSword('damage', 'Damage', 'hearts', 0, 10),
            eReach('width', 'Reach: width', 'px', 10, 400),
            eReach('height', 'Reach: height', 'px', 10, 400),
            eBlock('cooldownMs', 'Time between blocks', 'ms', 0, 10000, { step: 50 }),
          ],
        },
        {
          title: 'Getting hit and touching',
          params: [
            enemy('contactDamage', 'Damage when you touch them', 'hearts', 0, 10),
            enemy('hurtMs', 'Stunned by a hit for', 'ms', 0, 3000, { step: 10 }),
            eKnock('x', 'Knocked back sideways', 'px/s', 0, 2000, { step: 10 }),
            eKnock('y', 'Knocked up', 'px/s', 0, 2000, { step: 10 }),
          ],
        },
      ],
    },
    {
      title: 'Touch controls',
      params: [
        touch('size', 'Size of the buttons and the stick', '×', 0.6, 2, { step: 0.05 }),
        touch('opacity', 'Opacity', '×', 0.1, 1, { step: 0.05 }),
        touch('stickRadius', 'Stick: thumb travel', 'px', 10, 100),
        touch('deadZone', 'Stick: part that does nothing', '×', 0, 0.9, { step: 0.05 }),
        touch('aimDeadZone', 'Aiming: shorter drags are taps', 'px', 2, 60),
        touch('aimDrag', 'Aiming: drag for the full distance', 'px', 30, 200, { step: 5 }),
        touch('hookAngle', 'Tapping the hook: preferred angle', '°', 0, 90, { step: 5 }),
      ],
    },
  ],
};

/** All params below a group. */
export function paramsIn(group: Group): Param[] {
  return [...(group.params ?? []), ...(group.groups ?? []).flatMap(paramsIn)];
}
