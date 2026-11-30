# fin-ball

## Three.js player

The deployed site serves the Three.js player directly at **`/`** and also at `/three/`. The VPX player is available at **`/vpx`** when the image can fetch the pinned upstream engine. If that download is unavailable, the image still serves Three.js at `/`. Both retain the authored game rules, multiplayer, modes, DMD, audio, gamepad/keyboard/touch controls and shared leaderboard. The original wire ramps and artwork are preserved. Docker builds and includes both players. For local Three.js play, run `npm.cmd ci` and `npm.cmd run play`, then open **http://127.0.0.1:5174/**. This standalone server does not require VPX. See [the port setup, architecture and validation notes](three/README.md). Exact VPX trajectory parity and physical-device performance remain under validation.

Finni's Big Day is a party-themed visual reskin of JP Salas's Deadpool VPX table. The approved direction is the bright comic **party preparation** playfield, revision 13: Finni and friends wrap presents, send invitations, pump balloons, hang decorations, bake cookies and prepare for Party Time. It uses registered insert windows, detailed illustrated task objects, illustrated navy party plastics, a bright pink cake, saturated pink/blue/yellow balloon bumpers, and the existing stainless four-wire ramp and fox sculpture. The four bonus items are Kitchen Timer, Party Lights, The Checklist and Party Favors. General lighting includes neutral ambient fill so the navy playfield remains readable.

The design choices, preserved gameplay and remaining work are recorded in [design/decisions.md](design/decisions.md). [design/current-assets.json](design/current-assets.json) selects the current playfield and its hardware/lighting appearance, revision 13.

## Current files

- [Current playfield](output/playfield-party-v13/finni-playfield-base.png): the assembled VPX floor texture.
- [Editable layers](output/playfield-party-v13/playfield-editable-layers.svg): artwork and independent insert lenses, with the Chewy font embedded.
- [Print separation](output/playfield-party-v13/playfield-print-cutouts.png): opaque artwork with 58 transparent insert and shared-arrow cutouts.
- [Lens separation](output/playfield-party-v13/playfield-insert-lenses.png): clear plastic and correctly assigned insert lettering.
- [Party hardware](output/vpx-v1/finni-party-hardware.glb): the fox, small cake, balloons, stainless wire ramp and triangular sling covers.
- [Model/layout source](output/vpx-v1/finni-table-layout-source.blend): the saved checkpoint containing the accepted short-muzzle, flat-nose fox and source table layout. The hardware builder applies the current replacements to this checkpoint.
- [Fox atlas](output/vpx-v1/finni-fox-atlas.png): shared texture for the four separately animated fox parts.

Revision 13 includes the clean illustrated background, detailed object atlases and registered object layer. The raised plastics and apron use registered bunting, ribbons, gifts, balloons and confetti from `output/party-plastics/`. A concise quick-start card fills the lower-left apron holder; its bounds are recorded in `output/party-plastics/layout.json`. A full Finni rules image replaces Deadpool’s native `rulescard`, retaining VPX’s `![Rules](rulescard)` table-rules reference. Both cards are generated from `design/instruction-card.json`. `scripts/build-party-plastics.py --source <extracted-table>` rebuilds the editable SVGs and textures, and the comic appearance installer applies them during regular builds. Older style studies are superseded. The hardware builder installs the selected navy/pink/vibrant appearance and ambient lighting through `scripts/apply-comic-appearance.py`.

The current artwork replaces the large middle fox and removes the small drain fox,
while preserving the surrounding illustration. Insert covers use deeper amber,
cobalt and neutral smoked-clear finishes, with quieter GI and reduced bloom.
The packaged table and start-screen preview include those changes; the extra
comic label plates from the design studies are omitted.

## Local build

### Play directly in a browser

To install the game, open its HTTPS URL and choose **Install app** in a supporting browser, or **Share → Add to Home Screen** on iPhone/iPad. The manifest launches the game in a standalone window with its own Finni fox icon. Localhost also supports installation for development. Installation still needs a connection to load the game; offline play is not bundled.

