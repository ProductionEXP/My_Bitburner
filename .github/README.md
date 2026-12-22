V5---The-Bitnodes

Each Version has many scripts, the newer version the faster/better/smarter/safer 
BUT V5+ DO INCLUDE APIs THAT CAN NOT BE ACCESSED TILL FURTHER POINTS (Bitnodes)

Quick run down of each Version
### V1 
There are a lot of useful scripts in this version but there are also a few broken/useless scripts
        
### V2
All scripts here are working and have some basic connections

### V3
Folders, they help you find what scripts you are looking for all scripts work

### V4
The last stable version for Bitburner v2, in the `Old Versions` folder. Bitburner v3 removed some of the functions it uses. Final release date 5-16-2023.

### V5
Most developed (stable) version of the code, in the `V5 - Dev Branch` folder. Needs Bitburner v3.0 or newer. V5.2.0 release date 12-21-2026.

Copy the folder's contents into the game with its subfolders intact, because the scripts import from each other.
`python filemover.py <folder>` keeps another folder, such as the one your editor syncs to the game, up to date while you work.

| Script | What it does | Needs |
| --- | --- | --- |
| `Hacking/MultiSetup.js` | Roots every server it can and fills their RAM with `HG.js` workers. Name servers to use only those, and add `--restart` after levelling up. | |
| `Hacking/HG.js` | The worker. Started by `MultiSetup.js`. | |
| `Hacking/Faction-Servers.js` | Backdoors the faction servers and joins their factions. | BitNode 4 |
| `Hacking/Auto_inf.js` | Shows you which keys to press during an infiltration. | |
| `Servers/Server-Maintainer.js` | Buys, upgrades, renames, and removes servers: `--New`, `--Upgrade`, `--Rename`, `--Remove`. | |
| `Stock-Market/StockTrader.js` | Trades the whole stock market on its own, with or without 4S data. Run it with `--sell` before you install augmentations. | $5.1b for the TIX API |
| `Stock-Market/Stock-Model.js` | The maths behind `StockTrader.js`. | |
| `Darknet/Spreader.js` | Spreads over the darknet and uses the RAM there to make the trader's best stock more volatile, so that it earns more. Started by `StockTrader.js`, and uses the other scripts in `Darknet`. | TOR router and `DarkscapeNavigator.exe` |
| `Stock-Market/StockSetup.js` | Buys one stock and sells it at your money goal. | TIX API |
| `Info/Active_Stats_Log.js` | Live overview of income, stats, and progress. Shows more once you have finished BitNodes 4 and 5. | |
| `Info/scan.js` | Clickable map of the network. | |
| `Info/Color_Info.js` | Lists the text colours you can use. | |
