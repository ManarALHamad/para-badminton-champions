# Para Badminton Champions

Play wheelchair singles against Alex, a computer-controlled opponent, or enter a two-player LAN practice room. The solo practice court, ring drill, arena colors, fullscreen and accessibility settings remain available. No account is required.

## Run locally

Use Node.js 22.12+ with npm and a browser that supports WebGL 2 and WebAssembly. In the project directory, run

```sh
npm ci
npm run dev
```

Open the URL printed by Vite. To try a device on the same trusted network, run `npm run dev -- --host` and open the network URL on the device.

## LAN Multiplayer menu

- **Play vs AI** is on the main menu and opens the singles setup. It does not create a room or require another device. Choose a difficulty and format, then start the match.
- Choose **Quick match** (first to 5), **Standard** (best of three), or **Practice** before choosing **Host Room**. Share the six-character code, then have the other player use **Join Room**. The host wears blue and the guest wears red. Quick and Standard share serves, rallies, faults and scoring at 0.75×. Both players must choose Play again for a rematch. Practice has movement and swings without a score.
- To try across two devices, follow **LAN setup requirements** below. On the same computer, two browser tabs on `localhost` also work.

### LAN setup requirements

1. **Same network.** The host and every player must be on the same Wi‑Fi or wired network. Guest, venue and office networks often isolate devices from each other and will not work.
2. **Windows network profile set to Private** on the host (Settings → Network & internet → Wi‑Fi → your network → Network profile type → Private). Do not use this on a Public network.
3. **Host the game on the host's own LAN IP.** Find it with `ipconfig` (the IPv4 address of the Wi‑Fi adapter, for example `192.168.100.230`). It changes with each network. On the host run `npm run build`, then `npm exec -- vite preview --host <host-ip> --port 5175 --strictPort`.
4. **Everyone opens `http://<host-ip>:5175/`, including the host.** Do not use `localhost` for a shared room: it is a separate server and a different address. The server rejects connections whose address does not match the one it was reached on.
5. **Firewall.** If another device cannot connect (`Test-NetConnection <host-ip> -Port 5175` returns `False`), allow inbound TCP 5175 on the Private profile only, from an administrator PowerShell, for example: `New-NetFirewallRule -DisplayName "Para Badminton LAN" -Direction Inbound -Action Allow -Protocol TCP -LocalPort 5175 -Profile Private`. Do not turn the firewall off.
6. **Rebuild or restart after code changes.** The room server loads when Vite starts, so restart it after changing server code.
7. **Keep it local.** Use only a trusted network, plain HTTP, no port forwarding and no public exposure. The room relay needs the Vite dev or preview server; a static copy of the build cannot host rooms.
8. **Competitions and events.** Venue Wi‑Fi usually blocks device-to-device traffic. Use a dedicated router with the host laptop on it, or host the game and room server on the internet over HTTPS, and test with both devices beforehand.

## Play a rally

1. Select **Play vs AI**, then choose Easy, Medium or Hard. Quick is one game to five. Standard is best of three games to 21. Choose **Automatic movement** if you want to focus on timing.
2. Select **Start match**. The dot on the scoreboard marks the server. After the countdown, use **Serve** or Space. Both chairs stay still until contact.
3. Aim for the bright lane. Hold left or right at contact to direct the shot. With no directional input the game aims away from Alex. Back shortens the serve. Holding Forward drives it beyond the long service line if Alex leaves it.
4. Move toward the incoming shuttle. The optional ring predicts where it will land. Red means out. Position the chair slightly behind the interception point and press a shot as the shuttle drops into reach. Hit automatically chooses a clear or drop. Timing closer to contact improves placement and power. The meter shows the last launch speed relative to a full-power stroke.
5. The rally winner serves next. At the end of a match, review the scores and choose Play again or Main menu.

**Play vs AI → Free play** retains the original movement sandbox. **Training** cycles through six ring positions. These practice modes use the full width of the player's half and a practice swing. The shuttle and scoring are active in singles.

