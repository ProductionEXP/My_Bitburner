import { colors, countPortPrograms, progressBar } from "../Function-Library/Functions.js";

const TIME_ZONE = "MST";
const REFRESH_MS = 500;
const WORLD_DAEMON = "w0r1d_d43m0n";

// What Daedalus asks for, besides a number of augmentations that depends on the BitNode.
const DAEDALUS_MONEY = 100e9;
const DAEDALUS_HACKING = 2500;
const DAEDALUS_COMBAT = 1500;
// Augmentations Daedalus asks for, by BitNode, for when the game will not tell. Everywhere else it is 30.
// BitNode 12 asks for one more every so many times you finish it.
const DAEDALUS_AUGMENTATIONS = { 6: 35, 7: 35, 12: 31, 15: 20 };

const GYM_STATS = { str: "strength", def: "defense", dex: "dexterity", agi: "agility" };

/**
 * Live overview of your income, stats, current work, and progress towards leaving the BitNode.
 * Sections that need a Source-File you do not have yet are left out, but the game still charges
 * RAM for them. If you have none of Source-Files 4 to 7, start it like this to pay only for what you see:
 *
 *   run Info/Active_Stats_Log.js --ram-override 4.8
 *
 * @param {NS} ns
 */
export async function main(ns) {
    ns.disableLog("ALL");
    ns.ui.openTail();
    ns.ui.setTailTitle("--Overview--");

    const { currentNode, ownedSF } = ns.getResetInfo();
    const canUse = (bitNode) => currentNode === bitNode || ownedSF.has(bitNode);
    const multipliers = canUse(5) ? ns.getBitNodeMultipliers() : null;

    while (true) {
        const player = ns.getPlayer();
        ns.clearLog();
        printClock(ns);
        printServers(ns);
        printPlayer(ns, player, multipliers);
        if (canUse(4)) printWork(ns);
        if (ns.bladeburner.inBladeburner() && (canUse(6) || canUse(7))) printBladeburner(ns);
        printGoals(ns, player, currentNode, multipliers);
        await ns.sleep(REFRESH_MS);
    }
}

/** @param {NS} ns */
function printClock(ns) {
    const now = new Date();
    ns.print(`${colors.green}${now.toLocaleTimeString("en-GB", { timeZone: TIME_ZONE })}`);
    ns.print(`${colors.green}${now.toLocaleDateString("en-GB", { timeZone: TIME_ZONE, dateStyle: "long" })}\n `);
}

/** @param {NS} ns */
function printServers(ns) {
    const used = ns.getServerUsedRam("home");
    const max = ns.getServerMaxRam("home");
    ns.print(`${colors.green}--Server Stats--`);
    ns.print(`${colors.green}Income    ${ns.format.money(ns.getTotalScriptIncome()[0])}/s`);
    ns.print(`${colors.orange}EXP       ${ns.format.number(ns.getTotalScriptExpGain())}/s`);
    ns.print(`${colors.green}Servers   ${ns.cloud.getServerNames().length} / ${ns.cloud.getServerLimit()}`);
    ns.print(`${colors.green}Ports     ${countPortPrograms(ns)} / 5`);
    ns.print(`${colors.green}Home RAM  ${ns.format.ram(used)} / ${ns.format.ram(max)} (${ns.format.ram(max - used)} free)`);
    ns.print(`${colors.green}${progressBar(used / max, 34)}\n `);
}

/**
 * @param {NS} ns
 * @param {Player} player
 * @param {BitNodeMultipliers | null} multipliers
 */
function printPlayer(ns, player, multipliers) {
    const { hp, skills, exp, mults } = player;
    const printSkill = (color, name, skill, multiplier) => {
        const level = ns.format.number(skills[skill], 0, 1e8);
        const progress = levelProgress(skills[skill], exp[skill], multiplier);
        const bar = progress === null ? "" : progressBar(progress, 14);
        ns.print(`${color}${name.padEnd(13)} ${level.padEnd(9)} ${bar}`);
    };

    ns.print(`${colors.green}--Player Stats--`);
    const lowHp = hp.current / hp.max <= 0.1 ? `${colors.brightRed} - !!LOW HP!!` : "";
    ns.print(`${colors.red}${"Health".padEnd(13)} ${ns.format.number(hp.current, 0, 1e6)} / ${ns.format.number(hp.max, 0, 1e6)}${lowHp}`);
    ns.print(`${colors.green}${"Money".padEnd(13)} ${ns.format.money(player.money)}`);
    printSkill(colors.orange, "Hacking", "hacking", mults.hacking * (multipliers?.HackingLevelMultiplier ?? 1));
    printSkill(colors.yellow, "Strength", "strength", mults.strength * (multipliers?.StrengthLevelMultiplier ?? 1));
    printSkill(colors.yellow, "Defense", "defense", mults.defense * (multipliers?.DefenseLevelMultiplier ?? 1));
    printSkill(colors.yellow, "Dexterity", "dexterity", mults.dexterity * (multipliers?.DexterityLevelMultiplier ?? 1));
    printSkill(colors.yellow, "Agility", "agility", mults.agility * (multipliers?.AgilityLevelMultiplier ?? 1));
    printSkill(colors.purple, "Charisma", "charisma", mults.charisma * (multipliers?.CharismaLevelMultiplier ?? 1));
    if (skills.intelligence > 0) printSkill(colors.blue, "Intelligence", "intelligence", 1);
    ns.print(" ");
}

