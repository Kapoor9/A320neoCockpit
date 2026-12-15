# a320neo.glb

The exterior of your own aircraft (seen in the drone view).

- **Model:** the A320 family exterior from the FlightGear **A320-family** project
  (https://github.com/legoboyvdlp/A320-family), Copyright (c) Josh Davidson, Jonathan Redpath, merspieler,
  Matthew Maring, Thorsten Herrmann, Semir Gebran, licensed under the **GNU GPL v2**. Converted with
  `tools/model/import_fg_a320neo.py` (fuselage/wings/tail/gear from `A320-216.ac` with the sharklets, CFM LEAP-1A
  engines from `CFMLEAP1A.ac`). This converted file is distributed under the same GPL v2 licence.
- **Paint:** an original livery made for this project (`tools/model/repaint_fg.py`): white body, navy belly sweep,
  blue accent line, striped navy fin. No airline or manufacturer names, logos or registrations.
- The A320neo is an Airbus aircraft design. This is an independent fan project, not affiliated with or endorsed by Airbus.

To rebuild: `python3 tools/model/repaint_fg.py <A320-family checkout>` then
`python3 tools/model/import_fg_a320neo.py <A320-family checkout>` (needs `pip install bpy`).
