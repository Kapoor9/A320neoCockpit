# A320neo Cockpit

A realistic, interactive Airbus A320neo cockpit for the browser.

## Status

**Stage 1 — Audio (done):** sound test board at `sound-test.html`.
**Stage 3 — First look:** the 3D flight deck at `cockpit.html` (layout and camera; detail comes next).

| Stage | What | Status |
|---|---|---|
| 1 | Audio engine and all sounds | Done |
| 2 | Research and master checklist | Done (`docs/master-checklist.md`) |
| 3 | 3D cockpit and game-style camera | In progress — layout and camera done |
| 4 | Interactive panels and lighting | |
| 5 | Systems logic, startup, ECAM | |
| 6 | PFD, ND, FCU, autopilot | |
| 7 | MCDU / FMS (worldwide airports) | |
| 8 | Polish and testing | |

## Run it locally

Any static server works, e.g. `python3 -m http.server` in this folder, then open
`http://localhost:8000/sound-test.html`.

## Folders

- `src/cockpit/` — the 3D flight deck: dimensions (`dims.js`), geometry (`build.js`), camera (`camera.js`)
- `vendor/three/` — the Three.js 3D library (MIT licence)
- `src/audio/` — the audio engine (ambience, engines, APU, warnings, clicks) and the VHF radio: background traffic
  (`atcPhrases.js`), the controller you talk to (`atcBrain.js`, push-to-talk `atcPilot.js`), the radio sound and
  playback (`radio.js`), the voice (`ttsWorker.js`)
- `src/world/` — the world outside: Delhi IGI (`airport.js`: the real runway ends, a taxiway network with holding
  points, stands at Terminal 3 and Terminal 1, roads; shared with ATC so taxi clearances follow real routes),
  runways and taxiways with ICAO markings drawn per pixel (`pavement.js`), airfield lighting incl. approach lights and
  PAPI (`lights.js`), terminals, tower, city, trees, roads, fence, signs (`scenery.js`), traffic with one-way taxi
  flows, runway clearance and spacing, and cars (`traffic.js`), and your aircraft on the ground (`ownship.js`):
  thrust from N1, brakes, parking brake, nose-wheel steering, push-back tug.
  Keys: Q / A thrust levers · B brakes · Shift+B parking brake · Z / X steer · P push-back · SPACE radio
- `vendor/tts/` — the in-browser radio voice: Piper en_GB-vctk-medium (109 speakers of many accents; blends of two
  speakers give every crew a voice of its own), weights stored as float16, the speaker as an input vector (rebuild with
  `tools/audio/atc/pack_piper.py`); onnxruntime-web and phonemizer.js. It runs on the processor alone (no graphics
  card), several times faster than real time on one core, so it can say anything the moment it is needed
- Speech recognition of your radio calls runs in the browser (`src/audio/sttWorker.js`): NVIDIA Parakeet Unified 0.6B (663 MB, fetched once
  from Hugging Face and kept by the browser), steered by `vendor/stt/lm-pro.json` (`tools/audio/atc/pilot_corpus.py`, `pack_lm.py`). Until it is
  there, and on phones, the starter in `vendor/stt/` is used: NVIDIA Parakeet TDT-CTC 110M (int8, CTC branch)
  and its language model (`lm.json`: general English mixed with aviation radio phrasing, so any sentence can be heard
  while callsigns, numbers and radio phrases come out right); decoding in `src/audio/sttWorker.js`. Rebuild with
  `tools/audio/atc/pack_ears.py` (aviation text from `dump_corpus.mjs`)
- `public/sounds/` — the sounds the site plays (loops as WAV so they join with no gap, the rest as MP3)
- `assets/raw-audio/` — original recordings, untouched
- `tools/audio/` — scripts that turned the recordings into loops and made the synthesised sounds

## Sounds

All recorded sounds (engine start, takeoff thrust, ambience, autopilot disconnect,
fire test / master warning, seat-belt chime) are the owner's own recordings.
Clicks, APU, engine shutdown and the master caution chime are synthesised.
The Korry pushbutton click, the battery power-up thump and the EXT PWR relays with the air
building up come from the owner's sim-cockpit recording (`assets/raw-audio/sim_power_up.flac`,
cut by `tools/audio/sim_power_cuts.py`).

