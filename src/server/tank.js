const DynamicEntity = require('./dynamicEntity');
const Bullet = require('./bullet');
const Constants = require('../shared/constants');
const Crown = require('./crown');
const TimedEffect = require('./timedEffect');

/**
 * Tank - Base class for all tank entities (players and bots)
 * Contains shared logic for movement, combat, health, and powerups
 */
class Tank extends DynamicEntity {
    constructor(id, username, x, y, tankStyle) {
        super(id, x, y, Math.PI / 2, Constants.PLAYER_SPEED);

        // Identity
        this.username = username;
        this.tankStyle = tankStyle; // 'Blue', 'Red', 'Green', 'Gray', 'USA' (as numbers)

        // Combat stats
        this.hp = Constants.PLAYER_MAX_HP;
        this.fireCooldown = 0;
        this.score = 0;
        this.kills = 0;

        // Physics
        this.radius = Constants.PLAYER_RADIUS;
        this.speed = Constants.PLAYER_SPEED; // Top forward speed (before powerups)
        this.vx = 0; // Velocity (px/s)
        this.vy = 0;

        // Driving input: throttle (+1 forward, -1 reverse) and turn (+1 clockwise, -1 counter-clockwise)
        this.throttle = 0;
        this.turn = 0;

        // Dash
        this.dashCooldown = 0;

        // Event counters, so clients can trigger effects (turret kick, dash burst)
        this.shots = 0;
        this.dashes = 0;

        // Turret/aiming
        this.turretDirection = Math.random() * 2 * Math.PI; // Turret direction (independent from tank body)

        // Firing configuration
        this.crownPowerup = null; // Powerups from crowns, at most one at a time
        this.fireCooldownSpeed = Constants.PLAYER_FIRE_COOLDOWN;
        this.bulletSpeed = Constants.BULLET_SPEED;
        this.lastHitByPlayer = null; // To restore player health on kill

        // Active effects (shield, speed boost, etc.)
        this.activeEffects = []; // Array of active timed effects

        // Obstacle bump tracking
        this.prevX = x; // Position before the latest movement step
        this.prevY = y;
        this.lastObstacleBumpAt = 0; // Timestamp (ms) of last damaging bump

        // Spawn protection
        this.addTimedEffect('shield', Constants.SPAWN_SHIELD_DURATION);
    }

    /**
   * Update tank state (movement, cooldowns, effects)
   */
    update(dt) {
        this.prevX = this.x;
        this.prevY = this.y;

        this.drive(dt);
        this.x += this.vx * dt;
        this.y += this.vy * dt;

        this.score += Constants.SCORE_PER_SECOND * dt;

        // Make sure the tank stays in bounds (and stops pushing against the edge)
        const clampedX = Math.max(0, Math.min(Constants.MAP_SIZE, this.x));
        const clampedY = Math.max(0, Math.min(Constants.MAP_SIZE, this.y));
        if (clampedX !== this.x) this.vx = 0;
        if (clampedY !== this.y) this.vy = 0;
        this.x = clampedX;
        this.y = clampedY;

        // Decrement fire cooldown
        if (this.fireCooldown > -0.015) {
            this.fireCooldown -= dt;
        }

        if (this.dashCooldown > 0) {
            this.dashCooldown = Math.max(0, this.dashCooldown - dt);
        }
    }

    /**
   * Top speed and acceleration, including the speed powerup
   */
    getSpeedMultiplier() {
        return this.hasActiveEffect('speed') ? Constants.POWERUP_CONFIGS.speed.speedMultiplier : 1;
    }

    /**
   * Split velocity into the hull's forward axis and its sideways axis
   * Direction convention: 0 = up, clockwise; forward = (sin, -cos), right = (cos, sin)
   */
    getLocalVelocity() {
        const hx = Math.sin(this.direction);
        const hy = -Math.cos(this.direction);
        return {
            forward: this.vx * hx + this.vy * hy,
            lateral: this.vx * -hy + this.vy * hx,
        };
    }

