/**
 * The maths behind StockTrader.js. Nothing in here touches the game, so it can be tested on its own.
 *
 * How the market works in v3.0.2:
 * - Every tick, each stock goes up or down by (random number x its volatility). The random number is
 *   the same for all stocks. A forecast of 60 means a 60% chance to go up.
 * - Every 75 ticks each stock has a 45% chance to flip: a forecast of 60 becomes 40.
 * - Apart from flips, forecasts barely change. How far one is from 50 is its "strength" here.
 * - Buying and selling cost the spread and a commission. Big orders also weaken the forecast a little.
 */

const COMMISSION = 100e3;
const TICKS_PER_CYCLE = 75;
const FLIP_CHANCE = 0.45;

/** Sides of a trade. */
export const NONE = 0;
export const LONG = 1;
export const SHORT = 2;

/**
 * What the game sets up for each stock: ticker, forecast at the start, the range its volatility is
 * picked from in hundredths of a percent, and the average number of shares that weakens the forecast by 0.006.
 * @type {[string, number, number, number, number][]}
 */
const STARTING_VALUES = [
    ["ECP", 69, 40, 50, 60e3], ["MGCP", 69, 40, 50, 60e3], ["BLD", 63, 70, 80, 60e3], ["CLRK", 62, 65, 75, 60e3],
    ["OMTK", 62, 60, 70, 60e3], ["FSIG", 67, 100, 110, 60e3], ["KGI", 60, 75, 85, 60e3], ["FLCM", 66, 120, 130, 60e3],
    ["STM", 57, 80, 90, 72e3], ["DCOMM", 60, 60, 70, 72e3], ["HLS", 59, 55, 65, 72e3], ["VITA", 57, 70, 80, 72e3],
    ["ICRS", 57.5, 60, 70, 72e3], ["UNV", 60, 50, 60, 72e3], ["AERO", 56, 55, 65, 84e3], ["OMN", 54.5, 65, 75, 84e3],
    ["SLRS", 58.5, 70, 80, 84e3], ["GPH", 60.5, 55, 65, 84e3], ["NVMD", 55, 70, 80, 84e3], ["WDS", 51.5, 240, 260, 33e3],
    ["LXO", 56, 115, 135, 72e3], ["RHOC", 51, 50, 70, 93e3], ["APHE", 60, 175, 205, 60e3], ["SYSC", 53, 150, 170, 52.5e3],
    ["CTK", 54, 80, 100, 93e3], ["NTLK", 51, 200, 400, 36e3], ["OMGA", 50.5, 90, 110, 60e3], ["FNS", 49, 70, 80, 120e3],
    ["SGC", 50, 100, 275, 45e3], ["JGN", 51, 200, 350, 33.5e3], ["CTYS", 63.5, 120, 175, 48e3], ["MDYN", 58, 70, 80, 153e3],
    ["TITN", 61, 50, 70, 153e3],
];

export const STOCKS = STARTING_VALUES.map(([symbol, forecast, volatilityMin, volatilityMax, sharesPerPush]) => ({
    symbol, forecast, volatilityMin, volatilityMax, sharesPerPush,
}));

/** The price change to expect per tick, as a fraction. */
export function expectedMove(forecast, volatility) {
    const up = forecast / 100;
    // Moves are x(1+v) or /(1+v), so going up and back down again ends slightly higher.
    return (2 * up - 1) * (volatility / 2) + (1 - up) * (volatility ** 2 / 3);
}

/** How much an order weakens a forecast, in points. */
export function forecastPush(stockIndex, shares) {
    return (0.006 * shares) / STOCKS[stockIndex].sharesPerPush;
}

const clamp = (value, low, high) => Math.max(low, Math.min(high, value));

// =============================================================================================
// Judging a stock: what is holding it worth?
//
// There are two judges, one with 4S data and one without. Both have
//   volatility, strength     what they know about each stock
//   ticksLeft                ticks until the next possible flip
//   prepare(view, costs)     to be called first. "costs" is what one trade costs, as a fraction
//   value(i, side, rent)     what holding a side is worth, as a fraction of the money put in. "rent" is what
//                            that money could earn elsewhere per tick
// =============================================================================================