/**
 * How far you are through the current level, 0 to 1. Same formula as the game, without needing Formulas.exe.
 * @returns {number | null} null if the BitNode changes this skill and you need Source-File 5 to know by how much.
 */
function levelProgress(level, exp, multiplier) {
    const exactLevel = Math.max(1, multiplier * (32 * Math.log(exp + 534.6) - 200));
    return Math.floor(exactLevel) === level ? exactLevel - level : null;
}

/** @param {NS} ns */
function printWork(ns) {
    const work = ns.singularity.getCurrentWork();
    // The game already shows your work while you are focused on it.
    if (work === null || ns.singularity.isFocused()) return;

    ns.print(`${colors.green}--${work.type.replace("_", " ")}--`);
    if (work.type === "CRIME") {
        ns.print(`${colors.green}You are attempting to ${work.crimeType}`);
    } else if (work.type === "FACTION") {
        ns.print(`${colors.green}Working for ${work.factionName} - ${work.factionWorkType}`);
        ns.print(`${colors.green}${ns.format.number(ns.singularity.getFactionRep(work.factionName))} rep`);
    } else if (work.type === "COMPANY") {
        ns.print(`${colors.green}Working for ${work.companyName}`);
        ns.print(`${colors.green}${ns.format.number(ns.singularity.getCompanyRep(work.companyName))} rep`);
    } else if (work.type === "CREATE_PROGRAM") {
        ns.print(`${colors.green}Creating ${work.programName}`);
    } else if (work.type === "GRAFTING") {
        ns.print(`${colors.green}Grafting ${work.augmentation}`);
    } else if (work.type === "CLASS") {
        const stat = GYM_STATS[work.classType];
        const activity = stat ? `training your ${stat}` : `taking the ${work.classType} course`;
        ns.print(`${colors.green}You are ${activity} at ${work.location}`);
    }
    // The game counts five work cycles per second.
    ns.print(`${colors.green}${ns.format.time(work.cyclesWorked * 200)}\n `);
}

/** @param {NS} ns */
function printBladeburner(ns) {
    const action = ns.bladeburner.getCurrentAction();
    if (action === null) return;
    const done = ns.bladeburner.getActionCurrentTime();
    const total = ns.bladeburner.getActionTime(action.type, action.name);
    ns.print(`${colors.darkBlue}--BLADEBURNER--`);
    ns.print(`${colors.green}${action.type}: ${action.name}`);
    ns.print(`${colors.green}${Math.floor(done / 1000)}s of ${Math.ceil(total / 1000)}s`);
    ns.print(`${colors.green}${progressBar(done / total, 34)}\n `);
}

/**
 * @param {NS} ns
 * @param {Player} player
 * @param {number} currentNode
 * @param {BitNodeMultipliers | null} multipliers
 */
function printGoals(ns, player, currentNode, multipliers) {
    const { ownedAugs } = ns.getResetInfo();
    const hasRedPill = ownedAugs.has("The Red Pill");

    if (hasRedPill) {
        printGoal(ns, WORLD_DAEMON, [
            ["Hacking level", player.skills.hacking / ns.getServerRequiredHackingLevel(WORLD_DAEMON)],
            ["Ports", countPortPrograms(ns) / ns.getServerNumPortsRequired(WORLD_DAEMON)],
        ], "You can hack it and leave this BitNode.");
    } else if (currentNode === 15) {
        ns.print(`${colors.green}Next: win The Red Pill in the darknet labyrinths.`);
    } else if (player.factions.includes("Daedalus")) {
        ns.print(`${colors.green}Fl1ght.exe - Done`);
        ns.print(`${colors.green}Next: buy and install The Red Pill from Daedalus.`);
    } else {
        // Daedalus wants the hacking level or all four combat stats, so show whichever is closer.
        const { hacking, strength, defense, dexterity, agility } = player.skills;
        const hackingProgress = hacking / DAEDALUS_HACKING;
        const combatProgress = Math.min(strength, defense, dexterity, agility) / DAEDALUS_COMBAT;
        printGoal(ns, "Fl1ght.exe", [
            hackingProgress >= combatProgress ? ["Hacking level", hackingProgress] : ["Combat stats", combatProgress],
            ["Money", player.money / DAEDALUS_MONEY],
            ["Augmentations", ownedAugs.size / (multipliers?.DaedalusAugsRequirement ?? DAEDALUS_AUGMENTATIONS[currentNode] ?? 30)],
        ], "Wait for the invitation from Daedalus.");
    }
}

/**
 * Prints a bar for a goal and for each thing it needs.
 * @param {NS} ns
 * @param {string} title
 * @param {[string, number][]} needs Name and progress. 1 or more means done.
 * @param {string} whenDone
 */
function printGoal(ns, title, needs, whenDone) {
    const capped = needs.map(([name, progress]) => ({ name, progress: Math.min(1, Math.max(0, progress)) }));
    const total = capped.reduce((sum, { progress }) => sum + progress, 0) / capped.length;
    // Rounded down, so that 100% always means finished.
    const percent = (progress) => `${Math.floor(progress * 100)}%`;

    ns.print(`${colors.green}~~${title} Progress~~`);
    ns.print(`${colors.green}${progressBar(total, 34)} ${percent(total)}\n `);
    for (const { name, progress } of capped) {
        ns.print(`${colors.green}${name.padEnd(15)} ${progressBar(progress, 14)} ${progress >= 1 ? "Done" : percent(progress)}`);
    }
    if (total >= 1) ns.print(`${colors.green}${whenDone}`);
}
