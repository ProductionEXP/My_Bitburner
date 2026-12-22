/**
 * Infiltration helper: works out each minigame for you and shows the exact keys to press.
 *
 * Bitburner v3 puts you in hospital the moment a script presses a key during an infiltration, so
 * the script this file used to hold (github.com/tomdunning/bitburner-solutions) now ends every run.
 * This version only reads the screen. You press the keys.
 *
 * Run it, then start any infiltration. Kill the script to turn it off.
 */

// Reaching the page through eval avoids the 25 GB that naming it directly would cost.
const doc = eval("document");

const PANEL_ID = "infiltration-helper";
const REFRESH_MS = 20;

const CLOSING = { "(": ")", "[": "]", "{": "}", "<": ">" };
const ARROW_KEYS = { "↑": "W", "↓": "S", "←": "A", "→": "D" };
const NICE_WORDS = new Set([
    "affectionate", "agreeable", "bright", "charming", "creative", "determined", "energetic", "friendly",
    "funny", "generous", "polite", "likable", "diplomatic", "helpful", "giving", "kind", "hardworking",
    "patient", "dynamic", "loyal", "straightforward",
]);

/** The minefield is only shown for two seconds, so it has to be remembered between refreshes. */
const minefield = { mines: [], marked: new Set(), cursor: 0 };

/** @param {NS} ns */
export async function main(ns) {
    doc.getElementById(PANEL_ID)?.remove();
    const panel = doc.createElement("div");
    panel.id = PANEL_ID;
    panel.style.cssText = "position:fixed; left:50%; bottom:32px; transform:translateX(-50%); z-index:9999;"
        + "padding:12px 28px; border:2px solid #0f0; background:#000; color:#0f0; pointer-events:none;"
        + "font:bold 40px monospace; text-align:center; white-space:pre; display:none;";
    doc.body.append(panel);

    // This only listens. The cursor hides the flag on its own cell, so this is how the helper knows
    // that the mine under it has just been marked.
    const onKeyDown = (event) => {
        if (event.key === " ") minefield.marked.add(minefield.cursor);
    };
    doc.addEventListener("keydown", onKeyDown);
    ns.atExit(() => {
        doc.removeEventListener("keydown", onKeyDown);
        panel.remove();
    });

    ns.tprint("Infiltration helper is on. Start an infiltration and press the keys it shows. Kill this script to stop it.");
    while (true) {
        const hint = getHint();
        if (panel.textContent !== hint) panel.textContent = hint;
        panel.style.display = hint ? "block" : "none";
        await ns.asleep(REFRESH_MS);
    }
}

/** The keys to press right now, or "" when no minigame is on screen. */
function getHint() {
    // The minigame is always the last box on the infiltration page.
    const game = [...doc.querySelectorAll(".MuiContainer-root > .MuiPaper-root")].at(-1);
    const title = game?.querySelector("h4, h5")?.textContent.toLowerCase() ?? "";

    if (title.startsWith("type it")) return solveTyping(game);
    if (title.startsWith("close the brackets")) return solveBrackets(game);
    if (title.startsWith("say something nice")) return solveBribe(game);
    if (title.startsWith("enter the code")) return solveCode(game);
    if (title.startsWith("match the symbols")) return solveSymbols(game);
    if (title.startsWith("remember all the mines")) return rememberMines(game);
    if (title.startsWith("mark all the mines")) return solveMines(game);
    if (title.startsWith("attack after the sentinel")) return solveSentinel(game);
    if (title.startsWith("cut the wires")) return solveWires(game);
    return "";
}

/** The phrase is only mirrored on screen, so its text can be typed exactly as it is stored. */
function solveTyping(game) {
    const [answer, typed] = [...game.querySelectorAll("p")].map((line) => line.textContent);
    // The last character of the typed line is the blinking cursor.
    return answer.slice(typed.length - 1).replaceAll(" ", "␣");
}

function solveBrackets(game) {
    const open = [];
    for (const character of game.querySelector("p").textContent) {
        if (CLOSING[character]) open.push(CLOSING[character]);
        else if (character === open.at(-1)) open.pop();
    }
    return open.reverse().join(" ");
}

