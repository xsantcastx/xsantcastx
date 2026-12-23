/**
 * recordings.mjs — the CC0 recordings behind the sounds whose recipe is null, and where each take is cut from.
 * SOURCES: file name in the download folder → page (licence checked there). CUTS: name → takes
 * [source file, from s, to s, options]. Options: `rate` (1.2 = higher and shorter), `hp` / `lp` filter Hz,
 * `drive` how hard peaks are held
 * down, `fade` seconds of fade-out, `loop` an ambience bed (12 s in, a seamless 10 s out).
 */
export const SOURCES = {
  'moans.ogg': 'https://opengameart.org/content/zombie-moans',
  'ghoul.ogg': 'https://opengameart.org/content/hungry-ghoul',
  'zombies/': 'https://opengameart.org/content/zombies-sound-pack',
  'rpg/': 'https://opengameart.org/content/50-rpg-sound-effects',
  'cc1/': 'https://opengameart.org/content/100-cc0-sfx',
  'cc2/': 'https://opengameart.org/content/100-cc0-sfx-2',
  'reload/': 'https://opengameart.org/content/gun-reload-sounds',
  'bfh/': 'https://opengameart.org/content/75-cc0-breaking-falling-hit-sfx',
  'metal/': 'https://opengameart.org/content/metal-impact-sounds',
  'ding/': 'https://opengameart.org/content/4-metal-dingsrings',
  'guns/': 'https://opengameart.org/content/the-free-firearm-sound-library',
  'plane.mp3': 'https://freesound.org/people/itinerantmonk108/sounds/648720/',
  'landA.mp3': 'https://freesound.org/people/DeltaCode/sounds/667655/',
  'openA.mp3': 'https://freesound.org/people/DeltaCode/sounds/667652/',
  'openB.mp3': 'https://freesound.org/people/DeltaCode/sounds/667653/',
  'flare.mp3': 'https://freesound.org/people/frankelmedico/sounds/348766/',
  'rainB.mp3': 'https://freesound.org/people/animationIsaac/sounds/162190/',
  'thunderA.mp3': 'https://freesound.org/people/Pingel/sounds/2689/',
  'thunderB.mp3': 'https://freesound.org/people/jzielke011/sounds/338088/',
  'thunderC.mp3': 'https://freesound.org/people/mikala_oidua/sounds/347562/',
  'splashA.mp3': 'https://freesound.org/people/patchytherat/sounds/531566/',
};

/**
 * One shot from the firearm library, starting 10 ms before it goes off. A real shot is one hard spike; `drive` holds the
 * spike down so the body and the echo behind it are heard, the way every game's gunfire is mastered.
 */
