import { colors, gainRoot, getAllServers, getBestTargets } from "../Function-Library/Functions.js";

/** Each worker gets enough threads to grow a server back after losing this much of its money. */
const STEAL_SHARE = 0.5;
/** Workers that share a server help each other regrow it, so they can steal more than on their own. */
const SHARED_BOLDNESS = 1.75;
/** Every worker added to a server makes the next one there worth this much less. */
const EXTRA_WORKER_VALUE = 0.75;
/** Servers that need much longer than this to prepare are left for later, in seconds. */
const PATIENCE = 2 * 60 * 60;
/** Thousands of scripts slow the game down, so a very big host runs bigger workers instead of more. */
const MAX_WORKERS_PER_HOST = 200;
/** RAM to leave free on home for your other scripts, in GB. Never more than a quarter of what home has. */
const HOME_SPARE_RAM = 128;

/**
 * Roots every server it can, then fills the free RAM of the hosts you name with HG.js workers.
 * Each worker goes to the server that is worth the most at that moment.
 *
 *   run Hacking/MultiSetup.js                     every rooted server except home
 *   run Hacking/MultiSetup.js home my-server      only these hosts
 *   run Hacking/MultiSetup.js --restart           stop the old workers first (do this after levelling up)
 *
 * @param {NS} ns
 */
export async function main(ns) {
    ns.disableLog("ALL");
    const options = ns.flags([["restart", false]]);
    const worker = ns.getScriptName().replace(/[^/]+$/, "HG.js");
    const workerRam = ns.getScriptRam(worker, "home");
    if (workerRam === 0) {
        ns.tprint(`${colors.red}Cannot find ${worker} on home.`);
        return;
    }

    const servers = getAllServers(ns);
    for (const server of servers) gainRoot(ns, server);

    const hosts = getHosts(ns, options._.map(String), servers);
    if (options.restart) {
        for (const host of hosts) ns.scriptKill(worker, host);
    }

    const countFreeThreads = (host) => {
        const maxRam = ns.getServerMaxRam(host);
        const spareRam = host === "home" ? Math.min(HOME_SPARE_RAM, maxRam / 4) : 0;
        return Math.max(0, Math.floor((maxRam - ns.getServerUsedRam(host) - spareRam) / workerRam));
    };
    const totalThreads = hosts.reduce((sum, host) => sum + countFreeThreads(host), 0);
    const targets = getTargets(ns, servers, worker, totalThreads);
    if (targets.length === 0) {
        ns.tprint(`${colors.red}There is nothing to hack yet.`);
        return;
    }

    for (const host of hosts) {
        if (host !== "home") ns.scp(worker, host, "home");
        let freeThreads = countFreeThreads(host);
        const smallestWorker = Math.ceil(freeThreads / MAX_WORKERS_PER_HOST);
        const started = new Map();

        while (freeThreads > 0) {
            const target = targets.reduce((best, next) => (next.value > best.value ? next : best));
            const threads = Math.min(freeThreads, Math.max(target.workerThreads, smallestWorker));
            // A worker on its own steals only as much as its threads can grow back in one go.
            const boldness = target.hasWorkers ? SHARED_BOLDNESS : 1;
            const stealShare = 1 - Math.exp(-boldness * target.growthPerThread * threads);
            const pid = ns.exec(worker, host, threads, target.server, target.maxMoney * 0.9, target.minSecurity + 1, threads, stealShare);
            if (pid === 0) break;

            freeThreads -= threads;
            target.hasWorkers = true;
            target.value *= EXTRA_WORKER_VALUE ** (threads / target.workerThreads);
            started.set(target.server, (started.get(target.server) ?? 0) + threads);
        }

        if (started.size > 0) {
            const summary = [...started].map(([server, threads]) => `${server} x${threads}`).join(", ");
            ns.tprint(`${colors.green}${host}: ${summary}`);
        } else if (options._.length > 0) {
            ns.tprint(`${colors.orange}${host}: not enough free RAM for a worker.`);
        }
    }
}

/**
 * The hosts to run workers on: the ones asked for, or every rooted server except home.
 * @param {NS} ns
 * @param {string[]} wanted
 * @param {string[]} servers
 */
function getHosts(ns, wanted, servers) {
    if (wanted.length === 0) {
        // Scripts on a hacknet server slow down its hash production, so those have to be asked for.
        return servers.filter((server) => server !== "home" && !server.startsWith("hacknet-server-") && ns.hasRootAccess(server));
    }
    return wanted.filter((host) => {
        if (servers.includes(host) && ns.hasRootAccess(host)) return true;
        ns.tprint(`${colors.red}Skipped ${host}: it does not exist or you do not have root access.`);
        return false;
    });
}

/**
 * Every target, with how many threads a worker should have and what the next worker there is worth.
 * @param {NS} ns
 * @param {string[]} servers
 * @param {string} worker
 * @param {number} totalThreads
 */
function getTargets(ns, servers, worker, totalThreads) {
    const running = new Map();
    for (const server of servers) {
        for (const { filename, args, threads } of ns.ps(server)) {
            if (filename === worker) running.set(args[0], (running.get(args[0]) ?? 0) + threads);
        }
    }

    return getBestTargets(ns).map((target) => {
        const { server, maxMoney, security, minSecurity, growthPerThread, hackTime, score } = target;
        const workerThreads = Math.ceil(-Math.log(1 - STEAL_SHARE) / growthPerThread);

        // Servers start with high security and little money. Putting that right can take a few
        // threads many hours, so a server is worth less the longer it takes.
        const threads = Math.max(1, Math.min(workerThreads, totalThreads));
        const averageHackTime = (hackTime + ns.getHackTime(server) / 1000) / 2;
        const weakens = Math.ceil(Math.max(0, security - minSecurity - 1) / (0.05 * threads));
        const missingGrowth = Math.log((0.9 * maxMoney) / Math.max(1, ns.getServerMoneyAvailable(server)));
        const grows = Math.ceil(Math.max(0, missingGrowth) / growthPerThread / threads);
        const prepareTime = 4 * averageHackTime * weakens + 3.5 * hackTime * grows;

        const runningThreads = running.get(server) ?? 0;
        const crowding = EXTRA_WORKER_VALUE ** (runningThreads / workerThreads);
        const value = score * Math.exp(-prepareTime / PATIENCE) * crowding;
        return { ...target, workerThreads, value, hasWorkers: runningThreads > 0 };
    });
}
