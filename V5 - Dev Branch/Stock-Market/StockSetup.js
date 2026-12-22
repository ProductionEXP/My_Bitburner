import { colors, tradeStock } from "../Function-Library/Functions.js";

/**
 * Buys one stock and sells it once your starting money has grown to your goal.
 *
 *   run Stock-Market/StockSetup.js ECP 1000 50000000 60000000 long
 *
 * Args: ticker, shares, starting money, goal money, "long" or "short" (long if left out)
 *
 * Shares you already hold count towards the order. The game starts running scripts again whenever
 * you load your save, and without this every load would buy the whole order again.
 *
 * @param {NS} ns
 */
export async function main(ns) {
    ns.disableLog("ALL");
    ns.ui.openTail();

    if (!(await getApiAccess(ns))) return;

    const symbol = String(ns.args[0] ?? "").toUpperCase();
    const shares = Math.round(Number(ns.args[1]));
    const startingMoney = Number(ns.args[2]);
    const goalMoney = Number(ns.args[3]);
    const position = String(ns.args[4] ?? "long").toLowerCase().startsWith("s") ? "S" : "L";

    const problem = findProblem(ns, symbol, shares, startingMoney, goalMoney, position);
    if (problem) {
        ns.print(`${colors.red}${problem}`);
        return;
    }
    ns.ui.setTailTitle(`Stock Manager for ${ns.stock.getOrganization(symbol)}`);

    const missing = shares - getHolding(ns, symbol, position).shares;
    if (missing > 0 && tradeStock(ns, symbol, missing, position, "buy") === 0) {
        ns.print(`${colors.red}The purchase failed. You need ${ns.format.money(ns.stock.getPurchaseCost(symbol, missing, position))}.`);
        return;
    }
    const { averagePrice } = getHolding(ns, symbol, position);
    const cost = shares * averagePrice + ns.stock.getConstants().StockMarketCommission;

    while (true) {
        if (getHolding(ns, symbol, position).shares < shares) {
            ns.print(`${colors.red}Stopped: some of the shares were sold by something else.`);
            return;
        }

        // getSaleGain already takes off the commission and the gap between the buy and sell price.
        const profit = ns.stock.getSaleGain(symbol, shares, position) - cost;
        const money = startingMoney + profit;
        if (money >= goalMoney && tradeStock(ns, symbol, shares, position, "sell") > 0) {
            ns.tprint(`${colors.green}Sold ${ns.format.number(shares)} shares of ${symbol} for a profit of ${ns.format.money(profit)}.`);
            return;
        }

        const color = profit > 0 ? colors.green : colors.red;
        ns.clearLog();
        ns.print(`${colors.green}${ns.format.number(shares)} ${position === "S" ? "short" : "long"} shares of ${symbol}`);
        ns.print(`${colors.green}Bought at ${ns.format.money(averagePrice)}, now ${ns.format.money(ns.stock.getPrice(symbol))}`);
        ns.print(`${color}Profit  ${ns.format.money(profit)} (${ns.format.percent(profit / cost)})`);
        ns.print(`${color}Money   ${ns.format.money(money)}`);
        ns.print(`${colors.green}Goal    ${ns.format.money(goalMoney)}`);
        await ns.stock.nextUpdate();
    }
}

/**
 * Offers to buy TIX API access if you do not have it.
 * @param {NS} ns
 * @returns {Promise<boolean>} True if you have access afterwards.
 */
async function getApiAccess(ns) {
    if (ns.stock.hasTixApiAccess()) return true;
    const price = ns.format.money(ns.stock.getConstants().TixApiCost);
    if ((await ns.prompt(`This script needs TIX API access. Buy it for ${price}?`)) && ns.stock.purchaseTixApi()) return true;
    ns.print(`${colors.red}This script needs TIX API access, which costs ${price}.`);
    return false;
}

/**
 * The shares you hold on one side of a stock, and the average price you paid for them.
 * @param {NS} ns
 */
function getHolding(ns, symbol, position) {
    const [longShares, longPrice, shortShares, shortPrice] = ns.stock.getPosition(symbol);
    return position === "S"
        ? { shares: shortShares, averagePrice: shortPrice }
        : { shares: longShares, averagePrice: longPrice };
}

/**
 * What is wrong with the arguments, or "" if they are fine.
 * @param {NS} ns
 */
function findProblem(ns, symbol, shares, startingMoney, goalMoney, position) {
    const { currentNode, ownedSF } = ns.getResetInfo();
    if (position === "S" && currentNode !== 8 && (ownedSF.get(8) ?? 0) < 2) return "You have not unlocked shorting yet (BitNode 8).";
    const symbols = ns.stock.getSymbols();
    if (!symbols.includes(symbol)) return `"${symbol}" is not a stock ticker. Choose one of: ${symbols.join(", ")}`;
    if (!(shares > 0) || !(startingMoney > 0) || !(goalMoney > startingMoney)) {
        return "Give a number of shares, your starting money, and a goal that is higher than your starting money.";
    }

    const missing = shares - getHolding(ns, symbol, position).shares;
    if (missing <= 0) return "";
    // The limit covers long and short shares together.
    const [longShares, , shortShares] = ns.stock.getPosition(symbol);
    const available = ns.stock.getMaxShares(symbol) - longShares - shortShares;
    if (missing > available) return `You can only buy ${ns.format.number(available)} more shares of ${symbol}.`;
    const cost = ns.stock.getPurchaseCost(symbol, missing, position);
    if (cost > startingMoney) return `${ns.format.number(missing)} shares cost ${ns.format.money(cost)}, more than your starting money.`;
    return "";
}