function solveBribe(game) {
    const word = game.querySelectorAll("h5")[1].textContent;
    return NICE_WORDS.has(word) ? "SPACE" : "W  (next word)";
}

function solveCode(game) {
    const arrows = [...game.querySelectorAll("span")];
    // Every arrow except the current one is faded. Later ones are hidden unless you have an augmentation.
    const current = arrows.findIndex((arrow) => arrow.style.opacity === "");
    return arrows.slice(current).map((arrow) => ARROW_KEYS[arrow.textContent] ?? "?").join(" ");
}

function solveSymbols(game) {
    const cells = [...game.querySelectorAll("p")];
    const targets = [...game.querySelectorAll("h5 span")];
    const width = countColumns(cells[0].parentElement);
    const cursor = cells.findIndex((cell) => isSelected(cell));
    // The current target is written in the same colour as the border of the selected cell.
    const highlight = getComputedStyle(cells[cursor]).borderTopColor;
    const current = targets.filter((item) => getComputedStyle(item).color === highlight);
    if (current.length !== 1) return "Your theme uses one colour for\nboth primary and infolight";
    const target = current[0].textContent.trim();
    const goals = cells.flatMap((cell, index) => (cell.textContent === target ? [index] : []));
    return `${target}:  ${describeRoute(cursor, goals, width, cells.length / width)}`;
}

function rememberMines(game) {
    const cells = [...game.querySelectorAll("p")];
    minefield.mines = cells.flatMap((cell, index) => (cell.querySelector("svg") ? [index] : []));
    minefield.marked.clear();
    minefield.cursor = 0;
    return "Memorised. Wait...";
}

function solveMines(game) {
    const cells = [...game.querySelectorAll("p")];
    const width = countColumns(cells[0].parentElement);
    minefield.cursor = cells.findIndex((cell) => cell.querySelector('[data-testid="CloseIcon"]'));
    cells.forEach((cell, index) => {
        if (cell.querySelector('[data-testid="FlagIcon"]')) minefield.marked.add(index);
    });
    const left = minefield.mines.filter((mine) => !minefield.marked.has(mine));
    return `${describeRoute(minefield.cursor, left, width, cells.length / width)}\n${left.length} to go`;
}

function solveSentinel(game) {
    return game.textContent.includes("Distracted!") ? "SPACE  NOW!" : "WAIT";
}

function solveWires(game) {
    const cells = [...game.querySelectorAll("p")];
    const first = cells.findIndex((cell) => cell.textContent === "1");
    const rules = cells.slice(0, first);
    const wires = countColumns(cells[first].parentElement);
    const wireCells = cells.slice(first + wires);

    const toCut = new Set();
    for (const rule of rules) {
        const color = rule.querySelector("span")?.style.color;
        if (color) {
            // A wire can have two colours, one on every other row.
            wireCells.forEach((cell, index) => {
                if (cell.style.color === color) toCut.add((index % wires) + 1);
            });
        } else {
            toCut.add(Number(rule.textContent.match(/\d+/)[0]));
        }
    }
    // Wires that are already cut have a gap in the fourth row.
    return [...toCut].filter((wire) => wireCells[3 * wires + wire - 1].textContent !== "").sort().join(" ");
}

/** How many columns a CSS grid has. */
function countColumns(grid) {
    return getComputedStyle(grid).gridTemplateColumns.split(" ").length;
}

/** The selected symbol is the only cell with a visible, solid border. */
function isSelected(cell) {
    const style = getComputedStyle(cell);
    return style.borderTopStyle === "solid" && !["transparent", "rgba(0, 0, 0, 0)"].includes(style.borderTopColor);
}

/** The keys that move the cursor to the nearest goal. Both grids wrap around at the edges. */
function describeRoute(from, goals, width, height) {
    const routes = goals.map((goal) => {
        const right = ((goal % width) - (from % width) + width) % width;
        const down = (Math.floor(goal / width) - Math.floor(from / width) + height) % height;
        const across = right <= width / 2 ? "D".repeat(right) : "A".repeat(width - right);
        const along = down <= height / 2 ? "S".repeat(down) : "W".repeat(height - down);
        return across + along;
    });
    const shortest = routes.sort((a, b) => a.length - b.length)[0];
    return shortest === undefined ? "" : [...shortest, "SPACE"].join(" ");
}