/** Judges stocks whose forecast is known, which takes 4S data. */
export class KnownForecasts {
    /** @param {number[]} forecasts 0 to 100 @param {number[]} volatilities as fractions @param {number} ticksLeft */
    constructor(forecasts, volatilities, ticksLeft) {
        this.volatility = volatilities;
        this.strength = forecasts.map((forecast) => Math.abs(forecast - 50));
        this.ticksLeft = ticksLeft;
        this.now = forecasts.map((forecast, i) => expectedMove(forecast, volatilities[i]));
        this.flipped = forecasts.map((forecast, i) => expectedMove(100 - forecast, volatilities[i]));
    }

    prepare(view, costs) {
        this.costs = costs;
    }

    value(i, side, rent) {
        if (side === NONE) return 0;
        const { now: { [i]: now }, flipped: { [i]: flipped }, costs: { [i]: cost }, ticksLeft } = this;
        // A short gets smaller as it wins, so it earns less than a long.
        const earns = (move) => (side === LONG ? move : -move - move ** 2);
        const lastTick = (1 - FLIP_CHANCE) * now + FLIP_CHANCE * flipped;
        // After that the position is either still good, which saves a trade, or has to go, which costs one.
        const later = (1 - FLIP_CHANCE) * clamp(earns(TICKS_PER_CYCLE * now), -cost, cost)
            + FLIP_CHANCE * clamp(earns(TICKS_PER_CYCLE * flipped), -cost, cost);
        return earns((ticksLeft - 1) * now + lastTick) - rent * ticksLeft + later;
    }
}

/** Finds out when stocks can flip, by watching for the moment that several forecasts change sides at once. */
export class FlipClock {
    constructor() {
        this.ticksLeft = TICKS_PER_CYCLE / 2;
        this.isKnown = false;
        this.last = null;
    }

    /** To be called once per tick. */
    update(forecasts) {
        const jumps = this.last === null ? 0
            : forecasts.filter((forecast, i) => Math.abs(this.last[i] - 50) > 2 && forecast > 50 !== this.last[i] > 50).length;
        if (jumps >= 3) {
            this.isKnown = true;
            this.ticksLeft = TICKS_PER_CYCLE;
        } else if (this.isKnown) {
            this.ticksLeft = this.ticksLeft > 1 ? this.ticksLeft - 1 : TICKS_PER_CYCLE;
        }
        this.last = forecasts;
    }
}

// The solved policies below use this grid for the chance that a stock is rising, evenly spaced in log odds.
const ODDS_POINTS = 33;
const ODDS_LIMIT = 6;
const ODDS_STEP = (2 * ODDS_LIMIT) / (ODDS_POINTS - 1);
const toGrid = (chance) => clamp((Math.log(chance / (1 - chance)) + ODDS_LIMIT) / ODDS_STEP, 0, ODDS_POINTS - 1);
const CHANCES = Array.from({ length: ODDS_POINTS }, (_, point) => 1 / (1 + Math.exp(ODDS_LIMIT - point * ODDS_STEP)));

/** Rents that policies are solved for. In between, two policies are blended. */
const RENTS = [0, ...Array.from({ length: 15 }, (_, step) => 3e-5 * (4e-3 / 3e-5) ** (step / 14))];

/**
 * Works out the best way to trade a stock when its strength is known but not whether it is rising
 * or falling. Every tick moves the price and so gives a hint, and waiting for hints has a value too.
 *
 * @returns {Float32Array} The value of holding each side, indexed [(ticks until a flip * points + point) * 3 + side].
 */
