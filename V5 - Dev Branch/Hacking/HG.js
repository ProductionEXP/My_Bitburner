/**
 * Worker: weakens, grows, and hacks one server forever. Started by MultiSetup.js.
 * It has no imports so that it can be copied to any server on its own.
 *
 * Args: target, money to grow to, security to weaken to, threads, share of the money to steal per hack
 *
 * @param {NS} ns
 */
export async function main(ns) {
    const target = String(ns.args[0]);
    const moneyThreshold = Number(ns.args[1]);
    const securityThreshold = Number(ns.args[2]);
    const threads = Number(ns.args[3]);
    const stealShare = Number(ns.args[4]);

    // Start with one thread, then size each hack from what the last one stole. Hacking with every
    // thread can empty the server, and an empty server takes a very long time to grow back.
    let hackThreads = 1;

    while (true) {
        const money = ns.getServerMoneyAvailable(target);
        if (ns.getServerSecurityLevel(target) > securityThreshold) {
            await ns.weaken(target);
        } else if (money < moneyThreshold) {
            await ns.grow(target);
        } else {
            const earned = await ns.hack(target, { threads: hackThreads });
            const left = ns.getServerMoneyAvailable(target);
            // In BitNode 8 hacking earns nothing, so the first size has to come from the drop in
            // money. A failed hack earns nothing either, and then that drop is another worker's
            // doing, so never resize a bigger hack that way.
            const stolen = earned === 0 && hackThreads === 1 ? money - left : earned;
            if (stolen > 0) {
                // Count from the money left now, not from before the hack, because other workers may
                // have hacked the server in the meantime.
                const wanted = Math.floor((hackThreads * stealShare * (left + stolen)) / stolen);
                hackThreads = Math.min(threads, Math.max(1, wanted));
            }
        }
    }
}