    setLocalVelocity(forward, lateral) {
        const hx = Math.sin(this.direction);
        const hy = -Math.cos(this.direction);
        this.vx = hx * forward - hy * lateral;
        this.vy = hy * forward + hx * lateral;
    }

    /**
   * Classic tank driving: rotate the hull, throttle along it, and let tread
   * grip bleed off sideways sliding (a little drift when turning at speed).
   */
    drive(dt) {
        const P = Constants.TANK_PHYSICS;
        const multiplier = this.getSpeedMultiplier();
        const topSpeed = this.speed * multiplier;
        const acceleration = P.ACCELERATION * multiplier;

        // Rotate the hull: nimble when slow, heavier at full speed
        const { forward: currentForward } = this.getLocalVelocity();
        const speedRatio = Math.min(1, Math.abs(currentForward) / topSpeed);
        const turnSpeed = P.TURN_SPEED + (P.TURN_SPEED_AT_TOP_SPEED - P.TURN_SPEED) * speedRatio;
        this.direction = Tank.normalizeAngle(this.direction + this.turn * turnSpeed * dt);

        // Re-read velocity relative to the new hull heading
        let { forward, lateral } = this.getLocalVelocity();

        if (this.throttle !== 0) {
            const cap = this.throttle > 0 ? topSpeed : topSpeed * P.REVERSE_SPEED_FRACTION;
            if (forward * this.throttle < 0) {
                // Throttling against current motion: brake hard
                forward += this.throttle * P.BRAKE_DECELERATION * dt;
            } else if (Math.abs(forward) <= cap) {
                forward = Tank.approach(forward, this.throttle * cap, acceleration * dt);
            } else {
                // Faster than top speed (after a dash): bleed back down
                forward = Tank.approach(forward, this.throttle * cap, P.OVERSPEED_DECELERATION * dt);
            }
        } else {
            const decel = Math.abs(forward) > topSpeed ? P.OVERSPEED_DECELERATION : P.FRICTION;
            forward = Tank.approach(forward, 0, decel * dt);
        }

        lateral *= Math.exp(-P.GRIP * dt);

        this.setLocalVelocity(forward, lateral);
    }

    /**
   * Set driving input (values are sanitized to -1, 0 or 1)
   */
    setDriveInput(throttle, turn) {
        this.throttle = Tank.toAxis(throttle);
        this.turn = Tank.toAxis(turn);
    }

    /**
   * Burst of speed along the hull (backwards if reversing). Returns true if it fired.
   */
    dash() {
        if (this.dashCooldown > 0) {
            return false;
        }
        const sign = this.throttle < 0 ? -1 : 1;
        const dashSpeed = Constants.DASH_SPEED * this.getSpeedMultiplier();
        const { forward, lateral } = this.getLocalVelocity();
        this.setLocalVelocity(sign * Math.max(sign * forward, dashSpeed), lateral);
        this.dashCooldown = Constants.DASH_COOLDOWN;
        this.dashes++;
        return true;
    }

    /**
   * Compute bullet direction and speed based on tank movement
   */
    computeDirAndSpeed(dir1, speed1, tankSpeedX, tankSpeedY) {
        const x1 = speed1 * Math.sin(dir1);
        const y1 = speed1 * Math.cos(dir1);
        const newSpeed = Math.sqrt((x1 + tankSpeedX) * (x1 + tankSpeedX) + (y1 + tankSpeedY) * (y1 + tankSpeedY));
        let newDir = Math.acos((y1 + tankSpeedY) / newSpeed);
        if ((x1 + tankSpeedX) < 0) {
            newDir = 2 * Math.PI - newDir;
        }
        return [newDir, newSpeed];
    }

