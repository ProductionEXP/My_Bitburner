/**
 * Takes back the RAM that the owner of a darknet server uses, then stops. Started by Spreader.js.
 *
 * @param {NS} ns
 */
export async function main(ns) {
    while (ns.dnet.getBlockedRam() > 0) await ns.dnet.memoryReallocation();
}