### Engine thrust model
The takeoff recording is mapped to thrust positions: IDLE 0–2.2 s, 45 % 2.5–3.4 s,
spool-up through CL 3.4–6.7 s, FLX/MCT from 7 s. A steady lever position loops that
position's sound indefinitely. Moving the levers up plays the real recorded spool-up;
moving down walks back through the recording 1.4× slower.

## To do later

- Engine acceleration/deceleration between thrust levels is not smooth enough yet (owner feedback).

## Airports

Open the **menu** (round button, or H) and go to **Airports**. There are 28: New York JFK (default), 25 more across the US (LaGuardia, Newark, Philadelphia, Boston, Hartford, Washington Reagan and Dulles, Baltimore, Miami, Fort Lauderdale, Orlando, Tampa, Atlanta, Charlotte, St Louis, Minneapolis, Dallas, Houston, Denver, Phoenix, Los Angeles, San Diego, San Francisco, Portland, Seattle), Singapore Changi and Delhi.
- **Fly there** makes a flight plan from where you are. About 65 km out the airport you are flying to takes over (`src/world/handover.js`): runways, taxiways, gates, lights, traffic and controllers are built a few milliseconds per picture, so you can land, taxi in and leave again.
- **Start here** reloads at a gate there. `?apt=KMIA` in the address does the same.

