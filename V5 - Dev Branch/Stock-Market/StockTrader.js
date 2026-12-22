import { colors, getAllServers, tradeStock } from "../Function-Library/Functions.js";
import {
    chooseToPromote, FlipClock, forecastPush, KnownForecasts, LONG, NONE, planOrders, saleValue, SHORT, STOCKS, totalWorth,
    TrackedForecasts, Tracker,
} from "./Stock-Model.js";

/** Buy 4S data once everything is worth this many times its price. Earlier or later earned less in simulations. */
const BUY_4S_AT = 3;
/** 4S data costs more in some BitNodes. */
const PRICE_4S_BY_BITNODE = { 7: 2, 9: 4, 11: 4, 13: 10 };
/** The scripts on the darknet read from this port which stock to promote, or "STOP". */
const PROMOTION_PORT = 7827;
/** The normal time between two price changes. */
const TICK_MS = 6000;
/** Money to have left for trading after paying for TIX API access. */
const STARTING_MONEY = 100e6;

/**
 * Trades the whole stock market on its own, and never stops. The thinking is in Stock-Model.js.
 *
 *   run Stock-Market/StockTrader.js
 *   run Stock-Market/StockTrader.js --reserve 1e9     never spend the last $1b
 *   run Stock-Market/StockTrader.js --no4S            do not buy 4S data
 *   run Stock-Market/StockTrader.js --noShort         only bet on stocks that rise
 *   run Stock-Market/StockTrader.js --stocks 4        always spread the money over at least 4 stocks
 *   run Stock-Market/StockTrader.js --noDarknet       do not use the darknet, so that its RAM is free for your own scripts
 *   run Stock-Market/StockTrader.js --sell            stop trading and sell everything
 *
 * It buys TIX API access and later the 4S Market Data TIX API by itself, when you can afford them.
 * Without 4S data it works out the forecasts from the prices. It shorts stocks too if you have unlocked that.
 * It treats every share you own as its own, so do not trade by hand while it runs.
 *
 * It watches all stocks at once and holds as many as it takes to put all the money to work. There is a limit
 * to how much of one stock you can own, so that is one or two at first and most of the market later on.
 * Use --stocks if you would rather have it spread out from the start. That is steadier, but earns less.
 *
 * Promoting stocks on the darknet makes them more volatile, which earns many times more. The trader does that too
 * once you have DarkscapeNavigator.exe. The Shadowed Walkway in Chongqing sells it for $30m, or enter
 * "buy DarkscapeNavigator.exe" in the terminal for $50m if you have a TOR router. Run the trader from home for this.
 * It then starts Darknet/Spreader.js, which logs in to more and more servers there and uses all of their RAM.
 *
 * Installing augmentations destroys all shares, so run it with --sell before you do that.
 *
 * @param {NS} ns
 */