function solvePolicy(strength, volatility, cost, rent, canShort, clockKnown) {
    const chanceUp = (50 + strength) / 100;
    const rising = expectedMove(50 + strength, volatility);
    const falling = expectedMove(50 - strength, volatility);

    /** What one tick can do to every belief: the expected move, and where the belief goes after an up or a down move. */
    const describeTick = (flipFirst) => CHANCES.map((chance) => {
        if (flipFirst) chance = FLIP_CHANCE + (1 - 2 * FLIP_CHANCE) * chance;
        else if (!clockKnown) chance += (FLIP_CHANCE / TICKS_PER_CYCLE) * (1 - 2 * chance);
        const goesUp = chance * chanceUp + (1 - chance) * (1 - chanceUp);
        const split = (position) => { const low = Math.min(ODDS_POINTS - 2, Math.floor(position)); return [low * 3, position - low]; };
        return {
            move: chance * rising + (1 - chance) * falling,
            goesUp,
            afterUp: split(toGrid((chance * chanceUp) / goesUp)),
            afterDown: split(toGrid((chance * (1 - chanceUp)) / (1 - goesUp))),
        };
    });
    const normalTick = describeTick(false);
    const flipTick = clockKnown ? describeTick(true) : normalTick;

    const policy = new Float32Array((TICKS_PER_CYCLE + 1) * ODDS_POINTS * 3);
    // The value of being in each position, before deciding whether to change it. In the end everything is sold.
    let next = new Float64Array(ODDS_POINTS * 3);
    let current = new Float64Array(ODDS_POINTS * 3);
    for (let point = 0; point < ODDS_POINTS; point++) next[point * 3 + LONG] = next[point * 3 + SHORT] = -cost;

    for (let cycle = 0; cycle < 2; cycle++) {
        for (let ticksLeft = 1; ticksLeft <= TICKS_PER_CYCLE; ticksLeft++) {
            const tick = ticksLeft === 1 ? flipTick : normalTick;
            for (let point = 0; point < ODDS_POINTS; point++) {
                const { move, goesUp, afterUp: [up, upPart], afterDown: [down, downPart] } = tick[point];
                const later = (side) => goesUp * (next[up + side] * (1 - upPart) + next[up + 3 + side] * upPart)
                    + (1 - goesUp) * (next[down + side] * (1 - downPart) + next[down + 3 + side] * downPart);
                const none = later(NONE);
                const long = move - rent + later(LONG);
                const short = canShort ? -move - rent + later(SHORT) : -1e9;

                const at = (ticksLeft * ODDS_POINTS + point) * 3;
                policy[at + NONE] = none;
                policy[at + LONG] = long;
                policy[at + SHORT] = short;
                current[point * 3 + NONE] = Math.max(none, long - cost, short - cost);
                current[point * 3 + LONG] = Math.max(long, none - cost, short - 2 * cost);
                current[point * 3 + SHORT] = Math.max(short, none - cost, long - 2 * cost);
            }
            [next, current] = [current, next];
        }
    }
    return policy;
}

/** Judges stocks from a Tracker's beliefs, without 4S data. Keep one around: it remembers solved policies. */
export class TrackedForecasts {
    constructor(tracker) {
        this.tracker = tracker;
        this.volatility = tracker.volatility;
        this.strength = tracker.strength;
        this.ticksLeft = TICKS_PER_CYCLE;
        this.policies = STOCKS.map(() => new Map());
        this.strengths = STOCKS.map(() => 0);
        this.volatilities = STOCKS.map(() => 0);
    }

    prepare(view, costs) {
        this.costs = costs;
        this.canShort = view.canShort;
        const { tracker } = this;
        this.volatility = tracker.volatility;
        this.strength = tracker.strength;
        this.clockKnown = tracker.clockChance > 0.8;
        this.ticksLeft = this.clockKnown ? tracker.ticksUntilFlip : TICKS_PER_CYCLE;
        this.points = tracker.rising.map((chance) => toGrid(clamp(chance, 1e-3, 1 - 1e-3)));
        STOCKS.forEach((_, i) => {
            // Round, with some slack, so that small changes do not need a new policy every tick.
            if (Math.abs(tracker.strength[i] - this.strengths[i]) > 0.8) this.strengths[i] = Math.max(1, Math.round(tracker.strength[i]));
            if (Math.abs(tracker.volatility[i] / this.volatilities[i] - 1) > 0.02 || !this.volatilities[i]) {
                this.volatilities[i] = tracker.volatility[i];
                this.policies[i].clear();
            }
        });
    }

    getPolicy(i, rentIndex) {
        const costStep = Math.round(Math.log(this.costs[i]) * 6);
        const key = `${rentIndex} ${costStep} ${this.strengths[i]} ${this.clockKnown} ${this.canShort}`;
        const known = this.policies[i];
        if (!known.has(key)) {
            if (known.size >= 100) known.clear();
            known.set(key, solvePolicy(this.strengths[i], this.volatilities[i], Math.exp(costStep / 6), RENTS[rentIndex], this.canShort, this.clockKnown));
        }
        return known.get(key);
    }