The US airports (`src/world/apt/k???.js`) are made from [FlightGear](https://www.flightgear.org/) data (apt.dat, TerraSync groundnet and jetways; GPL-2.0-or-later, so these files are too) and OurAirports runway ends, by `tools/world/us_airports/`. JFK and Changi ground layouts come from FlightGear TerraSync data (GPL-2.0-or-later), converted by `tools/world/apt_from_flightgear.py`. Taxiway names, frequencies and gates may be out of date: not for real navigation.

**Simulation speed**: 1x, 2x, 5x or 7x with the autopilot on (menu, Flight; or the keys ] and [). It goes back to 1x by itself at the top of the descent, on the approach, low down, and when the autopilot goes off.
- Other aircraft (parked and moving), reduced to low-poly shapes with new generic paint by `tools/fleet/build_fleet.py`: 777-300ER from https://github.com/franck-vmd/Boeing-777-Flightgear, A350-900 from https://github.com/FGMEMBERS/A350XWB (Sbyx, Jormappapa and others), 737 MAX 8 on the airframe of https://github.com/YV3399/737-800YV, A320neo from the A320-family below - all FlightGear community models, GPL v2.
- Aircraft exterior (drone view): the FlightGear A320-family model (https://github.com/legoboyvdlp/A320-family, GPL v2, by Josh Davidson, Jonathan Redpath, merspieler, Matthew Maring, Thorsten Herrmann, Semir Gebran), repainted in an original livery. See assets/models/README.md. The A320neo is an Airbus design; this is an independent fan project, not affiliated with or endorsed by Airbus.

## Map, autopilot and ILS

- **Map (M):** type an airport code or name, pick a runway, press **Fly to**. The magenta line is the plan; the yellow icon is you, live.
- **FCU knobs (glareshield):** click = push, right-click = pull, wheel = turn.
  - HDG: pull = HDG (selected), push = NAV (follow the map line).
  - ALT: turn to set; pull = OP CLB/OP DES, push = CLB/DES.
  - V/S: pull = V/S mode, push = level off. SPD: pull = selected speed, push = managed.
- **AP1 / A/THR** buttons engage the autopilot and autothrust (thrust levers in CL, 22°).
- **Approach:** press **APPR** (or LOC). The strip at the bottom shows LOC and G/S green when captured; then LAND, FLARE, RETARD, ROLL OUT with autobrake. After stopping, bring the levers to IDLE.

## Flying

`src/world/flight.js` is a six-degree-of-freedom flight model: lift, drag and side force from angle of attack, sideslip, flaps, spoilers and gear (with stall and ground effect), pitch / roll / yaw moments and damping, under-wing thrust, and landing gear as oleo springs with tyre friction, brakes and nose-wheel steering. Airbus normal law: the sidestick asks for load factor (neutral holds the flight path, auto-trim) and roll rate (neutral holds the bank to 33°), with pitch, bank, angle-of-attack and overspeed protections, turn coordination and a yaw damper; direct law on the ground. Controls: **V** mouse sidestick (the pointer is the stick; V or Esc releases the mouse) or the arrow keys; Q / A thrust; F / Shift+F flaps; G gear; / speed brake (Shift+/ arms the ground spoilers); Z / X tiller and rudder; B brakes; Shift+R back to the gate; the ground panel also has *Start on final*.

## Credits

- Smart ATC (optional, off by default): WebLLM 0.2.89 (`vendor/llm`, Apache-2.0) running Llama 3.2 3B. Built with Llama; Llama 3.2 is licensed under the Llama 3.2 Community License, Copyright Meta Platforms, Inc. (converted by MLC AI), downloaded from Hugging Face by the browser when you switch it on.
Aircraft and cockpit design: **Airbus** (A320neo). All geometry in this repository is
original, modelled in code from real-aircraft references; no third-party model files,
meshes or textures are included.

Radio voices: [Piper](https://github.com/rhasspy/piper) (MIT) voice en_GB-vctk-medium, trained on the
[CSTR VCTK corpus](https://datashare.ed.ac.uk/handle/10283/3443) (CC BY 4.0), ONNX export from
[sherpa-onnx](https://github.com/k2-fsa/sherpa-onnx) (Apache-2.0), run with
[onnxruntime-web](https://github.com/microsoft/onnxruntime) (MIT); phonemes by eSpeak NG through
[phonemizer.js](https://github.com/xenova/phonemizer.js). The ATC exchanges are generated at random in the browser;
stands, taxiways, fixes and SIDs are invented. Runway ends: [OurAirports](https://ourairports.com/) (public domain).

- **New York JFK** (the default airport; Delhi is still there with `cockpit.html?apt=VIDP`): runway ends, the taxi network and the gates with their push-back points come from [FlightGear](https://www.flightgear.org/)'s TerraSync airport data (`KJFK.groundnet.xml`, `KJFK.threshold.xml`, GPL-2.0-or-later), converted by `tools/world/kjfk_from_flightgear.py` into `src/world/apt/kjfk-data.js` (which is GPL-2.0-or-later as a result). Taxiway letters other than the A / B rings are labels, not the real chart's names; fixes and departure names are plausible, not real procedures.

- Photo scenery: Google Photorealistic 3D Tiles streamed through [Cesium ion](https://cesium.com/platform/cesium-ion/) (free Community plan, personal non-commercial use; the Google logo and data credits are shown on screen while it is on), rendered with [3d-tiles-renderer](https://github.com/NASA-AMMOS/3DTilesRendererJS) (Apache 2.0, bundled in `vendor/tiles/`). Inside the airport fence the photo ground is pressed flat under our own runways, taxiways and buildings (`src/world/photo.js`). The **Scenery** button switches it off; Shift+click it to use a different Cesium ion token. `tools/world/make_test_tiles.py` builds a small local tileset for testing offline (`cockpit.html?phototest=...`).
Your own radio calls are recognised by
Good recogniser: [NVIDIA Parakeet Unified EN 0.6B](https://huggingface.co/nvidia/parakeet-unified-en-0.6b), licensed by NVIDIA Corporation under the
NVIDIA Open Model License; int8 ONNX export by k2-fsa/sherpa-onnx. Starter:
[NVIDIA Parakeet TDT-CTC 110M](https://huggingface.co/nvidia/parakeet-tdt_ctc-110m) (CC BY 4.0), int8 ONNX export from
[sherpa-onnx](https://github.com/k2-fsa/sherpa-onnx) (Apache-2.0); word frequencies for the language model from
[wordfreq](https://github.com/rspeer/wordfreq) (data CC BY-SA 4.0). Calls are answered by rule-based ATC logic in the page.

Night lighting: OpenStreetMap road data (© OpenStreetMap contributors, ODbL) through [OpenFreeMap](https://openfreemap.org) vector tiles (© OpenMapTiles) and the Overpass API, and NASA's Black Marble night map (GIBS), all fetched at run time.

- Overhead panel lettering: a renamed subset of Routed Gothic by Darren Embry (SIL OFL 1.1, `vendor/fonts/LICENSE-CockpitEngraved.txt`).