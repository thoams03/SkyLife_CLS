# SkyLife Troubleshooting and FAQ

**Jump to:** [Install and startup](#install-and-startup) · [Troubleshooting](#troubleshooting) · [Common questions](#common-questions) · [Your data and privacy](#your-data-and-privacy) · [Reporting a bug](#reporting-a-bug)

---

## Install and startup

### Windows says "Windows protected your PC"

SkyLife is not code-signed. Click **More info**, then **Run anyway**.

> [!IMPORTANT]
> Only do this for a copy downloaded from the [releases page](https://github.com/thoams03/SkyLife_CLS/releases).

### The app will not start from the zip

Extract the whole zip into its own folder first, then run `SkyLife.exe` from there.

### Windows Firewall asks for access

SkyLife only listens for your simulator on your own PC, so it does not need to accept connections from your network.

---

## Troubleshooting

### My sim won't connect

Sim connection is automatic. Restart SkyLife and make sure you've started a flight. If the issue persists, [report it](#reporting-a-bug) and we will look into it.

### Live flight is locked

Live flight tracking is intentionally locked when you haven't completed all preflight actions. Accept a trip and sign its release in **Dispatch**.

### There is no "Complete and log flight" button

Come to a stop and shut the engines down.

### Times or track were recorded before my flight began

Sometimes, the simulator sends data before a flight is started. We have done our best to block that data, but it may still get through. Press **Reset flight state** on Live flight to reset tracking and time tracking.

### I get no flight offers

Loosen your filters, especially scenery airports only, or use **Request a trip**.

### SimBrief plan will not pull

Check the Pilot ID in **Settings**, and generate the plan on the SimBrief website first.

---

## Common questions

### Why are there no FBOs listed?

SkyLife does not ship with any FBOs listed. You can add as many as you like to any airport from **Dispatch** or **Settings**.

### Why is my assigned aircraft at another airport?

If no aircraft of the selected type is available at your departure airport, you will be offered one based elsewhere.

### How do I add my own company?

1. Open the `companies` folder inside your data folder.
2. Read `README.txt`, which explains every field.
3. Copy `template\template.json` into the `companies` folder and edit the copy.
4. Restart SkyLife to show the new company.

### How do I move my data?

Use **Settings → Move folder** and pick an empty folder. The original `skylife.db` stays in the old place as a copy.

### How do I back up my career?

Close SkyLife and copy your data folder somewhere safe.

### How do I restore a backup?

SkyLife keeps daily `.bak` copies of the database in your data folder. To restore one:

1. Close SkyLife.
2. Rename `skylife.db` to something else, such as `skylife.db.old`.
3. Rename the backup to `skylife.db`.
4. Start SkyLife.

### How do I remove SkyLife completely?

Delete the app folder, `%AppData%\SkyLife`, and your data folder if you moved it.

> [!WARNING]
> This deletes your career. Copy your data folder first if you might want it back.

---

## Your data and privacy

**Your career stays with you.** SkyLife has no accounts, no tracking and no servers of its own, and it never sends anything to its developer.

Your pilot profile, logbook, flight tracks, settings, FBO lists and custom companies are saved only on your PC, in `%AppData%\SkyLife` or the data folder you chose. Your simulator is read on your own PC.

### What goes online

To show live weather and maps, and to work with SimBrief, SkyLife contacts the services below. Each one gets only what it needs for the request, though like any website it can also see your IP address.

| Service | Used for | What is sent |
|---|---|---|
| **NOAA / National Weather Service**<br>`aviationweather.gov`<br>`tgftp.nws.noaa.gov` | Weather, winds and SIGMETs | Airport codes, or the map area around your route |
| **VATSIM**<br>`metar.vatsim.net` | Backup weather report | An airport code |
| **NOAA NCEI**<br>`ncei.noaa.gov` | Weather station list | Only the download request |
| **OpenFreeMap**<br>`tiles.openfreemap.org` | Map background | The map area you are viewing |
| **Iowa Environmental Mesonet** | Weather radar on the map | The map area you are viewing |
| **OurAirports** (on GitHub) | Airport data updates, when you ask for one | Only the download request |
| **SimBrief** (optional) | **Open SimBrief**, in your web browser | Departure, destination, aircraft type and passenger count |
| **SimBrief** (optional) | **Pull Latest OFP** | Your SimBrief Pilot ID |

---

## Reporting a bug

[Open an issue](https://github.com/thoams03/SkyLife_CLS/issues) and include:

- The SkyLife version, shown on the home screen
- Your simulator and aircraft
- What you did, what you expected and what happened
- A screenshot, if it helps

> [!NOTE]
> Check screenshots for personal details before posting them.

For help and community, [join the Discord](https://discord.gg/RYBxxGyYZD).