The favicon and app icons use the approved DMD title-screen Finni from `assets/finni/dmd/approved-concepts.png`. To rebuild the PNG app icons, Apple touch icon and ICO fallback, install Pillow in a local Python environment and run `python scripts/build-app-icons.py`. Docker copies these files with the rest of `browser/`.

After building `output/live-vpx/Finni-Big-Day.vpx`, run:

```powershell
powershell -ExecutionPolicy Bypass -File scripts/launch-browser.ps1
```

Open **http://127.0.0.1:8765**, wait for loading, and choose **Play Finni’s Big Day**. The actual VPX engine, VBScript rules, physics, rendering, and embedded audio run in the browser through WebAssembly; the server only delivers files. Windows VPX is not launched. Current desktop browsers with WebGL 2 and graphics acceleration are required. The engine and table download in parallel. Their first load transfers about 127 MiB on the Docker deployment with gzip, or about 204 MiB when served uncompressed.

The controls panel saves unique key bindings locally. Defaults: left/right Shift for flippers, Enter for the plunger, 1 for Start, Space for Action (confirm a task or use the earned special ability), and Z/X/slash for nudges. Existing controls upgrade automatically while preserving custom bindings. Completed tasks are skipped by the chooser for that player until the next party round. Choose 1–4 players on the start screen before starting a game; the full roster joins before the first ball. Start confirms this selection and does not add players during play. After game over, choose the player count again and Play again starts a new free-play game on the loaded engine; finish or skip score entry first. Browser play is free: Start begins a game without credits or a coin button. Touch buttons support simultaneous presses. Optional toggle flippers remove the need to hold buttons; focus loss, tab hiding, and Release all buttons release held inputs. The browser's mappings call the original table key handlers, with SDL default keyboard input suppressed to avoid double inputs. Reserved browser shortcuts cannot be rebound.

On HTTPS or localhost, the browser accepts controllers it recognizes with the standard gamepad mapping. Press either shoulder button or trigger on each side to flip, hold and release A (Cross) to launch, and press X (Square) for Action. D-pad left, up, and right nudge the table, and Start (Options) starts or replays a game with the selected roster. Use a keyboard or touch to enter a score. If audio is blocked when starting with a controller, click or tap the game page.