    value(i, side, rent) {
        if (side === SHORT && !this.canShort) return -Infinity;
        let rentIndex = 0;
        while (rentIndex < RENTS.length - 2 && RENTS[rentIndex + 1] <= rent) rentIndex++;
        const rentPart = clamp((rent - RENTS[rentIndex]) / (RENTS[rentIndex + 1] - RENTS[rentIndex]), 0, 1);
        const lower = this.getPolicy(i, rentIndex);
        const upper = rentPart > 0 ? this.getPolicy(i, rentIndex + 1) : lower;

        const point = Math.min(ODDS_POINTS - 2, Math.floor(this.points[i]));
        const part = this.points[i] - point;
        const at = (this.ticksLeft * ODDS_POINTS + point) * 3 + side;
        const read = (policy) => policy[at] * (1 - part) + policy[at + 3] * part;
        return read(lower) * (1 - rentPart) + read(upper) * rentPart;
    }
}

// =============================================================================================
// Deciding what to buy and sell
// =============================================================================================

/**
 * @typedef {object} View Everything about the market that can be seen. Lists have one entry per stock.
 * @property {number[]} price
 * @property {number[]} spread One-way, as a fraction.
 * @property {number[]} maxShares
 * @property {number[]} long Shares held.
 * @property {number[]} short Shares held short.
 * @property {number[]} shortPrice Average price those were shorted at.
 * @property {number} money That may be spent.
 * @property {boolean} canShort
 * @property {number} maxPart The largest part of everything that may go into one stock, 0 to 1.
 */

/** The price at which a share is bought or sold. For what selling a short pays, see saleValue. */
export function sharePrice(view, i, side, buying) {
    const isAsk = (side === LONG) === buying;
    return view.price[i] * (isAsk ? 1 + view.spread[i] : 1 - view.spread[i]);
}

/** The money that selling pays, after commission. */
export function saleValue(view, i, side, shares) {
    const price = sharePrice(view, i, side, false);
    return shares * (side === LONG ? price : 2 * view.shortPrice[i] - price) - COMMISSION;
}

const heldSide = (view, i) => (view.long[i] > 0 ? LONG : view.short[i] > 0 ? SHORT : NONE);

/** Money plus what all shares would pay if they were sold now. */
export function totalWorth(view) {
    return STOCKS.reduce((sum, _, i) => {
        const side = heldSide(view, i);
        return side === NONE ? sum : sum + saleValue(view, i, side, view.long[i] + view.short[i]);
    }, view.money);
}

/** Orders smaller than this are not worth their commission. */
const SMALLEST_ORDER = 20 * COMMISSION;
/** A forecast that one of our own orders weakened is counted as a loss for this many ticks. */
const WEAR_TICKS = 100;

/**
 * Decides what to trade. It looks for the rent at which there is just enough money for every stock
 * that is worth more than that, so money always goes to where it earns the most after costs.
 *
 * @param {View} view
 * @param {KnownForecasts | TrackedForecasts} judge
 * @returns {{ i: number, side: number, shares: number }[]} Orders, sales first. Sales have negative shares.
 */
