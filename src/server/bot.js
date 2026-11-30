const Tank = require('./tank');
const Constants = require('../shared/constants');
const isSeparable = require('./utils/sat');

/**
 * Static state for tracking used bot names
 */
const usedNames = new Set();

/**
 * Cache for SAT collision detection (avoids recomputing normals)
 */
const collisionCache = {};

/**
 * Bot - AI-controlled tank
 * Extends Tank with autonomous behavior
 */
class Bot extends Tank {
    constructor(id, x, y) {
        const username = Bot.selectRandomName();
        const tankStyle = Bot.selectRandomTankStyle();
        super(id, username, x, y, tankStyle);

        // AI state
        this.currentDirection = Math.random() * 2 * Math.PI; // Random initial direction
        this.direction = this.currentDirection;
        this.directionChangeCounter = 0;
        this.lastX = x;
        this.lastY = y;
    }

    /**
   * Main AI update - called every frame
   * Controls movement and attack behavior
   */
    updateAI(allTanks, obstacles, mapSize) {
    // === MOVEMENT AI ===
        this.updateMovement(obstacles, mapSize);

        // === ATTACK AI ===
        this.updateAttack(allTanks);
    }

    /**
   * Movement AI - navigate around obstacles and boundaries
   */
    updateMovement(obstacles, mapSize) {
        const { DIRECTION_CHANGE_CHANCE, OBSTACLE_LOOKAHEAD, BOUNDARY_MARGIN } = Constants.BOT_CONFIG;

        // Increment counter for periodic direction changes
        this.directionChangeCounter++;

        // Random direction change (2% per frame = ~once per second at 60fps)
        if (Math.random() < DIRECTION_CHANGE_CHANCE) {
            this.currentDirection += Math.PI / 2 * (Math.random() < 0.5 ? -1 : 1); // Turn left or right 90 degrees
        }

        // Check for obstacles ahead
        const obstacleAhead = this.checkObstacleAhead(obstacles, OBSTACLE_LOOKAHEAD);
        if (obstacleAhead) {
            // Turn away from obstacle (add 90-180 degrees)
            this.currentDirection += Math.PI / 2 + (Math.random() < 0.5 ? 0 : 1) * Math.PI / 2;
        }

        // Check map boundaries
        const nearBoundary = this.checkMapBoundary(mapSize, BOUNDARY_MARGIN);
        if (nearBoundary) {
            // Turn toward center
            const centerX = mapSize / 2;
            const centerY = mapSize / 2;
            // Same direction convention as tank movement (0 = up, clockwise)
            this.currentDirection = Math.atan2(centerX - this.x, this.y - centerY);
        }

        // Steer the hull toward the AI heading using the same controls players have
        this.steerToward(this.currentDirection);

        // Set turret to face movement direction
        this.setTurretDirection(this.currentDirection);
    }

    /**
   * Attack AI - find and shoot at nearest tank
   */
    updateAttack(allTanks) {
        const { ATTACK_RADIUS, AIM_INACCURACY } = Constants.BOT_CONFIG;

        // Find nearest living tank (exclude self)
        const target = this.findNearestTank(allTanks);

        if (!target) return;

        // Calculate distance
        const dx = target.x - this.x;
        const dy = target.y - this.y;
        const distance = Math.sqrt(dx * dx + dy * dy);

        // If within attack radius, aim and shoot
        if (distance <= ATTACK_RADIUS) {
            // Calculate angle to target
            let angleToTarget = Math.atan2(dy, dx) + Math.PI / 2;

            // Add inaccuracy for human-like aim
            const inaccuracy = (Math.random() - 0.5) * 2 * AIM_INACCURACY;
            angleToTarget += inaccuracy;

            // Aim at target
            this.setTurretDirection(angleToTarget);
        }
    }

    /**
   * Bot update - combines Tank update with AI updates
   */
    update(dt) {
    // Store old position
        this.lastX = this.x;
        this.lastY = this.y;

        // Update tank physics
        super.update(dt);

        // Bot always tries to fire (respects cooldown in Tank.fire())
        return this.fire();
    }