`scripts/serve-browser.py` downloads pinned [vpinball-wasm 0.3.4](https://dev.pivoine.art/valknar/vpinball-wasm) on first run and verifies its SHA-512 checksum. The engine stays ignored under `.work/browser-engine/`. It serves only the browser files and the built regular table, on loopback. Use `-Port 9000` on the PowerShell launcher to change ports. Ctrl+C stops the server. No native player, screen capture, input bridge, or runtime table-script modification is used.

To test from another device on Tailscale, run `./scripts/launch-browser.ps1 -BindAddress (tailscale ip -4)` and open `http://<this-PC-Tailscale-IP>:8765` from that device. The explicit bind address limits the listener to that interface; the default remains loopback. Keep the host PC awake while testing. This direct HTTP route does not require Tailscale Serve or Funnel.

Browser verification covered loading the real table, starting a game, launching a physics-driven ball, scoring, flipper movement and release, and configurable browser controls. This is an experimental engine port, not full compatibility certification. The installed DMD sprites are mirrored into a separate, upright canvas from their live native image assignments, including background animations and character glyphs. It stays visible beside the table on wide desktops and above it on phones. Four live camera presets are available: Classic, Balanced, Top-down, and the closer Playfield view. Camera choice is saved locally; Balanced is the default on every device, with saved camera choices preserved. The portrait button rotates the complete game and DMD clockwise for a physically rotated screen. During fullscreen desktop play, move the pointer to the top edge (the physical right edge when rotated), or use Tab, to reveal the toolbar; Escape exits fullscreen. Phone controls use large lower-table flipper touch areas and a thumb-reachable launch button, with settings in a bottom sheet. Cabinet plugins, external FlexDMD/B2S, saved scores across page reloads, and physical mobile-device performance are not verified. The table's default non-FlexDMD display is used.

Engine source and licensing: [vpinball-wasm](https://dev.pivoine.art/valknar/vpinball-wasm), [Visual Pinball](https://github.com/vpinball/vpinball), [libwinevbs](https://github.com/vpinball/libwinevbs), and [PinMAME](https://github.com/vpinball/pinmame). Their mixed upstream licenses govern the compiled engine. Engine binaries and the original-derived table stay local, following this repository’s existing asset policy. See the engine’s [LICENSE](https://dev.pivoine.art/valknar/vpinball-wasm/src/branch/main/LICENSE) before redistributing a hosted bundle. Existing table, artwork, music, and font credits below still apply.

Run commands from this repository's root. The existing local tools are Blender 4.5.16 LTS (including its Python and numpy), vpxtool 0.40.1, and the Python packages in `.tools/pydeps/` (including Pillow and resvg_py). These tools are not committed.

Obtain the original table described in [references/deadpool/VPX-SOURCE.md](references/deadpool/VPX-SOURCE.md) and extract it to `.work/deadpool-extracted/`. The original source table, extracted assets and runtime installation remain local. The packaged playable table and DMD atlas are committed in `runtime/` for deployment.

```powershell
& .tools/vpxtool/vpxtool.exe extract --output-dir .work/deadpool-extracted 'path/to/original-table.vpx'
# The registered revision-13 textures are included under output/playfield-party-v13.
& .tools/blender/blender-4.5.16-windows-x64/blender.exe --background --python-exit-code 1 --python scripts/render-vpx-concepts.py -- --skip-renders
& .tools/blender/blender-4.5.16-windows-x64/blender.exe --background --python-exit-code 1 --python scripts/build-live-vpx.py
& .tools/vpxtool/vpxtool.exe assemble .work/finni-live-extracted output/live-vpx/Finni-Big-Day.vpx --force
```

Omit `--skip-renders` to generate Blender stills. The composition script checks transparency at all seven mission centers. The VPX builder checks that source script bytes remain identical apart from the approved scoop feed and multiball and main-task presentation, and that the lock collision route, sling collision walls and moving rubbers remain unchanged. `scripts/validate-party-hardware.py`, run in Blender, checks the geometry, source fox fit, hidden covers and packed current texture. `scripts/validate-playfield-registration.py` verifies all 58 insert and shared-arrow cutouts against the actual light geometry, transparent print interiors, centered mission labels and full text containment. Pass an extracted table directory to verify the delivered floor image and lights. `scripts/validate-multiball-story.py` checks the Cake Time phase cues, Friendship naming and preservation of non-presentation script statements.

`scripts/create-mission-light-check.py` creates a separate lamp-inspection table; `scripts/create-vpx-autoplay.py` supplies an optional real-physics autoplay helper. Recording and review scripts remain available, but their videos, audio, HTML pages and test tables are ignored by Git.

## Shared leaderboard and Docker

### Voice studio

The studio lists callouts from easiest to hardest to trigger, using the November 18 callout review. Anyone on the team can record any line. See the [recording guide](design/voice-casting.md) for recording tips.

Open `/voice` on the game website (also linked in Controls). You can record up to 30 seconds or upload audio, choose an existing game callout from the list, preview sound settings, and download a game-format WAV.

Play or download your original recording at the top of the studio. **Use original as final** skips cleanup, effects and trimming. Choose **Keep my voice** for optional noise cleanup under **Polish**, local presets, pitch and echo. Choose **ElevenLabs character voice** to convert your original performance directly. Switching paths is free.

**No effect** is selected initially. Choose a finish, then adjust its amount, shift the lead pitch by up to an octave in either direction, or add echo. Switching finishes keeps all three slider settings. Pitch processing uses the bundled MIT-licensed phase vocoder in a studio worker.

- **Jackpot chorus** adds an upper fifth and a quick echo for a win.
- **Pinball giant** adds a dark octave below the lead for multiball.
- **Spinner sweep** accelerates a resonant filter behind the voice for a mode start.

- **Table mic** blends a compressed speech band into the take to lift quieter syllables during instructions. [Parallel compression](https://www.fabfilter.com/learn/compression/compression-techniques-bus-parallel-and-mix-bus)
- **Party double** layers a quieter, gently drifting copy underneath the speaker for celebrations. [Abbey Road on artificial double tracking](https://www.abbeyroad.com/news/inside-abbey-road-artificial-double-tracking-2530)
- **Game room** adds a cluster of short, softened reflections for a sense of space around a welcome or mode start.
- **Victory slapback** adds one darker 94 ms echo for a jackpot or win.

**Trim silence at the ends** is on by default. It keeps up to 80 ms before and 150 ms after detected activity and preserves pauses inside the line. Each effect renders locally before publication, targets −18 dB active-speech RMS and caps peaks at −1 dB. The final preview, download and published take use the same 32 kHz stereo 16-bit PCM WAV.

The studio supports **Clean up with ElevenLabs** through [ElevenLabs Voice Isolator](https://elevenlabs.io/docs/overview/capabilities/voice-isolator). It removes background noise from the actual recording instead of replacing the speaker with a character voice. Record or upload, press Clean up with ElevenLabs, then compare the game-ready preview with your original. Cleanup cannot reliably restore clipped or heavily muffled audio.

For local enhancement on this Mac:

```sh
source ~/.zshrc >/dev/null 2>&1
python3 scripts/serve-browser.py --voice-only --voice-ai --port 8767
```

Open `http://127.0.0.1:8767/voice`. `--voice-only` skips game/table preparation; `--voice-ai` enables processing through a loopback listener. For private Tailscale HTTPS access, set `VOICE_STUDIO_ORIGIN` to the exact HTTPS origin and point Tailscale Serve to that listener. The configured proxy also exposes paid cleanup to devices with access to that origin. The server retrieves the secret named `Elevenlabs` through authenticated Bitwarden **Secrets Manager** (`bws`) for each operation, retaining the key only in memory. `ELEVENLABS_BWS_SECRET_ID` or `ELEVENLABS_BWS_SECRET_NAME` selects a different secret by identifier. No project `.env` key, voice profile, or clone is needed. For Coolify, set the runtime variable `ELEVENLABS_API_KEY` and redeploy. The private cleanup service checks each contributor’s PocketBase session. It allows one request per contributor per minute, up to 60 processed seconds per contributor and 300 seconds across the studio per rolling 24 hours. Short takes count for six seconds. Usage persists across deployments and a request sent to the provider counts even if its response fails.

The page estimates the cost before sending audio, using the published [Voice Isolator rate](https://elevenlabs.io/pricing/api) of $0.12/min (about $0.06 for a 30-second take); actual billing may vary. **Clean up with ElevenLabs** sends the game-format WAV to `/v1/audio-isolation` once. Short takes receive trailing silence to reach six seconds, clearing the five-second cutoff. The result is cropped back to the original length before finishing and auto-trim. The estimate includes padding, about $0.01 for a short callout. Processing is single-flight and never automatically retried. **Hear character demo** plays the existing sample from the studio server for free, even before recording. Source URLs and provider voice IDs are in `scripts/voice-cast.json`. The service stages these demos from the Voice Library’s public sample storage. **Apply character · uses credits** sends the original take to Voice Changer. The result is cached for that take and can be removed or reapplied. Pitch, effects and playback remain local.

The cast includes The Mad Inventor, The Mystic Fortune Teller, Ed the late-night announcer, Chuck Fresh the movie-trailer narrator, and Álfwyn as the mouse sidekick, alongside Daria, Retro Robot, Stevie, and Dr. Quibble. The ElevenLabs key needs Voice Changer permission and access to those library voices for conversion. For [Voice Remixing](https://elevenlabs.io/docs/overview/capabilities/voice-remixing), configure `ELEVENLABS_REMIX_SOURCE_ID` with an eligible character profile you own or have permission to remix, and grant voice generation and voice-library write access. Creating a Pinball Mascot or Jackpot Ringmaster uses provider credits, reserves the contributor’s full 60-second allowance, and saves a voice in the ElevenLabs workspace. Everyone can then audition its stored demo and select it for conversion. The two variants are stored once per studio. Cleanup, conversion and remix share the same cooldown and rolling caps. Recording, checking the connection, adjusting finishing effects and trimming do not send audio to ElevenLabs. **Turn off cleanup** restores the original source; **Reapply cleanup** reapplies the cached result at no additional cost. A new recording or script selection clears that cache. Audio players pause each other to make comparisons easier.

The microphone requires HTTPS or localhost. Set `VOICE_STUDIO_PASSWORD` on the PocketBase service to enable sign-in. Each contributor enters their name and the shared password. Preview the take, adjust the finishing settings, then choose **Publish callout**. This saves the original and finished take to Recordings and makes the finished WAV available to Three.js immediately. Voice Studio shows who recorded each published callout. Only that contributor can publish a replacement for the same line and script. Reload the Three.js player to hear changes. The original audio, recording history and unsubmitted previews stay private. PocketBase admins can remove a recording to restore the previous take or bundled audio.

Three.js preloads published takes in the background when the game loads. Playback uses the bundled callout immediately if a replacement is absent or still loading. After deploying live callouts once, publishing needs no new build. VPX continues to use its embedded audio.

After changing game callout scripts, run `scripts/export-voice-lines.py` using the project’s Blender Python to refresh the studio list. `scripts/test-voice-audio.mjs` checks silence, headroom and WAV format; `scripts/test-voice-backend.py` exercises real migrations, authenticated submissions, private downloads and review permissions against a temporary PocketBase database.

PocketBase stores anonymous runs and player names of 1–12 letters or numbers, with an admin dashboard for moderation. The leaderboard shows each name’s best visible score (top 25), with ties ordered by earliest submission. Names are shared, not authenticated identities: use the same name each game. This browser remembers the last confirmed name for each of the four player slots and prefills it for editing next time. High scores appear after game-over score entry, including when saving is skipped or the game ends with no points. Existing initials remain valid; changing to a longer name creates a separate entry. Open `/high-scores` for the standalone arcade scoreboard without loading the game; it is also linked from the start screen and score panel. All game results remain stored for audit. The native table receives only the first three characters. For Coolify, select [compose.yaml](compose.yaml): the image includes the table/DMD assets from `runtime/`, and a persistent volume keeps PocketBase, including original and processed voice WAVs, across redeploys. Enable Git LFS in Coolify before deploying. See [deployment instructions](pocketbase/README.md#coolify-deployment) for account setup and backups. Public score submissions are not replay-verified.

## Sources and scope

The base is JP Salas's Deadpool (Stern 2018), version 7.0.0. The source table credits OneSharpEdge for the original Mini Deadpool model. Source attribution and mod permission are recorded in [VPX-SOURCE.md](references/deadpool/VPX-SOURCE.md). Original Finni website artwork and URLs are recorded in [assets/finni/manifest.json](assets/finni/manifest.json). Chewy is bundled with its [Apache 2.0 license](assets/fonts/chewy/LICENSE.txt).

The regular playable build retains original rules and scoring with the approved scoop eject: `HellHouse.kick 164, 12, 0`, feeding the right flipper instead of the center gap. Four consecutive real VPX browser-physics tests registered right-flipper contact. The build also applies presentation-only Cake Time and Friendship Multiball titles, instructions and speech. Cake Time is decorating before the party: frosting at Finni, decorations at lit shots, then a spinner flourish. Its printed playfield label is updated. The complete Finni DMD presentation is installed; see the DMD section below for coverage and validation. This is a work in progress.

## Finni DMD scenes

The complete pixel-art Finni DMD is installed in the regular VPX and browser atlas. All 166 display assets are Finni artwork: all seven tasks, Cake Time, Friendship, Disco, supplies, mystery, collectibles, combos, scores, player screens and attract mode. Confetti, snacks, supplies and ribbons replace the source collectibles; the secondary modes are Supply Run Multiball, Streamer Rush, Spinner Rush and Confetti Burst. Every original DMD bitmap is replaced, including unused slots, and all visible original-theme wording is removed. JP Salas is credited in the table metadata and project credits. Live instructions, scores, event timings and gameplay still use the original table. See [DMD artwork, provenance and validation](assets/finni/dmd/README.md). The actual VBScript display engine passed all 185 event calls with two score fixtures (370 variants); all embedded and browser sprites were checked against a fresh extraction. This is not a full physics playtest.

## Party audio

Playfield LEDs use the garden-party palette in `design/finni-lighting.json`: peach, honey, lilac, violet, sage, mint and warm cream. The build applies it to static lamps/flashers, live shot colors and the animated rainbow/spotlight shows. Green and white shot cues still match their instructions. Lamp geometry, brightness, states, blink intervals and show timing are preserved. Run `scripts/validate-finni-lighting.py` with a freshly extracted table directory to check the delivered lamps and execute the actual VBScript palette and a complete color-show cycle.

The packaged table uses the supplied instrumental version of **Lovely Day — Bill Withers** during regular play, mixed about 6 LUFS below the mode tracks, and **Le Freak — CHIC** during Disco Multiball. Music starts with the game and continues through ball launch. Attract mode and bonus counting use effects and Finni callouts. Friendship Multiball plays **September — Earth, Wind & Fire**, Cake Time plays **Don’t Stop ’Til You Get Enough — Michael Jackson**, and all seven tasks play **Give Me the Night — George Benson**. Disco Loops plays [Funky Disco Beats to Boogie/Woogie to by Fupi](https://opengameart.org/content/funky-disco-beats-to-boogiewoogie-to) ([CC0 1.0](https://creativecommons.org/publicdomain/zero/1.0/)). All other legacy music slots are silent. `design/music-trial.json` records the local source paths and their mode IDs. Place the recordings at those paths before running `scripts/apply-music-trial.py`; a missing recording leaves that slot silent and is reported explicitly. Sources remain local under `.work/music-sources/`. Cake Time skips the first 16 seconds of the spoken opening for an immediate full-band entrance. The installer converts audio only to stereo 32 kHz OGG, targets −20 LUFS for mode tracks, −26 LUFS for regular play, and a −2 dB true peak limit, and embeds the installed/pending status and song credits in the table. Existing sound routing, speech, effects and gameplay are preserved; the priority rules below control music transitions.

`design/finni-callouts.json` contains the transcripts and temporary ElevenLabs cast. Bella hosts the party, David handles player and title announcements, Charlie calls scoring milestones, and Laura plays Mini Finni. `scripts/build-finni-callouts.py` retrieves the ElevenLabs key from Bitwarden Secrets Manager and caches each read by model, voice and text. It uses ffmpeg to finish stereo 32 kHz, 16-bit PCM WAVs. The 44 Mini Finni reaction slots reuse three reads. The 42 legacy quote slots remain in the sound bank for asset parity, with their playback removed. Spinner Rush, Supply Run Multiball and Confetti Burst have dedicated announcements, and Streamer Rush names the shots to make.

`design/party-audio.json` maps 55 effects. `scripts/build-party-audio.py` installs recorded contacts for switch closures, spinners and scoring accents, with mono PCM for positional table audio and stereo PCM for backglass effects. The source recording, CC0 license and clip edits are listed in the [sound notes](design/sound-direction.md). The Doorbell target retains its recorded household chime. Musical rewards keep their existing cues. Both players use the same audio and mode cues. The VPX table embeds the WAVs; Three.js imports the rules and serves a lossless FLAC bank built from those same samples. The main VPX builder also synchronizes the regular table’s neighboring VBS with the source script.

Balloon bumpers have tapered bodies, tied necks and curled ribbons. Their regular-hit cues (`sfx_sword1–3`) and task-hit cues (`sfx_hit1–3`) use a short rubbery balloon bop, without a reward chime. The task-hit IDs also serve other task shots, which share this sound. The underlying mechanical bumper contact remains audible.

To update effects in an existing extraction without resetting its installed music or speech, run `python scripts/build-party-audio.py --effects-only --install <extracted-table-directory>`, then assemble and audit with vpxtool. The default full-build path still resets source music before applying the music trial.

For an audio-only rebuild of an already built extraction:

```powershell
& .tools/blender/blender-4.5.16-windows-x64/4.5/python/bin/python.exe scripts/build-party-audio.py --install .work/finni-live-extracted
& .tools/blender/blender-4.5.16-windows-x64/4.5/python/bin/python.exe scripts/build-finni-callouts.py --install .work/finni-live-extracted
& .tools/blender/blender-4.5.16-windows-x64/4.5/python/bin/python.exe scripts/apply-music-trial.py
& .tools/blender/blender-4.5.16-windows-x64/4.5/python/bin/python.exe scripts/validate-party-audio.py
& .tools/vpxtool/vpxtool.exe assemble .work/finni-live-extracted output/live-vpx/Finni-Big-Day.vpx --force
& .tools/vpxtool/vpxtool.exe audit output/live-vpx/Finni-Big-Day.vpx
```

`output/finni-voice/finni-callouts-sampler.wav` auditions the voice alone, including the multiball stories, ball-save announcement and a selection of varied remarks/reactions. `output/party-audio/finni-audio-sampler.wav` auditions switch, spinner, tap, knock, rattle, bumper, doorbell and musical reward cues. Generated audio, speech cache and reports remain local; the committed scripts/configurations rebuild them. Validation checks every speech slot, full spoken coverage, PCM, levels, routing, source-script equality except for the approved scoop feed and multiball and main-task presentation, music attribution, and byte equality of all untouched sounds. Pass an extracted round-trip directory to the validator to check the assembled table as well.

Music priority is fixed: three-lock Friendship Multiball first, Cake Time second, and active tasks third, regardless of which started last. Disco Multiball and Disco Loops come next, in that order. Ending a mode restores the highest-priority remaining track. Task selection, saved-ball launches, and modes without a dedicated song keep the current soundtrack playing. The browser pauses each track when another takes over and resumes it at the same position. Standalone VPX restarts a track when returning to it. The normal table build applies the routing with `scripts/apply-multiball-music.py`. Run `scripts/package-browser-assets.py` after assembling the table to package the browser MP3s alongside the VPX and DMD assets. Browser tilt penalties remain disabled.

## Cookie baking task

Bake the Cookies replaces the former cake-baking chore across the v12 playfield, fitted insert lettering, animated DMD selection/instructions/completion, jackpot captions and three spoken callouts. Cake Time Multiball remains a separate cake-decorating mode. The internal task IDs, shot requirements and scoring are retained. See [cookie artwork and generation prompts](design/cookie-task-art.md). Run `scripts/validate-cookie-task.py` alongside the existing presentation, audio and registration checks.

### Lock-ramp difficulty tuning

The Friendship ramp guides close, near-vertical shots into the mouth after they clear the scoop-side posts. The approach assist leaves room for the adjacent spinner shot and gives qualified shots a horizontal speed floor of 28 for the climb and loop. Aligned shots already climbing Ramp010 retain their speed floor of 24. Both assists require at least 18 units of entry speed and are configured in `design/gameplay-tuning.json`. Run `scripts/test-lock-ramp-tuning.py` with an extracted table path to check the shipped script and collision geometry.


Mobile play uses simultaneous left/right touch zones with no browser tap highlight or long-press selection. Swipe left or right at least 24 CSS pixels on either flipper area to nudge sideways once per touch. The flipper stays held until release, including during upward thumb movement. Use the Nudge forward button in Controls for a forward nudge. Action remains a separate bottom button. Browser play disables tilt warnings and penalties by setting the table’s tilt sensitivity to zero at startup; nudge physics and strength are unchanged. Android Chrome can enter fullscreen using the top-right button. Phone landscape keeps its touch controls and places the DMD beside the table. Balanced is the initial camera; explicitly saved choices are preserved. The portrait render buffer fills the available stage without being shrunk as a wide image.

Run `scripts/check-mobile-player.py` with the project's Blender Python for headless Chromium layout, synthesized multi-touch, camera sizing, saved preferences, and fullscreen API recovery checks. It uses an isolated engine fixture, so it does not certify Android GPU performance or physics. Real-engine rendering was also checked in a Chromium phone viewport; physical Android frame rate and native fullscreen still require device testing.

The browser applies a sampler-precision compatibility patch to vpinball-wasm 0.3.4 before it compiles its shaders. Upstream's shared GLSL ES header sets high-precision floats but leaves texture samplers at their low-precision defaults. Depth and HDR texture samples need high-precision samplers as well; otherwise mobile GPUs can quantize depth and clamp lighting values. `browser/renderer.js` corrects these declarations in the engine's virtual filesystem without modifying the downloaded engine, table, or gameplay. See [WebGL precision guidance](https://developer.mozilla.org/en-US/docs/Web/API/WebGL_API/WebGL_best_practices). This corrects a confirmed portability defect; elimination of the recording's artifacts still requires verification on the affected Android GPU.

Run `scripts/check-mobile-player.py --renderer` to exercise the real VPX engine, verify that the precision declarations reach the compiled shaders, check all 80 shader programs for compile/link errors, and exercise flipper/cap animation, release, the rotating disco ball, both phone orientations, and camera changes. Captures stay local in `.work/renderer-review/`. These are desktop Chromium checks, not a physical Android GPU test.

The player uses the selected Pixel Cabinet interface: filled 1980s pixel lettering, a navy shell, pink/cyan accents and yellow primary actions. Its loading/start screen, settings, scores and replay share the same system. Press Start 2P and DM Sans are bundled with their OFL licenses under `browser/fonts/`; the title DMD and table-preview PNGs are also bundled and carry embedded source provenance. The actual table and live DMD artwork remain unchanged.

The table-first layout and touch controls retain the small help button on mobile and desktop. On phones, Start game and Play again request fullscreen where supported. On desktop, use the fullscreen button to enter or exit fullscreen. Flipper holds stay silent and show no floating Flip tabs. Settings and camera options remain behind help, and all copy uses functional labels and messages.

**Settings → Graphics** offers Automatic, Performance and Detailed. Automatic checks the real table’s rendering speed during loading, before Start game is enabled. It tries full detail, lower resolution with the same lighting, and Performance as needed. The start screen keeps the selected player count while the table reloads to try a lower tier. The chosen tier lasts for the browser tab session, and applying Automatic again resets it. Performance also caps textures at 2048 pixels and disables ambient occlusion, playfield reflections, and bloom. Detailed holds the engine’s resolution and lighting defaults. Applying a manual change restarts the game. The packed table download is transferred into the virtual filesystem without copying, then removed after the native table loads.

Run `scripts/check-mobile-player.py --profile` to compare both profiles with the real engine in desktop Chromium at a phone viewport. It verifies the texture cap reaches GPU allocations, checks shaders, checks that the packed upload is released, and saves frame samples plus captures under `.work/render-profiles/`. See [the measured results and remaining Android check](design/mobile-performance-2026-11-20.md).

`scripts/test-webkit-player.mjs` adds a separate Safari-engine smoke test using the real game, native shaders and flippers, camera/settings, missing-fullscreen recovery and short phone layouts. See [iPhone compatibility results and reproduction steps](design/iphone-compatibility.md). WebKit on Windows passes these checks; actual iOS audio, Apple GPU performance and physical touch/safe-area behavior remain unverified.