export function planOrders(view, judge) {
    const worth = totalWorth(view);
    const stocks = STOCKS.map(({ sharesPerPush }, i) => {
        const price = view.price[i];
        const held = heldSide(view, i);
        const owned = view.long[i] + view.short[i];
        const value = held === NONE ? 0 : saleValue(view, i, held, owned) + COMMISSION;
        // The limit only applies to buying. Shares that have grown past it are winners, so those are kept.
        const maxShares = Math.min(view.maxShares[i], Math.floor((worth * view.maxPart) / price));
        // What one trade of a full position costs, including how much it weakens the forecast. That stops at a strength of 5.
        const size = Math.max(1, maxShares * price);
        const worn = Math.min((0.006 * maxShares) / sharesPerPush, Math.max(0, judge.strength[i] - 5));
        const cost = view.spread[i] + COMMISSION / size + (worn / 100) * judge.volatility[i] * WEAR_TICKS;
        // A short that has won ties up more money than it has at work. Selling and shorting again puts all of it to work.
        const atWork = owned * price;
        const tied = held === SHORT ? Math.max(1, value / atWork) : 1;
        const regrowth = held === SHORT ? Math.min(value, maxShares * price) / atWork : 1;
        return { i, price, held, owned, value, maxShares, cost, tied, regrowth };
    });
    judge.prepare(view, stocks.map(({ cost }) => cost));

    /** Which side of a stock is worth buying at this rent, and whether to keep what is held. */
    const decide = ({ i, held, cost, tied, regrowth }, rent) => {
        const none = judge.value(i, NONE, rent);
        const long = judge.value(i, LONG, rent) - none;
        const short = view.canShort ? judge.value(i, SHORT, rent) - none : -Infinity;
        const gain = Math.max(long, short) - cost;
        const buy = gain <= 0 ? NONE : long >= short ? LONG : SHORT;
        if (held === NONE) return { buy, gain, keep: false, keepGain: 0 };

        const stay = (held === LONG ? long : short) - (tied - 1) * rent * judge.ticksLeft;
        const reverse = (held === LONG ? short : long) - 2 * cost;
        const reopen = tied > 1 ? Math.max(0, gain) * regrowth - cost : -Infinity;
        const keepGain = stay - Math.max(-cost, reverse, reopen);
        return { buy, gain, keep: keepGain >= 0, keepGain };
    };
    const decideAll = (rent) => stocks.map((stock) => decide(stock, rent));
    const moneyNeeded = (decisions) => stocks.reduce((sum, { held, owned, value, price, maxShares }, i) => {
        const { buy, keep } = decisions[i];
        const more = buy !== NONE && (!keep || buy === held) ? Math.max(0, maxShares - (keep ? owned : 0)) * price : 0;
        return sum + (keep ? value : 0) + more;
    }, 0);

    // With `low` there is slightly too much to buy, with `high` slightly too little.
    let low = 0;
    let high = 0;
    if (moneyNeeded(decideAll(0)) > worth) {
        high = 0.05;
        for (let step = 0; step < 16; step++) {
            const middle = (low + high) / 2;
            if (moneyNeeded(decideAll(middle)) > worth) low = middle;
            else high = middle;
        }
    }
    const strict = decideAll(high);
    const loose = decideAll(low);

    const orders = [];
    const wanted = [];
    const borderlineWanted = [];
    const borderlineHeld = [];
    let cash = view.money;
    const sell = ({ i, held, owned, value }, shares) => {
        orders.push({ i, side: held, shares: -shares });
        cash += (value * shares) / owned - COMMISSION;
    };
    for (const stock of stocks) {
        const { i, held, owned, maxShares } = stock;
        const { buy, gain, keep, keepGain } = strict[i];
        let left = owned;
        if (left > 0 && !keep) {
            if (loose[i].keep && (buy === NONE || buy === held)) {
                borderlineHeld.push({ stock, keepGain });
            } else {
                sell(stock, left);
                left = 0;
            }
        }
        const room = maxShares - left;
        const fits = (side) => side !== NONE && room > 0 && (left === 0 || side === held);
        if (fits(buy)) wanted.push({ stock, side: buy, room, gain });
        else if (fits(loose[i].buy)) borderlineWanted.push({ stock, side: loose[i].buy, room, gain: loose[i].gain });
    }
    wanted.sort((a, b) => b.gain - a.gain);
    borderlineWanted.sort((a, b) => b.gain - a.gain);
    borderlineHeld.sort((a, b) => a.keepGain - b.keepGain);

    // Pay for clearly better stocks with the borderline ones, worst first.
    const needed = wanted.reduce((sum, { stock, side, room }) => sum + room * sharePrice(view, stock.i, side, true) + COMMISSION, 0);
    for (const { stock } of borderlineHeld) {
        if (cash >= needed) break;
        if (wanted.some((other) => other.stock === stock)) continue;
        const perShare = stock.value / stock.owned;
        const shares = Math.min(stock.owned, Math.ceil((needed - cash + COMMISSION) / perShare));
        sell(stock, (stock.owned - shares) * perShare < SMALLEST_ORDER ? stock.owned : shares);
    }

    for (const { stock, side, room } of [...wanted, ...borderlineWanted]) {
        const price = sharePrice(view, stock.i, side, true);
        const shares = Math.floor(Math.min(room, (cash - COMMISSION) / price));
        if (shares * price < SMALLEST_ORDER) continue;
        // Money that is left over earns nothing, so this only has to beat its own costs.
        const idle = decide(stock, 0);
        if (idle.buy !== side || idle.gain <= (2 * COMMISSION) / (shares * price)) continue;
        orders.push({ i: stock.i, side, shares });
        cash -= shares * price + COMMISSION;
    }
    return orders;
}

/**
 * Picks the holding that gains the most from being promoted on the darknet once more. Every promotion of the
 * same stock helps less than the one before, so with many holdings it pays to take turns.
 *
 * @param {View} view
 * @param {KnownForecasts | TrackedForecasts} judge That planOrders was called with.
 * @returns {number} -1 if nothing is held.
 */