    /**
   * Attempt to fire bullets (respects cooldown)
   * Returns bullet(s) or null
   */
    fire(fireToogle = false, successiveToogle = true) {
        if (this.fireCooldown > 0) {
            return null;
        }

        if (fireToogle && !successiveToogle) {
            return null;
        }

        this.fireCooldown += this.fireCooldownSpeed;

        // Bullets inherit the tank's velocity (computeDirAndSpeed uses y-up)
        const [newTurretDirection, newBulletSpeed] = this.computeDirAndSpeed(
            this.turretDirection,
            Constants.BULLET_SPEED,
            this.vx,
            -this.vy,
        );

        // Recoil: kick the tank back, away from where the turret points
        this.vx -= Constants.RECOIL_IMPULSE * Math.sin(this.turretDirection);
        this.vy += Constants.RECOIL_IMPULSE * Math.cos(this.turretDirection);
        this.shots++;

        // Crown powerup: Fire two bullets at once with spread
        if (this.crownPowerup) {
            const spread = Constants.CROWN_DOUBLE_SHOT_SPREAD / 2;

            // Left bullet (slightly counter-clockwise)
            const bullet1 = new Bullet(
                this.id,
                this.x,
                this.y,
                newTurretDirection - spread,
                newBulletSpeed,
                this.turretDirection - spread,
            );

            // Right bullet (slightly clockwise)
            const bullet2 = new Bullet(
                this.id,
                this.x,
                this.y,
                newTurretDirection + spread,
                newBulletSpeed,
                this.turretDirection + spread,
            );

            return [bullet1, bullet2];
        }

        // Normal: Fire one bullet
        return new Bullet(
            this.id,
            this.x,
            this.y,
            newTurretDirection,
            newBulletSpeed,
            this.turretDirection,
        );
    }

    /**
   * Take damage from a bullet
   */
    takeBulletDamage(bullet) {
    // Shield absorbs all damage
        if (this.hasActiveEffect('shield')) {
            return; // No damage taken
        }

        // Normal damage
        this.hp -= Constants.BULLET_DAMAGE;
        this.lastHitByPlayer = bullet.parentID;
    }

    /**
   * Hit an obstacle: slide along its surface instead of stopping dead.
   * normal is the obstacle's outward unit normal at the contact point.
   * Only hard rams (fast, head-on) deal damage (rate-limited, absorbed by shield).
   */
    bumpObstacle(normal, now = Date.now()) {
        const [nx, ny] = normal;

        // Undo the move that caused the overlap, then redo only the part along the wall
        const dx = this.x - this.prevX;
        const dy = this.y - this.prevY;
        const into = dx * nx + dy * ny;
        this.x = this.prevX;
        this.y = this.prevY;
        if (into < 0) {
            this.x = Math.max(0, Math.min(Constants.MAP_SIZE, this.x + dx - into * nx));
            this.y = Math.max(0, Math.min(Constants.MAP_SIZE, this.y + dy - into * ny));
        }

        // Cancel velocity into the wall, with a small bounce
        const impactSpeed = -(this.vx * nx + this.vy * ny);
        if (impactSpeed <= 0) {
            return;
        }
        this.vx += (1 + Constants.OBSTACLE_BOUNCE) * impactSpeed * nx;
        this.vy += (1 + Constants.OBSTACLE_BOUNCE) * impactSpeed * ny;
        this.onObstacleBump(normal);

        if (impactSpeed < Constants.OBSTACLE_RAM_SPEED) {
            return;
        }
        if (now - this.lastObstacleBumpAt < Constants.OBSTACLE_BUMP_COOLDOWN * 1000) {
            return;
        }
        this.lastObstacleBumpAt = now;

        if (this.hasActiveEffect('shield')) {
            return;
        }

        this.hp -= Constants.OBSTACLE_BUMP_DAMAGE;
        if (this.hp <= 0) {
            this.lastHitByPlayer = null; // Killed by the environment, not a player
        }
    }

    /**
   * Hook for subclasses (e.g. bots) to react to an obstacle bump
   */
    // eslint-disable-next-line no-unused-vars
    onObstacleBump(normal) {}

