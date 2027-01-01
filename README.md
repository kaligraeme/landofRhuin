# Land of Rhuin

A four-player co-op hack-and-slash dungeon RPG that runs in the browser. Form a party of four (Tank,
Mage, Ranger and Duelist) and carve through a dungeon generated fresh for every run. Every dungeon
belongs to one of three monster clans: **Orcs**, **Dragons and their cultists**, or the **Undead**.
Each run has waves of monsters, then 3 or 4 bosses whose attacks are marked on the ground before
they land. Players queue together or alone, and AI companions fill any role nobody is playing.

Combat is aimed and hands-on. Hold the mouse to swing your weapon's combo (the Tanks and the Duelists
climb five hits that grow stronger as they land, and the fifth powers up the next skill), fire skills
toward the cursor, and dodge-roll through danger. The dungeon structure takes its cues from big fantasy MMO
dungeons: a finder queue with a ready check, aggro and taunts, sealed boss arenas, and orange
telegraphs to step out of. Teamwork is the heart of it: monsters hit far too hard for anyone but the
Tank to take, the Tank needs a healer to last, and the damage dealers have to keep their aggro
under the Tank's. The names, art, skills and bosses are the game's own; a few heroes borrow the
colours and feel of familiar fantasy archetypes (the Dragoon's dark violet dragon armour and
leaping lance, for one) without copying any particular character.

![Fighting Old Ironjaw the Ogre in an Orc stronghold](docs/screenshots/orc-boss.jpg)

![The title screen with every hero](docs/screenshots/title.jpg)

## Quick start

You need Node.js 20.19 or later.

```sh
npm ci
npm run build
npm start            # http://127.0.0.1:8787
```

Open the address, pick a name, choose a role and a hero, set **AI companions fill empty roles**
to **Now**, and press **Join Queue**. Accept the ready check with **Commence**.

To play with friends on your network, start the server with `npm start -- --host 0.0.0.0` and
have them open `http://<your-ip>:8787`. One player shares their **party code**; the others type
it into **Party code** and press **Join**. The party leader then joins the queue.

| Server option | Effect |
| --- | --- |
| `--port 8787` | Port for the web page and the game socket. |
| `--host 127.0.0.1` | Interface to listen on. Use `0.0.0.0` for LAN play. |
| `--quick` | Monsters have a quarter of their health. Good for trying things out. |
| `--countdown 5` | Seconds before the entrance barrier drops. |
| `--clan orc` | Make every dungeon belong to one clan: `orc`, `dragon` or `undead`. |
| `--companions flameWarden` | AI companions play these heroes (comma-separated hero ids) where their role has one, even a Mage who is not the healer. |

For development, `npm run dev` runs the server with reload on port 8787 and the Vite client on
http://localhost:5173 (it forwards the game socket to the server).

## Controls

| Input | Action |
| --- | --- |
| W A S D | Move |
| Mouse | Aim. Your hero always faces the cursor. |
| Hold left mouse | Basic attack: your weapon's combo, five hits for a Tank or a Duelist (see [Five-hit combos](#five-hit-combos) and [The Gleam](#the-gleam)), three for a Mage or a Ranger |
| Right mouse | Weapon special |
| Q, E, R | Weapon skills |
| F | Weapon ultimate |
| 1, 2 | Role skills |
| 3 | Elixir (restores 35% HP) |
| Space | Dodge roll: a short roll during which nothing can hurt you. Costs stamina. |
| T | Follow the Tank, or the party member you selected |
| Tab, F1 – F4 | Select an enemy or a party member to see them in the target frame |
| Mouse wheel | Zoom |
| Enter | Chat |
| M | Music on or off (the ♪ button and slider by it set the volume) |

Every skill is aimed at the cursor:

- **Arcs and thrusts** hit everything in front of you.
- **Projectiles** fly until they hit something; some pierce or explode.
- **Ground skills** land where you point, some after a short delay, shown as a blue marker.
- **Dashes and leaps** carry you through or onto your enemies.

A few heavy skills have a short wind-up; moving or rolling cancels it. The Blademaster can walk through
Executioner's: it falls from where they are by then, toward where they point.

After a skill you can use no other for a quarter of a second. **A press in that time waits its turn:**
it goes off as soon as it can, toward where you point by then. If you press two, the last one counts,
and a dodge roll drops it. A press on a skill still on cooldown, or during a wind-up, does not wait.

## Roles and heroes

Pick a role, then one of its heroes. Each hero carries one weapon of their own, so choosing your
hero chooses your weapon. A role starts on its first hero until you pick another.

| Role | Strengths | Heroes |
| --- | --- | --- |
| **Tank** | The only hero who can take the monsters' blows: 16,000 health and 55% damage reduction. Builds three times the aggro, holds it, and loses it three times slower. Needs a healer in a long fight. *Rallying Bulwark* gives the whole party 20% damage reduction and a barrier. | **Dark Knight**: a two-handed greatsword · **Guardian**: sword and shield, a paladin with healing light |
| **Mage** | Offensive and healing spells. | **Sage**: a two-handed staff crowned with an orb (the healer) · **Spellblade**: a mystic sword and a wand |
| **Ranger** | High damage from range. A glass cannon: low health, 15% more damage taken. | **Arbalest**: a crossbow · **Bowmaster**: a longbow |
| **Duelist** (melee) | The highest damage in the party, and the easiest to fall: low health, 20% more damage taken. | **Dragoon**: a two-handed lance · **Blademaster**: twin blades · **Flame Warden**: a burning blade, and the Firebeast within |