    /**
   * Turn toward a target heading; ease off the throttle for sharp turns
   */
    steerToward(targetDirection) {
        const diff = Bot.angleDifference(targetDirection, this.direction);
        let turn = 0;
        if (Math.abs(diff) > 0.05) {
            turn = diff > 0 ? 1 : -1;
        }
        const throttle = Math.abs(diff) > Math.PI * 0.6 ? 0 : 1;
        this.setDriveInput(throttle, turn);
    }

    /**
   * After hitting an obstacle, head away from it (with some randomness)
   */
    onObstacleBump(normal) {
        const awayFromWall = Math.atan2(normal[0], -normal[1]);
        this.currentDirection = awayFromWall + (Math.random() - 0.5) * Math.PI / 2;
    }

    /**
   * Signed smallest angle from b to a, in (-π, π]
   */
    static angleDifference(a, b) {
        let diff = (a - b) % (2 * Math.PI);
        if (diff > Math.PI) diff -= 2 * Math.PI;
        if (diff <= -Math.PI) diff += 2 * Math.PI;
        return diff;
    }

    /**
   * Find nearest living tank
   */
    findNearestTank(allTanks) {
        let nearest = null;
        let minDistance = Infinity;

        Object.values(allTanks).forEach((tank) => {
            // Skip self and dead tanks
            if (tank.id === this.id || tank.isDead()) return;

            const dx = tank.x - this.x;
            const dy = tank.y - this.y;
            const distance = Math.sqrt(dx * dx + dy * dy);

            if (distance < minDistance) {
                minDistance = distance;
                nearest = tank;
            }
        });

        return nearest;
    }

    /**
   * Check if there's an obstacle ahead
   */
    checkObstacleAhead(obstacles, lookAheadDistance) {
    // Project position forward
    // Direction convention matches DynamicEntity: 0 = up, x += sin, y -= cos
        const futureX = this.x + Math.sin(this.currentDirection) * lookAheadDistance;
        const futureY = this.y - Math.cos(this.currentDirection) * lookAheadDistance;

        // Check if future position collides with any obstacle
        // isSeparable returns true if NOT colliding, false if colliding
        for (const obstacle of obstacles) {
            const notColliding = isSeparable(
                obstacle.id,
                obstacle.vertices,
                [futureX, futureY],
                this.radius,
                collisionCache,
            );

            if (!notColliding) return true; // Found a collision
        }

        return false;
    }

    /**
   * Check if near map boundary
   */
    checkMapBoundary(mapSize, margin) {
    // Check if near any edge
        return (
            this.x < margin
      || this.x > mapSize - margin
      || this.y < margin
      || this.y > mapSize - margin
        );
    }

    // ===== STATIC METHODS FOR NAME MANAGEMENT =====

    /**
   * Select a random unused name from the bot names list
   */
    static selectRandomName() {
        const { NAMES } = Constants.BOT_CONFIG;
        const availableNames = NAMES.filter(name => !usedNames.has(name));

        // If all names used, clear set (allows reuse)
        if (availableNames.length === 0) {
            usedNames.clear();
            return NAMES[Math.floor(Math.random() * NAMES.length)];
        }

        const name = availableNames[Math.floor(Math.random() * availableNames.length)];
        usedNames.add(name);
        return name;
    }

    /**
   * Select a random tank style
   */
    static selectRandomTankStyle() {
        const styles = [
            Constants.TANK.BLUE,
            Constants.TANK.RED,
            Constants.TANK.GREEN,
            Constants.TANK.GRAY,
            Constants.TANK.USA,
            Constants.TANK.PUMPKIN,
            Constants.TANK.PIZZA,
            Constants.TANK.COW,
        ];
        return styles[Math.floor(Math.random() * styles.length)];
    }

    /**
   * Release a username when bot dies (allows reuse)
   */
    static releaseUsername(username) {
        usedNames.delete(username);
    }
}

module.exports = Bot;
