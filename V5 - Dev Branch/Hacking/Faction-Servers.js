import { colors, findPath, gainRoot } from "../Function-Library/Functions.js";

const WORLD_DAEMON = "w0r1d_d43m0n";
const FACTION_SERVERS = ["CSEC", "avmnite-02h", "I.I.I.I", "run4theh111z", "fulcrumassets", WORLD_DAEMON];
const FACTIONS = /** @type {const} */ ([
    "CyberSec", "NiteSec", "The Black Hand", "BitRunners", "Fulcrum Secret Technologies", "Daedalus",
]);

/**
 * Backdoors the faction servers as soon as you are able to, and joins their factions when invited.
 * Needs the Singularity API (BitNode 4 or Source-File 4).
 *
 * @param {NS} ns
 */
export async function main(ns) {
    ns.disableLog("ALL");
    const { currentNode, ownedSF } = ns.getResetInfo();
    if (currentNode !== 4 && !ownedSF.has(4)) {
        ns.tprint(`${colors.red}This script needs the Singularity API. Finish BitNode 4 to unlock it.`);
        return;
    }
    ns.ui.openTail();

    const servers = new Set(FACTION_SERVERS);
    const factions = new Set(FACTIONS);

    while (servers.size > 0 || factions.size > 0) {
        joinFactions(ns, factions);

        const status = [];
        for (const server of servers) {
            const problem = findProblem(ns, server);
            if (problem) {
                status.push(`${colors.red}${server}: ${problem}`);
                continue;
            }
            if (!ns.getServer(server).backdoorInstalled) {
                if (server === WORLD_DAEMON && !(await ns.prompt(`Backdoor ${WORLD_DAEMON}? This ends the current BitNode, and you choose the next one.`))) {
                    servers.delete(server);
                    continue;
                }
                ns.print(`${colors.green}Installing a backdoor on ${server}...`);
                await installBackdoor(ns, server);
                // The next backdoor can take minutes, so do not wait for it before joining.
                joinFactions(ns, factions);
            }
            servers.delete(server);
        }

        ns.clearLog();
        for (const line of status) ns.print(line);
        if (factions.size > 0) ns.print(`${colors.orange}Waiting for invitations: ${[...factions].join(", ")}`);
        await ns.sleep(2000);
    }
    ns.print(`${colors.green}All done.`);
}

/**
 * Why a server cannot be backdoored yet, or "" if it is ready.
 * @param {NS} ns
 * @param {string} server
 */
function findProblem(ns, server) {
    // The world daemon only joins the network once The Red Pill is installed.
    if (findPath(ns, server).length === 0) return "not on the network yet (needs The Red Pill from Daedalus)";
    const level = ns.getHackingLevel();
    const requiredLevel = ns.getServerRequiredHackingLevel(server);
    if (level < requiredLevel) return `hacking level ${level} of ${requiredLevel}`;
    if (!gainRoot(ns, server)) return `needs ${ns.getServerNumPortsRequired(server)} port programs`;
    return "";
}

/**
 * Accepts every invitation from the given factions, and forgets the ones you are now a member of.
 * @param {NS} ns
 * @param {Set<typeof FACTIONS[number]>} factions
 */
function joinFactions(ns, factions) {
    const joined = ns.getPlayer().factions;
    for (const faction of factions) {
        // joinFaction does nothing and returns false until you have an invitation.
        if (joined.includes(faction) || ns.singularity.joinFaction(faction)) factions.delete(faction);
    }
}

/**
 * @param {NS} ns
 * @param {string} server
 */
async function installBackdoor(ns, server) {
    // findPath starts at home, and home can be reached from any server.
    for (const hop of findPath(ns, server)) ns.singularity.connect(hop);
    await ns.singularity.installBackdoor();
    ns.singularity.connect("home");
}