const shot = (file, at, len, drive = 5) => [`guns/${file}.wav`, at - 0.01, at + len, { hp: 35, drive, fade: len * 0.4 }];
const whole = (f, o = {}) => [f, 0, 9, o];
export const CUTS = {
  shot_ridgeback: [shot('AR-15/D_32P', 0.7, 0.75), shot('AR-15/D_32P', 5.64, 0.75), shot('AR-15/D_32P', 0.7, 0.75, 7)],
  shot_warden: [shot('1911/A_42P', 0.94, 0.6), shot('1911/A_42P', 5.0, 0.6), shot('Walther PPQ/X_39P', 1.4, 0.6)],
  shot_hornet: [shot('PPSh/P_30P', 0.96, 0.42), shot('PPSh/P_30P', 4.38, 0.42), shot('PPSh/P_30P', 8.24, 0.42)],
  shot_mule12: [shot('Mossberg/N_30P', 1.69, 1.1), shot('Mossberg/N_30P', 4.96, 1.1)],
  shot_longreach: [shot('Tikka/W_29P', 0.57, 1.6), shot('Tikka/W_29P', 5.66, 1.6)],
  shot_vigil: [shot('SKS/U_14P', 3.57, 1), shot('SKS/U_14P', 10.21, 1)],
  shot_stag: [shot('Marlin 336/I_22P', 0.74, 1.4), shot('Marlin 336/I_22P', 7.0, 1.4)],
  shot_gravedigger: [shot('AK-47/C_28P', 0.61, 0.65), shot('AK-47/C_28P', 3.25, 0.65), shot('AK-47/C_28P', 6.02, 0.65)],
  groan: [['moans.ogg', 0.24, 2.7, { fade: 0.3 }], ['moans.ogg', 3.64, 6.24, { fade: 0.3 }], ['moans.ogg', 11.58, 14.3, { fade: 0.3 }], ['moans.ogg', 7.5, 8.9, { rate: 0.85, fade: 0.3 }]],
  hunt: [whole('zombies/zombie-19.wav'), whole('zombies/zombie-16.wav'), whole('zombies/zombie-21.wav')],
  screech: [['ghoul.ogg', 2.24, 2.98, { rate: 1.12 }], ['ghoul.ogg', 3.16, 4.42, { rate: 1.18 }], ['ghoul.ogg', 21.78, 22.62, { rate: 1.3 }]],
  gurgle: [['ghoul.ogg', 29.15, 30.4, { rate: 0.85, fade: 0.2 }], ['ghoul.ogg', 32, 34.36, { rate: 0.88, fade: 0.2 }]],
  zombie_die: [['moans.ogg', 10.42, 11.3, { fade: 0.2 }], ['ghoul.ogg', 26.48, 27.62, { fade: 0.2 }], ['zombies/zombie-17.wav', 0, 9, { fade: 0.4 }]],
  mag_out: [['reload/gunreload1.wav', 0.1, 0.4, { fade: 0.1 }]],
  mag_in: [['reload/gunreload1.wav', 1.26, 1.57, { lp: 9000, fade: 0.08 }]],
  bolt: [['reload/assaultriflereload1.wav', 1.0, 1.5, { lp: 9000, fade: 0.08 }]],
  step: [whole('rpg/footstep01.ogg'), whole('rpg/footstep03.ogg'), whole('rpg/footstep07.ogg'), whole('rpg/footstep08.ogg')],
  door_open: [whole('rpg/doorOpen_1.ogg')],
  door_close: [whole('rpg/doorClose_4.ogg')],
  door_bang: [whole('cc1/slam_03.ogg'), whole('cc1/slam_04.ogg'), whole('cc2/sfx100v2_wood_hit_01.ogg')],
  glass: [whole('cc2/sfx100v2_glass_05.ogg'), whole('cc2/sfx100v2_glass_03.ogg')],
  pickup: [whole('rpg/cloth1.ogg', { fade: 0.1 }), whole('rpg/clothBelt.ogg', { fade: 0.1 })],
  bandage: [whole('rpg/clothBelt2.ogg', { rate: 0.8 })],
  scrap: [whole('rpg/handleCoins.ogg')],
  // Your own hits: a short dry knock (it plays up to ten times a second), a clink on plate, a ring as the plate gives.
  hit_mark: [['bfh/bfh1_hit_05.ogg', 0.004, 0.09, { lp: 6000 }], ['bfh/bfh1_hit_09.ogg', 0.034, 0.12, { lp: 6000 }], ['bfh/bfh1_rock_hit_01.ogg', 0, 0.09, { lp: 6000 }]],
  hit_armour: [['metal/clink1_0.wav', 0.03, 0.17], ['metal/clink2.wav', 0.04, 0.17], ['metal/clink3.wav', 0.025, 0.17]],
  armour_break: [['metal/bing1.wav', 0.03, 0.55, { rate: 0.8, drive: 2, fade: 0.2 }]],
  find_rare: [['ding/ding.4.ogg', 0.01, 0.64, { fade: 0.25 }]],
  find_epic: [['ding/ding.2.ogg', 0.12, 1.7, { rate: 0.8, fade: 0.9 }]],
  plane: [['plane.mp3', 0, 11.5, { fade: 4 }]], // overhead at about 4.5 s (client/sound.ts PLANE_NEAR_S)
  crate_land: [['landA.mp3', 0, 1, { rate: 0.8, fade: 0.1 }]],
  crate_open: [['openA.mp3', 0, 2, { fade: 0.2 }], ['openB.mp3', 0, 2, { fade: 0.1 }]],
  // The weather (sim/weather.ts): steady rain, thunder near and far, and a boot in a puddle.
  bed_rain: [['rainB.mp3', 18, 30, { hp: 120, loop: true }]],
  thunder: [['thunderA.mp3', 0.45, 5.5, { fade: 2.5 }], ['thunderB.mp3', 0.05, 6, { fade: 3 }], ['thunderC.mp3', 0.45, 6.5, { fade: 2.5 }]],
  splash: [['splashA.mp3', 1.92, 2.35, { fade: 0.15 }], ['splashA.mp3', 2.52, 3.05, { fade: 0.15 }], ['splashA.mp3', 3.75, 4.1, { fade: 0.12 }]],
  flare: [['flare.mp3', 0, 2.8, { hp: 200, drive: 5, fade: 1.2 }]],
};
