/**
 * Raises the volatility of the stock that StockTrader.js earns the most with, so that it earns more.
 * Started by Spreader.js. The trader says through a port which stock to promote.
 *
 * Args: port number
 *
 * @param {NS} ns
 */
export async function main(ns) {
    const port = Number(ns.args[0]);
    while (true) {
        const symbol = ns.port.peek(port);
        if (symbol === "STOP") return;
        if (symbol === "NULL PORT DATA") await ns.sleep(2000);
        else await ns.dnet.promoteStock(symbol);
    }
}