export function chooseToPromote(view, judge) {
    let best = -1;
    let most = 0;
    STOCKS.forEach(({ volatilityMin, volatilityMax }, i) => {
        const income = (view.long[i] + view.short[i]) * view.price[i] * expectedMove(50 + judge.strength[i], judge.volatility[i]);
        if (income <= 0) return;
        // The game makes the volatility 1 + (1 - e^(-0.001 n)) + 2 (1 - e^(-0.00015 n)) times as high after n promotions.
        // It does not tell n, but it follows from how much higher the volatility is than it usually would be.
        const times = judge.volatility[i] / ((volatilityMin + volatilityMax) / 2e4);
        let [low, high] = [0, 60000];
        for (let step = 0; step < 20; step++) {
            const middle = (low + high) / 2;
            if (3 - Math.exp(-0.001 * middle) - 2 * Math.exp(-0.00015 * middle) < times - 1) low = middle;
            else high = middle;
        }
        const oneMore = 0.001 * Math.exp(-0.001 * low) + 0.0003 * Math.exp(-0.00015 * low);
        const gain = (income / Math.max(1, times)) * oneMore;
        if (gain > most) [best, most] = [i, gain];
    });
    return best;
}

// =============================================================================================
// Working out forecasts from prices
// =============================================================================================

// Beliefs about a forecast are kept as chances for 50 ranges of 2 points each: 0-2, 2-4, ... 98-100.
const RANGES = 50;
const RANGE_SIZE = 100 / RANGES;
const MIDDLES = Array.from({ length: RANGES }, (_, range) => (range + 0.5) * RANGE_SIZE);

/** How far a forecast wanders in one tick, when the price moves by this fraction. */
function wander(strength, move) {
    if (strength <= 1) return 1;
    return strength * move * (strength < 5 ? 10 : 1);
}

/**
 * Works out all volatilities from a single tick. Every stock moves by the same random part of its
 * volatility, and volatilities are whole hundredths of a percent, so only one answer fits. Up to a third
 * of the stocks may not fit, because promoting a stock on the darknet raises its volatility.
 * @returns {number[] | null} null if nothing fits.
 */
export function solveVolatilities(moves) {
    let best = { misfits: Infinity, error: Infinity, unit: 0 };
    // ECP and MGCP have the narrowest ranges, so there are only a few answers to try. Two, in case one is promoted.
    for (const reference of [0, 1]) {
        for (let guess = STOCKS[reference].volatilityMin; guess <= STOCKS[reference].volatilityMax; guess++) {
            const unit = moves[reference] / guess;
            let misfits = 0;
            let error = 0;
            moves.forEach((move, i) => {
                const { volatilityMin, volatilityMax } = STOCKS[i];
                const value = move / unit;
                const distance = Math.abs(value - Math.round(value));
                if (distance > 1e-3 || Math.round(value) < volatilityMin || Math.round(value) > volatilityMax) misfits++;
                else error += distance;
            });
            if (misfits < best.misfits || (misfits === best.misfits && error < best.error)) best = { misfits, error, unit };
        }
    }
    if (best.misfits > STOCKS.length / 3) return null;
    return moves.map((move) => {
        const value = move / best.unit;
        const rounded = Math.round(value);
        return (Math.abs(value - rounded) <= 1e-3 ? rounded : value) / 1e4;
    });
}

/**
 * Follows prices and works out how likely each stock is to be rising, and when the next flip can
 * come. All stocks can only flip at the same moment, so together they give the clock away.
 */
export class Tracker {
    /** @param {number[][]} beliefs @param {number} ticksUntilFlip 0 if unknown */
    constructor(beliefs, ticksUntilFlip = 0) {
        const start = beliefs.map((belief) => Float64Array.from(belief));
        this.volatility = STOCKS.map(({ volatilityMin, volatilityMax }) => (volatilityMin + volatilityMax) / 2e4);
        this.volatilitySolved = false;
        this.ticks = 0;
        // One theory for every tick at which the first flip could have come. Until then they all agree, so
        // those that are still waiting share one set of beliefs.
        this.waiting = ticksUntilFlip > 0 ? null : { weight: 1, beliefs: start };
        this.theories = ticksUntilFlip > 0 ? [{ weight: 1, ticksUntilFlip, beliefs: start }] : [];
        this.summarize();
    }

