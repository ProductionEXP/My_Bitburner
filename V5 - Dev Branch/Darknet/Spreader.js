import { guessPasswords } from "./Passwords.js";

const ROUND_MS = 5000;

/**
 * Spreads over the darknet and uses the RAM there to promote stocks. Started by StockTrader.js on the
 * "darkweb" server. Every copy logs in to the servers next to it, and starts another copy there.
 *
 * Servers move, restart, and disappear all the time, so this never stops looking for new ones. It stops
 * when the trader is told to sell everything.
 *
 * Args: the port that says which stock to promote
 *
 * @param {NS} ns
 */
export async function main(ns) {
    ns.disableLog("ALL");
    const port = Number(ns.args[0]);
    const folder = ns.getScriptName().replace(/[^/]+$/, "");
    const files = ["Spreader.js", "Passwords.js", "Free-Ram.js", "Stock-Promoter.js"].map((name) => folder + name);
    /** The password of every server that was solved, or null if it cannot be. */
    const passwords = new Map();

    /** Logging in can take minutes, so this is also called between two guesses. Returns false when it is time to stop. */
    const keepGoing = () => {
        if (ns.port.peek(port) === "STOP") return false;
        useOwnRam(ns, folder, port);
        return true;
    };

    while (keepGoing()) {
        for (const server of ns.dnet.probe()) {
            try {
                if (ns.ps(server).some(({ filename }) => filename === files[0])) continue;
                if (!(await logIn(ns, server, passwords, keepGoing))) continue;
                ns.scp(files, server);
                // Another copy may have been faster.
                ns.exec(files[0], server, { preventDuplicates: true }, port);
            } catch {
                // The server disappeared in the meantime.
            }
        }
        await ns.sleep(ROUND_MS);
    }
}

/**
 * Fills the free RAM of the server that this runs on.
 * @param {NS} ns
 * @param {string} folder
 * @param {number} port
 */
function useOwnRam(ns, folder, port) {
    const host = ns.getHostname();
    const promoter = folder + "Stock-Promoter.js";
    const cleaner = folder + "Free-Ram.js";
    const getFree = () => ns.getServerMaxRam(host) - ns.getServerUsedRam(host);
    const fits = (script, ram) => Math.floor(ram / ns.getScriptRam(script, host));
    const fill = (script, ...args) => {
        const threads = fits(script, getFree());
        if (threads > 0) ns.exec(script, host, threads, ...args);
    };

    // The owner of a server uses some of its RAM. Take a small amount back first, if that makes room for another promoter.
    // Large amounts take long, so those are left to whatever RAM the promoters cannot use.
    const blocked = ns.dnet.getBlockedRam();
    const isQuick = blocked > 0 && blocked <= 2 && fits(promoter, getFree() + blocked) > fits(promoter, getFree());
    if (!isQuick) fill(promoter, port);
    if (blocked > 0) fill(cleaner);
}

/**
 * @param {NS} ns
 * @param {string} server
 * @param {Map<string, string | null>} passwords
 * @param {() => boolean} keepGoing
 * @returns {Promise<boolean>} True if scripts can be started on it now.
 */
async function logIn(ns, server, passwords, keepGoing) {
    if (passwords.get(server) === null) return false;
    const details = ns.dnet.getServerDetails(server);
    if (!details.isOnline || !details.isConnectedToCurrentServer) return false;
    if (details.hasSession) return true;

    const known = passwords.get(server);
    for (const password of known === undefined ? guessPasswords(details) : [known]) {
        let result = await ns.dnet.authenticate(server, password);
        // An unstable network makes some attempts time out.
        for (let tries = 0; result.code === 408 && tries < 5; tries++) result = await ns.dnet.authenticate(server, password);
        if (result.success) {
            passwords.set(server, password);
            return true;
        }
        // Anything but a wrong password means that the server moved away.
        if (result.code !== 401 || !keepGoing()) return false;
    }
    passwords.set(server, null);
    return false;
}