## Default controls

| Action | Keyboard | Touch | Standard gamepad |
| --- | --- | --- | --- |
| Move or aim | WASD or arrow keys | Hold arrows | Left stick or D-pad |
| Serve or assisted hit | Space | Serve / Hit | A |
| Smash | 1 | Smash | B |
| Clear | 2 | Clear | X |
| Drop shot | 3 | Drop | Y |
| Drive | 4 | Drive | LB |
| Defensive return | 5 | Defense | RB |
| Pause | P or Esc | Pause icon | Start |

Combine two directions for diagonal movement. Use Tab and Enter or touch to navigate menus. Esc resumes from the pause dialog. The circular arrow restarts the match immediately. Leaving the window pauses play. Gamepad mappings use the browser's standard layout during gameplay. Menu navigation uses keyboard, touch or mouse.

## Accessibility

Open **Settings** from the menu or pause dialog. Preferences persist locally when browser storage is available. They are independent of difficulty and the wheelchair rules.

- Automatic movement tracks predicted interceptions and recovers toward center. Single-button matches also select the shot, so a single finger or key can handle serves and timed returns. Simplified controls handle depth for lateral-only play in matches and training.
- Remap actions under Keyboard controls using letters, numbers or Space. Reusing a key swaps the two actions. Arrow keys and Escape remain available. One-handed play can combine automatic movement with the number row or remapped keys.
- Choose 0.5×, 0.75×, 1× or 1.25× speed. Timing windows are standard, wide or extra wide. A wider window never extends physical reach.
- Reduced motion defaults to the system preference, fixes the camera and disables entry fades, trails and smash camera effects. Dynamic camera effects are optional.
- High contrast, landing rings, shuttle trails, power feedback, music and sound effects are separate controls. Incoming cues use the effects channel and can be switched off separately. Keyboard focus, native dialogs and status regions support navigation. The court itself is visual.

## Rules and simulation

The standard preset uses the requested 21-point format and the wheelchair singles layout in [BWF Laws of Badminton, Sections 7–10 and 13, Diagram D](https://badminton.dk/wp-content/uploads/2025/11/Section-4.1-Laws-of-Badminton-26-April-2025-V5.0-1-.pdf). See also [Badminton England's wheelchair court guidance](https://images.gc.badmintonenglandservices.co.uk/1ed02fa0-6a30-11f0-9d71-311a7c37868a.pdf#page=3).

- WH1 and WH2 singles use the same half-width lane. The side tramline counts. The forecourt is out. The rear tramline is in during rallies and out for service. Boundary lines count as in.
- The server and receiver occupy the same half-width lane on opposite sides of the net. Fixed service poses keep the wheels stationary and the shuttle below the modeled armpit. The engine checks court position, service height, upward flight, shaft direction and landing. A serve can be intercepted before landing.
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

## Build and test

```sh
npm run build
npm run preview
```

The production build is in `dist/`. For automated tests, install Playwright Chromium once and run

```sh
npx playwright install chromium
npm test
```

The test command builds first. Browser tests use a temporary preview on port 4190. Other tests simulate scoring, court constraints, steering, service faults, racket reach, flight paths and complete matches with seeded AI decisions. Run `npm run format` for source formatting.

## Known limitations

- The athlete and wheelchair models are procedural placeholders. Racket reach uses an analytic shoulder and racket envelope with a two-link visual pose. Body contact uses simplified volumes. The shuttle is enlarged visually for readability. Net strikes stop play without a simulated tape roll.
- This is a playable rules simulation. It omits officiating procedures such as a pre-match toss, interval timers, misconduct reviews and medical exceptions. The first serve and on-screen end changes are automated.
- Browser tests emulate touch and gamepad input. Physical controller compatibility and frame rates on individual phones still need device testing.
- Vite reports large engine chunks. Three.js and Rapier load separately from the UI. The Rapier compatibility package includes WebAssembly and accounts for most of the download.