    /** For a market that was created just now: the forecasts are known. */
    static forNewMarket() {
        return new Tracker(STOCKS.map(({ forecast }) => Tracker.beliefAt([[forecast, 1]])));
    }

    /**
     * For a market that has been running for a while: any stock may have flipped, and the strengths have slowly drifted.
     * @param {number} age in ticks. A rough guess is enough
     */
    static forOldMarket(age) {
        return new Tracker(STOCKS.map(({ forecast, volatilityMin, volatilityMax }) => {
            const strength = Math.abs(forecast - 50);
            // Measured in simulated markets: the more volatile a stock is, the faster it drifts.
            const drift = clamp(3.7 * ((volatilityMin + volatilityMax) / 2e4) * Math.sqrt(age), 1, 15);
            // The weakest ones change the most: they end up around 5 or more.
            const [center, width] = [Math.max(5.5, strength), strength < 5 ? Math.max(3, drift) : drift];
            const belief = MIDDLES.map((middle) => Math.exp(-0.5 * ((Math.abs(middle - 50) - center) / width) ** 2));
            const sum = belief.reduce((a, b) => a + b, 0);
            return belief.map((chance) => chance / sum);
        }));
    }

    /** Spreads chances over the two nearest ranges. */
    static beliefAt(points) {
        const belief = new Array(RANGES).fill(0);
        for (const [forecast, chance] of points) {
            const position = clamp(forecast / RANGE_SIZE - 0.5, 0, RANGES - 1);
            const low = Math.min(RANGES - 2, Math.floor(position));
            belief[low] += chance * (1 - (position - low));
            belief[low + 1] += chance * (position - low);
        }
        return belief;
    }

    /** Learns from one tick. Returns false if the prices cannot be one tick apart. */
    update(before, after) {
        const ratios = after.map((price, i) => price / before[i]);
        const wentUp = ratios.map((ratio) => ratio > 1);
        const moves = ratios.map((ratio) => (ratio > 1 ? ratio : 1 / ratio) - 1);
        if (!this.updateVolatility(moves)) return false;

        this.ticks++;
        const theories = this.theories;
        for (const theory of theories) {
            if (--theory.ticksUntilFlip > 0) continue;
            theory.beliefs.forEach((belief) => Tracker.flip(belief));
            theory.ticksUntilFlip = TICKS_PER_CYCLE;
        }
        if (this.waiting) {
            // The first flip is equally likely at each of the first 75 ticks. Split off the theory that it is this one.
            const chance = 1 / (TICKS_PER_CYCLE + 1 - this.ticks);
            const beliefs = this.waiting.beliefs.map((belief) => belief.slice());
            beliefs.forEach((belief) => Tracker.flip(belief));
            theories.push({ weight: this.waiting.weight * chance, ticksUntilFlip: TICKS_PER_CYCLE, beliefs });
            this.waiting = chance < 1 ? { weight: this.waiting.weight * (1 - chance), beliefs: this.waiting.beliefs } : null;
        }

        const all = this.waiting ? [...theories, this.waiting] : theories;
        const scores = all.map((theory) => Math.log(theory.weight)
            + theory.beliefs.reduce((sum, belief, i) => sum + Tracker.learn(belief, wentUp[i], moves[i]), 0));
        const top = Math.max(...scores);
        const total = scores.reduce((sum, score) => sum + Math.exp(score - top), 0);
        all.forEach((theory, k) => { theory.weight = Math.exp(scores[k] - top) / total; });
        if (this.waiting && this.waiting.weight < 1e-5) this.waiting = null;
        this.theories = theories.filter((theory) => theory.weight >= 1e-5);
        this.summarize();
        return true;
    }

    /** Checks that all moves fit one tick, and notices when the darknet has changed a volatility. */
    updateVolatility(moves) {
        if (!this.volatilitySolved) {
            const solved = solveVolatilities(moves);
            if (solved === null) return true;
            this.volatility = solved;
            this.volatilitySolved = true;
            return true;
        }
        const shares = moves.map((move, i) => move / this.volatility[i]);
        const typical = [...shares].sort((a, b) => a - b)[Math.floor(shares.length / 2)];
        const changed = shares.map((size, i) => Math.abs(size - typical) * this.volatility[i] > 1e-9);
        // Every stock that was promoted lately changes at a possible flip, but after a skipped tick nearly all of them do.
        if (changed.filter(Boolean).length > STOCKS.length / 2) return false;
        this.volatility = this.volatility.map((value, i) => (changed[i] && typical > 0 ? moves[i] / typical : value));
        return true;
    }

