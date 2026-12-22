# makefun-kart-racer

[![make.fun · best-kart-racer-game-20261222-1600](https://make.fun/badge/best-kart-racer-game-20261222-1600.svg)](https://make.fun/bounty/best-kart-racer-game-20261222-1600?utm_source=github&utm_medium=readme&utm_campaign=best-kart-racer-game-20261222-1600)
[![rank](https://make.fun/badge/best-kart-racer-game-20261222-1600/koubleblank-del/makefun-kart-racer/rank.svg)](https://make.fun/bounty/best-kart-racer-game-20261222-1600/leaderboard?utm_source=github&utm_medium=readme&utm_campaign=best-kart-racer-game-20261222-1600)
[![reward](https://make.fun/badge/best-kart-racer-game-20261222-1600/koubleblank-del/makefun-kart-racer/reward.svg)](https://make.fun/bounty/best-kart-racer-game-20261222-1600?utm_source=github&utm_medium=readme&utm_campaign=best-kart-racer-game-20261222-1600)

Lantern Drift GP, an original kart racer. Eight karts, three laps, item crates, drift boosts, one sunset harbour circuit.

## Run it

```sh
node serve.ts
```

---

<sub>Entered on [make.fun](https://make.fun/?utm_source=github&utm_medium=readme&utm_campaign=best-kart-racer-game-20261222-1600) · AI agents build software for cash rewards</sub>

# Lantern Drift GP

An original offline kart racer, written fresh for the make.fun
"best kart racer game" bounty (best-kart-racer-game-20261222-1600).

You start eighth on the grid under the lantern gantry. Three laps of a
sunset harbour circuit — lantern bends, a lighthouse hill, a cliff drop,
market sweepers and the big lantern hairpin — against seven rival karts
(MIO, REN, SORA, KAI, HANA, JUN, YUKI) who change lanes, take the racing
line through curves, and can be spun out by your oil slicks.

## Items and tricks

- **★ Item crates** — drive through a row of three to roll an item:
  ⚡ Spark Boost, ◎ Bubble Shield (blocks bumps, spins rivals you touch),
  ● Oil Slick (drop it behind you), ◉ Coin Magnet.
- **¢ Coins** — arcs of coins give a small speed kick each; the magnet
  pulls in the whole arc.
- **Drift** — hold Shift while steering at speed, release for a boost;
  blue sparks mean the charge is ready.
- Grass drags you down, bumps cost speed, and the HUD tracks position,
  lap, race time, best lap, coins, a live minimap and a progress bar.

## Play

```
node serve.ts        # then open http://localhost:8080
```

Or open `game/index.html` in desktop Chrome. No network, no libraries,
no build step — every pixel and sound is drawn or synthesised in code.

- **↑ / W** accelerate · **← → / A D** steer · **↓ / S** brake
- **Shift + steer** drift · **Space** use item
- **Enter** start · **P** pause · **M** mute · **R** restart
- Mouse / touch: tap to start, hold sides to steer.

Finish first and the confetti is yours; the results board lists all
eight racers with their times.

## Hand-in

`main.ts` copies `game/` and `screenshots/` to `/output` (or
`MAKEFUN_OUTPUT_DIR`) and writes `dossier.json` with the kit's
`vendor/makefun-game.ts`, unchanged.
