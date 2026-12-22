/**
 * Shared helpers for the V5 scripts (Bitburner v3+).
 *
 * Import them with a relative path so they work both in the game and in an external editor:
 *   import { getAllServers } from "../Function-Library/Functions.js";
 *
 * A script only pays RAM for the helpers it imports, so keep every ns call inside a function.
 */

/** Text colours for ns.print and ns.tprint. */
export const colors = {
    green: "\u001b[38;5;46m",
    orange: "\u001b[38;5;208m",
    yellow: "\u001b[38;5;226m",
    purple: "\u001b[38;5;57m",
    blue: "\u001b[38;5;12m",
    darkBlue: "\u001b[38;5;27m",
    red: "\u001b[38;5;160m",
    brightRed: "\u001b[38;5;9m",
};

const PORT_PROGRAMS = ["BruteSSH.exe", "FTPCrack.exe", "relaySMTP.exe", "HTTPWorm.exe", "SQLInject.exe"];

// ---------------------------------------------------------------------------------------------
// Text
// ---------------------------------------------------------------------------------------------

/**
 * Draws a bar such as [||||------].
 * @param {number} progress 0 to 1. Anything outside that range is clamped.
 * @param {number} length Characters between the brackets.
 */
export function progressBar(progress, length) {
    const filled = Math.floor(length * Math.min(1, Math.max(0, progress || 0)));
    return `[${"|".repeat(filled)}${"-".repeat(length - filled)}]`;
}

// ---------------------------------------------------------------------------------------------
// Network
// ---------------------------------------------------------------------------------------------

/**
 * Every server on the network, "home" first. Darknet servers are not included.
 * @param {NS} ns
 * @returns {string[]}
 */
export function getAllServers(ns) {
    const servers = new Set(["home"]);
    // A Set keeps handing out items that are added while it is being looped over.
    for (const server of servers) {
        for (const neighbour of ns.scan(server)) servers.add(neighbour);
    }
    return [...servers];
}

/**
 * The servers to pass through to get from one server to another, both ends included.
 * @param {NS} ns
 * @param {string} target
 * @param {string} [start]
 * @returns {string[]} Empty if there is no route.
 */
export function findPath(ns, target, start = "home") {
    const cameFrom = new Map([[start, ""]]);
    for (const server of cameFrom.keys()) {
        if (server === target) break;
        for (const neighbour of ns.scan(server)) {
            if (!cameFrom.has(neighbour)) cameFrom.set(neighbour, server);
        }
    }
    if (!cameFrom.has(target)) return [];

    const path = [];
    for (let server = target; server !== ""; server = cameFrom.get(server)) path.unshift(server);
    return path;
}

// ---------------------------------------------------------------------------------------------
// Hacking
// ---------------------------------------------------------------------------------------------

/**
 * How many of the five port-opening programs you own.
 * @param {NS} ns
 */
export function countPortPrograms(ns) {
    return PORT_PROGRAMS.filter((program) => ns.fileExists(program, "home")).length;
}

/**
 * Opens every port it can, then nukes. The game skips programs you do not own.
 * @param {NS} ns
 * @param {string} server
 * @returns {boolean} True if you have root access afterwards.
 */
export function gainRoot(ns, server) {
    if (ns.hasRootAccess(server)) return true;
    ns.brutessh(server);
    ns.ftpcrack(server);
    ns.relaysmtp(server);
    ns.httpworm(server);
    ns.sqlinject(server);
    return ns.nuke(server);
}

/** How well a server grows at a given security. Only useful as a ratio between two security levels. */
function growthEase(security) {
    return Math.min(Math.log1p(0.03 / security), Math.log1p(0.0035));
}

/** How long hacking takes at a given security. Only useful as a ratio between two security levels. */
function hackEffort(requiredLevel, security) {
    return 2.5 * requiredLevel * security + 500;
}

/**
 * Rates a server by the money each thread earns per second once the server is prepared, counting
 * the grow and weaken threads needed to undo every hack. It leaves out your hacking money and
 * chance multipliers, so it is only good for comparing servers with each other.
 */
function scoreTarget(level, requiredLevel, maxMoney, minSecurity, growthPerThread, hackTime) {
    if (level < requiredLevel || maxMoney <= 0 || growthPerThread <= 0) return 0;
    const ease = (100 - minSecurity) / 100;
    const chance = Math.min(1, (ease * (1.75 * level - requiredLevel)) / (1.75 * level));
    const stolenPerThread = (ease * (level - requiredLevel + 1)) / level / 240;

    // Threads x time to steal, then regrow, one full server. Grow takes 3.2 times as long as hack
    // and weaken 4 times. One weaken thread undoes 25 hack threads or 12.5 grow threads.
    const hackWork = (1 + 4 / 25) / (stolenPerThread * chance);
    const growWork = (3.2 + 4 / 12.5) / growthPerThread;
    return maxMoney / (hackTime * (hackWork + growWork));
}

/**
 * Every rooted server you can take money from right now, best earner first.
 *
 * growthPerThread is a natural log: n grow threads multiply the money by e^(n * growthPerThread).
 * hackTime is in seconds. Both are for a server at minimum security.
 * @param {NS} ns
 */
export function getBestTargets(ns) {
    const level = ns.getHackingLevel();
    return getAllServers(ns)
        // Hacknet servers hold no money, and the lookups below throw on them.
        .filter((server) => !server.startsWith("hacknet-server-") && ns.hasRootAccess(server))
        .map((server) => {
            const maxMoney = ns.getServerMaxMoney(server);
            const security = ns.getServerSecurityLevel(server);
            const minSecurity = ns.getServerMinSecurityLevel(server);
            const requiredLevel = ns.getServerRequiredHackingLevel(server);

            // The game works these out with all of your multipliers and the BitNode's, but only
            // for the current security, so convert them to the minimum.
            const growthPerThread = (1 / ns.growthAnalyze(server, Math.E)) * (growthEase(minSecurity) / growthEase(security));
            const hackTime = (ns.getHackTime(server) / 1000)
                * (hackEffort(requiredLevel, minSecurity) / hackEffort(requiredLevel, security));

            const score = scoreTarget(level, requiredLevel, maxMoney, minSecurity, growthPerThread, hackTime);
            return { server, maxMoney, security, minSecurity, growthPerThread, hackTime, score };
        })
        .filter((target) => target.score > 0)
        .sort((a, b) => b.score - a.score);
}

// ---------------------------------------------------------------------------------------------
// Stock market
// ---------------------------------------------------------------------------------------------

/**
 * Buys or sells shares.
 * @param {NS} ns
 * @param {string} symbol Ticker, for example "ECP".
 * @param {number} shares
 * @param {"L" | "S"} position Long or short. Shorting has to be unlocked first (BitNode 8).
 * @param {"buy" | "sell"} action
 * @returns {number} The price per share, or 0 if the trade did not happen.
 */
export function tradeStock(ns, symbol, shares, position, action) {
    if (action === "buy") {
        return position === "S" ? ns.stock.buyShort(symbol, shares) : ns.stock.buyStock(symbol, shares);
    }
    return position === "S" ? ns.stock.sellShort(symbol, shares) : ns.stock.sellStock(symbol, shares);
}
