# Para Badminton Champions

Play wheelchair or standing singles against Alex, a computer-controlled opponent, or enter a two-player LAN room. The solo practice court, ring drill, arena colors, fullscreen and accessibility settings remain available. No account is required.

## Run locally

Use Node.js 22.12+ with npm and a browser that supports WebGL 2 and WebAssembly. In the project directory, run

```sh
npm ci
npm run dev
```

Open the URL printed by Vite. On Windows PowerShell you can use `npm.cmd run dev`. If Vite reports another process for this project, open the address shown in that message. To restart after a server change, press Ctrl+C in the original terminal before running the command again. To try a device on the same trusted network, run `npm run dev -- --host` and open the network URL on the device.

## Your athlete

Choose **Athlete** (person icon on narrow screens), or edit your athlete in singles setup or the LAN lobby. The selections describe a fictional character. No medical details are requested.

- Enter an optional display name of up to 18 characters. Use a nickname that you are comfortable sharing with your LAN opponent.
- Select a sport class, then search by country name or ISO alpha-3 code. Bahrain (BHR) is the initial selection. Flags and names appear with scores and results.
- Pick a male or female appearance, hairstyle, skin tone, jersey, racket and, for seated athletes, frame and wheel trim. These options never affect scoring, speed, timing or reach.
- Drag the preview with a mouse or finger or use the two rotation buttons. Use Tab and Shift+Tab to navigate, arrow keys to change selections, and Enter to activate buttons. **Continue** saves and returns to the previous screen. **Back** or Escape discards the draft.
- On a standard gamepad, press X from the home screen to open the editor. Use D-pad up/down to move focus, left/right to change options, LB/RB to turn the preview, A to activate a button and B to cancel. Text entry uses the device keyboard. The country list also works without typing.
- One browser profile per origin is saved under `pbc.profile.v1` in localStorage. It contains a random local ID, public athlete fields and a snapshot of settings and custom bindings. Existing `pbc.*` preferences still load independently. Clearing site data resets the profile. If storage is unavailable, changes are session-only.

### Sport classes

| Class | Athlete and court | Service |
| --- | --- | --- |
| WH1 | Seated, higher back support, half-width lane, no forecourt | Same lane, excludes rear tramline |
| WH2 | Seated, more active torso posture, same court as WH1 | Same as WH1 |
| SL3 | Standing lower limb class, half width including forecourt | Same lane, includes rear tramline and excludes side tramline |
| SL4 | Standing lower limb class, full singles width | Diagonal |
| SU5 | Standing upper limb class, full singles width | Diagonal |
| SH6 | Short stature, scaled standing rig, full singles width | Diagonal |

Standing service uses modeled waist height and planted feet. Full singles uses the right service court at even scores and the left at odd scores. The server and receiver change boxes together. The game uses sport-specific contact geometry and movement, independent of difficulty. Both competitors use the same class and physics. Game dimensions and joint animations are approximations, not medical classifications or eligibility assessments.

