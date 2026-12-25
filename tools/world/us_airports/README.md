# US airports from FlightGear data

Makes `src/world/apt/k???.js`.

Sources (put them in one working folder and run the scripts there):
- `apt.dat.gz` from FlightGear's fgdata (`Airports/apt.dat.gz`): painted taxi lines, jet bridges, pavement. GPL-2.0-or-later.
- the groundnet and jetway files from the TerraSync / terraGIT scenery: gates and airlines. GPL-2.0-or-later.
- runway ends, lengths and elevations: OurAirports (public domain), already in `vendor/geo/airports.json`.

Order: `parse.py` (reads apt.dat), `gen.py` (uses `conv.py`; joins the lines into a taxi network that meets the runways on
their centrelines, places the gates, buildings, holding points and frequencies), `fence.py` (the airport's outline).

Then `node tools/world/test_traffic.mjs KMIA 1.5 none 1` runs traffic there and counts faults, and
`node tools/test/atc.mjs KMIA 1` flies a whole visit through the controllers.
