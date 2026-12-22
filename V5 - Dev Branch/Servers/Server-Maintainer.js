import { colors } from "../Function-Library/Functions.js";

const SETUP_SCRIPT = "../Hacking/MultiSetup.js";

/**
 * Buys and looks after your cloud servers.
 *
 *   run Servers/Server-Maintainer.js --New
 *   run Servers/Server-Maintainer.js --Upgrade
 *   run Servers/Server-Maintainer.js --Rename
 *   run Servers/Server-Maintainer.js --Remove
 *
 * @param {NS} ns
 */
export async function main(ns) {
    ns.disableLog("ALL");
    const options = ns.flags([["New", false], ["Upgrade", false], ["Rename", false], ["Remove", false]]);

    if (options.New) await buyServer(ns);
    else if (options.Upgrade) await upgradeServer(ns);
    else if (options.Rename) await renameServer(ns);
    else if (options.Remove) await removeServer(ns);
    else ns.tprint(`${colors.green}Choose what to do:\n--New\n--Upgrade\n--Rename\n--Remove`);
}

/** @param {NS} ns */
async function buyServer(ns) {
    if (ns.cloud.getServerNames().length >= ns.cloud.getServerLimit()) {
        ns.tprint(`${colors.red}You already own the maximum of ${ns.cloud.getServerLimit()} servers.`);
        return;
    }

    const ram = await chooseRam(ns, "How much RAM should the new server have?", 2, (size) => ns.cloud.getServerCost(size));
    if (ram === 0) return;
    const name = String(await ns.prompt("What should the server be called?", { type: "text" })).trim();
    if (name === "") return;
    if (ns.serverExists(name)) {
        ns.tprint(`${colors.red}A server called ${name} already exists.`);
        return;
    }

    const price = ns.format.money(ns.cloud.getServerCost(ram));
    if (!(await ns.prompt(`Buy ${name} with ${ns.format.ram(ram)} of RAM for ${price}?`))) return;
    const server = ns.cloud.purchaseServer(name, ram);
    if (server === "") {
        ns.tprint(`${colors.red}Could not buy ${name}. Check that you have ${price} and that the name is allowed.`);
        return;
    }
    ns.tprint(`${colors.green}Bought ${server} with ${ns.format.ram(ram)} of RAM for ${price}.`);

    if (await ns.prompt(`Start hacking from ${server}?`)) startHacking(ns, server);
}

/** @param {NS} ns */
async function upgradeServer(ns) {
    const limit = ns.cloud.getRamLimit();
    const servers = ns.cloud.getServerNames().filter((server) => ns.getServerMaxRam(server) < limit);
    const server = await chooseServer(ns, "Which server do you want to upgrade?", servers);
    if (server === "") return;

    const oldRam = ns.getServerMaxRam(server);
    const ram = await chooseRam(ns, `${server} has ${ns.format.ram(oldRam)}. How much should it have?`, oldRam * 2,
        (size) => ns.cloud.getServerUpgradeCost(server, size));
    if (ram === 0) return;

    const price = ns.format.money(ns.cloud.getServerUpgradeCost(server, ram));
    if (!(await ns.prompt(`Upgrade ${server} from ${ns.format.ram(oldRam)} to ${ns.format.ram(ram)} for ${price}?`))) return;
    if (!ns.cloud.upgradeServer(server, ram)) {
        ns.tprint(`${colors.red}Could not upgrade ${server}. You need ${price}.`);
        return;
    }
    ns.tprint(`${colors.green}Upgraded ${server} to ${ns.format.ram(ram)} for ${price}.`);

    if (await ns.prompt(`Restart the hacking scripts on ${server} so they use the new RAM?`)) {
        startHacking(ns, "--restart", server);
    }
}

/** @param {NS} ns */
async function renameServer(ns) {
    const server = await chooseServer(ns, "Which server do you want to rename?", ns.cloud.getServerNames());
    if (server === "") return;
    const name = String(await ns.prompt(`What should ${server} be called?`, { type: "text" })).trim();
    if (name === "") return;

    if (ns.cloud.renameServer(server, name)) ns.tprint(`${colors.green}Renamed ${server} to ${name}.`);
    else ns.tprint(`${colors.red}Could not rename ${server} to ${name}. The name is taken or not allowed.`);
}

/** @param {NS} ns */
async function removeServer(ns) {
    const server = await chooseServer(ns, "Which server do you want to delete?", ns.cloud.getServerNames());
    if (server === "") return;
    if (!(await ns.prompt(`Delete ${server}? This cannot be undone and you will not get your money back.`))) return;

    ns.killall(server);
    if (ns.cloud.deleteServer(server)) ns.tprint(`${colors.green}Deleted ${server}.`);
    else ns.tprint(`${colors.red}Could not delete ${server}. You cannot be connected to it, or run this script on it.`);
}

/**
 * @param {NS} ns
 * @param {...string} args For MultiSetup.js.
 */
function startHacking(ns, ...args) {
    if (ns.run(SETUP_SCRIPT, 1, ...args) === 0) {
        ns.tprint(`${colors.red}Could not start MultiSetup.js. Free up some RAM on ${ns.getHostname()} and run it yourself.`);
    }
}

/**
 * Lets the player pick one of their servers.
 * @param {NS} ns
 * @param {string} question
 * @param {string[]} servers
 * @returns {Promise<string>} "" if there is nothing to pick from, or the player cancelled.
 */
async function chooseServer(ns, question, servers) {
    if (servers.length === 0) {
        ns.tprint(`${colors.orange}You have no servers to do that with.`);
        return "";
    }
    return String(await ns.prompt(question, { type: "select", choices: servers }));
}

/**
 * Lets the player pick an amount of RAM, with the price of each.
 * @param {NS} ns
 * @param {string} question
 * @param {number} smallest In GB. A power of 2.
 * @param {(ram: number) => number} getPrice
 * @returns {Promise<number>} 0 if the player cancelled.
 */
async function chooseRam(ns, question, smallest, getPrice) {
    const sizes = new Map();
    for (let ram = smallest; ram <= ns.cloud.getRamLimit(); ram *= 2) {
        sizes.set(`${ns.format.ram(ram)} - ${ns.format.money(getPrice(ram))}`, ram);
    }
    const choice = await ns.prompt(question, { type: "select", choices: [...sizes.keys()] });
    return sizes.get(choice) ?? 0;
}