    /** Allows for a possible flip. */
    static flip(belief) {
        for (let low = 0, high = RANGES - 1; low < high; low++, high--) {
            const [a, b] = [belief[low], belief[high]];
            belief[low] = (1 - FLIP_CHANCE) * a + FLIP_CHANCE * b;
            belief[high] = (1 - FLIP_CHANCE) * b + FLIP_CHANCE * a;
        }
    }

    /** Weighs a belief by what the price did, then lets the forecast wander. Returns the log of how likely the move was. */
    static learn(belief, wentUp, move) {
        let likelihood = 0;
        for (let range = 0; range < RANGES; range++) {
            belief[range] *= wentUp ? MIDDLES[range] / 100 : 1 - MIDDLES[range] / 100;
            likelihood += belief[range];
        }
        const wandered = new Float64Array(RANGES);
        for (let range = 0; range < RANGES; range++) {
            const chance = belief[range] / likelihood;
            const step = wander(Math.abs(MIDDLES[range] - 50), move);
            const leaves = Math.min(0.5, step ** 2 / (2 * RANGE_SIZE ** 2));
            wandered[range] += chance * (1 - 2 * leaves);
            wandered[Math.max(0, range - 1)] += chance * leaves;
            wandered[Math.min(RANGES - 1, range + 1)] += chance * leaves;
        }
        belief.set(wandered);
        return Math.log(likelihood);
    }

    /** One of our own orders pushed this forecast towards 50. That stops at a strength of 5. */
    push(i, points) {
        for (const { beliefs } of this.waiting ? [...this.theories, this.waiting] : this.theories) {
            beliefs[i].set(Tracker.beliefAt(MIDDLES.map((middle, range) => {
                const strength = Math.abs(middle - 50);
                const pushed = strength > 5 ? Math.max(5, strength - points) : strength;
                return [50 + Math.sign(middle - 50) * pushed, beliefs[i][range]];
            })));
        }
        this.summarize();
    }

    /** Combines all theories into the numbers that are used to trade. */
    summarize() {
        const all = this.waiting ? [...this.theories, this.waiting] : this.theories;
        const likeliest = all.reduce((best, theory) => (theory.weight > best.weight ? theory : best));
        /** How sure the clock is, and the ticks until the next possible flip if it is right. */
        this.clockChance = likeliest === this.waiting ? 0 : likeliest.weight;
        this.ticksUntilFlip = likeliest.ticksUntilFlip ?? 0;
        /** The chance that each stock is more likely to go up than down. */
        this.rising = STOCKS.map(() => 0);
        this.strength = STOCKS.map(() => 0);
        for (const { weight, beliefs } of all) {
            beliefs.forEach((belief, i) => belief.forEach((chance, range) => {
                if (range >= RANGES / 2) this.rising[i] += weight * chance;
                this.strength[i] += weight * chance * Math.abs(MIDDLES[range] - 50);
            }));
        }
    }

    /** A short version to save, so that a restart does not have to learn everything again. */
    toSave() {
        const round = (value) => Number(value.toFixed(4));
        return {
            ticksUntilFlip: this.clockChance > 0.8 ? this.ticksUntilFlip : 0,
            rising: this.rising.map(round),
            strength: this.strength.map(round),
            volatility: this.volatilitySolved ? this.volatility : null,
        };
    }

    static fromSave({ ticksUntilFlip, rising, strength, volatility }) {
        const tracker = new Tracker(
            strength.map((value, i) => Tracker.beliefAt([[50 + value, rising[i]], [50 - value, 1 - rising[i]]])), ticksUntilFlip);
        if (volatility) {
            tracker.volatility = volatility;
            tracker.volatilitySolved = true;
        }
        return tracker;
    }

    /** For when an unknown number of ticks was missed: the strengths still hold, but directions do not. */
    static afterGap(saved) {
        const tracker = Tracker.fromSave({ ...saved, ticksUntilFlip: 0, rising: saved.rising.map(() => 0.5) });
        // Promotions may have worn off in the meantime, so work the volatilities out again.
        tracker.volatilitySolved = false;
        return tracker;
    }
}
