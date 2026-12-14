const Constants = require('../shared/constants');
const isSeparable = require('./utils/sat');

/* NOTES:
 * First, design the obstacles class
 * Obstacles are treated as game entities, just like tank and bullets
 * Add obstacles to the list of params of the functions
 * check for collision of obstacles with tanks
 * check for collision of obstacles with bullets
 */

/* Caching to avoid recomputing normals for obstacles over and over */
const cache = {};

/* Cached obstacle centers (average of vertices), used to push tanks out */
const centers = {};

function overlapsObstacle(obstacle, tank) {
    return !isSeparable(obstacle.id, obstacle.vertices,
        tank.getCoordinates(), Constants.PLAYER_RADIUS, cache);
}

function getCenter(obstacle) {
    if (!centers[obstacle.id]) {
        const n = obstacle.vertices.length;
        centers[obstacle.id] = [
            obstacle.vertices.reduce((sum, v) => sum + v[0], 0) / n,
            obstacle.vertices.reduce((sum, v) => sum + v[1], 0) / n,
        ];
    }
    return centers[obstacle.id];
}

/*
 * Outward unit normal of the obstacle edge closest to (x, y).
 * Used to slide tanks along the wall they hit.
 * Vertex lists are closed (last vertex repeats the first).
 */
function getObstacleNormal(obstacle, x, y) {
    const { vertices } = obstacle;
    const [cx, cy] = getCenter(obstacle);
    let best = null;
    let bestDistSq = Infinity;

    for (let i = 0; i < vertices.length - 1; i++) {
        const [ax, ay] = vertices[i];
        const [bx, by] = vertices[i + 1];
        const ex = bx - ax;
        const ey = by - ay;
        const lenSq = ex * ex + ey * ey;
        if (lenSq > 0) {
            // Closest point on the edge segment to (x, y)
            const t = Math.max(0, Math.min(1, ((x - ax) * ex + (y - ay) * ey) / lenSq));
            const px = ax + t * ex - x;
            const py = ay + t * ey - y;
            const distSq = px * px + py * py;
            if (distSq < bestDistSq) {
                bestDistSq = distSq;
                const len = Math.sqrt(lenSq);
                let nx = ey / len;
                let ny = -ex / len;
                // Flip so the normal points away from the obstacle's center
                if (nx * ((ax + bx) / 2 - cx) + ny * ((ay + by) / 2 - cy) < 0) {
                    nx = -nx;
                    ny = -ny;
                }
                best = [nx, ny];
            }
        }
    }
    return best || [0, -1];
}

/*
 * Safety net after a bump: if the tank is still overlapping the obstacle
 * (e.g. it was already inside it), push it out along the wall normal until clear.
 */
function pushOutOfObstacle(tank, obstacle, normal) {
    const STEP = 4;
    for (let i = 0; i < 400 && overlapsObstacle(obstacle, tank); i++) {
        tank.x = Math.max(0, Math.min(Constants.MAP_SIZE, tank.x + normal[0] * STEP));
        tank.y = Math.max(0, Math.min(Constants.MAP_SIZE, tank.y + normal[1] * STEP));
    }
}

function applyCollisions(tanks, bullets, obstacles, crowns, powerups) {
    const bulletsHit = []; /* bullets that hit another tank */
    const crownsCaptured = []; /* crowns captured by someone */
    const powerupsCollected = []; /* powerups collected by tanks */
    const bulletsToRemove = {};

    /* Bullet-Obstacle Collisions
    * simply, remove the destroyed bullet from bullets, since we dont need to
    * update parent score, in this case.
    */
    for (let i = 0; i < bullets.length; i++) {
        const bullet = bullets[i];
        for (let l = 0; l < obstacles.length; l++) {
            const obstacle = obstacles[l];
            if (!isSeparable(obstacle.id, obstacle.vertices,
                bullet.getCoordinates(), Constants.BULLET_RADIUS, cache)) {
                bulletsToRemove[bullet.id] = true;
            }
        }
    }

    /* Tank Collision */
    for (let i = 0; i < tanks.length; i++) {
        const tank = tanks[i];

        /* Tank-Obstacle Collision: slide along the wall, damage on hard rams (see Tank.bumpObstacle) */
        for (let l = 0; l < obstacles.length; l++) {
            const obstacle = obstacles[l];
            if (overlapsObstacle(obstacle, tank)) {
                const normal = getObstacleNormal(obstacle, tank.prevX, tank.prevY);
                tank.bumpObstacle(normal);
                pushOutOfObstacle(tank, obstacle, normal);
                break;
            }
        }

        // Skip remaining collision checks for tanks destroyed by an obstacle bump
        if (tank.hp <= 0) continue;

        /* Tank-Bullet Collision */
        for (let j = 0; j < bullets.length; j++) {
            const bullet = bullets[j];
            if (bullet.parentID !== tank.id
                && bullet.distanceTo(tank) <= (Constants.BULLET_RADIUS + Constants.PLAYER_RADIUS)) {
                bulletsHit.push(bullet);
                bulletsToRemove[bullet.id] = true;
                tank.takeBulletDamage(bullet);
                break;
            }
        }

        /* Tank-Crown Collision */
        for (let k = 0; k < crowns.length; k++) {
            const crown = crowns[k];
            // Update this to use maps and have a faster check (will not matter now as there is just one crown)
            if (!crownsCaptured.find(c => c.crown === crown)
                && tank.distanceTo(crown) <= (Constants.CROWN_RADIUS + Constants.PLAYER_RADIUS)) {
                tank.addCrownPowerup(crown);
                crownsCaptured.push({
                    crown,
                    tankId: tank.id,
                });
                break;
            }
        }

        /* Tank-Powerup Collision (unified for all powerup types) */
        for (let m = 0; m < powerups.length; m++) {
            const powerup = powerups[m];

            // Skip if already collected this frame
            if (powerupsCollected.find(p => p.powerup.id === powerup.id)) {
                continue;
            }

            // Check collection conditions
            if (powerup.canCollect(tank)
                && tank.distanceTo(powerup) <= (powerup.getRadius() + Constants.PLAYER_RADIUS)) {
                // Apply powerup effect
                const result = powerup.apply(tank);

                powerupsCollected.push({
                    powerup,
                    playerId: tank.id,
                    result,
                });
                break; // One powerup per tank per frame
            }
        }
    }

    return {
        updatedBullets: bullets.filter(b => !bulletsToRemove[b.id]),
        bulletsHit,
        crownsCaptured,
        powerupsCollected,
    };
}

module.exports = applyCollisions;