| Weapon | Hero | Special (RMB) · Q · E · R · Ultimate (F) |
| --- | --- | --- |
| Greatsword (Tank) | Dark Knight | Parry (3s guard, then a great slash that gives back all it absorbed) · Gravebreaker (leaps high and comes down on the crowd, throwing it into the air) · Dread Leap (leaps in, up to 8 tiles) · Deathless (5s: no monster can hurt you, 50% more damage) · Ruination (costs 50% of your maximum health: four massive strikes rain on your aim) |
| Sword & Shield (Tank) | Guardian | Flash (blinding light: foes are slowed and miss) · Dawnbreak (light bursts out around you and stuns) · Dawnglide (glides in, 8 tiles through foes) · Shield's Up! (5s: no monster can hurt you, and allies near you take half damage) · Luminaire (massive damage to every enemy in sight) |
| Staff | Sage (healer) | Mending Light (heal circle) · Arcane Orb · Sanctuary (healing ground) · Meteor · Resurrection |
| Mystic Sword & Wand | Spellblade | Runic Ward (barriers) · Spellblade Rush · Arc Lightning · Lifebinding Sigil (damage and heal) · Astral Cleave |
| Crossbow | Arbalest | Piercing Bolt · Explosive Bolt · Tumble Shot · Scattershot · Siege Barrage |
| Longbow | Bowmaster | Charged Shot · Volley · Snare Trap · Fan of Arrows · Rain of Ruin |
| Lance | Dragoon | Piercing Thrust (one long thrust, 8 tiles) · Sweeping Strike (takes the crowd's legs from under it) · Vault Strike (vaults over the crowd, up to 7 tiles) · Wyrm's Reach (6s: a giant lance of light, 5 tiles more reach and 15% more damage) · Skewer (a 9-tile charge, potency 680) |
| Twin Blades | Blademaster | Executioner (both blades come down in a cross) · Galeturn (a spin that drags foes in and stuns them) · Blademaster's Lunge (4 tiles through your foes, twice) · Twin Tempo (6s: attacks twice as fast) · Cataclysm Blades (a ruinous spin, potency 900) |
| Ember Blade | Flame Warden | Inferno Burst (blows up the ground just ahead of you) · Blazing Crescent (a crescent of flame that pierces a whole line) · Flashfire (a 7-tile dash that sets foes on fire) · Kindle (6s: every blow flares and sets foes on fire) · Firebeast (see below) |

Role skills: the Tank has **Challenge** (taunt everything nearby) and **Rallying Bulwark**. The
Mage has **Arcane Blink** and **Mana Font**. The Ranger has **Vault** and **Field Dressing**. The
Duelist has **Bloodrush** (more damage dealt, more taken) and **Second Wind**.

The Sage's Staff is the party's healer. An AI companion filling the Mage slot is always the Sage
(unless the server is started with `--companions` naming another Mage, which comes first); the other
AI companions play any of their role's heroes. A party without a Staff gets the *Ward of Rhuin*: 15% less damage taken and a slow heal in combat.

In AI-only test runs, Duelists deal about 1,700 damage per second (the Flame Warden over 2,000),
Rangers about 1,100, Mages about 700 and Tanks 600 (Guardian) to 800 (Dark Knight, a fifth of it with
the slashes of his Parry).

### The Tanks' skills

Both Tanks are built the same way, so what you learn on one you can use on the other. Each key has
its job, and each Tank does it differently:

| Key | Its job | Dark Knight | Guardian |
| --- | --- | --- | --- |
| **Q** | Attack and crowd control | **Gravebreaker**: 0.6s high in the air, where nothing can touch you, then potency 240 to every foe within 4.5 tiles, thrown into the air and helpless for 1s | **Dawnbreak**: potency 230 to every foe within 4.5 tiles and a 1s stun, at once |
| **Right mouse** | Blunt the monsters' attack | **Parry**: for 3s you stand your ground and take only 10% of all damage. Then a slash over your shoulder, in a half circle 4.5 tiles ahead, deals everything the parry absorbed to each foe it strikes | **Flash**: for 6s every foe in sight within 8 tiles is slowed and misses 40% of the blows and shots it aims (a boss 20%) |
| **E** | Close the gap | **Dread Leap**: up to 8 tiles to your aim, potency 180 to every foe within 3 tiles of where you land | **Dawnglide**: 8 tiles straight through your foes, potency 180 to each |
| **R** | Five seconds nothing can hurt you | **Deathless**: and your attacks deal 50% more damage | **Shield's Up!**: and every ally within 8 tiles takes 50% less damage |

- **A parry is a promise.** You are rooted until it ends, and every other skill waits, though your
  place in the combo does too. A dodge roll breaks it off, but then the slash is lost. The slash goes
  where you aim *when it falls*, not when you raised your guard, and what it absorbed is not shared
  out: five foes in the arc each take *all* of it. The guard burns hotter and the bar over your hotbar
  counts up as it absorbs. Raise it for a tank-buster or a whole pack; a parry nobody strikes gives
  back nothing.
- **Foes in the air can do nothing**, and lose whatever they were casting. A stunned foe has stars
  turning over its head for as long as it is held. Bosses, elites and sentries cannot be thrown, nor
  stunned; on a boss, a knock-up or a stun builds stagger instead.
- **A blinded monster misses only what it aims at someone**: swings, cleaves, shots, bolts and
  tank-busters. The markers on the ground, raid-wide damage and the party's shared marks never miss.
  What misses shows as **Miss**, and the blinded have a band of white light across their eyes.
- **Half is half.** The 50% of Deathless and of Shield's Up! multiply what everything else adds up to
  (`timesDealt`, `timesTaken`), so they are worth the same whatever other effects are on you.
- **Shield's Up! moves with the Guardian.** Allies are covered while they stand within the dome, wherever
  they were when it went up, and no longer once they step out of it.
- **Deathless and Shield's Up! stop monsters from hurting you, not from moving you**: a knockback
  still throws you. (One passes beneath a Dark Knight in the air with Gravebreaker.) Both dim and
  flicker in their last second.
- **Neither Tank heals themselves** any more, beyond the Elixir. In a long fight they need the healer.

The rules for them are in `content/classes.ts` (`commit`, `during`, `liveAim`, `aloft`), `content/statuses.ts`
(`absorb`, `miss`, `aura`, `airborne`) and `sim/combat.ts`; how they look is in `client/game/tankFx.ts`
and `client/game/flight.ts`.

### The Duelists' skills

The three Duelists share a structure too, built round one rule: **a foe that is *open* takes double
damage from your right click.**

| Key | Its job | Dragoon | Blademaster | Flame Warden |
| --- | --- | --- | --- | --- |
| **Q** | Attack and crowd control | **Sweeping Strike**: potency 160 to every foe within 5 tiles in front of you, swept off its feet and stunned for 1s | **Galeturn**: potency 160 to every foe within 4.5 tiles, all around, dragged up to 3 tiles in and stunned for 1s | **Blazing Crescent**: potency 100 to every foe in a line up to 11 tiles long; they burn for 6s and are slowed for 3s |
| **Right mouse** | The heavy blow, double on an open foe | **Piercing Thrust**: potency 400 to every foe in sight in a line 8 tiles long | **Executioner**: potency 450 to every foe in a broad line 5 tiles long, after a 0.4s wind-up they can walk through | **Inferno Burst**: potency 450 to every foe within 3 tiles of a blast just ahead of you |
| | Their own opening | A foe winding up a heavy attack or a spell (its cast bar shows) | A foe below half its health | A foe they set on fire in the last 2s |
| **E** | In, or out | **Vault Strike**: over the crowd, up to 7 tiles to your aim, potency 180 to every foe within 2.5 tiles of where you land | **Blademaster's Lunge**: 4 tiles through your foes, potency 80 to each, and once more within 2s | **Flashfire**: 7 tiles through your foes, potency 100 to each; they burn for 6s |
| **R** | Six seconds all out | **Wyrm's Reach**: your combo and Piercing Thrust reach 5 tiles further, and you deal 15% more damage | **Twin Tempo**: you attack twice as fast, a swing every 0.45s, and the wind-ups of Executioner and Cataclysm Blades are halved | **Kindle**: every blow flares for potency 50 more and sets the foe on fire |

Q and the right click are ready again after 8s, E after 9s and R after 30s, whichever Duelist you play.

- **What opens a foe.** One that is stunned, in the air, off its feet or staggered is open to every
  Duelist, whoever did it: a Tank's Gravebreaker or Dawnbreak lays a whole pack open. Each Duelist
  has an opening of their own as well, so nobody has to wait for a Tank. The damage is doubled once,
  however many reasons there are. It is the right click's alone: no other skill gains by it, nor does
  the combo.
- **Q, then right click.** Your Q leaves a pack open for long enough to follow it. No stun holds a boss,
  an elite or a sentry, so on them it is your own opening that counts, or the 4 seconds a boss is
  staggered.
- **Turquoise means open.** An open foe has a turquoise ring round its feet, and your right-click slot
  wears the same ring while one is within reach, whether or not you are aiming at it. When the blow
  finds one, its number is turquoise too, larger, and reads **OPEN**.
- **The Lunge comes twice.** After the first, its slot stays lit for 2s with a **2** in the corner and
  an edge that runs down. Lunge again in that time, any way you like: on through them, or back out. The
  second costs nothing, for the cooldown runs from the first. It takes a press of its own: a key held
  down does not spend it.
- **R does not protect you.** Unlike the Tanks', it is all attack, and a bar over the hotbar counts its
  seconds down. What gets you out of trouble is E, during which nothing can touch you, and the dodge
  roll.

![Each Duelist's Q opening a pack of foes, and their right click striking it for double](docs/screenshots/duelists-openings.jpg)

In the world each skill is drawn out to exactly where it strikes: a wave of dust, a gale along the floor,
a lane of fire. Foes off their feet lie on their backs, foes on fire have flames on them, and R shows on
the weapon itself for as long as it lasts: a giant lance of light, crimson edges, a torch.

The rules are in `content/classes.ts` (`opening`, `isOpen`, `again`, `lengthened`), `content/statuses.ts`
(`reach`, `flare`, `ignite`, `prone`) and `sim/combat.ts`. Which foes the client shows as open is in
`client/game/openings.ts`, and how the skills look in `client/game/duelFx.ts` and `client/game/flight.ts`.

How the three compare, played by AI companions. The dungeons are the same 48 with a
Guardian–Sage–Bowmaster party and with a Dark Knight–Sage–Arbalest one, 96 runs for each Duelist, and
every run was cleared. The dummies are two minutes alone, without the ultimate; they never strike, so the
Dragoon's own opening never comes, and their health keeps falling from full to nothing:

| | Dragoon | Blademaster | Flame Warden |
| --- | --- | --- | --- |
| Damage per second over whole dungeons | 1,690 | 1,660 | 2,030 |
| Right-click blows that find their foe open | 77% | 62% | 92% |
| Time to clear a dungeon | 12:34 | 12:34 | 11:48 |
| Falls, and party wipes, per run | 0.16, 0.05 | 0.26, 0.03 | 0.44, 0.10 |
| Damage per second to one dummy, and to four | 1,450, 5,740 | 1,540, 6,250 | 1,720, 6,880 |

The Flame Warden, who stands closest, falls the most. The wipes, and the falls of the other two, are too
few to tell apart. A scripted player on a pack of four at full health deals 6% more damage as the Dragoon
and 8% more as the Blademaster with Q first and the right click straight after than with a right click
whenever it is ready. The Flame Warden gains 2%, for their fires open most foes anyway. So does the
Blademaster's own opening once foes are below half their health: over a pack's whole life the 8% comes to
less than 2%.

### Five-hit combos

A Tank's or a Duelist's left click is a combo of five skills. Each has its own name, reach and
animation, and each is stronger than the one before: **potency 150, 200, 250, 300, then 350**, and
round to the first again.

| Hero | 1 · 150 | 2 · 200 | 3 · 250 | 4 · 300 | 5 · 350 | A swing every |
| --- | --- | --- | --- | --- | --- | --- |
| Dark Knight | Heavy Slash (sweep, 3.6) | Spinning Slash (all around, 3.6) | Kick-Slash (sweep, 3.6) | Cross Slash (wide sweep, 3.8) | Guillotine (line, 4.4) | 1.05s |
| Guardian | Oath Slash (sweep, 3.3) | Rising Edge (sweep, 3.3) | Shield Bash (line, 3.4) | Halo Sweep (all around, 3.4) | Dawnfall (sweep, 3.6) | 1.05s |
| Dragoon | Lance Thrust (line, 3.8) | Rising Talon (sweep, 4) | Haft Sweep (wide sweep, 4) | Fang Flurry (line, 4.4) | Wyrmfall (line, 4.8) | 0.8s |
| Blademaster | Sabre Slash (sweep, 3.8) | Backhand Slash (sweep, 3.8) | Scissor Slash (sweep, 3.8) | Cyclone Slash (all around, 3.8) | Twin Moons (sweep, 4.1) | 0.9s |
| Flame Warden | Ember Slash (sweep, 2.8) | Searing Cut (sweep, 2.8) | Flare Thrust (line, 2.9) | Ring of Fire (all around, 2.8) | Pyre Drop (wide sweep, 3.2) | 0.65s |

The numbers in brackets are tiles, measured from the hero's centre. A swing waits for the next of the
server's ticks, so held down they come some 0.04s further apart than the table says.

- **Only a hit that lands moves the combo on.** If a swing strikes nothing, the next one is the same
  hit again, so a miss costs time but not your place.
- **Your place is held for 3 seconds** after the last combo hit that landed, whatever else you do
  (the seconds you spend rooted in a Parry do not count): use a skill, dodge out of a telegraph,
  step to the next foe, then go on from where you were. After that the combo starts over.
- **The left-click slot shows the hit that comes next**, a pip for each hit landed on the way to it,
  and a line that runs down as the 3 seconds do.

So it pays to know where you are in it: save the all-around hit for when you are surrounded, line the
thrusts and drops up on a boss, and do not let a fifth hit lapse: it makes your weapon gleam (below).
The Tanks' fifth hits also build a boss's stagger. The rules are in `content/classes.ts` (`combo`) and `sim/combat.ts` (`basicAttack`),
the numbers in `constants.ts` (`COMBO_START`, `COMBO_STEP`, `COMBO_HOLD`).

The Mages' and the Rangers' three-hit chains, and the Firebeast's claws, move on with every swing.

### The Gleam

**Land the fifth hit of your combo and your weapon gleams for 4 seconds: the next right-click, Q, E
or R you use gets its Gleam bonus.** There is one Gleam at a time, so each time round you choose
where it goes. Every one of the four does something different with it:

| Hero | Special (RMB) | Q | E | R |
| --- | --- | --- | --- | --- |
| Dark Knight | Parry · **BREAK**: the slash stuns every foe it strikes for 1.5s and builds a boss's stagger | Gravebreaker · **GATHER**: reaches 7 tiles instead of 4.5 and drags the foes it lifts toward you | Dread Leap · **STUN**: 1.5s where you land | Deathless · **POWER**: 75% more damage instead of 50% |
| Guardian | Flash · **DAZZLE**: foes in the light, bosses too, deal 10% less damage for 6s | Dawnbreak · **STUN**: 2s instead of 1s | Dawnglide · **SHIELD**: a barrier of 6% of their health for the rest of the party | Shield's Up! · **HEAL**: heals the rest of the party for 10% |
| Dragoon | Piercing Thrust · **POWER**: potency 500 instead of 400 | Sweeping Strike · **SHIELD**: a barrier of 12% of your health | Vault Strike · **STUN**: 1.5s where you land | Wyrm's Reach · **READY**: Piercing Thrust is ready again at once |
| Blademaster | Executioner · **SWIFT**: potency 550 instead of 450, with no wind-up | Galeturn · **LIFE**: heals you for 20% of the damage | Blademaster's Lunge · **COMBO**: the combo goes on from its third hit | Twin Tempo · **LASTS**: 8s instead of 6s |
| Flame Warden | Inferno Burst · **SPREAD**: reaches 4.5 tiles instead of 3, with potency 500 instead of 450 | Blazing Crescent · **WIDE**: twice as wide, and its fire burns for 12s instead of 6s | Flashfire · **SLIP**: sheds 40% of your aggro on the foes you dash through | Kindle · **SHARE**: for those 6s the blows of the rest of the party set foes on fire too |

- **The hotbar says so in white.** The last pip of the attack slot is a diamond, which turns white
  when your next swing is the fifth. Once it lands, the skills that would take the Gleam get a white
  frame, the word for their bonus, and a line that runs down as the 4 seconds do. A skill on cooldown
  shows its word dimly and lights up if it is ready in time. In the dungeon your weapon glints, and
  flares on the skill the Gleam goes into; you see your friends' glints too.
- **An attack that would strike nobody keeps it**, as does a Flash that would blind nobody, just as a
  miss keeps your place in the combo: dashing or vaulting out of trouble never wastes a Gleam.
  (Two take it in any case: Blazing Crescent, which flies off to find its foes, and Parry.)
- **It never pays to wait before you defend yourself.** Parry, Deathless and Shield's Up! protect you
  by exactly as much with a Gleam as without: what it adds goes to your party, or against the foes.
  (A gleaming Flash also takes a tenth off the blows that still land, on you as on anyone.) A Gleam is
  spent when you press the skill, so it is safe through the 3s of a Parry.
- **Another fifth hit** while your weapon gleams only starts the 4 seconds again. Ultimates, role
  skills, the Elixir and the dodge roll neither use it nor lose it; a fall or the Firebeast ends it.

A gleaming right click is still doubled on an open foe. AI companions use the Gleam too: they hold a
skill back when the next swing is the fifth, though never past the moment an opening closes, and spend
it where it does the most. Monsters have 5% more health and damage because of it, and bosses' stagger
bars are a tenth longer (`MONSTER_HEALTH`, `MONSTER_DAMAGE`).
The bonuses are the `gleam` entries in `content/classes.ts`, the rules are in `sim/combat.ts`
(`gleamNow`) and the times in `constants.ts` (`GLEAM_WINDOW`, `GLEAM_GRACE`).

### The Flame Warden and the Firebeast

The third Duelist is a fast, aggressive glass cannon. Their combo is the quickest of any Duelist's (a
blow every 0.65s) and the shortest: 2.8 to 3.2 tiles, where the Dragoon's reaches 3.8 to 4.8 and the
Blademaster's 3.8 to 4.1. They have the most sustained damage of the three, and pay for it by standing
closest to what they fight.

**Their fire is their opening.** Blazing Crescent, Flashfire and every blow under Kindle set a foe on
fire, and for 2 seconds after that it is open to Inferno Burst. No stun is needed, so it works on a boss
or an elite as well as on anyone. The fire burns on after that (potency 60 every 3 seconds) but opens
nothing until it is lit again, and nor does fire from anyone else: a Meteor's, or that of friends sharing
a gleaming Kindle.

Their ultimate, **Firebeast** (F, a 90-second cooldown), engulfs them in flame: for 5 seconds they *are*
the Firebeast.

- **It only has its claws.** Holding the attack button swings the Firebeast's three-claw chain, one
  swipe every 0.45s through everything within 3 tiles in front of it, each at **potency 1000**. The
  form takes 0.8s to take shape, so a full form lands ten claws. Every other skill, the role skills,
  the Elixir and the dodge roll are refused until it ends (greyed on the hotbar, with a bar
  counting the form's seconds down).
- **No monster can hurt it.** Blows, bolts and arrows, every ground mechanic and damage over time
  (even from a monster that has since died) show **Immune** instead of a number. Knockbacks still
  move it, and the heroes around it are hit as ever. It still stands in the way: in a stack it takes
  its share, so the others' shares are smaller, and a shot that crosses it stops on it rather than
  flying on to whoever is behind.
- **Buffs.** The form is balanced on its ten swipes, so Kindle does not flare on the claws, though its
  fire still catches on every foe they strike. Bloodrush, the Echo of Rhuin and a staggered boss's
  weakness do raise their damage, because they multiply damage, not potency; Bloodrush has to be used
  first, since role skills wait during the form, and its cost (15% more damage taken) only bites once
  the form ends.
- **Aggro works as ever.** Ten claws at 1000 potency pull monsters onto the Firebeast. They cannot
  hurt it, but they are still after the Warden when the form ends, so the Warden needs to be near the
  Tank by then (the hotbar warns them), and the Tank needs to take them back. A boss that begins a
  tank-buster on the Firebeast in its last four seconds lands it on the Warden once the form is gone:
  they have to roll through it (a roll is ready, since the form cannot spend stamina).

An AI Flame Warden takes the form when a fight worth it is on (a boss, or a pack with plenty of
health left in reach of the claws), and while transformed only attacks: no skills, no rolls, no
easing off their aggro and no running to the Tank. They ignore only the markers that land while the
form holds; one that lands after it is as deadly as ever, so they step out of it as they would as the
Warden. Like every AI damage dealer, they roll through a buster on them as it lands, the way that
keeps it off the others: one begun on the Firebeast, or one the boss begins on them after the form
because the claws' aggro still holds it. An AI Tank leaves the monsters on the Firebeast be and
saves its taunt until the form has 0.8 seconds left, then takes them all back, the boss too, so
they are on it when the form ends (sooner, and the last claws would pull them away again). A player
Tank's hotbar says how many are on the Firebeast and for how long, and counts them as loose for its
last second and a half.

In the test dungeons above the Firebeast comes out about eight times a run and deals a fifth of the
Warden's damage. What fells the Warden is mostly the routine blows of ordinary monsters (16 of 42 falls)
and spread markers (15).

## Aggro and teamwork

Every monster keeps its own aggro table: how much each hero has drawn its attention. It attacks
whoever tops that table.

- **Damage builds aggro**, one point per point of damage. The Tank builds three times as much.
  Gravebreaker and Dawnbreak build four times as much again, and Parry's slash three times. Dread Leap
  and Dawnglide build three times as much and a flat 4,000 on top, and Flash, which deals no damage,
  a flat 2,500. Ruination and Luminaire build half as much again.
- **Healing builds aggro** on every monster in the fight within 30 tiles of the healer: 0.6 per
  point actually healed. Overhealing does not count.
- **First contact** adds a flat 1,500 the first time a hero strikes a monster, twice that for the
  Tank, so whoever opens the fight gets its attention. Healing near a monster does not count
  as contact.
- **Unhinged damage builds aggro fast.** A hero's recent damage on a monster runs hot and cools by
  half every 2 seconds. Once it passes about 4,500, every blow counts double, rising to 3.5 times.
  A Duelist who unloads everything on one target pulls it.
- **Monsters are sticky.** To pull a monster off its target you need 10% more aggro than the
  target has, or 30% more if the target is the Tank.
- **Aggro fades** by 3% a second, the Tank's by 1%, so a Tank who keeps working holds what they
  have taken. **Challenge** puts the Tank at the top of every table within 9 tiles and
  turns those monsters on them at once.

Monsters hit hard. Blows aimed at their aggro target (routine swings and a boss's routine
attacks, heavy cleaves, bolts and arrows) deal three times the damage they used to, and tank
busters about 65% more. Wide area attacks and the other boss mechanics are unchanged. Monsters
have 80% more health than before and bosses 30% more, so fights last long enough for aggro to
matter.

What that means in a fight:

- Standing still with a pack of three on them, a Duelist, Ranger or Mage falls in 3 to 5 seconds.
  Fighting back with no Tank to run to, nearly every one of them falls to a wave of five within 2 to
  12 seconds (the Flame Warden too, unless the Firebeast is ready). A pack of only three is a fairer
  fight: the Blademaster beats it four times in five and the Dragoon two in three. The Flame Warden
  always does with the Firebeast ready, and about one time in four without. The Rangers and the
  Spellblade seldom do, and the Sage can sometimes hold out for a minute by healing.
- A Tank lasts far longer: about 11 seconds standing still, and much longer fighting.
- Alone against a wave of five, the Guardian falls, mostly in 27 to 38 seconds. The Dark Knight, who
  gives the wave its own blows back, beats it six times in ten and otherwise falls in 29 to 45, but a
  second wave three seconds later finishes him 97 times in 100. With the Staff healer behind them,
  both clear a wave every time, and a second one straight after nine times in ten.
- Either Tank keeps a party alive. Over 288 test dungeons, half of them with each, AI parties wipe in
  8% of the Dark Knight's runs and 6% of the Guardian's, and either Tank falls 0.09 times a run. The
  monsters of a fight spend about 3% of it on someone other than the Tank. (Count on a thousand runs or
  so to tell one setting from another: two sets of 192 with the same rules can come out at 4% and 10%.)
- An AI Dark Knight meets nine tank-busters in ten with Parry or Deathless. An AI Guardian meets seven
  in ten with Shield's Up!, or has blinded the boss that swung.

Reading aggro on screen:

- **The target frame** lists the top four on your target's table, your own row marked. Each is
  a share of the aggro of the hero it is on, who reads 100%. The monster turns at 110%, or 130% if
  it is on the Tank. A row close to that line turns orange.
- **Over a monster's name:** a pulsing red **!** means it is coming for you. If you are the
  Tank, a gold **◆** marks the ones on you and an orange **◇** the ones loose on the party.
- **By the hotbar:** "Pulling aggro: 118% of the tank's (it turns at 130%) — ease off" when you
  are close to pulling a monster off the Tank; "You have aggro! … get to the tank" when
  something has come for you. The Tank sees "2 loose on the party — grab them!", or, for monsters
  on the Firebeast, how many there are and how long until they must be taken back.
- A hit your barrier takes in full shows as **Blocked**, and one that cannot hurt you as **Immune**;
  otherwise you see what got through.

AI companions play by the same rules. Damage dealers ease off a monster when they come close to
the Tank's aggro, leave a Tank who is rooted in a Parry more room still, and run to the Tank when
something comes for them. An AI Tank goes after whatever gets loose with its gap-closer and its taunt,
aims its leaps and glides where they take hold of the most monsters, and keeps them for the next wave
when the last of this one is about to fall. It breaks off spells that can be broken off, with the
gap-closer first when the caster is out of reach. Both know what a boss does next, as anyone does who
has fought it a few times:

- The Dark Knight keeps Parry for a tank-buster due within 10 seconds and begins it so that the blow
  lands inside its 3 seconds; otherwise he uses it once every monster is firmly on him, and turns the
  slash to where most of them stand. He never roots himself with a spread or stack marker about to
  land, or an area he would still be standing in when he is free.
- The Guardian blinds a pack, or a boss, as soon as the fight has begun, and meets a tank-buster with
  Shield's Up!, late enough that most of its 5 seconds are still to come.
- Neither opens a fight with Deathless or Shield's Up!: they are for a tank-buster nothing else can
  meet, a crowd that is getting the better of them or, with the Guardian's, friends whom the next blow
  at the whole party would fell.

An AI Duelist plays for openings. It stuns a crowd or sets it on fire first and strikes after. It aims
its right click at the most foes, the open ones counting double, and holds it back when an opening is due
within 2.5 seconds, though never for more than 3. It breaks off spells with a stun if it has one, uses
both lunges, and never ends a dash where something is about to land; to get out of a marker it would
rather dash through a foe than roll. It goes all out only when the Tank has a firm hold, the fight will
last and nothing is about to fall on it, and it holds back any single blow heavy enough to turn a foe
from the Tank. A Dragoon in Wyrm's Reach stands about 8 tiles off a boss's edge,
clear of its stomp, and steps back in as the lance of light fades.

A hero with a tank-buster on them never dashes or leaps to where it would land on someone else, since
it follows them wherever they go. That matters most for the Tank: straight through the boss would
carry the buster onto the Duelists behind it, too late for them to step out, so it goes the nearest
way that keeps them clear (or not at all). A damage dealer who has pulled a boss cannot outrun a
buster on them either, and it kills anyone but a Tank: they roll through it as it lands (or dash
through it on a skill that cannot be hurt), the way that keeps it off the others.

![The aggro table on a Fire Drake: the Dark Knight holds it, the others well behind](docs/screenshots/aggro.jpg)

## Heroes and clans

Every role has its own heroes to choose from in the lobby, each with their own weapon, and every
hero is a big-headed chibi painted in code frame by frame (see [Chibi heroes](#chibi-heroes)):

- **Dark Knight** (Tank): a hard-eyed young knight with long, wild, dark auburn hair in jagged
  spikes swept back from his face, blackened plate, a long open scarlet coat and an oversized black
  greatsword.
- **Guardian** (Tank): a paladin in polished silver plate with blue enamel and gold trim, golden
  hair tied back under a silver circlet, a long cape, an arming sword and a kite shield with a sun
  rising behind a white tower.
- **Sage** (Mage): an old healer with a white mane and a full white beard, a deep blue robe with a
  gold-embroidered stole, and a gnarled staff with a teal orb held in silver claws.
- **Spellblade** (Mage): a slim young mage with long silver-white hair, a violet robe-coat and a
  short cape, a slender sword and a crystal wand.
- **Arbalest** (Ranger): a sturdy crossbowman with short ginger hair and a beard, brass goggles
  pushed up on his brow, a weathered leather coat, a bandolier of bolts and a heavy crossbow.
- **Bowmaster** (Ranger): a light-footed archer in an emerald hood and short hooded cape, with
  a dark recurve longbow and a quiver of pale-fletched arrows.
- **Dragoon** (Duelist): a lean, bareheaded lancer in dark violet dragon-scale armour, with a
  bleached blonde undercut, a choppy fringe swept across his brow and a high, ragged ponytail, a
  violet-black cape lined in crimson and a lance taller than he is.
- **Blademaster** (Duelist): a quick duelist with a messy dark bob, a black coat lined in crimson
  with swallowtails to her knees, and two curved sabres.
- **Flame Warden** (Duelist): a lean swordsman with spiky blue-black hair, a long black coat lined in
  ember orange over a crimson shirt, and a single-edged sword glowing with heat. His ultimate turns
  him into the **Firebeast**, a hulking beast of charred obsidian hide cracked with magma, with a
  mane of living flame.

Weapons are part of each hero's animation, held the way they are meant to be held: the Dark
Knight's greatsword, the Sage's staff and the Dragoon's lance in both hands, the Guardian's sword
and kite shield, the Spellblade's sword and wand, the Arbalest's crossbow shouldered, the
Bowmaster's longbow drawn to her chin, the Blademaster's twin sabres and the Flame Warden's
burning blade. Heroes turn to face where they are aiming: side on to the left and right, toward
you when they face down the screen and away from you when they face up it, in every clip.

![Every hero toward you, side on and away, through every clip](docs/screenshots/hero-facings.webp)

![Every hero in their battle stance](docs/screenshots/hero-appearances.jpg)

### Animation

Heroes have sixteen clips each, the Tanks and the Duelists eighteen (see [Chibi heroes](#chibi-heroes)). Every monster and boss is
animated through five:

| Clip | When it plays | Monsters and bosses |
| --- | --- | --- |
| **Idle** | Out of combat | Breathing, a robe or a wraith swaying |
| **Battle** | While they are after someone | A ready stance, bouncing |
| **Move** | Walking | Legs stepping, the body rising and falling |
| **Action** | Basic attacks | A wind-up, then a lunge into the blow with a motion smear, and a recovery |
| **Skill** | Skills and spells | A crouch gathering their clan's glow, then a release with a flash |

![Monsters and bosses cycling through idle, battle, move, action and skill](docs/screenshots/cast-animation.webp)

The server tells every client when anyone attacks or uses a skill, and how long they wind up, so
everyone sees the same animation in time with the telegraphs. Characters still flash when hit and
fall when knocked out.

Each dungeon is the lair of one clan, with its own monsters, bosses, rooms, colours and floor:

| Clan | Dungeon | Monsters | Bosses |
| --- | --- | --- | --- |
| **Orcs** | The Bloodtusk Stronghold: torchlit earth, bones, blood and stakes | Orc Brute, Goblin Cutthroat, Orc Archer, Orc Shaman, Orc Ravager, War Totem | Grukk the Skullsplitter, Mother Zhura the Bone Seer, Gnashtusk the War Boar, Old Ironjaw the Ogre, and Warlord Krognar |
| **Dragons** | The Cinder Sanctum: obsidian, glowing lava cracks and drifting embers | Drakonid Warrior, Wyrmling, Cult Crossbowman, Flamecaller Cultist, Fire Drake, Dragon Idol | Scalebreaker Vorth, High Priestess Seraphine, Ashwing the Wyvern, the Obsidian Guardian, and Ignaroth the Elder Flame |
| **Undead** | The Barrow of Sorrows: cold stone, graves, cobwebs and green mist | Skeleton Warrior, Ghoul, Skeleton Archer, Necromancer, Bone Abomination, Cursed Obelisk | Sir Morgrave the Death Knight, Lich Vessanthe, Grimmaw the Bone Hound, the Wailing Warden, and Mortheus the Dread King |

![Every hero, monster and boss](docs/screenshots/bestiary.jpg)

| Orcs | Dragons | Undead |
| --- | --- | --- |
| ![An orc stronghold fight](docs/screenshots/orc-fight.jpg) | ![A fight in the Cinder Sanctum](docs/screenshots/dragon-fight.jpg) | ![A fight in the Barrow of Sorrows](docs/screenshots/undead-fight.jpg) |
| ![An orc boss](docs/screenshots/orc-boss.jpg) | ![A dragon clan boss](docs/screenshots/dragon-boss.jpg) | ![An undead boss](docs/screenshots/undead-boss.jpg) |

The art lives in `src/client/art/`. Monsters and bosses are transparent pixel sprites in
`creatures/`, each with a ground anchor, a display height and the place of its eyes (where the light of
Flash lies over a blinded one) in `metrics.json`. Their frames are built as they load
(`animation.ts`): each gets a rig (`rigs.ts`) of two legs, a robe, four legs, a hovering form, or a
rigid object such as a totem, and the rig is posed frame by frame, bending the original artwork.
Heroes have no artwork to bend: they are painted in code (`heroes/chibi/`), and their lobby and
title portraits are painted from their battle stance.

### Chibi heroes

The nine heroes stand about 84 to 98 pixels tall in their idle frames, roughly two tiles in
the dungeon. The Firebeast stands about 113 pixels tall (2.56 tiles). The painter in
`heroes/chibi/` projects each pose from a 3D rig in three views, side on (a three-quarter view,
mirrored to face left), toward you and away from you. It draws the head, hair and headgear
with a closer camera, keeping the eyes, highlights and outlines crisp at the native pixel size.

Each design sets its own colour ramps and `head.scale`. Attacks are drawn big on purpose: the hero
lunges deep, the weapon swells by a fifth to two fifths on the frames that strike (`big`, `bigB`)
and settles again after, and the light behind it runs well past the steel. A cut leaves a crescent
moon pointed at both ends (`smear`), a spin a broad band right round the hero (`ring`), and a thrust
a spearhead of light with rings bursting round it (`pierce`). A swing that would be seen edge on is
opened up toward you, so it reads as well facing up or down as from the side. On top of that the
game draws each blow in the world (`renderer.ts`): a moon for a sweep, one that goes all the way
round for a spin (every all-around combo hit, and skills marked `spin`), a lance of light for a
thrust or a cutting dash. Most skills of the Tanks and the Duelists have effects of their own in
place of these (`tankFx.ts`, `duelFx.ts`). A sweep goes round the way the painted arc does in the
view on screen, and starts with it, both worked out from the clip itself (`swing.ts`). A lance
that lies behind or beyond its hero (every dash's, and a thrust aimed up the screen) is drawn on
the ground under everyone, so it hides nobody. While a dash or a leap carries heroes they face the
way they go, wherever the mouse points. Those effects use the server's own attack dimensions, and
the painted arcs stay within them, so however big a swing looks it never promises more than it
hits. Other players' are fainter than yours. Editing the art leaves hit detection and skill timing
unchanged.

Each has the same sixteen clips, and the Tanks and the Duelists two more for the fourth and fifth
hits of their combos (`clips.ts`). The server's act event names the skill used (`s`) and the hit of
the combo (`c`), so everyone sees the right one. The weapon-skill clips are named after the
skill's hotbar slot, so a skill plays the clip of its slot whatever its weapon. When several apply
(`game/chibiState.ts`), knocked out wins, then an attack or skill playing out, then running or
dodging, then the victory pose (which holds its last frame), a flinch, kneeling, the battle stance
and idling. The skill and state clips take the weapon up from where the battle stance holds it,
and those that give way to the stance end in it. Wind-up frames stretch over the wind-up the
server times; a ranged hero looses on the first frame after them, with a flash at the tip, when
the game launches its own projectile.

| Clip | Played by |
| --- | --- |
| `idle`, `battle`, `move` | Out of combat; a fight nearby; running and dodging |
| `atk1`, `atk2`, `atk3` | The basic attack's first three hits (all a Mage, a Ranger or the Firebeast has) |
| `atk4`, `atk5` | The fourth and fifth hits of a Tank's or a Duelist's combo |
| `special`, `q`, `e`, `r`, `ult` | The weapon's skills by hotbar slot: RMB, Q, E, R and F |
| `cast` | Role skills and the Elixir |
| `hurt`, `kneel`, `ko`, `victory` | A blow that gets through; below a quarter of their health; knocked out; the dungeon cleared |

**The Dark Knight**, a Tank, is a hard-eyed young knight about 94 pixels tall. His long, wild,
dark auburn hair is all jagged spikes swept back from his face: three or four spiky bangs
fall over his brow between his eyes, spikes stick out at his sides behind the ears, and the
longest fall past his nape onto his upper back and flare out. His face is set and tough: narrow
ruby eyes under heavy brows angled down to his nose, and a strong jaw. He wears blackened
plate with bright silver edges, a long open scarlet coat with a high collar and split tails, and
carries an oversized black greatsword with a pale edge, a saw-toothed back and a crimson rune that
blazes when he fights. His swings leave white-hot arcs that fade through crimson, and his skills
burn crimson with a violet edge (`heroes/chibi/darkKnight/`):

| Clip | Frames | The Dark Knight |
| --- | --- | --- |
| `idle` | 8 | Breathing, the greatsword on his shoulder, the coat swaying |
| `battle` | 8 | A low, wide guard, the blade held forward and across, bouncing |
| `move` | 8 | A sprint, the blade trailing low behind him, the coat and his spikes streaming |
| `atk1` | 7 | Heavy Slash: a heavy diagonal cut from high behind his shoulder, a great crescent coming over the top with it |
| `atk2` | 8 | Spinning Slash: a full turn on one foot, the greatsword held out level, a broad band of light sweeping all the way round him |
| `atk3` | 9 | Kick-Slash: the boot driven out high and straight, a pale spearhead and a ring bursting off it, then a wide rising crescent out of the kick's turn |
| `atk4` | 8 | Cross Slash: two diagonal cuts, one each way, that leave an X of light taller than he is hanging in front |
| `atk5` | 8 | Guillotine: the sword towering overhead in a leap, then dropped dead straight down in a slab of light twice his height, with a shockwave and a crown of shards |
| `special` | 17 | Parry: the guard snaps up in a flash and holds, drawing slivers of light into the blade until it burns from guard to tip and the floor cracks; then it is coiled back over his shoulder and brought down in the biggest crescent he has, black at heart, crimson and white |
| `q` | 13 | Gravebreaker: he springs, hangs with the blade turned point down in both hands, and plunges in a comet of black fire; then a deep crouch over the buried blade as a ring, burning cracks and rows of black shards roll out all round him |
| `e` | 9 | Dread Leap: flat out and low over the floor, a long wake of black fire behind the dragged blade, which swings overhead and chops down as he lands |
| `r` | 10 | Deathless: the dark is dragged in to him, then he throws the lit blade up with a roar and a tall mantle of black fire edged in crimson stands up behind him |
| `ult` | 16 | Ruination: a mist of blood, a leap, four blows as he falls, each crescent larger than the last, and a ground slam |
| `cast` | 8 | A roar, the blade thrown high, an aura burst over a rune circle |
| `hurt`, `kneel`, `ko`, `victory` | 3, 4, 6, 8 | A flinch, the coat flicked forward; on one knee leaning on the planted blade, panting; a stagger, onto his knees and onto his back; the blade twirled overhead, then rested on his shoulder with a smirk |

**The Guardian**, a Tank, is a paladin about 84 pixels tall, sturdy but lighter than the Dark
Knight, kind but steely: golden hair swept back and tied low with a blue ribbon under a slim silver
circlet with a blue gem, polished silver plate with a blue enamel panel edged in gold, rounded
pauldrons, a short blue tabard and a violet-navy cape lined in crimson. She carries a long arming
sword with a gold guard, whose fuller glows gold in her skills, and a large kite shield strapped
to her left forearm: a blue field in a broad gold rim, a sun rising behind a white tower. Her light
is gold and white with a pale blue edge (`heroes/chibi/guardian/`):

| Clip | Frames | The Guardian |
| --- | --- | --- |
| `idle` | 8 | Upright, the sword hanging point down, the shield resting point down by her foot, the cape and her tail swaying |
| `battle` | 8 | On guard behind the shield, its face to you, the sword cocked high over her shoulder to cut over its rim |
| `move` | 8 | A sprint, the shield carried forward, the sword trailing low behind her, the cape streaming |
| `atk1` | 7 | Oath Slash: a diagonal cut over the shield's rim out of a deep lunge, a great crescent coming down with it |
| `atk2` | 7 | Rising Edge: a backhand from a low crouch up the same line, its crescent taller than she is, ending with the sword high |
| `atk3` | 7 | Shield Bash: hurled in behind the shield, light bursting off its face and waves in the shield's own shape flying ahead |
| `atk4` | 8 | Halo Sweep: a full turn with sword and shield flung out level, a very broad arc closing into a thick gold halo with sun rays pointing in |
| `atk5` | 9 | Dawnfall: a leap with the sword blazing behind her head, then a towering moon of light falling with it into a half sun of rays and a wide fan along the floor |
| `special` | 10 | Flash: she sinks low, then thrusts the sword straight up, eyes shut against her own light: one great four-pointed star at its tip, rays flying out as needles, a halo opening round it |
| `q` | 10 | Dawnbreak: she springs up with the sword turned point down, drops to a knee and drives it into the floor: a star at its foot, fissures of light, a white-fronted ring and tall shafts of light |
| `e` | 9 | Dawnglide: upright just over the floor, shield leading behind a tall wave of light in its own shape, the sword held back like a wing, two gold ribbons winding behind her |
| `r` | 10 | Shield's Up!: the shield planted, a great shield of light with the sun on it rising over it to twice her height, and two wide wings of gold and white feathers opening behind her |
| `ult` | 14 | Luminaire: light gathers on the raised sword, then long tapering rays burst out all round her and flood the floor far and wide |
| `cast` | 8 | The sword's flat struck on the shield's rim with a ring of light, then raised high, rays off its point |
| `hurt`, `kneel`, `ko`, `victory` | 3, 4, 6, 8 | A flinch, the shield arm flung wide; on one knee behind the shield planted on its point; a stagger and a fall onto her back, the shield flat beside her; the sword wheeled round and raised beside her head with a glint and a smile |

**The Sage**, a Mage and the party's healer, is a wise elder about 88 pixels tall including the
orb of his staff at rest: weathered skin, kind but stern blue-grey eyes under bushy white brows, a white
mane to his shoulders, a full white beard to the middle of his chest that sways as he moves, a
full-length deep blue robe with wide sleeves and gold trim, a gold-embroidered stole, a hood lying
down behind his neck, and a staff taller than he is: gnarled dark wood bound in silver, a glowing
teal orb held in silver claws. His bolts and wards burn teal, his healing glows gold-green and his
Meteor fiery orange (`heroes/chibi/sage/`):

| Clip | Frames | The Sage |
| --- | --- | --- |
| `idle` | 8 | Stooped a little, leaning on the planted staff, his left hand behind his back, the beard and robe swaying |
| `battle` | 8 | Straightened, the staff in both hands slanted forward, the orb pulsing at his brow, a slow sway |
| `move` | 8 | An old man's hurried run, short strides under the robe, beard, hair and robe streaming |
| `atk1`, `atk2`, `atk3` | 7, 7, 8 | Arcane Bolts: a flick of the staff, a backhand sweep, then a ball of light swelling in the orb and hurled two-handed |
| `special` | 7 | Mending Light: the orb turns gold-green and swells, then a soft crescent of healing light leaves it for the aim |
| `q` | 7 | Arcane Orb: the staff swung back while a great teal orb forms, then swung forward to push it away |
| `e` | 10 | Sanctuary: the staff struck down upright, a ring of teal runes and soft columns of healing light rising round it |
| `r` | 10 | Meteor: the staff thrust at the sky, a fiery sigil opening above it, then swept down at the aim as a ball of fire bursts out |
| `ult` | 16 | Resurrection: a long chant, the staff raised overhead at the top of a pillar of gold light, rings and feathers of light rising, then a burst of warm rays |
| `cast` | 8 | A quick twirl of the staff in a teal arc, then planted with the orb flaring and a teal circle under him |
| `hurt`, `kneel`, `ko`, `victory` | 3, 4, 6, 8 | A flinch, the beard and robe flicked forward; on one knee leaning on the staff, a hand to his chest; a crumple onto his back, the beard spilling over his chest; the staff raised high, the orb blazing, chin up and a warm smile |

**The Spellblade**, a Mage, is a slim, quick young mage about 86 pixels tall with a soft, fair
face: long, straight silver-white hair to the middle of her back, two long locks framing her face
and a small gold crescent pin in her side-swept fringe, a fitted violet robe-coat with a high
gold-edged collar, cut away at the front and falling to the knee behind, over a pale lavender
under-dress, a violet sash with a gold buckle, a short deep-violet cape, dark plum leggings and
slim pointed boots. She fights with a slender sword with a violet fuller in her right hand and a
short wand with a violet crystal in her left. Her blows leave white-edged violet arcs; her spells
are gold runes, violet lightning and green-gold healing light (`heroes/chibi/spellblade/`):

| Clip | Frames | The Spellblade |
| --- | --- | --- |
| `idle` | 8 | At ease, weight on her back foot, the sword hanging point down, a blink and a little twirl of the wand |
| `battle` | 8 | A light fencer's guard side on: the sword up and forward, the wand low and ahead with its crystal pulsing, bouncing on her toes |
| `move` | 8 | A quick, light sprint, the sword trailing low behind her and the wand held ahead, the hair streaming and swinging |
| `atk1`, `atk2`, `atk3` | 7, 7, 9 | A fencer's lunge under a great violet crescent; a flat backhand sweep from a coil, its arc nearly all the way round her; then the wand charges the blade and a lunging sweep throws a crescent wave of violet force near as tall as she is |
| `special` | 7 | Runic Ward: the wand raised ahead of her face drawing a circle of light, a ring of her own gold runes spinning up round her and closing over her as a dome |
| `q` | 8 | Spellblade Rush: coiled low, then a low dash with the point thrust ahead, driving a long spear of light, violet afterimages and streaks of speed, a braced skid |
| `e` | 8 | Arc Lightning: the wand drawn back by her shoulder, then thrust ahead as lightning crackles from its crystal |
| `r` | 10 | Lifebinding Sigil: the sword driven point down into the floor; a green-gold rosette blooms round her and petals of light spiral up |
| `ult` | 14 | Astral Cleave: the sword raised high while the wand pours light into it and a translucent blade half as long again as she is tall grows from its point, then a two-handed cleave in a starlit arc and a wide rift of light and crystal running on the way she faces |
| `cast` | 8 | The wand twirled in an arc of light and flung up high in a flourish, a quick spell circle and sparkles spiralling up |
| `hurt`, `kneel`, `ko`, `victory` | 3, 4, 6, 8 | A flinch, the coat and cape flicked forward; on one knee by the planted sword, the wand hand on her chest; a stagger and a crumple onto her back, the hair fanned out over the floor; the sword held out high to her right, a hand on her hip and a wink |

**The Arbalest**, a Ranger, is a compact, sturdy crossbowman about 89 pixels tall with a tanned,
weathered face, sharp teal eyes, short ginger hair swept back and a short ginger beard, brass
goggles with amber lenses pushed up on his forehead, a weathered brown leather coat belted over a
teal padded jerkin, a steel pauldron on his leading shoulder and a bandolier of bolts across
his chest. His heavy crossbow has a walnut stock with brass bands, a steel prod, a cocking lever he
racks after every shot, and bolts with orange fletching. His shots flash amber with a white core
and leave pale gold trails (`heroes/chibi/arbalest/`, with his gear and effects in `gear.ts` and
`effects.ts`):

| Clip | Frames | The Arbalest |
| --- | --- | --- |
| `idle` | 8 | At ease, the crossbow at his hip, his thumb hooked in his belt, a glance aside |
| `battle` | 8 | The crossbow shouldered, feet planted wide and braced, a soldier's steady breathing |
| `move` | 8 | A heavy run, the crossbow at his hip, the coat tails flicking |
| `atk1`, `atk2`, `atk3` | 6, 6, 7 | Cheek to the stock, then the string snaps forward with a flash and a trail and the lever is racked; the same from a lower crouch; a heavier shot that kicks him back a step |
| `special` | 8 | Piercing Bolt: a steadied aim, the bolt's head glowing, a white-hot streak and a strong kick |
| `q` | 9 | Explosive Bolt: the loaded bolt burning amber, a fiery muzzle burst, a fresh glowing bolt laid in |
| `e` | 9 | Tumble Shot: a snap shot from a crouch as he springs back into a backward roll, up on one knee |
| `r` | 8 | Scattershot: braced low, a blast of shrapnel fanning out in a cone of sparks, a skid back |
| `ult` | 16 | Siege Barrage: feet planted, a rapid string of bolts across a narrow arc, racking between shots, the last the heaviest |
| `cast` | 8 | The crossbow slung on his back, a bandage bound round his forearm in warm motes, then shouldered again |
| `hurt`, `kneel`, `ko`, `victory` | 3, 4, 6, 8 | A flinch, the crossbow's nose flung up; on one knee, the crossbow across his thigh; a fall onto his back, the crossbow skidding away; the crossbow propped on his shoulder, goggles pulled down, a grin |

**The Bowmaster**, a Ranger, is a slim, light-footed archer about 85 pixels tall, calm and
keen-eyed: an emerald hood worn up over dark brown hair (it falls back in her victory and her
fall), a short hooded cape to her elbows, a dark leather jerkin laced up the front over cream
sleeves, bracers and a shooting glove, tan trousers and tall boots. She holds a recurve longbow of
dark reddish wood with horn tips in her left hand and draws it to her chin with her right, its
limbs bending and the string running through her fingers, with a quiver of pale-fletched arrows on
her back. Her effects are a verdant green-gold, her ultimate's dark arrow violet-black
(`heroes/chibi/bowmaster/`):

| Clip | Frames | The Bowmaster |
| --- | --- | --- |
| `idle` | 8 | At ease, the bow upright in her left hand, a glance toward you, the cape swaying |
| `battle` | 8 | A light, bladed stance, the bow canted low with an arrow nocked, a springy bounce |
| `move` | 8 | A light, quick run, the bow carried low ahead of her, the cape streaming |
| `atk1`, `atk2`, `atk3` | 7, 7, 9 | A snap to full draw, loosed with a flash and a streak, then a fresh arrow from the quiver; a snap shot from a low crouch; a skip back and a full draw loosed hard as she lands |
| `special` | 8 | Charged Shot: a slow full draw as light gathers at the arrowhead, then a huge flash and a long streak that rocks her back |
| `q` | 9 | Volley: leaning back, three arrows loosed at the sky one after another |
| `e` | 7 | Snare Trap: a coiled snare unhooked from her belt and tossed underarm toward the aim |
| `r` | 8 | Fan of Arrows: five arrows on the string, the bow canted flat, loosed in a level fan |
| `ult` | 12 | Rain of Ruin: a crouch gathering dark power, a leap, a dark arrow loosed skyward in a violet streak, a landing as green sparks fall |
| `cast` | 8 | A light backflip, the bow kept out to her side, landing in a crouch |
| `hurt`, `kneel`, `ko`, `victory` | 3, 4, 6, 8 | A flinch, the bow flung out; on one knee, the bow planted on its tip; a fall onto her back on her spread cape, the hood sliding back; the arrow twirled and slid into the quiver, the hood pushed back, a smile and a wink |

**The Dragoon**, a Duelist, is a lean, long-legged young lancer about 91 pixels tall to the top of
his hair, with narrow amber eyes, a cocky half-smile and a small ring in his right ear, in light
dragon-styled armour of dark indigo steel with pale lilac edges. He goes bareheaded, his hair cut
like a punk lancer's: bleached straw blonde, paler and cooler than the Guardian's gold, the sides
and the lower back of his head shaved close in an undercut of darker ash-brown stubble that fades a
tone lighter toward the nape. The long top is raked back in thick, ragged clumps parted by dark
gaps, their tips breaking his outline, and tied high on the back of his crown, a little to his
right, with a lilac band. The ponytail kicks back and out from the tie, clear of his head side on
and flicking out past it face on, then falls to his shoulder blades in jagged locks that fray apart
toward their ends. A long, choppy fringe is swept across his brow in chunky locks, his left eye
showing between the two that fall past it, and a loose strand escapes at each temple over the shaved
sides. A scale-patterned breastplate, layered wing-like pauldrons swept back to points, vambraces
ending in claws over the knuckles and greaves with a spur at the knee go over a charcoal under-suit,
with a violet-black cape to below the knee, lined in crimson and cut like a wing's trailing edge.
His lance is taller than he is: a dark steel shaft with violet wraps, a long leaf point glowing
violet and a vamplate of spread dragon wings below it. His energy is violet with a pale lilac edge
and a white-hot core (`heroes/chibi/dragoon/`):

| Clip | Frames | The Dragoon |
| --- | --- | --- |
| `idle` | 8 | The lance shouldered, sloping up and back past his head, a thumb in his belt, sparks drifting off the point |
| `battle` | 8 | A low, bladed spear stance, left foot and hand leading, the point forward and up, bouncing on his toes |
| `move` | 8 | A sprint, the lance carried low at his hip with its point trailing, the cape and ponytail streaming |
| `atk1` | 7 | Lance Thrust: a deep, quick lunge from the hip, a spearhead of light and two rings at the point |
| `atk2` | 8 | Rising Talon: wound right round, then the lance's head raked up from the floor to high in front in three claws of light |
| `atk3` | 8 | Haft Sweep: the lance held long and swung level round the front, a wide ribbed fan of light under it |
| `atk4` | 10 | Fang Flurry: three quick thrusts, high, low and between, each leaving a longer and wider fang of light than the last |
| `atk5` | 10 | Wyrmfall: a towering leap with the lance overhead, then driven into the floor, a ridge of tall violet shards breaking out along the line ahead |
| `special` | 8 | Piercing Thrust: drawn far back and low while the point gathers its glow, then the deepest lunge of all, the lance held by its very butt, a barbed lance of white light driven far out past the point with rings of force opening round it |
| `q` | 7 | Sweeping Strike: crouched deep with one knee almost on the floor, the haft swung round at shin height, driving a low wave of dust and wind before it, edged in violet |
| `e` | 12 | Vault Strike, a pole-vault: the butt of the lance rammed into the floor and the haft bent double, then up feet first and over, the legs cutting an arc of wind, and the point driven into the floor on landing in a ring of rolling dust |
| `r` | 10 | Wyrm's Reach: the lance swept up off the floor and thrust as high as one arm goes, light running up the haft and bursting out past the point, cape and hair streaming |
| `ult` | 12 | Skewer: the lance couched, a charge in long bounding strides inside a giant spearhead of light with violet echoes behind him, a great burst and a skidding stop |
| `cast` | 8 | The lance spun once round his hips and planted upright, a flare of violet rays |
| `hurt`, `kneel`, `ko`, `victory` | 3, 4, 6, 8 | A flinch, the lance jerked up and back; on one knee leaning on the planted lance; a fall, the lance clattering down and the cape spilling; the lance twirled in a violet wheel and planted, a hip cocked and a grin |

**The Blademaster**, a Duelist, is a slim, quick young duelist about 92 pixels tall with pale skin,
sharp crimson eyes and a confident smirk, a short, messy burgundy bob with an upright lock on her
crown that springs as she moves, held back by a small clip shaped like crossed blades, a fitted
black coat with a high collar, crimson cuffs and swallowtails lined in crimson, a wine-black vest, a
crimson sash and black boots to the knee. She fights with two curved sabres of dark steel with a
crimson edge that blazes with every strike; the cuts leave crimson arcs, the gales violet-blue
wind (`heroes/chibi/blademaster/`):

| Clip | Frames | The Blademaster |
| --- | --- | --- |
| `idle` | 8 | A hip cocked, one sabre resting on her shoulder and the other held reversed along her forearm |
| `battle` | 8 | Low and coiled like a cat about to spring, one sabre forward at eye height, the other reversed and low |
| `move` | 8 | A fast, low sprint, both sabres trailing back from her hips like wings |
| `atk1` | 7 | Sabre Slash: a cut ripped down across her body in a deep lunge, a giant crescent going over the top to the floor |
| `atk2` | 7 | Backhand Slash: the other blade's rising reverse answer, its giant crescent coming from below |
| `atk3` | 7 | Scissor Slash: both blades flung wide, then snapped shut across each other in front, two broad level moons closing with them |
| `atk4` | 8 | Cyclone Slash: one full turn with both blades out level, two vast crimson arcs chasing each other round her |
| `atk5` | 10 | Twin Moons: both blades raised, then brought down together, each leaving a standing moon twice her height |
| `special` | 10 | Executioner: a deep dip with both blades swept back like wings, then a leap with them crossed overhead, light running on past the steel, and both brought down at once: a crimson X nearly three times the figure's height, slammed into the floor |
| `q` | 10 | Galeturn: two full turns with both blades level, short crimson and rose arcs close behind them, while ribbons of violet-blue wind run in along the floor from all round |
| `e` | 7 | Blademaster's Lunge: a lunge so low the body is nearly level, one sabre driven out ahead and the other raised behind like a wing, a long crimson streak behind each, then a skid with a sabre dug into the floor as a brake |
| `r` | 10 | Twin Tempo: both blades flung wide and spun once round in the hands, each leaving a wheel of crimson, then crossed low in front like open shears as two great arcs run round through each other behind |
| `ult` | 14 | Cataclysm Blades: a huge violet-blue funnel of wind gathers round her, then a ruinous spin, a crimson ring and a ring of wind tipped against each other round her, slash marks cut all round and a shock rolling out over the floor |
| `cast` | 8 | The blades crossed under her chin, a crimson flare climbing her body from a sigil on the floor |
| `hurt`, `kneel`, `ko`, `victory` | 3, 4, 6, 8 | A flinch, both blades flung out; on one knee, one sabre planted ahead, the other held back ready; a fall onto her back, both sabres clattering down; both blades twirled, then crossed behind her back with a smirk and a wink |

**The Flame Warden**, the third Duelist, is a lean, quick young swordsman about 98 pixels tall with
tanned skin, sharp amber-orange eyes that glow faintly, and blue-black hair in spikes swept back from his
face whose ends flick up like flames, warming to a red-orange sheen in his skills. He wears a long
black coat with a high collar and coat-tails to the calves, lined in ember orange that flashes when
it streams, a short scarlet hooded cape with the hood down, a crimson shirt under a dark leather
strap, a blackened-iron pauldron and gauntlet on his sword arm, and armoured boots. His single-edged
longsword is dark steel whose edge glows with heat from orange to white-hot. His fire is orange with
a gold edge and a white-hot heart, the blasts ringed in pale violet shock, the torch flaring in gold rays
(`heroes/chibi/flameWarden/`, his fire in `fire.ts`):

| Clip | Frames | The Flame Warden |
| --- | --- | --- |
| `idle` | 8 | Weight on his back foot, the sword hanging at his side, a fist on his hip and a smirk, embers rising off the blade |
| `battle` | 8 | A low, forward-leaning crouch, always about to spring, the blade trailing low behind him, its edge glowing |
| `move` | 8 | A sprint, leaning hard, the blade trailing low, the coat streaming |
| `atk1` | 7 | Ember Slash: a rising slash out of a deep coil, a great crescent of living fire under and ahead of him |
| `atk2` | 7 | Searing Cut: a downward diagonal cut into a deep lunge, a broader crescent of fire falling with it |
| `atk3` | 7 | Flare Thrust: a very long, low lunge, a jet of fire bursting on past the point through a ring of fire |
| `atk4` | 9 | Ring of Fire: a fast full turn with the blade low, the broad band of fire it draws closing into a ring of tall standing flames |
| `atk5` | 9 | Pyre Drop: a hop with the sword far behind his head, then a towering crescent falling into a blaze of seven tall fires in front |
| `special` | 10 | Inferno Burst: reared back on one leg, the fire all round sucked in to the blade, then the deepest of lunges behind it and a great round ball of fire bursting ahead in a pale violet shock ring, burning out into smoke |
| `q` | 7 | Blazing Crescent: coiled right down, then the blade slung flat and wide, letting go of an upright crescent of flame taller than the Warden |
| `e` | 8 | Flashfire: one long, low bound at the head of a comet of fire that streams out behind along the floor, then a skid in a spray of embers |
| `r` | 11 | Kindle: the left hand drawn along the blade from guard to point, the steel bursting into flame behind it, then the blade held high as a torch with a flare of gold rays, and brought down still alight |
| `ult` | 10 | Firebeast: fire rises from a ring at his feet up his body as he roars, engulfing him in a pillar of flame |
| `cast` | 8 | A hand raised high, a flare of fire in it ringed with green light of healing |
| `hurt`, `kneel`, `ko`, `victory` | 3, 4, 6, 8 | A flinch, the coat tails flicked forward; on one knee, leaning on the planted sword, its fire burnt low; a fall on his side, the coat spread over the floor; the sword flicked to shake its flames off, then rested on his shoulder with a grin |

**The Firebeast** is the form he takes: an upright, hunched and hulking beast on the same biped rig
but bigger (about 113 pixels tall), charred obsidian hide and plates cracked with glowing magma
seams, a great mane of living flame round its head and shoulders, white-gold eyes ringed in the
Warden's amber, a fanged muzzle whose maw glows red, long dark claws with white-hot points like his
blade's glow, digitigrade legs, a thick tail with a mane of flame along its end, and a scrap of his
crimson shirt knotted round its waist with a tatter of his black coat behind. Its fire flickers
every frame (`heroes/chibi/firebeast/`, its fire in `fire.ts`). The game plays its stances, run,
claw chain, `ult` and `cast`; the rest exist as every chibi's must:

| Clip | Frames | The Firebeast |
| --- | --- | --- |
| `idle`, `battle`, `move` | 8, 8, 8 | Hunched and breathing fire between breaths; a low crouched snarl, both claws up; a loping run on two legs, the mane and tail streaming |
| `atk1`, `atk2`, `atk3` | 7, 7, 9 | The claw chain, each blow tearing great gashes of fire through the air, one for each claw: a raking claw down across in front; a rising backhand scooped up from the floor; rearing up, then a lunging maul of both claws into the floor, fire bursting up with a pale violet shock ring |
| `ult` | 7 | It emerges: the column of fire the Warden's `ult` ended on bursts open round it as it roars, arms flung wide |
| `cast` | 8 | It collapses back into flame, curling down into the same column, which hides it as the Warden returns |
| `special`, `q`, `e`, `r` | 6, 8, 8, 8 | A roar breathing a gout of fire; a pounce in fiery afterimages; both fists hammered into the floor; a flexing roar in a gold starburst |
| `hurt`, `kneel`, `ko`, `victory` | 3, 4, 6, 8 | A flinch, its fire flaring; down on one knee, its fire burning low; a collapse into embers and smoke; a roar at the sky in a burst of flame |

The battle stance from the title screen appears immediately while the browser paints the
animations in slices of about 12 milliseconds. Each hero gets a side view with one pose per
three frames of every clip, starting with your hero.
Each pose holds its place in the clip until the painter fills in the missing frames. It reuses
the sampled poses when packing the full atlas. The party's full side views come first, then
forms and monsters, then the front and back views. The game uses the side view when a hero
faces toward or away from you until those views are ready.

Each frame is cropped to the painted figure and effects, then shelf-packed into one atlas per
view (`atlas.ts`). A form is painted only in the nine clips the game can show of it (`FORM_CLIPS` in `game/chibiState.ts`: no skills, flinch,
kneel or fall), 70 frames a view rather than 113.

To add a chibi hero, give it a folder like `heroes/chibi/darkKnight/`:

- a design file (`ChibiDesign` in `design.ts`): proportions, four-tone materials, aura colours,
  and:
  - the head (`head.ts`): its locks of hair (pointed clumps with their own curl, give and widest
    point; a lock with `bob` stands up from the crown and springs as he moves, an ahoge; one with
    `stand` stands straight out as a stiff spike where it is seen end on, so hair swept back reads
    as a ring of points from in front or behind); the hair's `shell`, the clumps painted on the
    back of the shell fanning from a `whorl`, and a `hairline` whose `shadow` says how deep the
    fringe shades the brow; long
    hair if it has any (a curtain down the back laid out with `curtain`, locks over the shoulders,
    a tied ponytail with a `sheen` for glossy dark hair and a `fray` that splays its locks apart
    toward their ends; short layers at the nape, painted with the
    head, whose ends can `flip` out, as in a layered cut); hair worn up (`buns`: one or two buns,
    a twist, a high updo); facial hair (a `beard`, laid out full, short or pointed by `beard`, and
    a `moustache`, which hang from the jaw, sway with the wind, show beside the jaw from behind and
    leave every expression readable; a beard's tresses pass over or under a held item by which is
    nearer where they cross); and a face style (`FACE_PLAIN`, `FACE_SOFT`, `FACE_SHARP` or its own
    glyphs) with a resting expression;
  - head pieces, given the head's frame as painted so they stay on the hair: a hairpin or its
    own, a high collar or a gorget (`collar`, closed and with `lames`), a scarf's wrap, and gear
    from `headgear.ts`: a `hood` worn up over the hair or down on the shoulders (the pose's `hood`
    says which), an open-faced `helm` (a brow band, cheek guards, a ridge, `scales` and swept-back
    `fins`, painted as flat plates with `Part.facet`) and a `circlet` or headband with a gem. Gear
    over the hair hides the hair under it but for a fringe hanging out from under its edge; long
    hair grown under it comes out from under its edge (below a helm, out of a hood's opening);
  - the limbs and boots (`BodyDesign`; a boot's `foot` can taper a soft boot to a point) and the
    torso's materials point by point (`armour.ts` `scaleAt` patterns a scaled breastplate);
  - outfit pieces (`pieces.ts`): pauldrons (`plates`, scaled with `scales`), a skirt of panels (a
    coat, a robe, a split skirt; `legs` keeps a long one clear of striding legs, so a full-length
    robe reads as one garment in every clip), a cape, a `cowl` (a short hooded cape over the
    shoulders and upper arms), a scarf's tails (they can taper, wave and climb behind the
    shoulders seen front on), or its own pieces built on `strand`; and things on the back
    (`back.ts`): a `strap` or bandolier across the chest with studs or bolts along it, a `quiver`
    of arrows with their fletchings over the shoulder, and any held item `slung` there for good
    (a sheathed sword, a shield);
  - a weapon for the right hand: a blade (`blade.ts`, straight or curved into a sabre), a pole
    arm (`pole.ts`: haft, point, axe, spike, lugs, ribbon and a glowing channel; a pose slides
    both hands along its haft), a staff (a pole arm crowned with an orb or crystal held in a ring,
    claws or a crook, burning with `fx.rune`), a crossbow (`crossbow.ts`: stock, prod, string,
    trigger, stirrup and a bolt; the pose spans and loads it) or an empty hand (`NO_WEAPON`), and
    optionally an item for the left hand (`offhand`: a wand from `wand.ts`, a second blade, a
    shield from `shield.ts`, strapped to the forearm, with a round, kite or tower outline, a rim,
    a boss and an emblem, or a bow from `bow.ts`, its string drawn through the right hand and an
    arrow nocked on it), each a `HeldItem` (`held.ts` has what they share);
- moves files with a pose for every frame of every clip, in the pose format described on
  `ChibiPose` in `rig.ts` (the pelvis, lean, twist and turn, side-on hands and feet that the rig
  lifts into 3D, which way the elbows point, the weapon's angle, roll and yaw and its grips, a
  bow's draw and nocked arrow (or a crossbow spanned and loaded), the off-hand item's own angles
  (or a shield's aim, or the item slung on his back for the frame), a hood up or down, the
  expression and a wink, the wind, lift, flare and sway that move cloth, hair and a beard, and the
  frame's effects: smears, rings, impacts, lightning, wards (with the hero's own runes if it has
  them), swirls of wind, afterimages, a blow ringing on a shield, a shot's release flash and
  trail, light rays, a column of light, rising motes and more, from `fx.ts`, or its own painted
  through `fx.extra`);
- a hero file that puts them together with `chibiHero`, with its clip timing, frame sizes, scale
  and height.

Then register it in `CHIBI_HEROES` (`heroes/chibi/index.ts`) under its sprite id: `hero-` and the
hero's name in kebab case, such as `hero-dragoon` (`heroArt.ts`). Every hero needs a registered
design. Its first side-view battle frame doubles as the lobby and title portrait and the initial
stance in the dungeon.

A form a hero takes, the Flame Warden's Firebeast, is a chibi hero of its own with sixteen
clips, registered under its sprite id (`hero-firebeast`; `FORM_ART` in `heroForms.ts`). When the
form begins, the hero's `ult` clip plays as flames engulf them, then the form's `ult` once as it
emerges, each in half of the 0.8 seconds the form takes to take shape; the form then stands, runs
and attacks with its own clips (its combo is its claw chain) and never flinches, kneels or falls.
When it ends, its `cast` clip plays as it collapses into flame and the hero returns, at once if
they act (`formShow` in `game/chibiState.ts`). A burst of fire and embers marks both moments.
`npx tsx scripts/chibi-sheet.ts --hero <id>` paints contact sheets of every clip in the three
views, and `test/chibi.test.ts` checks every registered hero: that every frame paints cleanly
and the same every time, stands on the ground, fits its frame and changes from frame to frame,
that it stands as tall as its height says and paints fast enough. `test/chibi-pinned.test.ts`
pins every frame of every hero and form pixel for pixel (a checksum each, in
`test/chibi-frames.json`), so engine work for one hero cannot change another by accident; when a
change to a hero is meant, `UPDATE_CHIBI_FRAMES=1 npx vitest run test/chibi-pinned.test.ts`
repaints the checksums, and the commit says which heroes changed. The test mannequins in `test/`
(`chibi-mannequins.ts`, `chibi-gear-mannequin.ts`, `chibi-combined-mannequins.ts`,
`chibi-kit-mannequins.ts`, `chibi-body-mannequins.ts`) show the engine's options at work, for
checking new ones (the heroes themselves carry the rest), and `chibi-roster-mannequins.ts` puts the body,
head and gear options together on one figure (a hooded archer, a bearded sage with a staff, a
knight with a circlet, cape and shield, a crossbowman, a sabre fighter, a crested lancer) to check
how they sort against each other. The paint-time checks time a hero against work painted in the
same breath (`test/paint-timing.ts`), so they hold on a busy machine.

## Music

The soundtrack is four recorded tracks: the main theme for the title screen and lobby, and one for
each clan's dungeons.

| Track | When it plays |
| --- | --- |
| Sanctum of the Divine | The title screen and the lobby (the main theme), and the victory music after a cleared dungeon |
| Find the Flame | Dragon dungeons, held by the dragon cult |
| Shadows of the Deep | Undead dungeons |
| The Fellowship's Last Stand | Orc dungeons |

A dungeon's track plays for the whole run, boss fights included. Going from the lobby into a
dungeon crossfades from one track to the other. When the party clears the dungeon, the main theme
crossfades in as the victory music and carries on into the lobby without starting over. When the
party falls, the music dips for a few seconds as the banner comes up.

Each track loops: a few seconds before its final chord dies away, it starts again from the top on
a second player and the two crossfade, so the music never stops or leaves a gap. A crossfade waits
until the next track has arrived, so on a slow connection the old one plays on for a few seconds
rather than fading into silence. The tracks are evened out to the same loudness. Only the track
about to play is loaded, and nothing streams while the music is off; turned back on, it carries on
where it stopped. Music starts on your first click or key press, as browsers require, and a click
or key press also brings it back if something else (a phone call, say) paused it. The ♪ button and
slider on every screen, or M in a dungeon, set it, and the browser remembers your choice.

The files live in `src/client/audio/tracks/`; the build puts them in `dist/public/assets/` with
the rest of the client. `src/client/audio/music.ts` is the director. It picks each scene's track and
streams it through two `<audio>` elements, routed through Web Audio: each track's own gain, a fader
per player, the dip and your volume. It crossfades, loops and dips them, and stops them while the
music is off. The server answers byte ranges, which browsers need to play and seek the files, and
sends an ETag and Last-Modified so browsers keep what they fetched. Tests drive the director through
fakes of Web Audio and the audio elements.

The four tracks were made with Suno.

## How a run works

1. **Lobby.** Choose a role, then one of its heroes: each carries their own weapon. Hover a skill
   to read what it does.

   ![The lobby: role and hero, party, and the expedition finder](docs/screenshots/lobby.jpg)

2. **Party.** Everyone starts in their own party with a 5-letter code. Up to four players can
   join one party, and each member needs a different role to queue.
3. **Queue.** The leader picks when AI companions fill empty roles: now, after 15, 30 or 60
   seconds, or never. The matchmaker merges parties whose roles do not overlap. A full party of
   four starts at once.
4. **Ready check.** Everyone in the group has 30 seconds to press **Commence**. If someone
   withdraws, the others go back to the queue at their original place.

   ![The ready check: one player and three AI companions](docs/screenshots/ready-check.jpg)

5. **The dungeon.** A chain of rooms joined by corridors. In front of each boss are one or two
   rooms you clear in 2 or 3 waves; barrier gates open as you clear them. When the Tank is an AI
   companion, it leads the party between fights and waits for the players. A boss arena seals six
   seconds after the fight starts, and the last boss always has three phases.
6. **Stagger.** Stuns, knockbacks, pulls and heavy blows fill a boss's stagger bar. When it is
   full the boss is staggered: helpless for 4 seconds, taking 25% more damage and open to every
   Duelist.
7. **Wipes.** If the whole party falls, everyone returns to the last checkpoint and the encounter
   resets. Each wipe adds a stack of *Echo of Rhuin* (up to 3): 10% more damage dealt and 10%
   less damage taken per stack.
8. **Results.** When the final boss falls you get the clear time and, for each player, the hero
   they played and their damage, healing and knockouts.

Monsters wind up their attacks too. Brutes flash a short red arc before they swing, and archers
and casters draw an aim line before they shoot. Step aside or roll through.

## Reading boss mechanics

| Marker | Meaning |
| --- | --- |
| Orange area filling up | Damage lands when it fills. Get out, or roll through at the last moment. |
| Faint red arc or line | A monster's routine swing or shot. Dodge it if you can. |
| Gold circle with arrows pointing in | **Stack**: the damage is shared by everyone inside. Stand together. |
| Purple circle on each player | **Spread**: each circle also hits anyone else inside it. Spread out. |
| Red circle and diamond over a head | **Tank buster**: a heavy hit on the target. Tank: parry it, or meet it with your R up. Everyone else: stay clear. |
| Blue arrows around the boss | **Knockback**: everyone is thrown away from the boss. |
| Red screen edges | **Raid-wide** damage is about to hit everyone. |
| Blue dashed circle | Your party's own delayed blast (Meteor, Volley, Rain of Ruin). |
| Turquoise ring round a foe's feet | For a Duelist: it is **open**, and your right click deals double damage to it. |

Getting hit by an avoidable attack adds *Vulnerability Up*: 25% more damage taken per stack for
10 seconds.

## How it is built

```
src/shared/      Rules both sides use: constants, geometry, the tile map with collision, line of
                 sight and A* pathfinding, the network protocol, and the content (roles, weapons,
                 skills, statuses, monsters, bosses, clans).
src/server/      Node.js server.
  dungeonGen.ts  Seeded dungeon generator.
  sim/           The dungeon simulation: instance (rooms, waves, gates, wipes), combat (aimed
                 skills, damage, healing, statuses, stagger), projectiles, mechanics (telegraphs
                 and bosses), monster AI.
  ai/botAI.ts    AI companions: targeting, positioning, dodging and rolling, stack and spread,
                 healing, raising, taunting, staggering, leading the party.
  matchmaker.ts  Role-unique queue with AI fill.
  lobby.ts       Players, parties, queue, ready checks, instances, reconnects.
  main.ts        HTTP server for the client and the WebSocket at /ws.
  static.ts      Serves the client's files, with byte ranges for the music.
src/client/      Browser client (TypeScript and canvas, no framework).
  ui/            Title screen and lobby.
  art/           Sprite art: the chibi heroes, painted in code from a 3D rig (heroes/chibi/), and
                 the clans' monsters and bosses, animated from their artwork.
  game/          World state, renderer, HUD, effects, input and prediction.
  audio/         The music director and the four recorded tracks (tracks/).
test/            Unit tests and full dungeon runs.
e2e/             Browser tests: two players clear a room together, a party with an AI Flame
                 Warden, a Flame Warden player taking the Firebeast form, and the title screen
                 at narrow window widths.
```

- **Server-authoritative.** The server simulates every dungeon at 20 ticks per second and sends
  each player a snapshot 10 times a second. It decides every hit, heal, cooldown, projectile and
  AI action.
- **Responsive movement.** Your own character moves and rolls immediately on your screen, using
  the same collision code as the server, which checks every move against your speed. When the
  server moves you itself (dashes, leaps, knockbacks), the client eases you to the new position.
  Everyone else is drawn slightly in the past and interpolated between snapshots, and projectiles
  are extrapolated along their flight.
- **Reproducible dungeons.** A dungeon is generated from a seed, so the same seed gives the same
  layout, rooms, waves and bosses.
- **Reconnects.** The browser keeps a token. If you drop out of a dungeon, an AI companion plays
  your character until you reconnect, then hands it back.

## Tests

```sh
npm test            # unit tests, plus complete dungeon runs by AI-only parties
npm run typecheck
npm run e2e         # builds, then drives browsers through a party, the queue, the first room and the Firebeast
npm run simulate -- 42 5   # play 5 dungeons (seeds 42-46) with AI parties and print results
npx tsx scripts/chibi-sheet.ts   # contact sheets of a chibi hero's clips in three views (--hero <sprite id>)
```

The simulation tests have five AI parties with different weapons clear entire dungeons. That checks
the generator, the combat rules, every boss and the AI together, and keeps the balance honest: AI
parties clear a dungeon in about 9 to 16 minutes, one run in fifteen or so with a wipe, and with the
Ward of Rhuin in place of a Staff healer they do as well. `test/teamwork.test.ts` checks the aggro
balance: damage dealers with a pack on them fall in seconds, a tank lasts far longer, and a tank
facing big packs alone falls but wins with a healer. It also checks how AI companions take
tank-busters: a Tank's gap-closer never carries its buster onto the others, and a Duelist with one on
him rolls through it and lands it on no one. `test/tanks.test.ts` checks the two Tanks' kits: that
they share one structure, what each skill does and says, the rules they brought (wind-ups you are
rooted in, the parry's memory, blows that miss, foes in the air, the shield over the whole line), and
how AI Tanks play them. `test/duelists.test.ts` does the same for the three Duelists: what opens a foe
and to whom, every number their tooltips give, and how AI Duelists play for it. `test/client.test.ts`
plays the real client against the real server on a made-up clock (`test/clientRig.ts`), without a
browser: when a skill you press is sent, and that a blow, its number and what it leaves on a foe are
seen at one moment. `test/duelHud.test.ts` uses it for the Duelists' hotbar: presses that wait their
turn, the second Lunge, the ring and the OPEN number; and `test/duelFx.test.ts` checks that their
effects reach exactly as far as they strike. `test/gleam.test.ts` checks the Gleam: how it is gained,
kept, spent and lost, what each of the twenty bonuses does and says, that no guard protects its user
better with one, and that AI companions put it to use. `test/flameWarden.test.ts` checks the Flame
Warden's kit and the Firebeast: what it refuses, its claws' potency and rhythm (and Kindle's flames on
them), its immunity to every kind of monster damage, how it still stands in the way of stacks and
shots, its duration and cooldown, and how the AI uses it: markers that land after the form, busters
begun on it, and when an AI Tank takes its monsters back. The browser tests have an AI Flame Warden
clear the first room, and a player Flame Warden take the form: the greyed hotbar, the claw in the
attack slot, the form's bar, a roll pressed before the server has answered, and Immune. Then the same
player lands whole combos, spends a Gleam and follows each skill with a right click.
`PARTY=sword_shield,staff,bow,flame_sword npm run simulate -- 1 4` picks the party's weapons and
prints how often each hero pulled a monster off the tank and what killed them.

## Ideas for what is next

- Gear and rewards from bosses, and character progression between runs.
- Accounts and saved characters (players are currently kept in memory by the server).
- Sound effects for blows, skills and the interface (the game has music, but no other sound).
- Frame-by-frame art for the monsters and bosses, as the heroes have (they are animated by
  bending their artwork).
- Gamepad support.
- More clans, bosses and mechanics (towers to soak, tethers, line stacks, gaze attacks).
- A harder difficulty and a timed leaderboard.
- Rate limiting and stricter validation before running a public server.
