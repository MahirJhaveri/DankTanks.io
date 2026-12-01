/**
Deals with rendering the the navigation map at the bottom right corner of each player
*/
import { getCameraAngle } from './camera';

const Constants = require('../../shared/constants');

const { MAP_SIZE, NAV_MAP_SIZE, OBSTACLES } = Constants;

const Theme = require('../../shared/theme');

const { getCurrentTheme } = Theme;

const canvas = document.getElementById('map-canvas');
const context = canvas.getContext('2d');

// Make the map canvas fullscreen
canvas.width = window.innerWidth;
canvas.height = window.innerHeight;

let navMap = null;

const originX = canvas.width - NAV_MAP_SIZE - 30;
const originY = canvas.height - NAV_MAP_SIZE - 30;

function drawPlayerOnMap(x, y) {
    context.beginPath();
    context.arc(x, y - 2, 2, 0, 2 * Math.PI, false);
    context.fill();
}

// You: an arrow pointing the way your screen faces (the map stays north-up
// while the main view rotates with the tank)
function drawSelfOnMap(x, y) {
    context.save();
    context.translate(x, y - 2);
    context.rotate(getCameraAngle());
    context.fillStyle = '#FFFF00';
    context.strokeStyle = 'black';
    context.lineWidth = 1;
    context.beginPath();
    context.moveTo(0, -6);
    context.lineTo(4, 4);
    context.lineTo(0, 2);
    context.lineTo(-4, 4);
    context.closePath();
    context.fill();
    context.stroke();
    context.restore();
}

const CROWN_COLOR = '#FFD700';

function toMapX(x) {
    return originX + (x * NAV_MAP_SIZE * 1.0 / MAP_SIZE);
}

function toMapY(y) {
    return originY + (y * NAV_MAP_SIZE * 1.0 / MAP_SIZE);
}

// Crown marker: pulsing gold ring around a gold dot, visible to everyone
function drawCrownOnMap(x, y) {
    const pulse = 0.5 + 0.5 * Math.sin(Date.now() / 150);
    context.save();
    context.fillStyle = CROWN_COLOR;
    context.beginPath();
    context.arc(x, y - 2, 3, 0, 2 * Math.PI, false);
    context.fill();
    context.strokeStyle = `rgba(255, 215, 0, ${0.4 + 0.6 * pulse})`;
    context.lineWidth = 1.5;
    context.beginPath();
    context.arc(x, y - 2, 5 + 2 * pulse, 0, 2 * Math.PI, false);
    context.stroke();
    context.restore();
}

function renderPolygon(vertices) {
    context.beginPath();
    context.moveTo(originX + (vertices[0][0] * NAV_MAP_SIZE * 1.0 / MAP_SIZE), originY + (vertices[0][1] * NAV_MAP_SIZE * 1.0 / MAP_SIZE));
    let i = 1;
    while (i < vertices.length) {
        context.lineTo(originX + (vertices[i][0] * NAV_MAP_SIZE * 1.0 / MAP_SIZE), originY + (vertices[i][1] * NAV_MAP_SIZE * 1.0 / MAP_SIZE));
        i++;
    }
    // context.stroke();
    context.fill();
}

function drawObstaclesOnMap() {
    const theme = getCurrentTheme();
    context.save();
    context.fillStyle = theme.minimap.obstacleColor;
    OBSTACLES.forEach(renderPolygon);
    context.restore();
}

function renderMap() {
    const theme = getCurrentTheme();
    context.clearRect(0, 0, canvas.width, canvas.height);

    // Border
    context.strokeStyle = theme.minimap.borderColor;
    context.lineWidth = theme.minimap.borderWidth;
    context.strokeRect(originX, originY, NAV_MAP_SIZE, NAV_MAP_SIZE);

    // Background checkerboard pattern
    context.fillStyle = theme.minimap.background[0];
    context.fillRect(originX, originY, NAV_MAP_SIZE, NAV_MAP_SIZE);
    context.fillStyle = theme.minimap.background[1];
    context.fillRect(originX, originY, NAV_MAP_SIZE / 2, NAV_MAP_SIZE / 2);
    context.fillRect(originX + NAV_MAP_SIZE / 2, originY + NAV_MAP_SIZE / 2, NAV_MAP_SIZE / 2, NAV_MAP_SIZE / 2);

    drawObstaclesOnMap();

    if (navMap) {
        context.lineWidth = 0.1;
        context.fillStyle = '#FF0000';
        navMap.players.forEach((player) => {
            if (!player.crown) {
                drawPlayerOnMap(toMapX(player.x), toMapY(player.y));
            }
        });

        // Crowns on the ground and crown holders (visible to everyone)
        (navMap.crowns || []).forEach((crown) => {
            drawCrownOnMap(toMapX(crown.x), toMapY(crown.y));
        });
        navMap.players.forEach((player) => {
            if (player.crown) {
                drawCrownOnMap(toMapX(player.x), toMapY(player.y));
            }
        });

        // Draw yourself last so you're always visible (even inside a crown marker)
        drawSelfOnMap(toMapX(navMap.curr.x), toMapY(navMap.curr.y));
    }
}

let interval = null;

export function processMapUpdate(update) {
    navMap = update;
}

export function startRenderingMap() {
    // Redraw often so the heading arrow turns smoothly (positions still update at 5fps)
    interval = setInterval(renderMap, 1000 / 30);
}

export function stopRenderingMap() {
    if (interval) clearInterval(interval);
    context.clearRect(0, 0, canvas.width, canvas.height);
}
