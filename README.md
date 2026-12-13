<div align="center">

<pre>
███████╗██╗  ██╗██╗   ██╗██╗     ██╗███████╗███████╗
██╔════╝██║ ██╔╝╚██╗ ██╔╝██║     ██║██╔════╝██╔════╝
███████╗█████╔╝  ╚████╔╝ ██║     ██║█████╗  █████╗  
╚════██║██╔═██╗   ╚██╔╝  ██║     ██║██╔══╝  ██╔══╝  
███████║██║  ██╗   ██║   ███████╗██║██║     ███████╗
╚══════╝╚═╝  ╚═╝   ╚═╝   ╚══════╝╚═╝╚═╝     ╚══════╝
</pre>

**Corporate aviation career companion for MSFS and X-Plane**

[![Version](https://img.shields.io/badge/version-1.0.0-blue?style=flat-square)](https://github.com/thoams03/SkyLife_CLS/releases)
[![Platform](https://img.shields.io/badge/platform-Windows-lightgrey?style=flat-square&logo=windows)](https://github.com/thoams03/SkyLife_CLS/releases)
[![Electron](https://img.shields.io/badge/built%20with-Electron-47848f?style=flat-square&logo=electron)](https://www.electronjs.org)

</div>

---

SkyLife gives your simulator sessions a purpose. You fly for a virtual charter company, accept missions, plan your flights through a full dispatch workflow, track them live, and build a real logbook over time.

---

## Features

- **Real dispatch workflow.** Every leg starts with a full briefing: live METAR, TAF, SIGMETs, FBO selection, and a dispatch release you actually sign off before you're cleared to fly.
- **SimBrief integration.** Pull your OFP directly into dispatch.
- **Automatic OOOI logging.** Out, Off, On, In times are captured live from your simulator as they happen. Block time and flight time are calculated automatically.
- **GPS track with altitude profile.** Every flight is recorded. Open any logbook entry and scrub through an interactive altitude chart, or pull up the full ground track on a map.
- **Landing grades.** Vertical speed and G-force at touchdown, logged and graded every time.
- **A living fleet.** Your company's other aircraft don't just sit there; they move between bases, go into maintenance, and occasionally go AOG while you're flying your own legs.
- **Rank progression.** First Officer to Chief Pilot, based on total block hours.
- **Repeat clients.** Passengers build history across flights. Fly the same client enough times and they become a familiar face.

---

## Supported Simulators

SkyLife currently works natively with MSFS (20/24) and X-Plane (11/12) out of the box. Please note the X-Plane integration has only been lightly tested and may still have some bugs and issues.

SkyLife connects automatically on launch. No manual setup beyond SimConnect (bundled with MSFS) or X-Plane's default UDP settings.

---

**Having trouble, or wondering about your data?** See [Troubleshooting and FAQ](https://github.com/thoams03/SkyLife_CLS/blob/main/TROUBLESHOOTING.md).

## Installation

No installation required.

1. Download `SkyLife-v1.0.0.zip` from the [releases page](https://github.com/thoams03/SkyLife_CLS/releases)
2. Extract into a folder of its own
3. Run `SkyLife.exe`

> **Windows SmartScreen warning:** SkyLife is not code-signed, so Windows may show "Windows protected your PC" the first time you run it. Click **More info**, then **Run anyway**. Only do this for a copy downloaded from the releases page above. The full source is in this repository if you want to check it or build it yourself.

**Check your download (optional).** Each release lists the zip's SHA-256 value. In PowerShell, from the folder you downloaded it to, run:

```powershell
Get-FileHash .\SkyLife-v1.0.0.zip -Algorithm SHA256
```

The result should match the value on the releases page, ignoring upper or lower case. If it does not, delete the file and download it again.

Data is stored in `%AppData%\SkyLife` by default. You can move it from the Settings page.

---

## First Run

Create a career on first launch. Enter your pilot's name, choose a company, aircraft type and base, and you're in. Head to Operations → accept a trip → Dispatch to brief it → fly.

Add your SimBrief Pilot ID in Settings to pull OFPs directly into Dispatch.

---

## Companies

SkyLife ships with one company, Magenta Line Jets. To add your own, copy the template from `resources/companies/template` in the app folder into the `companies` folder inside your data folder, then restart. [companies/README.txt](companies/README.txt) explains every field.

---

## Requirements

- Windows 10/11 (64-bit)
- MSFS 2020/2024 or X-Plane 11/12

---

## Source and license

Copyright (C) 2026 thoams03

SkyLife is free software under the [GNU General Public License v3.0 only](LICENSE). You can read, use, change and share it. If you share it or a changed version, you must do so under the same license and provide the source. It comes with no warranty.

**Additional permission under GPL version 3 section 7:** you may combine SkyLife with React Leaflet (`react-leaflet` and `@react-leaflet/core`, under the Hippocratic License 2.1) and convey the result, without that license's terms preventing it. All other parts remain under the GPL.

Other people's software and data are listed in [THIRD-PARTY.md](THIRD-PARTY.md).

SkyLife was built with the help of Claude.

---

<div align="center">
<sub>Built for sim pilots, by a sim pilot.</sub><br>
<sub>Blue skies and tailwinds.</sub>
</div>
