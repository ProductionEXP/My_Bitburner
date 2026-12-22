// https://github.com/alainbryden/bitburner-scripts/blob/main/scan.js - Not my code
/**
 * Prints a map of the network in the terminal. Click a server to connect to it, or [backdoor] to
 * connect and install a backdoor. "@" marks a coding contract.
 *
 * @param {NS} ns
 */
export async function main(ns) {
    // Give the terminal time to print the command first, so that the map appears below it.
    await ns.sleep(100)

    const factionServers = ["CSEC", "avmnite-02h", "I.I.I.I", "run4theh111z", "w0r1d_d43m0n", "fulcrumassets"],
        css = `    <style id="scanCSS">
        .serverscan {white-space:pre; color:#ccc; font:14px monospace; line-height: 16px; }
        .serverscan .server {color:#080;cursor:pointer;text-decoration:underline}
        .serverscan .faction {color:#088}
        .serverscan .rooted {color:#6f3}
        .serverscan .rooted.faction {color:#0ff}
        .serverscan .rooted::before {color:#6f3}
        .serverscan .hack {display:inline-block; font:12px monospace}
        .serverscan .red {color:red;}
        .serverscan .green {color:green;}
        .serverscan .backdoor {color:#6f3; font:12px monospace}
        .serverscan .backdoor > a {cursor:pointer; text-decoration:underline;}
        .serverscan .cct {color:#0ff;}
    </style>`,
        doc = eval("document"),
        terminalInsert = html => doc.getElementById("terminal").insertAdjacentHTML('beforeend', `<li>${html}</li>`),
        setNavCommand = async inputValue => {
            // Look the input up on every click: the game replaces it whenever you leave the terminal page.
            const terminalInput = doc.getElementById("terminal-input"),
                handlers = Object.keys(terminalInput).find(key => key.startsWith("__reactProps"))
            terminalInput.value = inputValue
            terminalInput[handlers].onChange({ target: terminalInput })
            terminalInput.focus()
            await terminalInput[handlers].onKeyDown({ key: 'Enter', preventDefault: () => 0 })
        },
        myHackLevel = ns.getHackingLevel(),
        serverInfo = (serverName) => {
            return ns.getServer(serverName)
        },
        createServerEntry = serverName => {
            let server = serverInfo(serverName),
                requiredHackLevel = server.requiredHackingSkill,
                rooted = server.hasAdminRights,
                canHack = requiredHackLevel <= myHackLevel,
                shouldBackdoor = !server?.backdoorInstalled && canHack && serverName != 'home' && rooted && !server.purchasedByPlayer,
                contracts = ns.ls(serverName, ".cct")

            return `<span id="${serverName}">`
                + `<a class="server${factionServers.includes(serverName) ? " faction" : ""}`
                + `${rooted ? " rooted" : ""}">${serverName}</a>`
                + (server.purchasedByPlayer ? '' : ` <span class="hack ${(canHack ? 'green' : 'red')}">(${requiredHackLevel})</span>`)
                + `${(shouldBackdoor ? ' <span class="backdoor">[<a>backdoor</a>]</span>' : '')}`
                + ` ${contracts.map(c => `<span class="cct" title="${c}">@</span>`).join("")}`
                + "</span>"
        },
        buildOutput = (parent = servers[0], prefix = ["\n"]) => {
            let output = prefix.join("") + createServerEntry(parent)
            for (let i = 0; i < servers.length; i++) {
                if (parentByIndex[i] != parent) continue
                let newPrefix = prefix.slice()
                const appearsAgain = parentByIndex.slice(i + 1).includes(parentByIndex[i]),
                    lastElementIndex = newPrefix.length - 1

                newPrefix.push(appearsAgain ? "├╴" : "└╴")

                newPrefix[lastElementIndex] = newPrefix[lastElementIndex].replace("├╴", "│ ").replace("└╴", "  ")
                output += buildOutput(servers[i], newPrefix)
            }

            return output
        },
        ordering = (serverA, serverB) => {
            let orderNumber = ns.scan(serverA).length - ns.scan(serverB).length
            orderNumber = orderNumber != 0 ? orderNumber
                : Number(serverInfo(serverB).purchasedByPlayer) - Number(serverInfo(serverA).purchasedByPlayer)
            orderNumber = orderNumber != 0 ? orderNumber
                : serverA.slice(0, 2).toLowerCase().localeCompare(serverB.slice(0, 2).toLowerCase())

            return orderNumber
        }

    if (!doc.getElementById("terminal")) {
        ns.tprint("Open the terminal page, then run this script again.")
        return
    }
    doc.getElementById("scanCSS")?.remove()
    doc.head.insertAdjacentHTML('beforeend', css)
    let servers = ["home"],
        parentByIndex = [""],
        routes = { home: "home" }
    for (let server of servers)
        for (let oneScanResult of ns.scan(server).sort(ordering))
            if (!servers.includes(oneScanResult)) {
                const backdoored = serverInfo(oneScanResult)?.backdoorInstalled
                servers.push(oneScanResult)
                parentByIndex.push(server)
                routes[oneScanResult] = backdoored ? "connect " + oneScanResult : routes[server] + ";connect " + oneScanResult
            }

    terminalInsert(`<div class="serverscan new">${buildOutput()}</div>`)
    const list = doc.getElementById("terminal")
    list.scrollTop = list.scrollHeight
    doc.querySelectorAll(".serverscan.new .server").forEach(serverEntry => serverEntry
        .addEventListener('click', setNavCommand.bind(null, routes[serverEntry.childNodes[0].nodeValue])))
    doc.querySelectorAll(".serverscan.new .backdoor").forEach(backdoorButton => backdoorButton
        .addEventListener('click', setNavCommand.bind(null, routes[backdoorButton.parentNode.childNodes[0].childNodes[0].nodeValue] + ";backdoor")))
    doc.querySelector(".serverscan.new").classList.remove("new")
}