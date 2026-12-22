/**
 * Prints every colour that can be used in ns.print and ns.tprint, with its number.
 * Use one like this: ns.tprint("\u001b[38;5;46mThis is green");
 *
 * Not my code - unknown origin
 *
 * @param {NS} ns
 */
export async function main(ns) {
    let table = "\n";
    for (let i = 0; i < 256; i++) {
        table += `\u001b[38;5;${i}m${String(i).padStart(3, "0")} `;
        if (i % 16 === 15) table += "\n";
    }
    ns.tprint(table);
}