References include the [BWF Laws of Badminton](https://system.bwfbadminton.com/documents/folder_1_81/Statutes/CHAPTER-4---RULES-OF-THE-GAME/SECTION%204.1-%20Laws%20of%20Badminton.pdf) and Badminton England guidance for [standing](https://images.gc.badmintonenglandservices.co.uk/f5e9c1f0-6a2f-11f0-9d71-311a7c37868a.pdf#page=3) and [wheelchair](https://images.gc.badmintonenglandservices.co.uk/1ed02fa0-6a30-11f0-9d71-311a7c37868a.pdf#page=3) singles.

## LAN Multiplayer menu

- **Play vs AI** is on the main menu and opens the singles setup. It does not create a room or require another device. Choose a difficulty and format, then start the match.
- Choose **Free movement** (no limit: points keep counting and the game never ends), **Quick match** (first to 5) or **Standard** (best of three) before choosing **Host Room**. Share the six-character code, then have the other player use **Join Room**. Blue is the host slot and Red is the guest slot. Players keep their chosen jersey colors. Both rooms are free-roam: the whole court is open, nothing resets between points, and the shuttle flies back to the next server. Light hit (left click or Hit) and heavy hit (right click or Smash) replace the shot buttons, and the mouse can aim. Serves, rallies and scoring are shared at 0.75×. Both players must choose Play again for a rematch.
- To try across two devices, follow **LAN setup requirements** below. On the same computer, two browser tabs on `localhost` also work.

The server accepts matching classes only, a game policy to keep both athletes on identical rules. If a guest selects another class, the lobby identifies the host class and the guest can edit and retry. The server validates both profiles and sends only name, class, country and appearance options. Local IDs and accessibility settings stay on the device. When a guest disconnects, the host can invite a replacement using the same code. A new guest starts a new game. Leaving as host closes the room.

In LAN rooms use left click or Hit for a short serve or light return, and right click or Smash for a deep serve or heavy return. An early press queues the stroke and assists positioning. The shuttle returns to the next server. Solo Free play is a separate unscored movement sandbox. The older scoreless LAN pose relay remains available only for legacy clients.

### LAN setup requirements

1. **Same network.** The host and every player must be on the same Wi‑Fi or wired network. Guest, venue and office networks often isolate devices from each other and will not work.
2. **Windows network profile set to Private** on the host (Settings → Network & internet → Wi‑Fi → your network → Network profile type → Private). Do not use this on a Public network.
3. **Host the game on the host's own LAN IP.** Find it with `ipconfig` (the IPv4 address of the Wi‑Fi adapter, for example `192.168.100.230`). It changes with each network. On the host run `npm run build`, then `npm exec -- vite preview --host <host-ip> --port 5175 --strictPort`.
4. **Everyone opens `http://<host-ip>:5175/`, including the host.** Do not use `localhost` for a shared room: it is a separate server and a different address. The server rejects connections whose address does not match the one it was reached on.
5. **Firewall.** If another device cannot connect (`Test-NetConnection <host-ip> -Port 5175` returns `False`), allow inbound TCP 5175 on the Private profile only, from an administrator PowerShell, for example: `New-NetFirewallRule -DisplayName "Para Badminton LAN" -Direction Inbound -Action Allow -Protocol TCP -LocalPort 5175 -Profile Private`. Do not turn the firewall off.
6. **Rebuild or restart after code changes.** The room server loads when Vite starts, so restart it after changing server code.
7. **Keep it local.** Use only a trusted network, plain HTTP, no port forwarding and no public exposure. The room relay needs the Vite dev or preview server; a static copy of the build cannot host rooms.
8. **Competitions and events.** Venue Wi‑Fi usually blocks device-to-device traffic. Use a dedicated trusted router with the host laptop on it and test both devices beforehand.

## Play a rally

1. Select **Play vs AI**, then choose Easy, Medium or Hard. Quick is one game to five. Standard is best of three games to 21. Choose **Automatic movement** if you want to focus on timing.
2. Select **Start match**. The dot on the scoreboard marks the server. After the countdown, use **Serve** or Space. Both athletes stay still until contact.
3. Aim for the bright lane. Hold left or right at contact to direct the shot. With no directional input the game aims away from Alex. Back shortens the serve. Holding Forward drives it beyond the long service line if Alex leaves it.
4. Move toward the incoming shuttle. The optional ring predicts where it will land. Red means out. Position your athlete slightly behind the interception point and press a shot as the shuttle drops into reach. Hit automatically chooses a clear or drop. Timing closer to contact improves placement and power. The meter shows the last launch speed relative to a full-power stroke.
5. The rally winner serves next. At the end of a match, review the scores and choose Play again or Main menu.

**Play vs AI → Free play** retains the original movement sandbox. **Training** is an endless rally against Alex on the whole court (choose Easy, Medium or Hard): no lane limits, no resets, a rally counter instead of a match score, and the shuttle flies back to the next server after each point. Left click or Space is a light hit and right click or 1 a heavy hit; on a phone use Swing and Smash. Free play keeps the movement sandbox. The shuttle and scoring are active in singles.

## Default controls

| Action | Keyboard | Touch | Standard gamepad |
| --- | --- | --- | --- |
| Move or aim | WASD or arrow keys | Drag joystick | Left stick or D-pad |
| Serve or assisted hit | Space | Serve / Hit | A |
| Smash | 1 | Smash | B |
| Clear | 2 | Clear | X |
| Drop shot | 3 | Drop | Y |
| Drive | 4 | Drive | LB |
| Defensive return | 5 | Defense | RB |
| Pause | P or Esc | Pause icon | Start |

Combine two directions for diagonal movement. Use Tab and Enter or touch to navigate menus. Esc resumes from the pause dialog. The circular arrow restarts the match immediately. Leaving the window pauses play. Gamepad mappings use the browser's standard layout during gameplay. Menu navigation uses keyboard, touch or mouse.

## Accessibility

Open **Settings** from the menu or pause dialog. Preferences persist locally when browser storage is available. They are independent of difficulty and sport class.

- Automatic movement tracks predicted interceptions and recovers toward center. Single-button matches also select the shot, so a single finger or key can handle serves and timed returns. Simplified controls handle depth for lateral-only play in matches and training.
- Remap actions under Keyboard controls using letters, numbers or Space. Reusing a key swaps the two actions. Arrow keys and Escape remain available. One-handed play can combine automatic movement with the number row or remapped keys.
- Choose 0.5×, 0.75×, 1× or 1.25× speed. Timing windows are standard, wide or extra wide. A wider window never extends physical reach.
- Reduced motion defaults to the system preference, fixes the camera and disables entry fades, trails and smash camera effects. Dynamic camera effects are optional.
- High contrast, landing rings, shuttle trails, power feedback, music and sound effects are separate controls. Incoming cues use the effects channel and can be switched off separately. Keyboard focus, native dialogs and status regions support navigation. The court itself is visual.

## Rules and simulation

The standard preset uses the requested 21-point format and the singles layouts in [BWF Laws of Badminton, Sections 7–10 and 13, Diagrams A, D and F](https://badminton.dk/wp-content/uploads/2025/11/Section-4.1-Laws-of-Badminton-26-April-2025-V5.0-1-.pdf). See also [Badminton England's wheelchair court guidance](https://images.gc.badmintonenglandservices.co.uk/1ed02fa0-6a30-11f0-9d71-311a7c37868a.pdf#page=3).

- WH1 and WH2 singles use the same half-width lane. The side tramline counts. The forecourt is out. The rear tramline is in during rallies and out for service. Boundary lines count as in.
- In wheelchair singles, the server and receiver occupy the same half-width lane on opposite sides of the net. Fixed service poses keep the wheels stationary and the shuttle below the modeled armpit. The engine checks court position, service height, upward flight, shaft direction and landing. A serve can be intercepted before landing.
- Rally winners receive a point. At 20–20, a two-point margin is required until the 30-point cap. The game winner serves first in the next game. Ends change between games and when either side first reaches 11 in the deciding game. The camera stays behind the player, so the active lane mirrors on screen.
- The human serves first by default. Quick mode is a custom first-to-five format with no deuce.

## Architecture

| Module | Responsibility |
| --- | --- |
| `src/main.ts` | Session lifecycle, pause, restart and practice modes |
| `src/interface.ts`, `index.html`, `src/style.css` | Responsive HUD, menus, results and preferences |
| `src/controls.ts` | Remapping, multitouch pointer capture and Gamepad API |
| `src/rules.ts` | Court dimensions, service validation, scoring and end changes |
| `src/movement.ts` | Rapier collision walls, acceleration, steering and differential wheel motion |
| `src/flight.ts` | Shot profiles, trajectory solver, drag, impact interpolation, timing and reach |
| `src/match.ts` | Countdown, ready, rally, point and result states |
| `src/opponent.ts` | Serve, recover, read, attack, defend and leave states |
| `src/view.ts`, `src/matchView.ts` | Three.js renderer, camera, GSAP transitions, racket pose and shuttle effects |
| `src/arena.ts`, `src/athlete.ts`, `src/geometry.ts` | Procedural meshes, textures, lights and material batching |
| `src/audio.ts` | Locally synthesized PCM sounds, music and Howler playback |

One world unit is a meter. Y points up and Z is measured from the net. Matches use lane-local X. Both athletes use the same Rapier controller and reach limits. A fixed 120 Hz simulation integrates gravity and quadratic drag, interpolating net and ground crossings between steps. The launch solver uses the same integrator as flight prediction. Difficulty changes reaction delays, estimation error, placement and strategy. It does not increase maximum speed or reach.

The renderer caps drawing resolution, merges rigid parts by material, reuses scene objects across matches and skips unchanged frames. Scene resources, physics and sounds are released on page teardown. Models, shuttle, stadium textures, sounds and music are generated locally. Anton and Lucide ship with the app.

## Models and licenses

The included athletes are original procedural 3D models, including clothing, joint pivots, rackets, legs and sports chairs. No external human models or downloads are required. Shared colors and rigid-part batching limit draw calls. The preview loads on demand, caps pixel density and releases the draft when dismissed. The game reduces resolution and then shadows under sustained load. Low-performance devices use the procedural model with fewer spokes and details.

- `src/sport.ts` and `src/rules.ts` define class geometry and court rules. `src/profile.ts` validates public fields for both the browser and server. `src/local.ts` handles browser storage and flags. `src/studio.ts` and `src/preview.ts` handle selection and rotation.
- `src/models.ts` supports optional licensed GLB or glTF 2.0 rigid mesh parts through Three.js GLTFLoader. The asset map is deliberately empty. Configure it only after adding a locally hosted asset you have permission to redistribute. Use the slash-joined sport, model, hair, skin, jersey, racket, frame, wheel and country values in that order as the key. A model URL cannot be supplied by a LAN player.
- Author in meters with Y up and the athlete facing negative Z. Match local part origins in `src/athlete.ts`. Supported node names are `Torso`, `Frame`, `LeftArm`, `RightArm`, `Racket`, `WheelL`, `WheelR`, `ThighL`, `ThighR`, `ShinL` and `ShinR`. Use separate rigid meshes, baked materials for the selected appearance and no external network resources. Prefer self-contained GLB, compact geometry and textures of 1024 px or less. Embedded skeletal animation and compressed meshes requiring additional decoders are unsupported. Missing or invalid parts keep their procedural equivalents. Files are cached by URL until teardown.
- SVG flags come from `flag-icons` (MIT, Panayiotis Lipiridis). Country codes come from `i18n-iso-countries` (MIT, widdix GmbH). Country names use the browser region display API. Anton is distributed under the SIL Open Font License. Lucide icons use the ISC and MIT licenses. License texts are included in `public/licenses`.

## Build and test

```sh
npm run build
npm run preview
```

The production build is in `dist/`. For automated tests, install Playwright Chromium once and run

```sh
npx playwright install chromium
npx vitest run server
npm test
```

Vitest runs the LAN server suite. The npm test command builds first. Playwright uses local test servers on ports 4190 through 4194. Other tests simulate scoring, court constraints, steering, service faults, racket reach, flight paths and complete matches with seeded AI decisions. Run `npm run format` for source formatting.

### Phase 3 verification

The baseline passed 9 server tests and 48 Playwright tests. The final production build succeeded, and all 10 server tests and 65 Playwright tests passed. Coverage includes all six classes, simulated matches, model fallback, profile persistence, touch and controller emulation, two-browser LAN scoring, class validation, guest replacement and rematches.

## Known limitations

- LAN matches use shared timing and manual movement. Solo auto-movement, simplified depth assistance and single-button shot selection are local gameplay features. Visual preferences and remapped keys are local. LAN pause stops local input while the server continues the match.
- The controller supports athlete selection and gameplay. Other menus may require touch, mouse or keyboard.
- The athletes are stylized procedural approximations. The model loader has been exercised with a generated rigid mesh fixture. No production character pack is bundled. Racket reach uses an analytic shoulder and racket envelope with a two-link visual pose. Body contact uses simplified volumes. The shuttle is enlarged visually for readability. Net strikes stop play without a simulated tape roll.
- This is a playable rules simulation. It omits officiating procedures such as a pre-match toss, interval timers, misconduct reviews and medical exceptions. The first serve and on-screen end changes are automated.
- Browser tests emulate touch and gamepad input. Physical controller compatibility and frame rates on individual phones still need device testing.
- Vite reports large engine chunks. Three.js and Rapier load separately from the UI. The Rapier compatibility package includes WebAssembly and accounts for most of the download.
