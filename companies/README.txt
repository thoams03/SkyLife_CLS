SkyLife company files
=====================

A company file is a plain text file ending in .json. It sets where you can be based and what you fly.

MAKING YOUR OWN
1. Copy template.json (in the "template" folder next to this file).
2. Put the copy in the "companies" folder inside your SkyLife data folder.
   SkyLife's Settings page shows where the data folder is.
3. Give it any file name ending in .json, and change the "id".
4. Edit it in a text editor such as Notepad, then restart SkyLife.

Keep your files in the data folder, not in the SkyLife program folder, so an update
does not wipe them. Keep a company's file for as long as a career uses it.

JSON RULES
- Text goes in "double quotes". Numbers do not: 8, not "8".
- Separate items with commas, with no comma after the last one.
- Every { needs a }, and every [ needs a ].
- Comments are not allowed.
- A file with a mistake is skipped. If your company does not appear, paste the file
  into a JSON checker to find the error.

THE COMPANY
id (required)        A short name of your own, such as "my_company". Two files with the
                     same id count as one company, and yours replaces the built-in one.
                     Do not change it after starting a career.
name (required)      The name shown in SkyLife.
callsign             Radio callsign, such as "MYJET".
accentColor          Company color as a hex code, such as "#3D9BFF".
homeMarket           Where the company is licensed: ["US"] or ["EU"]. Passenger flights
                     inside other countries are not offered. Other values are not
                     fully supported.
clientTypes          The kinds of client the company flies. List any of them:
                       "charter_request"   Charter
                       "jet_card"          Jet card
                       "vip_charter"       VIP charter
                       "fractional_owner"  Owner flight (fractional)
                     Leave the line out to offer all four.
domiciles (required) Airports you can be based at. Write "KTEB - Teterboro, NJ":
                     the airport code, then a space, a dash and any description.
maintenanceBases     Where aircraft are inspected. intervalHours is the flying time
(required)           between checks. The first entry's interval is used for the whole fleet.
hubs                 Share of the fleet to keep near an airport: 0.3 means 30 percent.
ownedFbos            FBOs the company runs. Chosen automatically at that airport.
preferredFbos        The FBO to pick at an airport, if it is in your list there.
fleet (required)     At least one aircraft type.

EACH AIRCRAFT IN "fleet" (all required except serviceArea)
type                 Name shown in SkyLife, such as "Citation CJ4".
icao                 ICAO type code, such as "C25C". SimBrief uses it.
category             One of: turboprop, light_jet, midsize, super_midsize, large,
                     long_range, ultra_long_range, airliner. It sets cruise speed.
serviceArea          "regional" stays on the home continent. "global" goes anywhere.
maxPax               Passenger seats.
maxRangeNm           Maximum range in nautical miles. A single leg uses at most 80 percent.
minRunwayFt          Shortest runway the aircraft is sent to, in feet.
maxZFW_lbs           Maximum zero fuel weight in pounds.
maxPayload_lbs       Maximum payload in pounds.
tails                Tail numbers, one for each aircraft: ["N100MY", "N200MY"].

Use airport codes that SkyLife knows (ICAO codes such as KTEB, EGGW or LFPB).