export async function main(ns) {
    ns.disableLog("ALL");
    const options = ns.flags([["reserve", 0], ["no4S", false], ["noShort", false], ["stocks", 1], ["noDarknet", false], ["sell", false]]);
    const others = getAllServers(ns).flatMap((server) => ns.ps(server))
        .filter(({ filename, pid }) => filename === ns.getScriptName() && pid !== ns.pid);

    if (options.sell) {
        for (const { pid } of others) ns.kill(pid);
        sellEverything(ns);
        tellDarknet(ns, "STOP");
        return;
    }
    if (others.length > 0) {
        ns.tprint(`${colors.red}The stock trader is already running.`);
        return;
    }

    ns.ui.openTail();
    ns.ui.setTailTitle("Stock Trader");
    await getApiAccess(ns, options.reserve);

    const { currentNode, ownedSF, bitNodeOptions, lastAugReset, lastNodeReset } = ns.getResetInfo();
    const canShort = !options.noShort && (currentNode === 8 || (ownedSF.get(8) ?? 0) >= 2);
    const market = STOCKS.map(({ symbol }) => ({ spread: readPrice(ns, symbol).spread, maxShares: ns.stock.getMaxShares(symbol) }));
    const rules = { canShort, maxPart: 1 / Math.max(1, options.stocks) };
    const lookAtMarket = () => readMarket(ns, market, options.reserve, rules);

    const price4S = ns.stock.getConstants().MarketDataTixApi4SCost
        * (currentNode === 12 ? 1.02 ** ((ownedSF.get(12) ?? 0) + 1) : PRICE_4S_BY_BITNODE[currentNode] ?? 1);
    let wants4S = !options.no4S && !bitNodeOptions.disable4SData;

    const memoryFile = ns.getScriptName().replace(/[^/]+$/, "Trader-Memory.txt");
    // Every reset makes a new market.
    const marketAge = (Date.now() - Math.max(lastAugReset, lastNodeReset)) / TICK_MS;
    let tracker = remember(ns, memoryFile, lookAtMarket(), marketAge);
    let judge = new TrackedForecasts(tracker);
    let lastPrices = null;
    const clock = new FlipClock();

    let promoted = "nothing yet";
    const hasDarknet = () => currentNode === 15 || ownedSF.has(15) || ns.fileExists("DarkscapeNavigator.exe", "home");
    let spreader = 0;
    if (options.noDarknet) {
        tellDarknet(ns, "STOP");
    } else {
        ns.port.clear(PROMOTION_PORT);
        ns.atExit(() => ns.port.clear(PROMOTION_PORT));
    }

    const profit = { realized: 0, before: unrealizedProfit(lookAtMarket()), since: Date.now() };

    while (true) {
        let view = lookAtMarket();
        if (!ns.stock.has4SDataTixApi() && wants4S && totalWorth(view) > BUY_4S_AT * price4S) {
            profit.realized += raiseMoney(ns, view, price4S);
            if (!ns.stock.purchase4SMarketDataTixApi()) {
                ns.tprint(`${colors.orange}Could not buy 4S data for ${ns.format.money(price4S)}, so the stock trader goes on without it.`);
                wants4S = false;
            }
            view = lookAtMarket();
        }

        const has4S = ns.stock.has4SDataTixApi();
        if (!has4S && lastPrices !== null && !tracker.update(lastPrices, view.price)) {
            // The game skipped ahead, so any stock may have flipped in the meantime.
            tracker = Tracker.afterGap(tracker.toSave());
            judge = new TrackedForecasts(tracker);
        }
        lastPrices = view.price;

        const currentJudge = has4S ? readForecasts(ns, clock) : judge;
        const orders = planOrders(view, currentJudge);
        for (const { i, side, shares } of orders) {
            const count = Math.abs(shares);
            const action = shares > 0 ? "buy" : "sell";
            if (tradeStock(ns, STOCKS[i].symbol, count, side === SHORT ? "S" : "L", action) === 0) {
                ns.tprint(`${colors.orange}Could not ${action} ${ns.format.number(count)} shares of ${STOCKS[i].symbol}.`);
                continue;
            }
            profit.realized += action === "sell" ? orderProfit(view, i, side, count) : -ns.stock.getConstants().StockMarketCommission;
            if (!has4S) tracker.push(i, forecastPush(i, count));
        }

        const result = lookAtMarket();
        let promotion = "off";
        if (!options.noDarknet) {
            if (!hasDarknet()) promotion = "nothing. Get DarkscapeNavigator.exe to earn a lot more";
            else {
                if (spreader === 0 || !ns.isRunning(spreader)) spreader = startSpreader(ns);
                // Without holdings, it stays with the last one.
                const best = chooseToPromote(result, currentJudge);
                if (best >= 0) {
                    promoted = STOCKS[best].symbol;
                    tellDarknet(ns, promoted);
                }
                promotion = spreader === 0
                    ? "nothing. Darknet/Spreader.js needs 5 GB on darkweb, and this script has to run on home"
                    : promoted;
            }
        }
        showStatus(ns, result, has4S ? null : tracker, profit, promotion);
        if (!has4S) {
            ns.write(memoryFile, JSON.stringify({ prices: view.price, spreads: view.spread, tracker: tracker.toSave() }), "w");
        }
        await ns.stock.nextUpdate();
    }
}

/**
 * @param {NS} ns
 * @param {string} message The stock to promote, or "STOP".
 */
function tellDarknet(ns, message) {
    ns.port.clear(PROMOTION_PORT);
    ns.port.write(PROMOTION_PORT, message);
}

/**
 * Starts Darknet/Spreader.js on the darkweb server. That one needs no password and never goes offline.
 * @param {NS} ns
 * @returns {number} Its process id, or 0 if that did not work.
 */