    /**
   * Called when this tank deals damage to another tank
   */
    onDealtDamage() {
        this.score += Constants.SCORE_BULLET_HIT;
    }

    /**
   * Check if tank is dead
   */
    isDead() {
        return this.hp <= 0;
    }

    /**
   * Kill the tank instantly
   */
    kill() {
        this.hp = 0;
    }

    /**
   * Set turret direction (where tank is aiming)
   */
    setTurretDirection(dir) {
        this.turretDirection = dir;
    }

    /**
   * Add crown powerup (rapid fire)
   */
    addCrownPowerup(crown) {
        this.crownPowerup = crown.id;
        this.fireCooldownSpeed = Constants.RAPID_FIRE_COOLDOWN;
        this.bulletSpeed = Constants.RAPID_FIRE_BULLET_SPEED;
    }

    /**
   * Drop crown powerup on death
   */
    dropCrownPowerup() {
        if (this.crownPowerup) {
            return new Crown(this.crownPowerup, this.x, this.y);
        }
        return null;
    }

    /**
   * Heal the tank
   */
    heal(amount) {
        const previousHp = this.hp;
        this.hp = Math.min(this.hp + amount, Constants.PLAYER_MAX_HP);
        const actualHealed = this.hp - previousHp;
        return actualHealed; // Return actual amount healed for feedback
    }

    /**
   * Check if tank can collect health pack
   */
    canCollectHealthPack() {
        return this.hp < Constants.PLAYER_MAX_HP;
    }

    /**
   * Add a timed effect (shield, speed boost, etc.)
   */
    addTimedEffect(type, duration) {
        const effect = new TimedEffect(type, duration, Date.now());
        this.activeEffects.push(effect);
        return effect;
    }

    /**
   * Update timed effects (remove expired ones)
   */
    updateTimedEffects(currentTime) {
    // Remove expired effects
        this.activeEffects = this.activeEffects.filter(
            effect => effect.isActive(currentTime),
        );
    }

    /**
   * Check if tank has an active effect
   */
    hasActiveEffect(type) {
        const now = Date.now();
        return this.activeEffects.some(
            effect => effect.type === type && effect.isActive(now),
        );
    }

    /**
   * Get an active effect by type
   */
    getActiveEffect(type) {
        const now = Date.now();
        return this.activeEffects.find(
            effect => effect.type === type && effect.isActive(now),
        );
    }

    /**
   * Serialize tank state for network updates
   */
    serializeForUpdate() {
        return {
            ...super.serializeForUpdate(),
            direction: this.direction,
            turretDirection: this.turretDirection,
            username: this.username,
            hp: this.hp,
            tankStyle: this.tankStyle,
            activeEffects: this.activeEffects.map(e => e.serialize()),
            crownPowerup: this.crownPowerup,
            kills: this.kills,
            shots: this.shots,
            dashes: this.dashes,
            dashCooldown: this.dashCooldown,
            vx: this.vx, // used by the client camera's speed-based look-ahead
            vy: this.vy,
        };
    }

    /**
   * Serialize for map updates
   */
    serializeForMapUpdate() {
        return {
            x: this.x,
            y: this.y,
            crown: !!this.crownPowerup,
        };
    }

    /** Move value toward target by at most maxDelta */
    static approach(value, target, maxDelta) {
        if (value < target) return Math.min(value + maxDelta, target);
        return Math.max(value - maxDelta, target);
    }

    /** Wrap an angle into [0, 2π) */
    static normalizeAngle(angle) {
        const twoPi = 2 * Math.PI;
        return ((angle % twoPi) + twoPi) % twoPi;
    }

    /** Sanitize a client-provided axis value to -1, 0 or 1 */
    static toAxis(value) {
        const n = Number(value);
        if (!Number.isFinite(n) || n === 0) return 0;
        return n > 0 ? 1 : -1;
    }
}

module.exports = Tank;
