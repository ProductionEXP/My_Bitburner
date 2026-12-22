/**
 * Works out the passwords of darknet servers from what the game tells about them.
 *
 * Every server is a certain model, and every model has its own kind of puzzle. This solves the ones that
 * give the answer away or leave only a few to try. The others only tell more after a wrong guess and take
 * many of those, so they are left alone.
 *
 * Nothing in here touches the game, so it costs no RAM.
 */

/** Longer lists than this take too long: servers disappear again after a while. */
const MOST_GUESSES = 120;

const EU_COUNTRIES = [
    "Austria", "Belgium", "Bulgaria", "Croatia", "Republic of Cyprus", "Czech Republic", "Denmark", "Estonia", "Finland",
    "France", "Germany", "Greece", "Hungary", "Ireland", "Italy", "Latvia", "Lithuania", "Luxembourg", "Malta",
    "Netherlands", "Poland", "Portugal", "Romania", "Slovakia", "Slovenia", "Spain", "Sweden",
];

const COMMON_PASSWORDS = ("123456 password 12345678 qwerty 123456789 12345 1234 111111 1234567 dragon 123123 baseball "
    + "abc123 football monkey letmein 696969 shadow master 666666 qwertyuiop 123321 mustang 1234567890 michael 654321 "
    + "superman 1qaz2wsx 7777777 121212 0 qazwsx 123qwe trustno1 jordan jennifer zxcvbnm asdfgh hunter buster soccer "
    + "harley batman andrew tigger sunshine iloveyou 2000 charlie robert thomas hockey ranger daniel starwars 112233 "
    + "george computer michelle jessica pepper 1111 zxcvbn 555555 11111111 131313 freedom 777777 pass maggie 159753 "
    + "aaaaaa ginger princess joshua cheese amanda summer love ashley 6969 nicole chelsea biteme matthew access yankees "
    + "987654321 dallas austin thunder taylor matrix").split(" ");

/**
 * @param {{ modelId: string, passwordHint: string, data: string, passwordLength: number }} details From ns.dnet.getServerDetails.
 * @returns {string[]} Passwords to try, or none if this model cannot be solved.
 */
export function guessPasswords({ modelId, passwordHint, data, passwordLength }) {
    let guesses = listGuesses(modelId, passwordHint, data, passwordLength);
    // The game tells the length, which rules out most of a list. Single answers can have another length on purpose.
    if (guesses.length > 1) guesses = guesses.filter((guess) => guess.length === passwordLength);
    return guesses.length <= MOST_GUESSES ? guesses : [];
}

function listGuesses(modelId, hint, data, length) {
    switch (modelId) {
        case "ZeroLogon": // There is no password.
            return [""];
        case "DeskMemo_3.1": // The hint ends with the password.
            return [hint.split(" ").at(-1)];
        case "FreshInstall_1.0": // Never changed from the factory settings.
            return ["admin", "password", "0000", "12345"];
        case "CloudBlare(tm)": // The digits, with other characters mixed in.
            return [data.replace(/\D/g, "")];
        case "Laika4": // The name of a dog.
            return ["fido", "spot", "rover", "max"];
        case "Pr0verFl0": // What is too long overwrites the password it is compared with.
            return ["x".repeat(length * 2)];
        case "PHP 5.4": // The digits, sorted.
            return arrangements(data);
        case "AccountsManager_4.2": // A number, small on easy servers.
            return countUp(0, 99);
        case "BellaCuore": { // A Roman numeral, or two that it lies between.
            const [first, last = first] = data.split(",").map(fromRoman);
            return last - first < MOST_GUESSES ? countUp(first, last) : [];
        }
        case "OctantVoxel": { // A number in another base, which can be a fraction.
            const [base, digits] = data.split(",");
            return [String(Math.round(fromBase(digits, Number(base))))];
        }
        case "MathML": { // A sum.
            const result = calculate(data);
            return Number.isFinite(result) ? [String(result)] : [];
        }
        case "PrimeTime 2": // The largest prime factor of a number.
            return [String(largestPrimeFactor(Number(data)))];
        case "110100100": // Character codes in binary.
            return [data.split(" ").map((bits) => String.fromCharCode(parseInt(bits, 2))).join("")];
        case "OrdoXenos": { // Characters combined with a mask.
            const split = data.lastIndexOf(";");
            const masks = data.slice(split + 1).split(" ").map((bits) => parseInt(bits, 2));
            return [masks.map((mask, i) => String.fromCharCode(data.charCodeAt(i) ^ mask)).join("")];
        }
        case "EuroZone Free":
            return EU_COUNTRIES;
        case "TopPass":
            return COMMON_PASSWORDS;
        default:
            return [];
    }
}

function countUp(first, last) {
    return Array.from({ length: last - first + 1 }, (_, i) => String(first + i));
}

/** Every different order of some digits. Passwords never start with a zero, unless that is all there is. */
function arrangements(digits) {
    if (digits.length > 5) return [];
    let orders = [""];
    for (const digit of digits) {
        orders = orders.flatMap((order) => Array.from({ length: order.length + 1 }, (_, i) => order.slice(0, i) + digit + order.slice(i)));
    }
    return [...new Set(orders)].filter((order) => order === "0" || !order.startsWith("0"));
}

function fromRoman(numeral) {
    const values = { I: 1, V: 5, X: 10, L: 50, C: 100, D: 500, M: 1000 };
    if (numeral === "nulla") return 0;
    return [...numeral].reduce((sum, letter, i) => {
        const value = values[letter];
        return value < (values[numeral[i + 1]] ?? 0) ? sum - value : sum + value;
    }, 0);
}

/** parseInt cannot do bases that are fractions. */
function fromBase(digits, base) {
    const [whole, fraction = ""] = digits.split(".");
    return [...whole, ...fraction].reduce((sum, digit, i) => sum + parseInt(digit, 36) * base ** (whole.length - 1 - i), 0);
}

function largestPrimeFactor(number) {
    let largest = 1;
    for (let factor = 2; factor * factor <= number; factor++) {
        while (number % factor === 0) {
            largest = factor;
            number /= factor;
        }
    }
    return Math.max(largest, number);
}

/**
 * Works out a sum such as "4 + 5 * ( 6 - 7 ) / 2". Do not use eval for this: some servers add code to
 * the sum that is meant to do harm. Everything from the first comma on is such code.
 */
function calculate(text) {
    const clean = text.replaceAll("ns.exit(),", "").split(",")[0]
        .replaceAll("ҳ", "*").replaceAll("÷", "/").replaceAll("➕", "+").replaceAll("➖", "-");
    const tokens = clean.match(/\d+\.?\d*|[-+*/()]/g) ?? [];
    let next = 0;

    const readValue = () => {
        const token = tokens[next++];
        if (token === "-") return -readValue();
        if (token !== "(") return Number(token);
        const value = readSum();
        next++; // the closing bracket
        return value;
    };
    const readProduct = () => {
        let value = readValue();
        while (tokens[next] === "*" || tokens[next] === "/") value = tokens[next++] === "*" ? value * readValue() : value / readValue();
        return value;
    };
    const readSum = () => {
        let value = readProduct();
        while (tokens[next] === "+" || tokens[next] === "-") value = tokens[next++] === "+" ? value + readProduct() : value - readProduct();
        return value;
    };
    return readSum();
}