function startSpreader(ns) {
    const folder = ns.getScriptName().replace(/[^/]+\/[^/]+$/, "Darknet/");
    const files = ["Spreader.js", "Passwords.js", "Free-Ram.js", "Stock-Promoter.js"].map((name) => folder + name);
    try {
        const running = ns.ps("darkweb").find(({ filename }) => filename === files[0]);
        if (running) return running.pid;
        return ns.scp(files, "darkweb", "home") ? ns.exec(files[0], "darkweb", { preventDuplicates: true }, PROMOTION_PORT) : 0;
    } catch {
        // Without a TOR router the game says that there is no such server. Try again next tick.
        return 0;
    }
}

/**
 * Waits until TIX API access is affordable, and buys it.
 * @param {NS} ns
 * @param {number} reserve
 */
async function getApiAccess(ns, reserve) {
    const price = ns.stock.getConstants().TixApiCost;
    while (!ns.stock.hasTixApiAccess()) {
        if (ns.getServerMoneyAvailable("home") - reserve >= price + STARTING_MONEY) ns.stock.purchaseTixApi();
        else {
            ns.clearLog();
            ns.print(`${colors.orange}Waiting until you have ${ns.format.money(price + STARTING_MONEY + reserve)} to buy TIX API access.`);
            await ns.sleep(5000);
        }
    }
}

/**
 * The price of a stock and its spread. One function that gives both needs less RAM than two that give one each.
 * @param {NS} ns
 * @param {string} symbol
 */
function readPrice(ns, symbol) {
    // Any number of shares that every stock has enough of will do. Buying costs the higher price, shorting the lower.
    const shares = 1e5;
    const commission = ns.stock.getConstants().StockMarketCommission;
    const higher = (ns.stock.getPurchaseCost(symbol, shares, "L") - commission) / shares;
    const lower = (ns.stock.getPurchaseCost(symbol, shares, "S") - commission) / shares;
    return { price: (higher + lower) / 2, spread: (higher - lower) / (higher + lower) };
}

/**
 * Everything about the market that the model wants to know, as a View.
 * @param {NS} ns
 * @param {{ spread: number, maxShares: number }[]} market The parts that never change.
 * @param {number} reserve
 * @param {{ canShort: boolean, maxPart: number }} rules
 */
function readMarket(ns, market, reserve, rules) {
    const positions = STOCKS.map(({ symbol }) => ns.stock.getPosition(symbol));
    return {
        price: STOCKS.map(({ symbol }) => readPrice(ns, symbol).price),
        spread: market.map(({ spread }) => spread),
        maxShares: market.map(({ maxShares }) => maxShares),
        long: positions.map(([shares]) => shares),
        longPrice: positions.map(([, price]) => price),
        short: positions.map(([, , shares]) => shares),
        shortPrice: positions.map(([, , , price]) => price),
        money: Math.max(0, ns.getServerMoneyAvailable("home") - reserve),
        ...rules,
    };
}

/**
 * @param {NS} ns
 * @param {FlipClock} clock
 */
function readForecasts(ns, clock) {
    const forecasts = STOCKS.map(({ symbol }) => ns.stock.getForecast(symbol) * 100);
    clock.update(forecasts);
    return new KnownForecasts(forecasts, STOCKS.map(({ symbol }) => ns.stock.getVolatility(symbol)), clock.ticksLeft);
}

/**
 * Picks up where the last run stopped. The game starts scripts again whenever you load your save.
 * @param {NS} ns
 * @param {string} file
 * @param {number} marketAge in ticks
 */
function remember(ns, file, view, marketAge) {
    // Prices start as whole numbers and never are again.
    if (view.price.every((price) => Math.abs(price - Math.round(price)) < 1e-6)) return Tracker.forNewMarket();
    try {
        const saved = JSON.parse(ns.read(file));
        // The spreads tell whether this is still the same market.
        const isSame = saved.spreads.every((spread, i) => Math.abs(spread - view.spread[i]) < 1e-9);
        if (!isSame || saved.tracker.volatility === null) return Tracker.forOldMarket(marketAge);
        const tracker = Tracker.fromSave(saved.tracker);
        if (saved.prices.every((price, i) => price === view.price[i]) || tracker.update(saved.prices, view.price)) return tracker;
        return Tracker.afterGap(saved.tracker);
    } catch {
        return Tracker.forOldMarket(marketAge);
    }
}

/** What selling some shares earns, compared with what they cost. */
function orderProfit(view, i, side, shares) {
    const paid = side === LONG ? view.longPrice[i] : view.shortPrice[i];
    return saleValue(view, i, side, shares) - paid * shares;
}

/** What selling everything would earn. */
function unrealizedProfit(view) {
    return STOCKS.reduce((sum, _, i) => sum
        + (view.long[i] > 0 ? orderProfit(view, i, LONG, view.long[i]) : 0)
        + (view.short[i] > 0 ? orderProfit(view, i, SHORT, view.short[i]) : 0), 0);
}

/**
 * Sells shares until there is enough money, the largest holdings first.
 * @param {NS} ns
 * @returns {number} The profit on what was sold.
 */
function raiseMoney(ns, view, amount) {
    const holdings = STOCKS.map((_, i) => ({ i, side: view.long[i] > 0 ? LONG : view.short[i] > 0 ? SHORT : NONE, shares: view.long[i] + view.short[i] }))
        .filter(({ side }) => side !== NONE)
        .sort((a, b) => saleValue(view, b.i, b.side, b.shares) - saleValue(view, a.i, a.side, a.shares));
    let missing = amount - view.money;
    let earned = 0;
    for (const { i, side, shares } of holdings) {
        if (missing <= 0) break;
        // A little more than needed, to cover the commission.
        const count = Math.min(shares, Math.ceil((missing + 1e6) / (saleValue(view, i, side, shares) / shares)));
        if (tradeStock(ns, STOCKS[i].symbol, count, side === SHORT ? "S" : "L", "sell") === 0) continue;
        missing -= saleValue(view, i, side, count);
        earned += orderProfit(view, i, side, count);
    }
    return earned;
}

/** @param {NS} ns */
function sellEverything(ns) {
    if (!ns.stock.hasTixApiAccess()) return;
    let sold = 0;
    for (const { symbol } of STOCKS) {
        const [long, , short] = ns.stock.getPosition(symbol);
        if (long > 0 && tradeStock(ns, symbol, long, "L", "sell") > 0) sold++;
        if (short > 0 && tradeStock(ns, symbol, short, "S", "sell") > 0) sold++;
    }
    ns.tprint(`${colors.green}Stopped trading and sold ${sold} holdings. You have ${ns.format.money(ns.getServerMoneyAvailable("home"))}.`);
}

/**
 * @param {NS} ns
 * @param {Tracker | null} tracker null when there is 4S data
 * @param {string} promotion
 */
function showStatus(ns, view, tracker, profit, promotion) {
    const earned = profit.realized + unrealizedProfit(view) - profit.before;
    const hours = (Date.now() - profit.since) / 3.6e6;
    // An hourly rate means nothing in the first few minutes.
    const perHour = hours > 0.25 ? ` (${ns.format.money(earned / hours)}/h)` : "";
    const color = earned >= 0 ? colors.green : colors.red;

    ns.clearLog();
    ns.print(`${colors.green}Forecasts  ${tracker ? "worked out from prices" : "4S data"}`);
    if (tracker) {
        const clock = tracker.clockChance > 0.8 ? `in ${tracker.ticksUntilFlip} ticks` : "not known yet";
        ns.print(`${colors.green}Next flip  ${clock}`);
    }
    ns.print(`${promotion.startsWith("nothing") ? colors.orange : colors.green}Promoting  ${promotion}`);
    ns.print(`${colors.green}Worth      ${ns.format.money(totalWorth(view))}`);
    ns.print(`${color}Profit     ${ns.format.money(earned)}${perHour}`);
    ns.print(" ");
    // Without 4S data this is how sure the trader is that the stock is in a rising phase.
    ns.print(`${colors.green}Stock  Side   Value      Profit     ${tracker ? "Rising?" : "Forecast"}`);
    STOCKS.forEach(({ symbol }, i) => {
        const side = view.long[i] > 0 ? LONG : view.short[i] > 0 ? SHORT : NONE;
        if (side === NONE) return;
        const shares = view.long[i] + view.short[i];
        const gain = orderProfit(view, i, side, shares);
        const paid = shares * (side === LONG ? view.longPrice[i] : view.shortPrice[i]);
        const outlook = tracker ? tracker.rising[i] : ns.stock.getForecast(symbol);
        const row = [
            symbol.padEnd(6),
            (side === LONG ? "long" : "short").padEnd(6),
            ns.format.money(saleValue(view, i, side, shares)).padEnd(10),
            ns.format.percent(paid > 0 ? gain / paid : 0).padEnd(10),
            ns.format.percent(outlook, 0),
        ];
        ns.print(`${gain >= 0 ? colors.green : colors.red}${row.join(" ")}`);
    });
}
