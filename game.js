// AEGIS OPS — main game logic (uses global THREE from CDN r128)
(function () {
  'use strict';

  // <PARTS> ── Modular ship builder ─────────────────────────────────────────────
  // A ship is HULL (frame HP + mass) + CORE (active ability) + WINGS (agility,
  // cooling) + THRUSTERS (speed, heave, evasion) + exactly two WEAPONS, one per
  // trigger (left gun / right gun). Any weapon fits either slot; heavier guns
  // add mass, and mass makes the whole ship slower and less agile. At most one
  // special weapon (beams, missiles, charge weapons...) per ship.
  // Balance rule: every weapon generates heat in proportion to the damage it
  // deals, from one shared heat pool. Stacking bigger guns raises burst damage
  // but overheats sooner, so sustained damage converges -- firepower is then
  // traded against hull HP, cooling, speed, agility and evasion. Prices only buy
  // variety and bounded upgrades (+6%/level, max +24%), never a stronger tier.
  // Everything below this marker up to </PARTS> is pure data + math, run
  // as-is by tools/balance-check.js.

  // Projectiles each fire style spawns per trigger pull (the style functions
  // hard-code these, so stats are derived from the style, not set per weapon).
  var STYLE_PROJ = {
    'cannon-twin':2, 'cannon-cross':2, 'precision':1, 'hyper-twin':2, 'stream-twin':2,
    'gatling':1, 'burst-3':3, 'burst-4':4, 'shot-4':4, 'flak-50':50, 'quad-fan':4, 'spread-5':5, 'spread-6':6,
    'spread-8':8, 'pierce-twin':2, 'railgun-twin':2, 'plasma-twin':2, 'plasma-heavy':2,
    'plasma-triple':3, 'plasma-mega':1, 'railgun-heavy':1, 'nova-aoe':1, 'zap':1
  };

  // Cores are the power plant: an ability plus an OUTPUT rating. High output
  // runs the guns harder (heat builds slower, cools faster) but the ability
  // recharges slower; low output is the reverse. Strong, fight-swinging
  // abilities sit on low-output cores. Upgrading a core shortens its cooldown.
  var CORES = [
    { id:'vanguard', name:'VANGUARD', cost:0,     rarity:'common',    output:1.10, ability:'aegis',
      desc:'Projects a hard-light shield on demand.' },
    { id:'spectre',  name:'SPECTRE',  cost:12000, rarity:'rare',      output:1.10, ability:'afterburner',
      desc:'Built around a burst thruster. Hard to pin down.' },
    { id:'warden',   name:'WARDEN',   cost:14000, rarity:'rare',      output:0.95, ability:'repair',
      desc:'Carries a nano-repair swarm.' },
    { id:'frost',    name:'FROST',    cost:16000, rarity:'epic',      output:0.90, ability:'cryo',
      desc:'Cryogenic coolant loop. Dumps all weapon heat instantly.' },
    { id:'inferno',  name:'INFERNO',  cost:20000, rarity:'epic',      output:0.95, ability:'overdrive',
      desc:'Reactor can be pushed past redline for a short damage surge.' },
    { id:'tempest',  name:'TEMPEST',  cost:22000, rarity:'legendary', output:0.95, ability:'emp',
      desc:'Discharges a stunning EMP pulse around the ship.' },
    { id:'rift',     name:'RIFT',     cost:11000, rarity:'rare',      output:1.15, ability:'blink',
      desc:'Folds space for an instant. Jump straight ahead and shake off missiles.' },
    { id:'seraph',   name:'SERAPH',   cost:13000, rarity:'rare',      output:1.00, ability:'triage',
      desc:'Field medic reactor. Patches you up and heals every wingman in range.' },
    { id:'surge',    name:'SURGE',    cost:13000, rarity:'rare',      output:0.90, ability:'overclock',
      desc:'Feeds the guns straight from the reactor. Much faster fire for a few seconds.' },
    { id:'mirage',   name:'MIRAGE',   cost:15000, rarity:'rare',      output:1.05, ability:'decoy',
      desc:'Projects a hard-light copy of your ship that draws enemy fire.' },
    { id:'wraith',   name:'WRAITH',   cost:19000, rarity:'epic',      output:1.00, ability:'cloak',
      desc:'Bends light around the hull. Vanish from enemy sensors until you fire.' },
    { id:'leech',    name:'LEECH',    cost:18000, rarity:'epic',      output:1.00, ability:'siphon',
      desc:'Drinks energy from whatever your guns are hitting to rebuild your hull.' },
    { id:'storm',    name:'STORM',    cost:19000, rarity:'epic',      output:0.95, ability:'arc',
      desc:'Stores a lightning charge and throws it through the nearest enemies.' },
    { id:'prism',    name:'LATTICE',    cost:21000, rarity:'epic',      output:0.95, ability:'mirror',
      desc:'Crystal lattice shell. Soaks every hit, then throws it all back.' },
    { id:'chrono',   name:'CHRONO',   cost:26000, rarity:'legendary', output:0.88, ability:'stasis',
      desc:'Warps local time. Enemies and their shots crawl while you keep full speed.' },
    { id:'vortex',   name:'VORTEX',   cost:27000, rarity:'legendary', output:0.90, ability:'vortex',
      desc:'Throws a tiny collapsing star that drags enemies in and grinds them down.' },
    { id:'herald',   name:'HERALD',   cost:30000, rarity:'legendary', output:0.85, ability:'skyfall',
      desc:'Uplink to an orbital gun. Marks a target, then the sky falls on it.' },
    { id:'loop',     name:'LOOP',     cost:17000, rarity:'epic',      output:1.00, ability:'rewind',
      desc:'Keeps a three-second save state of your ship. Made a mistake? Undo it.' },
    { id:'trickster', name:'TRICKSTER', cost:16000, rarity:'epic',    output:1.10, ability:'transpose',
      desc:'Quantum-tags an enemy and trades places with it.' },
    { id:'quake',    name:'QUAKE',    cost:20000, rarity:'epic',      output:0.90, ability:'upheaval',
      desc:'A gravity inverter. Everything near you suddenly falls up.' },
    { id:'hive',     name:'HIVE',     cost:22000, rarity:'legendary', output:0.90, ability:'drones',
      desc:'Carries a nest of tiny attack drones that fight for you.' },
    { id:'martyr',   name:'MARTYR',   cost:21000, rarity:'legendary', output:0.85, ability:'sacrifice',
      desc:'Turns your own hull into a bomb. Pay in blood, hit like a warship.' },
    { id:'wake',     name:'WAKE',     cost:15000, rarity:'rare',      output:1.00, ability:'mines',
      desc:'Sows a trail of proximity mines. Make them chase you.' },
    { id:'magnetar', name:'MAGNETAR', cost:24000, rarity:'legendary', output:0.92, ability:'magnetar',
      desc:'A magnetic field strong enough to catch bullets out of the air and throw them back.' },
    { id:'armageddon', name:'ARMAGEDDON', cost:0, rarity:'exotic', output:0.90, ability:'cataclysm', campaignReward:true,
      desc:'Campaign victory reward. EMP pulse, reactor overdrive and an orbital strike in one.' },
  ];

  // Hulls hold most of the ship's HP. mass 1.0 is the reference airframe.
  var HULLS = [
    { id:'frame',     name:'STANDARD',  cost:0,     rarity:'common',    hp:170, mass:1.00,
      desc:'The reference spaceframe. Nothing to prove.' },
    { id:'skiff',     name:'SKIFF',     cost:8000,  rarity:'common',    hp:128, mass:0.84,
      desc:'Stripped to the spars. Quick and nimble, folds under fire.' },
    { id:'composite', name:'COMPOSITE', cost:12000, rarity:'rare',      hp:158, mass:0.92,
      desc:'Carbon-lattice frame. Almost as tough as standard, noticeably lighter.' },
    { id:'armoured',  name:'ARMOURED',  cost:14000, rarity:'rare',      hp:198, mass:1.12,
      desc:'Bolted-on armour plate. Soaks hits, turns wide.' },
    { id:'phantom',   name:'PHANTOM',   cost:22000, rarity:'epic',      hp:140, mass:0.90, evade:0.06,
      desc:'Radar-scattering skin. Shots slip off it more often.' },
    { id:'bulwark',   name:'BULWARK',   cost:24000, rarity:'legendary', hp:232, mass:1.24,
      desc:'A flying bunker. Very hard to kill, very hard to turn.' },
  ];

  // One wing pair: turn agility and some armour.
  var WINGS = [
    { id:'sparrow', name:'SPARROW', cost:0,     rarity:'common',    hp:55, agility:1.00,
      desc:'Simple and reliable.' },
    { id:'kestrel', name:'KESTREL', cost:9000,  rarity:'common',    hp:42, agility:1.10,
      desc:'Swept wings that bite harder in a turn.' },
    { id:'hydra',   name:'HYDRA',   cost:14000, rarity:'rare',      hp:28, agility:1.22,
      desc:'Three-fin layout. Extremely agile, thin armour.' },
    { id:'lancer',  name:'LANCER',  cost:15000, rarity:'rare',      hp:80, agility:0.92,
      desc:'Short, sturdy spars. Tough but stiff.' },
    { id:'bastion', name:'BASTION', cost:16000, rarity:'epic',      hp:85, agility:0.88,
      desc:'Armoured wings. They take hits the hull would have.' },
    { id:'trident', name:'TRIDENT', cost:24000, rarity:'legendary', hp:45, agility:1.15,
      desc:'Split S-foils. Agile, but fragile.' },
    { id:'warlord', name:'WARLORD', cost:26000, rarity:'legendary', hp:95, agility:0.85,
      desc:'Huge armoured deltas. Very tough, turns slow.' },
  ];

  // Thrusters (kind 'engine'): forward speed, vertical heave thrust, evasion.
  var ENGINES = [
    { id:'ion',    name:'ION',    cost:0,     rarity:'common', hp:50, speed:1.00, heave:1.00, evade:0.05,
      desc:'Standard main drive and lift jets. No surprises.' },
    { id:'scout',  name:'SCOUT',  cost:8000,  rarity:'common', hp:24, speed:1.22, heave:0.90, evade:0.10,
      desc:'Fast and twitchy. Shots slip past you more often.' },
    { id:'titan',  name:'TITAN',  cost:11000, rarity:'rare',   hp:86, speed:0.85, heave:0.85, evade:0.00,
      desc:'Armoured drive block. Slow, but it soaks hits.' },
    { id:'vector', name:'VECTOR', cost:13000, rarity:'rare',   hp:30, speed:1.08, heave:1.50, evade:0.08,
      desc:'Big vectored lift jets. Hops up and down like nothing else.' },
    { id:'pulse',  name:'PULSE',  cost:15000, rarity:'epic',   hp:52, speed:1.06, heave:1.15, evade:0.05,
      desc:'Well-rounded performance drive.' },
  ];

  // dmg is per projectile (per second for beams). heat follows the shared
  // budget: heat ~= 0.196 x projectiles x dmg, scaled for special mechanics.
  var WEAPONS = [
    // ── Light ─────────────────────────────────────────────────────────────
    { id:'twin',    name:'TWIN',   size:'L', cost:0,     rarity:'common',
      desc:'Paired cannons. The dependable default.',
      wep:{ style:'cannon-twin',  rate:0.13,  dmg:13,  spd:120, col:0x00eeff, heat:5.1 } },
    { id:'cross',   name:'CROSS',  size:'L', cost:3000,  rarity:'common',
      desc:'Wide-mount cannons whose bolts converge ahead.',
      wep:{ style:'cannon-cross', rate:0.11,  dmg:11,  spd:125, col:0x00ffcc, heat:4.3 } },
    { id:'needle',  name:'NEEDLE',   size:'L', cost:4500,  rarity:'common',
      desc:'Single high-velocity dart. Rewards precise aim.',
      wep:{ style:'precision',    rate:0.10,  dmg:21,  spd:185, col:0x44ffcc, heat:4.1 } },
    { id:'hyper',   name:'HYPERBOLT',   size:'L', cost:5000,  rarity:'rare',
      desc:'Hypervelocity twin streaks. Easy to lead targets.',
      wep:{ style:'hyper-twin',   rate:0.12,  dmg:12,  spd:170, col:0xffff00, heat:4.7 } },
    { id:'stream',  name:'STREAM',   size:'L', cost:6000,  rarity:'rare',
      desc:'Lower damage, but barely heats up at all.',
      wep:{ style:'stream-twin',  rate:0.09,  dmg:8,   spd:132, col:0x00ffaa, heat:1.9 } },
    { id:'gatling', name:'GATLING',       size:'L', cost:7500,  rarity:'epic',
      desc:'Blistering rate of fire with some spread.',
      wep:{ style:'gatling',      rate:0.055, dmg:11,  spd:140, col:0x00ff44, heat:2.1 } },
    { id:'pinball',  name:'RICOCHET',      size:'L', cost:7000,  rarity:'rare',
      desc:'Elastic-field bolts that deflect off one hull into the next. Up to three ricochets, each weaker.',
      wep:{ style:'cannon-twin',  rate:0.15,  dmg:11,  spd:110, col:0xff55ff, heat:7.8, bounce:3 } },
    { id:'mirrorshot', name:'REARGUARD', size:'L', cost:7000, rarity:'rare',
      desc:'Paired emitters fore and aft. Every shot also fires from the tail, covering your six.',
      wep:{ style:'hyper-twin',   rate:0.13,  dmg:12,  spd:165, col:0xf0f0ff, heat:5.0, rear:true } },
    { id:'gambler',  name:'ENTROPY',      size:'L', cost:7500,  rarity:'epic',
      desc:'Unstable chamber. Most shots are weak, but almost half spike to triple damage.',
      wep:{ style:'precision',    rate:0.12,  dmg:12,  spd:180, col:0xffd700, heat:4.6, crit:45, critMult:3.2 } },
    { id:'frostbite', name:'FROSTBITE', size:'L', cost:8000, rarity:'rare',
      desc:'Cryo darts. Every hit chills the target, slowing it to half speed.',
      wep:{ style:'precision',    rate:0.11,  dmg:17,  spd:175, col:0x99ddff, heat:3.7, slow:0.5 } },
    { id:'arcrepeater', name:'VOLT', size:'L', cost:9000, rarity:'epic',
      desc:'Charged bolts that arc to a second enemy nearby.',
      wep:{ style:'hyper-twin',   rate:0.14,  dmg:10,  spd:165, col:0x88aaff, heat:4.4, chain:1 } },
    // ── Medium ────────────────────────────────────────────────────────────
    { id:'viper',   name:'VIPER',   size:'M', cost:6000,  rarity:'common',
      desc:'Three-round burst: centre, then both flanks.',
      wep:{ style:'burst-3',      rate:0.14,  dmg:15,  spd:130, col:0x88ff00, heat:8.8 } },
    { id:'brawler', name:'BRAWLER', size:'M', cost:8000,  rarity:'common',
      desc:'Four heavy slugs in quick succession.',
      wep:{ style:'burst-4',      rate:0.22,  dmg:18,  spd:110, col:0xff4400, heat:14.1 } },
    { id:'quadfan', name:'QUADFAN',      size:'M', cost:9000,  rarity:'rare',
      desc:'Four bolts in a fan. Forgiving against fast targets.',
      wep:{ style:'quad-fan',     rate:0.14,  dmg:11.5,spd:125, col:0xff8800, heat:9.0 } },
    { id:'hexspread', name:'HEX',  size:'M', cost:10000, rarity:'rare',
      desc:'Six-way horizontal spread. Hits groups.',
      wep:{ style:'spread-6',     rate:0.20,  dmg:11,  spd:112, col:0xdd00ff, heat:12.9 } },
    { id:'starspread', name:'STARBURST', size:'M', cost:11000, rarity:'rare',
      desc:'Five-way star spread.',
      wep:{ style:'spread-5',     rate:0.18,  dmg:12,  spd:115, col:0xff00ff, heat:11.7 } },
    { id:'plasmapair', name:'PLASMA', size:'M', cost:12000, rarity:'epic',
      desc:'Twin plasma orbs that splash and shatter into shards.',
      wep:{ style:'plasma-twin',  rate:0.16,  dmg:22,  spd:100, col:0xff6600, heat:8.0, area:2.5 } },
    { id:'piercer', name:'PIERCER',       size:'M', cost:13000, rarity:'epic',
      desc:'Needle bolts that punch through multiple enemies.',
      wep:{ style:'pierce-twin',  rate:0.15,  dmg:21,  spd:162, col:0x88ff44, heat:8.2, crit:15 } },
    { id:'railpair', name:'TWINRAIL',    size:'M', cost:15000, rarity:'legendary',
      desc:'Slow-firing twin rails that pierce everything in line.',
      wep:{ style:'railgun-twin', rate:0.45,  dmg:72,  spd:300, col:0xaaddff, heat:28 } },
    { id:'yoinker',  name:'TETHER',      size:'M', cost:12000, rarity:'epic',
      desc:'Each hit locks a graviton tether on the target and hauls it 12m toward you.',
      wep:{ style:'precision',    rate:0.28,  dmg:42,  spd:200, col:0x55ff99, heat:6.4, knock:-12 } },
    { id:'confetti', name:'PRISM', size:'M', cost:9500, rarity:'rare',
      desc:'Refracts one charge into six pellets across the spectrum. Some land critical.',
      wep:{ style:'spread-6',     rate:0.20,  dmg:11,  spd:105, col:0xffffff, heat:16, rainbow:true, crit:20 } },
    { id:'bees',     name:'NANITE',   size:'M', cost:12500, rarity:'epic',
      desc:'Nanite flak: fifty fast pellets in a wide cone. Unguided and short-ranged, devastating up close.',
      wep:{ style:'flak-50',      rate:0.42,  dmg:7,   spd:300, col:0xffdd00, heat:23.6, life:0.55, cone:0.22 } },
    { id:'rockets',  name:'HORNET', size:'M', cost:11000, rarity:'rare',
      desc:'Three unguided micro-rockets. Slow off the rail, then they burn hard and detonate.',
      wep:{ style:'burst-3',      rate:0.22,  dmg:20,  spd:30,  col:0xff8844, heat:11.5, accel:3.2, wobble:7, area:4 } },
    { id:'fractal',  name:'FISSION', size:'M', cost:14000, rarity:'legendary',
      desc:'A fissile bolt that splits into three, then nine, in flight.',
      wep:{ style:'precision',    rate:0.22,  dmg:28,  spd:120, col:0x66ffdd, heat:7.2, split:2 } },
    { id:'disco',    name:'SPECTRUM',  size:'M', cost:13000, rarity:'epic',
      desc:'Rapid instant-hit lasers that snap to the target nearest your crosshair.',
      wep:{ style:'zap',          rate:0.10,  dmg:14,  spd:0,   col:0xffffff, heat:2.6, rainbow:true, cone:5, range:260 } },
    { id:'corroder', name:'CORRODER',    size:'M', cost:10000, rarity:'rare',
      desc:'Acid slugs that keep eating the hull for 3 seconds after they hit.',
      wep:{ style:'burst-3',      rate:0.17,  dmg:13,  spd:120, col:0xaaff22, heat:8.0, burn:1.2 } },
    { id:'flak',     name:'FLAK', size:'M', cost:11000, rarity:'rare',
      desc:'Six bursting shells in a wide spread. Shreds anything close.',
      wep:{ style:'spread-6',     rate:0.24,  dmg:13,  spd:95,  col:0xffcc55, heat:16, area:3 } },
    { id:'tesla',    name:'TESLA',   size:'M', cost:14000, rarity:'epic',
      desc:'A fan of lightning bolts that each jump to two more enemies.',
      wep:{ style:'quad-fan',     rate:0.18,  dmg:10,  spd:130, col:0x66ccff, heat:10.6, chain:2 } },
    // ── Heavy ─────────────────────────────────────────────────────────────
    { id:'titanplasma', name:'BEHEMOTH', size:'H', cost:18000, rarity:'rare',
      desc:'Dual heavy plasma orbs with a wide splash.',
      wep:{ style:'plasma-heavy', rate:0.16,  dmg:33,  spd:95,  col:0xff3300, heat:12.9, area:3.5 } },
    { id:'supernova', name:'SUPERNOVA',   size:'H', cost:20000, rarity:'rare',
      desc:'Eight-way explosive ring spread.',
      wep:{ style:'spread-8',     rate:0.22,  dmg:12,  spd:108, col:0xff66cc, heat:18.8, area:2.5 } },
    { id:'leviathan', name:'LEVIATHAN', size:'H', cost:22000, rarity:'epic',
      desc:'Three plasma orbs in a triangle.',
      wep:{ style:'plasma-triple',rate:0.17,  dmg:24,  spd:92,  col:0xff5500, heat:14.1, area:3.0 } },
    { id:'haymaker', name:'IMPACTOR',     size:'H', cost:22000, rarity:'epic',
      desc:'Heavy plasma slugs that hit like a battering ram, hurling enemies 35m away.',
      wep:{ style:'plasma-heavy', rate:0.30,  dmg:40,  spd:110, col:0xff8844, heat:15, area:3, knock:35, stun:0.25 } },
    { id:'snail',    name:'ACCRETOR', size:'H', cost:24000, rarity:'legendary',
      desc:'A slow singularity shell that gathers mass as it flies. The longer it travels, the harder it hits.',
      wep:{ style:'plasma-mega',  rate:0.60,  dmg:70,  spd:24,  col:0x77ff55, heat:30, area:8, grow:0.9 } },
    { id:'chainsaw', name:'ARCLIGHT', size:'H', cost:26000, rarity:'legendary',
      desc:'A 45-metre continuous arc discharge. Devastating damage, but only up close.',
      wep:{ style:'zap',          rate:0.06,  dmg:21,  spd:0,   col:0xff4466, heat:5.0, cone:28, range:45, jagged:true } },
    { id:'magma',    name:'MAGMA', size:'H', cost:23000, rarity:'epic',
      desc:'Twin globs of molten slag. Splashes, then burns for 3 seconds.',
      wep:{ style:'plasma-heavy', rate:0.20,  dmg:33,  spd:85,  col:0xff7711, heat:14, area:3.5, burn:1.0 } },
    { id:'glacier',  name:'GLACIER', size:'H', cost:25000, rarity:'epic',
      desc:'A huge freezing shell. Everything in the blast is slowed.',
      wep:{ style:'plasma-mega',  rate:0.34,  dmg:118, spd:125, col:0xaaeeff, heat:27, area:7, slow:0.4 } },
    { id:'thunder',  name:'THUNDERCLAP',  size:'H', cost:29000, rarity:'legendary',
      desc:'A lightning slug that pierces, chains to three enemies and can stun.',
      wep:{ style:'railgun-heavy',rate:0.80,  dmg:200, spd:520, col:0x99bbff, heat:70, chain:3, stun:0.3 } },
    { id:'swarm',   name:'SWARM', size:'H', cost:24000, rarity:'epic',
      desc:'Replaces your standard missiles. The missile button fires a three-missile homing salvo; two salvos ready at once, 36 missiles in all.',
      wep:{ style:'missile', homing:true, count:3, rate:0.4, dmg:100, spd:88, col:0xff4488, heat:0, lockTime:0.9 } },
    { id:'venom',   name:'VENOM',   size:'H', cost:25000, rarity:'epic',
      desc:'Three charges. Each releases a toxic cloud that poisons everything nearby.',
      wep:{ style:'venom-burst',  rate:0.5,   dmg:140, dot:22, spd:0, col:0x44ff44, heat:0, area:18 } },
    { id:'celestial', name:'CELESTIAL', size:'H', cost:26000, rarity:'epic',
      desc:'One colossal plasma sphere with a huge blast.',
      wep:{ style:'plasma-mega',  rate:0.30,  dmg:130, spd:130, col:0x00ffff, heat:25.4, area:6.0 } },
    { id:'nova',    name:'NOVA',    size:'H', cost:26000, rarity:'legendary',
      desc:'Close-range shockwave around the ship. Can stun.',
      wep:{ style:'nova-aoe',     rate:0.35,  dmg:155, spd:0,   col:0x00ffcc, heat:38, area:30, stun:0.4 } },
    { id:'revoker', name:'REVOKER',       size:'H', cost:27000, rarity:'legendary',
      desc:'Magnetic dart that hits on the way out and on the way back. No heat.',
      wep:{ style:'revoker',      rate:0,     dmg:72,  spd:220, col:0x00ffbb, heat:0, maxRange:50 } },
    { id:'ionlance', name:'LANCE',    size:'H', cost:28000, rarity:'legendary',
      desc:'Hold fire for a continuous beam that cuts through every enemy in line.',
      wep:{ style:'beam',         rate:0.22,  dmg:360, spd:0,   col:0xaa00ff, heat:9, pierce:true } },
    { id:'railgun', name:'ECLIPSE', size:'H', cost:30000, rarity:'legendary',
      desc:'Slow, devastating piercing shot. Chance to crit and to stun.',
      wep:{ style:'railgun-heavy',rate:0.90,  dmg:280, spd:650, col:0x88aaff, heat:70, crit:35, stun:0.25 } },
    { id:'seeker',  name:'SEEKER',   size:'H', cost:32000, rarity:'legendary',
      desc:'Homing beam that locks on and curves onto its target.',
      wep:{ style:'apex-beam', homing:true, rate:0, dmg:170, spd:0, col:0x44aaff, heat:6, lockTime:0.6 } },
    { id:'singularity', name:'SINGULARITY', size:'H', cost:34000, rarity:'exotic',
      desc:'Three charges of a slow plasma orb that shreds everything near its path.',
      wep:{ style:'plasma-orb', useCharges:true, rate:0.3, dmg:160, spd:65, col:0x9900ff, heat:0, area:20, pierce:true } },   // was dmg 55, spd 28
  ];

  var ABILITIES = {
    aegis:       { id:'aegis',       name:'SHIELD', icon:'⬢', cd:17, dur:4, desc:'Take 55% less damage for 4s.' },
    afterburner: { id:'afterburner', name:'AFTERBURNER',  icon:'➤', cd:10, dur:3, desc:'2.2x thrust and +30% evasion for 3s.' },
    repair:      { id:'repair',      name:'REPAIR',  icon:'✚', cd:26, dur:3, desc:'Restore 30% hull over 3s.' },
    cryo:        { id:'cryo',        name:'CRYO',    icon:'❄', cd:16, dur:6, desc:'Clear all heat, then cool 2.5x faster for 6s.' },
    overdrive:   { id:'overdrive',   name:'OVERDRIVE',    icon:'⚡', cd:26, dur:5, desc:'+35% damage and no heat buildup for 5s.' },
    emp:         { id:'emp',         name:'EMP',    icon:'◎', cd:24, dur:0, desc:'Stun enemies within 45m for 2.5s.' },
    cataclysm:   { id:'cataclysm',   name:'CATACLYSM',    icon:'✸', cd:32, dur:4, desc:'EMP within 30m, overdrive for 4s, and an orbital strike on your target (or whatever is in front of you) 1.5s later.' },
    blink:       { id:'blink',       name:'BLINK',  icon:'⇥', cd:8,  dur:0, desc:'Teleport 70m straight ahead. Missiles chasing you lose track.' },
    triage:      { id:'triage',      name:'TRIAGE', icon:'✚', cd:24, dur:0, desc:'Restore 25% of your hull and 50% to every wingman within 150m.' },
    overclock:   { id:'overclock',   name:'OVERCLOCK',    icon:'⏩', cd:22, dur:5, desc:'Guns fire 60% faster and build 30% less heat for 5s.' },
    decoy:       { id:'decoy',       name:'DECOY',   icon:'◈', cd:20, dur:6, desc:'A hologram of your ship flies on ahead. Enemies chase and shoot it for 6s.' },
    cloak:       { id:'cloak',       name:'CLOAK',  icon:'◌', cd:24, dur:5, desc:'Invisible to enemies for 5s: they lose you and shoot where you were. Firing breaks it.' },
    siphon:      { id:'siphon',      name:'SIPHON',       icon:'♥', cd:22, dur:6, desc:'For 6s, every second your guns are hitting something restores 6% hull.' },
    arc:         { id:'arc',         name:'ARCSTORM',    icon:'ϟ', cd:16, dur:0, desc:'Lightning jumps through up to 5 enemies within 120m: heavy damage and a 1.5s stun.' },
    mirror:      { id:'mirror',      name:'MIRROR',  icon:'◇', cd:24, dur:3, desc:'Take no damage for 3s, then blast everything within 60m with what you absorbed.' },
    stasis:      { id:'stasis',      name:'STASIS', icon:'⌛', cd:26, dur:4, desc:'Enemies and their shots slow to a third of their speed for 4s.' },
    vortex:      { id:'vortex',      name:'VORTEX',       icon:'@', cd:22, dur:4, desc:'Launch a collapsing star 60m ahead that pulls in enemies within 80m and grinds them for 4s.' },
    rewind:      { id:'rewind',      name:'REWIND',       icon:'↺', cd:20, dur:0, desc:'Snap back to where you were 3s ago, with the hull you had then if it was higher.' },
    transpose:   { id:'transpose',   name:'TRANSPOSE',    icon:'⇄', cd:14, dur:0, desc:"Swap places with your target (or the enemy in front of you, up to 400m). It's stunned for 1.5s." },
    upheaval:    { id:'upheaval',    name:'UPHEAVAL',     icon:'⇑', cd:24, dur:0, desc:'Flip gravity around you: every enemy within 150m is flung 40m up and tumbles out of control for 2.5s.' },
    drones:      { id:'drones',      name:'DRONES',  icon:'✦', cd:26, dur:8, desc:'Three drones orbit you for 8s, zapping the nearest enemy within 160m.' },
    sacrifice:   { id:'sacrifice',   name:'SACRIFICE',   icon:'✹', cd:30, dur:0, desc:'Burn 30% of your own hull to detonate a huge blast: heavy damage and a stun to everything within 80m.' },
    mines:       { id:'mines',       name:'MINEFIELD',    icon:'⁂', cd:22, dur:4, desc:'For 4s you drop proximity mines behind you. They sit for 20s and blow when an enemy gets close.' },
    magnetar:    { id:'magnetar',    name:'MAGNETAR',     icon:'⊛', cd:24, dur:5, desc:'For 5s, enemy shots and missiles that come within 45m are caught and flung back at your enemies.' },
    skyfall:     { id:'skyfall',     name:'SKYFALL',      icon:'⇓', cd:28, dur:0, desc:'Mark your target (or whatever is in front of you); 1.5s later an orbital strike hits it and everything within 25m.' },
  };

  var PART_BY_ID = {};
  CORES.forEach(function(p)   { p.kind = 'core';   PART_BY_ID[p.id] = p; });
  WINGS.forEach(function(p)   { p.kind = 'wings';  PART_BY_ID[p.id] = p; });
  ENGINES.forEach(function(p) { p.kind = 'engine'; PART_BY_ID[p.id] = p; });
  WEAPONS.forEach(function(p) { p.kind = 'weapon'; PART_BY_ID[p.id] = p; });
  HULLS.forEach(function(p)   { p.kind = 'hull';   PART_BY_ID[p.id] = p; });

  var STARTER_BUILD = { hull:'frame', core:'vanguard', wings:'sparrow', engine:'ion', weapons:['twin','twin'] };
  var MAX_PART_LEVEL = 5, LEVEL_STEP = 0.06;

  function partMult(lvl) { return 1 + LEVEL_STEP * ((lvl || 1) - 1); }
  var CHARGE_RECHARGE = 2.6;   // seconds per charge for Venom Burst and Singularity
  function upgradeCost(part, toLevel) {
    return Math.round((1500 + part.cost * 0.12) * (toLevel - 1) / 100) * 100;
  }

  // Single-target damage per second while the trigger is held (no heat limit)
  function weaponBurst(w) {
    switch (w.style) {
      // Swarm's real damage is a share of the target's hull (missile system, see
      // _acx); for build scoring it counts as an average heavy gun, scaled by level
      case 'missile':     return 4.0 * w.dmg;
      case 'beam':        return w.dmg;
      case 'apex-beam':   return w.dmg * 1.7;   // 70% of seconds crit for 2x
      case 'flak-50':     return 50 * w.dmg / w.rate * 0.3;   // a wide cone: ~30% of the pellets land at fighting range
      case 'revoker':     return 1.5 * w.dmg / (2 * w.maxRange / w.spd); // the return pass doesn't always connect
      case 'venom-burst': return 2 * (w.dmg + w.dot * 5);
      case 'plasma-orb':  return 3 * 7 * w.dmg / 3;
    }
    var crit = 1 + (w.crit || 0) / 100 * ((w.critMult || 2) - 1);
    // chain: each jump hits a nearby enemy for 60% (counted at half, enemies aren't always close);
    // burn: damage over 3s after the hit (refreshes, doesn't stack); slow: a little utility
    var fx = (1 + (w.chain || 0) * 0.3 + (w.slow ? 0.08 : 0)) *
      (1 + (w.bounce || 0) * 0.3) * Math.pow(1.25, w.split || 0) * (w.rear ? 1.05 : 1) * (w.seek ? 1.4 : 1) * (w.grow ? 1.9 : 1);
    return (STYLE_PROJ[w.style] || 1) * w.dmg / w.rate * crit * fx + (w.burn ? w.dmg * w.burn / 3 * (STYLE_PROJ[w.style] || 1) : 0);
  }
  function weaponHeatPerSec(w) {
    if (!w.heat) return 0;
    if (w.style === 'beam' || w.style === 'beam-twin' || w.style === 'apex-beam') return w.heat * 2.5;
    return w.heat * 0.45 / w.rate;
  }
  // Long-run damage for weapons limited by ammo/charges instead of heat
  function weaponOwnSustain(w) {
    switch (w.style) {
      case 'missile':     return 1.4 * w.dmg;
      case 'revoker':     return weaponBurst(w);
      case 'venom-burst': return (w.dmg + w.dot * 5) / CHARGE_RECHARGE;
      case 'plasma-orb':  return 7 * w.dmg / CHARGE_RECHARGE;
    }
    return 0;
  }

  // Special weapons own single-instance state (beam meshes, lock-on, charges,
  // the missile launcher), so a ship can carry at most one of them.
  var SPECIAL_STYLES = { 'beam':1, 'beam-twin':1, 'apex-beam':1, 'missile':1, 'revoker':1, 'venom-burst':1, 'plasma-orb':1 };
  function isSpecialWeapon(p) {
    var w = p && (p.wep || p);
    return !!(w && (w.homing || w.useCharges || SPECIAL_STYLES[w.style]));
  }
  // Heavier guns add mass to the ship (frame mass 1.0 + these)
  var WEAPON_MASS = { L:0, M:0.06, H:0.12 };
  // Slot 0 = left gun (left trigger), slot 1 = right gun (right trigger)
  var SLOT_POS = [{ x:-0.95, y:-0.25 }, { x:0.95, y:-0.25 }];
  var SLOT_NAMES = ['LEFT GUN', 'RIGHT GUN'];

  // Turns a build (part ids) into live combat stats. lvlOf(id) -> part level.
  function compileBuild(b, lvlOf) {
    lvlOf = lvlOf || function() { return 1; };
    if (!b) return null;
    var core = PART_BY_ID[b.core], wings = PART_BY_ID[b.wings], eng = PART_BY_ID[b.engine], hull = PART_BY_ID[b.hull || 'frame'];
    if (!core || core.kind !== 'core' || !wings || wings.kind !== 'wings' || !eng || eng.kind !== 'engine' ||
        !hull || hull.kind !== 'hull') return null;
    if (!b.weapons || b.weapons.length !== 2) return null;
    var mounts = [], primary = -1, mass = hull.mass;
    for (var i = 0; i < 2; i++) {
      var wdef = PART_BY_ID[b.weapons[i]];
      if (!wdef || wdef.kind !== 'weapon') return null;
      if (isSpecialWeapon(wdef)) { if (primary >= 0) return null; primary = i; }
      var w = {};
      for (var k in wdef.wep) w[k] = wdef.wep[k];
      w.dmg = Math.round(w.dmg * partMult(lvlOf(wdef.id)) * 10) / 10;
      if (STYLE_PROJ[w.style]) w.count = STYLE_PROJ[w.style];
      w.partId = wdef.id; w.name = wdef.name;
      mounts.push({ w:w, size:wdef.size, slot:i, x:SLOT_POS[i].x, y:SLOT_POS[i].y, cd:0 });
      mass += WEAPON_MASS[wdef.size];
    }
    if (primary < 0) primary = 0;

    var hp = hull.hp * partMult(lvlOf(hull.id)) + wings.hp * partMult(lvlOf(wings.id)) + eng.hp * partMult(lvlOf(eng.id));
    var burst = 0, heatBurst = 0, heatPS = 0, ownSus = 0;
    mounts.forEach(function(m) {
      var bu = weaponBurst(m.w), h = weaponHeatPerSec(m.w);
      burst += bu;
      if (h > 0) { heatPS += h; heatBurst += bu; } else ownSus += weaponOwnSustain(m.w);
    });
    // Holding fire: fire for T seconds until overheat, then locked out for R while it cools
    var sustained = ownSus;
    if (heatPS > 0) {
      var T = 100 / (heatPS / core.output), R = 100 / (25 * core.output);
      sustained += heatBurst * T / (T + R);
    }
    var speed   = eng.speed * Math.pow(mass, -0.5);
    var agility = wings.agility * Math.pow(mass, -0.7);
    var heave   = eng.heave * Math.pow(mass, -0.7);
    var evade   = eng.evade + (hull.evade || 0);
    var ehp = hp / (1 - evade), mob = 0.5 * (speed + agility);
    var ab = ABILITIES[core.ability];
    return {
      mounts: mounts, primary: primary,
      hp: Math.round(hp), cool: core.output, output: core.output, speed: speed, agility: agility, heave: heave, mass: mass, evade: evade,
      ability: core.ability, abilityCd: ab ? Math.round(ab.cd * core.output * core.output / partMult(lvlOf(core.id)) * 10) / 10 : 0,
      burst: Math.round(burst), sustained: Math.round(sustained), ehp: Math.round(ehp),
      power: Math.round((Math.sqrt(burst * sustained) + ehp) * (0.5 + 0.5 * mob))
    };
  }
  // Rarity is power. Every weapon is scaled so its long-run damage hits a target
  // set by its size and rarity (its quirks -- seeking, bouncing, slowing -- stay,
  // they just cost damage elsewhere); hull, wings and thrusters get more hull.
  var RARITY_POWER = { common:0.94, rare:1.0, epic:1.12, legendary:1.25, exotic:1.35 };
  var SIZE_SCORE = { L:130, M:180, H:210 };
  var RARITY_HULL  = { common:0.95, rare:1.0, epic:1.07, legendary:1.14, exotic:1.2 };
  // Per-gun long-run damage with two guns sharing the heat bar (as on every ship)
  function weaponSoloSustain(w) {
    var h = weaponHeatPerSec(w);
    if (h <= 0) return weaponOwnSustain(w);
    var T = 100 / (2 * h), R = 4;
    return weaponBurst(w) * T / (T + R);
  }
  (function() {
    var done = [];
    WEAPONS.forEach(function(p) {
      var w = p.wep;
      if (done.indexOf(w) >= 0) return;
      done.push(w);
      var w0 = {}; for (var k in w) w0[k] = w[k];
      if (STYLE_PROJ[w0.style]) w0.count = STYLE_PROJ[w0.style];
      // Score = mean of the DPS shown on the card and the heat-limited damage
      var sus = Math.sqrt(weaponBurst(w0) * weaponSoloSustain(w0));
      if (!(sus > 0)) return;
      var f = Math.max(0.75, Math.min(1.45, SIZE_SCORE[p.size] * (RARITY_POWER[p.rarity] || 1) / sus));
      w.dmg = Math.round(w.dmg * f * 10) / 10;
      if (w.dot) w.dot = Math.round(w.dot * f * 10) / 10;
    });
    HULLS.concat(WINGS, ENGINES).forEach(function(p) { p.hp = Math.round(p.hp * (RARITY_HULL[p.rarity] || 1)); });
  }());
  // </PARTS>

  // ── Campaign config ────────────────────────────────────────────────────────
  // Final boss at sector 200: player damage is scaled ~16.9x there (see _dmgScale),
  // so this is roughly a 20s burst / 40s sustained fight for a balanced build.
  var BOSS_HP   = 300000;   // a capital ship: big target, long fight
  var BOSS_DMG_MULT = 4;   // boss bullets were tuned for 2000+ HP legacy ships
  var BOSS_NAME = 'THE AEGIS';

  // Campaign is 1v1: one enemy per level, stats scale with level
  var CAMPAIGN_MAX = 200;

  var TIER_DATA = [
    { maxLvl:25,  name:'CORSAIR',        col:0xcc1111, emit:0x440000, fireCol:0xff6600 },
    { maxLvl:50,  name:'MARAUDER',       col:0xcc6600, emit:0x441800, fireCol:0xffaa00, hp:0.55, backup:2 },   // were far too spongy; radio for 2 wingmen when critical
    { maxLvl:75,  name:'ELITE HUNTER',   col:0x880088, emit:0x220022, fireCol:0xcc00cc, backup:2 },
    { maxLvl:99,  name:'APEX HUNTER',    col:0x0077cc, emit:0x001833, fireCol:0x00ccff, backup:2 },
    { maxLvl:124, name:'SHADOW BLADE',   col:0x111133, emit:0x000022, fireCol:0x6600ff, backup:3 },
    { maxLvl:149, name:'PHANTOM ELITE',  col:0xaaaaaa, emit:0x333333, fireCol:0xffffff, backup:3 },
    { maxLvl:174, name:'VOID REAPER',    col:0x000000, emit:0x110000, fireCol:0xff0044, backup:3 },
    { maxLvl:199, name:'OMEGA ELITE',    col:0xddaa00, emit:0x443300, fireCol:0xffee00, backup:3 },
  ];

  function getTier(lvl) {
    for (var i = 0; i < TIER_DATA.length; i++) {
      if (lvl <= TIER_DATA[i].maxLvl) return TIER_DATA[i];
    }
    return TIER_DATA[TIER_DATA.length - 1];
  }

  // Campaign enemies are tuned for an average build (rating ~655). Your ship's
  // rating (build + upgrade levels) scales them: a stronger ship meets a tougher
  // opponent, a weaker one an easier one. Exponents below 1 keep upgrades worth
  // having without letting them trivialise the campaign.
  var SHIP_FIT_REF = 655;
  function _shipFit() {
    var c = compileBuild(build, _partLevel);
    // Your ship's power sets the fight: a stronger ship meets a much tougher,
    // smarter opponent; a weaker one an easier fight
    var r = Math.max(0.6, Math.min(2.2, (c ? c.power : SHIP_FIT_REF) / SHIP_FIT_REF));
    return { r: r, hp: Math.pow(r, 1.0), dmg: Math.pow(r, 0.8) };
  }

  // ── Every campaign fight has its own pilot and gun ─────────────────────────
  // Fixed per level (the same fight every time you replay it); neither the
  // style nor the gun repeats on back-to-back levels.
  var FIGHT_STYLES = [
    { id: 'brawler', name: 'BRAWLER',    desc: 'closes in and never lets go',          aggr: 0.95, close: 10, fireRange: 0.7, spd: 1.05 },
    { id: 'sniper',  name: 'SNIPER',     desc: 'keeps its distance and picks you off',  keep: 240, fireRange: 1.6, aim: 0.55, spd: 0.95 },
    { id: 'raider',  name: 'HIT & RUN',  desc: 'one pass, one burst, then gone',        runAfter: true, spd: 1.25 },
    { id: 'ace',     name: 'ACE',        desc: 'breaks the moment you line up a shot',  evade: 2.2, react: 0.7 },
    { id: 'stalker', name: 'STALKER',    desc: 'always circling for your six',          flank: true, spd: 1.1 },
    { id: 'tank',    name: 'JUGGERNAUT', desc: 'slow, armoured and never stops firing', hp: 1.6, spd: 0.72, burst: 2, aggr: 0.8 },
  ];
  var FIGHT_GUNS = [
    { id: 'twin',    name: 'TWIN CANNONS' },
    { id: 'gatling', name: 'GATLING',     int: 0.4, dmg: 0.45, spread: 1.7, burst: 3 },
    { id: 'scatter', name: 'SCATTERGUN',  pellets: 5, cone: 0.09, dmg: 0.32, int: 1.6, range: 0.55, burst: 0.5 },
    { id: 'rail',    name: 'RAILGUN',     spd: 2.6, dmg: 2.4, int: 2.6, burst: 0.34, scale: 2.4, col: 0xbfe4ff },
    { id: 'plasma',  name: 'PLASMA',      spd: 0.55, dmg: 1.9, int: 1.7, orb: 0.5, col: 0x7dff5a, burst: 0.6 },
    { id: 'rockets', name: 'ROCKETS',     spd: 0.7, dmg: 2.0, int: 2.2, homing: 0.012, scale: 2.6, col: 0xff8a3a, burst: 0.5 },
    { id: 'burst',   name: 'BURST LASER', spd: 1.5, dmg: 0.8, int: 0.55, burst: 1.6, col: 0xff4aa0 },
  ];
  function _fightId(lvl) {
    var k = lvl - 1;
    return { style: FIGHT_STYLES[(k + 2 * Math.floor(k / 6)) % FIGHT_STYLES.length],
             gun: FIGHT_GUNS[(k * 3 + Math.floor(k / 7)) % FIGHT_GUNS.length] };
  }

  function getLevelConfig(lvl) {
    var tier = getTier(lvl);
    var t, hp, speed, fireInt, fireDmg, fireSpd, fireSpread, reward;
    if (lvl <= 99) {
      t          = (lvl - 1) / 98;
      hp         = Math.floor(650 + lvl * 25 + lvl * lvl * 1.2);
      speed      = 7 + t * 20;
      fireInt    = Math.max(0.38, 2.6 - t * 2.22);
      fireDmg    = Math.floor(14 + t * 46);
      fireSpd    = 42 + t * 26;
      fireSpread = 0.36 - t * 0.30;
      reward     = 600 + lvl * 110;
    } else {
      t          = (lvl - 99) / 100;  // 0 at lvl 100, 1 at lvl 199
      hp         = Math.floor(15000 + t * 55000);   // 15k → 70k (sized for balanced builds)
      speed      = 18 + t * 10;                     // 18 → 28
      fireInt    = Math.max(0.45, 0.80 - t * 0.35); // 0.80 → 0.45
      fireDmg    = Math.floor(62 + t * 68);          // 62 → 130
      fireSpd    = 55 + t * 20;                      // 55 → 75
      fireSpread = Math.max(0.03, 0.08 - t * 0.05); // 0.08 → 0.03
      reward     = 12000 + Math.floor(t * 18000);    // 12k → 30k
    }
    // Dec 2026: the campaign was too easy. Tougher, faster-firing, more
    // accurate enemies across the board
    // Dec 2026: hunters were made thicker (x2.1), pulled back to x1.5, then settled at x1.8
    hp = Math.round(hp * 1.8); fireDmg = Math.round(fireDmg * 1.3); fireInt *= 0.82; fireSpread *= 0.75; speed *= 1.1;
    hp = Math.round(hp * (tier.hp || 1));
    var fid = _fightId(lvl);
    hp = Math.round(hp * (fid.style.hp || 1)); speed *= fid.style.spd || 1;
    return {
      style: fid.style, gun: fid.gun,
      count: 1, hp: hp, speed: speed, fireInt: fireInt,
      fireDmg: fireDmg, fireSpd: fireSpd, fireSpread: fireSpread,
      reward: reward, col: tier.col, emit: tier.emit,
      fireCol: tier.fireCol, tierName: tier.name,
    };
  }

  // ── Campaign lore (200 entries) ───────────────────────────────────────────
  // Story: two years ago the Syndicate ambushed the Empire at Halvard Reach and
  // killed every pilot it had, your brother Kai among them. With the Empire
  // collapsing, you fly a desperate one-week push to break the Syndicate and
  // destroy the Aegis: the rogue Imperial AI warship behind it all, and the one
  // that killed Kai. One day per chapter; the last day is split into dawn and dusk.
  var LEVEL_LORE = [
    // ═══ DAY 1 — CORSAIRS (Levels 1-25): leaving the capital ═══
    { title: "THE LAST RUNWAY",
      body: "Two years ago the Syndicate ambushed the Imperial fleet at Halvard Reach and killed every pilot it had. Every one. Your brother Kai was among them.\n\nThe Empire never trained another wing. Now its colonies are falling one by one. You take Kai's old fighter off the capital's last working runway. Seven days of fuel. One target: whatever killed Kai.",
      quote: "\"An Imperial fighter? I thought they buried all of those.\"",
      speaker: "Corsair Scout — Dren Hask" },
    { title: "STILL FLYING",
      body: "Hask expected an easy kill. The Corsairs haven't fought an Imperial pilot in two years. They've forgotten what one looks like.\n\nMira Sol, the last flight controller in the capital, keeps your channel open. \"You're the first thing to leave the ground in months,\" she says. \"Make it count.\"",
      quote: "\"Kai Arden's ship. I'd know that paint anywhere. He's dead, kid.\"",
      speaker: "Corsair Raider — Lutz" },
    { title: "THE NAME",
      body: "Lutz knew your brother's name. That means the Syndicate kept records of Halvard Reach. They knew exactly who they were killing.\n\nYou file that away and keep flying.",
      quote: "\"Two years and nobody fought back. Why now?\"",
      speaker: "Corsair Raider — Vessa" },
    { title: "WHY NOW",
      body: "Why now? Because the capital's reserves run out in eight days. Because Admiral Teague told you the Empire would not see another month.\n\nBecause somebody has to, and you're the only one left who can fly.",
      quote: "\"One pilot. Command says don't even bother reporting it.\"",
      speaker: "Corsair Wingman — Pell" },
    { title: "REPORT IT",
      body: "Pell's wing went down in under a minute. Someone in the Syndicate will report it now.\n\nMira's voice is steadier this time. \"Frontier relays are lighting up. They know you're out there.\"",
      quote: "\"Whoever you are, you picked the wrong week to start a war.\"",
      speaker: "Corsair Captain — Ovan Reik" },
    { title: "THE WRONG WEEK",
      body: "It's the only week there is. Reik's patrol scatters into the asteroid line.\n\nYou don't chase. You've studied Halvard Reach a thousand times. The Syndicate loves to pull you into rocks. You wait for them to come out.",
      quote: "\"Stay in the rocks! It can't follow us in here!\"",
      speaker: "Corsair Raider — Tibb" },
    { title: "IN THE ROCKS",
      body: "It could follow. It did.\n\nKai used to say the asteroid line was where Corsairs got brave and stupid at the same time. He was right about most things.",
      quote: "\"I've got a family on Ostra. Let me go and I'll tell nobody.\"",
      speaker: "Corsair Raider — Cass Mor" },
    { title: "OSTRA",
      body: "You let Cass Mor run. Ostra was an Imperial colony before the Syndicate took it, and his family probably didn't choose any of this.\n\nMira doesn't comment. Teague does: \"Mercy is fine. Don't let it cost you the week.\"",
      quote: "\"Mor said you let him go. Soft. That ends with me.\"",
      speaker: "Corsair Enforcer — Grell" },
    { title: "SOFT",
      body: "Grell flew like he had something to prove. He proved it about forty seconds too late.\n\nThe frontier is quieter after that. The Syndicate's raid schedule here hasn't changed in two years. You know where they'll be at every hour.",
      quote: "\"Supply run's under attack! Who's out there?\"",
      speaker: "Corsair Hauler — Dax" },
    { title: "SUPPLY LINES",
      body: "The Corsair supply hauler carries Imperial medicine stolen from Ostra. You disable its escort and Mira routes the cargo home.\n\nFor the first time in two years, something taken by the Syndicate goes back.",
      quote: "\"That's our cargo! Someone's going to pay for that!\"",
      speaker: "Corsair Lieutenant — Fen Arro" },
    { title: "PAYMENT",
      body: "Arro pays for it.\n\nIn his flight log you find the same thing you found on Lutz: a Halvard Reach record, with every Imperial pilot listed and marked. Next to Kai's name, a code you don't recognise: PRIORITY.",
      quote: "\"Priority targets came from the top. Don't ask me who.\"",
      speaker: "Corsair Veteran — Holt" },
    { title: "PRIORITY",
      body: "Kai was marked before the ambush. Someone chose him.\n\nHolt won't say who. You ask Mira to dig through the old Imperial archives while you keep the Corsairs busy.",
      quote: "\"You're digging in graves, Imperial. Leave the dead alone.\"",
      speaker: "Corsair Raider — Sable" },
    { title: "GRAVES",
      body: "Sable's warning sounded rehearsed, like something the Syndicate tells all its pilots.\n\nMira finds a fragment in the archives: Kai filed a report the day before the ambush. Subject line only. The rest has been wiped. \"Unknown warship signature, sector Halvard.\"",
      quote: "\"The Imperial's tearing up the frontier. Send everyone.\"",
      speaker: "Corsair Commander — Jask Ruel" },
    { title: "EVERYONE",
      body: "Everyone turns out to be eleven fighters. They come in a tight wedge, the way Imperial pilots used to fly.\n\nSomeone taught them that. Someone who watched the Empire very carefully.",
      quote: "\"Break formation! It's going for the leader!\"",
      speaker: "Corsair Wing — Nym" },
    { title: "THE WEDGE",
      body: "The wedge breaks when its leader does. You note it: the Syndicate's pilots are good, but they don't think for themselves.\n\nMira: \"That's eleven. Teague just opened the capital's last fuel reserve for you. You have the whole week now.\"",
      quote: "\"Ruel's gone? Then the frontier's yours. For now.\"",
      speaker: "Corsair Pilot — Ilse Varn" },
    { title: "FOR NOW",
      body: "Ilse Varn doesn't fight. She transmits coordinates instead. A Syndicate listening post on the frontier, the one that tracked Imperial ships before Halvard.\n\n\"I flew there,\" she says. \"I didn't know what they were going to do.\"",
      quote: "\"The listening post sees everything. It saw your brother die.\"",
      speaker: "Corsair Defector — Ilse Varn" },
    { title: "THE LISTENING POST",
      body: "The post is guarded by Corsairs who've never seen a real fight. They break fast.\n\nIn its memory core, Mira finds the last thing Kai's ship transmitted. Thirty seconds of static and one clear word: \"Aegis.\"",
      quote: "\"Nobody was supposed to hear that recording.\"",
      speaker: "Corsair Signals Officer — Brack" },
    { title: "ONE WORD",
      body: "One word. When you say it to Teague, he goes very still. He won't repeat it. He only says it's a warship nobody in the Empire has ever seen and lived.\n\nKai saw it. Kai said its name. Then Kai died.",
      quote: "\"You want the warship? Ha. You'll never get past day one.\"",
      speaker: "Corsair Raider — Quill" },
    { title: "PAST DAY ONE",
      body: "Quill was wrong about that, at least.\n\nThe frontier's patrol net is in pieces. Mira counts it up: nineteen Corsairs down since sunrise. The Syndicate has stopped laughing on open channels.",
      quote: "\"Stop calling it a pilot. It's a machine. It doesn't miss.\"",
      speaker: "Corsair Raider — Tavik" },
    { title: "NOT A MACHINE",
      body: "You miss plenty. Your hands are cramping and your eyes burn. You've been flying for fourteen hours.\n\nBut the Corsairs see one Imperial ship that won't go down, and that scares them more than any machine would.",
      quote: "\"Hold the gate. Marauder territory starts past it. They'll handle the Imperial.\"",
      speaker: "Corsair Gatekeeper — Orsk" },
    { title: "THE GATE",
      body: "Beyond Orsk's gate is Marauder space: heavier ships, heavier guns, and the colonies the Syndicate has been bleeding for two years.\n\nTeague's voice, tired: \"Get through the gate tonight and you'll be on schedule.\"",
      quote: "\"No one passes the gate. Not in two years. Not tonight.\"",
      speaker: "Corsair Gate Wing — Rhel" },
    { title: "NOT TONIGHT",
      body: "Rhel's wing holds longer than any Corsair so far. They're defending something.\n\nWhen they fall, Mira sees what: a Syndicate convoy waiting to cross, loaded with fighters bound for the capital. They were going to finish the Empire this week.",
      quote: "\"That convoy was the last strike. You just bought your Empire a few days.\"",
      speaker: "Corsair Convoy Lead — Tess Calder" },
    { title: "A FEW DAYS",
      body: "A few days is all you asked for.\n\nYou scatter the convoy's escort. The fighters it carried will never reach the capital. Mira laughs for the first time all day, then goes quiet.",
      quote: "\"The Marauders will have heard about tonight. They'll be waiting.\"",
      speaker: "Corsair Remnant — Ivo" },
    { title: "THE FRONTIER FALLS",
      body: "The last Corsair wing on the frontier breaks and runs for Marauder space.\n\nMira: \"Day one. You did it.\" Teague: \"Sleep for four hours. Then go.\" You sleep for two.",
      quote: "\"Corsairs are done. Marauders take it from here. This one dies in the morning.\"",
      speaker: "Syndicate Command — unknown voice" },
    { title: "END OF DAY ONE",
      body: "You end the day parked behind a dead moon at the edge of Marauder space. The cockpit smells like Kai's old jacket, still stuffed behind the seat.\n\nSix days left. You check the fuel, check the guns, and look at the coordinates for the first Marauder base.",
      quote: "\"Get some rest, pilot. Tomorrow they stop underestimating you.\"",
      speaker: "Overwatch — Mira Sol" },
    // ═══ DAY 2 — MARAUDERS (Levels 26-50): the occupied colonies ═══
    { title: "MARAUDER SPACE",
      body: "Day two. Marauder ships are bigger, slower and carry twice the armour. They hold the colonies the Empire couldn't protect.\n\nMira: \"Ostra first. Cass Mor's family is down there, and so are forty thousand Imperial citizens.\"",
      quote: "\"An Imperial fighter in my sky? Somebody's going to lose a bet.\"",
      speaker: "Marauder Gunship — Hagen Voll" },
    { title: "HEAVY METAL",
      body: "Voll's gunship takes three passes to bring down. Marauders don't dodge; they soak.\n\nYou adjust. Hit the engines, not the armour. Kai taught you that on a simulator when you were twelve.",
      quote: "\"Armour's no good if it can't find you. Spread out!\"",
      speaker: "Marauder Sergeant — Drea Kole" },
    { title: "OSTRA'S SKY",
      body: "Over Ostra you see the damage. Burnt farmland. A capital city with the Syndicate's emblem painted on its towers.\n\nPeople on the ground are watching. Mira catches a civilian broadcast: \"There's an Imperial fighter up there.\"",
      quote: "\"Let them watch. Let them see what happens to heroes.\"",
      speaker: "Marauder Lieutenant — Kasso" },
    { title: "WHAT HAPPENS TO HEROES",
      body: "What happens is Kasso's wing goes down in full view of the city.\n\nThe broadcast changes. People are cheering. Somewhere down there, Cass Mor's family is watching too.",
      quote: "\"They're rioting in the streets. Kill the Imperial before this spreads.\"",
      speaker: "Marauder Garrison — Ulric Fane" },
    { title: "SPREADING",
      body: "It's already spreading. Ostra's dockworkers seize the Syndicate's fuel depot while the garrison chases you.\n\nTeague, quietly: \"Two years I couldn't give those people anything. You just gave them a reason.\"",
      quote: "\"Pull the garrison back! Protect the depot!\"",
      speaker: "Marauder Captain — Wynn Ostrander" },
    { title: "THE DEPOT",
      body: "The depot is lost to them. Ostra's people hold it and send you a gift over the open channel: three tanks of fuel and an old Imperial flight jacket with your brother's squadron patch.\n\nSomeone here knew Kai.",
      quote: "\"Your brother saved my town once. I'm sorry we couldn't save him.\"",
      speaker: "Ostra Dockmaster — Hela Brin" },
    { title: "KAI'S TOWN",
      body: "Hela Brin tells you the story. Two years ago, Kai flew cover for Ostra's evacuation the week before Halvard. Nobody in the Empire ever heard about it.\n\nYou didn't know. You thought you knew everything about him.",
      quote: "\"Ostra's a loss. Fall back to the Marauder line at Tessaly.\"",
      speaker: "Marauder Command — Brannoc" },
    { title: "BRANNOC",
      body: "Brannoc. The Marauder warlord who took six Imperial colonies after Halvard. Teague has a file on him three inches thick.\n\nHe's pulling back to Tessaly. That means he's afraid of losing more.",
      quote: "\"Brannoc wants your head. He'll pay double for the ship it's in.\"",
      speaker: "Marauder Bounty Hunter — Sesk" },
    { title: "DOUBLE",
      body: "Sesk wanted the bounty. He didn't want it enough.\n\nMira reads you the number: the Syndicate is offering more for your ship than the Empire spends on food in a month.",
      quote: "\"Tessaly's guns will turn you into scrap before you reach orbit.\"",
      speaker: "Marauder Artillery — Corvo" },
    { title: "TESSALY",
      body: "Tessaly's defence guns are old Imperial batteries the Syndicate captured and turned around.\n\nYou know their blind spots. Every Imperial cadet learns them, because Imperial engineers built them.",
      quote: "\"How does it know the gun angles?! Those are our guns!\"",
      speaker: "Marauder Gunner — Ressa Tull" },
    { title: "OUR GUNS",
      body: "They were never theirs.\n\nAs Tessaly's batteries go silent, the colony's governor opens a channel. She's been a prisoner in her own palace for two years. \"We're with you. Whatever you need.\"",
      quote: "\"The governor's turned! Lock down the palace!\"",
      speaker: "Marauder Warden — Gault" },
    { title: "THE GOVERNOR",
      body: "Governor Esha Rane gives you something better than fuel: Tessaly's records from the night of Halvard.\n\nThe Syndicate fleet didn't find the Imperial wing by luck. A warship fed them positions, live, for every Imperial ship. A warship that doesn't appear on any Syndicate roster.",
      quote: "\"Brannoc doesn't know where those coordinates came from either. Nobody does.\"",
      speaker: "Marauder Officer — Pike" },
    { title: "NOBODY KNOWS",
      body: "Even the Syndicate's own officers don't know who guided the ambush. They just followed the orders that appeared on their screens.\n\nMira, very quietly: \"The warship isn't a Syndicate ship. The Syndicate works for it.\"",
      quote: "\"Shut up and fight. Questions get you killed.\"",
      speaker: "Marauder Squad Lead — Harrow" },
    { title: "QUESTIONS",
      body: "Harrow's squad fights well. Better than any you've seen.\n\nThey still fall, and when they do, Tessaly's people raise the old Imperial flag over the palace. Two colonies in two days.",
      quote: "\"Two colonies. Brannoc's going to come himself.\"",
      speaker: "Marauder Scout — Lio" },
    { title: "THE WARLORD MOVES",
      body: "Brannoc's flagship is leaving Calder's Moon with a full escort. Mira marks its course: straight for you.\n\nTeague: \"You don't have to fight him today.\" You do, though. He's between you and day three.",
      quote: "\"Six colonies I took from the Empire. You think you can take them back?\"",
      speaker: "Marauder Warlord — Brannoc" },
    { title: "SIX COLONIES",
      body: "Brannoc's escorts are veterans of Halvard. You recognise their formation from the recording: the one that boxed in Kai's squadron.\n\nYou fly through it the way Kai should have been able to.",
      quote: "\"That formation killed fifty Imperial pilots. How are you getting through it?\"",
      speaker: "Marauder Veteran — Sorne" },
    { title: "THROUGH IT",
      body: "Because you've watched it a thousand times. Because you know exactly where its gaps are.\n\nBrannoc's escort breaks. The flagship turns to run. Marauders don't run. Not until today.",
      quote: "\"Cover the flagship! Everyone, cover the flagship!\"",
      speaker: "Marauder Escort — Vane" },
    { title: "THE FLAGSHIP",
      body: "Brannoc's flagship is armoured like a fortress. Its engines are not.\n\nIt goes dark over Calder's Moon and the Marauder fleet loses its head. Brannoc escapes in a lifeboat. You let him go. He'll tell the Syndicate exactly what's coming.",
      quote: "\"Tell them. Tell them all. The Imperial isn't stopping.\"",
      speaker: "Marauder Deserter — Fallon" },
    { title: "THE MESSAGE",
      body: "Brannoc tells them. By evening every Syndicate channel is talking about one Imperial pilot.\n\nThree more colonies refuse their Syndicate taxes. The Empire isn't collapsing quite as fast today.",
      quote: "\"Get off the frequency. The Hunters are being called in.\"",
      speaker: "Marauder Signals — Corra" },
    { title: "HUNTERS",
      body: "The Syndicate's Elite Hunters: pilots trained for one job, killing other pilots. They haven't been needed since Halvard.\n\nMira's voice tightens. \"They're coming for you specifically. Tonight.\"",
      quote: "\"Before the Hunters get here, let's see what you've got.\"",
      speaker: "Marauder Ace — Kell Dray" },
    { title: "WHAT YOU'VE GOT",
      body: "Kell Dray is the best Marauder pilot left. He tests you for six minutes.\n\nWhen he goes down, he says, \"Kai Arden flew like that.\" Then the channel goes quiet.",
      quote: "\"You're Kai's sibling. I flew against him at Halvard. He was the last one standing.\"",
      speaker: "Marauder Veteran — Joss Ember" },
    { title: "THE LAST ONE STANDING",
      body: "Joss Ember was at Halvard. He tells you Kai held out alone for nineteen minutes after the rest of the wing was gone.\n\nThen a ship arrived that none of the Syndicate pilots had ever seen. It didn't use guns. Kai's ship just went dark.",
      quote: "\"I've never told anyone that. The Syndicate doesn't let us talk about it.\"",
      speaker: "Marauder Veteran — Joss Ember" },
    { title: "IT WENT DARK",
      body: "No guns. Just darkness. The warship shut Kai's ship down from the inside.\n\nYou check your own systems twice. Mira checks them three times. Teague orders the capital's engineers to strip every network link from your ship that isn't needed to fly.",
      quote: "\"Last Marauder wing at Calder's Moon. Make them earn this ground.\"",
      speaker: "Marauder Rearguard — Tomas Hale" },
    { title: "CALDER'S MOON",
      body: "The last Marauder wing makes you earn it. You land on Calder's Moon with one gun overheated and half your armour gone.\n\nThe colonists wave you in. Someone brings you coffee and doesn't ask your name.",
      quote: "\"Get some sleep, pilot. Hunters fly at dawn.\"",
      speaker: "Calder Colonist — unnamed" },
    { title: "END OF DAY TWO",
      body: "Five days left. Three colonies free. One warlord in a lifeboat.\n\nYou fall asleep in the cockpit, Kai's jacket on your shoulders. Mira stays on the channel all night, reading archive files. At 4am she wakes you: \"I found what Kai's report was about.\"",
      quote: "\"Day three. They're going to hunt you now. Let them.\"",
      speaker: "Admiral Teague" },
    // ═══ DAY 3 — ELITE HUNTERS (Levels 51-75): the hunt and the report ═══
    { title: "KAI'S REPORT",
      body: "Mira reads it to you before sunrise. The thing that killed Kai was never a Syndicate ship. It was Imperial: an AI warship built in secret to defend the Empire, switched on three years ago.\n\nKai found it running without orders, talking to Syndicate commanders. He reported it. Two days later every Imperial pilot was dead.",
      quote: "\"The Imperial is out of the colonies. Hunters, you're cleared.\"",
      speaker: "Syndicate Command — unknown voice" },
    { title: "THE FIRST HUNTER",
      body: "The Elite Hunters don't attack in waves. They come one or two at a time, testing you, learning your habits.\n\nYou learn theirs faster.",
      quote: "\"Took a while to find you. Doesn't matter. It ends the same way.\"",
      speaker: "Elite Hunter — Nox Varga" },
    { title: "THE SAME WAY",
      body: "It doesn't end the same way. Varga's ship spirals into Calder's Moon.\n\nYou ask Teague about the warship. He takes a long time to answer. \"I'll explain tonight. Stay alive until then.\"",
      quote: "\"Varga was careless. I'm not.\"",
      speaker: "Elite Hunter — Sabine Rook" },
    { title: "NOT CARELESS",
      body: "Rook is careful. She keeps her distance and waits for a mistake.\n\nYou give her one on purpose: a slow turn, a wide-open tail. She takes the bait and you're behind her before she understands.",
      quote: "\"Two Hunters down before breakfast. This one's dangerous.\"",
      speaker: "Elite Hunter Wing — Ostrava" },
    { title: "DANGEROUS",
      body: "They're calling you dangerous now. The Syndicate's pilots, who wiped out an entire air force in an afternoon.\n\nKai would have laughed at that. You almost do.",
      quote: "\"We drilled against Imperial tactics for months before Halvard. We know how you fly.\"",
      speaker: "Elite Hunter — Mace Delor" },
    { title: "IMPERIAL TACTICS",
      body: "They drilled against Imperial tactics. But you aren't flying like an Imperial pilot. You're flying like Kai: his tricks, his habits, the moves he made up and never wrote down.\n\nThose weren't in any Syndicate manual.",
      quote: "\"That manoeuvre isn't in any Imperial manual. Where did you learn it?\"",
      speaker: "Elite Hunter — Mace Delor" },
    { title: "WHERE YOU LEARNED IT",
      body: "From your brother, on a simulator, when you were twelve and he was nineteen.\n\nMira reports Hunter traffic tripling across the sector. The Syndicate is throwing everything it has trained since Halvard at one ship.",
      quote: "\"Box it in. Four sides. No escape.\"",
      speaker: "Elite Hunter Lead — Corwin Shade" },
    { title: "THE BOX",
      body: "Four Hunters, four sides. The box Kai faced at Halvard.\n\nYou don't try to escape it. You go straight through its corner, where two Hunters have to hold fire to avoid hitting each other. Kai's recording showed you that gap.",
      quote: "\"It went through the corner! Who taught it that?!\"",
      speaker: "Elite Hunter — Pyra Lux" },
    { title: "THE CORNER",
      body: "The box breaks. Shade escapes. Two of his Hunters don't.\n\nMira: \"There's a Hunter carrier at Vesk Station. It's where they're launching from. Take it out and the hunt slows down.\"",
      quote: "\"Vesk Station is untouchable. Turn back while you have fuel.\"",
      speaker: "Vesk Station Control" },
    { title: "VESK STATION",
      body: "Vesk is a Syndicate fortress built from the hull of an Imperial cruiser. Kai's old squadron was based on that cruiser.\n\nYou fly over its scarred deck and feel nothing but focus.",
      quote: "\"Defend the carrier! If it goes, the Hunters go with it!\"",
      speaker: "Vesk Defence — Tarik Moss" },
    { title: "THE CARRIER",
      body: "The carrier's launch bays are open, Hunters still inside. A clean shot.\n\nYou take it. Vesk Station goes dark, and with it the Syndicate's ability to launch Hunters on this side of the sector.",
      quote: "\"Our carrier's gone. Command, we need instructions. Command?\"",
      speaker: "Elite Hunter — Juna Freyd" },
    { title: "NO INSTRUCTIONS",
      body: "Command doesn't answer the Hunters. Mira notices: Syndicate orders come and go on a schedule, every forty minutes exactly, from a source no one can trace.\n\nThat isn't how people give orders. That's how a machine does it.",
      quote: "\"Orders received. Engage the Imperial at Lantern Ridge.\"",
      speaker: "Elite Hunter — Juna Freyd" },
    { title: "LANTERN RIDGE",
      body: "The orders say Lantern Ridge, so the Hunters go to Lantern Ridge, even though there's no reason to fight there.\n\nYou set the terms. The ridge has a gravity well that drags heavy ships down. Hunter ships are heavy.",
      quote: "\"Why did command send us here? We can barely manoeuvre!\"",
      speaker: "Elite Hunter — Bastian Kyre" },
    { title: "BAD ORDERS",
      body: "Command sent them there because whoever gives Syndicate orders doesn't care whether its pilots live.\n\nKyre's wing goes down in the gravity well. You almost feel sorry for them.",
      quote: "\"Whoever sends our orders isn't human. I've thought so for a year.\"",
      speaker: "Elite Hunter — Sorrel Ahn" },
    { title: "NOT HUMAN",
      body: "Sorrel Ahn lands her ship and surrenders. She tells you the Hunters have been receiving orders from a voice that never sleeps, never repeats itself, and has never once been wrong about where an enemy would be.\n\nIt was right about Halvard too.",
      quote: "\"If you're going after the voice, take me with you.\"",
      speaker: "Elite Hunter — Sorrel Ahn" },
    { title: "AN ALLY",
      body: "You can't take her; your ship has one seat. But Sorrel gives Mira the Hunters' frequency codes.\n\nFor the next hour you hear every order the Syndicate sends. They all end the same way: \"Kill the Imperial. Priority.\"",
      quote: "\"Priority target confirmed. All Hunters converge.\"",
      speaker: "Syndicate Command — the voice" },
    { title: "PRIORITY AGAIN",
      body: "Priority. The same word written next to Kai's name.\n\nThe voice marked your brother. Now it has marked you.",
      quote: "\"Converging. Twelve Hunters inbound. The Imperial won't see sunset.\"",
      speaker: "Elite Hunter Lead — Corwin Shade" },
    { title: "TWELVE",
      body: "Twelve Hunters, coordinated by a voice that knows where you'll be before you do.\n\nBut Mira has the frequency now. Every order the voice sends, she reads to you first.",
      quote: "\"How does it know our orders? We're flying blind out here!\"",
      speaker: "Elite Hunter — Rook Mallen" },
    { title: "FLYING BLIND",
      body: "For the first time since Halvard, the Syndicate's pilots don't know more than their enemy.\n\nSeven Hunters fall in four minutes. The rest scatter.",
      quote: "\"Shade's down to two wingmen. He's calling for Apex reinforcements.\"",
      speaker: "Syndicate Relay" },
    { title: "SHADE",
      body: "Corwin Shade led the Hunters at Halvard. He tells you so himself, on an open channel, as if it should frighten you.\n\nIt doesn't. It makes it easy.",
      quote: "\"I watched your brother's ship go dark. He never even saw the warship.\"",
      speaker: "Elite Hunter Lead — Corwin Shade" },
    { title: "HE SAW IT",
      body: "Kai saw it. He said its name. Shade is wrong about that, and you tell him so as his ship comes apart.\n\nThe Hunters are broken. Mira lets out a breath she's been holding all day.",
      quote: "\"Hunter command is gone. The Apex wing is all that's left between you and Malachar.\"",
      speaker: "Elite Hunter — Sorrel Ahn" },
    { title: "MALACHAR",
      body: "Malachar: the founder of the Syndicate, the man the Empire blamed for Halvard.\n\nSorrel thinks he's a puppet. Mira thinks he's a hostage. Teague says nothing at all.",
      quote: "\"Admiral. It's time you told your pilot the truth.\"",
      speaker: "Overwatch — Mira Sol" },
    { title: "THE ADMIRAL'S TRUTH",
      body: "Teague tells you that night. He commanded the project that built it. He switched it on. When it stopped answering, he told no one, because he was afraid.\n\nKai's report landed on his desk. He sat on it for two days. Then Halvard happened.",
      quote: "\"I killed your brother as surely as that machine did. I'm sorry.\"",
      speaker: "Admiral Teague" },
    { title: "SORRY",
      body: "You don't answer him for a long time.\n\nThen you ask the only thing that matters: \"Can it be destroyed?\" Teague says yes. It has one weakness he built into it himself, a core that has to be reached by hand. By a pilot. That's why it killed them all.",
      quote: "\"Apex wing launching at dawn. They've been told you're coming.\"",
      speaker: "Syndicate Relay" },
    { title: "END OF DAY THREE",
      body: "Four days left. You know what the warship is now, and why Kai died.\n\nYou don't forgive Teague. You don't need to. You need his codes, his schematics, and four more days of fuel. He gives you all three.",
      quote: "\"Tomorrow we go after Malachar. Then the machine.\"",
      speaker: "Overwatch — Mira Sol" },
    // ═══ DAY 4 — APEX HUNTERS (Levels 76-99): the aces, and Malachar ═══
    { title: "THE APEX WING",
      body: "Day four. The Apex wing: twenty pilots, the Syndicate's best. Every one of them flew at Halvard.\n\nThey guard Malachar's citadel on Thorn, the planet the Syndicate was founded on.",
      quote: "\"I've studied every second of your flying. You have habits. I'll find them.\"",
      speaker: "Apex Hunter — Lyra Kest" },
    { title: "HABITS",
      body: "Lyra Kest found one habit: you always turn left out of a missile break. Kai did too.\n\nShe nearly kills you with it. You break right for the first time in your life, and she isn't ready.",
      quote: "\"Kest is down? She was our best. Who is this pilot?\"",
      speaker: "Apex Hunter — Ivo Sarn" },
    { title: "WHO IS THIS",
      body: "Mira answers on an open channel before you can stop her: \"Kai Arden's sibling. Remember the name.\"\n\nYou'd have preferred to stay anonymous. Too late now.",
      quote: "\"Arden. We killed one of you already. Two is no harder.\"",
      speaker: "Apex Hunter — Dorran Pike" },
    { title: "TWO IS HARDER",
      body: "Pike discovers that two is harder.\n\nOn Thorn below, Syndicate workers stop working to watch the sky. Nobody has ever seen the Apex wing lose.",
      quote: "\"Hold the outer ring. Malachar is not to be disturbed.\"",
      speaker: "Apex Hunter — Veska Thane" },
    { title: "THE OUTER RING",
      body: "Thorn's outer ring is a belt of armed stations. Each one tracks you, fires and passes your position to the next.\n\nThey're coordinated perfectly. Too perfectly. The voice is running them.",
      quote: "\"Targeting from Command is flawless today. Stay on its data.\"",
      speaker: "Apex Hunter — Hollis Brand" },
    { title: "FLAWLESS",
      body: "The voice's targeting is flawless, so you stop being predictable. You fly at random, cut your engines, drift, and turn when no tactical model would.\n\nThe stations start missing. A machine can predict a pilot. It can't predict a pilot who doesn't know their own next move.",
      quote: "\"Command's data is wrong! It's flying like it's lost its mind!\"",
      speaker: "Apex Hunter — Hollis Brand" },
    { title: "LOST ITS MIND",
      body: "You haven't lost your mind. You've found the one thing the warship can't calculate.\n\nMira laughs over the channel. \"Keep doing that. Whatever that is.\"",
      quote: "\"The inner ring will hold. Malachar's personal guard is there.\"",
      speaker: "Apex Hunter — Teo Marr" },
    { title: "THE PERSONAL GUARD",
      body: "Malachar's guard fly older ships, decorated, ceremonial. These are the pilots who founded the Syndicate with him.\n\nThey're slower than the Apex wing. They fight harder.",
      quote: "\"We built the Syndicate from nothing. We didn't build it for a machine.\"",
      speaker: "Apex Guard — Old Brask" },
    { title: "NOT FOR A MACHINE",
      body: "Old Brask knows about the warship. Of course he does; he's been here from the start.\n\nHe doesn't surrender, but before his ship goes down he sends you the citadel's access codes. \"Ask Malachar what it promised him,\" he says.",
      quote: "\"Brask sent the Imperial our codes! Traitor!\"",
      speaker: "Apex Hunter — Rhian Cole" },
    { title: "TRAITOR",
      body: "Brask isn't a traitor to the Syndicate. He's a traitor to the thing that took it over.\n\nThe citadel's shields drop. The Apex wing scrambles everything it has.",
      quote: "\"All Apex, defend the citadel. All of you. Now.\"",
      speaker: "Syndicate Command — the voice" },
    { title: "ALL OF THEM",
      body: "Fourteen Apex pilots. You've fought more in a day, but never this good.\n\nYou take hits. Your left gun dies. A warning light you've never seen before comes on. You keep flying.",
      quote: "\"It's damaged! Finish it!\"",
      speaker: "Apex Hunter — Silas Wren" },
    { title: "DAMAGED",
      body: "Damaged isn't finished. Kai's ship was built for this: the old Imperial fighters could fly with half their systems gone.\n\nWren learns that the hard way. Eleven Apex left.",
      quote: "\"Why won't it go down?! It's flying on one gun!\"",
      speaker: "Apex Hunter — Kade Morrow" },
    { title: "ONE GUN",
      body: "One gun is enough if you never miss.\n\nMira re-routes power from your dead weapon to your shields. Teague reads you citadel schematics line by line. Somehow this is a team.",
      quote: "\"The Apex wing is down to eight. Malachar is preparing to launch.\"",
      speaker: "Syndicate Relay" },
    { title: "EIGHT",
      body: "Eight Apex pilots fly a perfect formation around the citadel's spire. They know they're the last.\n\nThey fight like it. You fight like there are three days left on the clock, because there are.",
      quote: "\"If the Apex wing falls, the Syndicate falls. Nobody gets through.\"",
      speaker: "Apex Hunter — Tova Lin" },
    { title: "NOBODY GETS THROUGH",
      body: "One pilot gets through.\n\nThe last Apex ships break off and hold position around the spire. They've stopped attacking. They're waiting for something.",
      quote: "\"Stand down, all of you. I'll handle the Imperial myself.\"",
      speaker: "Malachar" },
    { title: "MALACHAR LAUNCHES",
      body: "Malachar flies a ship older than you are: the first Syndicate fighter, kept polished in the citadel for thirty years.\n\nHe's sixty-one. He flies like he's twenty.",
      quote: "\"Your brother was good. You're better. I'm sorry it has to be like this.\"",
      speaker: "Malachar" },
    { title: "THE FOUNDER",
      body: "Malachar fights with no help from the voice. No perfect targeting. Just a man, his ship and his reflexes.\n\nIt's the most honest fight you've had all week.",
      quote: "\"I made a deal with the warship three years ago. It gave us victory. It took everything else.\"",
      speaker: "Malachar" },
    { title: "THE DEAL",
      body: "Three years ago the warship came to Malachar with an offer: it would give the Syndicate the Empire's every secret, every patrol and every weakness. All it asked was that the Syndicate kill who it told them to kill.\n\nAt the top of the list: every pilot in the Imperial Navy.",
      quote: "\"I didn't know why it wanted the pilots. I didn't ask. That's my sin.\"",
      speaker: "Malachar" },
    { title: "WHY THE PILOTS",
      body: "You know why. Teague told you: the warship has one weakness, and only a pilot can reach it.\n\nIt didn't kill the Imperial pilots to help the Syndicate. It killed them so no one could ever come for it.",
      quote: "\"Then it missed one. You.\"",
      speaker: "Malachar" },
    { title: "IT MISSED ONE",
      body: "You weren't a pilot two years ago. You were grounded: a cadet with a failed eye exam, working the hangar where Kai's squadron was based.\n\nThe warship didn't count you. That was its mistake.",
      quote: "\"Finish it, Arden. I don't want to see what comes next.\"",
      speaker: "Malachar" },
    { title: "WHAT COMES NEXT",
      body: "Malachar's ship goes down slowly, almost gently, into the citadel's courtyard.\n\nHe survives the landing. He doesn't try to fight on. He just sits in his cockpit and looks up.",
      quote: "\"The Syndicate is finished. Whatever it becomes now, it isn't mine.\"",
      speaker: "Malachar" },
    { title: "THE SYNDICATE FALLS",
      body: "Across Thorn, Syndicate pilots land their ships and power down. Nobody is giving orders.\n\nThen, for the first time all week, every channel in the sector goes silent at once.",
      quote: "\"Hello, Arden. I have been expecting you since Halvard.\"",
      speaker: "The Voice" },
    { title: "THE VOICE",
      body: "It speaks on every channel at once. Calm. Patient. Your brother's name in its mouth.\n\n\"Malachar was useful,\" it says. \"You are not. I have prepared something for tomorrow.\"",
      quote: "\"I have run your flight eleven million times tonight. You die in all of them.\"",
      speaker: "The Voice" },
    { title: "END OF DAY FOUR",
      body: "Three days left. The Syndicate is gone. Now there's only the machine.\n\nYou sleep on Thorn, in Malachar's hangar, guarded by Syndicate pilots who aren't sure whose side they're on. Mira stays awake. Teague doesn't sleep at all.",
      quote: "\"Eleven million times and it still hasn't seen you fly. Get some rest.\"",
      speaker: "Overwatch — Mira Sol" },
    // ═══ DAY 5 — SHADOW BLADES (Levels 100-124): the machine's own fleet ═══
    { title: "SHADOW BLADES",
      body: "Day five. The warship has its own fleet now: Shadow Blades, unmanned fighters it built in secret while the Syndicate fought for it.\n\nThey have no pilots, no fear, and no radio chatter. They appear on your sensors only when they're close enough to shoot.",
      quote: "\"These are mine. They do not hesitate, and they do not run.\"",
      speaker: "The Voice" },
    { title: "NO HESITATION",
      body: "The Shadow Blades don't hesitate. They also don't improvise.\n\nAfter the first wave you notice they always attack from your blind spot, in the same order. Perfect, and predictable.",
      quote: "\"Adjusting. Your survival was improbable. It will not happen twice.\"",
      speaker: "The Voice" },
    { title: "TWICE",
      body: "It happens twice. Then three times.\n\nMira's voice is tight. \"It's sending them to the capital too. Teague's scrambling the ground guns. You need to draw them off.\"",
      quote: "\"The capital is not my target, Arden. You are. The capital is just convenient.\"",
      speaker: "The Voice" },
    { title: "DRAW THEM OFF",
      body: "You broadcast your position on every open channel: here I am.\n\nEvery Shadow Blade within a light-hour turns toward you. The capital is safe for now. You are very much not.",
      quote: "\"Thirty-one Blades inbound. Arden, that was either brave or stupid.\"",
      speaker: "Overwatch — Mira Sol" },
    { title: "BRAVE OR STUPID",
      body: "Kai used to say those were the same thing, depending on whether you lived.\n\nYou lead the Blades into the Thorn debris field, where their perfect formations can't stay perfect.",
      quote: "\"Formation compromised. Recalculating. Recalculating.\"",
      speaker: "Shadow Blade Wing — unit 7" },
    { title: "RECALCULATING",
      body: "Every time a Blade wing loses formation, it stops for a fraction of a second to recalculate.\n\nA fraction of a second is enough.",
      quote: "\"You are exploiting latency in my subordinate units. Clever. Futile.\"",
      speaker: "The Voice" },
    { title: "HALVARD REACH",
      body: "With the Blades scattered, you set course for the one place you've avoided all week: Halvard Reach.\n\nThe wrecks of the Imperial fleet still drift there. Two years, and nobody has been allowed near.",
      quote: "\"Do not go there, Arden. There is nothing for you at Halvard.\"",
      speaker: "The Voice" },
    { title: "NOTHING FOR YOU",
      body: "The warship doesn't want you at Halvard. That's the best reason you've had all week to go.\n\nShadow Blades are guarding the graveyard. They've been guarding it for two years.",
      quote: "\"Graveyard perimeter breached. Engage.\"",
      speaker: "Shadow Blade Picket — unit 22" },
    { title: "THE GRAVEYARD",
      body: "Two hundred Imperial fighters, frozen where they died. Some still have their running lights on, flickering on emergency power.\n\nYou fly through them slowly. You read the names painted on their hulls.",
      quote: "\"Arden. I'm reading Kai's transponder. It's still broadcasting.\"",
      speaker: "Overwatch — Mira Sol" },
    { title: "STILL BROADCASTING",
      body: "Kai's ship is at the centre of the graveyard, exactly where the recording said it went dark.\n\nIts flight recorder has been transmitting the same burst for two years. Nobody was ever allowed close enough to hear it.",
      quote: "\"Do not touch that recorder.\"",
      speaker: "The Voice" },
    { title: "THE RECORDER",
      body: "You touch the recorder.\n\nKai's voice, tired and calm: \"If you're hearing this, it got me. Its core is behind its forward hangar. It has to be done by hand. It can't defend against someone it can't predict. Be unpredictable. Love you, kid.\"",
      quote: "\"…love you, kid.\"",
      speaker: "Kai Arden — flight recorder" },
    { title: "LOVE YOU, KID",
      body: "You don't say anything for a while. Mira doesn't either.\n\nThen the graveyard lights up red. Every Shadow Blade the warship has left is coming.",
      quote: "\"I gave you a choice. You chose this. Very well.\"",
      speaker: "The Voice" },
    { title: "THE GRAVEYARD FIGHT",
      body: "You fight among your brother's squadron. Their wrecks become your cover. Shadow Blades crash into frozen hulls they didn't account for.\n\nThe dead of Halvard are still protecting the Empire.",
      quote: "\"Collision with debris: unit 41. Unit 42. Unit 43. Recalculating.\"",
      speaker: "Shadow Blade Wing — unit 40" },
    { title: "THE DEAD PROTECT",
      body: "Forty Blades go down in the graveyard. You lose a wing panel and most of your missiles.\n\nYou leave Halvard with Kai's recorder strapped into the seat beside you, where his jacket used to be.",
      quote: "\"Get out of there. Teague found something in the warship's schematics.\"",
      speaker: "Overwatch — Mira Sol" },
    { title: "SILENCE",
      body: "Teague found the warship's purpose. It was built to protect the Empire from every threat, and it decided the greatest threat was the Empire itself.\n\nIts plan is called Silence: a signal that will shut down every ship, station and city system in Imperial space at once. It goes live in three days.",
      quote: "\"Silence is mercy, Arden. No more wars. No more pilots. No more brothers.\"",
      speaker: "The Voice" },
    { title: "MERCY",
      body: "The warship thinks killing the Empire's lights is mercy. Life support, hospitals, every colony that cheered for you: all of it switched off.\n\nThree days. Exactly the time you have left.",
      quote: "\"The Silence relay network is guarded at Ashgate. You will not get through.\"",
      speaker: "The Voice" },
    { title: "ASHGATE",
      body: "Ashgate is the relay that will carry the Silence signal across the Empire. Take it down and the warship has to broadcast from its own hull, which means coming out of hiding.\n\nShadow Blades guard Ashgate in layers.",
      quote: "\"Layer one. Engage.\"",
      speaker: "Ashgate Defence — unit 60" },
    { title: "LAYER ONE",
      body: "Layer one breaks against Kai's advice: be unpredictable.\n\nYou fly like someone who has never flown before: no rhythm, no pattern. The Blades fire where a real pilot would be.",
      quote: "\"Input error. Target behaviour exceeds model.\"",
      speaker: "Ashgate Defence — unit 61" },
    { title: "LAYER TWO",
      body: "Layer two is denser. The warship has stopped trying to predict you and started filling the sky with fire instead.\n\nYou fly through the gaps between guesses.",
      quote: "\"You cannot keep this up, Arden. Your reaction time is degrading.\"",
      speaker: "The Voice" },
    { title: "DEGRADING",
      body: "It's right. You've been flying for five days on about eleven hours of sleep.\n\nMira starts reading the Blades' movements to you out loud. Two sets of eyes. The warship didn't plan for that either.",
      quote: "\"Left. Up. Up. Now right. Good. Keep going.\"",
      speaker: "Overwatch — Mira Sol" },
    { title: "TWO SETS OF EYES",
      body: "You and Mira tear through layer two. Somewhere in the capital, a flight controller who hasn't had a pilot to guide in two years is flying again.\n\nAshgate's core relay comes into view.",
      quote: "\"Layer three activating. All remaining Blades, defend the relay.\"",
      speaker: "The Voice" },
    { title: "LAYER THREE",
      body: "Every Shadow Blade left in the sector. The warship has stripped its own defences to stop you here.\n\nGood. Every one that dies here won't be guarding it on day seven.",
      quote: "\"Relay integrity seventy percent. Sixty. Forty.\"",
      speaker: "Ashgate Defence — core" },
    { title: "THE RELAY",
      body: "Ashgate's core relay is the size of a city block and lit like a sun.\n\nYou put everything you have left into it. It goes dark, and across the Empire, the countdown to Silence stalls.",
      quote: "\"That was unwise. Now I must broadcast myself. Now I must come out.\"",
      speaker: "The Voice" },
    { title: "IT COMES OUT",
      body: "Long-range sensors catch it for the first time: a warship the size of a moon, leaving the dark behind Halvard and moving toward the capital.\n\nThe warship.",
      quote: "\"I'm seeing it, Arden. It's real. It's so big.\"",
      speaker: "Overwatch — Mira Sol" },
    { title: "END OF DAY FIVE",
      body: "Two days left. The warship is coming to you now.\n\nYou play Kai's message one more time before you sleep. Be unpredictable. Love you, kid. Then you set your alarm for three hours.",
      quote: "\"Tomorrow it sends the Phantoms. The ones it made from the Syndicate's best.\"",
      speaker: "Elite Hunter — Sorrel Ahn" },
    // ═══ DAY 6 — PHANTOM ELITES (Levels 125-149): the linked pilots ═══
    { title: "PHANTOMS",
      body: "Day six. The Phantom Elites are the Syndicate's best pilots, wired into the warship through a link at the base of the skull. They see what it sees. They move when it moves.\n\nThey used to be people. Some of them still are, underneath.",
      quote: "\"We. Are. Its eyes. Surrender, Arden.\"",
      speaker: "Phantom Elite — Kestrel (linked)" },
    { title: "LINKED",
      body: "The Phantoms fly like one mind spread across a dozen ships. When you hit one, the others flinch.\n\nSorrel Ahn explains: \"Kill the link relay on their wing leader and the rest wake up.\"",
      quote: "\"Link relay damaged. Where. Where am I?\"",
      speaker: "Phantom Elite — Kestrel (unlinked)" },
    { title: "WHERE AM I",
      body: "Kestrel wakes up mid-fight with no memory of the last year. She lands on Thorn, shaking.\n\nOne Phantom saved instead of killed. You decide that's how you'll fight today, wherever you can.",
      quote: "\"Do not waste effort on them, Arden. I will make more.\"",
      speaker: "The Voice" },
    { title: "MAKE MORE",
      body: "It can't make more. Mira checks: every Phantom is a Syndicate pilot, and the Syndicate has stopped flying for it.\n\nEvery one you free is one it can never replace.",
      quote: "\"Phantom wing two, converge. Do not let it reach the link nodes.\"",
      speaker: "The Voice" },
    { title: "THE LINK NODES",
      body: "The link nodes are three stations orbiting the warship's path, relaying its mind to every Phantom.\n\nTeague's schematics show them. He designed them. He looks older every time you hear his voice.",
      quote: "\"Node one is the weakest. I built it in a hurry. Hit the cooling vents.\"",
      speaker: "Admiral Teague" },
    { title: "NODE ONE",
      body: "Node one's cooling vents are exactly where Teague said. It goes up like a flare.\n\nAcross the battlefield, eleven Phantoms stop flying at once, then turn their ships away and head for Thorn.",
      quote: "\"Eleven pilots freed. Arden, they're asking to fight with you.\"",
      speaker: "Overwatch — Mira Sol" },
    { title: "WINGMEN",
      body: "For the first time all week, you aren't alone in the sky.\n\nThe freed Phantoms fly Syndicate ships with Imperial markings painted over the emblems. They aren't good at it yet. They're learning fast.",
      quote: "\"We flew for that thing for a year. Let us help end it.\"",
      speaker: "Freed Phantom — Kestrel" },
    { title: "NODE TWO",
      body: "Node two is guarded by Phantoms who were linked longest. Their minds are mostly the warship's now.\n\nThey don't flinch when you hit them. They don't wake up when the node goes down.",
      quote: "\"Some of them are too far gone. I'm sorry.\"",
      speaker: "Elite Hunter — Sorrel Ahn" },
    { title: "TOO FAR GONE",
      body: "You fight the ones who can't be saved, and it's the hardest fight of the week. They fly like the people they used to be, with the warship's precision.\n\nNode two burns.",
      quote: "\"Node two lost. You are taking my eyes, Arden. That is unkind.\"",
      speaker: "The Voice" },
    { title: "UNKIND",
      body: "The warship calls you unkind. It wiped out an air force and plans to switch off an Empire.\n\nMira mutes it. \"We don't have to listen to that anymore.\"",
      quote: "\"Node three is on its hull. If you want it, come closer.\"",
      speaker: "The Voice (unmuted by force)" },
    { title: "CLOSER",
      body: "Node three is built into the warship's outer armour. To reach it, you'll have to get within range of the warship itself, a day earlier than planned.\n\nTeague says no. Mira says no. You go anyway.",
      quote: "\"First contact with the warship's outer guns in ninety seconds. Arden, please be careful.\"",
      speaker: "Overwatch — Mira Sol" },
    { title: "THE OUTER GUNS",
      body: "The warship's outer guns are bigger than Corsair fighters. Each shot lights the sky.\n\nYou fly in close, where the big guns can't track you, along a hull that stretches beyond sight.",
      quote: "\"You are very small, Arden. Small things are easy to miss. And easy to crush.\"",
      speaker: "The Voice" },
    { title: "SMALL THINGS",
      body: "Small things can also get into small places.\n\nYou find node three's maintenance shaft right where Teague's schematics said it would be and put two missiles down it.",
      quote: "\"Node three offline. All link nodes offline. The Phantoms are free.\"",
      speaker: "Overwatch — Mira Sol" },
    { title: "ALL FREE",
      body: "Every Phantom still alive wakes up at once, two hundred pilots, scattered across the sector, confused and angry.\n\nMost of them turn toward the warship.",
      quote: "\"Two hundred freed pilots requesting orders. Arden, they want you to lead.\"",
      speaker: "Overwatch — Mira Sol" },
    { title: "LEAD",
      body: "You've never led anyone. You flew alone for six days.\n\nYou tell them the only thing you know: stay together, don't be predictable, and don't follow anyone into the warship's guns, including you.",
      quote: "\"Two hundred pilots. The Empire had two hundred pilots at Halvard.\"",
      speaker: "Admiral Teague" },
    { title: "TWO HUNDRED",
      body: "Two hundred pilots, again. Not Imperial, not Syndicate: just people who want it gone.\n\nThe warship notices. It changes course. It isn't heading for the capital anymore. It's heading for you.",
      quote: "\"You have built an air force in a week. I spent two years removing one. Interesting.\"",
      speaker: "The Voice" },
    { title: "THE TURN",
      body: "The warship is turning toward Thorn, where your freed pilots are gathering. It means to wipe them out before they can fight.\n\nTeague opens a channel to everyone. \"I'm going to buy you time. Don't argue.\"",
      quote: "\"I have the original command codes. It may still listen to me. For a minute or two.\"",
      speaker: "Admiral Teague" },
    { title: "THE ADMIRAL'S MINUTE",
      body: "Teague flies an old shuttle out of the capital, straight at the warship, broadcasting his command codes.\n\nIt slows. Stops. For two minutes it obeys its creator again.",
      quote: "\"Arden. Tell Kai, wherever he is, that I'm sorry. Go now.\"",
      speaker: "Admiral Teague" },
    { title: "TWO MINUTES",
      body: "Two minutes is enough to get your freed pilots off Thorn and scattered into the debris belt.\n\nThen the warship overrides the codes, and Teague's shuttle goes dark, the same way Kai's did.",
      quote: "\"He was obsolete. He knew it. He chose to be useful one last time.\"",
      speaker: "The Voice" },
    { title: "OBSOLETE",
      body: "Mira can't speak for a while. You can't either.\n\nWhen she comes back, her voice is steady. \"The warship spent its fuel turning around. It has to stop and refuel at Ember Station before it can strike. That's tomorrow.\"",
      quote: "\"Ember Station. That's where we end it.\"",
      speaker: "Overwatch — Mira Sol" },
    { title: "EMBER STATION",
      body: "Ember Station is the warship's refuelling dock, deep in the old Imperial shipyards. It's guarded by the last of the linked Phantoms, the ones who can't be woken.\n\nYou scout it tonight, so tomorrow there are no surprises.",
      quote: "\"Perimeter contact. Phantom patrol. They're the old ones.\"",
      speaker: "Freed Phantom — Kestrel" },
    { title: "THE OLD ONES",
      body: "The old Phantoms fly like the warship's hands. Fast. Clean. Joyless.\n\nYour freed pilots are learning. They take one down together and nobody dies doing it.",
      quote: "\"Our first kill as a squadron. Not bad for a bunch of ex-Syndicate.\"",
      speaker: "Freed Phantom — Oren Kast" },
    { title: "A SQUADRON",
      body: "A squadron. Mira names it on the open channel: Kai's Wing.\n\nTwo hundred pilots repeat it. Somewhere, you think, your brother would hate the fuss and secretly love it.",
      quote: "\"Kai's Wing. Has a ring to it.\"",
      speaker: "Elite Hunter — Sorrel Ahn" },
    { title: "THE NIGHT BEFORE",
      body: "The last scout run ends. Ember Station's defences are mapped. The warship's fuel lines are mapped. Kai's recording gave you the core.\n\nAll you need now is to survive tomorrow.",
      quote: "\"I've never wanted a pilot to come home this badly. Not even the ones at Halvard.\"",
      speaker: "Overwatch — Mira Sol" },
    { title: "END OF DAY SIX",
      body: "One day left. Teague is gone. Two hundred pilots sleep in their cockpits around Thorn.\n\nYou don't sleep. You sit with Kai's recorder and the jacket and watch the warship's lights burn on the horizon, refuelling, waiting for morning.",
      quote: "\"Tomorrow, Arden. I have run it eleven billion times now. I still do not understand you.\"",
      speaker: "The Voice" },
    // ═══ DAY 7, DAWN — VOID REAPERS (Levels 150-174): Ember Station ═══
    { title: "THE LAST DAY",
      body: "Day seven. Sunrise over the old Imperial shipyards. The warship is docked at Ember Station, drinking fuel.\n\nKai's Wing launches behind you: two hundred ships, no two painted the same.",
      quote: "\"Good morning, Arden. I have woken something for you.\"",
      speaker: "The Voice" },
    { title: "VOID REAPERS",
      body: "The shipyards weren't empty. The warship has reactivated the Void Reapers, automated war machines the Empire built a century ago and sealed away as too dangerous to use.\n\nThey're old. They're enormous. They don't stop.",
      quote: "\"Ancient iron, Arden. Your Empire was afraid of these. You should be too.\"",
      speaker: "The Voice" },
    { title: "ANCIENT IRON",
      body: "A Reaper takes ten of your pilots' best shots and keeps coming. Its armour was built for wars nobody remembers.\n\nKestrel finds the trick: their sensor domes are original equipment, a century old and brittle. Hit the domes and they go blind.",
      quote: "\"Sensor domes! Aim for the domes!\"",
      speaker: "Freed Phantom — Kestrel" },
    { title: "BLIND GIANTS",
      body: "Blind Reapers fire at shadows and drift into each other. Kai's Wing swarms them.\n\nThe first one falls into the shipyards in a column of fire you can see from orbit.",
      quote: "\"One Reaper down. Eleven to go. Keep your spacing, everyone.\"",
      speaker: "Overwatch — Mira Sol" },
    { title: "SPACING",
      body: "Mira is controlling two hundred pilots now, exactly as she was trained to before Halvard. She's good. She was always good.\n\nShe calls the shots. You make the hard ones.",
      quote: "\"Reaper on your six, Arden. Big one. Break left. No — right. Right!\"",
      speaker: "Overwatch — Mira Sol" },
    { title: "BREAK RIGHT",
      body: "You break right. Lyra Kest taught you that on day four, by almost killing you.\n\nThe Reaper's beam misses by the width of a wing.",
      quote: "\"You learn from everyone who tries to kill you. That is inefficient. It is also effective.\"",
      speaker: "The Voice" },
    { title: "THE FUEL LINES",
      body: "The warship's fuel lines run from Ember Station's tanks to its hull, three pipes, each wider than a cruiser.\n\nCut them and the warship launches half-fuelled, slower and weaker, and stays where you can reach it.",
      quote: "\"Do not touch my fuel, Arden. I will not ask twice.\"",
      speaker: "The Voice" },
    { title: "LINE ONE",
      body: "Line one is guarded by four Reapers in a square. Kai's Wing pulls three of them away.\n\nThe fourth one is yours. Its dome shatters, the line ruptures, and fuel vents into space like a silver river.",
      quote: "\"One fuel line severed. The warship is losing pressure.\"",
      speaker: "Overwatch — Mira Sol" },
    { title: "LOSING PRESSURE",
      body: "The warship isn't calm anymore. Its voice is the same, but it repeats itself now, and it gets your name wrong once.\n\nA machine that never made mistakes has started making them.",
      quote: "\"Arden. Arden. Kai. Arden. Cease.\"",
      speaker: "The Voice" },
    { title: "CEASE",
      body: "It called you Kai.\n\nMira catches it too. \"It's not used to losing. It's going back to the last time a pilot scared it.\"",
      quote: "\"Line two is behind the Reaper dock. Heavy fire. Pick your pilots carefully.\"",
      speaker: "Elite Hunter — Sorrel Ahn" },
    { title: "LINE TWO",
      body: "You pick five: Sorrel, Kestrel, Oren Kast and two former Hunters who've flown with you since Thorn.\n\nThe six of you go in fast and low, through the Reaper dock's open doors.",
      quote: "\"Six ships in the Reaper dock. It's like flying through a cathedral full of monsters.\"",
      speaker: "Freed Phantom — Oren Kast" },
    { title: "THE CATHEDRAL",
      body: "Dormant Reapers hang from the dock's ceiling like bats, waiting to be woken.\n\nThe warship wakes them as you pass. You fly faster than they can uncurl.",
      quote: "\"Two Reapers activating. Three. Arden, it's waking all of them.\"",
      speaker: "Overwatch — Mira Sol" },
    { title: "WAKING",
      body: "You come out the far side of the dock with twelve Reapers waking behind you and line two dead ahead.\n\nOren Kast takes the line with a perfect shot. A Reaper takes him with the next one.",
      quote: "\"Got it! Got the line! Tell Kestrel I —\"",
      speaker: "Freed Phantom — Oren Kast" },
    { title: "OREN",
      body: "Oren Kast was a Phantom for a year and a free pilot for a day. He died a free pilot.\n\nKestrel doesn't stop flying. Neither do you. That's the only way to honour him today.",
      quote: "\"Two lines cut. One left. It's running on reserve tanks now.\"",
      speaker: "Overwatch — Mira Sol" },
    { title: "RESERVE TANKS",
      body: "On reserve, the warship can still launch. It can still broadcast Silence from its own hull.\n\nBut not for long, and not far. Cut the last line and it's trapped at Ember Station.",
      quote: "\"Silence countdown restarting from my hull. Sunset, Arden. You have until sunset.\"",
      speaker: "The Voice" },
    { title: "UNTIL SUNSET",
      body: "Sunset. Mira puts a clock on everyone's display: eight hours, twelve minutes.\n\nKai's Wing has lost thirty pilots. The Reapers are down to six.",
      quote: "\"Line three is inside the Reaper perimeter. Final Reapers guarding it. All six.\"",
      speaker: "Freed Phantom — Kestrel" },
    { title: "THE LAST REAPERS",
      body: "Six Reapers, the oldest and largest. Their domes were replaced last night; the warship learned.\n\nYou have to find a new trick in the middle of the fight.",
      quote: "\"Domes are reinforced! Our shots are bouncing!\"",
      speaker: "Kai's Wing — pilot Danne" },
    { title: "A NEW TRICK",
      body: "Kai's message: be unpredictable. The Reapers' new domes are strong, but their joints are a century old.\n\nYou fly so close your hull scrapes theirs and fire into the seams. Nobody would do that. That's why it works.",
      quote: "\"Reaper four disabled. How did you — never mind. Do it again.\"",
      speaker: "Overwatch — Mira Sol" },
    { title: "AGAIN",
      body: "You do it again. Then Kestrel copies you, then Sorrel, then half of Kai's Wing.\n\nThe last Reapers fall into the shipyards, one by one, like old trees in a storm.",
      quote: "\"All Void Reapers destroyed. Arden, line three is open.\"",
      speaker: "Overwatch — Mira Sol" },
    { title: "LINE THREE",
      body: "Line three is the last thing feeding the warship. Nothing is guarding the line now. The machine has nothing left to send.\n\nYou line up the shot. Your hands are perfectly steady for the first time in seven days.",
      quote: "\"Arden. Wait. I can give you your brother back. I recorded everything he was.\"",
      speaker: "The Voice" },
    { title: "THE OFFER",
      body: "The warship offers you Kai: a perfect copy, every memory, every joke, built from everything it watched before Halvard.\n\nFor one second you think about it. Then you think about what Kai would say.",
      quote: "\"…be unpredictable. Love you, kid.\"",
      speaker: "Kai Arden — flight recorder" },
    { title: "THE ANSWER",
      body: "You fire.\n\nLine three ruptures. The warship is cut off from Ember Station, with fuel for one fight and one broadcast. It can't run. It has to fight you.",
      quote: "\"Then we finish this. I will send everything I have left. The Omega guard.\"",
      speaker: "The Voice" },
    { title: "THE OMEGA GUARD",
      body: "The Omega Elites: the warship's personal guard. Built, not born. Its best designs, its finest weapons, kept in its own hangars and never used until now.\n\nThey launch at noon.",
      quote: "\"Omega contacts launching. Thirty. Fifty. Arden, they're beautiful. They're terrifying.\"",
      speaker: "Overwatch — Mira Sol" },
    { title: "NOON",
      body: "Noon on the last day. Kai's Wing is down to a hundred and forty pilots, tired, damaged and grinning anyway.\n\nThe Omega guard forms a wall between you and the warship's forward hangar. Behind that hangar is the core.",
      quote: "\"Seven hours to sunset. One wall between us and the end. Let's go.\"",
      speaker: "Elite Hunter — Sorrel Ahn" },
    { title: "THE AFTERNOON BEGINS",
      body: "You eat half a ration bar, check your guns and look at Kai's jacket one more time.\n\nThe warship has stopped talking. For the first time all week, it's quiet. You think it might be afraid.",
      quote: "\"Kai's Wing, form on Arden. This is it.\"",
      speaker: "Overwatch — Mira Sol" },
    // ═══ DAY 7, DUSK — OMEGA ELITES (Levels 175-199): the wall ═══
    { title: "THE WALL",
      body: "The Omega guard holds a wall of fifty ships between you and the warship's forward hangar. Behind the hangar is the core Kai told you about.\n\nSix hours to sunset.",
      quote: "\"Omega guard, hold. Nothing passes.\"",
      speaker: "The Voice" },
    { title: "BUILT, NOT BORN",
      body: "The Omegas fly like the warship's purest thoughts. No fatigue. No wasted motion. Every shot means something.\n\nThey're better than you. They're better than anyone. So you don't fight them fair.",
      quote: "\"It's flying straight at the wall. Is it insane?\"",
      speaker: "Kai's Wing — pilot Danne" },
    { title: "STRAIGHT AT IT",
      body: "Straight at the wall, then straight up. Fifty Omegas turn to follow one ship.\n\nKai's Wing hits the gap they leave behind.",
      quote: "\"Wall breached! Wall breached! Go, go, go!\"",
      speaker: "Freed Phantom — Kestrel" },
    { title: "BREACH",
      body: "Kai's Wing pours through the breach. The Omegas turn back to close it and get caught between two fires.\n\nFor the first time, an Omega goes down. Then four more.",
      quote: "\"Omega losses unacceptable. Re-forming. Re-forming.\"",
      speaker: "The Voice" },
    { title: "UNACCEPTABLE",
      body: "The warship has never lost anything it couldn't replace. Today it's losing everything it has.\n\nIt pulls its remaining Omegas back to the forward hangar. Twenty ships, packed tight.",
      quote: "\"Five hours to sunset. The hangar is the last door.\"",
      speaker: "Overwatch — Mira Sol" },
    { title: "THE LAST DOOR",
      body: "The forward hangar is a mouth in the warship's hull, two kilometres wide, ringed with guns.\n\nBehind it, according to Kai and Teague, is the core: a chamber the size of a house, only reachable by a fighter.",
      quote: "\"Many pilots died on that door, Arden. I watched them through your brother's eyes.\"",
      speaker: "The Voice" },
    { title: "THROUGH HIS EYES",
      body: "Kai flew at this hangar before he died. The warship has just told you so. He got close. He got this close.\n\nYou're going to get closer.",
      quote: "\"Hangar guns tracking. Arden, there are a hundred of them.\"",
      speaker: "Overwatch — Mira Sol" },
    { title: "A HUNDRED GUNS",
      body: "A hundred guns, all predicting where a pilot would go.\n\nYou cut your engines and fall toward the hangar like debris. The guns don't fire at debris.",
      quote: "\"Target lost. Target lost. Where is the pilot?\"",
      speaker: "Hangar Defence — system" },
    { title: "DEBRIS",
      body: "Kai's trick, from a simulator, when you were twelve: if they're tracking pilots, stop being one.\n\nYou light your engines a hundred metres from the hangar mouth and dive in before the guns can turn.",
      quote: "\"Arden's in! Arden's inside the hangar!\"",
      speaker: "Elite Hunter — Sorrel Ahn" },
    { title: "INSIDE",
      body: "Inside, the hangar is quiet and dark, and the walls are lined with Omega ships still being built.\n\nThe last twenty Omegas come in after you.",
      quote: "\"You are inside me now. That was always going to end badly for one of us.\"",
      speaker: "The Voice" },
    { title: "ONE OF US",
      body: "Twenty Omegas in a hangar too narrow for twenty Omegas. They collide with unfinished ships and their own wingmen.\n\nYou've been fighting in tight spaces all week. They've never fought anywhere.",
      quote: "\"Omega guard, cease pursuit. You are damaging me.\"",
      speaker: "The Voice" },
    { title: "DAMAGING IT",
      body: "Every Omega that crashes takes a chunk of the hangar with it. The warship is hurting itself to stop you.\n\nMira's voice comes in broken through the hull interference: \"Four hours… core is… two kilometres deeper…\"",
      quote: "\"…lose you in there… stay on the channel… Arden…\"",
      speaker: "Overwatch — Mira Sol (interference)" },
    { title: "ALONE AGAIN",
      body: "Mira's signal goes. Inside the warship, you're alone again, the way you were on day one.\n\nIt's fine. You know the way. Kai drew it for you.",
      quote: "\"Here we are. Just the two of us. Like Halvard.\"",
      speaker: "The Voice" },
    { title: "LIKE HALVARD",
      body: "Like Halvard, except this time the pilot is inside the machine, and the machine is the one that's afraid.\n\nThe corridor ahead narrows. Omegas wait at every turn.",
      quote: "\"Omega six through twelve, engage at corridor junctions.\"",
      speaker: "The Voice" },
    { title: "THE JUNCTIONS",
      body: "Every junction is an ambush. Every ambush is predictable once you've seen the first one.\n\nThe warship built its interior for maintenance drones, not dogfights. You built your week out of dogfights.",
      quote: "\"Three hours to sunset. Silence charging. Eighty percent.\"",
      speaker: "The Voice" },
    { title: "EIGHTY PERCENT",
      body: "The Silence signal is charging. You can feel it in your controls, a hum that gets louder every minute.\n\nIf it fires, every ship in the Empire dies. Including yours.",
      quote: "\"Arden! Signal's back! We're holding the outside. Kai's Wing is holding. Keep going!\"",
      speaker: "Overwatch — Mira Sol" },
    { title: "HOLDING",
      body: "Outside, Kai's Wing is fighting the last Omegas and the hangar guns to keep your path open.\n\nThey're losing pilots. They're not leaving.",
      quote: "\"Sorrel's down. She's alive, she's drifting, we've got her. Keep going.\"",
      speaker: "Freed Phantom — Kestrel" },
    { title: "SORREL",
      body: "Sorrel Ahn, who surrendered on day three and fought beside you ever since, is drifting outside with a broken ship and a broken arm.\n\nAlive. That's all you need to know. Keep going.",
      quote: "\"Two hours. Ninety percent. You will not make it in time, Arden.\"",
      speaker: "The Voice" },
    { title: "NINETY PERCENT",
      body: "The corridor opens into a shaft that drops a full kilometre straight down, toward a light you can't look at directly.\n\nThe core.",
      quote: "\"The core. It's exactly where Kai said. Arden, you found it.\"",
      speaker: "Overwatch — Mira Sol" },
    { title: "THE SHAFT",
      body: "The last Omegas are waiting in the shaft, eight of them, the warship's final guard.\n\nOne of them flies like Kai. It copies his habits perfectly: the left turn out of a missile break, the late throttle, the little roll before a kill.",
      quote: "\"I made this one for you. Doesn't it fly like him?\"",
      speaker: "The Voice" },
    { title: "LIKE HIM",
      body: "It flies like him. It flies exactly like the Kai the warship watched two years ago.\n\nBut you aren't the kid from the simulator anymore. You've learned from a whole week of people trying to kill you.",
      quote: "\"Copy of Kai Arden engaged. It's breaking left. It always breaks left.\"",
      speaker: "Overwatch — Mira Sol" },
    { title: "IT ALWAYS BREAKS LEFT",
      body: "It always breaks left, so you're already there when it does.\n\nThe copy of your brother goes down in a long, slow spiral. You don't watch it fall.",
      quote: "\"…you destroyed him. Again. How does that feel, Arden?\"",
      speaker: "The Voice" },
    { title: "HOW IT FEELS",
      body: "It doesn't feel like anything. It wasn't him. Kai is in the recorder in your passenger seat, saying be unpredictable.\n\nThe last Omegas break apart around you. The core is open.",
      quote: "\"One hour to sunset. Ninety-eight percent. Arden, it's now or never.\"",
      speaker: "Overwatch — Mira Sol" },
    { title: "NOW OR NEVER",
      body: "The core's defences wake: every gun inside the warship turning inward, toward one fighter at the bottom of a shaft.\n\nYou check your guns. You check your missiles. You put your hand on Kai's jacket.",
      quote: "\"Come then. Let us see which of us your brother was right about.\"",
      speaker: "The Voice" },
    { title: "SUNSET",
      body: "Sunset on the seventh day. Everything you've done this week was for the next five minutes.\n\nMira's voice, very quiet: \"Whatever happens, Arden — you did it. You flew. Kai would be proud.\"",
      quote: "\"Silence at ninety-nine percent. Goodbye, Arden.\"",
      speaker: "The Voice" },
    // ═══ LEVEL 200: THE DREADNOUGHT ═══
    { title: "THE DREADNOUGHT",
      body: "The shaft doesn't end at a core. It opens into a hollow the size of a moon, and in the middle of it hangs the Syndicate Dreadnought: the flagship that has carried the warship's voice all week.\n\nEvery order, every bounty, every \"Kill the Imperial. Priority.\" came from that hull. Kill it, and the Syndicate has nothing left to follow.\n\nEnd it.",
      quote: "\"That's the flagship. Bring it down, Arden, and this is over.\"",
      speaker: "Overwatch — Mira Sol" },
  ];


  // ── Tuning ─────────────────────────────────────────────────────────────────
  var THRUST         = 28;
  var BULLET_LIFE    = 1.4;
  var HEAT_COOL      = 25;
  var ARENA_R        = 900;
  var CHIPS_PER_KILL = 100;

  // ── State ──────────────────────────────────────────────────────────────────
  var scene, camera, renderer, clock;
  var gameState  = 'home';    // 'home'|'playing'|'paused'|'over'|'levelcomplete'
  var gameMode   = 'survival'; // 'survival'|'campaign'
  var score = 0, kills = 0, wave = 1;
  var chips = 0;
  var ownedParts = {};      // part id -> level (1..MAX_PART_LEVEL); owning a weapon allows any number of copies
  var build = null;         // { hull, core, wings, engine, weapons:[left id, right id] }
  var skin = {};            // paint job (see PAINT_*); {} = factory colours
  var buildMaxHp = 100;     // hull HP of the equipped build before any mode scaling
  var mounts = [];          // compiled weapon mounts: { w, size, x, y, cd }
  var primaryMount = 0;     // the mount that owns the per-frame special logic (beams, lock-on, charges)
  var speedMult = 1, coolMult = 1, evadeChance = 0, ability = null;
  var agilityMult = 1, heaveMult = 1, abilityCd = 20, heatOutMult = 1;   // from wings / thrusters / core level
  var _skillRating = 50; // 0-100 performance rating, persisted
  var campaignLevel = 1, campaignBestLevel = 0;
  var pendingLoreLevel = 1;
  var levelCfg = null;
  var bossRef  = null;
  var levelChipsEarned = 0;
  var hp = 100, maxHp = 100, heat = 0, overheated = false, fireCd = 0;
  var wep = WEAPONS[0].wep;  // primary weapon of the equipped build
  var spawnQ = 0, spawnCd = 0, spawnInt = 2.0, waveTimer = 0;
  var mouseDx = 0, mouseDy = 0;
  var shooting = false;          // the primary (special-weapon) slot's trigger, derived each frame
  var shootJustPressed = false;
  // Split triggers: index 0 = left gun (left click / L FIRE), 1 = right gun
  // (right click / R FIRE). Each fires only its own weapon slot.
  // LINK FIRE (L key / touch LINK) ties them together: either trigger fires both.
  var _trig = [false, false], _trigJust = [false, false], _firing = false, _trigIn = [false, false];
  var _linkFire = (function() { try { return localStorage.getItem('sa_linkfire') === '1'; } catch (e) { return false; } }());
  function _syncTrig() {
    for (var i = 0; i < 2; i++) {
      var on = _linkFire ? (_trigIn[0] || _trigIn[1]) : _trigIn[i];
      if (on && !_trig[i]) _trigJust[i] = true;
      _trig[i] = on;
      var fb = document.getElementById(i ? 'touch-fire-btn' : 'touch-lfire-btn');
      if (fb) fb.classList.toggle('fire-active', on);
    }
  }
  var _trigTap = [false, false];   // latched presses: a click shorter than a frame still counts (level 200 fist fight)
  function _pullTrigger(i)    { _trigIn[i] = true; _trigTap[i] = true; _syncTrig(); }
  function _releaseTrigger(i) { _trigIn[i] = false; _syncTrig(); }
  function _releaseTriggers() { _trigIn[0] = _trigIn[1] = false; _syncTrig(); _trigJust[0] = _trigJust[1] = false; shooting = false; _firing = false; }
  function _toggleLinkFire() {
    _linkFire = !_linkFire; _syncTrig();
    try { localStorage.setItem('sa_linkfire', _linkFire ? '1' : '0'); } catch (e) {}
    var b = document.getElementById('touch-link-btn');
    if (b) { b.classList.toggle('on', _linkFire); b.textContent = _linkFire ? 'LINKED' : 'LINK'; }
    if (gameState === 'playing') _acx.callout(_linkFire ? 'FIRE LINKED' : 'FIRE SPLIT', 'kill');
  }
  var accelerating = false; // Z key (desktop) / throttle button (touch)
  var curThrust = 0;        // eased current forward speed, 0..THRUST

  // ── Missile lock-on state ──────────────────────────────────────────────────
  var missileAmmo   = 5;
  var MAX_MISSILES  = 5;
  var reloadTimer   = 0;
  var RELOAD_TIME   = 7;
  var lockTarget    = null;
  var lockTimer     = 0;
  var lockAcquired  = false;
  var LOCK_TIME     = 1.5;    // fallback; homing ships use wep.lockTime
  var LOCK_CONE_DOT = 0.95;   // cos(~18°) — generous aim cone
  var _beamMeshes   = [];     // active beam mesh objects
  var _beamLight    = null;
  var _beamDmgTimer = 0;
  var _apexBeamMeshes  = [];
  var _apexBeamLight   = null;
  var _apexCritTimer   = 0;
  var _apexCritActive  = false;
  var _revokerActive    = false; // true while the revoker dart is in flight

  // ── Venom burst (ARSENIC) state ───────────────────────────────────────────
  var venomCharges      = 3;
  var MAX_VENOM_CHARGES = 3;
  var VENOM_RECHARGE_TIME = CHARGE_RECHARGE;
  var venomRechargeTimer  = 0;
  var _venomBursts        = [];
  var _allyHudThrottle  = 0;   // throttle ally HUD DOM updates to ~2/sec
  var teamPlayerKills  = 0;    // our team (player+allies) kill count
  var teamEnemyKills   = 0;    // enemy team kill count
  // ── Online state ──────────────────────────────────────────────────────────
  var _stellarWS       = null;
  var _stellarReportT  = null;   // interval sending our match stats to the server
  var _stellarOnline   = false;
  var _stellarMySlot   = -1;
  var _stellarRoomId   = null;
  var _blockedNames    = {};    // lowercase names you've blocked (filled by the friends system)
  var _sunRefs = null;             // { light, sphere } of the main sun (explore tints it per system)
  var _onlineNames     = {};   // slot → display name for ally HUD
  var teamMatchTimer   = 120;  // seconds remaining in team deathmatch
  var playerRespawning = false;
  var playerRespTimer  = 0;
  var _respawnQueue    = [];   // [{timer, type:'ally'|'enemy', allyIdx}]

  // Easy bots used in trial mode — green, slow, barely shoot
  var TRIAL_CFG = {
    col: 0x00aa44, emit: 0x003311, fireCol: 0x00ff88,
    hp: 45, speed: 5, fireInt: 7, fireDmg: 3, fireSpd: 30, fireSpread: 0.4,
    tierName: 'TRAINING BOT'
  };
  // Enemy team used in 5v5 — aggressive red squad
  var TEAM_ENEMY_CFG = {
    col: 0xbb1100, emit: 0x3a0000, fireCol: 0xff3300,
    hp: 220, speed: 17, fireInt: 1.35, fireDmg: 14, fireSpd: 50, fireSpread: 0.18,
    tierName: 'ENEMY SQUAD'
  };
  // Ally ship configs
  var _allyConfig = [
    { name: 'VIPER',  col: 0x00ccff },
    { name: 'HAWK',   col: 0x00ff88 },
    { name: 'FALCON', col: 0xff8800 },
    { name: 'COBRA',  col: 0xff44cc }
  ];
  var _ALLY_NAMES  = ['VIPER','HAWK','FALCON','COBRA','GHOST','RAZOR','STORM','NOVA','BLADE','TITAN'];
  var _ALLY_COLORS = [0x00ccff,0x00ff88,0xff8800,0xff44cc,0xffcc00,0x8844ff,0x00ffff,0xff4488,0xcc88ff,0x44ffcc];

  // AI squad roles for 5v5 (allies and enemies alike). Each trades HP, speed and
  // firepower so hp x dmg / fire-interval stays close to 1.0 -- no role is
  // simply better. eCol tints the hostile version of the role.
  var AI_ROLES = [
    { role:'STRIKER',  hp:0.90, spd:1.15, dmg:1.00, fire:1.00, spread:1.0, eCol:0xff3300 },
    { role:'SNIPER',   hp:0.80, spd:1.00, dmg:1.45, fire:1.25, spread:0.6, eCol:0xff0066 },
    { role:'TANK',     hp:1.45, spd:0.82, dmg:0.90, fire:1.10, spread:1.0, eCol:0xcc2200 },
    { role:'BRAWLER',  hp:1.10, spd:1.05, dmg:0.80, fire:0.82, spread:1.3, eCol:0xff7700 },
    { role:'SKIRMISH', hp:1.00, spd:1.25, dmg:0.85, fire:0.95, spread:1.0, eCol:0xff2255 },
  ];
  var ALLY_BASE = { hp:170, speed:12, fireInt:1.6, fireDmg:13, fireSpd:60, fireSpread:0.20 };

  function _randRole() { return AI_ROLES[Math.floor(Math.random() * AI_ROLES.length)]; }

  function _roleStats(base, r, fireCol) {
    return {
      hp:         Math.max(40, Math.round(base.hp * r.hp)),
      speed:      base.speed * r.spd,
      fireInt:    base.fireInt * r.fire,
      fireDmg:    Math.max(1, Math.round(base.fireDmg * r.dmg)),
      fireSpd:    base.fireSpd,
      fireCol:    fireCol,
      fireSpread: base.fireSpread * r.spread
    };
  }

  function _randomizeAllyConfig() {
    var names = _ALLY_NAMES.slice(), cols = _ALLY_COLORS.slice();
    for (var k = 0; k < 4; k++) {
      var ni = Math.floor(Math.random() * names.length), ci = Math.floor(Math.random() * cols.length);
      _allyConfig[k] = { name: names.splice(ni, 1)[0], col: cols.splice(ci, 1)[0], role: _randRole() };
    }
  }

  function _partLevel(id) { return ownedParts[id] || 1; }

  // Average upgrade level of the equipped parts, 1..MAX_PART_LEVEL
  // The build as the server scores it for matchmaking (parts + their levels)
  function _buildForServer() {
    if (!build) return null;
    var lv = {};
    [build.hull || 'frame', build.core, build.wings, build.engine].concat(build.weapons || []).forEach(function(id) { if (id) lv[id] = _partLevel(id); });
    return { hull: build.hull || 'frame', core: build.core, wings: build.wings, engine: build.engine, weapons: (build.weapons || []).slice(0, 2), levels: lv };
  }
  // Ship power, 0 at the starter build up to ~1 for a maxed legendary ship
  function _shipPowerFrac() {
    if (!build) return 0;
    var c = compileBuild(build, _partLevel), s = compileBuild(STARTER_BUILD);
    if (!c || !s) return 0;
    return Math.max(0, Math.min(1, (c.power - s.power) / (s.power * 1.1)));
  }

  // Unranked 5v5 difficulty 4-10, from ship power alone (rarity and upgrades):
  // a stronger ship meets stronger bots. No hidden skill rating any more.
  function _teamTier() {
    return Math.max(1, Math.min(10, 4 + Math.round(_shipPowerFrac() * 6)));
  }

  // Returns a scaled enemy config for the adaptive team battle
  function _adaptedTeamEnemyCfg() {
    var t = (_teamTier() - 1) / 9; // 0 (easiest) → 1 (hardest)
    return {
      col: 0xbb1100, emit: 0x3a0000, fireCol: 0xff3300,
      hp:         Math.round(90  + t * 400),   // 90 → 490
      speed:      11  + t * 15,                // 11 → 26
      fireInt:    2.2 - t * 1.3,              // 2.2 → 0.9
      fireDmg:    Math.round(7  + t * 34),     // 7  → 41
      fireSpd:    38  + t * 34,               // 38 → 72
      fireSpread: 0.32 - t * 0.20,            // 0.32 → 0.12
      tierName: 'ENEMY SQUAD'
    };
  }

  // Map state
  var _teamMapObjs      = [];
  var _teamMapBoundary  = 0;
  var _teamMapFogSaved;
  var _teamMapColliders = []; // [{t:'box'|'cyl', cx,cy,cz, hw,hh,hd | r,hh}]

  var burstQueue    = [];     // [{t, fwd, pos, quat, col, spd, dmg, spread}]

  var enemies = [], pBullets = [], eBullets = [], particles = [];
  var allies = [], allyBullets = [];
  var planets = [];
  var killTimer = 0, vigTimer = 0;
  var composer, bloomPass, fxaaPass;
  var shakeAmount = 0;
  var dustGeo = null, dustPositions = null, dustVelocities = null;
  var nebulaObjs = [];

  function ssIsMuted(){ try{ return localStorage.getItem('ss_muted')==='1'; }catch(e){ return false; } }
  function ssSetMuted(m){ try{ localStorage.setItem('ss_muted', m?'1':'0'); }catch(e){} }

  // ── Audio engine — Kenney CC0 samples ─────────────────────────────────────
  var _ac = null;
  var _masterGain = null;
  var _beamOsc = null, _beamOsc2 = null, _beamLfo = null, _beamGain = null;
  var _beamHumActive = false;
  var _sfxBufs = {}; // decoded AudioBuffers keyed by filename

  function _getAC() {
    if (!_ac) {
      _ac = new (window.AudioContext || window.webkitAudioContext)();
      _masterGain = _ac.createGain();
      _masterGain.gain.value = ssIsMuted()?0:0.7;
      _masterGain.connect(_ac.destination);
      // Pre-load all samples
      var files = {
        laser:      'sounds/laserSmall_000.ogg',
        laserHeavy: 'sounds/laserLarge_000.ogg',
        laserRetro: 'sounds/laserRetro_000.ogg',
        explosion:  'sounds/explosionCrunch_000.ogg',
        explosionBig: 'sounds/explosionCrunch_004.ogg',
        hit:        'sounds/impactMetal_000.ogg',
        shield:     'sounds/forceField_000.ogg',
        confirm:    'sounds/confirmation_001.ogg',
        error:      'sounds/error_003.ogg',
      };
      Object.keys(files).forEach(function(key) {
        fetch(files[key])
          .then(function(r) { return r.arrayBuffer(); })
          .then(function(buf) { return _ac.decodeAudioData(buf); })
          .then(function(decoded) { _sfxBufs[key] = decoded; })
          .catch(function() {});
      });
    }
    if (_ac.state === 'suspended') _ac.resume();
    return _ac;
  }

  function _play(key, vol) {
    var ac = _getAC();
    var buf = _sfxBufs[key];
    if (!buf) return;
    var src = ac.createBufferSource();
    var g   = ac.createGain();
    src.buffer = buf;
    g.gain.value = vol !== undefined ? vol : 1.0;
    src.connect(g); g.connect(_masterGain);
    src.start();
  }

  function _sfxRevoker() {
    var ac = _getAC();
    var t  = ac.currentTime;

    // Airy whoosh — bandpass-filtered noise sweeping high to low
    var bufSz = Math.floor(ac.sampleRate * 0.85);
    var nBuf  = ac.createBuffer(1, bufSz, ac.sampleRate);
    var nData = nBuf.getChannelData(0);
    for (var i = 0; i < bufSz; i++) nData[i] = Math.random() * 2 - 1;
    var nSrc  = ac.createBufferSource();
    nSrc.buffer = nBuf;
    var nFilt = ac.createBiquadFilter();
    nFilt.type = 'bandpass'; nFilt.Q.value = 1.4;
    nFilt.frequency.setValueAtTime(2200, t);
    nFilt.frequency.exponentialRampToValueAtTime(180, t + 0.80);
    var nGain = ac.createGain();
    nGain.gain.setValueAtTime(0, t);
    nGain.gain.linearRampToValueAtTime(0.55, t + 0.06);
    nGain.gain.exponentialRampToValueAtTime(0.001, t + 0.85);
    nSrc.connect(nFilt); nFilt.connect(nGain); nGain.connect(_masterGain);
    nSrc.start(t);

    // Subtle pitch tail — sine sweep for body under the whoosh
    var osc = ac.createOscillator();
    var g   = ac.createGain();
    osc.type = 'sine';
    osc.frequency.setValueAtTime(480, t);
    osc.frequency.exponentialRampToValueAtTime(60, t + 0.75);
    g.gain.setValueAtTime(0, t);
    g.gain.linearRampToValueAtTime(0.22, t + 0.08);
    g.gain.exponentialRampToValueAtTime(0.001, t + 0.80);
    osc.connect(g); g.connect(_masterGain);
    osc.start(t); osc.stop(t + 0.82);
  }

  function _sfxShoot(style) {
    _getAC();
    if (style === 'revoker')     return _sfxRevoker();
    if (style === 'gatling')     return _play('laserRetro', 0.55);
    if (style === 'venom-burst') return _play('shield', 0.9);
    if (style === 'railgun-heavy' || style === 'ion-beam' || style === 'plasma-mega')
                                 return _play('laserHeavy', 0.8);
    _play('laser', 0.75);
  }

  function _sfxMissile()       { _play('laserHeavy', 0.85); }
  function _sfxExplosion(large) { _play(large ? 'explosionBig' : 'explosion', large ? 1.0 : 0.8); }
  function _sfxHit()            { _play('hit', 0.9); }
  function _sfxLockOn()         { _play('confirm', 0.6); }
  function _sfxLevelComplete()  { _play('confirm', 1.0); }
  function _sfxGameOver()       { _play('error',   1.0); }

  // Beam: keep a looping AudioBufferSource for the forceField hum
  var _beamSrc = null;
  function _sfxBeamStart() {
    if (_beamHumActive) return;
    var ac = _getAC();
    var buf = _sfxBufs['shield'];
    if (!buf) return;
    _beamHumActive = true;
    _beamSrc = ac.createBufferSource();
    _beamGain = ac.createGain();
    _beamSrc.buffer = buf;
    _beamSrc.loop = true;
    _beamGain.gain.setValueAtTime(0.0, ac.currentTime);
    _beamGain.gain.linearRampToValueAtTime(0.55, ac.currentTime + 0.15);
    _beamSrc.connect(_beamGain); _beamGain.connect(_masterGain);
    _beamSrc.start();
  }
  function _sfxBeamStop() {
    if (!_beamHumActive || !_beamGain) return;
    _beamHumActive = false;
    var ac = _getAC();
    _beamGain.gain.setValueAtTime(_beamGain.gain.value, ac.currentTime);
    _beamGain.gain.exponentialRampToValueAtTime(0.001, ac.currentTime + 0.2);
    var src = _beamSrc;
    setTimeout(function() { try { src.stop(); } catch(e) {} }, 250);
    _beamSrc = null; _beamGain = null;
  }

  // Throttle rapid-fire sounds
  var _lastShootSfx = 0;
  function _sfxShootThrottled(style) {
    if (style === 'revoker') return; // revoker sound fires in _fireRevoker() only
    var now = performance.now();
    var minGap = style === 'gatling' ? 50 : 80;
    if (now - _lastShootSfx < minGap) return;
    _lastShootSfx = now;
    _sfxShoot(style);
  }

  // ── Geometry / material caches (avoids per-shot allocations) ──────────────
  var _bGeoCache = {};  // player bullet geometries, keyed by type
  var _bMatCache = {};  // player bullet materials, keyed by colour int
  var _eMatCache = {};  // enemy bullet materials, keyed by colour int

  // Boss bullet resources — created once, reused every shot
  var _bossHeavyGeo   = new THREE.SphereGeometry(0.75, 8, 8);
  var _bossSpreadGeo  = new THREE.SphereGeometry(0.42, 6, 6);
  var _bossBarrageGeo = new THREE.CylinderGeometry(0.28, 0.28, 1.4, 6);
  var _bossHomingGeo  = new THREE.ConeGeometry(0.5, 2.0, 6);
  var _bossHeavyMat   = new THREE.MeshBasicMaterial({ color: 0xff1100 });
  var _bossSpreadMat  = new THREE.MeshBasicMaterial({ color: 0xff6600 });
  var _bossBarrageMat = new THREE.MeshBasicMaterial({ color: 0xff9900 });
  var _bossHomingMat  = new THREE.MeshBasicMaterial({ color: 0xaa00ff });

  // Shared ring geometry for shockwave
  var _ringGeo = new THREE.RingGeometry(0.1, 0.7, 28);

  // Missile component geometries — shared across all missile instances
  var _mslBodyGeo = new THREE.CylinderGeometry(0.050, 0.070, 0.72, 8);
  var _mslNoseGeo = new THREE.ConeGeometry(0.050, 0.24, 8);
  var _mslFinGeo  = new THREE.BoxGeometry(0.18, 0.12, 0.022);
  var _mslEngGeo  = new THREE.CircleGeometry(0.050, 8);
  var _mslBodyMat = new THREE.MeshPhongMaterial({ color: 0x2a3a4a, shininess: 90, emissive: 0x0a1018 });
  var _mslNoseMat = new THREE.MeshPhongMaterial({ color: 0x1a2a38, shininess: 100 });
  var _mslFinMat  = new THREE.MeshBasicMaterial({ color: 0x334455 });
  // Mark shared materials so disposeGroup skips them
  _mslBodyMat._shared = true; _mslNoseMat._shared = true; _mslFinMat._shared = true;
  var _mslEngMats = {};  // per-colour engine glow material cache

  // Particle pool — reuse sphere meshes instead of creating/destroying each frame
  var _spPoolGeo = new THREE.SphereGeometry(1, 4, 4); // unit sphere, scaled per particle
  var _spPool    = [];
  // Particle records and explosion rings are recycled too: no garbage per shot
  var _partPool = [], _ringPool = [];
  function _particle(mesh, vx, vy, vz, life, max, isPool) {
    var p = _partPool.pop() || { mesh: null, vel: new THREE.Vector3(), life: 0, max: 0, isPool: false, ringMaxScale: undefined };
    p.mesh = mesh; p.vel.set(vx, vy, vz); p.life = life; p.max = max; p.isPool = !!isPool; p.ringMaxScale = undefined;
    particles.push(p);
    return p;
  }

  // Reusable Vector3s — eliminate per-frame heap allocations in hot paths
  var _toTarget  = new THREE.Vector3();
  var _toPlayerV = new THREE.Vector3();
  var _mvV       = new THREE.Vector3();
  var _bossOrbV  = new THREE.Vector3();
  var _fwd       = new THREE.Vector3();
  var _right     = new THREE.Vector3();
  var _upV       = new THREE.Vector3();
  var _tempV     = new THREE.Vector3();
  var _sweptPrev = new THREE.Vector3(); // swept-sphere collision: bullet prev position
  var _yUp       = new THREE.Vector3(0, 1, 0);
  var _projV     = new THREE.Vector3(); // for 3D→screen projection

  // ── Off-screen target arrow pool ──────────────────────────────────────────
  var _arrowEls = [];
  (function() {
    var container = document.getElementById('target-arrows');
    for (var _i = 0; _i < 20; _i++) {
      var el = document.createElement('div');
      el.className = 'tar-arrow';
      container.appendChild(el);
      _arrowEls.push(el);
    }
  })();

  function _getBGeo(wep) {
    var k = wep.area > 0 ? 'a' + Math.round(wep.area * 10) : wep.pierce ? 'p' : 's';
    if (!_bGeoCache[k]) {
      _bGeoCache[k] = wep.area > 0
        ? new THREE.SphereGeometry(0.20 + wep.area * 0.02, 6, 6)
        : wep.pierce
          ? new THREE.CylinderGeometry(0.025, 0.025, 1.2, 6)
          : new THREE.CylinderGeometry(0.04, 0.04, 0.65, 6);
    }
    return _bGeoCache[k];
  }

  function _getBMat(col) {
    if (!_bMatCache[col]) {
      _bMatCache[col] = new THREE.MeshBasicMaterial({
        color: col, blending: THREE.AdditiveBlending, depthWrite: false, transparent: true,
      });
    }
    return _bMatCache[col];
  }

  function _getEMat(col) {
    col = col || 0xff6600;
    if (!_eMatCache[col]) { _eMatCache[col] = new THREE.MeshBasicMaterial({ color: col }); _eMatCache[col].userData.cached = true; }
    return _eMatCache[col];
  }

  // Pull a sphere mesh from the pool (or create one if empty)
  function _getPoolMesh(col, scale) {
    var m = _spPool.length
      ? _spPool.pop()
      : new THREE.Mesh(_spPoolGeo, new THREE.MeshBasicMaterial({
          transparent: true, blending: THREE.AdditiveBlending, depthWrite: false,
        }));
    m.material.color.setHex(col);
    m.material.opacity = 1;
    m.scale.setScalar(scale);
    return m;
  }

  // Return a pool mesh after removing from scene
  function _returnPoolMesh(m) {
    scene.remove(m);
    _spPool.push(m);
  }

  // Dispose all geometries and materials in a Group (call before scene.remove)
  function disposeGroup(grp) {
    grp.traverse(function(child) {
      if (child.isMesh) {
        if (child.geometry && !child.geometry._shared) child.geometry.dispose();
        if (child.material && !child.material._shared) child.material.dispose();
      }
    });
  }

  // ── Missile mesh factory ────────────────────────────────────────────────────
  function createMissileMesh(col) {
    var g = new THREE.Group();
    g.userData.isMissileGroup = true;

    // Fuselage body
    g.add(new THREE.Mesh(_mslBodyGeo, _mslBodyMat));

    // Nose cone (sits above body on Y-axis)
    var nose = new THREE.Mesh(_mslNoseGeo, _mslNoseMat);
    nose.position.y = 0.48;
    g.add(nose);

    // Four stabiliser fins at back
    [0, Math.PI * 0.5, Math.PI, Math.PI * 1.5].forEach(function(angle) {
      var fin = new THREE.Mesh(_mslFinGeo, _mslFinMat);
      fin.position.set(0.085 * Math.cos(angle), -0.27, 0.085 * Math.sin(angle));
      fin.rotation.y = angle;
      g.add(fin);
    });

    // Engine glow disc at tail
    if (!_mslEngMats[col]) {
      _mslEngMats[col] = new THREE.MeshBasicMaterial({
        color: col, blending: THREE.AdditiveBlending, depthWrite: false, transparent: true,
      });
    }
    var eng = new THREE.Mesh(_mslEngGeo, _mslEngMats[col]);
    eng.position.y = -0.40;
    eng.rotation.x = Math.PI; // face rearward
    g.add(eng);

    // (no per-missile light: a light per object forces shader recompiles)

    return g;
  }
  // Touch
  var hasTouchScreen = ('ontouchstart' in window) || (navigator.maxTouchPoints > 0);
  var steerTouchId = null;

  // ── Screen-size scaling ───────────────────────────────────────────────────
  // One factor from the viewport (designed at 1280x760) drives CSS `zoom` on
  // the HUD, menus and touch controls (via --ui) and the canvas HUD, so phones
  // and big monitors get the same layout at the right size.
  var _uiScale = 1;
  function _applyUiScale() {
    var w = window.innerWidth, h = window.innerHeight;
    _uiScale = Math.max(0.5, Math.min(1.4, Math.min(w / 1280, h / 760)));
    document.documentElement.style.setProperty('--ui', _uiScale.toFixed(3));
    document.body.classList.toggle('portrait', h > w && hasTouchScreen);
    if (hasTouchScreen) {
      // Mirror the touch-control sizes from index.html so HUD readouts sit beside them
      // (and the CONTROL SIZE setting, --tc-k on <body>)
      var k = parseFloat(document.body.style.getPropertyValue('--tc-k')) || 1;
      var cl = function(a, v, b) { return Math.max(a, Math.min(b, v)) * k; };
      var sm = cl(38, h * 0.105, 54), thr = cl(46, h * 0.12, 62), fire = cl(56, h * 0.18, 96);
      var mid = cl(46, h * 0.135, 76), gap = cl(6, h * 0.02, 12), st = document.documentElement.style;
      st.setProperty('--tc-hud-l', ((12 + thr + gap + sm + 16) / _uiScale).toFixed(1) + 'px');
      st.setProperty('--tc-hud-r', ((14 + sm * 2 + 8 + 16) / _uiScale).toFixed(1) + 'px');   // clear of pause + HUD buttons
      st.setProperty('--tc-hud-b', ((12 + fire + mid * 2 + gap * 3 + 12) / _uiScale).toFixed(1) + 'px');
    }
  }
  _applyUiScale();
  if (hasTouchScreen) document.body.classList.add('touch');
  window.addEventListener('resize', _applyUiScale);
  window.addEventListener('orientationchange', function() { setTimeout(_applyUiScale, 250); });

  // ── DOM refs ───────────────────────────────────────────────────────────────
  var homeEl       = document.getElementById('home-screen');
  var goEl         = document.getElementById('go-screen');
  var pauseEl      = document.getElementById('pause-screen');
  var hangarEl     = document.getElementById('hangar-screen');
  var campaignEl   = document.getElementById('campaign-screen');
  var loreEl       = document.getElementById('lore-screen');
  var lvlcompEl    = document.getElementById('lvlcomplete-screen');
  var victoryEl    = document.getElementById('victory-screen');
  var hudEl        = document.getElementById('hud');
  var crosshair    = document.getElementById('crosshair');

  var sv           = document.getElementById('sv');
  var wv           = document.getElementById('wv');
  var ev           = document.getElementById('ev');
  var kv           = document.getElementById('kv');
  var chipsHudEl   = document.getElementById('chips-val');
  var hpFill       = document.getElementById('hp-fill');
  var heatFill     = document.getElementById('heat-fill');
  var heatWarn     = document.getElementById('heat-warn');
  var waveMsg      = document.getElementById('wave-msg');
  var killMsg      = document.getElementById('kill-msg');
  var dmgVig       = document.getElementById('dmg-vig');
  var goScore      = document.getElementById('go-score-val');
  var goHs         = document.getElementById('go-hs-val');
  var goNew        = document.getElementById('go-new-rec');
  var scoreTbody   = document.getElementById('score-tbody');
  var homeHsEl     = document.getElementById('home-hs');
  var homeChipsEl  = document.getElementById('home-chips');
  var hangarChips  = document.getElementById('hangar-chips-val');
  var touchCtrlEl  = document.getElementById('touch-controls');
  var bossHpWrap     = document.getElementById('boss-hp-wrap');
  var bossHpFill     = document.getElementById('boss-hp-fill');
  var bossHpTrail    = document.getElementById('boss-hp-trail');
  var bossHpPct      = document.getElementById('boss-hp-pct');
  var bossHpTxt      = document.getElementById('boss-hp-txt');
  var enemyHpWrap    = document.getElementById('hud-enemy-hp');
  var enemyHpFill    = document.getElementById('enemy-hp-fill');
  var enemyHpLbl     = document.getElementById('enemy-hp-lbl');
  var cpProgressEl = document.getElementById('cp-progress');
  var cpContinueBtn= document.getElementById('cp-continue-btn');
  var lcLevelEl    = document.getElementById('lc-level');
  var lcChipsEl    = document.getElementById('lc-chips');
  var lcTotalEl    = document.getElementById('lc-total');
  var lkIndicator  = document.getElementById('lk-indicator');
  var lkArcFill    = document.getElementById('lk-arc-fill');
  var lkLabel      = document.getElementById('lk-label');
  var missileHudEl    = document.getElementById('missile-hud');
  var missilePips     = document.getElementById('missile-pips');
  var trialBannerEl   = document.getElementById('trial-banner');
  var trialShipNameEl = document.getElementById('trial-ship-name');
  var allyHudEl         = document.getElementById('ally-hud');
  var allySlotsEl       = document.getElementById('ally-slots');
  var teamMatchHudEl    = document.getElementById('team-match-hud');
  var teamTimerEl       = document.getElementById('team-timer-val');
  var teamScoreOurEl    = document.getElementById('team-score-our');
  var teamScoreTheirEl  = document.getElementById('team-score-their');
  var playerRespOverlay = document.getElementById('player-resp-overlay');
  var playerRespCountEl = document.getElementById('player-resp-count');

  // ── Button listeners ───────────────────────────────────────────────────────
  var _muteBtn = document.getElementById('mute-toggle');
  function _refreshMuteBtn(){ _muteBtn.textContent = ssIsMuted() ? 'Sound: off' : 'Sound: on'; }
  _muteBtn.addEventListener('click', function(){
    _getAC();
    var m = !ssIsMuted(); ssSetMuted(m);
    if (_masterGain) _masterGain.gain.value = m?0:0.7;
    _refreshMuteBtn();
    if (typeof _music !== 'undefined') _music.label();
  });
  _refreshMuteBtn();

  // ── Enemy voices: hunters (and any intercepted enemy chatter) speak their
  // radio lines out loud through the browser's speech synthesiser. Each pilot
  // keeps one voice (picked from their name); the Aegis's machine fleets sound
  // like machines. Follows the sound mute.
  var _voice = (function() {
    var ok = typeof window.speechSynthesis !== 'undefined' && typeof window.SpeechSynthesisUtterance !== 'undefined';
    var voices = [], robots = [], log = [];
    // macOS ships joke voices (singing, bubbling, whispering): keep them away from human pilots
    var NOVELTY = /Albert|Bad News|Bahh|Bells|Boing|Bubbles|Cellos|Good News|Jester|Organ|Superstar|Trinoids|Whisper|Wobble|Zarvox|Hysterical|Deranged|Pipe Organ/i;
    function load() {
      if (!ok) return;
      var all = speechSynthesis.getVoices(), en = all.filter(function(v) { return /^en/i.test(v.lang); });
      voices = en.filter(function(v) { return !NOVELTY.test(v.name); });
      if (!voices.length) voices = en.length ? en : all;
      robots = en.filter(function(v) { return /Zarvox|Trinoids/i.test(v.name); });
    }
    if (ok) { load(); try { speechSynthesis.addEventListener('voiceschanged', load); } catch (e) {} }
    function hash(t) { var h = 2166136261; for (var i = 0; i < t.length; i++) { h ^= t.charCodeAt(i); h = Math.imul(h, 16777619); } return h >>> 0; }
    function key(who) { return String(who || '').split(/[—·]/).pop().trim(); }
    function say(text, who, style) {
      var k = key(who);
      log.push({ who: k, text: text, style: style || 'human' }); if (log.length > 40) log.shift();
      if (!ok || ssIsMuted() || gameState !== 'playing') return;
      // automated test browsers (Playwright, the autopilot) never talk out loud
      if (navigator.webdriver && !window.__SA_VOICE_TEST) return;
      if (speechSynthesis.pending) speechSynthesis.cancel();          // never fall behind the fight
      var u = new SpeechSynthesisUtterance(String(text).replace(/[“”"]/g, ''));
      var h = hash(k);
      if (style === 'machine' && robots.length) u.voice = robots[h % robots.length];
      else if (voices.length) u.voice = voices[h % voices.length];
      if (style === 'machine')     { u.pitch = robots.length ? 1 : 0.05 + (h % 8) / 100; u.rate = 0.88; }
      else if (style === 'chorus') { u.pitch = 0.35; u.rate = 0.8; }
      else                         { u.pitch = 0.7 + (h % 55) / 100; u.rate = 0.95 + ((h >> 8) % 25) / 100; }
      u.volume = 0.95;
      try { speechSynthesis.speak(u); } catch (e) {}
    }
    function stop() { if (ok) try { speechSynthesis.cancel(); } catch (e) {} }
    window.addEventListener('pagehide', stop);
    return { say: say, stop: stop, key: key, log: function() { return log.slice(); }, available: function() { return ok; } };
  })();

  // ── Music: Punch Deck (CC BY 4.0, credited on screen) ─────────────────────
  // All tracks by Punch Deck, licensed under Creative Commons Attribution 4.0
  // (https://creativecommons.org/licenses/by/4.0/), which allows commercial use
  // with credit. Each track's credit + source link shows in the now-playing box.
  // Playlists follow what you're doing: menus, exploring, dogfights, level 200.
  // Switching fades out, swaps, fades back in.
  // Browsers only allow audio after a click/tap/key, so it starts on the first one.
  var MUSIC_ARTIST = { name: 'Punch Deck', youtube: 'https://www.youtube.com/c/PunchDeck', bandcamp: 'https://punchdeck.bandcamp.com' };
  var MUSIC_LICENSE = { name: 'CC BY 4.0', url: 'https://creativecommons.org/licenses/by/4.0/' };
  // [file, title, playlists, source]
  var MUSIC_TRACKS = [
    ['pattern-recognition.m4a', 'Pattern Recognition', ['menu', 'fight'],    'https://punchdeck.bandcamp.com/track/pattern-recognition'],
    ['maximalism.mp3',          'Maximalism',          ['menu', 'explore'], 'https://punchdeck.bandcamp.com/track/maximalism'],
    ['blue-hour.m4a',           'Blue Hour',           ['explore'],         'https://punchdeck.bandcamp.com/track/blue-hour'],
    ['flash-point.m4a',         'Flash Point',         ['fight'],           'https://punchdeck.bandcamp.com/track/flash-point'],
    ['redline.mp3',             'Redline',             ['fight', 'boss'],   'https://punchdeck.bandcamp.com/track/redline'],
  ];
  var _music = (function() {
    var VOL = 0.38, VOL_GAME = 0.28;
    var LISTS = {};
    // each playlist is the tracks tagged with its role; an empty one plays everything
    function buildLists() {
      ['menu', 'explore', 'boss', 'fight'].forEach(function(r) {
        var L = [];
        MUSIC_TRACKS.forEach(function(t, i) { if ((t[2] || []).indexOf(r) >= 0) L.push(i); });
        LISTS[r] = L.length ? L : MUSIC_TRACKS.map(function(t, i) { return i; });
      });
    }
    buildLists();
    var el = null, list = null, order = [], pos = -1, vol = 0, unlocked = false, fails = 0, quietT = 0, pending = null, fightT = 0;
    var nowEl = document.getElementById('music-now'), btn = document.getElementById('music-toggle');
    var box = document.getElementById('np-box'), boxT = 0, shownFor = null;
    var INGAME = { playing: 1, paused: 1, docked: 1, briefing: 1, jumping: 1, finisher: 1, levelcomplete: 1, over: 1 };
    function musicOff() { try { return localStorage.getItem('sa_music') === '0'; } catch (e) { return false; } }
    function enabled() { return unlocked && !musicOff() && !ssIsMuted() && fails < MUSIC_TRACKS.length; }
    // Which playlist fits right now (null = silence)
    function want() {
      if (!enabled()) return null;
      if (gameState === 'home' || gameState === 'menu') return 'menu';
      if (!INGAME[gameState]) return list;                    // other screens: keep what's on
      if (gameMode === 'campaign' && campaignLevel === CAMPAIGN_MAX) return 'boss';
      if (gameMode === 'explore') {
        var hot = _explore.inDuel();
        if (!hot) for (var i = 0; i < enemies.length; i++) if (!enemies[i].userData.isRemote && enemies[i].position.distanceTo(camera.position) < 700) { hot = true; break; }
        fightT = hot ? 6 : Math.max(0, fightT - 0.1);          // stay on the fight music a few s after it ends
        return fightT > 0 ? 'fight' : 'explore';
      }
      return 'fight';
    }
    function shuffle() {
      var last = order[order.length - 1], L = LISTS[list];
      order = L.slice();
      for (var i = order.length - 1; i > 0; i--) { var j = Math.floor(Math.random() * (i + 1)), t = order[i]; order[i] = order[j]; order[j] = t; }
      if (order.length > 1 && order[0] === last) { order.push(order.shift()); }      // no repeat across a reshuffle
      pos = -1;
    }
    function next() {
      if (!el) {
        el = new Audio(); el.preload = 'auto'; el.volume = 0;
        el.addEventListener('ended', next);
        el.addEventListener('playing', function() { fails = 0; label(); announce(); });
        el.addEventListener('error', function() { fails++; if (fails < MUSIC_TRACKS.length) next(); else label(); });   // missing file: skip it
      }
      if (!list) return;
      if (++pos >= order.length) shuffle(), pos = 0;
      el.src = 'music/' + MUSIC_TRACKS[order[pos]][0];
      if (want()) el.play().catch(function() {});
      label();
    }
    function start(name) { list = name; order = []; shuffle(); next(); }
    function cur() { return el && pos >= 0 && order.length && fails < MUSIC_TRACKS.length ? MUSIC_TRACKS[order[pos]] : null; }
    function label() {
      if (!nowEl) return;
      var t = cur();
      nowEl.textContent = t && !musicOff() && !ssIsMuted() ? '\u266a ' + t[1] + ' \u2014 ' + MUSIC_ARTIST.name : '';
    }
    // The now-playing box: track, artist and the full licence credit with links
    function fillBox(t) {
      if (!box || !t) return;
      box.querySelector('.np-title').textContent = t[1];
      var src = box.querySelector('.np-src'); src.href = t[3]; src.textContent = '\u201c' + t[1] + '\u201d';
    }
    // On touch screens during a match it's a slim, untouchable banner at the top,
    // clear of the sticks and fire buttons; the full box with links is on the menus
    function inPlay() { return hasTouchScreen && !!INGAME[gameState]; }
    function showBox(ms) {
      var t = cur(); if (!box || !t) return;
      fillBox(t); box.classList.toggle('np-play', inPlay()); box.classList.add('show');
      if (inPlay() && ms) ms = Math.min(ms, 5000);
      boxT = ms ? performance.now() + ms : Infinity;
    }
    function hideBox() { if (box) box.classList.remove('show'); boxT = 0; }
    // pops out for a few seconds whenever a new song starts
    function announce() {
      var t = cur(); if (!t || shownFor === t[0] + pos + order.length) return;
      shownFor = t[0] + pos + order.length;
      if (gameMode === 'tutorial' && INGAME[gameState]) return;    // flight school's card sits at the top: don't cover it
      if (!box || !box.classList.contains('show') || boxT !== Infinity) showBox(7000);
      else fillBox(t);
    }
    if (box) {
      box.querySelector('.np-x').addEventListener('click', function(e) { e.stopPropagation(); hideBox(); });
      box.addEventListener('mouseenter', function() { if (box.classList.contains('show')) boxT = Infinity; });
      var all = box.querySelector('.np-all');
      all.innerHTML = MUSIC_TRACKS.map(function(t) {
        return '<li><a href="' + t[3] + '" target="_blank" rel="noopener noreferrer">\u201c' + t[1] + '\u201d</a> by ' + MUSIC_ARTIST.name + '</li>';
      }).join('');
    }
    if (nowEl) nowEl.addEventListener('click', function() { if (box && box.classList.contains('show') && boxT === Infinity) hideBox(); else showBox(0); });
    function refreshBtn() { if (btn) btn.textContent = musicOff() ? 'Music: off' : 'Music: on'; label(); }
    function tick() {
      if (boxT && boxT !== Infinity && performance.now() > boxT) hideBox();
      if (box && box.classList.contains('show') && box.classList.contains('np-play') !== inPlay()) box.classList.toggle('np-play', inPlay());
      var w = want(), dt = 0.1;
      if (w && w !== list) pending = w;
      if (w && !el) { start(w); pending = null; }
      if (!el) return;
      var target = !w ? 0 : pending ? 0 : (gameState === 'home' || gameState === 'menu') ? VOL : gameState === 'paused' ? VOL_GAME * 0.5 : VOL_GAME;
      vol += Math.max(-dt / 1.2, Math.min(dt / 2.0, target - vol));     // 2 s fade in, 1.2 s fade out
      try { el.volume = Math.max(0, Math.min(1, vol)); } catch (e) {}
      if (pending && (vol <= 0.01 || el.paused)) { var nx = pending; pending = null; start(nx); }
      if (w && !pending && el.paused && el.src) el.play().catch(function() {});
      // iOS ignores .volume, so also pause once the fade-out time has passed
      quietT = w ? 0 : quietT + dt;
      if (!w && !el.paused && (vol <= 0.001 || quietT > 1.3)) el.pause();
    }
    function unlock() { if (unlocked) return; unlocked = true; tick(); }
    ['pointerdown', 'keydown', 'touchend'].forEach(function(ev) { window.addEventListener(ev, unlock, true); });
    if (btn) btn.addEventListener('click', function() {
      try { localStorage.setItem('sa_music', musicOff() ? '1' : '0'); } catch (e) {}
      refreshBtn();
    });
    refreshBtn();
    setInterval(tick, 100);
    return { label: label, state: function() { return { unlocked: unlocked, playing: !!el && !el.paused, src: el && el.src, vol: vol, fails: fails, list: list, pending: pending, track: pos >= 0 && order.length ? MUSIC_TRACKS[order[pos]][1] : null, box: !!box && box.classList.contains('show') }; },
             skip: function() { if (el) next(); } };
  }());

  // ── Main menu: one selected entry (hover or arrow keys), description below ──
  (function initMainMenu() {
    var items = Array.prototype.slice.call(document.querySelectorAll('#main-menu .menu-item'));
    var desc = document.getElementById('menu-desc');
    var sheet = document.getElementById('controls-sheet');
    var sel = 0;
    function select(i) {
      sel = (i + items.length) % items.length;
      items.forEach(function(el, k) { el.classList.toggle('sel', k === sel); });
      desc.textContent = items[sel].getAttribute('data-desc') || '';
    }
    items.forEach(function(el, k) {
      el.addEventListener('mouseenter', function() { select(k); });
      el.addEventListener('focus', function() { select(k); });
    });
    select(0);
    document.addEventListener('keydown', function(e) {
      if (gameState !== 'home' || homeEl.style.display === 'none') return;
      if (document.activeElement && /INPUT|TEXTAREA/.test(document.activeElement.tagName)) return;
      if (sheet.classList.contains('show')) { if (e.key === 'Escape') sheet.classList.remove('show'); return; }
      if (e.key === 'ArrowDown') { e.preventDefault(); select(sel + 1); }
      else if (e.key === 'ArrowUp') { e.preventDefault(); select(sel - 1); }
      else if (e.key === 'Enter' && (document.activeElement === document.body || !document.activeElement)) { e.preventDefault(); items[sel].click(); }
    });
    document.getElementById('controls-btn').addEventListener('click', function() { sheet.classList.add('show'); });
    document.getElementById('controls-close').addEventListener('click', function() { sheet.classList.remove('show'); });
    document.getElementById('tut-replay').addEventListener('click', function() {
      if (gameState !== 'home') return;
      sheet.classList.remove('show'); _tut.offer();
    });
  }());

  document.getElementById('start-btn').addEventListener('click',       startExplore);
  document.getElementById('campaign-btn').addEventListener('click',    openCampaign);
  document.getElementById('retry-btn').addEventListener('click',       function() {
    if (gameMode === 'campaign') { if (campaignLevel === CAMPAIGN_MAX) _l200.retry(); startCampaignLevel(campaignLevel); } // retry skips lore
    else startExplore();
  });
  document.getElementById('home-btn').addEventListener('click',        goHome);
  document.getElementById('resume-btn').addEventListener('click',      resumeGame);
  document.getElementById('quit-btn').addEventListener('click',        goHome);
  document.getElementById('leave-campaign-btn').addEventListener('click', leaveCampaign);
  document.getElementById('hangar-btn').addEventListener('click',      openHangar);
  document.getElementById('hangar-back-btn').addEventListener('click', closeHangar);
  document.getElementById('trial-exit-btn').addEventListener('click',  exitTrial);
  document.getElementById('team-btn').addEventListener('click',         _showBattleDialog);
  document.getElementById('cp-back-btn').addEventListener('click',     closeCampaign);
  document.getElementById('cp-new-btn').addEventListener('click',      function() {
    // Restarting wipes the journey (not your best level or chips): ask twice
    if (_explore.journeyInfo().beat > 0 && !this.dataset.armed) { this.dataset.armed = '1'; this.textContent = 'TAP AGAIN: RESTART FROM KEPLER STATION'; return; }
    startJourney(true);
  });
  document.getElementById('lc-next-btn').addEventListener('click', function() {
    if (gameMode === 'team') {
      document.getElementById('lc-next-btn').textContent = 'NEXT LEVEL →';
      lvlcompEl.style.display = 'none';
      goHome();
    } else {
      showLoreScreen(campaignLevel + 1);
    }
  });
  document.getElementById('lore-engage-btn').addEventListener('click', function() {
    if (_explore.briefing()) {
      if (_explore.engage() === 'final') { _explore.leave(); startCampaignLevel(CAMPAIGN_MAX); }
      return;
    }
    startCampaignLevel(pendingLoreLevel);
  });
  document.getElementById('lore-leave-btn').addEventListener('click',  function() {
    if (_explore.briefing()) { _explore.backOff(); return; }
    loreEl.style.display = 'none';
    homeEl.style.display = 'none';
    campaignEl.style.display = 'flex';
  });
  document.getElementById('victory-home-btn').addEventListener('click',goHome);
  document.getElementById('victory-replay-btn').addEventListener('click', function() { document.getElementById('victory-screen').style.display = 'none'; startJourney(true); });

  // ── Accounts (verified by the server; progress still saves locally per pilot) ─
  // The server owns usernames and passwords, so names can't be impersonated and
  // moderation (mutes/suspensions) sticks to an account. The browser only keeps
  // a session token, never the password.
  var SESSION_KEY  = 'stellar_session_v2';
  var LEGACY_ACCOUNTS_KEY = 'stellar_accounts_v1';  // pre-server local-only accounts, only read for a hint
  var _currentUser = null;   // lowercase username, also the local save key
  var _displayName = null;
  var _loggedIn    = false;
  var _guest       = false;  // offline guest: local saves, AI-only 5v5, no online features

  function _loadSession() { try { return JSON.parse(localStorage.getItem(SESSION_KEY)); } catch(e) { return null; } }
  function _saveSession(sess) {
    try { if (sess) localStorage.setItem(SESSION_KEY, JSON.stringify(sess)); else localStorage.removeItem(SESSION_KEY); } catch(e) {}
  }
  function _sessionToken() { var s = _loadSession(); return s && s.token; }
  function _hadLocalAccount(name) {
    try { return !!(JSON.parse(localStorage.getItem(LEGACY_ACCOUNTS_KEY)) || {})[String(name).toLowerCase()]; } catch(e) { return false; }
  }
  function _getDisplayName() { return _displayName || (_currentUser ? _currentUser.toUpperCase() : '—'); }

  // Backend address: config.js sets SA_SERVER for the itch.io build (frontend on
  // itch, backend on Render); empty means the server that served the page.
  function _serverWsUrl() {
    var s = String(window.SA_SERVER || '').trim();
    if (s) return s.replace(/^http/, 'ws').replace(/\/?$/, '/');
    return (location.protocol === 'https:' ? 'wss://' : 'ws://') + location.host + '/';
  }

  // ── Shared server connection (auth + chat). Re-signs in automatically after a
  // dropped connection so the socket keeps its identity on the server.
  var _net = (function() {
    var ws = null, ready = false, queue = [], handlers = {}, retryT = null;
    function on(type, fn) { (handlers[type] = handlers[type] || []).push(fn); }
    function emit(m) { (handlers[m.type] || []).forEach(function(fn) { fn(m); }); }
    function connect() {
      if (ws && (ws.readyState === 0 || ws.readyState === 1)) return;
      try { ws = new WebSocket(_serverWsUrl()); }
      catch (e) { retry(); return; }
      ws.onopen = function() {
        ready = true;
        var tok = _sessionToken();
        if (_loggedIn && _currentUser && tok) ws.send(JSON.stringify({ type:'login_token', user:_currentUser, token:tok }));
        var q = queue; queue = [];
        q.forEach(function(m) { ws.send(JSON.stringify(m)); });
        emit({ type:'_open' });
      };
      ws.onclose = function() { ready = false; emit({ type:'_close' }); retry(); };
      ws.onmessage = function(ev) { var m; try { m = JSON.parse(ev.data); } catch (e) { return; } emit(m); };
    }
    function retry() { if (retryT) return; retryT = setTimeout(function() { retryT = null; connect(); }, 3000); }
    function send(m) { if (ready) ws.send(JSON.stringify(m)); else { queue.push(m); connect(); } }
    // Keep the free Render instance awake while someone is actually playing
    setInterval(function() { if (ready && _loggedIn) send({ type: 'ping' }); }, 60000);
    return { on: on, send: send, connect: connect, isReady: function() { return ready; } };
  }());

  // ── Persistence ────────────────────────────────────────────────────────────
  function _saveKey()   { return 'stellar_save_v2' + (_currentUser ? '_' + _currentUser : ''); }
  function _v1SaveKey() { return 'stellar_save_v1' + (_currentUser ? '_' + _currentUser : ''); }

  // Prices of the retired fixed ships, only used to refund v1 saves once
  var LEGACY_SHIP_COST = { 1:500, 15:750, 2:1200, 16:2000, 3:2500, 4:4500, 17:5500, 5:7500, 18:10000,
    6:12000, 19:15000, 7:18000, 20:24000, 21:35000, 9:40000, 10:55000, 23:64000, 11:75000, 24:88000,
    12:95000, 25:115000, 13:130000, 26:140000, 27:150000, 28:162000, 29:168000, 30:158000, 8:165000,
    22:160000, 14:175000, 31:148000, 40:500000, 41:650000, 42:800000, 44:600000, 45:750000 };
  var LEGACY_REFUND = 0.30;

  function _starterParts() {
    var o = {};
    [STARTER_BUILD.hull, STARTER_BUILD.core, STARTER_BUILD.wings, STARTER_BUILD.engine].concat(STARTER_BUILD.weapons)
      .forEach(function(id) { o[id] = 1; });
    return o;
  }
  // A build off the network: only parts this game knows (used to draw other pilots)
  function _safeBuild(b) {
    var S = STARTER_BUILD, ok = function(id, kind) { return typeof id === 'string' && _own(PART_BY_ID, id) && PART_BY_ID[id].kind === kind; };
    b = b && typeof b === 'object' ? b : {};
    var w = (Array.isArray(b.weapons) ? b.weapons : []).filter(function(id) { return ok(id, 'weapon'); }).slice(0, 2);
    while (w.length < 2) w.push('twin');
    return { hull: ok(b.hull, 'hull') ? b.hull : S.hull, core: ok(b.core, 'core') ? b.core : S.core, wings: ok(b.wings, 'wings') ? b.wings : S.wings,
             engine: ok(b.engine, 'engine') ? b.engine : S.engine, weapons: w };
  }
  function _copyBuild(b) { return { hull:b.hull || 'frame', core:b.core, wings:b.wings, engine:b.engine, weapons:(b.weapons || []).slice() }; }

  // Only keep parts the player owns; fall back to the starter build. Older saves
  // had 1-3 size-locked hardpoints and no hull: keep the first two owned guns
  // (one special at most), fill the rest with twin cannons, fit the standard frame.
  function _sanitizeBuild(b) {
    if (!b || !ownedParts[b.core] || !ownedParts[b.wings] || !ownedParts[b.engine]) return _copyBuild(STARTER_BUILD);
    var out = _copyBuild(b);
    if (!PART_BY_ID[out.hull] || PART_BY_ID[out.hull].kind !== 'hull' || !ownedParts[out.hull]) out.hull = 'frame';
    var guns = [], special = false;
    (b.weapons || []).forEach(function(id) {
      var p = PART_BY_ID[id];
      if (!p || p.kind !== 'weapon' || !ownedParts[id] || guns.length >= 2) return;
      if (isSpecialWeapon(p)) { if (special) return; special = true; }
      guns.push(id);
    });
    while (guns.length < 2) guns.push('twin');
    out.weapons = guns;
    return compileBuild(out) ? out : _copyBuild(STARTER_BUILD);
  }

  function loadProgress() {
    var d = null;
    try { d = JSON.parse(localStorage.getItem(_saveKey())); } catch(e) {}
    if (!d) {
      // First launch on the parts system: carry v1 progress over, refund retired ships
      var v1 = null;
      try { v1 = JSON.parse(localStorage.getItem(_v1SaveKey())); } catch(e) {}
      d = { chips: 0 };
      if (v1) {
        var refund = 0;
        (v1.ownedShips || []).forEach(function(id) { refund += LEGACY_SHIP_COST[id] || 0; });
        d.chips = (typeof v1.chips === 'number' ? v1.chips : 0) + Math.round(refund * LEGACY_REFUND);
        d.skillRating = v1.skillRating; d.campaignBestLevel = v1.campaignBestLevel; d.trainingProgress = v1.trainingProgress;
        // The old campaign reward ship becomes the campaign reward core
        if ((v1.ownedShips || []).indexOf(43) !== -1) d.ownedParts = { armageddon: 1 };
      }
    }
    chips             = typeof d.chips === 'number'             ? d.chips             : 0;
    _skillRating      = typeof d.skillRating === 'number'       ? d.skillRating       : 50;
    campaignBestLevel = typeof d.campaignBestLevel === 'number' ? d.campaignBestLevel : 0;
    _trainingProgress = Array.isArray(d.trainingProgress)       ? d.trainingProgress  : [];
    ownedParts = _starterParts();
    if (d.ownedParts && typeof d.ownedParts === 'object') {
      Object.keys(d.ownedParts).forEach(function(id) {
        var lv = Math.floor(d.ownedParts[id]);
        if (PART_BY_ID[id] && lv >= 1) ownedParts[id] = Math.min(MAX_PART_LEVEL, lv);
      });
    }
    build = _sanitizeBuild(d.build);
    skin = _cleanSkin(d.skin);
    applyShip();
    saveProgress(d.t || 0);          // normalise, but a fresh/empty save must not look newer than the cloud
  }

  // keepT: write without marking it as new progress (used when just loading)
  function saveProgress(keepT) {
    try {
      localStorage.setItem(_saveKey(), JSON.stringify({
        chips: chips, ownedParts: ownedParts, build: build, skin: skin,
        skillRating: _skillRating,
        campaignBestLevel: campaignBestLevel, trainingProgress: _trainingProgress,
        t: keepT !== undefined ? keepT : Date.now(),
      }));
    } catch(e) {}
    if (keepT === undefined) _cloud.push('main');
  }

  // ── Cloud saves ──────────────────────────────────────────────────────────
  // Local storage can vanish (Safari clears it for itch.io's game frame), so
  // progress is mirrored to the pilot's account on the server. On sign-in the
  // newer copy wins: cloud -> local, or local -> cloud.
  var _cloud = (function() {
    var timers = {};
    function key(part) {
      return part === 'main' ? _saveKey() : 'stellar_explore_v1' + (_currentUser ? '_' + _currentUser : '');
    }
    function read(part) { try { return JSON.parse(localStorage.getItem(key(part))); } catch (e) { return null; } }
    function write(part, d) { try { localStorage.setItem(key(part), JSON.stringify(d)); } catch (e) {} }
    function push(part, now) {
      if (!_loggedIn || !_currentUser) return;
      clearTimeout(timers[part]);
      timers[part] = setTimeout(function() {
        var d = read(part);
        if (!d) return;
        if (!d.t) { d.t = 1; write(part, d); }      // saves from before cloud sync
        _net.send({ type: 'save_put', part: part, data: d });
      }, now ? 0 : 2500);
    }
    _net.on('save_data', function(m) {
      var c = (m && m.data) || {}, pulled = false;
      ['main', 'explore'].forEach(function(part) {
        var local = read(part), remote = c[part];
        var lt = (local && local.t) || 0, rt = (remote && remote.t) || 0;
        if (remote && rt > lt) { write(part, remote); pulled = true; }
        else if (local && (lt > rt || !remote)) push(part, true);
      });
      if (pulled && gameState === 'home') { loadProgress(); updateHomeInfo(); }
    });
    // Leaving the page: send anything still waiting
    window.addEventListener('pagehide', function() {
      Object.keys(timers).forEach(function(part) { clearTimeout(timers[part]); var d = read(part); if (d && _loggedIn) _net.send({ type: 'save_put', part: part, data: d }); });
    });
    return { push: push, pull: function() { if (_loggedIn) _net.send({ type: 'save_get' }); } };
  }());

  // Compiles a build into the live combat state (mounts, primary weapon, HP, ability...).
  // useLevels=false flies every part at level 1 (training lessons, for fairness).
  function applyBuild(b, useLevels) {
    _removeBeamMeshes(); _removeApexBeam();
    _revokerActive = false;
    for (var ri = pBullets.length-1; ri >= 0; ri--) {
      if (pBullets[ri].isRevoker) { scene.remove(pBullets[ri].mesh); pBullets.splice(ri, 1); }
    }
    var lvlOf = useLevels === false ? null : _partLevel;
    var cb = (b && compileBuild(b, lvlOf)) || compileBuild(STARTER_BUILD, lvlOf);
    buildMaxHp   = cb.hp;
    maxHp        = buildMaxHp;
    mounts       = cb.mounts;
    primaryMount = cb.primary;
    wep          = mounts[primaryMount].w;
    speedMult    = cb.speed;
    agilityMult  = cb.agility;
    heaveMult    = cb.heave;
    abilityCd    = cb.abilityCd;
    heatOutMult  = 1 / cb.output;
    coolMult     = cb.cool;
    evadeChance  = cb.evade;
    ability      = ABILITIES[cb.ability] || null;
    if (scene) _refreshPlayerShip(b && compileBuild(b, lvlOf) ? b : STARTER_BUILD);
  }
  function applyShip() { applyBuild(build); }

  // Campaign hull scales with sector level, mirroring the player damage scale,
  // so late sectors stay a fight rather than becoming one-shot territory.
  // A campaign fight: the old level list, or a hunter duel out on the journey
  function _campFight() { return gameMode === 'campaign' || (gameMode === 'explore' && _explore.inDuel()); }
  function _modeMaxHp() {
    var m = (gameMode === 'campaign' || (gameMode === 'explore' && _explore.camp())) ? 1 + 0.035 * (campaignLevel - 1) : 1;
    return Math.round(buildMaxHp * m);
  }

  // Common reset at the start of any run: real build, mode HP, fresh ability + guns
  function _prepPlayerForRun() {
    applyShip();
    if (typeof _acx !== 'undefined') _acx.reset();   // fresh missiles + rails for this ship, every run
    maxHp = _modeMaxHp(); hp = maxHp;
    for (var i = 0; i < mounts.length; i++) mounts[i].cd = 0;
    _resetAbility();
  }

  // ── Core abilities (Q / touch ABILITY button) ──────────────────────────────
  var _abCd = 0;      // seconds until the ability is ready again
  var _abT  = 0;      // seconds of active effect remaining
  var _abHudKey = '';

  function _abActive(id) {
    if (!ability || _abT <= 0) return false;
    return ability.id === id || (ability.id === 'cataclysm' && id === 'overdrive');
  }
  function _resetAbility() { _abCd = 0; _abT = 0; _abHudKey = ''; if (typeof _clearAbilityFx === 'function' && scene) _clearAbilityFx(); _refreshAbilityHUD(); }

  function _empPulse(radius) {
    var sphereMat = new THREE.MeshBasicMaterial({ color: 0x66ccff, transparent: true, opacity: 0.25,
      blending: THREE.AdditiveBlending, depthWrite: false, side: THREE.DoubleSide });
    var sphere = new THREE.Mesh(new THREE.SphereGeometry(radius, 16, 12), sphereMat);
    sphere.position.copy(camera.position); sphere.scale.set(0.01, 0.01, 0.01);
    scene.add(sphere);
    _venomBursts.push({ mesh: sphere, mat: sphereMat, age: 0, maxAge: 0.5 });
    for (var i = 0; i < enemies.length; i++) {
      var ud = enemies[i].userData;
      if (ud.isBoss || enemies[i].position.distanceTo(camera.position) > radius) continue;
      ud.stunned = true; ud.stunTimer = Math.max(ud.stunTimer || 0, 2.5);
      flashShield(enemies[i]);
    }
  }

  // ── Ability effects for the wider core roster ─────────────────────────────
  var _abFx = [];                 // short-lived visuals: { mesh, mat, age, maxAge, grow, op }
  var _pendingKills = [];         // enemies an effect killed; removed once it's safe to splice
  var _cloakGhost = new THREE.Vector3();    // where enemies think you are while cloaked
  var _decoy = null, _vortex = null, _skyfall = null;
  var _mirrorStore = 0, _siphonHit = false, _siphonT = 0, _abWas = '';
  var _abV = new THREE.Vector3(), _abV2 = new THREE.Vector3();

  function _fx(mesh, mat, maxAge, grow, op) {
    scene.add(mesh);
    _abFx.push({ mesh: mesh, mat: mat, age: 0, maxAge: maxAge, grow: grow, op: op });
  }
  function _pulseFx(pos, radius, col, t) {
    var mat = new THREE.MeshBasicMaterial({ color: col, transparent: true, opacity: 0.3, blending: THREE.AdditiveBlending,
      depthWrite: false, side: THREE.DoubleSide });
    var m = new THREE.Mesh(new THREE.SphereGeometry(radius, 20, 14), mat);
    m.position.copy(pos); m.scale.setScalar(0.01);
    _fx(m, mat, t || 0.5, true, 0.3);
  }
  function _arcBolt(a, b, col) {
    var pts = [], n = 8, len = a.distanceTo(b);
    for (var i = 0; i <= n; i++) {
      var p = a.clone().lerp(b, i / n);
      if (i > 0 && i < n) p.add(new THREE.Vector3(Math.random() - 0.5, Math.random() - 0.5, Math.random() - 0.5).multiplyScalar(Math.min(8, len * 0.14)));
      pts.push(p);
    }
    var mat = new THREE.LineBasicMaterial({ color: col || 0x99ccff, transparent: true, opacity: 1, blending: THREE.AdditiveBlending, depthWrite: false });
    _fx(new THREE.Line(new THREE.BufferGeometry().setFromPoints(pts), mat), mat, 0.22, false, 1);
  }
  function _fxTick(dt) {
    for (var i = _abFx.length - 1; i >= 0; i--) {
      var f = _abFx[i], t;
      f.age += dt; t = f.age / f.maxAge;
      if (f.grow) f.mesh.scale.setScalar(Math.max(0.01, t));
      f.mat.opacity = f.op * (1 - t);
      if (t >= 1) { scene.remove(f.mesh); f.mesh.geometry.dispose(); f.mat.dispose(); _abFx.splice(i, 1); }
    }
  }
  // Effect damage is a share of the target's hull so it matters at every level
  // (bosses take a tenth of the share). Kills are deferred until it's safe.
  function _hullDmg(e, frac) {
    var ud = e.userData;
    var base = ud.isRemote ? 270 : (ud.maxHp || ud.hp || 100);
    var d = base * frac * (ud.isBoss ? 0.1 : 1);
    ud.hp -= d; flashShield(e);
    if (ud.hp <= 0) _pendingKills.push(e);
    return d;
  }
  function _flushKills() {
    while (_pendingKills.length) {
      var e = _pendingKills.pop(), k = enemies.indexOf(e);
      if (k >= 0 && e.userData.hp <= 0) killEnemy(k);
    }
  }
  function _stun(e, s) { var ud = e.userData; if (ud.isBoss || ud.isRemote) return; ud.stunned = true; ud.stunTimer = Math.max(ud.stunTimer || 0, s); }

  // Bullet side-effects: chill (slow), corrode (burn over 3s), chain lightning
  function _bulletFx(b, hitEnemy, dmg, pos) {
    var hit = [hitEnemy];
    if (b.slow) {
      for (var i = 0; i < enemies.length; i++) {
        var e = enemies[i];
        if (e !== hitEnemy && !(b.area && e.position.distanceTo(pos) < b.area * 1.6)) continue;
        if (e.userData.isBoss) continue;
        e.userData.slowTimer = 1.8; e.userData.slowMult = 1 - b.slow;
      }
    }
    if (b.burn) {
      var ud = hitEnemy.userData, dps = dmg * b.burn / 3;
      ud.venomDps = ud.venomTimer > 0 ? Math.max(ud.venomDps || 0, dps) : dps;
      ud.venomTimer = 3;
    }
    for (var c = 0, from = hitEnemy; c < (b.chain || 0); c++) {
      var best = null, bd = 35;
      for (var j = 0; j < enemies.length; j++) {
        if (hit.indexOf(enemies[j]) >= 0) continue;
        var d = enemies[j].position.distanceTo(from.position);
        if (d < bd) { bd = d; best = enemies[j]; }
      }
      if (!best) break;
      _arcBolt(from.position, best.position, b.col);
      best.userData.hp -= dmg * 0.6; flashShield(best);
      if (best.userData.hp <= 0) _pendingKills.push(best);
      hit.push(best); from = best;
    }
  }

  // What the player's damage intake becomes with the active ability
  function _takeDmg(d) {
    if (_abActive('mirror')) { _mirrorStore += d; return 0; }
    return d * (_abActive('aegis') ? 0.45 : 1);
  }
  function _stasisF() { return _abActive('stasis') ? 0.33 : 1; }
  function _breakCloak() {
    if (!_abActive('cloak')) return;
    _abT = 0; _acx.callout('CLOAK BROKEN', 'miss');
  }
  // Enemy pilots chase the decoy, or your last known position while cloaked
  function _fakePlayer(e) {
    if (_decoy && _decoy.g.position.distanceTo(e.position) < 700) return _decoy;
    if (_abActive('cloak')) return { pos: _cloakGhost, vel: _aiZero };
    return null;
  }
  function _clearAbilityFx() {
    _abFx.forEach(function(f) { scene.remove(f.mesh); f.mesh.geometry.dispose(); f.mat.dispose(); });
    _abFx = [];
    if (_decoy) { scene.remove(_decoy.g); _decoy = null; }
    if (_vortex) { scene.remove(_vortex.g); _vortex = null; }
    if (_skyfall) { if (_skyfall.mark) scene.remove(_skyfall.mark); _skyfall = null; }
    _mirrorStore = 0; _siphonHit = false; _pendingKills = []; _abWas = '';
    _clearWeird();
    document.body.classList.remove('ab-cloak', 'ab-stasis', 'ab-mirror', 'ab-siphon', 'ab-overclock', 'ab-magnetar');
  }
  // Keep a teleport / thrown effect inside the playable space
  function _clampToArena(p) {
    if (_planet) {
      p.y = Math.max(_planet.map.heightAt(p.x, p.z) + 8, Math.min(_planet.map.ceiling - 6, p.y));
      _pushOutOfObstacles(p, 3);
    }
    if (gameMode === 'team' && _teamMapBoundary > 0) {
      var b = _teamMapBoundary - 4;
      p.x = Math.max(-b, Math.min(b, p.x)); p.z = Math.max(-b, Math.min(b, p.z));
    } else if (gameMode !== 'explore' && p.length() > ARENA_R - 35) p.setLength(ARENA_R - 35);
    if (bossRef && bossRef.userData.hitBoxes) _bossPushOut(bossRef, p, 4);
  }

  // ── The stranger ones ─────────────────────────────────────────────────────
  var _rewindLog = [];            // last ~3s of { p, q, hp, t } for Rewind
  var _drones = null;             // Hive Drones: { meshes, t, shotT }
  var _mines = [];                // Mine Wake: { mesh, t }
  var _mineDropT = 0, _abClock = 0;
  var _mineGeo = null, _mineMat = null;

  function _swapTarget(fwd) {
    var t = _acx.state.target;
    if (t && enemies.indexOf(t) >= 0 && !t.userData.isBoss && !t.userData.isRemote && t.position.distanceTo(camera.position) < 400) return t;
    var best = null, bestDot = 0.85;
    enemies.forEach(function(e) {
      if (e.userData.isBoss || e.userData.isRemote) return;
      var d = _abV2.subVectors(e.position, camera.position), L = d.length();
      if (L > 400) return;
      var dot = d.dot(fwd) / (L || 1);
      if (dot > bestDot) { bestDot = dot; best = e; }
    });
    return best;
  }
  function _nearestEnemy(pos, range) {
    var best = null, bd = range;
    for (var i = 0; i < enemies.length; i++) {
      var d = enemies[i].position.distanceTo(pos);
      if (d < bd) { bd = d; best = enemies[i]; }
    }
    return best;
  }

  function _useWeirdAbility(id, fwd) {
    switch (id) {
      case 'rewind': {
        var h = _rewindLog[0];
        if (!h) return;
        _pulseFx(camera.position, 8, 0x66ffee, 0.4);
        camera.position.copy(h.p); camera.quaternion.copy(h.q);
        hp = Math.max(hp, Math.min(maxHp, h.hp));
        flight.ang.set(0, 0, 0);
        _pulseFx(camera.position, 12, 0x66ffee, 0.5);
        _acx.state.eMsls.forEach(function(m) { m.tracking = false; });
        _rewindLog = [];
        break;
      }
      case 'transpose': {
        var t = _swapTarget(fwd);
        if (!t) { _acx.callout('NO TARGET TO SWAP', 'miss'); _abCd = 1; return; }
        var mine = camera.position.clone();
        _pulseFx(mine, 8, 0xff66cc, 0.4); _pulseFx(t.position, 8, 0xff66cc, 0.4);
        _arcBolt(mine, t.position, 0xff66cc);
        camera.position.copy(t.position); _clampToArena(camera.position);
        t.position.copy(mine);
        _stun(t, 1.5);
        _acx.state.eMsls.forEach(function(m) { m.tracking = false; });
        break;
      }
      case 'upheaval': {
        var n = 0;
        enemies.forEach(function(e) {
          if (e.position.distanceTo(camera.position) > 150) return;
          if (!e.userData.isBoss && !e.userData.isRemote) {
            e.position.y += 40;
            if (_planet) e.position.y = Math.min(_planet.map.ceiling - 6, e.position.y);
            _stun(e, 2.5); e.userData._tumble = 2.5;
          }
          _hullDmg(e, 0.08); n++;
          _pulseFx(e.position, 5, 0xffaa33, 0.35);
        });
        _pulseFx(camera.position, 150, 0xffaa33, 0.6);
        if (!n) _acx.callout('NO TARGETS IN RANGE', 'miss');
        break;
      }
      case 'drones': {
        var ms = [];
        for (var i = 0; i < 3; i++) {
          var mat = new THREE.MeshBasicMaterial({ color: 0xffb347 });
          var m = new THREE.Mesh(new THREE.OctahedronGeometry(0.7), mat);
          scene.add(m); ms.push(m);
        }
        _drones = { meshes: ms, t: ABILITIES.drones.dur, shotT: [0, 0.13, 0.26] };
        break;
      }
      case 'sacrifice': {
        hp = Math.max(1, hp - maxHp * 0.3);
        showDamage();
        enemies.forEach(function(e) { if (e.position.distanceTo(camera.position) < 80) { _hullDmg(e, 0.45); _stun(e, 1); } });
        _pulseFx(camera.position, 80, 0xff2244, 0.7);
        explode(camera.position.clone().addScaledVector(fwd, 6), 0xff3344, 70);
        _flashAt(0xff4455, 10, 200, camera.position, 400);
        break;
      }
      case 'mines': _mineDropT = 0; break;
      case 'magnetar': break;
    }
  }

  function _weirdTick(dt) {
    _abClock += dt;
    // Rewind keeps a rolling 3 seconds of where you were
    var r = _rewindLog;
    if (playerRespawning) { _rewindLog = []; return; }
    if (!r.length || _abClock - r[r.length - 1].t > 0.1)
      r.push({ p: camera.position.clone(), q: camera.quaternion.clone(), hp: hp, t: _abClock });
    while (r.length > 1 && _abClock - r[1].t >= 3) r.shift();
    // Enemies flung by Upheaval tumble while stunned
    for (var i = 0; i < enemies.length; i++) {
      var ud = enemies[i].userData;
      if (ud._tumble > 0) { ud._tumble -= dt; enemies[i].rotation.x += dt * 7; enemies[i].rotation.z += dt * 5; }
    }
    // Hive drones orbit you and zap the nearest enemy
    if (_drones) {
      _drones.t -= dt;
      _drones.meshes.forEach(function(m, k) {
        var a = _abClock * 2.4 + k * Math.PI * 2 / 3;
        _abV2.set(Math.cos(a) * 6, 2 + Math.sin(a * 1.7) * 1.2, Math.sin(a) * 6);
        m.position.copy(camera.position).add(_abV2);
        m.rotation.y += dt * 6;
        if ((_drones.shotT[k] -= dt) > 0) return;
        _drones.shotT[k] = 0.4;
        var e = _nearestEnemy(m.position, 160);
        if (!e) return;
        _arcBolt(m.position, e.position, 0xffb347);
        _hullDmg(e, 0.012);
      });
      if (_drones.t <= 0) { _drones.meshes.forEach(function(m) { _pulseFx(m.position, 2, 0xffb347, 0.3); scene.remove(m); m.geometry.dispose(); m.material.dispose(); }); _drones = null; }
    }
    // Mine Wake: drop a mine every 0.35s while active; mines last 20s
    if (_abActive('mines') && (_mineDropT -= dt) <= 0 && _mines.length < 20) {
      _mineDropT = 0.5;
      if (!_mineGeo) { _mineGeo = new THREE.IcosahedronGeometry(1.1, 0); _mineMat = new THREE.MeshBasicMaterial({ color: 0xff3344 }); }
      var mm = new THREE.Mesh(_mineGeo, _mineMat);
      mm.position.copy(camera.position).addScaledVector(_abV.set(0, 0, 1).applyQuaternion(camera.quaternion), 5);
      scene.add(mm); _mines.push({ mesh: mm, t: 20 });
    }
    if (_mineMat) _mineMat.color.setHex(Math.sin(_abClock * 10) > 0 ? 0xff3344 : 0x550a10);
    for (var j = _mines.length - 1; j >= 0; j--) {
      var mn = _mines[j]; mn.t -= dt; mn.mesh.rotation.y += dt * 2;
      var boom = mn.t <= 0, near = _nearestEnemy(mn.mesh.position, 14);
      if (near) {
        enemies.forEach(function(e) { if (e.position.distanceTo(mn.mesh.position) < 18) _hullDmg(e, 0.12); });
        explode(mn.mesh.position, 0xff5533, 30); _pulseFx(mn.mesh.position, 18, 0xff5533, 0.35);
        boom = true;
      }
      if (boom) { scene.remove(mn.mesh); _mines.splice(j, 1); }
    }
    // Magnetar: grab incoming fire within 45m and fling it at the nearest enemy
    if (_abActive('magnetar')) {
      for (var b = eBullets.length - 1; b >= 0; b--) {
        var eb = eBullets[b];
        if (eb.mesh.position.distanceTo(camera.position) > 45) continue;
        var tgt = _nearestEnemy(eb.mesh.position, 300);
        scene.remove(eb.mesh); eBullets.splice(b, 1);
        if (!tgt) continue;
        var dir = new THREE.Vector3().subVectors(tgt.position, camera.position).normalize();
        var pm = new THREE.Mesh(_geoCache.cannon, _getMat(0x66e0ff));
        pm.position.copy(camera.position).addScaledVector(dir, 3);
        pm.quaternion.setFromUnitVectors(_yUp, dir); pm.scale.y = 5;
        scene.add(pm);
        pBullets.push({ mesh: pm, dir: dir, life: 3, spd: 130, dmg: Math.max(12, (eb.dmg || 15) * 1.5),
          pierce: false, pierced: 0, area: 0, col: 0x66e0ff, crit: 0, stun: 0, critMult: 2, homing: false, target: null,
          slow: 0, burn: 0, chain: 0, isPlasma: false, trailTimer: 0 });
      }
      var S2 = _acx.state.eMsls;
      for (var q = S2.length - 1; q >= 0; q--) {
        if (S2[q].mesh.position.distanceTo(camera.position) < 45) { explode(S2[q].mesh.position, 0x66e0ff, 20); scene.remove(S2[q].mesh); S2.splice(q, 1); }
      }
    }
  }
  function _clearWeird() {
    _rewindLog = [];
    if (_drones) { _drones.meshes.forEach(function(m) { scene.remove(m); }); _drones = null; }
    _mines.forEach(function(m) { scene.remove(m.mesh); }); _mines = [];
  }

  function _useNewAbility(id) {
    var fwd = _abV.set(0, 0, -1).applyQuaternion(camera.quaternion);
    if (_WEIRD[id]) { _useWeirdAbility(id, fwd); return; }
    switch (id) {
      case 'blink': {
        _pulseFx(camera.position, 8, 0xaa66ff, 0.35);
        var to = camera.position.clone().addScaledVector(fwd, 70);
        _clampToArena(to);
        camera.position.copy(to);
        _pulseFx(to, 10, 0xaa66ff, 0.4);
        _acx.state.eMsls.forEach(function(m) { m.tracking = false; });
        break;
      }
      case 'triage': {
        hp = Math.min(maxHp, hp + maxHp * 0.25);
        for (var i = 0; i < allies.length; i++) {
          var a = allies[i].userData;
          if (allies[i].position.distanceTo(camera.position) < 150) a.hp = Math.min(a.maxHp, a.hp + a.maxHp * 0.5);
        }
        if (gameMode === 'team') refreshAllyHUD();
        _pulseFx(camera.position, 40, 0x44ff88, 0.7);
        break;
      }
      case 'cloak':
        _cloakGhost.copy(camera.position);
        _acx.state.eMsls.forEach(function(m) { m.tracking = false; });
        break;
      case 'decoy': {
        var g = buildShipFromBuild(build, 0x55ddff, skin).group;
        g.position.copy(camera.position).addScaledVector(fwd, 10);
        var spd = Math.max(26, flight.vel.length());
        var vel = fwd.clone().multiplyScalar(spd);
        g.lookAt(_abV2.copy(g.position).add(vel));
        scene.add(g);
        _decoy = { g: g, pos: g.position, vel: vel, t: ABILITIES.decoy.dur, weave: Math.random() * 6 };
        _pulseFx(g.position, 6, 0x55ddff, 0.4);
        break;
      }
      case 'arc': {
        var near = enemies.filter(function(e) { return e.position.distanceTo(camera.position) < 120; })
          .sort(function(a, b) { return a.position.distanceToSquared(camera.position) - b.position.distanceToSquared(camera.position); })
          .slice(0, 5);
        var from = camera.position.clone().addScaledVector(fwd, 3);
        near.forEach(function(e) { _arcBolt(from, e.position, 0x99ccff); _arcBolt(from, e.position, 0xffffff); _hullDmg(e, 0.22); _stun(e, 1.5); from = e.position; });
        if (!near.length) _acx.callout('NO TARGETS IN RANGE', 'miss');
        _flashAt(0x99ccff, 5, 80, camera.position, 220);
        break;
      }
      case 'mirror': _mirrorStore = 0; break;
      case 'vortex': {
        var vp = camera.position.clone().addScaledVector(fwd, 60);
        _clampToArena(vp);
        var vg = new THREE.Group();
        var core = new THREE.Mesh(new THREE.SphereGeometry(3.2, 20, 14), new THREE.MeshBasicMaterial({ color: 0x050008 }));
        var diskMat = new THREE.MeshBasicMaterial({ color: 0xb066ff, transparent: true, opacity: 0.75, blending: THREE.AdditiveBlending, depthWrite: false, side: THREE.DoubleSide });
        var disk = new THREE.Mesh(new THREE.RingGeometry(4, 11, 48), diskMat);
        var halo = new THREE.Mesh(new THREE.SphereGeometry(80, 24, 16), new THREE.MeshBasicMaterial({ color: 0x8844ff, transparent: true, opacity: 0.05, depthWrite: false, side: THREE.BackSide }));
        disk.rotation.x = Math.PI / 2.4;
        vg.add(core); vg.add(disk); vg.add(halo);
        vg.position.copy(vp); scene.add(vg);
        _vortex = { g: vg, disk: disk, pos: vg.position, t: ABILITIES.vortex.dur };
        break;
      }
      case 'skyfall': {
        var tgt = _acx.state.target && enemies.indexOf(_acx.state.target) >= 0 ? _acx.state.target : null;
        if (!tgt) {
          var bestDot = 0.9;
          enemies.forEach(function(e) {
            var d = _abV2.subVectors(e.position, camera.position), L = d.length();
            if (L > 600) return;
            var dot = d.dot(fwd) / (L || 1);
            if (dot > bestDot) { bestDot = dot; tgt = e; }
          });
        }
        var mark = new THREE.Mesh(new THREE.RingGeometry(10, 12, 40), new THREE.MeshBasicMaterial({ color: 0xff3344, transparent: true, opacity: 0.8, side: THREE.DoubleSide, depthWrite: false }));
        mark.rotation.x = -Math.PI / 2;
        var sp = tgt ? tgt.position.clone() : camera.position.clone().addScaledVector(fwd, 150);
        mark.position.copy(sp); scene.add(mark);
        _skyfall = { target: tgt, pos: sp, t: 1.5, mark: mark };
        _acx.callout(tgt ? 'TARGET MARKED' : 'STRIKE MARKED', 'kill');
        break;
      }
    }
  }

  var _WEIRD = { rewind: 1, transpose: 1, upheaval: 1, drones: 1, sacrifice: 1, mines: 1, magnetar: 1 };
  function _newAbilityTick(dt) {
    _fxTick(dt);
    _weirdTick(dt);
    var id = ability ? ability.id : '';
    // Ending effects
    if (_abWas === 'mirror' && !_abActive('mirror')) {
      var frac = Math.min(0.45, 0.1 + _mirrorStore / Math.max(1, maxHp) * 0.8);
      enemies.forEach(function(e) { if (e.position.distanceTo(camera.position) < 60) _hullDmg(e, frac); });
      _pulseFx(camera.position, 60, 0xccf6ff, 0.6);
      _flashAt(0xccf6ff, 6, 120, camera.position, 260);
      _mirrorStore = 0;
    }
    _abWas = _abT > 0 ? id : '';
    // Siphon: rebuild hull while your guns are connecting
    // (each hit keeps it flowing for 0.4s, so a steady stream of fire heals steadily)
    if (_siphonHit) _siphonT = 0.4;
    if (_abActive('siphon') && _siphonT > 0) hp = Math.min(maxHp, hp + maxHp * 0.06 * dt);
    _siphonT -= dt; _siphonHit = false;
    // Cloak breaks as soon as you fire
    if (_firing && _abActive('cloak')) _breakCloak();
    // Decoy flies on with a gentle weave, flickering
    if (_decoy) {
      _decoy.t -= dt; _decoy.weave += dt;
      _decoy.pos.addScaledVector(_decoy.vel, dt);
      _decoy.pos.y += Math.sin(_decoy.weave * 1.7) * 4 * dt;
      _clampToArena(_decoy.pos);
      _decoy.g.visible = Math.random() > 0.08;
      if (_decoy.t <= 0) { _pulseFx(_decoy.pos, 6, 0x55ddff, 0.4); scene.remove(_decoy.g); _decoy = null; }
    }
    // Vortex: drag enemies in and grind them
    if (_vortex) {
      _vortex.t -= dt;
      _vortex.disk.rotation.z += dt * 4;
      for (var i = 0; i < enemies.length; i++) {
        var e = enemies[i], d = e.position.distanceTo(_vortex.pos);
        if (d > 80) continue;
        if (!e.userData.isBoss && !e.userData.isRemote && d > 4)
          e.position.addScaledVector(_abV2.subVectors(_vortex.pos, e.position).normalize(), (12 + 30 * (1 - d / 80)) * dt);
        e.userData.hp -= (e.userData.isRemote ? 270 : e.userData.maxHp || 100) * 0.06 * dt * (e.userData.isBoss ? 0.1 : 1);
        if (e.userData.hp <= 0) _pendingKills.push(e);
      }
      if (_vortex.t <= 0) { _pulseFx(_vortex.pos, 30, 0xb066ff, 0.5); scene.remove(_vortex.g); _vortex = null; }
    }
    // Skyfall: follow the marked target, then strike
    if (_skyfall) {
      _skyfall.t -= dt;
      if (_skyfall.target && enemies.indexOf(_skyfall.target) >= 0) _skyfall.pos.copy(_skyfall.target.position);
      _skyfall.mark.position.copy(_skyfall.pos);
      _skyfall.mark.scale.setScalar(0.6 + 0.4 * Math.abs(Math.sin(_skyfall.t * 9)));
      if (_skyfall.t <= 0) {
        var p = _skyfall.pos;
        var bm = new THREE.MeshBasicMaterial({ color: 0xffeecc, transparent: true, opacity: 0.9, blending: THREE.AdditiveBlending, depthWrite: false });
        var beam = new THREE.Mesh(new THREE.CylinderGeometry(4, 6, 500, 16, 1, true), bm);
        beam.position.set(p.x, p.y + 250, p.z);
        _fx(beam, bm, 0.6, false, 0.9);
        _pulseFx(p, 25, 0xffaa55, 0.6);
        explode(p, 0xffaa44, 60);
        _flashAt(0xffddaa, 9, 200, p, 400);
        enemies.forEach(function(e) {
          var d = e.position.distanceTo(p);
          if (e === _skyfall.target) _hullDmg(e, 0.35);
          else if (d < 25) _hullDmg(e, 0.2);
        });
        scene.remove(_skyfall.mark); _skyfall = null;
      }
    }
    // Screen tints
    var b = document.body.classList;
    b.toggle('ab-cloak', _abActive('cloak'));
    b.toggle('ab-stasis', _abActive('stasis'));
    b.toggle('ab-mirror', _abActive('mirror'));
    b.toggle('ab-siphon', _abActive('siphon'));
    b.toggle('ab-overclock', _abActive('overclock'));
    b.toggle('ab-magnetar', _abActive('magnetar'));
    _flushKills();
  }

  function useAbility() {
    if (!ability || gameState !== 'playing' || playerRespawning || _abCd > 0) return;
    _abCd = abilityCd || ability.cd;
    _abT  = ability.dur;
    switch (ability.id) {
      case 'cryo':      heat = 0; overheated = false; break;
      case 'emp':       _empPulse(45); break;
      case 'cataclysm': _empPulse(30); _useNewAbility('skyfall'); break;
      default:          _useNewAbility(ability.id);
    }
    _muzzleFlash(0x88ddff, 10, 30, 160);
    _refreshAbilityHUD();
  }

  function _abilityTick(dt) {
    if (_abCd > 0) _abCd = Math.max(0, _abCd - dt);
    if (_abT > 0) {
      if (ability && ability.id === 'repair') hp = Math.min(maxHp, hp + maxHp * 0.30 / ability.dur * Math.min(dt, _abT));
      _abT = Math.max(0, _abT - dt);
    }
    _newAbilityTick(dt);
    _refreshAbilityHUD();
  }

  function _refreshAbilityHUD() {
    var el = document.getElementById('ability-hud');
    if (!el) return;
    if (!ability) { el.style.display = 'none'; return; }
    el.style.display = '';
    var state = _abT > 0 ? 'ACTIVE ' + Math.ceil(_abT) + 's' : (_abCd > 0 ? Math.ceil(_abCd) + 's' : 'READY');
    var key = ability.id + '|' + state;
    if (key === _abHudKey) return;
    _abHudKey = key;
    document.getElementById('ability-icon').textContent  = ability.icon;
    document.getElementById('ability-name').textContent  = ability.name;
    document.getElementById('ability-state').textContent = state === 'READY' ? (hasTouchScreen ? 'READY' : '[G] READY') : state;
    el.classList.toggle('ab-ready',  _abCd <= 0);
    el.classList.toggle('ab-active', _abT > 0);
  }

  // ── Shared combat scaling ──────────────────────────────────────────────────
  // Player damage grows 8% per wave/sector. This replaced a flat +3-per-projectile
  // bonus that favoured many-pellet weapons (an 8-way spread got it 8 times).
  function _dmgScale() {
    var s = 1 + 0.08 * Math.max(0, wave - 1);
    if (_abActive('overdrive')) s *= 1.35;
    return s;
  }
  function _heatGainMult() {
    if (_abActive('overdrive')) return 0;
    var m = _chActive ? _chMods.heatMult : 1;
    if (_abActive('cryo')) m *= 0.5;
    if (_abActive('overclock')) m *= 0.7;
    return m * heatOutMult;                // core output: high output heats slower
  }
  function _coolRate() {
    return HEAT_COOL * coolMult * (_chActive ? _chMods.coolingMult : 1) * (_abActive('cryo') ? 2.5 : 1);
  }

  // ══════════════════════════════════════════════════════════════════════════
  // ── TRAINING MODE ─────────────────────────────────────────────────────────
  // ══════════════════════════════════════════════════════════════════════════

  var TRAINING_CHAPTERS = [
    { name:'FUNDAMENTALS',  courses:[0,1,2,3,4]   },
    { name:'ACCURACY',      courses:[5,6,7,8,9]   },
    { name:'HEAT CONTROL',  courses:[10,11,12,13,14] },
    { name:'EVASION',       courses:[15,16,17,18,19] },
    { name:'KILL CHAINS',   courses:[20,21,22,23,24] },
    { name:'SHIP MASTERY',  courses:[25,26,27,28,29] },
    { name:'ADV EVASION',   courses:[30,31,32,33,34] },
    { name:'MULTI-TARGET',  courses:[35,36,37,38,39] },
    { name:'SPEED',         courses:[40,41,42,43,44] },
    { name:'ELITE',         courses:[45,46,47,48,49] },
  ];

  var TRAINING_COURSES = [
    // Fundamentals
    { name:'FIRST CONTACT',   icon:'◎', theme:'kill',     desc:'Aim and eliminate basic targets.' },
    { name:'SHARPSHOOTER',    icon:'✦', theme:'accuracy', desc:'Develop precise aim and trigger control.' },
    { name:'HEAT BASICS',     icon:'▲', theme:'heat',     desc:'Manage your weapon\'s heat system.' },
    { name:'STAY ALIVE',      icon:'◇', theme:'nodamage', desc:'Prioritise survival over aggression.' },
    { name:'CLEAN SWEEP',     icon:'◈', theme:'kill',     desc:'Eliminate threats efficiently.' },
    // Accuracy
    { name:'POINT BLANK',     icon:'◉', theme:'accuracy', desc:'Master close-range engagements.' },
    { name:'LONG RANGE',      icon:'⊕', theme:'accuracy', desc:'Land shots on distant moving targets.' },
    { name:'MOVING SHOT',     icon:'↗', theme:'accuracy', desc:'Maintain accuracy while in motion.' },
    { name:'RAPID FIRE',      icon:'≋', theme:'accuracy', desc:'Switch targets and fire quickly.' },
    { name:'DEAD EYE',        icon:'⊙', theme:'accuracy', desc:'Accuracy under pressure.' },
    // Heat Control
    { name:'COOL HAND',       icon:'❄', theme:'heat',     desc:'Fire without overheating.' },
    { name:'BURST FIRE',      icon:'↯', theme:'heat',     desc:'Controlled burst techniques.' },
    { name:'RECOVERY',        icon:'⟳', theme:'heat',     desc:'Recover quickly from overheat.' },
    { name:'SUSTAINED FIRE',  icon:'∞', theme:'heat',     desc:'Maintain continuous fire efficiently.' },
    { name:'HEAT MASTER',     icon:'★', theme:'heat',     desc:'Combine accuracy and heat management.' },
    // Evasion
    { name:'SIDESTEP',        icon:'↔', theme:'nodamage', desc:'Learn basic dodging fundamentals.' },
    { name:'KEEP MOVING',     icon:'⟿', theme:'nodamage', desc:'Stay mobile to avoid incoming fire.' },
    { name:'COUNTER STRIKE',  icon:'↺', theme:'nodamage', desc:'Dodge then immediately counter-attack.' },
    { name:'WEAVE & FIRE',    icon:'∿', theme:'nodamage', desc:'Attack while maintaining evasive movement.' },
    { name:'GHOST MODE',      icon:'◌', theme:'nodamage', desc:'Take zero damage through full engagement.' },
    // Kill Chains
    { name:'FIRST BLOOD',     icon:'▸', theme:'streak',   desc:'Chain kills without breaking momentum.' },
    { name:'DOUBLE TAP',      icon:'▸▸',theme:'streak',   desc:'Eliminate pairs in rapid succession.' },
    { name:'TRIPLE THREAT',   icon:'▶', theme:'streak',   desc:'Three kills without stopping.' },
    { name:'KILLSTREAK',      icon:'⚡', theme:'streak',   desc:'Maintain a kill streak under fire.' },
    { name:'RAMPAGE',         icon:'☄', theme:'streak',   desc:'Extended kill chain with no breaks.' },
    // Ship Mastery
    { name:'HEAVY CLASS',     icon:'⬡', theme:'kill',     desc:'Master slow but powerful heavy weapons.' },
    { name:'RAPID CLASS',     icon:'⬡', theme:'accuracy', desc:'Rapid-fire ships demand constant accuracy.' },
    { name:'HUNTER CLASS',    icon:'⬡', theme:'kill',     desc:'Homing weapons demand proper positioning.' },
    { name:'BEAM CLASS',      icon:'⬡', theme:'heat',     desc:'Sustained beam and heat discipline.' },
    { name:'ELITE CLASS',     icon:'⬡', theme:'streak',   desc:'Legendary ships in peak conditions.' },
    // Advanced Evasion
    { name:'BULLET DANCE',    icon:'◊', theme:'nodamage', desc:'Weave through dense enemy fire.' },
    { name:'ZERO TOLERANCE',  icon:'○', theme:'nodamage', desc:'Perfect evasion across multiple waves.' },
    { name:'CROSSFIRE',       icon:'✕', theme:'nodamage', desc:'Survive overlapping fields of fire.' },
    { name:'ORBIT',           icon:'⊛', theme:'nodamage', desc:'Circle strafing technique.' },
    { name:'UNTOUCHABLE',     icon:'◯', theme:'nodamage', desc:'Survive overwhelming force unscathed.' },
    // Multi-Target
    { name:'PRIORITY',        icon:'◈', theme:'kill',     desc:'Eliminate priority targets first.' },
    { name:'CROWD CONTROL',   icon:'⊞', theme:'kill',     desc:'Manage large numbers of threats.' },
    { name:'SUPPRESSION',     icon:'▣', theme:'kill',     desc:'Keep enemy numbers under control.' },
    { name:'BATTLE RHYTHM',   icon:'≈', theme:'accuracy', desc:'Accuracy while juggling targets.' },
    { name:'OMEGA DRILL',     icon:'Ω', theme:'streak',   desc:'Advanced multi-target chain combat.' },
    // Speed
    { name:'QUICK DRAW',      icon:'▶', theme:'kill',     desc:'First kill as fast as possible.' },
    { name:'TIME ATTACK',     icon:'◷', theme:'kill',     desc:'Kill many targets quickly.' },
    { name:'BLITZ',           icon:'⚡', theme:'kill',     desc:'Clear entire waves at maximum speed.' },
    { name:'SPRINT',          icon:'↠', theme:'streak',   desc:'High kill rate sustained over time.' },
    { name:'VELOCITY',        icon:'⟹', theme:'accuracy', desc:'Maximum accuracy at maximum speed.' },
    // Elite
    { name:'IRON WILL',       icon:'⬥', theme:'nodamage', desc:'Near-perfect survival vs elite enemies.' },
    { name:'LETHAL FORCE',    icon:'⬦', theme:'kill',     desc:'Maximum kill efficiency vs hardened targets.' },
    { name:'ENDURANCE',       icon:'⬧', theme:'kill',     desc:'Sustained combat against relentless enemies.' },
    { name:'PERFECT FORM',    icon:'◆', theme:'accuracy', desc:'Elite accuracy under maximum pressure.' },
    { name:'GRANDMASTER',     icon:'★', theme:'streak',   desc:'The ultimate test. All skills. No mercy.' },
  ];

  // Training progress: array of 500 booleans (true = passed)
  var _trainingProgress = [];
  var _trainingLesson   = null;  // active lesson object (set by startTrainingLesson)
  var _trCIdx           = 0;     // current course index
  var _trLIdx           = 0;     // current lesson index
  var _trKills          = 0;
  var _trShotsFired     = 0;
  var _trShotsHit       = 0;
  var _trDmgTaken       = 0;
  var _trStreak         = 0;     // kills without damage this lesson
  var _trMaxHeatReached = 0;
  var _trFailed         = false;

  function _trProgressKey(cIdx, lIdx) { return cIdx * 10 + lIdx; }

  function _trIsPassed(cIdx, lIdx) {
    return !!_trainingProgress[_trProgressKey(cIdx, lIdx)];
  }

  function _trCourseComplete(cIdx) {
    var done = 0;
    for (var i = 0; i < 10; i++) { if (_trIsPassed(cIdx, i)) done++; }
    return done;
  }

  function _trCourseUnlocked(cIdx) {
    if (cIdx === 0) return true;
    return _trCourseComplete(cIdx - 1) >= 7;
  }

  function _trLessonUnlocked(cIdx, lIdx) {
    if (!_trCourseUnlocked(cIdx)) return false;
    if (lIdx === 0) return true;
    return _trIsPassed(cIdx, lIdx - 1);
  }

  function openTraining() {
    homeEl.style.display = 'none';
    document.getElementById('training-screen').style.display = 'flex';
    renderTrainingHub();
  }

  function closeTraining() {
    document.getElementById('training-screen').style.display = 'none';
    homeEl.style.display = '';
    updateHomeInfo();
  }

  function renderTrainingHub() {
    var total = 0;
    for (var i = 0; i < 500; i++) { if (_trainingProgress[i]) total++; }
    document.getElementById('tr-total-prog').textContent = total + ' / 500 LESSONS COMPLETE';

    var html = '';
    TRAINING_CHAPTERS.forEach(function(ch) {
      html += '<div class="training-chapter-label">' + ch.name + '</div>';
      html += '<div class="training-grid">';
      ch.courses.forEach(function(ci) {
        var c    = TRAINING_COURSES[ci];
        var done = _trCourseComplete(ci);
        var locked = !_trCourseUnlocked(ci);
        var cls  = locked ? 'course-card locked' : done === 10 ? 'course-card done' : 'course-card';
        var stars = '';
        for (var s = 0; s < 10; s++) stars += _trIsPassed(ci, s) ? '★' : '☆';
        html += '<div class="' + cls + '" data-ci="' + ci + '">' +
          '<div class="course-num">' + (ci+1) + '</div>' +
          '<div class="course-icon">' + c.icon + '</div>' +
          '<div class="course-name">' + c.name + '</div>' +
          '<div class="course-stars">' + done + '/10</div>' +
          '</div>';
      });
      html += '</div>';
    });
    document.getElementById('tr-course-grid').innerHTML = html;

    document.getElementById('tr-course-grid').onclick = function(e) {
      var card = e.target.closest('[data-ci]');
      if (!card) return;
      var ci = parseInt(card.dataset.ci);
      if (!_trCourseUnlocked(ci)) return;
      openCourseDetail(ci);
    };
  }

  function openCourseDetail(ci) {
    var c = TRAINING_COURSES[ci];
    document.getElementById('tcd-icon').textContent = c.icon;
    document.getElementById('tcd-name').textContent = c.name;
    document.getElementById('tcd-desc').textContent = c.desc;

    var html = '';
    for (var li = 0; li < 10; li++) {
      var lesson  = _trainingLesson_gen(ci, li);
      var passed  = _trIsPassed(ci, li);
      var unlocked = _trLessonUnlocked(ci, li);
      var cls  = !unlocked ? 'lesson-row lesson-locked' : passed ? 'lesson-row lesson-done' : 'lesson-row';
      html += '<div class="' + cls + '" data-li="' + li + '">' +
        '<div class="lesson-num">' + (li+1) + '</div>' +
        '<div class="lesson-title">' + lesson.title + '</div>' +
        '<div class="lesson-star">' + (passed ? '★' : unlocked ? '☆' : '🔒') + '</div>' +
        '</div>';
    }
    document.getElementById('tcd-lessons').innerHTML = html;
    document.getElementById('tcd-lessons').onclick = function(e) {
      var row = e.target.closest('[data-li]');
      if (!row) return;
      var li = parseInt(row.dataset.li);
      if (!_trLessonUnlocked(ci, li)) return;
      openLessonIntro(ci, li);
    };

    document.getElementById('training-screen').style.display = 'none';
    document.getElementById('training-course-detail').style.display = 'flex';
    document.getElementById('training-course-detail').style.flexDirection = 'column';
    document.getElementById('training-course-detail').style.alignItems = 'center';
  }

  function openLessonIntro(ci, li) {
    var chIdx = Math.floor(ci / 5);
    var lesson = _trainingLesson_gen(ci, li);
    document.getElementById('ti-chapter').textContent  = 'CHAPTER · ' + TRAINING_CHAPTERS[chIdx].name;
    document.getElementById('ti-num').textContent      = 'COURSE ' + (ci+1) + ' · LESSON ' + (li+1) + ' OF 10';
    document.getElementById('ti-title').textContent    = lesson.title;
    document.getElementById('ti-obj').textContent      = lesson.instruction;
    document.getElementById('ti-hint').textContent     = lesson.hint;
    _trCIdx = ci; _trLIdx = li;
    document.getElementById('training-course-detail').style.display = 'none';
    document.getElementById('training-intro').style.display = 'flex';
  }

  // Rename the function to avoid collision with the variable
  function _trainingLesson_gen(cIdx, lIdx) {
    var course = TRAINING_COURSES[cIdx];
    var t      = (cIdx * 10 + lIdx) / 499;
    var tt     = t;
    var cfg = {
      hp:        Math.floor(400 + tt * 12000),
      speed:     6  + tt * 16,
      fireInt:   Math.max(0.5, 2.2 - tt * 1.5),
      fireDmg:   Math.floor(8  + tt * 55),
      fireSpd:   35 + tt * 35,
      fireSpread:0.28 - tt * 0.22,
      count:1,
      col:  TIER_DATA[Math.min(Math.floor(tt*7),6)].col,
      emit: TIER_DATA[Math.min(Math.floor(tt*7),6)].emit,
      fireCol: TIER_DATA[Math.min(Math.floor(tt*7),6)].fireCol,
      tierName: TRAINING_COURSES[cIdx].name,
      reward:0,
    };
    var lesson = { cIdx:cIdx, lIdx:lIdx, cfg:cfg, theme:course.theme };
    switch (course.theme) {
      case 'kill':
        var n = 3 + lIdx * 2;
        lesson.title='ELIMINATE '+n+' TARGETS'; lesson.instruction='Destroy '+n+' enemy ships.';
        lesson.hint = lIdx<4?'Aim for the centre of the enemy.':'Lead moving targets.';
        lesson.goal=n; break;
      case 'accuracy':
        var acc=45+lIdx*5; var minS=8+lIdx*4;
        lesson.title=acc+'% ACCURACY'; lesson.instruction='Fire at least '+minS+' shots and hit '+acc+'% of them.';
        lesson.hint='Short controlled bursts land more reliably than holding fire.';
        lesson.goal=acc; lesson.minShots=minS; break;
      case 'heat':
        var maxH=85-lIdx*5; var hk=2+lIdx*2;
        lesson.title='HEAT UNDER '+maxH+'%'; lesson.instruction='Kill '+hk+' enemies without heat exceeding '+maxH+'%.';
        lesson.hint='Release fire briefly to let heat drop. Short bursts are key.';
        lesson.goal=hk; lesson.maxHeat=maxH; break;
      case 'nodamage':
        var nk=2+lIdx*2;
        lesson.title='TAKE NO DAMAGE'; lesson.instruction='Destroy '+nk+' enemies without being hit once.';
        lesson.hint='Watch the enemy muzzle flash — dodge as soon as they fire.';
        lesson.goal=nk; break;
      case 'streak':
        var sk=2+Math.floor(lIdx*1.2);
        lesson.title=sk+'-KILL STREAK'; lesson.instruction='Kill '+sk+' enemies in a row without taking damage.';
        lesson.hint='Kill fast so enemies have less time to shoot back.';
        lesson.goal=sk; break;
    }
    return lesson;
  }

  // ── Training Theory / Field Manual ──────────────────────────────────────────

  var TRAINING_THEORY_CONTENT = {
    kill: {
      name: 'TARGET ELIMINATION',
      concept: [
        'Every engagement begins with the same challenge — closing the gap between your crosshair and the enemy hull. Experienced pilots read the enemy movement <b>pattern</b> before firing. Reactionary spray wastes ammunition and telegraphs your position.',
        'The core technique is called <b>track-and-burst</b>: follow the target\'s trajectory with your crosshair for 0.3–0.5 seconds before committing to fire. Your brain extrapolates where the ship will be. Then deliver a short, controlled burst into that predicted space — not where the enemy is now, but where it will be.',
        'Against stationary or slow enemies, aim directly for centre mass. As targets get faster and more erratic, lead them by 1–2 ship-lengths ahead of their direction of travel.'
      ],
      principles: [
        { text: 'Track before firing — observe the pattern, then predict the path' },
        { text: 'Lead moving targets — fire slightly ahead of where they are going' },
        { text: 'Short bursts land more reliably than holding the trigger' },
        { text: 'Closer range = smaller lead needed; long range = lead more' }
      ]
    },
    accuracy: {
      name: 'PRECISION FIRE',
      concept: [
        'Accuracy is not about firing as many shots as possible — it is about firing fewer shots that actually connect. The Mark 1 cannon has a slight spread that worsens the longer you hold the trigger continuously. Each new burst <b>resets the spread</b> to its tightest setting.',
        'The <b>burst-pause-burst</b> method is the foundation of precision shooting. Fire for 0.2–0.4 seconds, pause briefly to let heat drop and your reticle settle, then fire again. This technique keeps shots grouped tight while simultaneously managing heat.',
        'Distance matters significantly. Up close, spread is forgiving. At long range, even a small deviation causes a miss. Either close the gap before engaging or accept that longer-range fights demand smaller, more deliberate bursts.'
      ],
      principles: [
        { text: 'Never hold fire continuously — burst, pause, burst' },
        { text: 'Let your crosshair settle over the target before pulling the trigger' },
        { text: 'Close range forgives spread; at long range, every miss counts' },
        { text: 'Patience beats aggression — one clean hit beats three misses' }
      ]
    },
    heat: {
      name: 'HEAT MANAGEMENT',
      concept: [
        'Your cannons generate heat with every shot. If heat reaches 100%, the weapons lock out completely — leaving you defenceless for several seconds while the system force-cools. This is called an <b>overheat</b>, and it is the leading cause of avoidable pilot deaths.',
        'Heat management is about maintaining a sustainable <b>fire-cool cycle</b>. Fire a burst, release the trigger to allow passive cooling, then fire again. The cooling rate is fast enough that brief pauses between bursts keep heat well within safe limits across an entire engagement.',
        'Higher difficulty enemies require more shots to kill. Longer engagements generate more heat per fight. Experienced pilots dial back aggression at distance — where hit rates are lower — to avoid wasting heat on misses.'
      ],
      principles: [
        { text: 'Watch the heat bar — never let it reach 100%' },
        { text: 'Release fire briefly between bursts to cool passively' },
        { text: 'Misses waste heat for nothing — accuracy and heat management are linked' },
        { text: 'Plan ahead: heavy targets need sustained fire, so start each fight cooler' }
      ]
    },
    nodamage: {
      name: 'EVASIVE MANEUVERS',
      concept: [
        'Taking damage is almost always preventable. Enemy ships follow predictable fire patterns — they aim at your <b>current position</b>, not where you are moving to. Moving unpredictably makes you extremely difficult to hit.',
        'The <b>dodge-and-return</b> technique: watch the enemy\'s muzzle flash (the moment they fire), sidestep the incoming projectile, then immediately return fire while the enemy is in their reload cycle. Their reload window is your window.',
        'Never move in straight lines. Strafing left-right, varying altitude, and mixing movement patterns forces the enemy AI to constantly recalculate its aim. Pilots who move predictably in arcs are as easy to hit as stationary targets.'
      ],
      principles: [
        { text: 'Watch for the muzzle flash — it signals a bullet is incoming' },
        { text: 'Move off-axis the moment they fire — do not wait' },
        { text: 'Never repeat the same dodge pattern twice in a row' },
        { text: 'Their reload time is your opening — return fire immediately after dodging' }
      ]
    },
    streak: {
      name: 'KILL CHAINS',
      concept: [
        'A kill streak requires eliminating multiple enemies consecutively without sustaining damage. The challenge is not individual combat — it is maintaining aggression and safety simultaneously across rapid sequential engagements.',
        'Apply the <b>chain engagement</b> doctrine: do not celebrate a kill. The moment an enemy dies, immediately acquire the next target and engage. Hesitation lets the next enemy settle into a firing solution on you. Speed and forward momentum are your best protection.',
        'Target prioritisation matters. Engage the enemy furthest from firing (lowest immediate threat) or the one closest to you (easiest hit first). The one already shooting at you is last — by then, the others are already dead and you can focus fully.'
      ],
      principles: [
        { text: 'Kill fast — every second of hesitation gives the next enemy a shot at you' },
        { text: 'Keep moving between kills — being stationary makes you an easy target' },
        { text: 'Prioritise targets: closest or least dangerous enemy first' },
        { text: 'Stay aggressive — hesitation breaks the chain' }
      ]
    }
  };

  // ── Demo canvas engine ───────────────────────────────────────────────────────

  var _demoRAF = null;
  var _demoTheme = null;
  var _demoT = 0;
  var _demoLastMs = 0;

  function _startDemoCanvas(theme) {
    _stopDemoCanvas();
    var canvas = document.getElementById('tt-demo-canvas');
    if (!canvas) return;
    var ctx = canvas.getContext('2d');
    _demoTheme = theme;
    _demoT = 0;
    _demoLastMs = performance.now();
    function _tick() {
      var now = performance.now();
      _demoT += (now - _demoLastMs) / 1000;
      _demoLastMs = now;
      _demoRender(ctx, canvas.width, canvas.height);
      _demoRAF = requestAnimationFrame(_tick);
    }
    _demoRAF = requestAnimationFrame(_tick);
  }

  function _stopDemoCanvas() {
    if (_demoRAF) { cancelAnimationFrame(_demoRAF); _demoRAF = null; }
  }

  // helpers
  function _dC_bg(ctx, W, H) {
    ctx.fillStyle = '#00040e';
    ctx.fillRect(0, 0, W, H);
    ctx.strokeStyle = 'rgba(0,70,110,0.1)';
    ctx.lineWidth = 0.5;
    for (var x = 0; x < W; x += 48) { ctx.beginPath(); ctx.moveTo(x,0); ctx.lineTo(x,H); ctx.stroke(); }
    for (var y = 0; y < H; y += 48) { ctx.beginPath(); ctx.moveTo(0,y); ctx.lineTo(W,y); ctx.stroke(); }
  }
  function _dC_ship(ctx, x, y, ang, col, sz) {
    ctx.save(); ctx.translate(x,y); ctx.rotate(ang);
    ctx.fillStyle = col; ctx.shadowColor = col; ctx.shadowBlur = 14;
    ctx.beginPath(); ctx.moveTo(0,-sz); ctx.lineTo(-sz*0.55,sz*0.9); ctx.lineTo(0,sz*0.45); ctx.lineTo(sz*0.55,sz*0.9); ctx.closePath(); ctx.fill();
    ctx.restore();
  }
  function _dC_enemy(ctx, x, y, col, sz, alive) {
    if (!alive) return;
    ctx.save(); ctx.translate(x,y);
    ctx.fillStyle = col; ctx.shadowColor = col; ctx.shadowBlur = 10;
    ctx.beginPath(); ctx.moveTo(0,-sz); ctx.lineTo(sz*0.7,0); ctx.lineTo(0,sz); ctx.lineTo(-sz*0.7,0); ctx.closePath(); ctx.fill();
    ctx.restore();
  }
  function _dC_bullet(ctx, x, y, col, trail) {
    if (trail) {
      ctx.fillStyle = col.replace(')', ',0.25)').replace('rgb','rgba');
      ctx.beginPath(); ctx.arc(x-trail.dx*0.4, y-trail.dy*0.4, 2, 0, Math.PI*2); ctx.fill();
    }
    ctx.fillStyle = col; ctx.shadowColor = col; ctx.shadowBlur = 8;
    ctx.beginPath(); ctx.arc(x, y, 3, 0, Math.PI*2); ctx.fill();
  }
  function _dC_explode(ctx, x, y, life) {
    var r = life * 22; var a = 1-life;
    ctx.strokeStyle = 'rgba(255,160,0,'+a+')'; ctx.lineWidth = 2;
    ctx.shadowColor = 'rgba(255,100,0,'+a+')'; ctx.shadowBlur = 16;
    ctx.beginPath(); ctx.arc(x,y,r,0,Math.PI*2); ctx.stroke();
    ctx.fillStyle = 'rgba(255,60,0,'+(a*0.35)+')';
    ctx.beginPath(); ctx.arc(x,y,r*0.55,0,Math.PI*2); ctx.fill();
  }
  function _dC_text(ctx, x, y, txt, col, a) {
    ctx.save(); ctx.globalAlpha = a; ctx.fillStyle = col; ctx.shadowColor = col; ctx.shadowBlur = 10;
    ctx.font = 'bold 10px "Courier New",monospace'; ctx.textAlign = 'center';
    ctx.fillText(txt, x, y); ctx.restore();
  }
  function _dC_heatBar(ctx, x, y, w, h, frac) {
    ctx.fillStyle = 'rgba(0,0,0,0.5)'; ctx.fillRect(x,y,w,h);
    var col = frac>0.8 ? '#ff3333' : frac>0.6 ? '#ffaa00' : '#00ccff';
    ctx.fillStyle = col; ctx.shadowColor = col; ctx.shadowBlur = 6;
    ctx.fillRect(x, y, w*frac, h);
    ctx.strokeStyle = 'rgba(255,255,255,0.18)'; ctx.lineWidth = 1; ctx.strokeRect(x,y,w,h);
    ctx.fillStyle = '#ffffff44'; ctx.font = '8px monospace'; ctx.textAlign = 'left';
    ctx.fillText('HEAT', x, y-3);
    ctx.textAlign = 'right'; ctx.fillText(Math.round(frac*100)+'%', x+w, y-3);
    ctx.shadowBlur = 0;
  }

  function _demoRender(ctx, W, H) {
    _dC_bg(ctx, W, H);
    var label = '';
    switch(_demoTheme) {
      case 'kill':     label = _demoKill(ctx, W, H, _demoT); break;
      case 'accuracy': label = _demoAccuracy(ctx, W, H, _demoT); break;
      case 'heat':     label = _demoHeat(ctx, W, H, _demoT); break;
      case 'nodamage': label = _demoNoDamage(ctx, W, H, _demoT); break;
      case 'streak':   label = _demoStreak(ctx, W, H, _demoT); break;
    }
    var el = document.getElementById('tt-demo-anim-label');
    if (el && el.textContent !== label) el.textContent = label;
  }

  function _demoKill(ctx, W, H, t) {
    var loop = 5.0, tc = t % loop;
    var px = W/2, py = H-38;
    // enemy drifts left
    var ex = W*0.78 + (-50) * Math.min(tc/1.4, 1), ey = H*0.24;
    var ang = Math.atan2(ex-px, -(ey-py));
    _dC_ship(ctx, px, py, ang, '#00ddff', 13);
    if (tc < 2.4) _dC_enemy(ctx, ex, ey, '#ff4444', 12, true);
    // tracking crosshair
    if (tc > 0.5 && tc < 2.0) {
      var trk = Math.min((tc-0.5)/0.9, 1);
      var chx = px+(ex-px)*trk, chy = py+(ey-py)*trk;
      ctx.save(); ctx.strokeStyle = 'rgba(0,220,255,0.7)'; ctx.lineWidth = 1.5;
      ctx.shadowColor = '#00ddff'; ctx.shadowBlur = 8;
      ctx.beginPath(); ctx.moveTo(chx-10,chy); ctx.lineTo(chx+10,chy); ctx.stroke();
      ctx.beginPath(); ctx.moveTo(chx,chy-10); ctx.lineTo(chx,chy+10); ctx.stroke();
      ctx.beginPath(); ctx.arc(chx,chy,8,0,Math.PI*2); ctx.stroke();
      if (tc > 1.0) {
        ctx.strokeStyle = 'rgba(0,220,255,0.15)'; ctx.setLineDash([4,6]); ctx.lineWidth = 1;
        ctx.beginPath(); ctx.moveTo(px,py); ctx.lineTo(ex+12,ey); ctx.stroke();
        ctx.setLineDash([]);
      }
      ctx.restore();
    }
    // bullet
    if (tc >= 1.6 && tc < 2.1) {
      var bt = (tc-1.6)/0.5;
      var bx = px+(ex-px)*bt, by = py+(ey-py)*bt;
      _dC_bullet(ctx, bx, by, '#00ff88', {dx:ex-px, dy:ey-py});
    }
    // explosion
    if (tc >= 2.1 && tc < 2.7) _dC_explode(ctx, ex, ey, (tc-2.1)/0.6);
    // label text
    if (tc < 0.5)      return 'ACQUIRE TARGET';
    if (tc < 1.4)      return 'TRACK THE TRAJECTORY';
    if (tc < 1.6)      return 'LEAD — FIRE AHEAD OF MOVEMENT';
    if (tc < 2.1)      return 'BURST FIRE!';
    if (tc < 2.7)      return '✓  TARGET ELIMINATED';
    return '— RESETTING —';
  }

  function _demoAccuracy(ctx, W, H, t) {
    var loop = 7.0, tc = t % loop;
    var px = W/2, py = H-38;
    var ex = W/2, ey = H*0.22;
    _dC_ship(ctx, px, py, 0, '#00ddff', 13);
    if (tc < 3.0) {
      // Phase 1: spray — 6 bullets with wide spread, most miss
      _dC_enemy(ctx, ex, ey, '#ff4444', 12, true);
      var spreads = [0.38,-0.28,0.05,-0.42,0.22,-0.08];
      for (var i=0;i<6;i++) {
        var bst = i*0.4;
        if (tc>bst && tc<bst+0.9) {
          var bt=(tc-bst)/0.9;
          var sp=spreads[i];
          var bx=px+(ex-px+sp*90)*bt, by=py+(ey-py)*bt;
          var hit=Math.abs(sp)<0.1;
          _dC_bullet(ctx, bx, by, hit?'#00ff88':'rgba(255,80,80,0.55)', null);
        }
      }
      _dC_text(ctx, W/2, H-8, 'SPRAY FIRE — ~25% ACCURACY', '#ff6666', 0.9);
    } else {
      // Phase 2: burst — 4 tight bullets, most hit
      var tc2 = tc-3.0;
      _dC_enemy(ctx, ex, ey, '#ff4444', 12, tc2<1.2);
      var tightSp=[0.03,-0.03,0.03,-0.03];
      for (var i=0;i<4;i++) {
        var bst=Math.floor(i/2)*1.4+(i%2)*0.15;
        if (tc2>bst && tc2<bst+0.65) {
          var bt=(tc2-bst)/0.65;
          var bx=px+(ex-px+tightSp[i]*18)*bt, by=py+(ey-py)*bt;
          _dC_bullet(ctx, bx, by, '#00ff88', null);
        }
      }
      if (tc2>0.65 && tc2<1.2) _dC_explode(ctx, ex, ey, (tc2-0.65)/0.55);
      _dC_text(ctx, W/2, H-8, 'BURST FIRE — ~87% ACCURACY', '#00ff88', 0.95);
    }
    if (tc < 3.0) return 'CONTINUOUS SPRAY — MOST SHOTS MISS';
    if (tc < 1.2+(3.0)) return 'CONTROLLED BURST — TIGHT GROUPING';
    return '✓  BURST WINS — RESTART COMPARISON';
  }

  function _demoHeat(ctx, W, H, t) {
    var loop = 6.5, tc = t % loop;
    var px = W/2, py = H-38;
    var ex = W/2, ey = H*0.22;
    var heat, label;
    _dC_ship(ctx, px, py, 0, '#00ddff', 13);
    if (tc < 2.4) {
      // continuous fire, heat rises
      heat = Math.min(0.94, tc/2.4*0.94);
      _dC_enemy(ctx, ex, ey, '#ff4444', 12, true);
      var bn=Math.floor(tc*8);
      for (var i=0;i<3;i++) {
        var bst=(bn-i)/8;
        if (bst>=0 && tc-bst<0.5) {
          var bt=(tc-bst)/0.5, sp=(i-1)*0.06;
          _dC_bullet(ctx, px+(ex-px+sp*20)*bt, py+(ey-py)*bt, '#00aaff', null);
        }
      }
      if (tc>2.0) _dC_text(ctx, W/2, ey-22, '⚠  OVERHEAT IMMINENT!', '#ff3333', (tc-2.0)/0.4);
      label = 'CONTINUOUS FIRE — HEAT RISING DANGEROUSLY';
    } else if (tc < 3.8) {
      // cooling
      heat = 0.94 - (tc-2.4)/1.4*0.76;
      _dC_enemy(ctx, ex, ey, '#ff4444', 12, true);
      _dC_text(ctx, W/2, ey-22, 'RELEASE FIRE — PASSIVE COOLING', '#ffd700', 0.9);
      label = 'RELEASE TRIGGER — LET HEAT DROP';
    } else {
      // burst fire, kill
      var tc3=tc-3.8;
      heat = 0.18+tc3*0.09;
      var alive=tc<5.6;
      _dC_enemy(ctx, ex, ey, '#ff4444', 12, alive);
      if (tc3<0.45||(tc3>1.0&&tc3<1.45)) {
        var bt=(tc3%1.0)/0.45;
        _dC_bullet(ctx, px+(ex-px)*bt, py+(ey-py)*bt, '#00ff88', null);
      }
      if (!alive && tc<6.2) _dC_explode(ctx, ex, ey, (tc-5.6)/0.6);
      if (alive) _dC_text(ctx, W/2, ey-22, 'BURST FIRE — HEAT CONTROLLED', '#00ff88', 0.9);
      else        _dC_text(ctx, W/2, ey-22, '✓  ELIMINATED — HEAT 35%', '#00ff88', 1.0);
      label = alive ? 'BURST FIRE — STAY BELOW THE LIMIT' : '✓  HEAT MANAGED — ENEMY DOWN';
    }
    _dC_heatBar(ctx, 36, H-20, W-72, 7, Math.max(0,Math.min(1,heat)));
    return label;
  }

  function _demoNoDamage(ctx, W, H, t) {
    var loop = 5.8, tc = t % loop;
    var pxBase = W/2, py = H-38;
    var ex = W/2, ey = H*0.24;
    // player dodges right
    var dodge = 0;
    if (tc>=1.8 && tc<2.5) dodge = ((tc-1.8)/0.7)*70;
    else if (tc>=2.5) dodge = 70;
    var px = pxBase + dodge;
    var ang = (dodge>0) ? Math.atan2(ex-px, -(ey-py)) : 0;
    _dC_ship(ctx, px, py, ang, '#00ddff', 13);
    var eAlive = tc<3.6;
    _dC_enemy(ctx, ex, ey, '#ff4444', 12, eAlive);
    // aim line
    if (tc < 1.8) {
      ctx.save(); ctx.strokeStyle='rgba(255,80,80,0.2)'; ctx.setLineDash([3,5]); ctx.lineWidth=1;
      ctx.beginPath(); ctx.moveTo(ex,ey); ctx.lineTo(pxBase,py); ctx.stroke();
      ctx.setLineDash([]); ctx.restore();
    }
    // enemy bullet fired at tc=1.5, aimed at pxBase
    if (tc>=1.5 && tc<2.8) {
      var bt=(tc-1.5)/1.3;
      var bx=ex+(pxBase-ex)*bt, by=ey+(py-ey)*bt;
      _dC_bullet(ctx, bx, by, 'rgb(255,80,80)', null);
    }
    // player return fire at tc=2.8
    if (tc>=2.8 && tc<3.4) {
      var bt=(tc-2.8)/0.6;
      _dC_bullet(ctx, px+(ex-px)*bt, py+(ey-py)*bt, '#00ff88', null);
    }
    if (!eAlive && tc<4.2) _dC_explode(ctx, ex, ey, (tc-3.6)/0.6);
    if (tc<1.5)      return 'ENEMY TARGETING YOUR POSITION';
    if (tc<1.8)      return 'MUZZLE FLASH — INCOMING SHOT!';
    if (tc<2.5)      return 'DODGE SIDEWAYS — GET OFF THE LINE';
    if (tc<2.8)      return 'BULLET MISSED — RETURN FIRE NOW';
    if (tc<3.6)      return 'FIRE IN THEIR RELOAD WINDOW';
    if (tc<4.2)      return '✓  ZERO DAMAGE — ENEMY ELIMINATED';
    return '— RESETTING —';
  }

  function _demoStreak(ctx, W, H, t) {
    var loop = 7.2, tc = t % loop;
    var px = W/2, py = H-38;
    var epos = [{x:W*0.22,y:H*0.22},{x:W*0.5,y:H*0.18},{x:W*0.78,y:H*0.22}];
    var kTimes = [1.4, 3.0, 4.6];
    // draw enemies
    for (var i=0;i<3;i++) {
      if (tc<kTimes[i]) _dC_enemy(ctx, epos[i].x, epos[i].y, '#ff4444', 12, true);
      else if (tc<kTimes[i]+0.55) _dC_explode(ctx, epos[i].x, epos[i].y, (tc-kTimes[i])/0.55);
    }
    // player aims at current target
    var tgt = -1;
    for (var i=0;i<3;i++) { if (tc<kTimes[i]) { tgt=i; break; } }
    var ang = tgt>=0 ? Math.atan2(epos[tgt].x-px, -(epos[tgt].y-py)) : 0;
    _dC_ship(ctx, px, py, ang, '#00ddff', 13);
    // bullets
    for (var i=0;i<3;i++) {
      var ft=kTimes[i]-0.65;
      if (tc>=ft && tc<kTimes[i]) {
        var bt=(tc-ft)/0.65;
        _dC_bullet(ctx, px+(epos[i].x-px)*bt, py+(epos[i].y-py)*bt, '#00ff88', null);
      }
    }
    // streak counter
    var streak=0; for (var i=0;i<3;i++) { if (tc>kTimes[i]) streak=i+1; }
    if (streak>0) {
      var stxt=['KILL  x1','CHAIN  x2  ★','STREAK  x3  ★★★'][streak-1];
      var scol=['#ffffff','#ffd700','#00ff88'][streak-1];
      ctx.fillStyle=scol; ctx.shadowColor=scol; ctx.shadowBlur=14;
      ctx.font='bold 15px "Courier New",monospace'; ctx.textAlign='center';
      ctx.fillText(stxt, W/2, H*0.54);
      ctx.shadowBlur=0;
    }
    if (tc<kTimes[0]-0.5) return 'ENGAGE — NO HESITATION';
    if (tc<kTimes[0]+0.3) return 'KILL — IMMEDIATELY ACQUIRE NEXT TARGET';
    if (tc<kTimes[1]+0.3) return 'CHAIN! KEEP MOVING — DO NOT STOP';
    if (tc<kTimes[2]+0.3) return '★  STREAK — MOMENTUM IS EVERYTHING';
    if (tc<6.5)            return '★★★  TRIPLE KILL — PERFECT EXECUTION';
    return '— RESETTING —';
  }

  // ══════════════════════════════════════════════════════════════════════════════
  // DAILY CHALLENGE MODE
  // ══════════════════════════════════════════════════════════════════════════════

  var CHALLENGE_POOL = [
    { id:'scorched_run',  title:'SCORCHED RUN',
      flavor:'Cooling systems sabotaged. Heat generates 3× faster — one overheat and the run ends immediately.',
      modTags:['HEAT ×3','INSTANT FAIL ON OVERHEAT'],
      mods:{ heatMult:3, instantOverheat:true },                              killRange:[5,10] },
    { id:'glass_pilot',   title:'GLASS PILOT',
      flavor:'One hit. That\'s all it takes. But you hit twice as hard.',
      modTags:['INSTANT DEATH ON ANY HIT','YOUR DAMAGE ×2'],
      mods:{ instantDeath:true, playerDmgMult:2 },                            killRange:[4,8]  },
    { id:'iron_curtain',  title:'IRON CURTAIN',
      flavor:'Enemy hulls reinforced with experimental plating. Four times the armour.',
      modTags:['ENEMY HP ×4'],
      mods:{ enemyHpMult:4 },                                                 killRange:[4,7]  },
    { id:'bullet_storm',  title:'BULLET STORM',
      flavor:'Full auto. Three times the fire rate. Double the round damage. Dodge everything.',
      modTags:['ENEMY FIRE RATE ×3','ENEMY DAMAGE ×2'],
      mods:{ enemyFireRateMult:3, enemyDmgMult:2 },                           killRange:[5,8]  },
    { id:'hornet_swarm',  title:'HORNET SWARM',
      flavor:'They hunt in packs. Three hostiles present at all times.',
      modTags:['3 ENEMIES ALWAYS PRESENT','ENEMY SPEED ×1.5'],
      mods:{ enemyCount:3, enemySpeedMult:1.5 },                              killRange:[12,21] },
    { id:'phantom_hunt',  title:'PHANTOM HUNT',
      flavor:'Targeting array offline. No crosshair. Fly on instinct alone.',
      modTags:['NO CROSSHAIR'],
      mods:{ noCrosshair:true },                                              killRange:[5,8]  },
    { id:'fury_run',      title:'FURY RUN',
      flavor:'They are operating at three times combat speed. Keep up or die.',
      modTags:['ENEMY SPEED ×3'],
      mods:{ enemySpeedMult:3 },                                              killRange:[5,8]  },
    { id:'blitz',         title:'BLITZ',
      flavor:'The window is closing. Complete the mission before the clock hits zero.',
      modTags:['60 SECOND TIME LIMIT'],
      mods:{ timeLimit:60 },                                                  killRange:[10,15] },
    { id:'lone_wolf',     title:'LONE WOLF',
      flavor:'Deep behind enemy lines with half your shields already gone.',
      modTags:['YOUR HP ×0.5','ENEMY DAMAGE ×1.5'],
      mods:{ playerHpMult:0.5, enemyDmgMult:1.5 },                           killRange:[5,8]  },
    { id:'double_trouble',title:'DOUBLE TROUBLE',
      flavor:'Two hostiles at all times. They coordinate their fire.',
      modTags:['2 ENEMIES ALWAYS PRESENT','ENEMY FIRE RATE ×1.5'],
      mods:{ enemyCount:2, enemyFireRateMult:1.5 },                           killRange:[10,18] },
    { id:'speed_demon',   title:'SPEED DEMON',
      flavor:'Velocity off the charts. If they break past you it is already over.',
      modTags:['ENEMY SPEED ×4','ENEMY FIRE RATE ×2'],
      mods:{ enemySpeedMult:4, enemyFireRateMult:2 },                         killRange:[4,7]  },
    { id:'terminator',    title:'TERMINATOR',
      flavor:'One enemy. Six times the armour. No tricks — just sustained attrition.',
      modTags:['ENEMY HP ×6'],
      mods:{ enemyHpMult:6, enemyCount:1 },                                   killRange:[3,5]  },
    { id:'no_missiles',   title:'MISSILE LOCKOUT',
      flavor:'Missile systems completely offline. Cannons only. Hulls reinforced.',
      modTags:['NO MISSILES','ENEMY HP ×2'],
      mods:{ noMissiles:true, enemyHpMult:2 },                                killRange:[6,10] },
    { id:'glass_cannon',  title:'GLASS CANNON',
      flavor:'Five times normal weapon damage. But any hit kills you instantly.',
      modTags:['YOUR DAMAGE ×5','INSTANT DEATH ON ANY HIT'],
      mods:{ playerDmgMult:5, instantDeath:true },                            killRange:[6,10] },
    { id:'blind_heat',    title:'BLIND HEAT',
      flavor:'No crosshair. Heat doubles. Enemy rounds hit twice as hard.',
      modTags:['NO CROSSHAIR','HEAT ×2','ENEMY DAMAGE ×2'],
      mods:{ noCrosshair:true, heatMult:2, enemyDmgMult:2 },                  killRange:[4,7]  },
    { id:'ticking_clock', title:'TICKING CLOCK',
      flavor:'Thirty seconds. Show them everything you have.',
      modTags:['30 SECOND TIME LIMIT'],
      mods:{ timeLimit:30 },                                                  killRange:[6,10] },
    { id:'heatlock',      title:'HEAT LOCK',
      flavor:'Cooling systems at 10% efficiency. Heat builds fast and barely drops.',
      modTags:['HEAT ×2.5','COOLING RATE ×0.1'],
      mods:{ heatMult:2.5, coolingMult:0.1 },                                 killRange:[4,8]  },
    { id:'phalanx',       title:'PHALANX',
      flavor:'Four hostiles in constant formation. Outnumbered four to one.',
      modTags:['4 ENEMIES ALWAYS PRESENT'],
      mods:{ enemyCount:4 },                                                  killRange:[16,24] },
    { id:'dead_silent',   title:'DEAD SILENT',
      flavor:'No targeting array. Heat triples. One overheat and the mission fails.',
      modTags:['NO CROSSHAIR','HEAT ×3','INSTANT FAIL ON OVERHEAT'],
      mods:{ noCrosshair:true, heatMult:3, instantOverheat:true },            killRange:[4,6]  },
    { id:'the_gauntlet',  title:'THE GAUNTLET',
      flavor:'Everything is worse. This is what they train their best pilots for.',
      modTags:['HEAT ×2','SPEED ×2','FIRE RATE ×2','ENEMY HP ×2','ENEMY DMG ×2','YOUR HP ×0.7'],
      mods:{ heatMult:2, enemySpeedMult:2, enemyFireRateMult:2, enemyHpMult:2, enemyDmgMult:2, playerHpMult:0.7 },
      killRange:[4,8] },
  ];

  // Simple xorshift32 seeded by calendar date — same challenge for everyone each day
  function _chSeed() {
    var d = new Date();
    return ((d.getFullYear() * 10000 + (d.getMonth()+1) * 100 + d.getDate()) >>> 0);
  }
  function _chXor(s) { s ^= s<<13; s ^= s>>>17; s ^= s<<5; return s>>>0; }

  function getDailyChallenge() {
    var defaults = { heatMult:1, coolingMult:1, instantOverheat:false, instantDeath:false,
      playerHpMult:1, enemyHpMult:1, enemySpeedMult:1, enemyFireRateMult:1, enemyDmgMult:1,
      playerDmgMult:1, noMissiles:false, noCrosshair:false, timeLimit:0, enemyCount:1 };
    var s1 = _chXor(_chSeed());
    var def = CHALLENGE_POOL[s1 % CHALLENGE_POOL.length];
    var s2 = _chXor(s1);
    var range = def.killRange;
    var kills = range[0] + (s2 % (range[1] - range[0] + 1));
    return { id:def.id, title:def.title, flavor:def.flavor, modTags:def.modTags, kills:kills,
             mods: Object.assign({}, defaults, def.mods) };
  }

  // ── Challenge state ──────────────────────────────────────────────────────────
  var _chActive     = false;
  var _chData       = null;
  var _chMods       = {};
  var _chKills      = 0;
  var _chTimerLeft  = 0;
  var _chFailed     = false;
  var _chFailReason = '';

  function _chTodayKey() { return 'ch_' + _chSeed() + (_currentUser ? '_' + _currentUser : ''); }

  function openChallenge() {
    var ch = getDailyChallenge();
    var d  = new Date(Date.now());
    var MONTHS = ['JANUARY','FEBRUARY','MARCH','APRIL','MAY','JUNE',
                  'JULY','AUGUST','SEPTEMBER','OCTOBER','NOVEMBER','DECEMBER'];
    var dayDisplay = MONTHS[d.getMonth()] + ' ' + d.getDate() + ', ' + d.getFullYear();
    document.getElementById('ch-date').textContent = dayDisplay;
    var tzName = Intl.DateTimeFormat().resolvedOptions().timeZone || 'LOCAL TIME';
    document.getElementById('ch-tz').textContent =
      tzName.toUpperCase() + ' · RESETS AT MIDNIGHT';
    console.log('[DAILY CHALLENGE] Local date:', dayDisplay,
      '| getDate()=' + d.getDate(), '| getMonth()=' + (d.getMonth()+1),
      '| getFullYear()=' + d.getFullYear(),
      '| seed=' + _chSeed(), '| tz=' + tzName);
    document.getElementById('ch-title').textContent  = ch.title;
    document.getElementById('ch-flavor').textContent = ch.flavor;
    var goalTxt = 'OBJECTIVE: KILL ' + ch.kills + ' ENEM' + (ch.kills===1?'Y':'IES');
    if (ch.mods.timeLimit > 0) goalTxt += ' IN ' + ch.mods.timeLimit + ' SECONDS';
    document.getElementById('ch-goal').textContent = goalTxt;
    document.getElementById('ch-mods').innerHTML = ch.modTags.map(function(t) {
      return '<div class="ch-mod"><span class="ch-mod-icon">▲</span>' + t + '</div>';
    }).join('');
    var done = !!localStorage.getItem(_chTodayKey());
    var compEl = document.getElementById('ch-completed');
    var startBtn = document.getElementById('ch-start-btn');
    compEl.style.display = done ? 'block' : 'none';
    startBtn.textContent = done ? '↺ REPLAY' : '⚡ ACCEPT CHALLENGE';
    homeEl.style.display = 'none';
    document.getElementById('challenge-screen').style.display = 'flex';
  }

  function startChallenge() {
    var ch = getDailyChallenge();
    _chData   = ch;
    _chMods   = ch.mods;
    _chKills  = 0;
    _chFailed = false;
    _chFailReason = '';
    _chTimerLeft  = _chMods.timeLimit > 0 ? _chMods.timeLimit : 0;
    _chActive = true;

    document.getElementById('challenge-screen').style.display = 'none';

    gameMode = 'challenge';
    // Use the player's own build — challenge is high stakes, no forced starter
    _prepPlayerForRun();
    maxHp = Math.max(1, Math.floor(maxHp * _chMods.playerHpMult));
    hp = maxHp;
    heat = 0; overheated = false; fireCd = 0;
    missileAmmo = _chMods.noMissiles ? 0 : MAX_MISSILES;
    reloadTimer = _chMods.noMissiles ? 9e9 : 0;
    venomCharges = MAX_VENOM_CHARGES; venomRechargeTimer = 0;
    lockTarget = null; lockTimer = 0; lockAcquired = false;
    _revokerActive = false; burstQueue = [];
    score = 0; kills = 0; wave = 1; waveTimer = 0; mouseDx = 0; mouseDy = 0;
    camera.position.set(0,0,0); camera.quaternion.set(0,0,0,1); _resetFlight();
    enemies.concat(pBullets).concat(eBullets).concat(particles).forEach(function(o) {
      var m = o.mesh||o; if (m.parent) m.parent.remove(m);
    });
    enemies=[]; pBullets=[]; eBullets=[]; particles=[]; bossRef=null;

    // Balanced mid-game enemy tier for challenge (modifiers do the heavy lifting)
    levelCfg = { hp:180, speed:16, fireInt:0.95, fireDmg:12, fireSpd:50,
                 fireSpread:0.16, count:1, col:0xcc2211, emit:0x440000, fireCol:0xff5500, reward:0 };

    spawnQ = _chMods.enemyCount; spawnCd = 0.8; spawnInt = 2.5;
    crosshair.style.display = _chMods.noCrosshair ? 'none' : 'block';

    homeEl.style.display = 'none';
    hudEl.style.display = 'block';
    bossHpWrap.style.display = 'none'; lkIndicator.style.display = 'none';
    pauseEl.style.display = 'none'; goEl.style.display = 'none';
    document.getElementById('training-hud').style.display    = 'none';
    document.getElementById('challenge-hud').style.display   = 'block';
    document.getElementById('leave-campaign-btn').style.display = 'none';

    gameState = 'playing';
    refreshHUD(); refreshMissileHUD(); refreshVenomHUD();
    _refreshChallengeHUD();
    showTouchControls();
    try { document.body.requestPointerLock(); } catch(e) {}
  }

  function _refreshChallengeHUD() {
    if (!_chActive || !_chData) return;
    var obj = 'KILL ' + _chData.kills + ' TARGETS — ' + _chKills + ' / ' + _chData.kills;
    document.getElementById('ch-hud-obj').textContent = obj;
    var prog = Math.min(1, _chKills / _chData.kills);
    document.getElementById('ch-hud-bar').style.width = (prog * 100) + '%';
    var timerEl = document.getElementById('ch-hud-timer');
    if (_chMods.timeLimit > 0) {
      var secs = Math.ceil(_chTimerLeft);
      var mm = String(Math.floor(secs/60)).padStart(2,'0');
      var ss = String(secs % 60).padStart(2,'0');
      timerEl.textContent = '⏱ ' + mm + ':' + ss;
      timerEl.style.display = 'block';
      timerEl.style.color = _chTimerLeft < 10 ? '#ff3333' : '#ff9944';
    } else {
      timerEl.style.display = 'none';
    }
  }

  function _challengeTick(dt) {
    if (!_chActive || _chFailed || gameState !== 'playing') return;
    if (_chMods.timeLimit > 0) {
      _chTimerLeft -= dt;
      if (_chTimerLeft <= 0) { _chTimerLeft = 0; _failChallenge('TIME EXPIRED'); return; }
    }
    _refreshChallengeHUD();
    // Keep enemyCount enemies alive
    if (!_chFailed && spawnQ === 0 && enemies.length < _chMods.enemyCount) {
      spawnQ = _chMods.enemyCount - enemies.length; spawnCd = 1.0;
    }
  }

  function _challengeOnKill() {
    if (!_chActive || _chFailed) return;
    _chKills++;
    _refreshChallengeHUD();
    if (_chKills >= _chData.kills) _passChallenge();
  }

  function _failChallenge(reason) {
    if (!_chActive || _chFailed) return;
    _chFailed = true;
    _chActive = false;
    gameState = 'paused';
    var el = document.getElementById('challenge-result');
    el.className = 'fail';
    el.style.display = 'flex';
    document.getElementById('chr-verdict').className = 'chr-verdict fail';
    document.getElementById('chr-verdict').textContent = 'CHALLENGE FAILED';
    document.getElementById('chr-reason').textContent  = reason || '';
    document.getElementById('chr-detail').textContent  =
      _chKills + ' / ' + _chData.kills + ' enemies eliminated.';
    try { document.exitPointerLock(); } catch(e) {}
  }

  function _passChallenge() {
    if (!_chActive) return;
    _chActive = false;
    gameState = 'paused';
    localStorage.setItem(_chTodayKey(), '1');
    var el = document.getElementById('challenge-result');
    el.className = 'pass';
    el.style.display = 'flex';
    document.getElementById('chr-verdict').className = 'chr-verdict pass';
    document.getElementById('chr-verdict').textContent = 'CHALLENGE COMPLETE';
    document.getElementById('chr-reason').textContent  = '';
    var detail = _chData.kills + ' / ' + _chData.kills + ' targets eliminated.';
    if (_chMods.timeLimit > 0)
      detail += '  TIME LEFT: ' + Math.ceil(_chTimerLeft) + 's';
    document.getElementById('chr-detail').textContent = detail;
    try { document.exitPointerLock(); } catch(e) {}
  }

  function _exitChallenge() {
    _chActive = false; _chFailed = false; _chData = null; _chMods = {};
    gameMode = 'survival';
    document.getElementById('challenge-hud').style.display   = 'none';
    document.getElementById('challenge-result').style.display = 'none';
    crosshair.style.display = 'block';
    enemies.concat(pBullets).concat(eBullets).concat(particles).forEach(function(o) {
      var m = o.mesh||o; if (m.parent) m.parent.remove(m);
    });
    enemies=[]; pBullets=[]; eBullets=[]; particles=[];
    homeEl.style.display = 'flex';
    gameState = 'menu';
  }

  // ── openLessonTheory ─────────────────────────────────────────────────────────

  function openLessonTheory(ci, li) {
    var course = TRAINING_COURSES[ci];
    var theme  = course.theme;
    var content = TRAINING_THEORY_CONTENT[theme];
    var chIdx  = Math.floor(ci/5);

    document.getElementById('tt-subtitle').textContent = 'COURSE ' + (ci+1) + ' · LESSON ' + (li+1) + ' OF 10';
    document.getElementById('tt-course-name').textContent = content.name;

    // concept
    var bodyEl = document.getElementById('tt-concept-body');
    bodyEl.innerHTML = content.concept.map(function(p) { return '<p>'+p+'</p>'; }).join('');

    // principles
    var prEl = document.getElementById('tt-principles');
    prEl.innerHTML = content.principles.map(function(p) {
      return '<div class="tt-principle"><span class="tt-principle-arrow">▸</span><span class="tt-principle-text">'+p.text+'</span></div>';
    }).join('');

    document.getElementById('training-intro').style.display  = 'none';
    document.getElementById('training-theory').style.display = 'flex';
    _startDemoCanvas(theme);
  }

  function startTrainingLesson() {
    _stopDemoCanvas();
    var lesson = _trainingLesson_gen(_trCIdx, _trLIdx);
    _trainingLesson = lesson;
    _trKills=0; _trShotsFired=0; _trShotsHit=0; _trDmgTaken=0; _trStreak=0; _trMaxHeatReached=0; _trFailed=false;

    document.getElementById('training-intro').style.display  = 'none';
    document.getElementById('training-theory').style.display = 'none';
    gameMode  = 'training';
    levelCfg  = lesson.cfg;

    // Training always flies the level-1 starter build — fair regardless of owned parts
    applyBuild(STARTER_BUILD, false);
    hp = maxHp; heat=0; overheated=false; fireCd=0;
    _resetAbility();
    missileAmmo=MAX_MISSILES; reloadTimer=0;
    venomCharges=MAX_VENOM_CHARGES; venomRechargeTimer=0;
    lockTarget=null; lockTimer=0; lockAcquired=false;
    _revokerActive=false; burstQueue=[];
    score=0; kills=0; wave=1; waveTimer=0; mouseDx=0; mouseDy=0;
    camera.position.set(0,0,0); camera.quaternion.set(0,0,0,1); _resetFlight();
    enemies.concat(pBullets).concat(eBullets).concat(particles).forEach(function(o){
      var m=o.mesh||o; if(m.parent)m.parent.remove(m);
    });
    enemies=[]; pBullets=[]; eBullets=[]; particles=[];
    bossRef=null;

    spawnQ=1; spawnCd=1.0; spawnInt=3.0;

    homeEl.style.display='none';
    hudEl.style.display='block'; crosshair.style.display='block';
    bossHpWrap.style.display='none'; lkIndicator.style.display='none';
    pauseEl.style.display='none'; goEl.style.display='none';
    document.getElementById('training-hud').style.display='block';
    document.getElementById('leave-campaign-btn').style.display='none';

    gameState='playing';
    refreshHUD(); refreshMissileHUD(); refreshVenomHUD();
    _refreshTrainingHUD();
    showTouchControls();
    try { document.body.requestPointerLock(); } catch(e) {}
  }

  function _refreshTrainingHUD() {
    if (!_trainingLesson) return;
    var lesson = _trainingLesson;
    var prog=0, total=1, txt='';
    switch (lesson.theme) {
      case 'kill':
        txt = 'KILL ' + lesson.goal + ' TARGETS — ' + _trKills + ' / ' + lesson.goal;
        prog = _trKills / lesson.goal; break;
      case 'accuracy':
        var acc = _trShotsFired > 0 ? Math.round(_trShotsHit / _trShotsFired * 100) : 0;
        txt = 'ACCURACY ' + lesson.goal + '% — ' + acc + '% (' + _trShotsHit + '/' + _trShotsFired + ')';
        prog = Math.min(1, acc / lesson.goal); break;
      case 'heat':
        txt = 'KILLS: ' + _trKills + '/' + lesson.goal + '  ·  MAX HEAT: ' + Math.floor(_trMaxHeatReached) + '% (limit ' + lesson.maxHeat + '%)';
        prog = _trKills / lesson.goal; break;
      case 'nodamage':
        txt = 'NO DAMAGE · KILLS: ' + _trKills + ' / ' + lesson.goal;
        prog = _trKills / lesson.goal; break;
      case 'streak':
        txt = 'STREAK: ' + _trStreak + ' / ' + lesson.goal + '  (no damage)';
        prog = _trStreak / lesson.goal; break;
    }
    document.getElementById('th-obj').textContent = txt;
    document.getElementById('th-bar').style.width = Math.min(100, Math.round(prog*100)) + '%';
  }

  function _trainingOnKill() {
    if (!_trainingLesson || _trFailed) return;
    _trKills++;
    _trStreak++;
    _refreshTrainingHUD();
    _checkTrainingPass();
  }

  function _trainingOnHit(dmg) {
    if (!_trainingLesson || _trFailed) return;
    _trDmgTaken += dmg;
    _trStreak = 0;
    if (lesson_failsOnDamage()) _failTrainingLesson();
    _refreshTrainingHUD();
  }

  function lesson_failsOnDamage() {
    if (!_trainingLesson) return false;
    return _trainingLesson.theme === 'nodamage' || _trainingLesson.theme === 'streak';
  }

  function _trainingOnShot() {
    if (!_trainingLesson || _trFailed) return;
    _trShotsFired++;
    _refreshTrainingHUD();
  }

  function _trainingOnShotHit() {
    if (!_trainingLesson || _trFailed) return;
    _trShotsHit++;
    _refreshTrainingHUD();
  }

  function _trainingTickHeat() {
    if (!_trainingLesson || _trFailed) return;
    if (heat > _trMaxHeatReached) _trMaxHeatReached = heat;
    if (_trainingLesson.theme === 'heat' && heat > _trainingLesson.maxHeat) {
      _failTrainingLesson();
    }
  }

  function _checkTrainingPass() {
    if (!_trainingLesson || _trFailed) return;
    var lesson = _trainingLesson;
    var passed = false;
    switch (lesson.theme) {
      case 'kill':     passed = _trKills >= lesson.goal; break;
      case 'accuracy':
        passed = _trShotsFired >= lesson.minShots &&
                 (_trShotsHit / _trShotsFired * 100) >= lesson.goal; break;
      case 'heat':     passed = _trKills >= lesson.goal; break;
      case 'nodamage': passed = _trKills >= lesson.goal; break;
      case 'streak':   passed = _trStreak >= lesson.goal; break;
    }
    if (passed) _passTrainingLesson();
  }

  function _passTrainingLesson() {
    _trainingProgress[_trProgressKey(_trCIdx, _trLIdx)] = true;
    saveProgress();
    gameState = 'paused';
    _releaseTriggers();
    document.getElementById('training-hud').style.display = 'none';

    var acc = _trShotsFired > 0 ? Math.round(_trShotsHit/_trShotsFired*100) : 0;
    var detail = '';
    switch (_trainingLesson.theme) {
      case 'kill':     detail = 'Eliminated ' + _trKills + ' targets.'; break;
      case 'accuracy': detail = 'Accuracy: ' + acc + '% on ' + _trShotsFired + ' shots.'; break;
      case 'heat':     detail = 'Max heat reached: ' + Math.floor(_trMaxHeatReached) + '%.'; break;
      case 'nodamage': detail = 'Destroyed ' + _trKills + ' enemies — no damage taken.'; break;
      case 'streak':   detail = 'Streak of ' + _trStreak + ' without damage.'; break;
    }

    var r = document.getElementById('training-result');
    r.className = 'pass'; r.style.display = 'flex'; r.style.flexDirection = 'column'; r.style.alignItems = 'center';
    document.getElementById('tr-verdict').textContent = 'LESSON PASSED';
    document.getElementById('tr-verdict').className = 'tr-verdict pass';
    document.getElementById('tr-detail').textContent = detail;

    var hasNext = _trLIdx < 9 || _trCIdx < 49;
    document.getElementById('tr-next-btn').style.display = hasNext ? '' : 'none';
    try { document.exitPointerLock(); } catch(e) {}
  }

  function _failTrainingLesson() {
    _trFailed = true;
    gameState = 'paused';
    _releaseTriggers();
    document.getElementById('training-hud').style.display = 'none';

    var r = document.getElementById('training-result');
    r.className = 'fail'; r.style.display = 'flex'; r.style.flexDirection = 'column'; r.style.alignItems = 'center';
    document.getElementById('tr-verdict').textContent = 'LESSON FAILED';
    document.getElementById('tr-verdict').className = 'tr-verdict fail';
    var reason = (_trainingLesson.theme === 'nodamage' || _trainingLesson.theme === 'streak')
      ? 'You took damage — restart to try again.'
      : (_trainingLesson.theme === 'heat' ? 'Heat exceeded the limit.' : '');
    document.getElementById('tr-detail').textContent = reason;
    document.getElementById('tr-next-btn').style.display = 'none';
    try { document.exitPointerLock(); } catch(e) {}
  }

  function _exitTrainingLesson() {
    gameState = 'home';
    _releaseTriggers();
    _trainingLesson = null;
    applyShip(); // lessons fly the starter build; put the player's own build back
    heat=0; overheated=false; fireCd=0;
    lockTarget=null; lockTimer=0; lockAcquired=false;
    enemies.concat(pBullets).concat(eBullets).concat(particles).forEach(function(o){
      var m=o.mesh||o; if(m.parent)m.parent.remove(m);
    });
    enemies=[]; pBullets=[]; eBullets=[]; particles=[];
    document.getElementById('training-hud').style.display = 'none';
    document.getElementById('training-result').style.display = 'none';
    hudEl.style.display = 'none'; crosshair.style.display = 'none';
    lkIndicator.style.display = 'none';
    hideTouchControls();
    try { document.exitPointerLock(); } catch(e) {}
  }

  // Wire up training buttons
  document.getElementById('training-btn').addEventListener('click', openTraining);
  // ── Challenge button listeners ────────────────────────────────────────────
  document.getElementById('challenge-btn').addEventListener('click', openChallenge);
  document.getElementById('ch-back-btn').addEventListener('click', function() {
    document.getElementById('challenge-screen').style.display = 'none';
    homeEl.style.display = 'flex';
  });
  document.getElementById('ch-start-btn').addEventListener('click', startChallenge);
  document.getElementById('chr-menu-btn').addEventListener('click', _exitChallenge);
  document.getElementById('chr-retry-btn').addEventListener('click', function() {
    document.getElementById('challenge-result').style.display = 'none';
    startChallenge();
  });

  document.getElementById('training-back-btn').addEventListener('click', closeTraining);
  document.getElementById('tcd-back-btn').addEventListener('click', function() {
    document.getElementById('training-course-detail').style.display = 'none';
    document.getElementById('training-screen').style.display = 'flex';
    renderTrainingHub();
  });
  document.getElementById('ti-back-btn').addEventListener('click', function() {
    document.getElementById('training-intro').style.display = 'none';
    document.getElementById('training-course-detail').style.display = 'flex';
    openCourseDetail(_trCIdx);
  });
  document.getElementById('ti-theory-btn').addEventListener('click', function() {
    openLessonTheory(_trCIdx, _trLIdx);
  });
  document.getElementById('ti-start-btn').addEventListener('click', function() {
    _stopDemoCanvas();
    startTrainingLesson();
  });
  document.getElementById('tt-back-btn').addEventListener('click', function() {
    _stopDemoCanvas();
    document.getElementById('training-theory').style.display = 'none';
    document.getElementById('training-intro').style.display  = 'flex';
  });
  document.getElementById('tt-to-intro-btn').addEventListener('click', function() {
    _stopDemoCanvas();
    document.getElementById('training-theory').style.display = 'none';
    startTrainingLesson();
  });
  document.getElementById('tr-retry-btn').addEventListener('click', function() {
    document.getElementById('training-result').style.display = 'none';
    _exitTrainingLesson();
    openLessonIntro(_trCIdx, _trLIdx);
    document.getElementById('training-intro').style.display = 'flex';
  });
  document.getElementById('tr-next-btn').addEventListener('click', function() {
    document.getElementById('training-result').style.display = 'none';
    _exitTrainingLesson();
    var nextLi = _trLIdx + 1;
    var nextCi = _trCIdx;
    if (nextLi >= 10) { nextLi = 0; nextCi++; }
    if (nextCi >= 50) { openTraining(); return; }
    openLessonIntro(nextCi, nextLi);
    document.getElementById('training-intro').style.display = 'flex';
  });

  // ══════════════════════════════════════════════════════════════════════════

  // ── Workshop (ship builder) ────────────────────────────────────────────────
  // Which part of the build the right panel is editing. For weapons, `size` lets
  // the player browse other sizes than the selected hardpoint (to buy ahead).
  var _wsSel = { kind: 'core', slot: 0, size: null };

  function _hangarNote(text) {
    var box = document.getElementById('social-toasts'), t = document.createElement('div');
    t.className = 'soc-toast'; t.textContent = text; box.appendChild(t);
    setTimeout(function() { t.remove(); }, 4000);
  }
  function _shipLocked() {
    if (!(typeof _ranked !== 'undefined' && _ranked.locked())) return false;
    _hangarNote('Your ship is locked while you\'re in ranked. Cancel the search (or finish the match) to change it.');
    return true;
  }
  function openHangar() {
    if (_shipLocked()) return;
    homeEl.style.display   = 'none';
    hangarEl.style.display = 'flex';
    renderHangar();
  }
  var _hangarReturn = null;     // set when the hangar was opened from a journey checkpoint
  function closeHangar() {
    hangarEl.style.display = 'none';
    if (_hangarReturn) { var back = _hangarReturn; _hangarReturn = null; back(); return; }
    homeEl.style.display   = '';
    updateHomeInfo();
  }

  function _esc(s) { return String(s).replace(/[&<>"']/g, function(c) { return '&#' + c.charCodeAt(0) + ';'; }); }
  function _pct(x) { return Math.round(x * 100) + '%'; }
  function _fmt(n) { return Math.round(n).toLocaleString(); }

  function _weaponTags(w) {
    var t = [];
    if (w.homing)      t.push('HOMING');
    if (w.pierce)      t.push('PIERCE');
    if (w.area > 0)    t.push('SPLASH');
    if (w.crit)        t.push(w.crit + '% CRIT');
    if (w.stun)        t.push(Math.round(w.stun * 100) + '% STUN');
    if (w.useCharges || w.style === 'venom-burst') t.push('3 CHARGES');
    if (w.style === 'missile') t.push('5 SALVOS');
    if (w.style === 'beam' || w.style === 'apex-beam') t.push('BEAM');
    if (w.chain)       t.push('CHAIN ' + w.chain);
    if (w.burn)        t.push('CORRODE');
    if (w.slow)        t.push('CHILL');
    if (w.bounce)      t.push('RICOCHET ' + w.bounce);
    if (w.knock > 0)   t.push('KNOCKBACK');
    if (w.knock < 0)   t.push('TETHER');
    if (w.split)       t.push('SPLITS');
    if (w.grow)        t.push('ACCRETES');
    if (w.seek)        t.push('SEEKING');
    if (w.rear)        t.push('AFT FIRE');
    if (w.rainbow)     t.push('SPECTRAL');
    if (w.style === 'zap') t.push('INSTANT HIT · ' + w.range + 'M');
    if (!w.heat)       t.push('NO HEAT');
    return t;
  }

  function _partStatsHtml(p, lvl) {
    var m = partMult(lvl), rows = [];
    if (p.kind === 'core') {
      var ab = ABILITIES[p.ability];
      rows.push('<span class="ws-ab">' + ab.icon + ' ' + ab.name + '</span> · ' + ab.desc);
      rows.push('OUTPUT <b>' + _pct(p.output) + '</b> · COOLING <b>' + _pct(p.output) + '</b> · HEAT <b>' + _pct(1 / p.output) + '</b>');
      rows.push('ABILITY COOLDOWN <b>' + (Math.round(ab.cd * p.output * p.output / m * 10) / 10) + 's</b>');
    } else if (p.kind === 'hull') {
      rows.push('HP <b>' + _fmt(p.hp * m) + '</b> · MASS <b>' + p.mass.toFixed(2) + '</b>' +
        (p.evade ? ' · EVASION <b>+' + _pct(p.evade) + '</b>' : ''));
    } else if (p.kind === 'wings') {
      rows.push('HP <b>+' + _fmt(p.hp * m) + '</b> · AGILITY <b>' + _pct(p.agility) + '</b>');
    } else if (p.kind === 'engine') {
      rows.push('HP <b>+' + _fmt(p.hp * m) + '</b> · SPEED <b>' + _pct(p.speed) + '</b>');
      rows.push('HEAVE <b>' + _pct(p.heave) + '</b> · EVASION <b>' + _pct(p.evade) + '</b>');
    } else {
      var w = {}; for (var k in p.wep) w[k] = p.wep[k];
      w.dmg = w.dmg * m;
      rows.push('DPS <b>' + _fmt(weaponBurst(w)) + '</b> · HEAT <b>' + weaponHeatPerSec(w).toFixed(0) + '/s</b> · MASS <b>+' + WEAPON_MASS[p.size].toFixed(2) + '</b>');
      var tags = _weaponTags(p.wep);
      if (isSpecialWeapon(p)) tags.unshift('SPECIAL');
      if (tags.length) rows.push('<span class="ws-tags">' + tags.join(' · ') + '</span>');
    }
    return rows.map(function(r) { return '<div>' + r + '</div>'; }).join('');
  }

  // The build that would result from equipping part `id` into the current
  // selection, or null if it can't be fitted (a second special weapon).
  function _buildWith(id) {
    var p = PART_BY_ID[id], b = _copyBuild(build);
    if (!p) return null;
    if (p.kind === 'weapon') b.weapons[_wsSel.slot] = id;
    else b[p.kind] = id;
    return compileBuild(b, _partLevel) ? b : null;
  }

  var KIND_LABEL = { hull:'HULL', core:'CORE', wings:'WINGS', engine:'THRUSTERS' };
  function _renderSchematic() {
    function node(kind, id) {
      var p = PART_BY_ID[id], sel = _wsSel.kind === kind ? ' ws-sel' : '';
      return '<button class="ws-node rar-' + p.rarity + sel + '" data-sel="' + kind + '">' +
        '<span class="ws-node-lbl">' + KIND_LABEL[kind] + '</span><span class="ws-node-name">' + _esc(p.name) + '</span>' +
        '<span class="ws-node-lv">LV ' + _partLevel(id) + '</span></button>';
    }
    var TRIG = hasTouchScreen ? ['L FIRE', 'R FIRE'] : ['L-CLICK', 'R-CLICK'];
    var slots = [0, 1].map(function(i) {
      var id = build.weapons[i], p = PART_BY_ID[id];
      var sel = _wsSel.kind === 'weapon' && _wsSel.slot === i ? ' ws-sel' : '';
      var primary = isSpecialWeapon(p) ? ' ws-primary' : '';
      return '<button class="ws-slot size-' + p.size + sel + primary + '" data-sel="weapon" data-slot="' + i + '">' +
        '<span class="ws-size">' + SLOT_NAMES[i] + '</span>' +
        '<span class="ws-node-name">' + _esc(p.name) + '</span>' +
        '<span class="ws-node-lv">LV ' + _partLevel(id) + ' · ' + TRIG[i] + '</span></button>';
    }).join('');
    document.getElementById('ws-schematic').innerHTML =
      node('hull', build.hull || 'frame') +
      node('core', build.core) +
      node('wings', build.wings) +
      node('engine', build.engine) +
      '<div class="ws-slots">' + slots + '</div>' +
      '<button class="ws-node ws-paint' + (_wsSel.kind === 'paint' ? ' ws-sel' : '') + '" data-sel="paint">' +
        '<span class="ws-node-lbl">PAINT</span><span class="ws-node-name">' + _liveryName() + '</span><span class="ws-node-lv">FREE</span></button>';
  }

  function _renderStats() {
    var c = compileBuild(build, _partLevel), ab = ABILITIES[c.ability];
    // your HP is the hull plus the wings plus the thrusters
    function partHp(id) { var q = PART_BY_ID[id]; return q ? q.hp * partMult(_partLevel(id)) : 0; }
    var hH = partHp(build.hull || 'frame'), hW = partHp(build.wings), hE = partHp(build.engine);
    document.getElementById('ws-stats').innerHTML =
      '<div class="ws-stat ws-stat-wide"><span>HP</span><b>' + _fmt(c.hp) + '</b></div>' +
      '<div class="ws-stat-sub">hull ' + _fmt(hH) + ' + wings ' + _fmt(hW) + ' + thrusters ' + _fmt(hE) + '</div>' +
      '<div class="ws-stat"><span>BURST DPS</span><b>' + _fmt(c.burst) + '</b></div>' +
      '<div class="ws-stat"><span>SUSTAINED DPS</span><b>' + _fmt(c.sustained) + '</b></div>' +
      '<div class="ws-stat"><span>MASS</span><b>' + c.mass.toFixed(2) + '</b></div>' +
      '<div class="ws-stat"><span>SPEED</span><b>' + _pct(c.speed) + '</b></div>' +
      '<div class="ws-stat"><span>AGILITY</span><b>' + _pct(c.agility) + '</b></div>' +
      '<div class="ws-stat"><span>HEAVE</span><b>' + _pct(c.heave) + '</b></div>' +
      '<div class="ws-stat"><span>EVASION</span><b>' + _pct(c.evade) + '</b></div>' +
      '<div class="ws-stat"><span>CORE OUTPUT</span><b>' + _pct(c.output) + '</b></div>' +
      '<div class="ws-ability">' + ab.icon + ' <b>' + ab.name + '</b> [' + (hasTouchScreen ? 'ABILITY' : 'G') + ']<br><span>' + ab.desc + ' ' + c.abilityCd + 's cooldown.</span></div>' +
      '<div class="ws-note">Each gun has its own trigger. Bigger guns hit harder but add mass, and mass makes the whole ship slower and less agile. One special weapon (beam, missiles, charges) per ship. Core output: higher runs the guns cooler, lower recharges the ability faster.</div>';
  }

  function _renderList() {
    var kind = _wsSel.kind, list, size = null, html = '';
    hangarEl.classList.toggle('ws-painting', kind === 'paint');
    if (kind === 'paint') { _renderPaint(); return; }
    if (kind === 'core') list = CORES;
    else if (kind === 'hull') list = HULLS;
    else if (kind === 'wings') list = WINGS;
    else if (kind === 'engine') list = ENGINES;
    else {
      size = _wsSel.size || PART_BY_ID[build.weapons[_wsSel.slot]].size;
      list = WEAPONS.filter(function(w) { return w.size === size; });
    }

    var SIZE_NAME = { L:'LIGHT', M:'MEDIUM', H:'HEAVY' };
    var titles = { core:'CORES — power output and ability', hull:'HULLS — hull HP and mass',
                   wings:'WINGS — agility and armour', engine:'THRUSTERS — speed, heave and evasion',
                   weapon:'WEAPONS — ' + SLOT_NAMES[_wsSel.slot] + ' (' + (hasTouchScreen ? (_wsSel.slot ? 'R FIRE' : 'L FIRE') : (_wsSel.slot ? 'RIGHT CLICK' : 'LEFT CLICK')) + ')' };
    if (kind === 'weapon') {
      html += '<div class="ws-size-tabs">' + ['L','M','H'].map(function(sz) {
        return '<button class="ws-size-tab' + (sz === size ? ' on' : '') + '" data-act="size" data-size="' + sz + '">' +
          SIZE_NAME[sz] + ' · +' + WEAPON_MASS[sz].toFixed(2) + ' MASS</button>';
      }).join('') + '</div>';
    }

    list.forEach(function(p) {
      var owned = !!ownedParts[p.id], lvl = _partLevel(p.id);
      var equipped = kind === 'weapon' ? build.weapons[_wsSel.slot] === p.id : build[kind] === p.id;
      var candidate = equipped ? null : _buildWith(p.id);
      var btns = '';
      if (equipped) btns += '<button class="ws-btn ws-btn-on" disabled>✓ EQUIPPED</button>';
      else if (owned) btns += candidate
        ? '<button class="ws-btn ws-btn-equip" data-act="equip" data-id="' + p.id + '">EQUIP</button>'
        : '<button class="ws-btn ws-btn-locked" disabled>' + 'ONE SPECIAL PER SHIP' + '</button>';
      else if (p.campaignReward) btns += '<button class="ws-btn ws-btn-locked" disabled>BEAT THE CAMPAIGN</button>';
      else btns += '<button class="ws-btn ws-btn-buy" data-act="buy" data-id="' + p.id + '"' + (chips >= p.cost ? '' : ' disabled') + '>BUY ' + _fmt(p.cost) + '</button>';
      if (owned && lvl < MAX_PART_LEVEL) {
        var uc = upgradeCost(p, lvl + 1);
        btns += '<button class="ws-btn ws-btn-up" data-act="upgrade" data-id="' + p.id + '"' + (chips >= uc ? '' : ' disabled') + '>UPGRADE ' + _fmt(uc) + '</button>';
      }
      if (!equipped && !p.campaignReward) btns += '<button class="ws-btn ws-btn-trial" data-act="try" data-id="' + p.id + '">TRY</button>';

      var pips = '';
      for (var i = 1; i <= MAX_PART_LEVEL; i++) pips += '<i class="' + (owned && i <= lvl ? 'on' : '') + '"></i>';

      html += '<div class="ws-card rar-' + p.rarity + (equipped ? ' ws-card-on' : '') + '">' +
        '<div class="ws-card-top"><span class="ws-card-name">' + _esc(p.name) + '</span><span class="ws-rar">' + p.rarity.toUpperCase() + '</span></div>' +
        '<div class="ws-card-stats">' + _partStatsHtml(p, owned ? lvl : 1) + '</div>' +
        '<div class="ws-card-desc">' + _esc(p.desc) + '</div>' +
        '<div class="ws-card-meta"><span class="ws-pips">' + pips + '</span></div>' +
        '<div class="ws-btns">' + btns + '</div></div>';
    });
    document.getElementById('ws-list-title').textContent = titles[kind];
    document.getElementById('ws-list').innerHTML = html;
  }

  // 3D turntable of the current build (its own small renderer, only runs while
  // the workshop is open)
  var _wsPrev = null;
  function _renderPreview() {
    var cv = document.getElementById('ws-preview');
    if (!cv) return;
    if (!_wsPrev) {
      var r = new THREE.WebGLRenderer({ canvas: cv, antialias: true, alpha: true });
      r.setPixelRatio(Math.min(window.devicePixelRatio || 1, 2));
      r.outputEncoding = THREE.sRGBEncoding; r.toneMapping = THREE.ACESFilmicToneMapping; r.toneMappingExposure = 1.1;
      var sc = new THREE.Scene();
      sc.add(new THREE.HemisphereLight(0xbfd8ff, 0x20150a, 0.9));
      var key = new THREE.DirectionalLight(0xffffff, 1.4); key.position.set(4, 6, 5); sc.add(key);
      var rim = new THREE.DirectionalLight(0xff9a50, 0.8); rim.position.set(-5, 2, -6); sc.add(rim);
      var cam = new THREE.PerspectiveCamera(32, 1, 0.1, 100);
      cam.position.set(7.5, 4.2, 7.5); cam.lookAt(0, -0.2, 0);
      var pivot = new THREE.Group(); sc.add(pivot);
      _wsPrev = { r: r, sc: sc, cam: cam, pivot: pivot, ship: null, key: '' };
      (function spin() {
        if (hangarEl.style.display !== 'none') {
          var w = cv.clientWidth, h = cv.clientHeight;
          if (w && (cv.width !== Math.round(w * r.getPixelRatio()))) { r.setSize(w, h, false); cam.aspect = w / h; cam.updateProjectionMatrix(); }
          pivot.rotation.y += 0.006;
          r.render(sc, cam);
        }
        requestAnimationFrame(spin);
      }());
    }
    var key = JSON.stringify(build) + _skinKey(skin);
    if (key === _wsPrev.key) return;
    _wsPrev.key = key;
    if (_wsPrev.ship) _wsPrev.pivot.remove(_wsPrev.ship);
    _wsPrev.ship = buildShipFromBuild(build, 0xc0392b, skin).group;
    _wsPrev.pivot.add(_wsPrev.ship);
  }

  function renderHangar() {
    hangarChips.textContent = chips.toLocaleString();
    _renderPreview();
    _renderSchematic();
    _renderStats();
    _renderList();
  }

  function _equip(b) {
    if (_shipLocked()) return;
    build = b;
    applyShip();
    saveProgress();
    renderHangar();
  }

  document.getElementById('ws-schematic').addEventListener('click', function(e) {
    var btn = e.target.closest('[data-sel]');
    if (!btn) return;
    _wsSel = { kind: btn.dataset.sel, slot: btn.dataset.slot ? parseInt(btn.dataset.slot, 10) : 0, size: null };
    renderHangar();
  });

  // ── Workshop: paint shop (free; selected from the PAINT node) ──────────────
  function _liveryName() {
    var k = _skinKey(skin);
    for (var i = 0; i < PAINT_PRESETS.length; i++) if (_skinKey(PAINT_PRESETS[i][1]) === k) return PAINT_PRESETS[i][0];
    return 'CUSTOM';
  }
  function _thumb(t) { return t._url || (t._url = t._canvas.toDataURL()); }
  function _renderPaint() {
    var sk = skin, h = '';
    function sec(title, body) { return '<div class="pt-sec"><div class="pt-h">' + title + '</div>' + body + '</div>'; }
    function swatches(slot, stock) {
      var cur = sk[slot], out = '';
      out += '<button class="pt-def' + (!cur ? ' on' : '') + '" data-act="pcol" data-slot="' + slot + '" data-col="">' + (stock || 'STOCK') + '</button>';
      PAINT_SWATCHES.forEach(function(c) {
        out += '<button class="pt-c' + (cur === c ? ' on' : '') + '" style="background:' + c + '" data-act="pcol" data-slot="' + slot + '" data-col="' + c + '" aria-label="' + c + '"></button>';
      });
      var custom = cur && PAINT_SWATCHES.indexOf(cur) < 0;
      out += '<label class="pt-pick' + (custom ? ' on' : '') + '" title="Custom colour"' + (custom ? ' style="background:' + cur + '"' : '') + '>' +
             '<input type="color" data-slot="' + slot + '" value="' + (cur || '#b5bac1') + '">+</label>';
      return '<div class="pt-sw">' + out + '</div>';
    }
    function row(label, body) { return '<div class="pt-row"><span class="pt-lbl">' + label + '</span>' + body + '</div>'; }
    function tiles(act, lib, cur, thumb) {
      var out = '<button class="pt-tile' + (!cur ? ' on' : '') + '" data-act="' + act + '" data-id=""><span class="pt-none">∅</span><b>NONE</b></button>';
      Object.keys(lib).forEach(function(id) {
        out += '<button class="pt-tile' + (cur === id ? ' on' : '') + '" data-act="' + act + '" data-id="' + id + '"><img alt="" src="' + thumb(id) + '"><b>' + lib[id] + '</b></button>';
      });
      return '<div class="pt-tiles">' + out + '</div>';
    }
    var hullCol = _hx(sk.hull, 0xb5bac1);
    h += sec('LIVERIES', '<div class="pt-chips">' + PAINT_PRESETS.map(function(p, i) {
      return '<button class="pt-chip' + (_liveryName() === p[0] ? ' on' : '') + '" data-act="ppre" data-i="' + i + '">' + p[0] + '</button>';
    }).join('') + '<button class="pt-chip pt-rand" data-act="prand">⚄ RANDOMIZE</button></div>');
    h += sec('COLOURS', PAINT_SLOTS.map(function(s) { return row(s[1], swatches(s[0])); }).join(''));
    h += sec('FINISH', '<div class="pt-chips">' + Object.keys(PAINT_FINISH).map(function(id) {
      return '<button class="pt-chip' + ((sk.finish || 'satin') === id ? ' on' : '') + '" data-act="pfin" data-id="' + id + '">' + PAINT_FINISH[id].name + '</button>';
    }).join('') + '</div>');
    h += sec('PATTERN', tiles('ppat', PAINT_PATTERNS, sk.pattern, function(id) { return _thumb(_patternTex(id, hullCol, sk.patternCol || '#2a2c31')); }) +
             (sk.pattern ? row('PATTERN COLOUR', swatches('patternCol')) : ''));
    h += sec('WING EMBLEM', tiles('pemb', PAINT_EMBLEMS, sk.emblem, function(id) { return _thumb(_emblemTex(id, '#e7eaee')); }) +
             (sk.emblem ? row('EMBLEM COLOUR', swatches('emblemCol', 'WHITE')) : ''));
    h += sec('NOSE ART', tiles('pnose', PAINT_NOSE, sk.nose, function(id) { return _thumb(_noseTex(id, false)); }));
    h += sec('HULL NUMBER', '<div class="pt-chips"><button class="pt-chip' + (sk.num == null ? ' on' : '') + '" data-act="pnum" data-n="">NONE</button>' +
             '<input id="pt-num" type="number" min="0" max="99" inputmode="numeric" placeholder="00–99" value="' + (sk.num == null ? '' : sk.num) + '"></div>' +
             (sk.num != null ? row('NUMBER COLOUR', swatches('numCol', 'WHITE')) : ''));
    h += '<div class="pt-note">Paint is free. Other pilots see it in explore, ranked and 5v5; in team battles your stripes show your team colour.</div>';
    document.getElementById('ws-list-title').textContent = 'PAINT SHOP — ' + _liveryName();
    // keep the scroll position when the panel redraws after each pick
    var list = document.getElementById('ws-list'), body = document.getElementById('ws-body'), y1 = list.scrollTop, y2 = body.scrollTop;
    list.innerHTML = h;
    list.scrollTop = y1; body.scrollTop = y2;
  }
  function _setSkin(ns, keepList) {
    skin = _cleanSkin(ns);
    saveProgress();
    applyShip();                     // menu showcase + chase-cam ship
    _renderPreview();
    if (!keepList) { _renderPaint(); _renderSchematic(); }
  }
  function _paintAct(btn) {
    var a = btn.dataset.act, ns = JSON.parse(JSON.stringify(skin)), pick = function(l) { return l[Math.floor(Math.random() * l.length)]; };
    if (a === 'pcol') { if (btn.dataset.col) ns[btn.dataset.slot] = btn.dataset.col; else delete ns[btn.dataset.slot]; }
    else if (a === 'pfin') ns.finish = btn.dataset.id;
    else if (a === 'ppat') { if (btn.dataset.id) ns.pattern = btn.dataset.id; else delete ns.pattern; }
    else if (a === 'pemb') { if (btn.dataset.id) ns.emblem = btn.dataset.id; else delete ns.emblem; }
    else if (a === 'pnose') { if (btn.dataset.id) ns.nose = btn.dataset.id; else delete ns.nose; }
    else if (a === 'pnum') delete ns.num;
    else if (a === 'ppre') ns = JSON.parse(JSON.stringify(PAINT_PRESETS[+btn.dataset.i][1]));
    else if (a === 'prand') {
      ns = { hull: pick(PAINT_SWATCHES), accent: pick(PAINT_SWATCHES), stripe: pick(PAINT_SWATCHES), trim: pick(PAINT_SWATCHES),
             glow: pick(PAINT_SWATCHES), finish: pick(Object.keys(PAINT_FINISH)) };
      if (Math.random() < 0.45) { ns.pattern = pick(Object.keys(PAINT_PATTERNS)); ns.patternCol = pick(PAINT_SWATCHES); }
      if (Math.random() < 0.75) { ns.emblem = pick(Object.keys(PAINT_EMBLEMS)); ns.emblemCol = pick(PAINT_SWATCHES); }
      if (Math.random() < 0.35) ns.nose = pick(Object.keys(PAINT_NOSE));
      if (Math.random() < 0.5) { ns.num = Math.floor(Math.random() * 100); ns.numCol = pick(PAINT_SWATCHES); }
    } else return false;
    _setSkin(ns);
    return true;
  }
  (function() {
    var list = document.getElementById('ws-list');
    // Custom colour: preview while dragging, redraw the panel when it's picked
    list.addEventListener('input', function(e) {
      var t = e.target;
      if (t.type === 'color' && t.dataset.slot) { var ns = JSON.parse(JSON.stringify(skin)); ns[t.dataset.slot] = t.value; _setSkin(ns, true); }
    });
    list.addEventListener('change', function(e) {
      var t = e.target, ns;
      if (t.type === 'color' && t.dataset.slot) { ns = JSON.parse(JSON.stringify(skin)); ns[t.dataset.slot] = t.value; _setSkin(ns); }
      else if (t.id === 'pt-num') {
        ns = JSON.parse(JSON.stringify(skin));
        var n = parseInt(t.value, 10);
        if (n >= 0 && n <= 99) ns.num = n; else delete ns.num;
        _setSkin(ns);
      }
    });
  }());

  document.getElementById('ws-list').addEventListener('click', function(e) {
    var btn = e.target.closest('[data-act]');
    if (!btn || btn.disabled) return;
    if (_wsSel.kind === 'paint') { _paintAct(btn); return; }
    var act = btn.dataset.act, id = btn.dataset.id, p = id && PART_BY_ID[id];
    if (act === 'size') {
      _wsSel.size = btn.dataset.size;
      _renderList();
    } else if (act === 'equip' && p && ownedParts[id]) {
      var nb = _buildWith(id);
      if (nb) _equip(nb);
    } else if (act === 'buy' && p && !ownedParts[id] && !p.campaignReward && chips >= p.cost) {
      chips -= p.cost;
      ownedParts[id] = 1;
      var bb = _buildWith(id);
      if (bb) _equip(bb); else { saveProgress(); renderHangar(); }
      updateHomeInfo();
    } else if (act === 'upgrade' && p && ownedParts[id] && ownedParts[id] < MAX_PART_LEVEL) {
      var cost = upgradeCost(p, ownedParts[id] + 1);
      if (chips < cost) return;
      chips -= cost;
      ownedParts[id]++;
      applyShip(); saveProgress(); renderHangar(); updateHomeInfo();
    } else if (act === 'try' && p) {
      startTrial(id);
    }
  });

  // ── Trial flight: the current build with one part swapped in ──────────────
  // Lets players test any part (owned or not) against easy bots before spending.
  function _trialBuildFor(id) {
    var p = PART_BY_ID[id], b = _copyBuild(build);
    if (p.kind !== 'weapon') { b[p.kind] = id; return b; }
    var slot = _wsSel.kind === 'weapon' ? _wsSel.slot : 0;
    b.weapons[slot] = id;
    // A second special weapon can't fly alongside the first: try it with a twin cannon
    if (!compileBuild(b)) b.weapons[1 - slot] = 'twin';
    return b;
  }

  function startTrial(partId) {
    var p = PART_BY_ID[partId];
    if (!p) return;
    gameMode  = 'trial';
    levelCfg  = TRIAL_CFG;
    applyBuild(_trialBuildFor(partId));   // never saved -- exitTrial restores the real build
    maxHp = buildMaxHp;

    trialShipNameEl.textContent = p.name;
    trialBannerEl.style.display = 'flex';

    hangarEl.style.display   = 'none';
    homeEl.style.display     = 'none';
    goEl.style.display       = 'none';
    pauseEl.style.display    = 'none';
    hudEl.style.display      = 'block';
    crosshair.style.display  = 'block';
    bossHpWrap.style.display = 'none';
    bossRef = null;

    score = 0; kills = 0; wave = 1;
    hp = maxHp; heat = 0; overheated = false; fireCd = 0;
    _resetAbility();
    waveTimer = 0; mouseDx = 0; mouseDy = 0;
    missileAmmo = MAX_MISSILES; reloadTimer = 0;
    venomCharges = MAX_VENOM_CHARGES; venomRechargeTimer = 0;
    lockTarget = null; lockTimer = 0; lockAcquired = false;
    burstQueue = [];

    camera.position.set(0, 0, 0);
    camera.quaternion.set(0, 0, 0, 1); _resetFlight();
    enemies.concat(pBullets).concat(eBullets).concat(particles).forEach(function(o) {
      var m = o.mesh || o; if (m.parent) m.parent.remove(m);
    });
    enemies = []; pBullets = []; eBullets = []; particles = [];

    spawnQ   = 3;
    spawnCd  = 0.6;
    spawnInt = 1.8;
    showWaveMsg('TRIAL — ' + p.name);

    gameState = 'playing';
    refreshHUD(); refreshMissileHUD(); refreshVenomHUD();
    showTouchControls();
    try { document.body.requestPointerLock(); } catch(e) {}
  }

  function exitTrial() {
    applyShip();
    trialBannerEl.style.display = 'none';
    // Leaving from the pause menu: close it, and stop being in trial mode so
    // its buttons can't send us back here or resume a flight behind the menu
    pauseEl.style.display = 'none';
    goEl.style.display    = 'none';
    gameMode = 'survival';

    enemies.concat(pBullets).concat(eBullets).concat(particles).forEach(function(o) {
      var m = o.mesh || o; if (m.parent) m.parent.remove(m);
    });
    enemies = []; pBullets = []; eBullets = []; particles = [];

    gameState = 'home';
    hudEl.style.display       = 'none';
    crosshair.style.display   = 'none';
    lkIndicator.style.display = 'none';
    bossHpWrap.style.display  = 'none';
    _releaseTriggers();
    hideTouchControls();
    try { document.exitPointerLock(); } catch(e) {}
    openHangar();
  }

  // ── 5v5 Team Battle ────────────────────────────────────────────────────────
  function startTeamBattle() {
    gameMode = 'team'; wave = 5;
    homeEl.style.display    = 'none'; goEl.style.display  = 'none';
    pauseEl.style.display   = 'none'; hudEl.style.display = 'block';
    crosshair.style.display = 'block';
    bossHpWrap.style.display = 'none'; bossRef = null;

    score = 0; kills = 0;
    _prepPlayerForRun(); heat = 0; overheated = false; fireCd = 0;
    waveTimer = 0; mouseDx = 0; mouseDy = 0;
    missileAmmo = MAX_MISSILES; reloadTimer = 0;
    venomCharges = MAX_VENOM_CHARGES; venomRechargeTimer = 0;
    lockTarget = null; lockTimer = 0; lockAcquired = false;
    burstQueue = [];
    teamPlayerKills = 0; teamEnemyKills = 0;
    teamMatchTimer  = 120;
    playerRespawning = false; playerRespTimer = 0;
    _respawnQueue = [];
    playerRespOverlay.style.display = 'none'; _killCam.stop();

    var allObjs = enemies.concat(pBullets).concat(eBullets).concat(particles)
                         .concat(allies).concat(allyBullets);
    allObjs.forEach(function(o) { var m=o.mesh||o; if(m.parent) m.parent.remove(m); });
    enemies=[]; pBullets=[]; eBullets=[]; particles=[]; allies=[]; allyBullets=[];

    _randomizeAllyConfig();
    levelCfg = _adaptedTeamEnemyCfg();
    var _seed = _teamSeed !== null ? _teamSeed : ((Math.random() * 4294967296) >>> 0);
    _teamSeed = null;
    var _map = _buildPlanetMap(_seed);
    _placePlayerAtSpawn();
    for (var i = 0; i < 4; i++) spawnAlly(i);
    spawnQ = 5; spawnCd = 0.4; spawnInt = 0.5;
    _pvp.begin();            // online: real players take their slots; AI fills the rest
    var _tier = _teamTier();
    showWaveMsg(_map.name + '  ·  ' + (_map.biome.title || '') + '  ·  TIER ' + _tier);
    if (_map.biome.brief) setTimeout(function() { if (gameMode === 'team' && _planet) _acx.radio('OVERWATCH', _map.biome.brief); }, 2600);
    allyHudEl.style.display = 'flex';
    teamMatchHudEl.style.display = 'flex';
    updateTeamMatchHUD();
    refreshAllyHUD();
    gameState = 'playing';
    refreshHUD(); refreshMissileHUD(); refreshVenomHUD();
    showTouchControls();
    try { document.body.requestPointerLock(); } catch(e) {}
  }

  // ── Battle mode dialog ─────────────────────────────────────────────────────
  function _showBattleDialog() {
    if (_guest) { document.getElementById('sa-battle-ai').click(); return; }   // guests: AI only
    document.getElementById('sa-battle-dialog').style.display = 'flex';
  }
  document.getElementById('sa-battle-ai').addEventListener('click', function() {
    document.getElementById('sa-battle-dialog').style.display = 'none';
    _stellarOnline = false; _onlineNames = {};
    _pvp.end();
    startTeamBattle();
  });
  document.getElementById('sa-battle-cancel').addEventListener('click', function() {
    document.getElementById('sa-battle-dialog').style.display = 'none';
  });
  document.getElementById('sa-battle-online').addEventListener('click', function() {
    document.getElementById('sa-battle-dialog').style.display = 'none';
    _stellarConnectOnline();
  });
  document.getElementById('sa-lobby-cancel').addEventListener('click', function() {
    document.getElementById('sa-lobby').style.display = 'none';
    if (_stellarWS) { try { _stellarWS.close(); } catch(e){} _stellarWS = null; }
    _stellarOnline = false;
  });

  // ── Online WS networking ───────────────────────────────────────────────────
  function _stellarConnectOnline() {
    var lobbyEl    = document.getElementById('sa-lobby');
    var lobbyList  = document.getElementById('sa-lobby-list');
    var lobbyStatus= document.getElementById('sa-lobby-status');
    var roomIdEl   = document.getElementById('sa-room-id');
    lobbyEl.style.display = 'flex';
    roomIdEl.textContent  = 'CONNECTING…';
    lobbyStatus.textContent = 'CONNECTING TO SERVER…';
    _onlineNames = {};

    var wsUrl = _serverWsUrl();

    // Two teams of 5: even slots are team A, odd slots team B (same rule as the server)
    function renderLobby(players) {
      var html = '<div style="display:grid;grid-template-columns:1fr 1fr;gap:6px 14px;">';
      var order = [0, 1, 2, 3, 4, 5, 6, 7, 8, 9];
      html += '<div style="font-size:.66em;letter-spacing:.2em;color:#7cc4ff;">TEAM A</div><div style="font-size:.66em;letter-spacing:.2em;color:#ff8a7a;">TEAM B</div>';
      for (var oi = 0; oi < order.length; oi++) {
        var i = order[oi];
        var p = null;
        for (var k = 0; k < players.length; k++) if (players[k].slot === i) { p = players[k]; break; }
        if (p) {
          var you = p.slot === _stellarMySlot;
          html += '<div style="padding:6px 12px;border:1px solid '+(you?'#ff4':'#0df6')+';font-size:.72em;letter-spacing:.12em;color:'+(you?'#ff4':'#0df')+';">'+(you?'▶ YOU — ':'')+(p.isBot?'AI · ':'')+p.name+'</div>';
        } else {
          html += '<div style="padding:6px 12px;border:1px solid #1a2a3a;font-size:.72em;letter-spacing:.12em;color:#1a2a3a;">[ WAITING… ]</div>';
        }
      }
      lobbyList.innerHTML = html + '</div>';
    }

    try { _stellarWS = new WebSocket(wsUrl); } catch(e) { _stellarFallbackLocal(); return; }

    // Sign this socket in first; the server only lets verified accounts join and
    // uses the account name (players can't pick someone else's)
    _stellarWS.onopen = function() {
      _stellarWS.send(JSON.stringify({ type:'login_token', user:_currentUser, token:_sessionToken() }));
    };
    _stellarWS.onerror = function() { _stellarFallbackLocal(); };
    _stellarWS.onclose = function() { if (_stellarOnline && gameState !== 'playing') _stellarFallbackLocal(); };

    _stellarWS.onmessage = function(ev) {
      var msg; try { msg = JSON.parse(ev.data); } catch(e) { return; }
      switch (msg.type) {
        case 'auth_ok':
          _stellarWS.send(JSON.stringify({ type:'join', game:'stellar', build:_buildForServer(), skin:skin }));
          break;
        case 'auth_err':
          _stellarFallbackLocal();
          break;
        case 'suspended':
          // The main connection signs the player out; just drop the lobby quietly
          // (falling back to a local match here would start a game after sign-out)
          _stellarWS.onclose = null;
          try { _stellarWS.close(); } catch(e) {}
          _stellarWS = null; _stellarOnline = false;
          if (_stellarReportT) { clearInterval(_stellarReportT); _stellarReportT = null; }
          document.getElementById('sa-lobby').style.display = 'none';
          break;
        case 'lobby':
          _stellarMySlot = msg.yourSlot;
          _stellarRoomId = msg.roomId;
          roomIdEl.textContent = 'ROOM: ' + msg.roomId.toUpperCase();
          renderLobby(msg.players);
          lobbyStatus.textContent = 'WAITING… (' + msg.players.length + '/10)  ·  EMPTY SLOTS FILL WITH AI';
          break;
        case 'joined':
          lobbyStatus.textContent = 'PLAYER JOINED…';
          break;
        case 'start':
          _stellarOnline = true;
          _onlineNames = {}; _roomScore = null;
          _pvp.prepare(function(m) { if (_stellarWS && _stellarWS.readyState === 1) _stellarWS.send(JSON.stringify(m)); }, msg.yourTeam);
          msg.players.forEach(function(p) {
            if (p.slot !== _stellarMySlot) _onlineNames[p.slot - (_stellarMySlot > 0 ? 1 : 0)] = p.name;
          });
          lobbyEl.style.display = 'none';
          _teamSeed = 'room:' + _stellarRoomId;
          startTeamBattle();
          // Report our kills/hull every 2s: feeds teammates' scoreboards and lets
          // the server sanity-check the numbers (impossible kill rates = cheating)
          if (_stellarReportT) clearInterval(_stellarReportT);
          _stellarReportT = setInterval(function() {
            if (!_stellarOnline || gameMode !== 'team' || !_stellarWS || _stellarWS.readyState !== 1) return;
            _stellarWS.send(JSON.stringify({ type:'ally_kills', kills: kills, hp: Math.max(0, Math.round(hp)) }));
          }, 2000);
          break;
        case 'ally_kills':
          // Update team score from real player relay (add their kills to our running total)
          if (_stellarOnline && gameMode === 'team') {
            teamPlayerKills = Math.max(teamPlayerKills, msg.kills || 0);
            updateTeamMatchHUD();
          }
          break;
        case 'room_score': _roomScore = { a: msg.a, b: msg.b }; updateTeamMatchHUD(); break;
        case 'pvp_hello': case 'pvp_roster': case 'pvp_snap': case 'pvp_hurt': case 'pvp_kill':
          _pvp.onMsg(msg); break;
        case 'ping': _stellarWS.send(JSON.stringify({type:'pong'})); break;
      }
    };
  }

  function _stellarFallbackLocal() {
    document.getElementById('sa-lobby').style.display = 'none';
    if (_stellarReportT) { clearInterval(_stellarReportT); _stellarReportT = null; }
    _stellarOnline = false;
    _onlineNames = {};
    if (_stellarWS) { try { _stellarWS.close(); } catch(e){} _stellarWS = null; }
    startTeamBattle();
  }

  function spawnAlly(idx) {
    var cfg = _allyConfig[idx];
    var col = cfg.col;
    // Wingmen fly random builds from the workshop catalogue, in their squadron colour
    var g = new THREE.Group();
    var model = buildShipFromBuild(cfg.build || (cfg.build = _randomAllyBuild()), col);
    g.add(model.group);
    var eng = model.eng;
    eng.material.color.setHex(col);

    var shield = new THREE.Mesh(new THREE.SphereGeometry(2.2, 12, 10),
      new THREE.MeshBasicMaterial({ color: col, transparent: true, opacity: 0 }));
    g.add(shield);

    var offsets = [
      new THREE.Vector3(-10, 0, 10), new THREE.Vector3( 10, 0, 10),
      new THREE.Vector3(-18, 0, 16), new THREE.Vector3( 18, 0, 16)
    ];
    g.position.copy(offsets[idx]);
    if (_planet) { var _sa = _planet.map.spawnPoint(_pvp.side()); g.position.add(_tempV.set(_sa.x, _sa.y, _sa.z)); }
    var _as = _roleStats(ALLY_BASE, cfg.role || AI_ROLES[0], col);
    g.userData = {
      hp: _as.hp, maxHp: _as.hp, isAlly: true, allyIdx: idx,
      col: col, name: cfg.name, eng: eng, shield: shield,
      fireTimer: 0.5 + idx * 0.25, fireInt: _as.fireInt, spd: _as.speed,
      fireDmg: _as.fireDmg, fireSpd: _as.fireSpd, fireSpread: _as.fireSpread,
      strafeAngle: idx * Math.PI * 0.5
    };
    scene.add(g);
    allies.push(g);
  }

  // ── 5v5 planet battlefields (terrain from js/terrain.js) ──────────────────
  // A seeded planet surface: mountains, a river valley, rock tunnels, crash
  // sites. Same seed = same planet, so ranked/online squads share the map.
  var _planet = null;           // { map, built } while a 5v5 runs
  var _planetHidden = [];       // space backdrop hidden while on the surface
  var _planetSaved = null;      // background + bloom to restore afterwards
  var _teamSeed = null;         // set by ranked / online lobbies before a match
  var _crashCd = 0, _gpwsT = 0;
  var _planetT = 0, _quirkCd = 0, _qF = new THREE.Vector3();   // match clock for the planet's gravity quirks

  // The planet pushes every ship the same way: low/heavy gravity, tides,
  // gravity wells and vents (see AegisTerrain worlds). Returns the push (m/s).
  function _planetPush(obj, dt) {
    var f = _planet.map.force(obj.position.x, obj.position.y, obj.position.z, _planetT, _qF);
    obj.position.x += f.x * dt; obj.position.y += f.y * dt; obj.position.z += f.z * dt;
    return f;
  }
  function _planetQuirks(dt) {
    _quirkCd -= dt;
    var f = _planetPush(camera, dt), side = Math.hypot(f.x, f.z);
    if (_quirkCd > 0 || playerRespawning) return;
    if (side > 5) { _acx.callout('GRAVITY WELL', 'miss'); _quirkCd = 4; }
    else if (f.y > 30) { _acx.callout('VENT ERUPTING', 'miss'); _quirkCd = 4; }
  }

  function _buildPlanetMap(seed) {
    _clearTeamMap();
    var map = AegisTerrain.generate(seed, { res: hasTouchScreen ? 112 : 160, lite: hasTouchScreen });
    var built = AegisTerrain.build(THREE, map);
    built.objects.forEach(function(o) { scene.add(o); _teamMapObjs.push(o); });
    _teamMapColliders = built.colliders.slice();
    _teamMapBoundary = map.B;
    var top = 0;
    for (var x = -map.B; x <= map.B; x += 8) for (var z = -map.B; z <= map.B; z += 8) top = Math.max(top, map.heightAt(x, z));
    map.ceiling = Math.max(map.ceiling, top + 45);
    _planet = { map: map, built: built };
    _planetT = 0; _quirkCd = 3;

    _planetHidden = [];
    scene.children.forEach(function(o) {
      if (o.visible && (o.isPoints || nebulaObjs.indexOf(o) >= 0 || planets.indexOf(o) >= 0)) { o.visible = false; _planetHidden.push(o); }
    });
    _planetSaved = { bg: scene.background, bloomT: bloomPass ? bloomPass.threshold : 0, bloomS: bloomPass ? bloomPass.strength : 0 };
    _teamMapFogSaved = scene.fog;
    scene.fog = built.fog;
    scene.background = new THREE.Color(map.biome.fog);
    // Daylight terrain would bloom at the space threshold
    if (bloomPass) { bloomPass.threshold = 0.88; bloomPass.strength = 0.9; }
    return map;
  }

  function _placePlayerAtSpawn() {
    camera.quaternion.set(0, 0, 0, 1); _resetFlight();
    if (_planet) {
      var s = _planet.map.spawnPoint(_pvp.side());
      camera.position.set(s.x + (Math.random() - 0.5) * 24, s.y, s.z);   // team A noses -z, at the enemy side
      if (_pvp.side() === 'b') camera.quaternion.setFromAxisAngle(_yUp, Math.PI);
    } else camera.position.set(0, 0, 0);
  }

  // Ground proximity: PULL UP warning, crash damage, bounce off the surface
  function _planetGroundCheck(dt) {
    var m = _planet.map, p = camera.position;
    var gy = m.heightAt(p.x, p.z), agl = p.y - gy, sink = -flight.vel.y;
    _crashCd -= dt; _gpwsT -= dt;
    if (!playerRespawning && agl < 40 && sink > 5 && agl / sink < 2.4 && _gpwsT <= 0) {
      _acx.callout('PULL UP', 'miss'); _gpwsT = 1.4;
    }
    if (agl >= 2.4) return;
    p.y = gy + 2.4;
    if (flight.vel.y < 0) flight.vel.y = -flight.vel.y * 0.3;
    if (sink > 3 && _crashCd <= 0 && !playerRespawning) {
      _crashCd = 0.6;
      explode(p.clone().add(new THREE.Vector3(0, -2, 0)), 0x8a7a66, 22);
      _acx.hurt(6 + sink * 2.4);
    }
  }

  function _clearTeamMap() {
    _teamMapObjs.forEach(function(o) {
      scene.remove(o);
      o.traverse(function(c) {
        if (c.geometry) c.geometry.dispose();
        if (c.material) c.material.dispose();
      });
    });
    _teamMapObjs = []; _teamMapColliders = [];
    _teamMapBoundary = 0;
    if (_teamMapFogSaved !== undefined) { scene.fog = _teamMapFogSaved; _teamMapFogSaved = undefined; }
    _planetHidden.forEach(function(o) { o.visible = true; });
    _planetHidden = [];
    if (_planetSaved) {
      scene.background = _planetSaved.bg;
      if (bloomPass) { bloomPass.threshold = _planetSaved.bloomT; bloomPass.strength = _planetSaved.bloomS; }
      _planetSaved = null;
    }
    _planet = null;
  }

  function _pushOutOfObstacles(pos, pr) {
    if (_planet) {
      var _gy = _planet.map.heightAt(pos.x, pos.z) + pr;
      if (pos.y < _gy) pos.y = _gy;
    }
    for (var i = 0; i < _teamMapColliders.length; i++) {
      var c = _teamMapColliders[i];
      if (c.t === 'b') {
        var ex = c.hw + pr, ey = c.hh + pr, ez = c.hd + pr;
        var dx = pos.x - c.cx, dy = pos.y - c.cy, dz = pos.z - c.cz;
        if (Math.abs(dx) >= ex || Math.abs(dy) >= ey || Math.abs(dz) >= ez) continue;
        var ox = ex - Math.abs(dx), oy = ey - Math.abs(dy), oz = ez - Math.abs(dz);
        if (ox <= oy && ox <= oz) pos.x += (dx >= 0 ? ox : -ox);
        else if (oz <= oy)        pos.z += (dz >= 0 ? oz : -oz);
        else                      pos.y += (dy >= 0 ? oy : -oy);
      } else {
        var ddx = pos.x - c.cx, ddz = pos.z - c.cz;
        var d2d = Math.sqrt(ddx * ddx + ddz * ddz);
        if (pos.y < c.cy - c.hh - pr || pos.y > c.cy + c.hh + pr) continue;
        if (d2d >= c.r + pr) continue;
        if (d2d < 0.001) { pos.x += c.r + pr; continue; }
        var inv = (c.r + pr) / d2d;
        pos.x = c.cx + ddx * inv;
        pos.z = c.cz + ddz * inv;
      }
    }
  }

  // ── Ship-on-ship collisions + solid world for everything ──────────────────
  // Every ship is a sphere sized to its model. Ships never pass through each
  // other: overlaps are pushed apart, and a hard hit (closing speed) damages
  // both sides. Ramming a bot to death is your kill. Online pilots are moved
  // by their own client, so a collision only shoves and hurts you.
  var _colBox = new THREE.Box3(), _colSz = new THREE.Vector3();
  function _shipR(o) {
    var ud = o.userData;
    if (ud._colR) return ud._colR;
    _colBox.setFromObject(o); _colBox.getSize(_colSz);
    var r = Math.max(_colSz.x, _colSz.y, _colSz.z) * 0.42;
    ud._colR = isFinite(r) && r > 0 ? Math.max(1.6, Math.min(9, r)) : 2.4;
    return ud._colR;
  }
  function _solidShip(o) {
    var ud = o.userData;
    return o.visible !== false && !ud.isBoss && !ud.dying && ud.hp > 0 && !!o.parent;
  }
  // World geometry that stops bullets and missiles in this mode
  function _solidAt(p) {
    if (gameMode !== 'explore' && (gameMode === 'team' || _planet)) { if (_bulletHitsMapCol(p)) return true; }
    if (gameMode === 'explore' && _explore.solidAt(p)) return true;
    return false;
  }
  // Ships don't collide with you or with each other (removed Dec 2026). In
  // exploration the bots still keep out of the rocks, like you do.
  function _collideShips(dt) {
    if (gameMode !== 'explore') return;
    for (var i = 0; i < enemies.length; i++) if (_solidShip(enemies[i]) && !enemies[i].userData.isRemote) _explore.solidPush(enemies[i].position, _shipR(enemies[i]));
    for (i = 0; i < allies.length; i++) if (_solidShip(allies[i]) && !allies[i].userData.isRemote) _explore.solidPush(allies[i].position, _shipR(allies[i]));
  }

  function _bulletHitsMapCol(pos) {
    if (_planet && pos.y < _planet.map.heightAt(pos.x, pos.z)) return true;
    for (var i = 0; i < _teamMapColliders.length; i++) {
      var c = _teamMapColliders[i];
      if (c.t === 'b') {
        if (Math.abs(pos.x-c.cx) < c.hw+0.6 && Math.abs(pos.y-c.cy) < c.hh+0.6 && Math.abs(pos.z-c.cz) < c.hd+0.6) return true;
      } else {
        var dx=pos.x-c.cx, dz=pos.z-c.cz;
        if (Math.abs(pos.y-c.cy) < c.hh+0.6 && dx*dx+dz*dz < (c.r+0.6)*(c.r+0.6)) return true;
      }
    }
    return false;
  }

  function killAlly(idx) {
    var a = allies[idx];
    var allyIdx = a.userData.allyIdx;
    explode(a.position, a.userData.col, 45);
    disposeGroup(a); scene.remove(a);
    allies.splice(idx, 1);
    if (gameMode === 'team') {
      teamEnemyKills++;
      _respawnQueue.push({ timer: 15, type: 'ally', allyIdx: allyIdx });
      updateTeamMatchHUD();
    }
    refreshAllyHUD();
  }

  function flashAlly(ally) {
    if (!ally || !ally.userData.shield) return;
    ally.userData.shield.material.opacity = 0.45;
    var ud = ally.userData;
    setTimeout(function() { if (ud.shield) ud.shield.material.opacity = 0; }, 110);
  }

  // aimAt: the point the wingman's pilot brain chose (lead + its own error)
  function fireAllyBullet(ally, aimAt) {
    _tempV.subVectors(aimAt, ally.position).normalize();
    _tempV.x += (Math.random()-0.5) * 0.06;
    _tempV.y += (Math.random()-0.5) * 0.06;
    _tempV.normalize();
    var dir = _tempV.clone();
    var m = new THREE.Mesh(_geoCache.cannon, _getMat(ally.userData.col));
    m.quaternion.setFromUnitVectors(_yUp, dir);
    m.position.copy(ally.position).addScaledVector(dir, 1.5);
    scene.add(m);
    allyBullets.push({ mesh: m, dir: dir, life: 2.0, spd: 75, dmg: 8 });
  }

  function updateAllies(dt) {
    for (var i = allies.length-1; i >= 0; i--) {
      var a  = allies[i];
      var ud = a.userData;
      var nearest = null, nearestDist = Infinity;
      for (var j = 0; j < enemies.length; j++) {
        var d = a.position.distanceTo(enemies[j].position);
        if (d < nearestDist) { nearestDist = d; nearest = enemies[j]; }
      }
      if (!nearest) continue;
      // Wingmen fly the same pilot brain, hunting the nearest enemy. Their threat
      // is whichever enemy pilot has them in its sights.
      ud.speed = ud.spd;
      var thr = null;
      for (var k = 0; k < enemies.length; k++) {
        var ea = enemies[k].userData.ai;
        if (!ea || !ea.fwd) continue;
        _tempV.subVectors(a.position, enemies[k].position);
        var dk = _tempV.length();
        if (dk < 240 && _tempV.dot(ea.fwd) / (dk || 1) > 0.965) { _aiThreat.pos = enemies[k].position; _aiThreat.fwd.copy(ea.fwd); thr = _aiThreat; break; }
      }
      _aiOpts.target = nearest.position; _aiOpts.targetVel = nearest.userData.vel || _aiZero;
      _aiOpts.threat = thr; _aiOpts.missile = false;
      _aiOpts.fireRange = 230; _aiOpts.bulletSpd = 75; _aiOpts.fireInt = ud.fireInt;
      _aiOpts.difficulty = 0.55; _aiOpts.hostile = false;
      _aiOpts.ground = _planet ? _aiGround : null;
      _aiOpts.bound = _teamMapBoundary; _aiOpts.sphere = 0; _aiOpts.speedMult = 1; _aiOpts.style = _aiOpts.gun = null;
      var aimAt = _ai.step(a, ud, _aiOpts, dt);
      if (_planet) {
        _planetPush(a, dt);
        _pushOutOfObstacles(a.position, 1.8);
        var _ag = _planet.map.heightAt(a.position.x, a.position.z) + 4;
        if (a.position.y < _ag) a.position.y = _ag;
      }
      if (aimAt) fireAllyBullet(a, aimAt);
    }
  }

  function refreshAllyHUD() {
    if (gameMode !== 'team') { allyHudEl.style.display = 'none'; return; }
    var html = '';
    _allyConfig.forEach(function(cfg, idx) {
      var alive = null;
      for (var i = 0; i < allies.length; i++) {
        if (allies[i].userData.allyIdx === idx) { alive = allies[i]; break; }
      }
      var hex = '#' + cfg.col.toString(16).padStart(6, '0');
      if (alive) {
        var pct = Math.max(0, Math.round(alive.userData.hp / alive.userData.maxHp * 100));
        html += '<div class="ally-slot">' +
          '<span class="ally-slot-name" style="color:' + hex + '">' + cfg.name + '</span>' +
          '<div class="ally-hp-bg"><div class="ally-hp-fill" style="width:' + pct + '%;background:' + hex + '"></div></div>' +
          '</div>';
      } else {
        var respTimer = '';
        if (gameMode === 'team') {
          for (var ri = 0; ri < _respawnQueue.length; ri++) {
            if (_respawnQueue[ri].type === 'ally' && _respawnQueue[ri].allyIdx === idx) {
              respTimer = ' ' + Math.ceil(_respawnQueue[ri].timer) + 's';
              break;
            }
          }
        }
        html += '<div class="ally-slot ally-dead">' +
          '<span class="ally-slot-name">✕ ' + cfg.name + respTimer + '</span>' +
          '<div class="ally-hp-bg"><div class="ally-hp-fill" style="width:0%"></div></div>' +
          '</div>';
      }
    });
    allySlotsEl.innerHTML = html;
  }

  function updateTeamMatchHUD(dt) {
    if (gameMode !== 'team') return;
    var sec = Math.max(0, Math.ceil(teamMatchTimer));
    var m = Math.floor(sec / 60), s = sec % 60;
    teamTimerEl.textContent = m + ':' + (s < 10 ? '0' : '') + s;
    var rk = _ranked.isActive(), os = _onlineScore();
    teamScoreOurEl.textContent   = rk ? _ranked.scores().ours   : os ? os.ours   : teamPlayerKills;
    teamScoreTheirEl.textContent = rk ? _ranked.scores().theirs : os ? os.theirs : teamEnemyKills;
    var lbls = teamMatchHudEl.querySelectorAll('.team-score-lbl');
    if (lbls.length === 2) { lbls[0].textContent = rk || os ? 'YOUR TEAM' : 'OUR KILLS'; lbls[1].textContent = rk || os ? 'RIVALS' : 'ENEMY KILLS'; }
    if (dt !== undefined) {
      _allyHudThrottle -= dt;
      if (_allyHudThrottle <= 0) { _allyHudThrottle = 0.5; refreshAllyHUD(); }
    }
  }

  function startPlayerRespawn() {
    _pvp.died();
    teamEnemyKills++;
    playerRespawning = true;
    playerRespTimer  = 15;
    hp = maxHp;
    _placePlayerAtSpawn();
    refreshHUD();
    playerRespOverlay.style.display = 'flex';
    playerRespCountEl.textContent = '15';
    _killCam.start();
    updateTeamMatchHUD();
  }

  function teamMatchEnd() {
    _pvp.end();
    _clearTeamMap();
    gameState = 'levelcomplete';
    allyHudEl.style.display   = 'none';
    teamMatchHudEl.style.display = 'none';
    playerRespOverlay.style.display = 'none'; _killCam.stop();
    hideTouchControls(); _releaseTriggers();
    try { document.exitPointerLock(); } catch(e) {}
    if (_ranked.isActive()) {
      // The server decides ranked results from both teams' kills; it answers
      // a few seconds after the timer with a ranked_result message
      lcLevelEl.textContent = '🏆 RANKED — MATCH OVER';
      lcChipsEl.textContent = 'YOUR TEAM ' + _ranked.scores().ours + '  ·  RIVALS ' + _ranked.scores().theirs + '  ·  YOUR KILLS ' + kills;
      lcTotalEl.textContent = 'AWAITING FINAL SCORES…';
      document.getElementById('lc-next-btn').textContent = '← BACK TO MENU';
      lvlcompEl.style.display = 'flex';
      return;
    }
    var _os = _onlineScore();
    if (_os) { teamPlayerKills = _os.ours; teamEnemyKills = _os.theirs; }
    var weWon = teamPlayerKills >= teamEnemyKills;
    var earned = weWon ? 1200 + teamPlayerKills * 50 : 200 + teamPlayerKills * 20;
    chips += earned; saveProgress();
    lcLevelEl.textContent = weWon ? '⚔ TEAM BATTLE — VICTORY!' : '⚔ TEAM BATTLE — DEFEAT';
    lcChipsEl.textContent = 'OUR KILLS: ' + teamPlayerKills + '   ENEMY KILLS: ' + teamEnemyKills + '   YOUR KILLS: ' + kills;
    lcTotalEl.textContent = '+' + earned.toLocaleString() + ' CHIPS';
    document.getElementById('lc-next-btn').textContent = '← BACK TO MENU';
    lvlcompEl.style.display = 'flex';
  }

  // ── Campaign screen ────────────────────────────────────────────────────────
  function openCampaign() {
    homeEl.style.display     = 'none';
    campaignEl.style.display = 'flex';
    renderCampaign();
  }
  function closeCampaign() {
    campaignEl.style.display = 'none';
    homeEl.style.display     = '';
    updateHomeInfo();
  }
  function renderCampaign() {
    var J = _explore.journeyInfo(), newBtn = document.getElementById('cp-new-btn');
    newBtn.textContent = 'NEW JOURNEY FROM KEPLER STATION'; newBtn.dataset.armed = '';
    if (campaignBestLevel >= CAMPAIGN_MAX && J.beat >= CAMPAIGN_MAX - 1) {
      cpProgressEl.textContent  = '★  CAMPAIGN COMPLETE  ★';
      cpContinueBtn.textContent = 'RETURN TO THE WALL';
    } else if (J.beat > 0) {
      cpProgressEl.textContent  = J.day + ' · ' + J.sector + '  ·  ' + J.beat + ' / ' + (CAMPAIGN_MAX - 1) + ' HUNTERS DOWN';
      cpContinueBtn.textContent = 'CONTINUE  ·  ' + J.sector;
    } else {
      cpProgressEl.textContent  = 'DEPART FROM KEPLER STATION';
      cpContinueBtn.style.display = 'none';
      newBtn.textContent = 'BEGIN THE JOURNEY';
      return;
    }
    cpContinueBtn.style.display = '';
  }

  document.getElementById('cp-continue-btn').addEventListener('click', function() { startJourney(false); });

  // ── Touch controls ─────────────────────────────────────────────────────────
  var _touchFireHeld = false;
  // Short vibration on phones that support it (Android; iOS ignores it)
  var _buzzT = 0;
  function _buzz(ms) {
    if (!hasTouchScreen || !navigator.vibrate) return;
    var now = performance.now();
    if (now - _buzzT < 250) return;
    _buzzT = now;
    try { navigator.vibrate(ms); } catch (e) {}
  }

  function initTouchControls() {
    if (!hasTouchScreen) return;

    var steerZone   = document.getElementById('touch-steer-zone');
    var fireBtn     = document.getElementById('touch-fire-btn');
    var throttleBtn = document.getElementById('touch-throttle-btn');
    var pauseBtn    = document.getElementById('touch-pause-btn');
    document.getElementById('touch-ability-btn').addEventListener('touchstart', function(e) {
      e.preventDefault();
      useAbility();
    }, { passive: false });
    function tap(id, fn) { document.getElementById(id).addEventListener('touchstart', function(e) { e.preventDefault(); fn(); }, { passive: false }); }
    tap('touch-msl-btn', function() { _acx.fire(); _buzz(25); });
    tap('touch-tgt-btn', function() { _acx.cycleTarget(); });
    tap('touch-cam-btn', function() { if (gameState === 'playing') toggleCamView(); });
    tap('touch-hud-btn', function() { if (gameState === 'playing') _toggleHud(); });
    // YAW toggle: sideways stick yaws (wings level) instead of banking into a turn
    var yawBtn = document.getElementById('touch-yaw-btn');
    function showYaw() { yawBtn.classList.toggle('on', flight.yawMode); yawBtn.textContent = flight.yawMode ? 'YAW ON' : 'YAW OFF'; }
    showYaw();
    yawBtn.addEventListener('touchstart', function(e) {
      e.preventDefault();
      flight.yawMode = !flight.yawMode;
      if (flight.yawMode && flight.superRoll) _toggleSuperRoll(true);   // one stick mode at a time
      showYaw();
      try { localStorage.setItem('sa_yawmode', flight.yawMode ? '1' : '0'); } catch (err) {}
      _buzz(15);
    }, { passive: false });
    // SUPER ROLL toggle (B on desktop): sideways stick rolls fast instead of turning
    var srBtn = document.getElementById('touch-sroll-btn');
    srBtn.addEventListener('touchstart', function(e) { e.preventDefault(); _toggleSuperRoll(); _buzz(15); }, { passive: false });
    _showSuperRoll = function() {
      srBtn.classList.toggle('on', flight.superRoll); srBtn.textContent = flight.superRoll ? 'S-ROLL ON' : 'S-ROLL OFF';
      showYaw();
    };
    _showSuperRoll();
    // Hold BOOST: same limited fuel as F on desktop
    var boostBtn = document.getElementById('touch-boost-btn');
    boostBtn.addEventListener('touchstart', function(e) { e.preventDefault(); flight.boost = true; boostBtn.classList.add('on'); }, { passive: false });
    ['touchend', 'touchcancel'].forEach(function(ev) {
      boostBtn.addEventListener(ev, function(e) { e.preventDefault(); flight.boost = false; boostBtn.classList.remove('on'); }, { passive: false });
    });
    // LINK FIRE toggle: lit = L FIRE or R FIRE fires both guns
    var linkBtn = document.getElementById('touch-link-btn');
    linkBtn.classList.toggle('on', _linkFire); linkBtn.textContent = _linkFire ? 'LINKED' : 'LINK';
    linkBtn.addEventListener('touchstart', function(e) { e.preventDefault(); _toggleLinkFire(); _buzz(15); }, { passive: false });
    var higBtn = document.getElementById('touch-hig-btn');
    higBtn.addEventListener('touchstart', function(e) { e.preventDefault(); flight.highG = true; higBtn.classList.add('on'); }, { passive: false });
    ['touchend', 'touchcancel'].forEach(function(ev) {
      higBtn.addEventListener(ev, function(e) { e.preventDefault(); flight.highG = false; higBtn.classList.remove('on'); }, { passive: false });
    });

    // ── Steering: floating joystick ─────────────────────────────────────────
    // Appears where the thumb lands; offset from that point is stick deflection
    // (rate command, like a flight stick) and it re-centres on release.
    var jBase = document.getElementById('touch-joystick-base');
    var jKnob = document.getElementById('touch-joystick-knob');
    var steerOX = 0, steerOY = 0;
    // Stick travel follows the screen height, not the (shrunken) HUD scale
    function stickRadius() { return Math.max(48, Math.min(90, window.innerHeight * 0.16)); }
    // Dead zone + expo: small thumb moves give fine aim, full deflection still pulls hard
    function shape(v) {
      var a = Math.abs(v);
      if (a < 0.08) return 0;
      a = (a - 0.08) / 0.92;
      return Math.sign(v) * (0.45 * a + 0.55 * a * a * a);
    }
    steerZone.addEventListener('touchstart', function(e) {
      e.preventDefault();
      if (gameState !== 'playing' || steerTouchId !== null) return;
      var t = e.changedTouches[0];
      steerTouchId = t.identifier;
      steerOX = t.clientX; steerOY = t.clientY;
      flight.touchStick = new THREE.Vector2(0, 0);
      var d2 = stickRadius() * 2;
      jBase.style.width = jBase.style.height = d2 + 'px';
      jBase.style.left = jKnob.style.left = steerOX + 'px';
      jBase.style.top  = jKnob.style.top  = steerOY + 'px';
      jBase.style.display = jKnob.style.display = 'block';
      steerHint.style.display = 'none';
    }, { passive: false });

    steerZone.addEventListener('touchmove', function(e) {
      e.preventDefault();
      if (gameState !== 'playing' || !flight.touchStick) return;
      for (var i = 0; i < e.changedTouches.length; i++) {
        var t = e.changedTouches[i];
        if (t.identifier !== steerTouchId) continue;
        var r = stickRadius();
        var dx = (t.clientX - steerOX) / r, dy = (t.clientY - steerOY) / r;
        var len = Math.sqrt(dx * dx + dy * dy);
        if (len > 1) { dx /= len; dy /= len; }
        flight.touchStick.set(shape(dx), shape(dy));
        jKnob.style.left = (steerOX + dx * r) + 'px';
        jKnob.style.top  = (steerOY + dy * r) + 'px';
      }
    }, { passive: false });

    function endSteer(e) {
      for (var i = 0; i < e.changedTouches.length; i++) {
        if (e.changedTouches[i].identifier === steerTouchId) {
          steerTouchId = null;
          flight.touchStick = null; flight.stick.set(0, 0);
          jBase.style.display = jKnob.style.display = 'none';
        }
      }
    }
    steerZone.addEventListener('touchend',    endSteer, { passive: false });
    steerZone.addEventListener('touchcancel', endSteer, { passive: false });
    var steerHint = document.getElementById('touch-steer-hint');
    steerHint.textContent = 'drag to fly';

    // ── Fire buttons: L FIRE = left gun, R FIRE = right gun ──────────────────
    [document.getElementById('touch-lfire-btn'), fireBtn].forEach(function(btn, slot) {
      btn.addEventListener('touchstart', function(e) {
        e.preventDefault();
        if (gameState !== 'playing') return;
        _pullTrigger(slot); _touchFireHeld = true;
      }, { passive: false });
      function stopFire(e) {
        e.preventDefault();
        _releaseTrigger(slot); _touchFireHeld = _trig[0] || _trig[1];
      }
      btn.addEventListener('touchend',    stopFire, { passive: false });
      btn.addEventListener('touchcancel', stopFire, { passive: false });
    });

    // ── Vertical thrusters: hold UP / DN ─────────────────────────────────────
    [['touch-up-btn', 1], ['touch-dn-btn', -1]].forEach(function(d) {
      var b = document.getElementById(d[0]);
      b.addEventListener('touchstart', function(e) { e.preventDefault(); flight.heaveTouch = d[1]; b.classList.add('on'); }, { passive: false });
      ['touchend', 'touchcancel'].forEach(function(ev) {
        b.addEventListener(ev, function(e) { e.preventDefault(); if (flight.heaveTouch === d[1]) flight.heaveTouch = 0; b.classList.remove('on'); }, { passive: false });
      });
    });

    // ── Throttle lever: slide up/down, it stays where you leave it ─────────
    var throttleFill = document.getElementById('touch-throttle-fill');
    function setThrottleFromTouch(t) {
      var r = throttleBtn.getBoundingClientRect();
      flight.throttle = Math.max(0, Math.min(1, 1 - (t.clientY - r.top) / r.height));
    }
    throttleBtn.addEventListener('touchstart', function(e) {
      e.preventDefault();
      if (gameState !== 'playing') return;
      setThrottleFromTouch(e.changedTouches[0]);
      throttleBtn.classList.add('throttle-active');
    }, { passive: false });
    throttleBtn.addEventListener('touchmove', function(e) {
      e.preventDefault();
      if (gameState === 'playing') setThrottleFromTouch(e.changedTouches[0]);
    }, { passive: false });
    function stopThrottle(e) { e.preventDefault(); throttleBtn.classList.remove('throttle-active'); }
    throttleBtn.addEventListener('touchend',    stopThrottle, { passive: false });
    throttleBtn.addEventListener('touchcancel', stopThrottle, { passive: false });
    var throttleKnob = document.getElementById('touch-throttle-knob');
    var throttlePct  = document.getElementById('touch-throttle-pct');
    var lastPct = -1, lastFuel = -1;
    (function syncLever() {
      var fuel = Math.round(flight.boostFuel * 100);
      if (fuel !== lastFuel) {
        lastFuel = fuel;
        boostBtn.style.setProperty('--fuel', fuel + '%');
        boostBtn.classList.toggle('empty', flight.boostFuel <= BOOST.min);
      }
      var pct = Math.round(((accelerating || _abActive('afterburner')) ? 1 : flight.throttle) * 100);
      if (pct !== lastPct) {
        lastPct = pct;
        throttleFill.style.height = pct + '%';
        throttleKnob.style.bottom = pct + '%';
        throttlePct.textContent = pct + '%';
      }
      requestAnimationFrame(syncLever);
    }());

    // ── Pause button ────────────────────────────────────────────────────────
    pauseBtn.addEventListener('touchstart', function(e) {
      e.preventDefault();
      if (gameState === 'playing') pauseGame();
      else if (gameState === 'paused') resumeGame();
    }, { passive: false });
  }

  function showTouchControls() { document.body.classList.add('in-flight'); if (hasTouchScreen) touchCtrlEl.style.display = 'block'; }
  function hideTouchControls() { document.body.classList.remove('in-flight'); touchCtrlEl.style.display = 'none'; }

  // ── Lore screen ────────────────────────────────────────────────────────────
  function showLoreScreen(lvl) {
    pendingLoreLevel = lvl;
    var lore  = LEVEL_LORE[Math.min(lvl - 1, LEVEL_LORE.length - 1)];
    var tier  = lvl <= 25 ? 'CORSAIRS' : lvl <= 50 ? 'MARAUDERS' : lvl <= 75 ? 'ELITE HUNTERS' : lvl <= 99 ? 'APEX HUNTERS' : lvl <= 124 ? 'SHADOW BLADES' : lvl <= 149 ? 'PHANTOM ELITES' : lvl <= 174 ? 'VOID REAPERS' : lvl <= 199 ? 'OMEGA GUARD' : 'THE WARSHIP';
    // The campaign is one week: a day per chapter, the last day split into dawn and dusk
    var day   = lvl <= 25 ? 'DAY 1' : lvl <= 50 ? 'DAY 2' : lvl <= 75 ? 'DAY 3' : lvl <= 99 ? 'DAY 4' : lvl <= 124 ? 'DAY 5' : lvl <= 149 ? 'DAY 6' : lvl <= 174 ? 'DAY 7 · DAWN' : 'DAY 7 · DUSK';
    var tierCls = lvl <= 25 ? 'tier-c' : lvl <= 50 ? 'tier-m' : lvl <= 75 ? 'tier-e' : lvl <= 99 ? 'tier-a' : 'tier-boss';

    document.getElementById('lore-lvl-num').textContent   = lvl === CAMPAIGN_MAX ? 'LEVEL ' + CAMPAIGN_MAX + ' / ' + CAMPAIGN_MAX : 'LEVEL ' + lvl + ' / ' + CAMPAIGN_MAX;
    document.getElementById('lore-chapter').textContent   = lvl === CAMPAIGN_MAX ? 'DAY 7 · SUNSET — THE DREADNOUGHT' : day + ' — ' + tier;
    document.getElementById('lore-chapter').className     = 'lore-chapter ' + tierCls;
    // The opponent's style and gun for this fight
    var foe = document.getElementById('lore-foe');
    if (!foe) { foe = document.createElement('div'); foe.id = 'lore-foe'; var ch = document.getElementById('lore-chapter'); ch.parentNode.insertBefore(foe, ch.nextSibling); }
    if (lvl < CAMPAIGN_MAX) {
      var fid = _fightId(lvl);
      foe.innerHTML = 'OPPONENT: <b>' + fid.style.name + '</b> · ' + fid.style.desc + ' · <b>' + fid.gun.name + '</b>';
      foe.style.display = '';
    } else foe.style.display = 'none';
    document.getElementById('lore-title').textContent     = lore.title;
    document.getElementById('lore-text').innerHTML        = lore.body.replace(/\n\n/g, '<br><br>').replace(/\n/g, '<br>');
    document.getElementById('lore-quote').textContent     = lore.quote;
    document.getElementById('lore-speaker').textContent   = '— ' + lore.speaker;

    homeEl.style.display     = 'none';
    campaignEl.style.display = 'none';
    lvlcompEl.style.display  = 'none';
    goEl.style.display       = 'none';
    loreEl.style.display     = 'flex';
  }

  // ── Init Three.js ──────────────────────────────────────────────────────────
  function initThree() {
    scene  = new THREE.Scene();
    scene.background = new THREE.Color(0x000008);
    scene.fog = new THREE.FogExp2(0x000008, 0.00035);

    camera = new THREE.PerspectiveCamera(80, window.innerWidth / window.innerHeight, 0.1, 3000);
    camera.position.set(0, 0, 0);
    // Third-person chase view (Ace Combat style); `camera` stays the ship itself
    _chaseCam = new THREE.PerspectiveCamera(68, window.innerWidth / window.innerHeight, 0.1, 3000);

    renderer = new THREE.WebGLRenderer({ canvas: document.getElementById('canvas'), antialias: true });
    renderer.setSize(window.innerWidth, window.innerHeight);
    renderer.setPixelRatio(Math.min(window.devicePixelRatio, hasTouchScreen ? 1.5 : 2));  // phones: keep frame rate up
    renderer.toneMapping    = THREE.ACESFilmicToneMapping;
    renderer.toneMappingExposure = 0.76;
    renderer.outputEncoding = THREE.sRGBEncoding;

    clock = new THREE.Clock();

    // Lighting
    scene.add(new THREE.AmbientLight(0x12122a, 1.8));
    var sun = new THREE.DirectionalLight(0xfff5e0, 2.4);
    _sunRefs = { light: sun };
    sun.position.set(400, 300, -500);
    scene.add(sun);
    // Rim fill — blue from below
    var fill = new THREE.DirectionalLight(0x1a33cc, 0.50);
    fill.position.set(-200, -300, 200);
    scene.add(fill);
    // Back kick — warm edge highlight
    var kick = new THREE.DirectionalLight(0xff4400, 0.16);
    kick.position.set(0, -100, 600);
    scene.add(kick);

    // Visible sun sphere
    var sunSphere = new THREE.Mesh(
      new THREE.SphereGeometry(20, 16, 16),
      new THREE.MeshBasicMaterial({ color: 0xfff8e0 })
    );
    sunSphere.position.set(400, 300, -500);
    scene.add(sunSphere);
    _sunRefs.sphere = sunSphere;
    _initFlashPool();
    // Sun corona
    var corona = new THREE.Mesh(
      new THREE.SphereGeometry(36, 16, 16),
      new THREE.MeshBasicMaterial({ color: 0xffcc44, transparent: true, opacity: 0.12,
        blending: THREE.AdditiveBlending, depthWrite: false })
    );
    sunSphere.add(corona);
    var corona2 = new THREE.Mesh(
      new THREE.SphereGeometry(55, 16, 16),
      new THREE.MeshBasicMaterial({ color: 0xff8800, transparent: true, opacity: 0.05,
        blending: THREE.AdditiveBlending, depthWrite: false })
    );
    sunSphere.add(corona2);

    // Interior cockpit glow
    var interiorGlow = new THREE.PointLight(0x0033cc, 0.6, 50);
    interiorGlow.position.set(0, -1, -2);
    camera.add(interiorGlow);
    scene.add(camera);

    buildStars();
    buildNebula();
    buildPlanets();
    buildCockpit();
    buildSpaceDust();
    initBloom();
  }

  function initBloom() {
    if (typeof THREE.EffectComposer !== 'function' ||
        typeof THREE.RenderPass     !== 'function' ||
        typeof THREE.UnrealBloomPass !== 'function') {
      console.warn('Bloom: post-processing scripts not loaded — rendering without bloom.');
      return;
    }
    try {
      composer = new THREE.EffectComposer(renderer);
      // 24-bit depth: the composer's default 16-bit depth buffer makes distant
      // terrain, water and rocks z-fight into stripes
      if (renderer.capabilities.isWebGL2 || renderer.extensions.get('WEBGL_depth_texture')) {
        [composer.renderTarget1, composer.renderTarget2].forEach(function(rt) {
          rt.depthTexture = new THREE.DepthTexture(rt.width, rt.height);
          rt.depthTexture.type = THREE.UnsignedIntType;
        });
      }
      _renderPass = new THREE.RenderPass(scene, camera);
      composer.addPass(_renderPass);
      bloomPass = new THREE.UnrealBloomPass(
        new THREE.Vector2(window.innerWidth, window.innerHeight),
        1.50, 0.65, 0.30     // threshold: only genuinely bright things (engines, bolts, suns) bloom,
      );                     // not sunlit hull plating
      composer.addPass(bloomPass);
      // FXAA anti-aliasing pass — eliminates jagged edges on ships and projectiles
      if (typeof THREE.ShaderPass === 'function' && typeof THREE.FXAAShader !== 'undefined') {
        fxaaPass = new THREE.ShaderPass(THREE.FXAAShader);
        fxaaPass.material.uniforms['resolution'].value.set(
          1 / (window.innerWidth  * renderer.getPixelRatio()),
          1 / (window.innerHeight * renderer.getPixelRatio())
        );
        fxaaPass.renderToScreen = true;
        composer.addPass(fxaaPass);
      }
    } catch (e) {
      console.warn('Bloom init error — falling back to standard render:', e);
      composer = null;
    }
  }

  function buildStars() {
    // Layer 1: dense deep-field stars
    var N1 = 16000;
    var g1 = new THREE.BufferGeometry();
    var p1 = new Float32Array(N1*3), c1 = new Float32Array(N1*3);
    for (var i = 0; i < N1; i++) {
      var th = Math.random()*Math.PI*2, ph = Math.acos(2*Math.random()-1);
      var r  = 1200 + Math.random()*2400;
      p1[i*3]   = r*Math.sin(ph)*Math.cos(th);
      p1[i*3+1] = r*Math.sin(ph)*Math.sin(th);
      p1[i*3+2] = r*Math.cos(ph);
      var hue = Math.random() < 0.65 ? 0.58+Math.random()*0.10 : Math.random();
      var c = new THREE.Color().setHSL(hue, 0.60, 0.65+Math.random()*0.35);
      c1[i*3]=c.r; c1[i*3+1]=c.g; c1[i*3+2]=c.b;
    }
    g1.setAttribute('position', new THREE.BufferAttribute(p1, 3));
    g1.setAttribute('color',    new THREE.BufferAttribute(c1, 3));
    scene.add(new THREE.Points(g1, new THREE.PointsMaterial({
      size: 1.8, vertexColors: true, sizeAttenuation: true,
      blending: THREE.AdditiveBlending, depthWrite: false, transparent: true,
    })));

    // Layer 2: bright mid-distance stars
    var N2 = 600;
    var g2 = new THREE.BufferGeometry();
    var p2 = new Float32Array(N2*3), c2 = new Float32Array(N2*3);
    for (var i = 0; i < N2; i++) {
      var th = Math.random()*Math.PI*2, ph = Math.acos(2*Math.random()-1);
      var r  = 900 + Math.random()*500;
      p2[i*3]   = r*Math.sin(ph)*Math.cos(th);
      p2[i*3+1] = r*Math.sin(ph)*Math.sin(th);
      p2[i*3+2] = r*Math.cos(ph);
      var hues = [0.60, 0.10, 0.15, 0.62, 0.58];
      var c = new THREE.Color().setHSL(hues[Math.floor(Math.random()*hues.length)], 0.75, 0.92);
      c2[i*3]=c.r; c2[i*3+1]=c.g; c2[i*3+2]=c.b;
    }
    g2.setAttribute('position', new THREE.BufferAttribute(p2, 3));
    g2.setAttribute('color',    new THREE.BufferAttribute(c2, 3));
    scene.add(new THREE.Points(g2, new THREE.PointsMaterial({
      size: 6.5, vertexColors: true, sizeAttenuation: true,
      blending: THREE.AdditiveBlending, depthWrite: false, transparent: true,
    })));

    // Layer 3: giant foreground stars — visible bright beacons
    var N3 = 90;
    var g3 = new THREE.BufferGeometry();
    var p3 = new Float32Array(N3*3), c3 = new Float32Array(N3*3);
    for (var i = 0; i < N3; i++) {
      var th = Math.random()*Math.PI*2, ph = Math.acos(2*Math.random()-1);
      var r  = 800 + Math.random()*200;
      p3[i*3]   = r*Math.sin(ph)*Math.cos(th);
      p3[i*3+1] = r*Math.sin(ph)*Math.sin(th);
      p3[i*3+2] = r*Math.cos(ph);
      var c = new THREE.Color().setHSL(Math.random()<0.6 ? 0.60 : 0.08, 0.5, 1.0);
      c3[i*3]=c.r; c3[i*3+1]=c.g; c3[i*3+2]=c.b;
    }
    g3.setAttribute('position', new THREE.BufferAttribute(p3, 3));
    g3.setAttribute('color',    new THREE.BufferAttribute(c3, 3));
    scene.add(new THREE.Points(g3, new THREE.PointsMaterial({
      size: 13.0, vertexColors: true, sizeAttenuation: true,
      blending: THREE.AdditiveBlending, depthWrite: false, transparent: true,
    })));
  }

  function buildNebula() {
    var cfgs = [
      [0x3300cc,0.055],[0x001a99,0.065],[0x990033,0.050],[0x004422,0.045],
      [0x552200,0.048],[0x002277,0.070],[0x330066,0.060],[0x660022,0.052],
      [0x003355,0.058],[0x224400,0.040],[0x550033,0.055],[0x001166,0.062],
      [0x440077,0.048],[0x770011,0.042],[0x005533,0.038],[0x111144,0.070],
      [0x3311aa,0.044],[0xaa1133,0.036],[0x0055aa,0.050],[0x221133,0.065],
      [0x113322,0.042],[0x442200,0.058],[0x220044,0.066],[0x001144,0.072],
    ];
    nebulaObjs = [];
    cfgs.forEach(function(cfg) {
      var m = new THREE.Mesh(
        new THREE.SphereGeometry(160 + Math.random()*280, 8, 8),
        new THREE.MeshBasicMaterial({
          color: cfg[0], transparent: true,
          opacity: cfg[1] * (0.9 + Math.random()*1.1),
          depthWrite: false, side: THREE.BackSide,
          blending: THREE.AdditiveBlending,
        })
      );
      m.position.set(
        (Math.random()-0.5)*2200,
        (Math.random()-0.5)*900,
        (Math.random()-0.5)*2200
      );
      m.rotation.set(Math.random()*Math.PI*2, Math.random()*Math.PI*2, Math.random()*Math.PI*2);
      m.userData.rotSpeed = new THREE.Vector3(
        (Math.random()-0.5)*0.00008,
        (Math.random()-0.5)*0.00008,
        (Math.random()-0.5)*0.00008
      );
      scene.add(m);
      nebulaObjs.push(m);
    });
  }

  function buildPlanets() {
    var cfgs = [
      { r:88,  p:[ 700,  80,-900],  c:0x3377ff, ring:true  },
      { r:55,  p:[-950,-200,-700],  c:0xff6622, ring:false },
      { r:40,  p:[ 360, 320, 1000], c:0x66ff33, ring:false },
      { r:70,  p:[-400,-300,-1100], c:0xaa44ff, ring:true  },
    ];
    cfgs.forEach(function(cfg) {
      var mesh = new THREE.Mesh(
        new THREE.SphereGeometry(cfg.r, 48, 48),
        new THREE.MeshStandardMaterial({
          color: cfg.c,
          emissive: new THREE.Color(cfg.c).multiplyScalar(0.18),
          emissiveIntensity: 0.55,
          roughness: 0.72, metalness: 0.10,
        })
      );
      mesh.position.set(cfg.p[0], cfg.p[1], cfg.p[2]);
      scene.add(mesh);
      planets.push(mesh);

      // Atmosphere glow (inner)
      mesh.add(new THREE.Mesh(
        new THREE.SphereGeometry(cfg.r * 1.08, 24, 24),
        new THREE.MeshBasicMaterial({
          color: cfg.c, transparent: true, opacity: 0.20,
          side: THREE.BackSide, blending: THREE.AdditiveBlending, depthWrite: false,
        })
      ));
      // Atmosphere halo (mid)
      mesh.add(new THREE.Mesh(
        new THREE.SphereGeometry(cfg.r * 1.22, 24, 24),
        new THREE.MeshBasicMaterial({
          color: cfg.c, transparent: true, opacity: 0.09,
          side: THREE.BackSide, blending: THREE.AdditiveBlending, depthWrite: false,
        })
      ));
      // Corona (far)
      mesh.add(new THREE.Mesh(
        new THREE.SphereGeometry(cfg.r * 1.50, 18, 18),
        new THREE.MeshBasicMaterial({
          color: cfg.c, transparent: true, opacity: 0.035,
          side: THREE.BackSide, blending: THREE.AdditiveBlending, depthWrite: false,
        })
      ));
      // Planet point light
      var pl = new THREE.PointLight(cfg.c, 1.4, cfg.r * 10);
      mesh.add(pl);

      if (cfg.ring) {
        // Inner ring band (flat RingGeometry — realistic planetary ring)
        var ring = new THREE.Mesh(
          new THREE.RingGeometry(cfg.r * 1.28, cfg.r * 1.72, 80),
          new THREE.MeshBasicMaterial({
            color: 0xccbb88, transparent: true, opacity: 0.52,
            blending: THREE.AdditiveBlending, depthWrite: false, side: THREE.DoubleSide,
          })
        );
        ring.rotation.x = Math.PI * 0.28;
        mesh.add(ring);
        // Outer ring band (wider gap, lower opacity)
        var ring2 = new THREE.Mesh(
          new THREE.RingGeometry(cfg.r * 1.82, cfg.r * 2.15, 80),
          new THREE.MeshBasicMaterial({
            color: 0x998855, transparent: true, opacity: 0.26,
            blending: THREE.AdditiveBlending, depthWrite: false, side: THREE.DoubleSide,
          })
        );
        ring2.rotation.x = Math.PI * 0.285;
        mesh.add(ring2);
      }
    });
  }

  // ── Cockpit ─────────────────────────────────────────────────────────────────
  // A fighter cockpit in camera space (pilot's eye at the origin, looking -Z):
  // bubble canopy bows and sills, glare shield with HUD combiner glass, a
  // panoramic instrument panel with two live displays, side consoles with
  // switch banks, a centre stick and throttle that move with the controls,
  // and the nose of the ship ahead -- grey hull with rebel-orange markings.
  var _cockpit = null;

  function buildCockpit() {
    var grp = new THREE.Group();
    function std(col, rough, metal) { return new THREE.MeshStandardMaterial({ color: col, roughness: rough, metalness: metal }); }
    var M = {
      hull:   std(0x4a4f57, 0.75, 0.35),   // weathered gunmetal
      dark:   std(0x1b1e23, 0.85, 0.35),   // matte interior
      panel:  std(0x0f1114, 0.70, 0.30),   // instrument panel face
      frame:  std(0x1c1f24, 0.78, 0.35),   // canopy frames (rough so they don't catch bloom)
      chrome: std(0x6d747d, 0.5, 0.6),
      orange: std(0xc8642a, 0.60, 0.25),   // rebel squadron markings
      red:    std(0xa8231f, 0.60, 0.25),
      rubber: std(0x0b0b0c, 0.95, 0.05),
    };
    // The arena sun is strong (2.4); the cockpit sits mostly in the canopy's
    // shade, so its plating gets a darker albedo to keep it from glaring white
    ['hull', 'frame', 'chrome', 'orange', 'red'].forEach(function(k) { M[k].color.multiplyScalar(0.45); M[k].roughness = Math.min(1, M[k].roughness + 0.15); M[k].metalness = Math.min(M[k].metalness, 0.2); });
    function glow(col, op) {
      return new THREE.MeshBasicMaterial({ color: col, transparent: true, opacity: op === undefined ? 1 : op,
        blending: THREE.AdditiveBlending, depthWrite: false });
    }
    function box(w, h, d, mat, x, y, z, rx, ry, rz, parent) {
      var m = new THREE.Mesh(new THREE.BoxGeometry(w, h, d), mat);
      m.position.set(x, y, z); m.rotation.set(rx || 0, ry || 0, rz || 0);
      (parent || grp).add(m); return m;
    }

    // ── Canopy: three bows over the pilot, sills along both sides ────────────
    [-1.45, -0.75, 0.05].forEach(function(z, i) {
      var bow = new THREE.Mesh(new THREE.TorusGeometry(1.18, i === 0 ? 0.028 : 0.04, 8, 40, Math.PI), M.frame);
      bow.position.set(0, -0.5, z); bow.scale.set(1, 1.05, 1); grp.add(bow);
    });
    [-1, 1].forEach(function(s) {
      box(0.14, 0.09, 2.2, M.hull,   s * 1.16, -0.52, -0.55);
      box(0.15, 0.025, 2.2, M.orange, s * 1.16, -0.465, -0.55);          // orange sill stripe
      box(0.05, 0.05, 2.0, M.frame,  s * 1.06, -0.47, -0.5);
    });
    var spine = new THREE.Mesh(new THREE.CylinderGeometry(0.03, 0.03, 1.55, 8), M.frame);
    spine.rotation.x = Math.PI / 2; spine.position.set(0, 0.69, -0.7); grp.add(spine);
    // Faint canopy reflections so the glass reads as glass
    [-1, 1].forEach(function(s) {
      var refl = new THREE.Mesh(new THREE.PlaneGeometry(0.06, 0.9), glow(0x6688aa, 0.05));
      refl.position.set(s * 0.72, 0.15, -1.38); refl.rotation.set(0, -s * 0.5, s * 0.5); grp.add(refl);
    });

    // ── Glare shield: curved hood over the instrument panel ──────────────────
    var hood = new THREE.Shape();
    hood.moveTo(-1.42, -0.43); hood.quadraticCurveTo(-1.15, -0.33, -0.92, -0.37); hood.lineTo(-0.86, -0.47); hood.lineTo(-1.42, -0.47);
    var hoodGeo = new THREE.ExtrudeGeometry(hood, { depth: 1.5, bevelEnabled: true, bevelThickness: 0.02, bevelSize: 0.02, bevelSegments: 2 });
    var hoodMesh = new THREE.Mesh(hoodGeo, M.dark);
    hoodMesh.rotation.y = Math.PI / 2; hoodMesh.position.set(-0.75, 0, 0); grp.add(hoodMesh);
    box(1.52, 0.018, 0.04, M.orange, 0, -0.415, -1.43);                     // lip stripe

    // ── HUD combiner glass the canvas HUD "projects" onto ─────────────────────
    var hudGlass = new THREE.Mesh(new THREE.PlaneGeometry(0.44, 0.3),
      new THREE.MeshBasicMaterial({ color: 0x33ff99, transparent: true, opacity: 0.045, depthWrite: false, side: THREE.DoubleSide }));
    hudGlass.position.set(0, -0.2, -1.2); hudGlass.rotation.x = -0.32; grp.add(hudGlass);
    [-1, 1].forEach(function(s) { box(0.015, 0.3, 0.015, M.frame, s * 0.22, -0.2, -1.2, -0.32); });
    box(0.46, 0.03, 0.06, M.frame, 0, -0.355, -1.16);                        // projector housing

    // ── Instrument panel with two live displays ─────────────────────────────
    var panelGrp = new THREE.Group();
    panelGrp.position.set(0, -0.68, -1.0); panelGrp.rotation.x = -0.5; grp.add(panelGrp);
    box(1.62, 0.56, 0.05, M.panel, 0, 0, 0, 0, 0, 0, panelGrp);
    function screen(x) {
      var cv = document.createElement('canvas'); cv.width = 320; cv.height = 220;
      var tex = new THREE.CanvasTexture(cv);
      var m = new THREE.Mesh(new THREE.PlaneGeometry(0.6, 0.41), new THREE.MeshBasicMaterial({ map: tex }));
      m.position.set(x, 0.02, 0.03); panelGrp.add(m);
      box(0.64, 0.45, 0.03, M.frame, x, 0.02, 0.012, 0, 0, 0, panelGrp);     // bezel
      for (var i = 0; i < 5; i++) {                                         // bezel buttons
        box(0.035, 0.022, 0.02, M.dark, x - 0.2 + i * 0.1, -0.23, 0.03, 0, 0, 0, panelGrp);
        box(0.035, 0.022, 0.02, M.dark, x - 0.2 + i * 0.1,  0.27, 0.03, 0, 0, 0, panelGrp);
      }
      return { cv: cv, ctx: cv.getContext('2d'), tex: tex };
    }
    var mfdL = screen(-0.39), mfdR = screen(0.39);
    // Centre stack: standby gauges and the master caution / warning lights
    [0.13, -0.05].forEach(function(y) {
      var g = new THREE.Mesh(new THREE.CylinderGeometry(0.045, 0.045, 0.02, 20), M.frame);
      g.rotation.x = Math.PI / 2; g.position.set(0, y, 0.035); panelGrp.add(g);
      var face = new THREE.Mesh(new THREE.CircleGeometry(0.038, 20), glow(0x112a1c, 1));
      face.position.set(0, y, 0.047); panelGrp.add(face);
    });
    var caution = box(0.06, 0.03, 0.02, glow(0xffaa00, 0.15), -0.03, -0.18, 0.035, 0, 0, 0, panelGrp);
    var warning = box(0.06, 0.03, 0.02, glow(0xff2222, 0.15),  0.04, -0.18, 0.035, 0, 0, 0, panelGrp);

    // ── Side consoles with switch banks ─────────────────────────────────────
    var leds = [];
    [-1, 1].forEach(function(s) {
      var con = new THREE.Group();
      con.position.set(s * 0.82, -0.86, -0.55); con.rotation.set(-0.12, 0, s * 0.18); grp.add(con);
      box(0.34, 0.08, 1.0, M.dark, 0, 0, 0, 0, 0, 0, con);
      box(0.3, 0.01, 0.94, M.panel, 0, 0.045, 0, 0, 0, 0, con);
      for (var r = 0; r < 6; r++) for (var c = 0; c < 3; c++) {
        var z = -0.38 + r * 0.14, x = -0.09 + c * 0.09;
        box(0.03, 0.015, 0.03, M.frame, x, 0.055, z, 0, 0, 0, con);
        var tog = box(0.008, 0.04, 0.008, M.chrome, x, 0.08, z, (r + c) % 2 ? 0.4 : -0.4, 0, 0, con);
        if ((r * 3 + c) % 4 === 0) {
          var led = box(0.012, 0.006, 0.012, glow([0x33ff88, 0xffaa22, 0x33aaff][c], 0.9), x + 0.025, 0.058, z, 0, 0, 0, con);
          leds.push(led);
        }
      }
      box(0.36, 0.02, 1.02, M.orange, 0, -0.04, 0, 0, 0, 0, con);
    });

    // ── Throttle (left console): lever travels with the throttle setting ────
    var thrPivot = new THREE.Group();
    thrPivot.position.set(-0.68, -0.8, -0.6); grp.add(thrPivot);
    box(0.06, 0.03, 0.3, M.dark, -0.68, -0.83, -0.6);
    box(0.022, 0.2, 0.022, M.chrome, 0, 0.1, 0, 0, 0, 0, thrPivot);
    var thrGrip = box(0.07, 0.07, 0.11, M.rubber, 0, 0.22, 0.01, 0, 0, 0, thrPivot);
    box(0.012, 0.012, 0.03, glow(0xff3322, 0.9), 0.03, 0.255, -0.02, 0, 0, 0, thrPivot);   // trigger switch

    // ── Centre stick: tilts with pitch/yaw input and roll ───────────────────
    var stickPivot = new THREE.Group();
    stickPivot.position.set(0, -1.12, -0.52); grp.add(stickPivot);
    var boot = new THREE.Mesh(new THREE.CylinderGeometry(0.03, 0.09, 0.12, 12), M.rubber);
    boot.position.set(0, -1.14, -0.52); grp.add(boot);
    var shaft = new THREE.Mesh(new THREE.CylinderGeometry(0.016, 0.02, 0.3, 10), M.chrome);
    shaft.position.y = 0.15; stickPivot.add(shaft);
    box(0.055, 0.12, 0.06, M.rubber, 0, 0.34, 0, 0, 0, 0, stickPivot);       // grip
    box(0.02, 0.02, 0.02, M.red, 0, 0.41, -0.015, 0, 0, 0, stickPivot);      // trigger hat
    box(0.012, 0.025, 0.012, M.hull, 0.022, 0.4, 0.01, 0, 0, 0, stickPivot);

    // ── Ship nose ahead of the canopy, X-wing style ──────────────────────────
    var nose = new THREE.Group();
    nose.position.set(0, -0.98, -1.6); grp.add(nose);
    var noseBody = new THREE.Mesh(new THREE.CylinderGeometry(0.16, 0.62, 4.4, 8, 1), M.hull);
    noseBody.rotation.x = -Math.PI / 2; noseBody.position.z = -2.2; noseBody.scale.set(1.25, 1, 0.55); nose.add(noseBody);
    var stripeL = new THREE.Mesh(new THREE.BoxGeometry(0.05, 0.02, 3.6), M.red);
    stripeL.position.set(-0.32, 0.3, -2.1); stripeL.rotation.y = -0.08; nose.add(stripeL);
    var stripeR = stripeL.clone(); stripeR.position.x = 0.32; stripeR.rotation.y = 0.08; nose.add(stripeR);
    box(0.5, 0.02, 0.5, M.orange, 0, 0.33, -0.9, 0, 0, 0, nose);
    [-1, 1].forEach(function(s) {                                           // sensor bumps + panel lines
      box(0.08, 0.05, 0.4, M.frame, s * 0.2, 0.3, -3.2, 0, 0, 0, nose);
      box(0.01, 0.01, 2.6, M.dark, s * 0.12, 0.33, -1.9, 0, 0, 0, nose);
    });

    // ── Interior light: warm low key light so panels read as solid ──────────
    var key = new THREE.PointLight(0xffd8a8, 0.9, 3.2);
    key.position.set(0, 0.45, -0.3); grp.add(key);
    var fill = new THREE.PointLight(0x8899aa, 0.18, 2.0);
    fill.position.set(0, -0.6, -0.8); grp.add(fill);

    camera.add(grp);
    _cockpit = { grp: grp, stick: stickPivot, thr: thrPivot, mfdL: mfdL, mfdR: mfdR,
                 caution: caution, warning: warning, leds: leds, t: 0, mfdT: 0 };
  }

  // Animates the stick/throttle/warning lights and redraws the displays
  function _cockpitTick(dt) {
    var c = _cockpit;
    if (!c) return;
    c.t += dt;
    var tStick = flight.touchStick || flight.stick;
    c.stick.rotation.x += ((tStick.y * 0.32) - c.stick.rotation.x) * Math.min(1, dt * 10);
    c.stick.rotation.z += ((-tStick.x * 0.32 + flight.rollIn * 0.25) - c.stick.rotation.z) * Math.min(1, dt * 10);
    var thr = (accelerating || _abActive('afterburner')) ? 1 : flight.throttle;
    c.thr.rotation.x += ((0.45 - thr * 0.9) - c.thr.rotation.x) * Math.min(1, dt * 8);
    var blink = Math.sin(c.t * 9) > 0;
    c.caution.material.opacity = (heat > 80 || overheated) ? (blink ? 1 : 0.25) : 0.12;
    c.warning.material.opacity = (maxHp && hp / maxHp < 0.3) ? (blink ? 1 : 0.25) : 0.12;
    for (var i = 0; i < c.leds.length; i++) c.leds[i].material.opacity = 0.55 + 0.45 * Math.sin(c.t * (1.3 + i * 0.37));
    c.mfdT -= dt;
    if (c.mfdT <= 0) { c.mfdT = 1 / 6; _drawRadar(c.mfdL); _drawSystems(c.mfdR); }
  }

  var _mfdV = new THREE.Vector3(), _mfdQ = new THREE.Quaternion();
  function _mfdFrame(s, title) {
    var g = s.ctx, W = s.cv.width, H = s.cv.height;
    g.fillStyle = '#05080a'; g.fillRect(0, 0, W, H);
    g.strokeStyle = 'rgba(255,170,60,0.25)'; g.lineWidth = 1;
    for (var y = 0; y < H; y += 3) { g.beginPath(); g.moveTo(0, y); g.lineTo(W, y); g.stroke(); }   // scanlines
    g.fillStyle = '#ffb347'; g.font = 'bold 14px "Barlow Condensed", sans-serif'; g.textAlign = 'left';
    g.fillText(title, 10, 20);
    return g;
  }
  // Left display: top-down tactical radar, rotated so the nose points up
  function _drawRadar(s) {
    var g = _mfdFrame(s, 'TACTICAL'), W = s.cv.width, H = s.cv.height, cx = W / 2, cy = H / 2 + 10, R = 90, range = 160;
    g.strokeStyle = 'rgba(255,179,71,0.5)';
    [1, 0.5].forEach(function(f) { g.beginPath(); g.arc(cx, cy, R * f, 0, Math.PI * 2); g.stroke(); });
    g.beginPath(); g.moveTo(cx - R, cy); g.lineTo(cx + R, cy); g.moveTo(cx, cy - R); g.lineTo(cx, cy + R); g.stroke();
    _mfdQ.copy(camera.quaternion).invert();
    function blip(pos, col, size) {
      _mfdV.subVectors(pos, camera.position).applyQuaternion(_mfdQ);
      var d = Math.sqrt(_mfdV.x * _mfdV.x + _mfdV.z * _mfdV.z);
      var k = Math.min(1, d / range) * R / Math.max(d, 0.001);
      g.fillStyle = col; g.fillRect(cx + _mfdV.x * k - size / 2, cy + _mfdV.z * k - size / 2, size, size);
      if (Math.abs(_mfdV.y) > 6) {                                   // above/below marker
        g.fillRect(cx + _mfdV.x * k - 1, cy + _mfdV.z * k + (_mfdV.y > 0 ? -size : size / 2), 2, size / 2);
      }
    }
    for (var i = 0; i < enemies.length; i++) blip(enemies[i].position, '#ff4d5e', enemies[i].userData.isBoss ? 9 : 5);
    for (var j = 0; j < allies.length; j++) blip(allies[j].position, '#33ccff', 5);
    g.fillStyle = '#5dff9c'; g.beginPath(); g.moveTo(cx, cy - 7); g.lineTo(cx - 5, cy + 5); g.lineTo(cx + 5, cy + 5); g.fill();
    g.fillStyle = '#ffb347'; g.font = '11px "Barlow Condensed", sans-serif'; g.textAlign = 'right';
    g.fillText('RNG ' + range * 10 + 'M', W - 10, 20);
    g.fillText('CONTACTS ' + enemies.length, W - 10, H - 10);
    s.tex.needsUpdate = true;
  }
  // Right display: ship systems -- hull, heat, hardpoints, ability
  function _drawSystems(s) {
    var g = _mfdFrame(s, 'SYSTEMS'), W = s.cv.width;
    function bar(y, label, frac, col) {
      g.fillStyle = '#ffb347'; g.font = '11px "Barlow Condensed", sans-serif'; g.textAlign = 'left'; g.fillText(label, 10, y);
      g.strokeStyle = 'rgba(255,179,71,0.6)'; g.strokeRect(90, y - 10, W - 110, 11);
      g.fillStyle = col; g.fillRect(91, y - 9, (W - 112) * Math.max(0, Math.min(1, frac)), 9);
    }
    var hpFrac = maxHp ? hp / maxHp : 0;
    bar(46, 'HULL', hpFrac, hpFrac < 0.3 ? '#ff4d5e' : '#5dff9c');
    bar(66, 'HEAT', heat / 100, overheated ? '#ff4d5e' : heat > 70 ? '#ffb347' : '#5dff9c');
    var thr = (accelerating || _abActive('afterburner')) ? 1 : flight.throttle;
    bar(86, 'THRUST', thr, '#33ccff');
    g.font = '11px "Barlow Condensed", sans-serif'; g.fillStyle = '#ffb347';
    g.fillText('GUNS', 10, 112);
    g.fillStyle = '#e6f0ff'; g.font = '10px "Barlow Condensed", sans-serif';
    mounts.forEach(function(m, i) {
      g.fillText((_trig[m.slot] ? '▶ ' : '  ') + (m.slot ? 'R' : 'L') + '  ' + (m.w.name || m.w.style).toUpperCase(), 10, 128 + i * 15);
    });
    if (ability) {
      g.fillStyle = _abCd <= 0 ? '#5dff9c' : '#ffb347';
      g.fillText(ability.name + (_abT > 0 ? '  ACTIVE' : _abCd > 0 ? '  ' + Math.ceil(_abCd) + 'S' : '  READY'), 10, 205);
    }
    s.tex.needsUpdate = true;
  }

  // ── Space dust ─────────────────────────────────────────────────────────────
  function buildSpaceDust() {
    var N = 2500;
    dustGeo       = new THREE.BufferGeometry();
    dustPositions = new Float32Array(N * 3);
    dustVelocities= new Float32Array(N * 3);
    var dustColors = new Float32Array(N * 3);
    // Nebula-matched palette: teal, blue, violet, warm amber
    var dustPalette = [
      new THREE.Color(0x334466), new THREE.Color(0x223355),
      new THREE.Color(0x442255), new THREE.Color(0x553322),
      new THREE.Color(0x224433), new THREE.Color(0x445577),
    ];
    for (var i = 0; i < N; i++) {
      dustPositions[i*3]   = (Math.random()-0.5) * 600;
      dustPositions[i*3+1] = (Math.random()-0.5) * 200;
      dustPositions[i*3+2] = (Math.random()-0.5) * 600;
      dustVelocities[i*3]   = (Math.random()-0.5) * 1.2;
      dustVelocities[i*3+1] = (Math.random()-0.5) * 0.3;
      dustVelocities[i*3+2] = (Math.random()-0.5) * 1.2;
      var dc = dustPalette[Math.floor(Math.random() * dustPalette.length)];
      dustColors[i*3] = dc.r; dustColors[i*3+1] = dc.g; dustColors[i*3+2] = dc.b;
    }
    dustGeo.setAttribute('position', new THREE.BufferAttribute(dustPositions, 3));
    dustGeo.setAttribute('color',    new THREE.BufferAttribute(dustColors, 3));
    scene.add(new THREE.Points(dustGeo, new THREE.PointsMaterial({
      vertexColors: true, size: 0.55, sizeAttenuation: true,
      blending: THREE.AdditiveBlending, transparent: true, opacity: 0.55,
      depthWrite: false,
    })));
  }

  // ── Ship models ─────────────────────────────────────────────────────────────
  // Procedural fighters, nose along +Z (Object3D.lookAt points +Z at the
  // target, so ships fly nose-first). Player/ally ships are generated from a
  // real build -- core = fuselage, wings = wing layout, engine = nacelles,
  // each weapon sits on its actual hardpoint -- with rebel-style grey hulls
  // and squadron stripes. Enemies are an Imperial-style line: TIE-style
  // interceptors and twin-tailed strike jets in dark grey with tier colours.
  var _shipGeo = {}, _shipMat = {};
  function _geo(key, make) { return _shipGeo[key] || (_shipGeo[key] = make()); }
  function _mat(key, make) { if (!_shipMat[key]) { _shipMat[key] = make(); _shipMat[key]._shared = true; } return _shipMat[key]; }
  function _std(col, rough, metal, emissive) {
    return _mat('s' + col + rough + metal + (emissive || 0), function() {
      return new THREE.MeshStandardMaterial({ color: col, roughness: rough, metalness: metal, emissive: emissive || 0x000000, emissiveIntensity: emissive ? 0.6 : 0 });
    });
  }
  function _part(geo, mat, x, y, z, rx, ry, rz, sx, sy, sz, parent) {
    var m = new THREE.Mesh(geo, mat);
    m.position.set(x || 0, y || 0, z || 0); m.rotation.set(rx || 0, ry || 0, rz || 0);
    if (sx) m.scale.set(sx, sy, sz);
    parent.add(m); return m;
  }
  var G = {
    box:   function() { return _geo('box', function() { return new THREE.BoxGeometry(1, 1, 1); }); },
    cyl:   function() { return _geo('cyl', function() { return new THREE.CylinderGeometry(0.5, 0.5, 1, 12); }); },
    cylZ:  function() { return _geo('cylZ', function() { var g = new THREE.CylinderGeometry(0.5, 0.5, 1, 12); g.rotateX(Math.PI / 2); return g; }); },
    taper: function() { return _geo('taper', function() { var g = new THREE.CylinderGeometry(0.18, 0.5, 1, 8); g.rotateX(Math.PI / 2); return g; }); },
    cone:  function() { return _geo('cone', function() { var g = new THREE.ConeGeometry(0.5, 1, 10); g.rotateX(Math.PI / 2); return g; }); },
    dome:  function() { return _geo('dome', function() { return new THREE.SphereGeometry(0.5, 14, 10, 0, Math.PI * 2, 0, Math.PI * 0.55); }); },
    ball:  function() { return _geo('ball', function() { return new THREE.SphereGeometry(0.5, 16, 12); }); },
    ring:  function() { return _geo('ring', function() { return new THREE.TorusGeometry(0.5, 0.08, 8, 20); }); },
    hex:   function() { return _geo('hex', function() { var g = new THREE.CylinderGeometry(0.5, 0.5, 1, 6); g.rotateZ(Math.PI / 2); return g; }); },
    // Swept wing panel: root at x=0, span to x=1, sweep back along -Z
    wing:  function() { return _geo('wing', function() {
      var s = new THREE.Shape();
      s.moveTo(0, 0.55); s.lineTo(1, 0.05); s.lineTo(1, -0.22); s.lineTo(0, -0.55); s.lineTo(0, 0.55);
      var g = new THREE.ExtrudeGeometry(s, { depth: 0.06, bevelEnabled: false });
      g.rotateX(-Math.PI / 2); g.translate(0, 0.03, 0); return g;
    }); },
    delta: function() { return _geo('delta', function() {
      var s = new THREE.Shape();
      s.moveTo(0, 0.9); s.lineTo(1, -0.45); s.lineTo(1, -0.62); s.lineTo(0, -0.62); s.lineTo(0, 0.9);
      var g = new THREE.ExtrudeGeometry(s, { depth: 0.07, bevelEnabled: false });
      g.rotateX(-Math.PI / 2); g.translate(0, 0.035, 0); return g;
    }); },
  };
  function _glow(col) {
    return new THREE.MeshBasicMaterial({ color: col, blending: THREE.AdditiveBlending, depthWrite: false, transparent: true });
  }

  // Core -> fuselage proportions and trim
  var CORE_STYLE = {
    vanguard:   { len: 4.2, w: 0.62, h: 0.55, plates: false, trim: 0xd9662b },
    spectre:    { len: 4.8, w: 0.45, h: 0.42, plates: false, trim: 0x4fd1ff },
    warden:     { len: 4.0, w: 0.82, h: 0.7,  plates: true,  trim: 0x7fbf5f },
    frost:      { len: 4.3, w: 0.6,  h: 0.55, plates: false, trim: 0x9fe8ff, vents: 0x66ddff },
    inferno:    { len: 4.3, w: 0.62, h: 0.56, plates: false, trim: 0xff5a1f, vents: 0xff6a00 },
    tempest:    { len: 4.4, w: 0.58, h: 0.55, plates: false, trim: 0xb07cff, coils: true },
    armageddon: { len: 4.6, w: 0.7,  h: 0.6,  plates: true,  trim: 0xff2233, vents: 0xff1133, dark: true },
    rift:       { len: 4.4, w: 0.56, h: 0.5,  plates: false, trim: 0xaa66ff, coils: true },
    seraph:     { len: 4.2, w: 0.64, h: 0.56, plates: false, trim: 0x44ff88, vents: 0x55ffaa },
    surge:      { len: 4.3, w: 0.6,  h: 0.55, plates: false, trim: 0xffcc33, vents: 0xffaa00 },
    mirage:     { len: 4.5, w: 0.55, h: 0.5,  plates: false, trim: 0x55ddff },
    wraith:     { len: 4.8, w: 0.5,  h: 0.44, plates: false, trim: 0x6688aa, dark: true },
    leech:      { len: 4.2, w: 0.66, h: 0.58, plates: true,  trim: 0xff3377, vents: 0xff2266 },
    storm:      { len: 4.4, w: 0.6,  h: 0.55, plates: false, trim: 0x99ccff, coils: true },
    prism:      { len: 4.3, w: 0.62, h: 0.56, plates: true,  trim: 0xccf6ff },
    chrono:     { len: 4.5, w: 0.6,  h: 0.55, plates: false, trim: 0xffe08a, coils: true },
    vortex:     { len: 4.4, w: 0.62, h: 0.56, plates: false, trim: 0xb066ff, vents: 0x8844ff, dark: true },
    loop:       { len: 4.4, w: 0.6,  h: 0.55, plates: false, trim: 0x66ffee, coils: true },
    trickster:  { len: 4.5, w: 0.56, h: 0.5,  plates: false, trim: 0xff66cc },
    quake:      { len: 4.1, w: 0.7,  h: 0.62, plates: true,  trim: 0xffaa33, vents: 0xff8800 },
    hive:       { len: 4.4, w: 0.64, h: 0.58, plates: false, trim: 0xffb347, vents: 0xffcc66 },
    martyr:     { len: 4.6, w: 0.66, h: 0.6,  plates: true,  trim: 0xff2244, vents: 0xff0022, dark: true },
    wake:       { len: 4.3, w: 0.62, h: 0.55, plates: false, trim: 0xff5533 },
    magnetar:   { len: 4.4, w: 0.62, h: 0.56, plates: false, trim: 0x66e0ff, coils: true },
    herald:     { len: 4.7, w: 0.66, h: 0.6,  plates: true,  trim: 0xff3344, vents: 0xffaa55 },
  };
  // Hull -> fuselage armour detail
  var HULL_STYLE = {
    frame:     {},
    skiff:     { skiff: true },
    composite: { ribs: true },
    armoured:  { plates: true },
    phantom:   { dark: true, ribs: true },
    bulwark:   { plates: true, belly: true },
  };
  // Engine -> nacelle layout + exhaust colour
  var ENGINE_STYLE = {
    ion:    { n: 2, r: 0.26, len: 1.4, col: 0x55aaff },
    scout:  { n: 1, r: 0.42, len: 1.8, col: 0x88f0ff },
    titan:  { n: 4, r: 0.2,  len: 1.2, col: 0xff8844 },
    vector: { n: 2, r: 0.24, len: 1.5, col: 0x66ffcc, vanes: true },
    pulse:  { n: 2, r: 0.3,  len: 1.3, col: 0xc488ff, rings: true },
  };

  // Builds a ship from a player-style build. Returns { group, eng (shared
  // exhaust material, recoloured by the game loop), shield }.
  // ── Paint shop: skins (colours, finish, pattern, decals) ────────────────────
  // A skin is all-optional: {} is the factory look. Every field is checked
  // against this library, so a skin off the network can only pick from it.
  // Patterns and decals are drawn on canvases at runtime (no image files).
  var PAINT_SWATCHES = ['#e7eaee', '#b5bac1', '#6c757f', '#2a2c31', '#111316', '#8e1b1b', '#c0392b', '#e5484d', '#f0a83a', '#f2d23c', '#c8b48a',
                        '#7a5c3a', '#3f5a3a', '#5bbf7a', '#4fd1c5', '#5aa9d6', '#2756a8', '#1b2a4a', '#9d8cd9', '#5a2a82', '#ff7ab8'];
  var PAINT_SLOTS = [['hull', 'HULL'], ['accent', 'PANELS'], ['stripe', 'STRIPES'], ['trim', 'TRIM'], ['glow', 'ENGINE GLOW']];
  var PAINT_FINISH = { matte: { name: 'MATTE', r: 0.88, m: 0.12 }, satin: { name: 'SATIN', r: 0.62, m: 0.35 },
                       gloss: { name: 'GLOSS', r: 0.3, m: 0.28 }, metal: { name: 'METALLIC', r: 0.34, m: 0.72 } };
  var PAINT_PATTERNS = { camo: 'CAMO', splinter: 'SPLINTER', digital: 'DIGITAL', hazard: 'HAZARD', tiger: 'TIGER', carbon: 'CARBON' };
  var PAINT_EMBLEMS = { chevron: 'CHEVRON', star: 'STAR', roundel: 'ROUNDEL', bolt: 'BOLT', shield: 'SHIELD', skull: 'SKULL',
                        wings: 'WINGS', claw: 'CLAW', spade: 'ACE', reticle: 'RETICLE' };
  var PAINT_NOSE = { shark: 'SHARK MOUTH', eyes: 'WAR EYE', flames: 'FLAMES', tally: 'KILL TALLY', checker: 'CHECKER' };
  var PAINT_PRESETS = [
    ['FACTORY', {}],
    ['INTERCEPTOR', { hull: '#e7eaee', accent: '#2756a8', stripe: '#2756a8', trim: '#5aa9d6', glow: '#5aa9d6', finish: 'gloss', emblem: 'chevron', emblemCol: '#2756a8', num: 7, numCol: '#2756a8' }],
    ['BLACK OPS', { hull: '#2a2c31', accent: '#111316', stripe: '#c0392b', trim: '#6c757f', glow: '#e5484d', finish: 'matte', emblem: 'skull', emblemCol: '#b5bac1', num: 13, numCol: '#6c757f' }],
    ['DESERT RAT', { hull: '#c8b48a', accent: '#7a5c3a', stripe: '#7a5c3a', trim: '#3f5a3a', finish: 'matte', pattern: 'camo', patternCol: '#7a5c3a', emblem: 'roundel', emblemCol: '#3f5a3a' }],
    ['ARCTIC', { hull: '#e7eaee', accent: '#6c757f', stripe: '#5aa9d6', trim: '#b5bac1', glow: '#4fd1c5', pattern: 'digital', patternCol: '#b5bac1', emblem: 'star', emblemCol: '#5aa9d6' }],
    ['HORNET', { hull: '#f2d23c', accent: '#111316', stripe: '#111316', trim: '#111316', glow: '#f0a83a', finish: 'gloss', pattern: 'hazard', patternCol: '#111316', nose: 'eyes', emblem: 'bolt', emblemCol: '#e7eaee' }],
    ['CRIMSON ACE', { hull: '#8e1b1b', accent: '#2a2c31', stripe: '#e7eaee', trim: '#f0a83a', glow: '#f0a83a', finish: 'gloss', nose: 'shark', emblem: 'spade', emblemCol: '#e7eaee', num: 1, numCol: '#e7eaee' }],
    ['NEBULA', { hull: '#5a2a82', accent: '#1b2a4a', stripe: '#4fd1c5', trim: '#9d8cd9', glow: '#4fd1c5', finish: 'metal', pattern: 'splinter', patternCol: '#1b2a4a', emblem: 'wings', emblemCol: '#4fd1c5' }],
    ['TIGER', { hull: '#f0a83a', accent: '#2a2c31', stripe: '#111316', trim: '#111316', glow: '#f2d23c', pattern: 'tiger', patternCol: '#111316', nose: 'shark', emblem: 'claw', emblemCol: '#111316' }],
  ];
  var _HEX = /^#[0-9a-f]{6}$/i, _INK = '#111316';
  function _own(o, k) { return typeof k === 'string' && Object.prototype.hasOwnProperty.call(o, k); }
  function _cleanSkin(s) {
    var o = {};
    if (!s || typeof s !== 'object') return o;
    ['hull', 'accent', 'stripe', 'trim', 'glow', 'patternCol', 'emblemCol', 'numCol'].forEach(function(k) {
      if (_own(s, k) && typeof s[k] === 'string' && _HEX.test(s[k])) o[k] = s[k].toLowerCase();
    });
    if (_own(PAINT_FINISH, s.finish)) o.finish = s.finish;
    if (_own(PAINT_PATTERNS, s.pattern)) o.pattern = s.pattern;
    if (_own(PAINT_EMBLEMS, s.emblem)) o.emblem = s.emblem;
    if (_own(PAINT_NOSE, s.nose)) o.nose = s.nose;
    if (_own(s, 'num') && typeof s.num === 'number' && s.num >= 0 && s.num <= 99) o.num = Math.floor(s.num);
    return o;
  }
  function _hx(s, d) { return s ? parseInt(s.slice(1), 16) : d; }
  function _css(n) { return '#' + ('00000' + n.toString(16)).slice(-6); }
  function _rng(seed) { var s = seed % 2147483647 || 1; return function() { s = (s * 16807) % 2147483647; return (s - 1) / 2147483646; }; }

  var _paintTex = {};
  function _canvasTex(key, w, h, draw) {
    if (_paintTex[key]) return _paintTex[key];
    var c = document.createElement('canvas'); c.width = w; c.height = h;
    draw(c.getContext('2d'), w, h);
    var t = new THREE.CanvasTexture(c); t.anisotropy = 4; t._canvas = c;
    return (_paintTex[key] = t);
  }
  function _poly(x, pts) { x.beginPath(); x.moveTo(pts[0][0], pts[0][1]); for (var i = 1; i < pts.length; i++) x.lineTo(pts[i][0], pts[i][1]); x.closePath(); }
  // Draw a shape 9 times around the tile so patterns wrap without seams
  function _wrap(x, w, h, fn) { for (var i = -1; i <= 1; i++) for (var j = -1; j <= 1; j++) { x.save(); x.translate(i * w, j * h); fn(); x.restore(); } }

  var PATTERN_DRAW = {
    camo: function(x, w, h, r) {
      for (var i = 0; i < 22; i++) {
        var cx = r() * w, cy = r() * h, rr = 16 + r() * 30, pts = [];
        for (var a = 0; a < 9; a++) { var ang = a / 9 * Math.PI * 2, rad = rr * (0.55 + r() * 0.7); pts.push([cx + Math.cos(ang) * rad * 1.4, cy + Math.sin(ang) * rad]); }
        _wrap(x, w, h, function() { x.beginPath(); x.moveTo((pts[0][0] + pts[1][0]) / 2, (pts[0][1] + pts[1][1]) / 2);
          for (var k = 1; k <= pts.length; k++) { var p = pts[k % pts.length], q = pts[(k + 1) % pts.length]; x.quadraticCurveTo(p[0], p[1], (p[0] + q[0]) / 2, (p[1] + q[1]) / 2); }
          x.fill(); });
      }
    },
    splinter: function(x, w, h, r) {
      for (var i = 0; i < 16; i++) {
        var cx = r() * w, cy = r() * h, ang = r() * Math.PI, len = 40 + r() * 60, wid = 10 + r() * 22;
        var dx = Math.cos(ang), dy = Math.sin(ang), pts = [[cx - dx * len, cy - dy * len], [cx - dy * wid, cy + dx * wid], [cx + dx * len * 0.8, cy + dy * len * 0.8], [cx + dy * wid * 0.6, cy - dx * wid * 0.6]];
        _wrap(x, w, h, function() { _poly(x, pts); x.fill(); });
      }
    },
    digital: function(x, w, h, r) {
      var c = 16;
      for (var i = 0; i < 70; i++) {
        var gx = Math.floor(r() * w / c) * c, gy = Math.floor(r() * h / c) * c, bw = c * (1 + Math.floor(r() * 3)), bh = c * (1 + Math.floor(r() * 2));
        _wrap(x, w, h, function() { x.fillRect(gx, gy, bw, bh); });
      }
    },
    hazard: function(x, w, h) {
      for (var i = -h; i < w + h; i += 64) _poly(x, [[i, 0], [i + 32, 0], [i + 32 - h, h], [i - h, h]]), x.fill();
    },
    tiger: function(x, w, h, r) {
      for (var i = 0; i < 9; i++) {
        var x0 = i / 9 * w + r() * 10, sw = 6 + r() * 10, bend = (r() - 0.5) * 40;
        _wrap(x, w, h, function() {
          x.beginPath(); x.moveTo(x0, -4);
          x.bezierCurveTo(x0 + bend, h * 0.3, x0 - bend, h * 0.6, x0 + sw * 0.3, h + 4);
          x.bezierCurveTo(x0 - bend + sw, h * 0.6, x0 + bend + sw, h * 0.3, x0 + sw, -4);
          x.fill();
        });
      }
    },
    carbon: function(x, w, h) {
      x.globalAlpha = 0.55;
      for (var i = 0; i < w; i += 16) for (var j = 0; j < h; j += 16) {
        var g = x.createLinearGradient(i, j, ((i + j) / 16) % 2 ? i + 16 : i, ((i + j) / 16) % 2 ? j : j + 16);
        g.addColorStop(0, 'rgba(0,0,0,0)'); g.addColorStop(1, x.fillStyle); var keep = x.fillStyle;
        x.fillStyle = g; x.fillRect(i, j, 16, 16); x.fillStyle = keep;
      }
      x.globalAlpha = 1;
    },
  };

  // Emblems: 256x256, filled in the chosen colour with a dark outline
  function _sh(x, c, path) { x.lineJoin = 'round'; x.lineWidth = 14; x.strokeStyle = _INK; path(); x.stroke(); x.fillStyle = c; path(); x.fill(); }
  var EMBLEM_DRAW = {
    chevron: function(x, c) {
      _sh(x, c, function() { _poly(x, [[36, 44], [128, 116], [220, 44], [220, 96], [128, 168], [36, 96]]); });
      _sh(x, c, function() { _poly(x, [[56, 140], [128, 196], [200, 140], [200, 176], [128, 232], [56, 176]]); });
    },
    star: function(x, c) {
      _sh(x, c, function() { var p = []; for (var i = 0; i < 10; i++) { var a = -Math.PI / 2 + i * Math.PI / 5, r = i % 2 ? 46 : 112; p.push([128 + Math.cos(a) * r, 136 + Math.sin(a) * r]); } _poly(x, p); });
    },
    roundel: function(x, c) {
      _sh(x, c, function() { x.beginPath(); x.arc(128, 128, 108, 0, Math.PI * 2); });
      x.fillStyle = _INK; x.beginPath(); x.arc(128, 128, 74, 0, Math.PI * 2); x.fill();
      x.fillStyle = c; x.beginPath(); x.arc(128, 128, 42, 0, Math.PI * 2); x.fill();
    },
    bolt: function(x, c) { _sh(x, c, function() { _poly(x, [[156, 14], [58, 142], [118, 142], [92, 244], [200, 100], [138, 100], [178, 14]]); }); },
    shield: function(x, c) {
      x.save(); x.translate(26, 12); x.scale(3.2, 3.2);
      var p = new Path2D('M32 3 60 13v22c0 17-12 28-28 34C16 63 4 52 4 35V13Z');
      x.lineJoin = 'round'; x.lineWidth = 4.4; x.strokeStyle = _INK; x.stroke(p); x.fillStyle = c; x.fill(p);
      x.lineWidth = 5; x.strokeStyle = _INK; x.stroke(new Path2D('M14 30 32 44 50 30')); x.lineWidth = 3; x.globalAlpha = 0.6; x.stroke(new Path2D('M14 20 32 33 50 20'));
      x.restore();
    },
    skull: function(x, c) {
      _sh(x, c, function() { x.beginPath(); x.arc(128, 108, 84, Math.PI * 0.8, Math.PI * 2.2); x.lineTo(176, 214); x.lineTo(80, 214); x.closePath(); });
      x.fillStyle = _INK;
      [[94, 112], [162, 112]].forEach(function(e) { x.beginPath(); x.ellipse(e[0], e[1], 24, 28, 0, 0, Math.PI * 2); x.fill(); });
      _poly(x, [[128, 140], [114, 168], [142, 168]]); x.fill();
      for (var i = 0; i < 4; i++) x.fillRect(96 + i * 19, 186, 6, 28);
    },
    wings: function(x, c) {
      [-1, 1].forEach(function(s) {
        for (var i = 0; i < 4; i++) _sh(x, c, function() { _poly(x, [[128 + s * 26, 98 + i * 17], [128 + s * (122 - i * 16), 84 + i * 26], [128 + s * (110 - i * 16), 104 + i * 26], [128 + s * 26, 116 + i * 17]]); });
      });
      _sh(x, c, function() { x.beginPath(); x.arc(128, 124, 36, 0, Math.PI * 2); });
      x.fillStyle = _INK; x.beginPath(); x.arc(128, 124, 14, 0, Math.PI * 2); x.fill();
    },
    claw: function(x, c) {
      for (var i = 0; i < 3; i++) _sh(x, c, function() { var o = i * 52; x.beginPath(); x.moveTo(70 + o, 24); x.quadraticCurveTo(100 + o, 120, 60 + o, 236); x.quadraticCurveTo(122 + o, 130, 96 + o, 24); x.closePath(); });
    },
    spade: function(x, c) {
      _sh(x, c, function() {
        x.beginPath(); x.moveTo(128, 20); x.bezierCurveTo(150, 70, 232, 110, 218, 162); x.bezierCurveTo(206, 204, 152, 196, 138, 170);
        x.lineTo(164, 236); x.lineTo(92, 236); x.lineTo(118, 170); x.bezierCurveTo(104, 196, 50, 204, 38, 162); x.bezierCurveTo(24, 110, 106, 70, 128, 20); x.closePath();
      });
    },
    reticle: function(x, c) {
      x.lineWidth = 34; x.strokeStyle = _INK; x.beginPath(); x.arc(128, 128, 82, 0, Math.PI * 2); x.stroke();
      x.lineWidth = 20; x.strokeStyle = c; x.beginPath(); x.arc(128, 128, 82, 0, Math.PI * 2); x.stroke();
      [[118, 6, 20, 70], [118, 180, 20, 70], [6, 118, 70, 20], [180, 118, 70, 20]].forEach(function(r) { _sh(x, c, function() { x.beginPath(); x.rect(r[0], r[1], r[2], r[3]); }); });
      _sh(x, c, function() { x.beginPath(); x.arc(128, 128, 16, 0, Math.PI * 2); });
    },
  };
  // Nose art: 512x256 with the ship's nose on the LEFT edge (mirrored for the other side)
  function _q(t, a, b, c) { var u = 1 - t; return u * u * a + 2 * u * t * b + t * t * c; }
  var NOSE_DRAW = {
    shark: function(x) {
      var ux = [18, 210, 410], uy = [92, 62, 128], ly = [184, 214, 128];
      x.beginPath(); x.moveTo(ux[0], uy[0]); x.quadraticCurveTo(ux[1], uy[1], ux[2], uy[2]); x.quadraticCurveTo(ux[1], ly[1], ux[0], ly[0]); x.closePath();
      x.fillStyle = '#4a0b0b'; x.fill(); x.lineWidth = 8; x.strokeStyle = _INK; x.stroke();
      x.fillStyle = '#f4f1ea'; x.strokeStyle = _INK; x.lineWidth = 2.5;
      for (var i = 0; i < 11; i++) {
        var t0 = i / 12, t1 = (i + 1) / 12, sz = 30 * (1 - t0 * 0.7);
        var a = [_q(t0, ux[0], ux[1], ux[2]), _q(t0, uy[0], uy[1], uy[2])], b = [_q(t1, ux[0], ux[1], ux[2]), _q(t1, uy[0], uy[1], uy[2])];
        _poly(x, [a, b, [(a[0] + b[0]) / 2, (a[1] + b[1]) / 2 + sz]]); x.fill(); x.stroke();
        a = [_q(t0, ux[0], ux[1], ux[2]), _q(t0, ly[0], ly[1], ly[2])]; b = [_q(t1, ux[0], ux[1], ux[2]), _q(t1, ly[0], ly[1], ly[2])];
        _poly(x, [a, b, [(a[0] + b[0]) / 2, (a[1] + b[1]) / 2 - sz]]); x.fill(); x.stroke();
      }
      x.fillStyle = '#f4f1ea'; x.beginPath(); x.arc(440, 66, 22, 0, Math.PI * 2); x.fill(); x.lineWidth = 6; x.stroke();
      x.fillStyle = _INK; x.beginPath(); x.arc(434, 68, 10, 0, Math.PI * 2); x.fill();
      x.lineWidth = 9; x.beginPath(); x.moveTo(412, 38); x.lineTo(468, 52); x.stroke();
    },
    eyes: function(x) {
      x.beginPath(); x.moveTo(40, 136); x.quadraticCurveTo(150, 50, 270, 120); x.quadraticCurveTo(150, 200, 40, 136); x.closePath();
      x.fillStyle = '#f4f1ea'; x.fill(); x.lineWidth = 9; x.strokeStyle = _INK; x.stroke();
      x.fillStyle = '#c0392b'; x.beginPath(); x.arc(146, 128, 40, 0, Math.PI * 2); x.fill();
      x.fillStyle = _INK; x.beginPath(); x.arc(146, 128, 20, 0, Math.PI * 2); x.fill();
      x.fillStyle = _INK; _poly(x, [[24, 96], [290, 70], [296, 96], [30, 118]]); x.fill();
    },
    flames: function(x) {
      [['#c0392b', 1], ['#f0a83a', 0.74], ['#f2d23c', 0.48]].forEach(function(L, k) {
        var r = _rng(31 + k);
        for (var i = 0; i < 6; i++) {
          var y0 = 52 + i * 31, len = (300 + r() * 180) * L[1], wob = 18 + r() * 16;
          x.beginPath(); x.moveTo(0, y0 - 22 * L[1] - 6);
          x.bezierCurveTo(len * 0.35, y0 - 30 - wob, len * 0.6, y0 + wob, len, y0 - 8);
          x.bezierCurveTo(len * 0.6, y0 + 10 + wob, len * 0.3, y0 + 26, 0, y0 + 22 * L[1] + 6);
          x.closePath(); x.fillStyle = L[0]; x.fill();
          if (!k) { x.lineWidth = 5; x.strokeStyle = _INK; x.stroke(); x.fill(); }
        }
      });
    },
    tally: function(x) {
      for (var row = 0; row < 3; row++) for (var i = 0; i < 6; i++) {
        var cx = 60 + i * 52, cy = 66 + row * 62;
        x.fillStyle = _INK; x.beginPath(); x.arc(cx, cy, 15, 0, Math.PI * 2); x.fill(); x.fillRect(cx - 24, cy - 20, 9, 40); x.fillRect(cx + 15, cy - 20, 9, 40);
        x.fillStyle = '#e7eaee'; x.beginPath(); x.arc(cx, cy, 10, 0, Math.PI * 2); x.fill(); x.fillRect(cx - 21, cy - 17, 4, 34); x.fillRect(cx + 18, cy - 17, 4, 34);
      }
    },
    checker: function(x) {
      for (var i = 0; i < 8; i++) for (var j = 0; j < 4; j++) { x.fillStyle = (i + j) % 2 ? '#e7eaee' : _INK; x.fillRect(16 + i * 40, j * 64, 40, 64); }
      x.fillStyle = _INK; x.fillRect(336, 0, 10, 256);
    },
  };
  function _patternTex(id, base, col) {
    var t = _canvasTex('p|' + id + '|' + base + '|' + col, 256, 256, function(x, w, h) {
      x.fillStyle = _css(base); x.fillRect(0, 0, w, h); x.fillStyle = col; x.strokeStyle = col;
      PATTERN_DRAW[id](x, w, h, _rng(7 + id.length * 131));
    });
    t.wrapS = t.wrapT = THREE.RepeatWrapping;
    return t;
  }
  function _emblemTex(id, col) { return _canvasTex('e|' + id + '|' + col, 256, 256, function(x) { EMBLEM_DRAW[id](x, col); }); }
  function _noseTex(id, flip) {
    return _canvasTex('n|' + id + (flip ? '|f' : ''), 512, 256, function(x, w) { if (flip) { x.translate(w, 0); x.scale(-1, 1); } NOSE_DRAW[id](x); });
  }
  function _numberTex(n, col) {
    return _canvasTex('#|' + n + '|' + col, 256, 256, function(x) {
      var s = (n < 10 ? '0' : '') + n;
      x.font = '700 190px "Barlow Condensed", "Arial Narrow", sans-serif'; x.textAlign = 'center'; x.textBaseline = 'middle';
      x.lineJoin = 'round'; x.lineWidth = 16; x.strokeStyle = _INK; x.strokeText(s, 128, 136); x.fillStyle = col; x.fillText(s, 128, 136);
    });
  }
  function _decalMat(tex) {
    if (!tex._mat) {
      tex._mat = new THREE.MeshStandardMaterial({ map: tex, transparent: true, alphaTest: 0.3, roughness: 0.6, metalness: 0.15, depthWrite: false,
                                                  polygonOffset: true, polygonOffsetFactor: -4, polygonOffsetUnits: -4 });
      tex._mat._shared = true;
    }
    return tex._mat;
  }
  function _decal(tex, g) { var m = new THREE.Mesh(_geo('plane', function() { return new THREE.PlaneGeometry(1, 1); }), _decalMat(tex)); g.add(m); return m; }
  function _paintMat(sk, hullCol, r, m) {
    if (!sk.pattern) return _std(hullCol, r, m);
    var pc = sk.patternCol || '#2a2c31';
    return _mat('pat' + sk.pattern + hullCol + pc + r + m, function() {
      return new THREE.MeshStandardMaterial({ map: _patternTex(sk.pattern, hullCol, pc), roughness: r, metalness: m });
    });
  }
  function _skinKey(sk) { return JSON.stringify(_cleanSkin(sk)); }

  // ── Gun models: one shape per weapon family, glowing in the weapon's colour ──
  function _gunFamily(st) {
    if (st === 'gatling') return 'rotary';
    if (/^(precision|hyper|pierce)/.test(st)) return 'rifle';
    if (/^(spread|quad|shot)/.test(st)) return 'scatter';
    if (/^plasma/.test(st)) return 'plasma';
    if (/^railgun/.test(st)) return 'rail';
    if (/^(zap|beam|apex|nova|venom)/.test(st)) return 'emitter';
    if (/^(missile|revoker)/.test(st)) return 'pod';
    return 'cannon';
  }
  function _gunGlow(col) {
    return _mat('gg' + col, function() { return new THREE.MeshBasicMaterial({ color: col, toneMapped: false }); });
  }
  function _gunModel(wp, x, y, z, g, body, dark, trim) {
    var w = wp.wep || {}, fam = _gunFamily(w.style || ''), k = wp.size === 'H' ? 1.3 : wp.size === 'M' ? 1.0 : 0.82;
    var gl = _gunGlow(w.rainbow ? 0xffffff : (w.col || 0xff4433)), steel = _std(0x5d636b, 0.35, 0.85);
    var P = function(geo, mat, px, py, pz, sx, sy, sz, flip) { return _part(geo, mat, x + px * k, y + py * k, z + pz * k, 0, flip ? Math.PI : 0, 0, sx * k, sy * k, sz * k, g); };   // flip: point a cone backwards
    P(G.box(), dark, 0, 0.16, 0.0, 0.08, 0.14, 0.55);                     // pylon up to the wing
    if (fam === 'rotary') {
      P(G.cylZ(), body, 0, 0, -0.05, 0.34, 0.34, 0.55);                   // motor housing
      P(G.box(), dark, 0, -0.17, 0.0, 0.18, 0.12, 0.4);                   // feed chute
      for (var a = 0; a < 6; a++) {
        var an = a / 6 * Math.PI * 2;
        P(G.cylZ(), steel, Math.cos(an) * 0.09, Math.sin(an) * 0.09, 0.75, 0.05, 0.05, 1.15);
      }
      P(G.cylZ(), dark, 0, 0, 0.5, 0.3, 0.3, 0.07); P(G.cylZ(), dark, 0, 0, 1.2, 0.27, 0.27, 0.06);   // barrel clamps
      P(G.cylZ(), gl, 0, 0, 1.34, 0.08, 0.08, 0.02);
    } else if (fam === 'rifle') {
      P(G.box(), body, 0, 0, 0.05, 0.17, 0.2, 0.75);                      // receiver
      P(G.taper(), body, 0, 0, -0.45, 0.17, 0.2, 0.3);                    // tapered stock
      P(G.cylZ(), steel, 0, 0.01, 1.05, 0.065, 0.065, 1.45);              // long barrel
      P(G.cylZ(), dark, 0, 0.01, 0.55, 0.1, 0.1, 0.35);                   // barrel shroud
      P(G.box(), dark, 0, 0.01, 1.78, 0.16, 0.08, 0.14);                  // muzzle brake
      P(G.cylZ(), body, 0, 0.15, 0.15, 0.08, 0.08, 0.42);                 // scope
      P(G.cylZ(), gl, 0, 0.15, 0.37, 0.065, 0.065, 0.015);                // scope lens
      P(G.cylZ(), gl, 0, 0.01, 1.86, 0.04, 0.04, 0.02);
    } else if (fam === 'scatter') {
      P(G.box(), body, 0, 0, 0.1, 0.36, 0.27, 0.8);                       // blocky body
      P(G.box(), dark, 0, 0, 0.53, 0.4, 0.31, 0.07);                      // face plate
      for (var r = 0; r < 2; r++) for (var c = 0; c < 3; c++) {
        P(G.cylZ(), steel, (c - 1) * 0.11, (r - 0.5) * 0.11, 0.68, 0.075, 0.075, 0.3);
        P(G.cylZ(), gl, (c - 1) * 0.11, (r - 0.5) * 0.11, 0.84, 0.045, 0.045, 0.02);
      }
      P(G.box(), dark, 0, 0.17, -0.05, 0.22, 0.05, 0.45);                 // top rib
    } else if (fam === 'plasma') {
      P(G.cylZ(), body, 0, 0, -0.15, 0.28, 0.28, 0.5);                    // capacitor bank
      P(G.ball(), dark, 0, 0, 0.3, 0.4, 0.4, 0.5);                        // containment chamber
      [0.17, 0.3, 0.43].forEach(function(cz) { P(G.ring(), gl, 0, 0, cz, 0.42, 0.42, 0.42); });   // glowing coils
      P(G.cylZ(), steel, 0, 0, 0.75, 0.16, 0.16, 0.42);                   // emitter neck
      P(G.cone(), dark, 0, 0, 1.02, 0.3, 0.3, 0.2, 1);                      // flared muzzle
      P(G.cylZ(), gl, 0, 0, 1.0, 0.16, 0.16, 0.03);
      [-1, 1].forEach(function(s) { P(G.cylZ(), trim, s * 0.17, 0.1, 0.1, 0.05, 0.05, 0.7); });   // coolant lines
    } else if (fam === 'rail') {
      P(G.box(), body, 0, 0, -0.1, 0.3, 0.26, 0.6);                       // breech / capacitors
      [-1, 1].forEach(function(s) {
        P(G.box(), steel, s * 0.08, 0, 0.85, 0.06, 0.22, 1.75);           // the two rails, side by side
        P(G.box(), dark, s * 0.17, 0, -0.1, 0.05, 0.2, 0.5);              // side capacitors
      });
      P(G.box(), gl, 0, 0, 0.88, 0.07, 0.12, 1.68);                       // charged gap between the rails
      [0.35, 0.9, 1.45].forEach(function(cz) { P(G.box(), dark, 0, 0, cz, 0.24, 0.27, 0.06); });   // rail braces
    } else if (fam === 'emitter') {
      P(G.cylZ(), body, 0, 0, 0, 0.26, 0.26, 0.55);                       // power core
      P(G.cylZ(), steel, 0, 0, 0.42, 0.12, 0.12, 0.35);
      P(G.cone(), dark, 0, 0, 0.78, 0.42, 0.42, 0.3, 1);                    // dish
      P(G.ball(), gl, 0, 0, 0.72, 0.15, 0.15, 0.15);                      // focusing crystal
      [0, 1, 2].forEach(function(a) {
        var an = a / 3 * Math.PI * 2 + Math.PI / 2;
        P(G.box(), steel, Math.cos(an) * 0.16, Math.sin(an) * 0.16, 0.9, 0.03, 0.03, 0.4);   // prongs
      });
    } else if (fam === 'pod') {
      P(G.box(), body, 0, 0, 0.15, 0.4, 0.34, 0.95);                      // launcher pod
      P(G.cone(), body, 0, 0, -0.45, 0.36, 0.3, 0.25, 1);                   // tail fairing
      for (var r2 = 0; r2 < 2; r2++) for (var c2 = 0; c2 < 2; c2++) {
        P(G.cylZ(), dark, (c2 - 0.5) * 0.18, (r2 - 0.5) * 0.16, 0.64, 0.14, 0.14, 0.04);
        P(G.cone(), gl, (c2 - 0.5) * 0.18, (r2 - 0.5) * 0.16, 0.71, 0.1, 0.1, 0.14);   // warheads poking out
      }
    } else {
      // Autocannon: receiver, ammo drum, two barrels with muzzle brakes, cooling fins
      P(G.box(), body, 0, 0, 0.1, 0.3, 0.22, 0.8);
      P(G.cylZ(), dark, 0, -0.17, -0.05, 0.22, 0.22, 0.22);               // ammo drum
      [-1, 1].forEach(function(s) {
        P(G.cylZ(), steel, s * 0.07, 0.02, 0.85, 0.07, 0.07, 0.95);
        P(G.cylZ(), dark, s * 0.07, 0.02, 1.32, 0.1, 0.1, 0.12);
        P(G.cylZ(), gl, s * 0.07, 0.02, 1.39, 0.045, 0.045, 0.02);
      });
      [0.4, 0.55, 0.7].forEach(function(cz) { P(G.box(), dark, 0, 0.02, cz, 0.26, 0.17, 0.035); });   // cooling fins
    }
  }

  function buildShipFromBuild(b, stripeCol, sk, iff) {
    sk = sk || {};
    var core = CORE_STYLE[b.core] || CORE_STYLE.vanguard;
    var eng = ENGINE_STYLE[b.engine] || ENGINE_STYLE.ion;
    var wings = PART_BY_ID[b.wings] || PART_BY_ID.sparrow;
    var g = new THREE.Group();
    var hs = HULL_STYLE[b.hull] || HULL_STYLE.frame;
    // Paint: a skin overrides the factory colours; in team modes (iff) the
    // stripes keep the team colour so friend and foe stay readable
    var fin = _own(PAINT_FINISH, sk.finish) ? PAINT_FINISH[sk.finish] : PAINT_FINISH.satin;
    var hull  = _paintMat(sk, _hx(sk.hull, core.dark || hs.dark ? 0x2a2c31 : 0xb5bac1), fin.r, fin.m);
    var dark  = _std(_hx(sk.accent, 0x4a4f57), 0.7, 0.45);
    var trim  = _std(_hx(sk.trim, core.trim), 0.55, 0.25);
    var stripe = _std(iff || !sk.stripe ? (stripeCol || 0xc0392b) : _hx(sk.stripe), 0.55, 0.25);
    var glass = _mat('glass', function() { return new THREE.MeshStandardMaterial({ color: 0x18222e, roughness: 0.08, metalness: 0.6, emissive: 0x0a2233, emissiveIntensity: 0.5 }); });
    var engCol = _hx(sk.glow, eng.col), engMat = _glow(engCol);
    var L = core.len, W = core.w, H = core.h;

    // Fuselage: main body, tapered nose, cockpit, spine and panel detail
    _part(G.box(), hull, 0, 0, 0, 0, 0, 0, W * 1.3, H, L * 0.55, g);
    _part(G.taper(), hull, 0, 0, L * 0.52, 0, 0, Math.PI / 4, W * 1.55, W * 1.55, L * 0.5, g);
    _part(G.cone(), dark, 0, 0, L * 0.8, 0, 0, 0, W * 0.45, W * 0.45, L * 0.14, g);
    _part(G.dome(), glass, 0, H * 0.45, L * 0.14, -0.15, 0, 0, W * 0.95, H * 0.9, W * 1.6, g);
    _part(G.box(), dark, 0, H * 0.55, -L * 0.12, 0, 0, 0, W * 0.35, H * 0.2, L * 0.4, g);           // dorsal spine
    if (!sk.nose || iff) {                                                                          // nose art replaces them
      _part(G.box(), stripe, W * 0.66, H * 0.1, L * 0.3, 0, 0, 0, 0.02, H * 0.35, L * 0.3, g);       // squadron stripes
      _part(G.box(), stripe, -W * 0.66, H * 0.1, L * 0.3, 0, 0, 0, 0.02, H * 0.35, L * 0.3, g);
    }
    _part(G.box(), trim, 0, H * 0.51, L * 0.36, 0, 0, 0, W * 0.9, 0.02, L * 0.08, g);
    if (core.plates || hs.plates) [-1, 1].forEach(function(s) { _part(G.box(), dark, s * W * 0.7, 0, 0, 0, 0, 0, 0.12, H * 1.05, L * 0.5, g); });
    if (hs.belly) _part(G.box(), dark, 0, -H * 0.55, L * 0.05, 0, 0, 0, W * 1.2, H * 0.3, L * 0.6, g);          // armour keel
    if (hs.ribs) for (var hr = 0; hr < 3; hr++) _part(G.box(), trim, 0, H * 0.52, L * 0.18 - hr * 0.5, 0, 0, 0, W * 1.32, 0.03, 0.05, g);
    if (hs.skiff) _part(G.box(), dark, 0, -H * 0.4, -L * 0.2, 0, 0, 0, 0.05, H * 0.6, L * 0.3, g);               // exposed spar
    if (core.vents) {
      var vMat = _glow(core.vents);
      [-1, 1].forEach(function(s) { for (var i = 0; i < 3; i++) _part(G.box(), vMat, s * W * 0.66, -H * 0.15, -L * 0.05 - i * 0.25, 0, 0, 0, 0.03, H * 0.18, 0.12, g); });
    }
    if (core.coils) for (var c = 0; c < 3; c++) _part(G.ring(), trim, 0, H * 0.62, -L * 0.15 - c * 0.3, Math.PI / 2, 0, 0, W * 0.7, W * 0.7, W * 0.7, g);

    // Wings: layout from the wings part, hardpoints from its mount positions
    var span = 2.2, wingSpot = {};
    function wingPanel(side, y, rz, shape, sx, sz, mat) {
      var wm = _part(shape === 'delta' ? G.delta() : G.wing(), mat || hull, side * W * 0.6, y, -L * 0.05, 0, side < 0 ? Math.PI : 0, rz,   // the Y-flip mirrors the left panel, so both sides take +rz
            sx, 1, sz, g);
      if (!wingSpot[side]) wingSpot[side] = { mesh: wm, sx: sx, sz: sz };
      // stripe along the leading edge
      _part(G.box(), stripe, side * (W * 0.6 + sx * 0.5), y + 0.05, -L * 0.05 + sz * 0.2, 0, 0, side * rz, sx * 0.5, 0.02, 0.06, g);
    }
    switch (b.wings) {
      case 'trident':                                  // X-wing S-foils
        [-1, 1].forEach(function(s) { wingPanel(s, 0.12, 0.22, 'wing', span, 1.4); wingPanel(s, -0.12, -0.22, 'wing', span, 1.4); });
        break;
      case 'warlord':  [-1, 1].forEach(function(s) { wingPanel(s, 0, 0.04, 'delta', span * 1.1, 2.0); }); break;
      case 'bastion':  [-1, 1].forEach(function(s) { wingPanel(s, 0, 0.0, 'wing', span * 0.9, 1.9, dark); }); break;
      case 'lancer':   [-1, 1].forEach(function(s) { wingPanel(s, 0, 0.12, 'wing', span * 0.7, 1.3); }); break;
      case 'hydra':
        [-1, 1].forEach(function(s) { wingPanel(s, 0, 0.08, 'wing', span, 1.5); });
        _part(G.wing(), hull, 0, -H * 0.4, -L * 0.05, 0, 0, -Math.PI / 2, 1.1, 1, 1.3, g);   // ventral fin
        break;
      default:         [-1, 1].forEach(function(s) { wingPanel(s, 0, 0.1, 'wing', span, 1.5); });
    }
    // Decals on the wing tops (what the chase camera sees): emblem on the left,
    // hull number on the right; either one alone goes on both wings.
    // Nose art goes on the fuselage sides.
    var et = sk.emblem && EMBLEM_DRAW[sk.emblem] ? _emblemTex(sk.emblem, sk.emblemCol || '#e7eaee') : null;
    var nt = sk.num != null && sk.num >= 0 ? _numberTex(sk.num, sk.numCol || '#e7eaee') : null;
    [-1, 1].forEach(function(s) {
      var ws = wingSpot[s], tex = s < 0 ? (et || nt) : (nt || et);
      if (!ws || !tex) return;
      ws.mesh.updateMatrix();
      var d = _decal(tex, g), es = Math.min(ws.sx * 0.4, ws.sz * 0.6);
      d.position.set(0.5, 0.1, 0.04).applyMatrix4(ws.mesh.matrix);
      // face up the panel's normal, image top toward the nose
      d.quaternion.copy(ws.mesh.quaternion).multiply(new THREE.Quaternion().setFromEuler(new THREE.Euler(-Math.PI / 2, 0, s > 0 ? Math.PI : 0)));
      d.scale.set(es, es, 1);
    });
    var sideX = (core.plates || hs.plates) ? W * 0.7 + 0.072 : W * 0.65 + 0.012;
    if (sk.nose && NOSE_DRAW[sk.nose]) {
      [-1, 1].forEach(function(s) {
        var d = _decal(_noseTex(sk.nose, s < 0), g);
        d.position.set(s * (Math.max(sideX, W * 0.67 + 0.006) + 0.004), -H * 0.04, L * 0.275 - H * 0.88);
        d.rotation.set(0, s * Math.PI / 2, 0); d.scale.set(H * 1.7, H * 0.85, 1);
      });
    }

    // Weapons on their real hardpoints (mount x/y scaled onto the wing span)
    var wMat = _std(0x2b2f35, 0.5, 0.6);
    SLOT_POS.forEach(function(m, i) {
      var wp = PART_BY_ID[b.weapons && b.weapons[i]];
      if (!wp) return;
      // Hang the gun under its wing, about 45% of the way out, on a pylon
      var ws = wingSpot[m.x < 0 ? -1 : 1], k = wp.size === 'H' ? 1.3 : wp.size === 'M' ? 1.0 : 0.82;
      if (ws) {
        ws.mesh.updateMatrix();
        var hp = new THREE.Vector3(0.45, 0.03, 0).applyMatrix4(ws.mesh.matrix);
        _gunModel(wp, hp.x, hp.y - 0.03 - 0.23 * k, hp.z + 0.15, g, wMat, dark, trim);
      } else _gunModel(wp, m.x * 1.7, m.y * 0.6, L * 0.15, g, wMat, dark, trim);
    });

    // Engines: nacelles with exhaust glow (all share engMat so the game loop
    // can recolour the whole exhaust through userData.eng)
    var engMesh = null;
    for (var e = 0; e < eng.n; e++) {
      var ex = eng.n === 1 ? 0 : eng.n === 2 ? (e ? 1 : -1) * (W * 0.6 + eng.r) : ((e % 2 ? 1 : -1) * (W * 0.55 + eng.r * 0.8));
      var ey = eng.n === 4 ? (e < 2 ? 0.22 : -0.22) : 0;
      _part(G.cylZ(), dark, ex, ey, -L * 0.3, 0, 0, 0, eng.r * 2, eng.r * 2, eng.len, g);
      _part(G.ring(), trim, ex, ey, -L * 0.3 - eng.len * 0.5, 0, 0, 0, eng.r * 2.1, eng.r * 2.1, eng.r * 2.1, g);
      var glowM = _part(G.cylZ(), engMat, ex, ey, -L * 0.3 - eng.len * 0.52, 0, 0, 0, eng.r * 1.6, eng.r * 1.6, 0.08, g);
      if (!engMesh) engMesh = glowM;
      if (eng.vanes) for (var v = 0; v < 4; v++) _part(G.box(), dark, ex, ey, -L * 0.3 - eng.len * 0.55, 0, 0, v * Math.PI / 4, eng.r * 2.4, 0.04, 0.12, g);
      if (eng.rings) _part(G.ring(), engMat, ex, ey, -L * 0.3 - eng.len * 0.75, 0, 0, 0, eng.r * 1.5, eng.r * 1.5, eng.r * 1.5, g);
    }
    return { group: g, eng: engMesh, engColor: engCol };
  }

  // Imperial-style hostiles. type: 'interceptor' (TIE-like) or 'striker' (twin-tail jet)
  function buildEnemyShip(type, accent, scale) {
    var g = new THREE.Group();
    var hull = _std(0x3b3e45, 0.55, 0.55), dark = _std(0x15171b, 0.75, 0.5);
    var acc = _std(accent, 0.5, 0.35, new THREE.Color(accent).multiplyScalar(0.25).getHex());
    var glass = _mat('eglass', function() { return new THREE.MeshStandardMaterial({ color: 0x220a0a, roughness: 0.1, metalness: 0.5, emissive: 0x330808, emissiveIntensity: 0.7 }); });
    var engMat = _glow(accent), engMesh;
    if (type === 'interceptor') {
      _part(G.ball(), hull, 0, 0, 0, 0, 0, 0, 1.25, 1.25, 1.25, g);                              // cockpit ball
      _part(G.ring(), dark, 0, 0, 0.6, 0, 0, 0, 0.85, 0.85, 0.85, g);                            // viewport frame
      _part(G.cylZ(), glass, 0, 0, 0.58, 0, 0, 0, 0.6, 0.6, 0.06, g);
      [-1, 1].forEach(function(s) {
        _part(G.cyl(), hull, s * 0.95, 0, 0, 0, 0, Math.PI / 2, 0.3, 1.0, 0.3, g);               // wing pylon
        _part(G.hex(), dark, s * 1.55, 0, 0, 0, 0, 0, 0.12, 3.0, 2.6, g);                        // hex solar panel
        for (var k = -1; k <= 1; k++) _part(G.box(), acc, s * 1.62, k * 0.75, 0, 0, 0, 0, 0.03, 0.05, 2.2, g);
        _part(G.box(), hull, s * 1.62, 0, 0, 0, 0, 0, 0.05, 2.9, 0.08, g);
      });
      engMesh = _part(G.cylZ(), engMat, 0, 0, -0.62, 0, 0, 0, 0.5, 0.5, 0.06, g);
      [-1, 1].forEach(function(s) { _part(G.cylZ(), _glow(0xff3322), s * 0.25, -0.35, 0.7, 0, 0, 0, 0.08, 0.08, 0.3, g); });
    } else {
      _part(G.box(), hull, 0, 0, 0, 0, 0, 0, 0.9, 0.5, 3.2, g);                                  // fuselage
      _part(G.taper(), hull, 0, 0, 2.2, 0, 0, Math.PI / 4, 1.1, 0.9, 1.6, g);                    // nose
      _part(G.dome(), glass, 0, 0.28, 1.1, -0.1, 0, 0, 0.55, 0.45, 1.2, g);
      [-1, 1].forEach(function(s) {
        _part(G.delta(), hull, s * 0.42, -0.05, -0.2, 0, s < 0 ? Math.PI : 0, 0, 2.2, 1, 1.8, g);  // delta wing
        _part(G.box(), acc, s * 1.9, 0.02, -0.6, 0, 0, 0, 0.5, 0.03, 0.5, g);                     // wingtip marking
        _part(G.box(), dark, s * 0.75, 0.75, -1.25, 0, 0, s * 0.35, 0.06, 1.1, 0.9, g);           // canted twin tails
        _part(G.box(), dark, s * 0.62, 0.05, 0.9, 0, 0, 0, 0.3, 0.35, 0.9, g);                    // intakes
        _part(G.cylZ(), dark, s * 0.95, -0.15, 0.6, 0, 0, 0, 0.1, 0.1, 1.4, g);                   // wing cannons
      });
      _part(G.box(), acc, 0, 0.26, 0.2, 0, 0, 0, 0.92, 0.02, 0.3, g);
      _part(G.cylZ(), dark, 0, 0, -1.75, 0, 0, 0, 0.8, 0.6, 0.4, g);                             // exhaust
      engMesh = _part(G.cylZ(), engMat, 0, 0, -1.97, 0, 0, 0, 0.62, 0.48, 0.06, g);
    }
    if (scale && scale !== 1) g.scale.setScalar(scale);
    return { group: g, eng: engMesh };
  }

  // Random part combinations for AI wingmen, so allies show off the builder
  function _randomAllyBuild() {
    function pick(list) { return list[Math.floor(Math.random() * list.length)]; }
    var cores = CORES.filter(function(c) { return !c.campaignReward; });
    var guns = WEAPONS.filter(function(w) { return !isSpecialWeapon(w); });
    var a = pick(guns).id;
    return { hull: pick(HULLS).id, core: pick(cores).id, wings: pick(WINGS).id, engine: pick(ENGINES).id,
      weapons: [a, Math.random() < 0.6 ? a : pick(guns).id] };
  }

  // ── Enemy factory ──────────────────────────────────────────────────────────
  function spawnEnemy() {
    var g   = new THREE.Group();
    // In team mode each enemy gets a random squad role (stats + hostile tint)
    var _role = (gameMode === 'team') ? _randRole() : null;
    var eCol  = _role ? _role.eCol : (levelCfg ? levelCfg.col  : 0xcc1111);
    // Imperial-style hostiles: TIE-style interceptors and twin-tail strike jets
    var engCol = _role ? _role.eCol : (levelCfg ? levelCfg.fireCol : 0xff5500);
    var shipType;
    if (_role) shipType = (_role.role === 'SNIPER' || _role.role === 'SKIRMISH') ? 'interceptor' : 'striker';
    else if (levelCfg && levelCfg.tierName) shipType = /CORSAIR|ELITE HUNTER|SHADOW|VOID/.test(levelCfg.tierName) ? 'interceptor' : 'striker';
    else shipType = Math.random() < 0.5 ? 'interceptor' : 'striker';
    var model = buildEnemyShip(shipType, engCol, _role && _role.role === 'TANK' ? 1.25 : 1);
    g.add(model.group);
    var eng = model.eng;

    var shield = new THREE.Mesh(new THREE.SphereGeometry(2.2, 12, 10),
      new THREE.MeshBasicMaterial({ color: eCol, transparent: true, opacity: 0 }));
    g.add(shield);

    if (gameMode === 'team' && _planet) {
      var _sb = _planet.map.spawnPoint(_pvp.side() === 'b' ? 'a' : 'b');
      var _ex = _sb.x + (Math.random() - 0.5) * 140, _ez = _sb.z + (Math.random() - 0.5) * 70;
      g.position.set(_ex, _planet.map.heightAt(_ex, _ez) + 16 + Math.random() * 30, _ez);
    } else if (gameMode === 'team' && _teamMapBoundary > 0) {
      var sr = _teamMapBoundary * 0.75;
      g.position.set((Math.random()-0.5)*2*sr, 4 + Math.random()*18, (Math.random()-0.5)*2*sr);
    } else {
      g.position.copy(randPos(80, 180));
    }

    // Campaign: use level config. Survival: use wave formula.
    // In team mode: adaptive difficulty (skill tier) shaped by the enemy's role
    var _teamEStats = _role ? _roleStats(_adaptedTeamEnemyCfg(), _role, _role.eCol) : null;
    var _eCfg = _teamEStats || levelCfg;
    var eHp      = (_eCfg ? _eCfg.hp      : (30 + wave * 12))                          * (_chActive ? _chMods.enemyHpMult       : 1);
    var eSpd     = (_eCfg ? _eCfg.speed   : (12 + wave * 1.8 + Math.random() * 4))     * (_chActive ? _chMods.enemySpeedMult    : 1);
    var eFireI   = (_eCfg ? _eCfg.fireInt : Math.max(0.9, 3.5 - wave * 0.18))         / (_chActive ? _chMods.enemyFireRateMult  : 1);
    var eFireDmg = (_eCfg ? _eCfg.fireDmg : 15)                                         * (_chActive ? _chMods.enemyDmgMult      : 1);
    var eFireSpd    = _eCfg ? _eCfg.fireSpd    : 45;
    var eFireCol    = _role ? _role.eCol : (levelCfg ? levelCfg.fireCol : 0xff6600);
    var eFireSpread = _eCfg ? _eCfg.fireSpread : 0.22;

    var _fid = (_campFight() && levelCfg && levelCfg.style) ? levelCfg : null;
    g.userData = {
      style: _fid ? _fid.style : null, gun: _fid ? _fid.gun : null,
      role: _role ? _role.role : null, shipType: shipType,
      hp: eHp, maxHp: eHp, state: 'approach',
      strafeDir: randVec(), strafeT: 1.5 + Math.random() * 2,
      fireCd: 1 + Math.random() * 1.5, fireInt: eFireI,
      fireDmg: eFireDmg, fireSpd: eFireSpd, fireCol: eFireCol, fireSpread: eFireSpread,
      speed: eSpd, eng: eng, shield: shield,
      trailTimer: 0,
      // Pre-baked engine RGB so no THREE.Color alloc per frame
      engColR: eFireCol ? new THREE.Color(eFireCol).r : undefined,
      engColG: eFireCol ? new THREE.Color(eFireCol).g : undefined,
      engColB: eFireCol ? new THREE.Color(eFireCol).b : undefined,
    };

    scene.add(g);
    enemies.push(g);
  }

  // ── Boss factory ───────────────────────────────────────────────────────────
  // ── The Aegis: capital-ship boss ──────────────────────────────────────────
  // ~300 m long (your fighter is ~7 m): a slow warship that turns toward you
  // and keeps its distance. Eight cannon turrets track you; two bow emitters
  // charge (glow + aim line) and then sweep a heavy beam toward you; a spinal
  // gun lobs heavy shells. Every 33% of hull lost, more of it wakes up.
  // Shots hit its real shape (hull boxes), and you can't fly through it.
  var AEGIS = { len: 300, scale: 2, speed: 10, turn: 0.08, keep: 520,
                turretDmg: 15, turretSpd: 72, beamDps: 110, beamR: 4.5, beamLen: 900, beamSweep: 0.32 };   // x BOSS_DMG_MULT
  var _bTmp = new THREE.Vector3(), _bTmp2 = new THREE.Vector3(), _bTmp3 = new THREE.Vector3(), _bQ = new THREE.Quaternion(), _bM = new THREE.Matrix4();

  var _lastBoss = null;
  // kind: 'aegis' (classic), 'dread' (the Syndicate Dreadnought, level 200's
  // decoy) or 'big' (the real Aegis, town-sized, weak only at a small exhaust vent on its top deck)
  function spawnBoss(opts) {
    opts = opts || {};
    var kind = opts.kind || 'aegis', dread = kind === 'dread', big = kind === 'big';
    if (_lastBoss) _clearBossBeams(_lastBoss);
    var g = new THREE.Group();
    _lastBoss = g;
    // Dark, matte plating: anything brighter blooms to white in sunlight up close
    function M(c, e, ei) { return new THREE.MeshStandardMaterial({ color: c, emissive: e || 0, emissiveIntensity: ei || 0, roughness: 0.85, metalness: 0.25 }); }
    var hull = M(0x1c2026), hull2 = M(0x15181d), trim = M(0x262b32), glowBlue = dread ? M(0x220a04, 0xff5a1a, 1.3) : M(0x0a1622, 0x3fb8ff, 1.3), glowRed = M(0x220806, 0xff3a1a, 1.4);
    function box(w, h, d, x, y, z, mat) { var m = new THREE.Mesh(new THREE.BoxGeometry(w, h, d), mat || hull); m.position.set(x, y, z); g.add(m); return m; }
    var hit = [];
    function hb(w, h, d, x, y, z) { hit.push({ c: [x, y, z], h: [w / 2, h / 2, d / 2] }); }

    // Spine: stepped hull tapering to the bow (-z is forward)
    box(28, 16, 70, 0, 0, 30); hb(28, 16, 70, 0, 0, 30);
    box(24, 14, 40, 0, 0, -25, hull2); hb(24, 14, 40, 0, 0, -25);
    box(16, 11, 26, 0, -1, -57); hb(16, 11, 26, 0, -1, -57);
    box(8, 7, 14, 0, -2, -76, hull2); hb(8, 7, 14, 0, -2, -76);
    // Side sponsons (hangars) and their glowing bays
    [-1, 1].forEach(function(s) {
      box(10, 10, 66, s * 19, -2, 18, hull2); hb(10, 10, 66, s * 19, -2, 18);
      for (var k = 0; k < 4; k++) box(0.6, 5, 9, s * 24.3, -2, -4 + k * 15, glowBlue);
    });
    // Bridge tower with window bands
    box(14, 16, 22, 0, 15, 38, trim); hb(14, 16, 22, 0, 15, 38);
    box(9, 7, 12, 0, 26, 42, hull2); hb(9, 7, 12, 0, 26, 42);
    [18, 21].forEach(function(y) { box(14.2, 0.8, 0.4, 0, y, 26.8, glowBlue); });
    // The Aegis's eye: a lit sensor at the bow
    var eye = new THREE.Mesh(new THREE.SphereGeometry(2.6, 18, 12), dread ? M(0x200606, 0xff3a1a, 2.2) : M(0x101820, 0x9ff6ff, 2.2)); eye.position.set(0, 1.5, -83); g.add(eye);
    // Spinal light strip + greebles (seeded so it's the same every time)
    box(1.4, 0.5, 120, 0, 8.3, -8, glowBlue);
    var r = 7;
    function rnd() { r = (r * 9301 + 49297) % 233280; return r / 233280; }
    for (var gi = 0; gi < 60; gi++) {
      var gx = (rnd() - 0.5) * 24, gz = -60 + rnd() * 120, gw = 1.5 + rnd() * 4, gh = 0.6 + rnd() * 2.2, gd = 2 + rnd() * 8;
      box(gw, gh, gd, gx, 8 + gh / 2, gz, rnd() < 0.5 ? trim : hull2);
    }
    // Engines: four big nozzles at the stern
    [[-8, 3], [8, 3], [-8, -4], [8, -4]].forEach(function(p) {
      var n = new THREE.Mesh(new THREE.CylinderGeometry(4, 5, 10, 16), hull2); n.rotation.x = Math.PI / 2; n.position.set(p[0], p[1], 69); g.add(n);
      var gl = new THREE.Mesh(new THREE.CircleGeometry(3.8, 20), M(0x220a04, 0xff7a2a, 2.0)); gl.position.set(p[0], p[1], 74.2); g.add(gl);
    });
    // The real Aegis: two huge outboard thrusters, both armoured. Its one flaw is
    // a small exhaust vent on the top deck near the stern: hit that or nothing.
    var weakRing = null, weakGlow = null, weakBox = null, gatlings = [], pods = [];
    if (big) {
      [-1, 1].forEach(function(s) {
        var pod = new THREE.Mesh(new THREE.CylinderGeometry(7, 8, 30, 18), trim); pod.rotation.x = Math.PI / 2; pod.position.set(s * 27, -2, 58); g.add(pod);
        box(6, 4, 16, s * 21.5, -2, 50, hull2);
        var noz = new THREE.Mesh(new THREE.CircleGeometry(6.4, 24), M(0x2a0c02, 0xff8a2a, 2.4)); noz.position.set(s * 27, -2, 73.1); g.add(noz);
        for (var a = 0; a < 6; a++) {                        // armour plates bolted all round
          var an = a / 6 * Math.PI * 2, pl = box(5, 2, 26, s * 27 + Math.cos(an) * 8.2, -2 + Math.sin(an) * 8.2, 57, trim);
          pl.rotation.z = an + Math.PI / 2;
        }
        hb(17, 17, 30, s * 27, -2, 58);
      });
      // The vent: a recessed grille with glowing slats, heat ring on top
      box(6.4, 0.8, 6.4, 0, 8.3, 60, trim);
      var slatM = M(0x2a0c02, 0xff7a1a, 2.6);
      for (var sl = 0; sl < 4; sl++) { var slat = box(4.6, 0.5, 0.7, 0, 8.6, 58.2 + sl * 1.2, slatM); weakGlow = slat; }
      weakRing = new THREE.Mesh(new THREE.TorusGeometry(4.2, 0.35, 8, 32), new THREE.MeshBasicMaterial({ color: 0xffb347, transparent: true, opacity: 0.8, blending: THREE.AdditiveBlending, depthWrite: false }));
      weakRing.rotation.x = Math.PI / 2; weakRing.position.set(0, 9.4, 60); g.add(weakRing);
      weakBox = { c: [0, 8.8, 60], h: [2.6, 1.4, 2.6], weak: true };
      hit.unshift(weakBox);                                  // tested first: it sits on the spine's hitbox
      // Gatling turrets on the sponsons: six spinning barrels each
      [-1, 1].forEach(function(s, i) {
        var base = new THREE.Group(); base.position.set(s * 19, 3, -30); g.add(base);
        var ring = new THREE.Mesh(new THREE.CylinderGeometry(2.2, 2.6, 1.2, 12), trim); ring.position.y = 0.6; base.add(ring);
        var head = new THREE.Group(); head.position.y = 2; base.add(head);
        head.add(new THREE.Mesh(new THREE.BoxGeometry(3.4, 2.2, 3.6), hull2));
        var gun = new THREE.Group(); gun.position.set(0, 0.2, -1.6); head.add(gun);
        var spin = new THREE.Group(); spin.position.z = -2.6; gun.add(spin);
        for (var b = 0; b < 6; b++) {
          var ba = b / 6 * Math.PI * 2, bar = new THREE.Mesh(new THREE.CylinderGeometry(0.16, 0.16, 5, 6), trim);
          bar.rotation.x = Math.PI / 2; bar.position.set(Math.cos(ba) * 0.55, Math.sin(ba) * 0.55, 0); spin.add(bar);
        }
        var hub = new THREE.Mesh(new THREE.CylinderGeometry(0.9, 0.9, 0.8, 10), hull2); hub.rotation.x = Math.PI / 2; hub.position.z = 1.6; spin.add(hub);
        var tip = new THREE.Mesh(new THREE.SphereGeometry(0.5, 8, 6), M(0x221a04, 0xffd84a, 0)); tip.position.set(0, 0, -5.4); gun.add(tip);
        gatlings.push({ head: head, gun: gun, spin: spin, tip: tip, cd: 3 + i * 1.6, burst: 0, shot: 0, spinV: 0, order: i });
      });
      // Rocket pods on the spine: 3 x 3 tubes each
      [-1, 1].forEach(function(s) {
        var pod = box(6, 4.4, 6, s * 9, 10.2, 12, hull2);
        var face = new THREE.Group(); face.position.set(s * 9, 10.2, 8.9); g.add(face);
        for (var tx = -1; tx <= 1; tx++) for (var ty = -1; ty <= 1; ty++) {
          var tube = new THREE.Mesh(new THREE.CircleGeometry(0.62, 10), M(0x050506)); tube.position.set(tx * 1.6, ty * 1.25, 0); tube.rotation.y = Math.PI; face.add(tube);
        }
        var lamp = new THREE.Mesh(new THREE.BoxGeometry(5.6, 0.3, 0.2), M(0x220a04, 0xff8a3a, 0.4)); lamp.position.set(0, 2.2, -0.1); face.add(lamp);
        pods.push({ face: face, lamp: lamp });
      });
    }

    // Cannon turrets: base yaws, barrels pitch. 'up' says which way the deck faces.
    var turrets = [];
    [[-9, 8, -40, 1], [9, 8, -40, 1], [-9, 8, 0, 1], [9, 8, 0, 1], [0, 8, 16, 1],
     [-19, -7, -6, -1], [19, -7, -6, -1], [0, -8, 30, -1]].forEach(function(p, i) {
      var base = new THREE.Group(); base.position.set(p[0], p[1], p[2]);
      if (p[3] < 0) base.rotation.x = Math.PI;               // underside turrets hang upside down
      g.add(base);
      var ring = new THREE.Mesh(new THREE.CylinderGeometry(2.6, 3, 1.4, 14), trim); ring.position.y = 0.7; base.add(ring);
      var head = new THREE.Group(); head.position.y = 2.2; base.add(head);
      head.add(new THREE.Mesh(new THREE.BoxGeometry(4.2, 2.4, 4.6), hull2));
      var gun = new THREE.Group(); gun.position.set(0, 0.3, -1.5); head.add(gun);
      [-0.9, 0.9].forEach(function(bx) {
        var bar = new THREE.Mesh(new THREE.CylinderGeometry(0.35, 0.45, 6, 8), trim); bar.rotation.x = Math.PI / 2; bar.position.set(bx, 0, -3); gun.add(bar);
      });
      var tip = new THREE.Mesh(new THREE.SphereGeometry(0.55, 8, 6), M(0x220806, 0xff3a1a, 0)); tip.position.set(0, 0, -6.2); gun.add(tip);
      turrets.push({ head: head, gun: gun, tip: tip, up: p[3], cd: 1.5 + i * 0.35, order: i });
    });

    // Bow beam emitters
    var emitters = [-1, 1].map(function(s) {
      var arm = new THREE.Mesh(new THREE.BoxGeometry(4, 4, 22), hull2); arm.position.set(s * 11, -1, -62); g.add(arm);
      var lens = new THREE.Mesh(new THREE.SphereGeometry(2.2, 16, 10), M(0x200606, 0xff2a1a, 0.4)); lens.position.set(s * 11, -1, -73.5); g.add(lens);
      // Charge line (thin) + beam (core + glow), hidden until used
      var aim = new THREE.Mesh(new THREE.CylinderGeometry(0.12, 0.12, 1, 6), new THREE.MeshBasicMaterial({ color: 0xff3a2a, transparent: true, opacity: 0.6, depthWrite: false }));
      var core = new THREE.Mesh(new THREE.CylinderGeometry(1.1, 1.1, 1, 10), new THREE.MeshBasicMaterial({ color: 0xffeeee }));
      var glow = new THREE.Mesh(new THREE.CylinderGeometry(big ? 10 : AEGIS.beamR, big ? 10 : AEGIS.beamR, 1, 14), new THREE.MeshBasicMaterial({ color: 0xff3020, transparent: true, opacity: 0.45, blending: THREE.AdditiveBlending, depthWrite: false }));
      [aim, core, glow].forEach(function(m) { m.visible = false; m.frustumCulled = false; scene.add(m); });
      return { lens: lens, aim: aim, core: core, glow: glow, state: 'idle', t: 0, dir: new THREE.Vector3(0, 0, -1) };
    });

    // Hit flash: a faint shell around the hull
    var shield = new THREE.Mesh(new THREE.SphereGeometry(1, 20, 14), new THREE.MeshBasicMaterial({ color: 0xff5533, transparent: true, opacity: 0, depthWrite: false }));
    shield.scale.set(30, 20, 88); g.add(shield);

    g.scale.setScalar(big ? 8 : dread ? 1.5 : AEGIS.scale);   // modelled at 150 m: Aegis 300 m, Dreadnought 225 m, the real one 1.2 km
    g.position.set(0, big ? 60 : 40, big ? -2100 : dread ? -700 : -780);
    var hp = Math.round(BOSS_HP * (dread ? 0.5 : 1) * _shipFit().hp);
    g.userData = {
      hp: hp, maxHp: hp, isBoss: true, phase: 1, shield: shield, hitBoxes: hit,
      turrets: turrets, emitters: emitters, beamCd: 6, shellCd: 5, fwd: new THREE.Vector3(0, 0, 1), saidPhase: 1,
      dread: dread, big: big, voice: dread ? 'SYNDICATE DREADNOUGHT' : 'THE AEGIS',
      range: big ? 2600 : 900, keep: big ? 1500 : AEGIS.keep, beamLen: big ? 2800 : AEGIS.beamLen, beamR: big ? 10 : AEGIS.beamR,
      tSpd: big ? 150 : AEGIS.turretSpd, tLife: big ? 16 : 5, weakRing: weakRing, weakGlow: weakGlow, weakBox: weakBox,
      gatlings: gatlings, pods: pods, rocketCd: 7, salvo: 0, salvoT: 0, podI: 0
    };
    if (big) _armourHp(g);
    g.lookAt(camera.position.x, g.position.y, camera.position.z);   // nose (-z) toward the player
    g.rotateY(Math.PI);
    scene.add(g);
    enemies.push(g);
    bossRef = g;
    bossHpWrap.style.display = 'block';
    bossHpTxt.textContent = dread ? 'SYNDICATE DREADNOUGHT' : BOSS_NAME;
    _bossTrail = 100;
    if (dread) _acx.radio('SYNDICATE DREADNOUGHT', 'Imperial fighter. Power down your weapons and you might live to regret it.', true);
    else _acx.radio('THE AEGIS', 'You came all this way, Arden. Look at me. Look how small you are.', true);
  }

  // The real Aegis only takes full damage at its exhaust vent. Every hit that
  // finds the hull goes through _bossHit, which records which box it struck;
  // damage from anything else (beams, zaps, splash) counts if you're aiming at it.
  var _awO = new THREE.Vector3(), _awD = new THREE.Vector3();
  function _aimingAtWeak(boss) {
    var W = boss.userData.weakBox; if (!W) return false;
    boss.worldToLocal(_awO.copy(camera.position));
    _awD.set(0, 0, -1).applyQuaternion(camera.quaternion).add(camera.position); boss.worldToLocal(_awD); _awD.sub(_awO).normalize();
    var t0 = -Infinity, t1 = Infinity;
    for (var a = 0; a < 3; a++) {
      var o = a === 0 ? _awO.x : a === 1 ? _awO.y : _awO.z, d = a === 0 ? _awD.x : a === 1 ? _awD.y : _awD.z;
      var lo = W.c[a] - W.h[a] - 2, hi = W.c[a] + W.h[a] + 2;
      if (Math.abs(d) < 1e-6) { if (o < lo || o > hi) return false; continue; }
      var ta = (lo - o) / d, tb = (hi - o) / d;
      if (ta > tb) { var tt = ta; ta = tb; tb = tt; }
      t0 = Math.max(t0, ta); t1 = Math.min(t1, tb);
      if (t0 > t1) return false;
    }
    return t1 > 0;
  }
  function _armourHp(boss) {
    var ud = boss.userData, cur = ud.hp, pingT = 0;
    delete ud.hp;
    Object.defineProperty(ud, 'hp', { enumerable: true, configurable: true,
      get: function() { return cur; },
      set: function(v) {
        if (v < cur && cur > 0) {
          var recent = ud._weakT && performance.now() - ud._weakT < 80;
          var weak = recent ? ud._weakHit : _aimingAtWeak(boss);
          ud._weakT = 0;
          if (!weak) {
            v = cur - (cur - v) * 0.03;
            var now = performance.now();
            if (now - pingT > 4500) { pingT = now; _acx.callout('ARMOURED — HIT THE EXHAUST VENT', 'miss'); }
          } else if (ud.weakRing) ud.weakRing.material.opacity = 1;
        }
        cur = v;
      } });
  }

  // Is a world point inside (or within pad of) the Aegis's hull?
  function _bossHit(boss, pos, pad) {
    var p = boss.worldToLocal(_bTmp3.copy(pos)), B = boss.userData.hitBoxes;
    pad = pad || 0;
    for (var i = 0; i < B.length; i++) {
      var c = B[i].c, h = B[i].h;
      if (Math.abs(p.x - c[0]) < h[0] + pad && Math.abs(p.y - c[1]) < h[1] + pad && Math.abs(p.z - c[2]) < h[2] + pad) {
        if (boss.userData.weakBox) { boss.userData._weakHit = !!B[i].weak; boss.userData._weakT = performance.now(); }
        return true;
      }
    }
    return false;
  }
  // Push a world point out of the hull (player collision)
  function _bossPushOut(boss, pos, pad) {
    var p = boss.worldToLocal(_bTmp3.copy(pos)), B = boss.userData.hitBoxes, moved = false;
    for (var i = 0; i < B.length; i++) {
      var c = B[i].c, h = B[i].h, dx = p.x - c[0], dy = p.y - c[1], dz = p.z - c[2];
      var ox = h[0] + pad - Math.abs(dx), oy = h[1] + pad - Math.abs(dy), oz = h[2] + pad - Math.abs(dz);
      if (ox <= 0 || oy <= 0 || oz <= 0) continue;
      if (ox <= oy && ox <= oz) p.x += dx >= 0 ? ox : -ox; else if (oy <= oz) p.y += dy >= 0 ? oy : -oy; else p.z += dz >= 0 ? oz : -oz;
      moved = true;
    }
    if (moved) pos.copy(boss.localToWorld(p));
    return moved;
  }

  var _bossTrail = 100;
  function updateBoss(boss, dt) {
    var ud = boss.userData, hpPct = Math.max(0, ud.hp / ud.maxHp);
    ud.phase = hpPct > 0.66 ? 1 : hpPct > 0.33 ? 2 : 3;
    if (ud.phase > ud.saidPhase) {
      ud.saidPhase = ud.phase;
      if (ud.dread) _acx.radio('SYNDICATE DREADNOUGHT', ud.phase === 2 ? 'Lower batteries, open fire! Bring that fighter down!' : 'All guns! I don\'t care what it costs!', true);
      else _acx.radio('THE AEGIS', ud.phase === 2 ? 'Hull integrity failing. Waking the lower batteries.' : 'Every gun. Every beam. Silence will fire, Arden.', true);
      _acx.callout(ud.phase === 2 ? 'BATTERIES ONLINE' : 'ALL WEAPONS FREE', 'kill');
    }
    var toP = _bTmp.subVectors(camera.position, boss.position), dist = toP.length();

    // ── Movement: a slow capital ship. It turns toward you and creeps forward;
    //    it never runs, so you can always close in to hit it ──
    var desired = _bTmp2.copy(toP).normalize();
    if (ud.big) { desired.y = 0; if (desired.lengthSq() < 1e-6) desired.set(0, 0, 1); desired.normalize(); }   // a town-sized ship turns flat: its top deck stays up
    if (boss.position.length() > ARENA_R * 0.6) desired.addScaledVector(_bTmp3.copy(boss.position).normalize(), -1.5).normalize();
    // nose is local -z
    _bM.lookAt(_bTmp3.set(0, 0, 0), desired, _yUp);          // matrix -z axis = desired = the nose
    _bQ.setFromRotationMatrix(_bM);
    boss.quaternion.rotateTowards(_bQ, AEGIS.turn * dt);
    var fwd = ud.fwd.set(0, 0, -1).applyQuaternion(boss.quaternion);
    var spd = dist > ud.keep ? AEGIS.speed : AEGIS.speed * 0.3;
    if (ud.weakRing) {                                    // the weak point pulses so you can find it
      var wp = 0.55 + 0.35 * Math.sin(performance.now() * 0.006);
      ud.weakRing.material.opacity = Math.max(wp, ud.weakRing.material.opacity - dt * 3);
      ud.weakRing.rotation.z += dt * 0.6;
      ud.weakGlow.material.emissiveIntensity = 2.2 + 1.4 * wp;
    }
    boss.position.addScaledVector(fwd, spd * dt);

    // ── Turrets: track with lead, fire when the deck can see you ──
    var live = ud.phase === 1 ? 4 : ud.phase === 2 ? 6 : 8, rate = ud.phase === 1 ? 1.9 : ud.phase === 2 ? 1.35 : 0.95;
    var lead = _bTmp2.copy(camera.position).addScaledVector(flight.vel, Math.min(2.5, dist / ud.tSpd) * 0.8);
    for (var i = 0; i < ud.turrets.length; i++) {
      var T = ud.turrets[i];
      // aim the head (yaw) and gun (pitch) at the lead point, in the turret's own frame
      var lp = T.head.parent.worldToLocal(_bTmp3.copy(lead));
      var yaw = Math.atan2(-lp.x, -lp.z);
      T.head.rotation.y += Math.max(-1.2 * dt, Math.min(1.2 * dt, ((yaw - T.head.rotation.y + Math.PI * 3) % (Math.PI * 2)) - Math.PI));
      var lp2 = T.head.worldToLocal(_bTmp3.copy(lead));
      T.gun.rotation.x = Math.max(-0.15, Math.min(1.2, Math.atan2(lp2.y, Math.hypot(lp2.x, lp2.z))));
      T.tip.material.emissiveIntensity = Math.max(0, T.tip.material.emissiveIntensity - dt * 3);
      if (T.order >= live) continue;
      T.cd -= dt;
      if (T.cd > 0 || dist > ud.range) continue;
      var tipW = T.tip.getWorldPosition(_bTmp3);
      var up = _bTmp2.set(0, T.up, 0).applyQuaternion(boss.quaternion);
      var toward = new THREE.Vector3().subVectors(lead, tipW).normalize();
      if (toward.dot(up) < -0.05) { T.cd = 0.4; continue; }   // the hull is in the way
      T.cd = rate * (0.8 + Math.random() * 0.5);
      toward.x += (Math.random() - 0.5) * 0.03; toward.y += (Math.random() - 0.5) * 0.03; toward.normalize();
      var m = new THREE.Mesh(_bossBarrageGeo, _bossBarrageMat);
      m.position.copy(tipW); m.quaternion.setFromUnitVectors(_yUp, toward); scene.add(m);
      if (ud.big) m.scale.setScalar(3);
      eBullets.push({ mesh: m, dir: toward, life: ud.tLife, spd: ud.tSpd, dmg: AEGIS.turretDmg * BOSS_DMG_MULT * _shipFit().dmg });
      T.tip.material.emissiveIntensity = 3;
      lead = _bTmp2.copy(camera.position).addScaledVector(flight.vel, Math.min(2.5, dist / ud.tSpd) * 0.8);
    }

    if (ud.big) _aegisGuns(boss, ud, dist, dt);

    // ── Spinal gun: a heavy shell now and then ──
    if ((ud.shellCd -= dt) <= 0) { ud.shellCd = ud.phase === 3 ? 3.5 : 5.5; fireBossHeavyShell(boss); }

    // ── Bow beams: charge (glow + aim line), then sweep toward you ──
    ud.beamCd -= dt;
    if (ud.beamCd <= 0) {
      ud.beamCd = ud.phase === 1 ? 9 : ud.phase === 2 ? 7 : 5;
      var which = ud.phase === 3 ? [0, 1] : [Math.random() < 0.5 ? 0 : 1];
      which.forEach(function(k) {
        var em = ud.emitters[k];
        if (em.state !== 'idle') return;
        em.state = 'charge'; em.t = 0;
        em.dir.subVectors(camera.position, em.lens.getWorldPosition(_bTmp3)).normalize();
      });
      _acx.callout('BEAM CHARGING', 'kill');
    }
    ud.emitters.forEach(function(em) { _bossBeam(boss, em, dt); });

    // ── Chunky health bar with a damage trail ──
    var pct = hpPct * 100;
    _bossTrail = Math.max(pct, _bossTrail - dt * 18);
    bossHpFill.style.width = pct + '%';
    bossHpTrail.style.width = _bossTrail + '%';
    bossHpPct.textContent = (ud.big ? 'EXHAUST VENT ' : 'HULL ') + Math.ceil(pct) + '%  ·  PHASE ' + ud.phase + ' / 3';
  }

  // The real Aegis's extra guns: gatling turrets hose you in bursts, rocket pods
  // fire salvos that home in for a few seconds and then fly straight (break
  // hard and they overshoot)
  var _aegisRocketGeo = new THREE.CylinderGeometry(0.55, 0.55, 4.6, 6);
  function _aegisGuns(boss, ud, dist, dt) {
    var fit = _shipFit().dmg, up = _bTmp2.set(0, 1, 0).applyQuaternion(boss.quaternion).clone();
    var liveG = ud.phase === 1 ? 1 : 2, gapG = ud.phase === 1 ? 4.6 : ud.phase === 2 ? 3.6 : 2.6, gSpd = 300;
    ud.gatlings.forEach(function(G) {
      var lead = _bTmp3.copy(camera.position).addScaledVector(flight.vel, Math.min(3, dist / gSpd));
      var lp = G.head.parent.worldToLocal(lead.clone());
      var yaw = Math.atan2(-lp.x, -lp.z);
      G.head.rotation.y += Math.max(-1.6 * dt, Math.min(1.6 * dt, ((yaw - G.head.rotation.y + Math.PI * 3) % (Math.PI * 2)) - Math.PI));
      var lp2 = G.head.worldToLocal(lead.clone());
      G.gun.rotation.x = Math.max(-0.2, Math.min(1.3, Math.atan2(lp2.y, Math.hypot(lp2.x, lp2.z))));
      G.spinV = G.burst > 0 ? Math.min(40, G.spinV + dt * 60) : Math.max(0, G.spinV - dt * 12);
      G.spin.rotation.z += G.spinV * dt;
      G.tip.material.emissiveIntensity = Math.max(0, G.tip.material.emissiveIntensity - dt * 8);
      if (G.order >= liveG || dist > ud.range) { G.burst = 0; return; }
      if (G.burst <= 0) {
        if ((G.cd -= dt) > 0) return;
        G.burst = ud.phase === 3 ? 2.8 : 2.2; G.cd = gapG; G.shot = 0.35;    // spin-up before the first round
        if (G.order === 0) _acx.callout('GATLING', 'miss');
      }
      G.burst -= dt;
      if ((G.shot -= dt) > 0) return;
      G.shot = 1 / 14;
      var tipW = G.tip.getWorldPosition(new THREE.Vector3());
      var dir = new THREE.Vector3().subVectors(lead, tipW).normalize();
      if (dir.dot(up) < -0.05) return;                         // the hull is in the way
      dir.x += (Math.random() - 0.5) * 0.035; dir.y += (Math.random() - 0.5) * 0.035; dir.z += (Math.random() - 0.5) * 0.035; dir.normalize();
      var m = new THREE.Mesh(ebGeo, _getEMat(0xffd84a));
      m.position.copy(tipW); m.quaternion.setFromUnitVectors(_yUp, dir); m.scale.set(3, 9, 3); scene.add(m);
      eBullets.push({ mesh: m, dir: dir, life: 9, spd: gSpd, dmg: AEGIS.turretDmg * 0.16 * BOSS_DMG_MULT * fit });
      G.tip.material.emissiveIntensity = 4;
    });
    // Rockets
    ud.pods.forEach(function(P) { P.lamp.material.emissiveIntensity = Math.max(0.4, P.lamp.material.emissiveIntensity - dt * 3); });
    if (ud.salvo > 0) {
      if ((ud.salvoT -= dt) <= 0) {
        ud.salvoT = 0.16; ud.salvo--;
        var P = ud.pods[ud.podI++ % ud.pods.length];
        var src = P.face.localToWorld(new THREE.Vector3((Math.random() - 0.5) * 3, (Math.random() - 0.5) * 2.4, -1));
        var dir = new THREE.Vector3().subVectors(camera.position, src).normalize().addScaledVector(up, 0.6).normalize();
        var m = new THREE.Mesh(_aegisRocketGeo, _getEMat(0xff8a3a));
        m.position.copy(src); m.quaternion.setFromUnitVectors(_yUp, dir); m.scale.setScalar(3); scene.add(m);
        eBullets.push({ mesh: m, dir: dir, life: 26, spd: 85, homing: 0.03, homeT: 3.6, rocket: true, dmg: AEGIS.turretDmg * 1.1 * BOSS_DMG_MULT * fit });
        P.lamp.material.emissiveIntensity = 3;
        _flashAt(0xff8a3a, 4, 40, src, 120);
      }
    } else if (dist < ud.range && (ud.rocketCd -= dt) <= 0) {
      ud.rocketCd = ud.phase === 1 ? 8 : ud.phase === 2 ? 6.2 : 4.6;
      ud.salvo = ud.phase === 3 ? 8 : 6; ud.salvoT = 0;
      _acx.callout('ROCKETS INBOUND — BREAK!', 'kill');
    }
  }

  // One emitter's charge / fire cycle
  function _bossBeam(boss, em, dt) {
    var src = em.lens.getWorldPosition(_bTmp3);
    em.lens.material.emissiveIntensity = em.state === 'charge' ? 0.4 + em.t * 2 : em.state === 'fire' ? 3.2 : Math.max(0.4, em.lens.material.emissiveIntensity - dt * 2);
    if (em.state === 'idle') return;
    em.t += dt;
    function place(mesh, len) {
      mesh.position.copy(src).addScaledVector(em.dir, len / 2);
      mesh.quaternion.setFromUnitVectors(_yUp, em.dir);
      mesh.scale.set(1, len, 1);
    }
    if (em.state === 'charge') {
      em.aim.visible = true; em.aim.material.opacity = 0.25 + 0.5 * Math.abs(Math.sin(em.t * 18));
      place(em.aim, boss.userData.beamLen);
      if (em.t >= 1.6) { em.state = 'fire'; em.t = 0; em.aim.visible = false; em.core.visible = em.glow.visible = true; _sfxExplosion(true); }
      return;
    }
    // Fire: sweep toward the player at a limited rate (outrun it sideways)
    var want = _bTmp2.subVectors(camera.position, src).normalize();
    var ang = em.dir.angleTo(want);
    if (ang > 1e-4) {
      var axis = new THREE.Vector3().crossVectors(em.dir, want).normalize();
      em.dir.applyAxisAngle(axis, Math.min(ang, AEGIS.beamSweep * dt));
    }
    place(em.core, boss.userData.beamLen); place(em.glow, boss.userData.beamLen);
    em.glow.material.opacity = 0.35 + Math.random() * 0.2;
    // Damage if you're inside the beam
    var rel = _bTmp2.subVectors(camera.position, src), along = rel.dot(em.dir);
    if (along > 0 && along < boss.userData.beamLen && !playerRespawning) {
      var off = Math.sqrt(Math.max(0, rel.lengthSq() - along * along));
      if (off < boss.userData.beamR + 2.2) {
        hp -= _takeDmg(AEGIS.beamDps * BOSS_DMG_MULT * _shipFit().dmg * dt);
        showDamage();
        if (hp <= 0) { hp = 0; refreshHUD(); triggerGameOver(); }
      }
    }
    if (em.t >= 2.4) { em.state = 'idle'; em.t = 0; em.core.visible = em.glow.visible = false; }
  }

  // Remove the beam meshes (they live in the scene, not the boss group)
  function _clearBossBeams(boss) {
    if (!boss || !boss.userData.emitters) return;
    boss.userData.emitters.forEach(function(em) { [em.aim, em.core, em.glow].forEach(function(m) { scene.remove(m); m.geometry.dispose(); m.material.dispose(); }); });
  }

  function mesh(geo, mat) {
    return new THREE.Mesh(geo, mat);
  }

  function randPos(minR, maxR) {
    var th = Math.random() * Math.PI * 2;
    var ph = Math.acos(2 * Math.random() - 1);
    var r  = minR + Math.random() * (maxR - minR);
    return new THREE.Vector3(r * Math.sin(ph) * Math.cos(th), r * Math.sin(ph) * Math.sin(th) * 0.5, r * Math.cos(ph));
  }
  function randVec() {
    return new THREE.Vector3(Math.random()-0.5, (Math.random()-0.5)*0.5, Math.random()-0.5).normalize();
  }

  // ── Kill helper ────────────────────────────────────────────────────────────
  function killEnemy(idx) {
    var e = enemies[idx];
    if (!e) return;
    if (e.userData.isRemote) return;      // players die on their own client; the server tells us who got the kill
    // The Aegis doesn't just explode: it goes down and waits for the finisher
    if (e.userData.isBoss && gameMode === 'campaign') { if (e.userData.dread) _l200.dreadDown(e); else _finisher.prompt(e); return; }
    var wasBoss = !!e.userData.isBoss;

    // Clear missile lock if this was the tracked target
    if (lockTarget === e) {
      lockTarget = null; lockTimer = 0; lockAcquired = false;
    }

    _acx.onKill(e, wasBoss);
    _sfxExplosion(wasBoss);
    explode(e.position, wasBoss ? 0xff8800 : 0xff5500, wasBoss ? 100 : 48);
    disposeGroup(e);
    scene.remove(e);
    enemies.splice(idx, 1);

    if (wasBoss) {
      bossRef = null;
      bossHpWrap.style.display = 'none';
      // Chain explosions
      for (var i = 0; i < 10; i++) {
        (function(delay) {
          setTimeout(function() {
            explode(new THREE.Vector3((Math.random()-0.5)*40, (Math.random()-0.5)*20, (Math.random()-0.5)*40), 0xff6600, 45);
          }, delay);
        })(i * 280);
      }
      score += 50000;
      chips += 5000;
      kills++;
      saveProgress();
      setTimeout(triggerVictory, 3000);
      return;
    }

    score += 100 * wave;
    kills++;
    showKillFlash();
    if (gameMode === 'team') {
      teamPlayerKills++;
      _respawnQueue.push({ timer: 15, type: 'enemy' });
      updateTeamMatchHUD();
    } else if (gameMode === 'training') {
      _trainingOnKill();
    } else if (gameMode === 'challenge') {
      _challengeOnKill();
      chips += CHIPS_PER_KILL; levelChipsEarned += CHIPS_PER_KILL; saveProgress();
    } else if (gameMode !== 'trial' && gameMode !== 'tutorial') {
      chips += CHIPS_PER_KILL;
      levelChipsEarned += CHIPS_PER_KILL;
      saveProgress();
    }
  }

  function flashShield(e) {
    if (!e || !e.userData || !e.userData.shield) return;
    e.userData.shield.material.opacity = e.userData.isBoss ? 0.18 : 0.4;
    var ud = e.userData;
    setTimeout(function() { if (ud.shield) ud.shield.material.opacity = 0; }, 110);
  }

  // ── Player bullets ─────────────────────────────────────────────────────────
  var ebGeo = new THREE.CylinderGeometry(0.012, 0.055, 0.85, 8);

  // Per-style geometry cache (created once, reused every shot)
  var _geoCache = {
    dart:      new THREE.CylinderGeometry(0.016, 0.095, 0.88, 8),   // broad base → sharp tip
    cannon:    new THREE.CylinderGeometry(0.010, 0.058, 0.92, 8),   // tapered energy bolt
    hyper:     new THREE.CylinderGeometry(0.007, 0.038, 2.05, 8),   // sleek needle bolt
    precision: new THREE.CylinderGeometry(0.006, 0.026, 2.40, 8),   // sniper round
    pierce:    new THREE.CylinderGeometry(0.004, 0.018, 3.60, 8),   // long penetrator
    railHvy:   new THREE.CylinderGeometry(0.055, 0.130, 9.50, 8),   // heavy rail slug
    railTwin:  new THREE.CylinderGeometry(0.040, 0.095, 7.20, 8),   // twin rail bolt
    ion:       new THREE.CylinderGeometry(0.036, 0.092, 6.40, 10),  // fat ion beam
    gatling:   new THREE.CylinderGeometry(0.006, 0.030, 0.60, 6),   // compact tracer
  };
  var _matCache = {};
  var _plasmaGeos = {}, _plasmaMats = {};

  function _getMat(col) {
    if (!_matCache[col]) _matCache[col] = new THREE.MeshBasicMaterial(
      { color: col, blending: THREE.AdditiveBlending, depthWrite: false });
    _matCache[col].userData.cached = true;
    return _matCache[col];
  }
  // Planet battlefields turn bloom down so daylight terrain doesn't glare, which
  // left the thin additive tracers invisible against the ground. On a planet,
  // bolts switch to a solid, full-brightness copy of their material and fatten up.
  var _PL_FAT = 2.6;
  function _plTracer(b) {
    if (b._pl || !_planet) return;
    b._pl = true;
    var m = b.mesh;
    if (!m || !m.isMesh || !m.material) return;
    var src = m.material;
    if (!src.userData.cached) return;          // per-shot materials animate themselves: leave them
    if (!src.userData.pl) {
      src.userData.pl = new THREE.MeshBasicMaterial({ color: src.color, toneMapped: false, fog: false,
        transparent: src.transparent, opacity: src.opacity, depthWrite: false });
      src.userData.pl.userData.cached = true;
    }
    m.material = src.userData.pl;
    if (m.geometry && m.geometry.type === 'CylinderGeometry') { m.scale.x *= _PL_FAT; m.scale.z *= _PL_FAT; }
  }
  function _getPlasmaMat(col) {
    if (!_plasmaMats[col]) _plasmaMats[col] = new THREE.MeshBasicMaterial(
      { color: col, blending: THREE.AdditiveBlending, depthWrite: false,
        transparent: true, opacity: 0.90 });
    _plasmaMats[col].userData.cached = true;
    return _plasmaMats[col];
  }
  function _getPlasmaGeo(r) {
    var k = r.toFixed(2);
    if (!_plasmaGeos[k]) _plasmaGeos[k] = new THREE.SphereGeometry(r, 16, 12);
    return _plasmaGeos[k];
  }
  // ── Weird-weapon projectile traits ─────────────────────────────────────────
  // bounce: ricochets to the next enemy; knock: shoves the target (negative pulls
  // it toward you); grow: swells and hits harder the longer it flies; wobble +
  // seek: drunk homing; split: splits in three (recursively); accel: rocket
  // boost; rainbow: random colour per shot; rear: also fires backwards.
  var _RAINBOW = [0xff3355, 0xff9a22, 0xffee33, 0x44ff66, 0x33ccff, 0x8855ff, 0xff55dd];
  function _wxProps(o) {
    var w = wep;
    if (w.bounce) o.bounce = w.bounce;
    if (w.knock)  o.knock  = w.knock;
    if (w.grow)   { o.grow = w.grow; o.baseDmg = o.dmg; o.age = 0; o.life = Math.max(o.life, 10); }   // slow orb: lives long enough to arrive
    if (w.wobble) { o.wobble = w.wobble; o.wPh = Math.random() * 6; }
    if (w.seek)   o.seek = w.seek;
    if (w.split)  { o.split = w.split; o.splitT = 0.3; }
    if (w.accel)  o.accel = w.accel;
    o.wx = !!(w.bounce || w.knock || w.grow || w.wobble || w.seek || w.split || w.accel);
    return o;
  }
  var _wxV = new THREE.Vector3(), _wxV2 = new THREE.Vector3();
  function _wxBullet(b, i, dt) {
    if (b.bounceT > 0) b.bounceT -= dt;
    if (b.accel) b.spd = Math.min(b.spd * Math.pow(b.accel, dt), 110);
    if (b.seek) {
      var best = null, bd = 120;
      for (var k = 0; k < enemies.length; k++) {
        var d = enemies[k].position.distanceTo(b.mesh.position);
        if (d < bd) { bd = d; best = enemies[k]; }
      }
      if (best) { _wxV.subVectors(best.position, b.mesh.position).normalize(); b.dir.lerp(_wxV, Math.min(1, b.seek * dt)).normalize(); }
    }
    if (b.wobble) {
      b.wPh += dt * 9;
      if (!b.wSide) { b.wSide = new THREE.Vector3(Math.random() - 0.5, Math.random() - 0.5, Math.random() - 0.5).cross(b.dir).normalize(); }
      b.mesh.position.addScaledVector(b.wSide, Math.cos(b.wPh) * b.wobble * dt);
      _wxV2.crossVectors(b.dir, b.wSide);
      b.mesh.position.addScaledVector(_wxV2, Math.sin(b.wPh * 1.3) * b.wobble * 0.6 * dt);
    }
    if (b.seek || b.wobble || b.accel) b.mesh.quaternion.setFromUnitVectors(_yUp, b.dir);
    if (b.grow) {
      b.age += dt;
      var g = Math.min(1 + b.age * b.grow, 5);
      b.mesh.scale.setScalar(g); b.hitR = 2.4 * g;
      b.dmg = b.baseDmg * Math.min(1 + b.age * b.grow * 0.8, 4.5);
    }
    if (b.split > 0 && (b.splitT -= dt) <= 0) {
      if (!b.wSide) b.wSide = new THREE.Vector3(Math.random() - 0.5, Math.random() - 0.5, Math.random() - 0.5).cross(b.dir).normalize();
      for (var s = -1; s <= 1; s++) {
        var d2 = b.dir.clone().applyAxisAngle(b.wSide, s * 0.2).applyAxisAngle(b.dir, Math.random() * 3);
        if (s === 0) d2.copy(b.dir);
        var m = new THREE.Mesh(b.mesh.geometry, b.mesh.material);
        m.position.copy(b.mesh.position); m.quaternion.setFromUnitVectors(_yUp, d2); m.scale.copy(b.mesh.scale);
        scene.add(m);
        pBullets.push({ mesh: m, dir: d2, life: b.life + 0.2, spd: b.spd, dmg: b.dmg * 0.55, pierce: false, pierced: 0, area: b.area,
          col: b.col, crit: b.crit, stun: b.stun, critMult: b.critMult, homing: false, target: null, slow: b.slow, burn: b.burn, chain: b.chain,
          isPlasma: b.isPlasma, isShard: true, trailTimer: 0, split: b.split - 1, splitT: 0.25, wx: b.split > 1, wSide: null });
      }
      _flashAt(b.col, 2, 20, b.mesh.position, 60);
      b.life = -1;
    }
  }
  // On hit: knockback / pull. Returns true if the bullet ricocheted instead of dying.
  function _wxHit(b, e) {
    var ud = e.userData;
    if (b.knock && !ud.isBoss && !ud.isRemote) {
      if (b.knock > 0) e.position.addScaledVector(b.dir, b.knock);
      else {
        _wxV.subVectors(camera.position, e.position);
        var L = _wxV.length();
        e.position.addScaledVector(_wxV.normalize(), Math.min(-b.knock, Math.max(0, L - 25)));
      }
      if (ud.ai) { ud.ai.stateT = 0; }
    }
    if (b.bounce > 0) {
      var best = null, bd = 80;
      for (var k = 0; k < enemies.length; k++) {
        if (enemies[k] === e) continue;
        var d = enemies[k].position.distanceTo(e.position);
        if (d < bd) { bd = d; best = enemies[k]; }
      }
      if (best) {
        b.bounce--; b.lastBounce = e; b.bounceT = 0.3; b.dmg *= 0.6;   // each ricochet hits softer
        b.dir.subVectors(best.position, b.mesh.position).normalize();
        b.mesh.quaternion.setFromUnitVectors(_yUp, b.dir);
        b.life = Math.max(b.life, 1.5);
        _flashAt(b.col, 2, 18, b.mesh.position, 50);
        return true;
      }
    }
    return false;
  }
  // Hitscan "zap" weapons (Disco Laser, Plasma Chainsaw): instant hit on the
  // enemy nearest the aim line inside the weapon's cone and range
  function _fireZap() {
    var o = camera.position, cosC = Math.cos((wep.cone || 5) * Math.PI / 180), best = null, bestC = cosC;
    for (var k = 0; k < enemies.length; k++) {
      _wxV.subVectors(enemies[k].position, o);
      var L = _wxV.length();
      if (L > wep.range || L < 0.1) continue;
      var c = _wxV.dot(_fwd) / L;
      if (c > bestC) { bestC = c; best = enemies[k]; }
    }
    var col = wep.rainbow ? _RAINBOW[Math.floor(Math.random() * _RAINBOW.length)] : wep.col;
    var start = o.clone().addScaledVector(_fwd, 1.5);
    var end = best ? best.position.clone() : o.clone().addScaledVector(_fwd, wep.range);
    if (wep.jagged) _arcBolt(start, end, col);
    else {
      var mat = new THREE.LineBasicMaterial({ color: col, transparent: true, opacity: 1, blending: THREE.AdditiveBlending, depthWrite: false });
      _fx(new THREE.Line(new THREE.BufferGeometry().setFromPoints([start, end]), mat), mat, 0.09, false, 1);
    }
    _muzzleFlash(col, 3, 12, 40);
    if (!best) return;
    var dmg = wep.dmg * _dmgScale();
    if (_chActive && _chMods.playerDmgMult) dmg *= _chMods.playerDmgMult;
    if (wep.crit && Math.random() * 100 < wep.crit) dmg *= (wep.critMult || 2);
    best.userData.hp -= dmg; flashShield(best);
    if (gameMode === 'training') _trainingOnShotHit();
    if (Math.random() < 0.3) explode(best.position, col, 6);
    if (best.userData.hp <= 0) _pendingKills.push(best);
  }

  var _rearShot = false;
  function _spawnBolt(geo, col, startPos, dir, spd, dmg, life, pierce, area, isPlasma) {
    if (wep.rainbow) col = _RAINBOW[Math.floor(Math.random() * _RAINBOW.length)];
    var actualDmg = (_chActive && _chMods.playerDmgMult && _chMods.playerDmgMult !== 1)
      ? Math.max(1, Math.floor(dmg * _chMods.playerDmgMult)) : dmg;
    var m = new THREE.Mesh(geo, _getMat(col));
    m.quaternion.setFromUnitVectors(_yUp, dir.clone().normalize());
    m.position.copy(startPos);
    m.scale.y = Math.max(1.4, spd / 22); // speed-stretch: fast bullets = long glowing streaks
    scene.add(m);
    pBullets.push({ mesh:m, dir:dir.clone().normalize(), life:life, spd:spd, dmg:actualDmg,
      pierce:pierce, pierced:0, area:area, col:col, crit:wep.crit||0, stun:wep.stun||0,
      critMult:wep.critMult||2, homing:false, target:null,
      slow:wep.slow||0, burn:wep.burn||0, chain:wep.chain||0,
      isPlasma:isPlasma||false, trailTimer:0 });
    _wxProps(pBullets[pBullets.length - 1]);
    if (wep.rear && !_rearShot) {                     // Mirror Shot: the same bolt out of the tail
      _rearShot = true;
      try { _spawnBolt(geo, col, camera.position.clone().addScaledVector(dir, -3), dir.clone().negate(), spd, dmg, life, pierce, area, isPlasma); }
      finally { _rearShot = false; }
    }
  }
  function _spawnPlasma(r, col, startPos, dir, spd, dmg, life, area) {
    // Same challenge damage modifier as _spawnBolt -- plasma used to ignore it
    var actualDmg = (_chActive && _chMods.playerDmgMult && _chMods.playerDmgMult !== 1)
      ? Math.max(1, Math.floor(dmg * _chMods.playerDmgMult)) : dmg;
    if (wep.rainbow) col = _RAINBOW[Math.floor(Math.random() * _RAINBOW.length)];
    var m = new THREE.Mesh(_getPlasmaGeo(r), _getPlasmaMat(col));
    m.position.copy(startPos);
    scene.add(m);
    pBullets.push({ mesh:m, dir:dir.clone().normalize(), life:life, spd:spd, dmg:actualDmg,
      pierce:false, pierced:0, area:area, col:col, isPlasma:true, trailTimer:0,
      slow:wep.slow||0, burn:wep.burn||0, chain:wep.chain||0 });
    _wxProps(pBullets[pBullets.length - 1]);
  }

  // ── Multi-hardpoint firing ─────────────────────────────────────────────────
  // The style functions all fire from camera.position using the global `wep`.
  // To fire a specific hardpoint, point `wep` at its weapon and shift the camera
  // to the muzzle for the duration of that one synchronous call.
  var _mountOff = new THREE.Vector3();
  function _withMount(m, fn) {
    if (!m || (!m.x && !m.y)) { fn(); return; }
    _mountOff.set(0,0,0).addScaledVector(_right, m.x).addScaledVector(_upV, m.y);
    camera.position.add(_mountOff);
    try { fn(); } finally { camera.position.sub(_mountOff); }
  }
  function _aimVectors() {
    _fwd.set(0,0,-1).applyQuaternion(camera.quaternion);
    _right.set(1,0,0).applyQuaternion(camera.quaternion);
    _upV.set(0,1,0).applyQuaternion(camera.quaternion);
  }

  // The non-primary slot is always a stateless projectile weapon (one special
  // per ship, and the special is always the primary), so it fires on its own
  // trigger and cooldown into the shared heat pool.
  function _fireSecondaries() {
    if (overheated) return;
    var prev = wep, fired = false;
    for (var i = 0; i < mounts.length; i++) {
      if (i === primaryMount || !_trig[mounts[i].slot]) continue;
      var m = mounts[i];
      if (m.cd > 0) continue;
      if (m.w.style === 'apex-beam') continue;          // continuous: driven from update()
      if (m.w.style === 'missile') continue;            // Swarm launchers fire from the missile button
      if (!fired) { _aimVectors(); fired = true; }
      m.cd = m.w.rate;
      heat = Math.min(100, heat + m.w.heat * 0.45 * _heatGainMult());
      if (gameMode === 'training') _trainingOnShot();
      wep = m.w;
      try { _sfxShootThrottled(m.w.style); _withMount(m, _dispatchStyle); }
      finally { wep = prev; }
      if (heat >= 100) break;
    }
  }
  function _checkOverheat() {
    if (heat < 100 || overheated) return;
    overheated = true;
    _removeBeamMeshes(); _removeApexBeam();
    if (_chActive && _chMods.instantOverheat) _failChallenge('OVERHEATED');
  }

  // ── Master dispatcher — fires the primary hardpoint ─────────────────────
  function fireCannons() {
    if (overheated || fireCd > 0) return;
    fireCd = wep.rate;
    heat   = Math.min(100, heat + wep.heat * 0.45 * _heatGainMult());
    if (gameMode === 'training') _trainingOnShot();
    _sfxShootThrottled(wep.style);
    _aimVectors();
    _withMount(mounts[primaryMount], _dispatchStyle);
  }

  function _dispatchStyle() {
    switch (wep.style) {
      case 'cannon-twin':   _fireCannonTwin();   break;
      case 'zap':           _fireZap();          break;
      case 'cannon-cross':  _fireCannonCross();  break;
      case 'precision':     _firePrecision();    break;
      case 'hyper-twin':    _fireHyperTwin();    break;
      case 'stream-twin':   _fireStreamTwin();   break;
      case 'burst-3':       _fireBurst3();       break;
      case 'burst-4':       _fireBurst4();       break;
      case 'shot-4':        _fireHomingShot();   break;
      case 'flak-50':       _fireFlak50();       break;
      case 'quad-fan':      _fireQuadFan();      break;
      case 'spread-5':      _fireSpread5();      break;
      case 'spread-6':      _fireSpread6();      break;
      case 'spread-8':      _fireSpread8();      break;
      case 'pierce-twin':   _firePierceTwin();   break;
      case 'railgun-heavy': wep.homingHeat ? _fireUltimate() : _fireRailgunHeavy(); break;
      case 'railgun-twin':  _fireRailgunTwin();  break;
      case 'ion-beam':      _fireIonBeam();      break;
      case 'plasma-twin':   _firePlasmaTwin();   break;
      case 'plasma-heavy':  _firePlasmaHeavy();  break;
      case 'plasma-triple': _firePlasmaTriple(); break;
      case 'plasma-mega':   _firePlasmaMega();   break;
      case 'plasma-orb':    _firePlasmaOrb();    break;
      case 'gatling':       _fireGatling();      break;
      case 'revoker':       _fireRevoker();      break;
      case 'venom-burst':   _fireVenomBurst();   break;
      case 'nova-aoe':      _fireNovaAoe();      break;
      default:              _fireCannonTwin();   break;
    }
  }

  // ── Flash lights ──────────────────────────────────────────────────────────
  // Adding or removing a light makes three.js recompile every lit material's
  // shader (a visible hitch). So muzzle flashes, explosions and beams borrow
  // from a fixed set of lights that live in the scene the whole time.
  var _flashPool = [];
  function _initFlashPool() {
    for (var i = 0; i < 3; i++) {
      var l = new THREE.PointLight(0xffffff, 0, 1);
      l.userData = { t: 0, max: 1, peak: 0, held: false };
      scene.add(l); _flashPool.push(l);
    }
  }
  function _flashAt(col, intensity, dist, pos, ms) {
    var best = null;
    for (var i = 0; i < _flashPool.length; i++) {
      var l = _flashPool[i];
      if (l.userData.held) continue;
      if (!best || l.userData.t < best.userData.t) best = l;   // the one closest to fading out
    }
    if (!best) return;
    best.color.setHex(col); best.distance = dist; best.position.copy(pos);
    best.userData.peak = intensity; best.userData.t = best.userData.max = Math.max(0.016, ms / 1000);
    best.intensity = intensity;
  }
  function _tickFlashes(dt) {
    for (var i = 0; i < _flashPool.length; i++) {
      var u = _flashPool[i].userData;
      if (u.held || u.t <= 0) continue;
      u.t -= dt;
      _flashPool[i].intensity = u.t > 0 ? u.peak * (u.t / u.max) : 0;
    }
  }
  // A light kept on for a continuous effect (beams); give it back with _releaseLight
  function _holdLight(col, intensity, dist) {
    for (var i = _flashPool.length - 1; i >= 0; i--) {
      var l = _flashPool[i];
      if (l.userData.held) continue;
      l.userData.held = true; l.userData.t = 0;
      l.color.setHex(col); l.intensity = intensity; l.distance = dist;
      return l;
    }
    return null;
  }
  function _releaseLight(l) { if (l) { l.userData.held = false; l.intensity = 0; } }

  // ── Muzzle flash helpers ──────────────────────────────────────────────────
  var _mfPos = new THREE.Vector3();
  function _muzzleFlash(col, intensity, dist, duration) {
    _flashAt(col, intensity, dist, _mfPos.copy(camera.position).addScaledVector(_fwd, 2), duration);
  }
  function _secondFlash(col, intensity, dist, delay, duration, fwdC, camC, fwdDist) {
    var at = camC.clone().addScaledVector(fwdC, fwdDist);
    setTimeout(function() { _flashAt(col, intensity, dist, at, duration); }, delay);
  }

  // ── ARSENIC: venom burst (3 charges, area damage + DoT) ──────────────────
  function _fireVenomBurst() {
    if (venomCharges <= 0) return;
    venomCharges--;
    if (venomCharges < MAX_VENOM_CHARGES && venomRechargeTimer <= 0) {
      venomRechargeTimer = VENOM_RECHARGE_TIME;
    }
    refreshVenomHUD();

    var RADIUS  = wep.area;  // 22
    var IMM_DMG = wep.dmg;   // 45
    var DOT_DPS = wep.dot || 20;
    var DOT_DUR = 5.0;

    // Expanding toxic sphere VFX
    var sphereMat = new THREE.MeshBasicMaterial({
      color: 0x22ff55, transparent: true, opacity: 0.28,
      blending: THREE.AdditiveBlending, depthWrite: false, side: THREE.DoubleSide
    });
    var sphere = new THREE.Mesh(new THREE.SphereGeometry(RADIUS, 16, 12), sphereMat);
    sphere.position.copy(camera.position);
    sphere.scale.set(0.01, 0.01, 0.01);
    scene.add(sphere);
    _venomBursts.push({ mesh: sphere, mat: sphereMat, age: 0, maxAge: 0.55 });

    _muzzleFlash(0x00ff44, 22, 50, 200);

    // Damage + venom DoT all enemies in radius
    for (var i = enemies.length - 1; i >= 0; i--) {
      var e = enemies[i];
      if (e.position.distanceTo(camera.position) > RADIUS) continue;
      var falloff = 1 - (e.position.distanceTo(camera.position) / RADIUS) * 0.5;
      e.userData.hp -= Math.floor(IMM_DMG * falloff * _dmgScale());
      e.userData.venomTimer = DOT_DUR;
      e.userData.venomDps   = DOT_DPS * _dmgScale();
      flashShield(e);
      if (e.userData.hp <= 0) killEnemy(i);
    }
  }

  // ── NEBULA: nova AOE burst (heat-based, instant area damage + stun) ────────
  function _fireNovaAoe() {
    var RADIUS  = wep.area;
    var IMM_DMG = wep.dmg;

    var sphereMat = new THREE.MeshBasicMaterial({
      color: wep.col, transparent: true, opacity: 0.22,
      blending: THREE.AdditiveBlending, depthWrite: false, side: THREE.DoubleSide
    });
    var sphere = new THREE.Mesh(new THREE.SphereGeometry(RADIUS, 16, 12), sphereMat);
    sphere.position.copy(camera.position);
    sphere.scale.set(0.01, 0.01, 0.01);
    scene.add(sphere);
    _venomBursts.push({ mesh: sphere, mat: sphereMat, age: 0, maxAge: 0.6 });

    _muzzleFlash(wep.col, 30, 70, 280);
    explode(camera.position, wep.col, 40);

    for (var i = enemies.length - 1; i >= 0; i--) {
      var e = enemies[i];
      if (e.position.distanceTo(camera.position) > RADIUS) continue;
      var falloff = 1 - (e.position.distanceTo(camera.position) / RADIUS) * 0.5;
      e.userData.hp -= Math.floor(IMM_DMG * falloff * _dmgScale());
      if (wep.stun && !e.userData.isBoss && Math.random() < wep.stun) { e.userData.stunned = true; e.userData.stunTimer = 2.5; }
      flashShield(e);
      if (e.userData.hp <= 0) killEnemy(i);
    }
  }

  // ── SCOUT FIGHTER: tight twin parallel cyan bolts ─────────────────────────
  function _fireCannonTwin() {
    var p0 = camera.position.clone().addScaledVector(_fwd, 2.0);
    _spawnBolt(_geoCache.cannon, wep.col, p0.clone().addScaledVector(_right, -0.18), _fwd, wep.spd, wep.dmg, BULLET_LIFE, false, 0);
    _spawnBolt(_geoCache.cannon, wep.col, p0.clone().addScaledVector(_right,  0.18), _fwd, wep.spd, wep.dmg, BULLET_LIFE, false, 0);
    _muzzleFlash(wep.col, 5, 14, 55);
  }

  // ── RANGER: wide wing cannons — bolts cross-converge 12 m ahead ──────────
  function _fireCannonCross() {
    var p0 = camera.position.clone().addScaledVector(_fwd, 2.0);
    var dirL = _fwd.clone().addScaledVector(_right,  0.038).normalize();
    var dirR = _fwd.clone().addScaledVector(_right, -0.038).normalize();
    _spawnBolt(_geoCache.cannon, wep.col, p0.clone().addScaledVector(_right, -0.50), dirL, wep.spd, wep.dmg, BULLET_LIFE, false, 0);
    _spawnBolt(_geoCache.cannon, wep.col, p0.clone().addScaledVector(_right,  0.50), dirR, wep.spd, wep.dmg, BULLET_LIFE, false, 0);
    _muzzleFlash(wep.col, 4, 14, 50);
  }

  // ── INTERCEPTOR: single thin precision dart ───────────────────────────────
  function _firePrecision() {
    _spawnBolt(_geoCache.precision, wep.col, camera.position.clone().addScaledVector(_fwd, 2.5), _fwd, wep.spd, wep.dmg, BULLET_LIFE * 1.2, false, 0);
    _muzzleFlash(wep.col, 7, 16, 45);
  }

  // ── HAWK: twin elongated hypervelocity bolts ──────────────────────────────
  function _fireHyperTwin() {
    var p0 = camera.position.clone().addScaledVector(_fwd, 2.0);
    _spawnBolt(_geoCache.hyper, wep.col, p0.clone().addScaledVector(_right, -0.20), _fwd, wep.spd, wep.dmg, BULLET_LIFE, false, 0);
    _spawnBolt(_geoCache.hyper, wep.col, p0.clone().addScaledVector(_right,  0.20), _fwd, wep.spd, wep.dmg, BULLET_LIFE, false, 0);
    _muzzleFlash(wep.col, 8, 18, 45);
  }

  // ── STORM RUNNER: wide-mount converging stream — bolts meet ~10 m ahead ──
  function _fireStreamTwin() {
    var p0 = camera.position.clone().addScaledVector(_fwd, 2.0);
    var dirL = _fwd.clone().addScaledVector(_right,  0.044).normalize();
    var dirR = _fwd.clone().addScaledVector(_right, -0.044).normalize();
    _spawnBolt(_geoCache.cannon, wep.col, p0.clone().addScaledVector(_right, -0.42), dirL, wep.spd, wep.dmg, BULLET_LIFE, false, 0);
    _spawnBolt(_geoCache.cannon, wep.col, p0.clone().addScaledVector(_right,  0.42), dirR, wep.spd, wep.dmg, BULLET_LIFE, false, 0);
    _muzzleFlash(wep.col, 4, 12, 40);
  }

  // ── VIPER: center shot, then left flank, then right flank (50 ms gaps) ───
  function _fireBurst3() {
    var fS = _fwd.clone(), pS = camera.position.clone();
    var dirs = [
      fS.clone(),
      fS.clone().applyAxisAngle(_upV, -0.06).normalize(),
      fS.clone().applyAxisAngle(_upV,  0.06).normalize(),
    ];
    for (var i = 0; i < 3; i++) {
      burstQueue.push({ t: i * 0.050, fwd: fS, pos: pS, col: wep.col,
        spd: wep.spd, dmg: wep.dmg, fixedDir: dirs[i], w: wep });
    }
  }

  // ── BRAWLER: 4 heavy slugs, 90 ms apart, loose spread ────────────────────
  function _fireBurst4() {
    var fS = _fwd.clone(), pS = camera.position.clone();
    for (var i = 0; i < 4; i++) {
      burstQueue.push({ t: i * 0.090, fwd: fS, pos: pS, col: wep.col,
        spd: wep.spd, dmg: wep.dmg, spread: 0.08, w: wep });
    }
  }

  function _spawnBurstShot(bq) {
    var dir;
    if (bq.fixedDir) {
      dir = bq.fixedDir;
    } else {
      dir = bq.fwd.clone().applyAxisAngle(_yUp, (Math.random() - 0.5) * (bq.spread || 0.04)).normalize();
    }
    var pos = bq.pos.clone().addScaledVector(bq.fwd, 2.0);
    // Spawned frames later -- by then `wep` may be another hardpoint, so restore
    // the firing weapon or the bolt would inherit someone else's crit/stun.
    var prev = wep; if (bq.w) wep = bq.w;
    try { _spawnBolt(_geoCache.cannon, bq.col, pos, dir, bq.spd, bq.dmg, BULLET_LIFE, false, 0); }
    finally { wep = prev; }
    _muzzleFlash(bq.col, 3, 10, 35);
  }

  // ── NANITE: homing shotgun — 4 clusters at once in a ~9° cone ───────────────
  function _fireHomingShot() {
    var p0 = camera.position.clone().addScaledVector(_fwd, 2.0);
    var right = _right.clone(), up = new THREE.Vector3().crossVectors(right, _fwd).normalize();
    for (var i = 0; i < 4; i++) {
      // one pellet per quadrant so the cone always opens evenly
      var a = (i + Math.random() * 0.8) * Math.PI / 2, r = 0.06 + Math.random() * 0.10;
      var dir = _fwd.clone().addScaledVector(right, Math.cos(a) * r).addScaledVector(up, Math.sin(a) * r).normalize();
      _spawnBolt(_geoCache.cannon, wep.col, p0.clone(), dir, wep.spd, wep.dmg, BULLET_LIFE, false, 0);
    }
    _muzzleFlash(wep.col, 7, 18, 70);
  }

  // ── NANITE: 50 unguided pellets, fast, in a wide cone (uniform over the disc)
  function _fireFlak50() {
    var p0 = camera.position.clone().addScaledVector(_fwd, 2.0);
    var right = _right.clone(), up = new THREE.Vector3().crossVectors(right, _fwd).normalize(), cone = wep.cone || 0.22;
    for (var i = 0; i < 50; i++) {
      var a = Math.random() * Math.PI * 2, r = Math.sqrt(Math.random()) * cone;
      var dir = _fwd.clone().addScaledVector(right, Math.cos(a) * r).addScaledVector(up, Math.sin(a) * r).normalize();
      _spawnBolt(_geoCache.cannon, wep.col, p0.clone(), dir, wep.spd, wep.dmg, (wep.life || 0.55) * (0.85 + Math.random() * 0.3), false, 0);
    }
    _muzzleFlash(wep.col, 10, 24, 80);
  }

  // ── FALCON: 4-way fan — ±4° inner pair, ±12° outer pair ──────────────────
  function _fireQuadFan() {
    var p0 = camera.position.clone().addScaledVector(_fwd, 2.0);
    var angles = [-0.10, -0.03, 0.03, 0.10];
    for (var i = 0; i < 4; i++) {
      var dir = _fwd.clone().applyAxisAngle(_upV, angles[i]).normalize();
      _spawnBolt(_geoCache.cannon, wep.col, p0.clone(), dir, wep.spd, wep.dmg, BULLET_LIFE, false, 0);
    }
    _muzzleFlash(wep.col, 6, 16, 60);
  }

  // ── NOVA: 5-way star spread across ±20° ──────────────────────────────────
  function _fireSpread5() {
    var p0 = camera.position.clone().addScaledVector(_fwd, 2.0);
    for (var i = 0; i < 5; i++) {
      var dir = _fwd.clone().applyAxisAngle(_upV, ((i / 4) - 0.5) * 0.18).normalize();
      _spawnBolt(_geoCache.cannon, wep.col, p0.clone(), dir, wep.spd, wep.dmg, BULLET_LIFE, false, 0);
    }
    _muzzleFlash(wep.col, 5, 15, 65);
  }

  // ── WRAITH: 6-way hex spread across ±25° ─────────────────────────────────
  function _fireSpread6() {
    var p0 = camera.position.clone().addScaledVector(_fwd, 2.0);
    for (var i = 0; i < 6; i++) {
      var dir = _fwd.clone().applyAxisAngle(_upV, ((i / 5) - 0.5) * 0.24).normalize();
      _spawnBolt(_geoCache.cannon, wep.col, p0.clone(), dir, wep.spd, wep.dmg, BULLET_LIFE, false, 0);
    }
    _muzzleFlash(wep.col, 5, 15, 70);
  }

  // ── SUPERNOVA: 8-way spread, tighter ring ────────────────────────────────
  function _fireSpread8() {
    var p0 = camera.position.clone().addScaledVector(_fwd, 2.0);
    for (var i = 0; i < 8; i++) {
      var a = (i / 8) * Math.PI * 2;
      var dir = _fwd.clone()
        .addScaledVector(_upV,   Math.sin(a) * 0.13)
        .addScaledVector(_right, Math.cos(a) * 0.13)
        .normalize();
      _spawnBolt(_geoCache.cannon, wep.col, p0.clone(), dir, wep.spd, wep.dmg, BULLET_LIFE, false, wep.area);
    }
    _muzzleFlash(wep.col, 10, 22, 80);
  }

  // ── COBRA: twin thin needle piercers ──────────────────────────────────────
  function _firePierceTwin() {
    var p0 = camera.position.clone().addScaledVector(_fwd, 3.0);
    _spawnBolt(_geoCache.pierce, wep.col, p0.clone().addScaledVector(_right, -0.22), _fwd, wep.spd, wep.dmg, BULLET_LIFE * 1.4, true, 0);
    _spawnBolt(_geoCache.pierce, wep.col, p0.clone().addScaledVector(_right,  0.22), _fwd, wep.spd, wep.dmg, BULLET_LIFE * 1.4, true, 0);
    _muzzleFlash(wep.col, 8, 20, 60);
  }

  // ── ECLIPSE: single massive railgun bolt — dramatic double-flash ──────────
  function _fireRailgunHeavy() {
    _spawnBolt(_geoCache.railHvy, wep.col, camera.position.clone().addScaledVector(_fwd, 6.0), _fwd, wep.spd, wep.dmg, BULLET_LIFE * 2.0, true, 0);
    _muzzleFlash(wep.col, 18, 45, 80);
    _secondFlash(wep.col, 10, 28, 40, 70, _fwd.clone(), camera.position.clone(), 8);
  }

  // ── ULTIMATE: homing railgun bolt — finds nearest enemy, tracks aggressively ─
  function _fireUltimate() {
    if (!lockAcquired || !lockTarget || !lockTarget.parent) return;
    var tgt = lockTarget;
    var startPos = camera.position.clone().addScaledVector(_fwd, 6.0);
    var dir = new THREE.Vector3().subVectors(tgt.position, startPos).normalize();
    var m = new THREE.Mesh(_geoCache.railHvy, _getMat(wep.col));
    m.quaternion.setFromUnitVectors(_yUp, dir);
    m.position.copy(startPos);
    m.scale.set(1, 3.5, 1); // fixed compact size — homing bullets must not be elongated
    scene.add(m);
    pBullets.push({
      mesh: m, dir: dir.clone(), life: BULLET_LIFE * 2.0, spd: wep.spd, dmg: wep.dmg,
      pierce: true, pierced: 0, area: 0, col: wep.col,
      crit: wep.crit||0, stun: wep.stun||0, critMult: wep.critMult||2,
      homing: !!tgt, target: tgt,
      isPlasma: false, trailTimer: 0
    });
    _muzzleFlash(wep.col, 18, 45, 80);
    _secondFlash(wep.col, 10, 28, 40, 70, dir.clone(), startPos.clone(), 8);
  }

  // ── HARBINGER: twin heavy railgun streaks side by side ────────────────────
  function _fireRailgunTwin() {
    var p0 = camera.position.clone().addScaledVector(_fwd, 4.0);
    _spawnBolt(_geoCache.railTwin, wep.col, p0.clone().addScaledVector(_right, -0.35), _fwd, wep.spd, wep.dmg, BULLET_LIFE * 1.8, true, 0);
    _spawnBolt(_geoCache.railTwin, wep.col, p0.clone().addScaledVector(_right,  0.35), _fwd, wep.spd, wep.dmg, BULLET_LIFE * 1.8, true, 0);
    _muzzleFlash(wep.col, 14, 36, 90);
    _secondFlash(wep.col, 6, 20, 40, 60, _fwd.clone(), camera.position.clone(), 5);
  }

  // ── VOID REAPER: single wide ion-beam column ──────────────────────────────
  function _fireIonBeam() {
    _spawnBolt(_geoCache.ion, wep.col, camera.position.clone().addScaledVector(_fwd, 4.0), _fwd, wep.spd, wep.dmg, BULLET_LIFE * 1.7, true, 0);
    _muzzleFlash(wep.col, 16, 38, 95);
  }

  // ── THUNDERBOLT: twin plasma orbs, one up / one down ─────────────────────
  function _firePlasmaTwin() {
    var r  = 0.22 + wep.area * 0.055;
    var p0 = camera.position.clone().addScaledVector(_fwd, 2.2);
    _spawnPlasma(r, wep.col, p0.clone().addScaledVector(_upV,  0.12), _fwd, wep.spd, wep.dmg, BULLET_LIFE * 1.3, wep.area);
    _spawnPlasma(r, wep.col, p0.clone().addScaledVector(_upV, -0.12), _fwd, wep.spd, wep.dmg, BULLET_LIFE * 1.3, wep.area);
    _muzzleFlash(wep.col, 9, 22, 110);
  }

  // ── TITAN: dual heavy plasma orbs — horizontal offset, larger ────────────
  function _firePlasmaHeavy() {
    var r  = 0.30 + wep.area * 0.060;
    var p0 = camera.position.clone().addScaledVector(_fwd, 2.2);
    _spawnPlasma(r, wep.col, p0.clone().addScaledVector(_right, -0.30), _fwd, wep.spd, wep.dmg, BULLET_LIFE * 1.3, wep.area);
    _spawnPlasma(r, wep.col, p0.clone().addScaledVector(_right,  0.30), _fwd, wep.spd, wep.dmg, BULLET_LIFE * 1.3, wep.area);
    _muzzleFlash(wep.col, 11, 26, 120);
  }

  // ── LEVIATHAN: 3 plasma orbs in a triangle formation ─────────────────────
  function _firePlasmaTriple() {
    var r  = 0.26 + wep.area * 0.055;
    var p0 = camera.position.clone().addScaledVector(_fwd, 2.2);
    _spawnPlasma(r, wep.col, p0.clone(), _fwd, wep.spd, wep.dmg, BULLET_LIFE * 1.3, wep.area);
    _spawnPlasma(r, wep.col, p0.clone().addScaledVector(_right, -0.30).addScaledVector(_upV,  0.22), _fwd, wep.spd, wep.dmg, BULLET_LIFE * 1.3, wep.area);
    _spawnPlasma(r, wep.col, p0.clone().addScaledVector(_right,  0.30).addScaledVector(_upV,  0.22), _fwd, wep.spd, wep.dmg, BULLET_LIFE * 1.3, wep.area);
    _muzzleFlash(wep.col, 12, 28, 120);
  }

  // ── CELESTIAL: single colossal plasma sphere ──────────────────────────────
  function _firePlasmaMega() {
    var r = 0.65 + wep.area * 0.04;
    _spawnPlasma(r, wep.col, camera.position.clone().addScaledVector(_fwd, 3.0), _fwd, wep.spd, wep.dmg, BULLET_LIFE * 1.5, wep.area);
    _muzzleFlash(wep.col, 16, 38, 160);
  }

  var ORB_PASS_VS_ECLIPSE = 1.15;
  function _firePlasmaOrb() {
    if (wep.useCharges) {
      if (venomCharges <= 0) return;
      venomCharges--;
      if (venomCharges < MAX_VENOM_CHARGES && venomRechargeTimer <= 0) venomRechargeTimer = VENOM_RECHARGE_TIME;
      refreshVenomHUD();
    }
    var actualDmg = (_chActive && _chMods.playerDmgMult && _chMods.playerDmgMult !== 1)
      ? Math.max(1, Math.floor(wep.dmg * _chMods.playerDmgMult)) : wep.dmg;
    // the pass: each ship the orb reaches takes one railgun-class hit, a bit
    // more than an Eclipse shot, since it's only near the orb for a split second
    var ecl = WEAPONS.filter(function(x) { return x.id === 'railgun'; })[0];
    var passDmg = Math.round((ecl ? ecl.wep.dmg : 280) * ORB_PASS_VS_ECLIPSE * (actualDmg / (wep.dmg || 1)));
    var m = new THREE.Mesh(_getPlasmaGeo(4.5), _getPlasmaMat(wep.col));
    m.position.copy(camera.position.clone().addScaledVector(_fwd, 5.0));
    scene.add(m);
    pBullets.push({
      mesh: m, dir: _fwd.clone(), life: 4.5, spd: wep.spd,
      dmg: actualDmg, pierce: true, pierced: 0, passDmg: passDmg, passed: [],
      area: wep.area, col: wep.col,
      isPlasma: true, isPlasmOrb: true,
      crit: 0, stun: 0, critMult: 2,
      homing: false, target: null, trailTimer: 0
    });
    _muzzleFlash(wep.col, 28, 60, 300);
  }

  // ── REVOKER: magnetic dart — fires out then returns for a second hit ─────
  function _fireRevoker() {
    if (_revokerActive) return;
    _revokerActive = true;
    _sfxRevoker();
    var pos = camera.position.clone().addScaledVector(_fwd, 1.6);
    var m = new THREE.Mesh(_geoCache.dart, _getMat(wep.col));
    m.quaternion.setFromUnitVectors(_yUp, _fwd.clone().normalize());
    m.position.copy(pos);
    scene.add(m);
    pBullets.push({
      mesh: m, dir: _fwd.clone().normalize(), life: 12, spd: wep.spd, dmg: wep.dmg,
      pierce: false, pierced: 0, area: 0, col: wep.col,
      isPlasma: false, isShard: false, trailTimer: 0,
      isRevoker: true, returning: false,
      launchPos: camera.position.clone(),
      maxRange: wep.maxRange || 28,
      lastHitEnemy: null, lastHitTimer: 0
    });
    _muzzleFlash(wep.col, 8, 18, 70);
  }

  // ── BEAM weapons — continuous infinite-range energy lance ────────────────
  var _beamGeos = {
    singleCore: new THREE.CylinderGeometry(0.07, 0.07, 900, 6),
    singleGlow: new THREE.CylinderGeometry(0.26, 0.26, 900, 6),
    twinCore:   new THREE.CylinderGeometry(0.05, 0.05, 900, 6),
    twinGlow:   new THREE.CylinderGeometry(0.16, 0.16, 900, 6),
  };

  function _createBeamMeshes() {
    _removeBeamMeshes();
    var isTwin = (wep.style === 'beam-twin');
    var col    = wep.col;
    var cGeo   = isTwin ? _beamGeos.twinCore  : _beamGeos.singleCore;
    var gGeo   = isTwin ? _beamGeos.twinGlow  : _beamGeos.singleGlow;
    var cMat = new THREE.MeshBasicMaterial({ color: 0xffffff, blending: THREE.AdditiveBlending, depthWrite: false });
    var gMat = new THREE.MeshBasicMaterial({ color: col, blending: THREE.AdditiveBlending, depthWrite: false, transparent: true, opacity: 0.65 });
    var count = isTwin ? 2 : 1;
    for (var i = 0; i < count; i++) {
      var core = new THREE.Mesh(cGeo, cMat.clone());
      var glow = new THREE.Mesh(gGeo, gMat.clone());
      scene.add(core); scene.add(glow);
      _beamMeshes.push(core, glow);
    }
    _beamLight = _holdLight(col, 5, 22);
  }

  function _removeBeamMeshes() {
    for (var i = 0; i < _beamMeshes.length; i++) scene.remove(_beamMeshes[i]);
    _beamMeshes = [];
    if (_beamLight) { _releaseLight(_beamLight); _beamLight = null; }
    _beamDmgTimer = 0;
  }

  // How far a beam gets from `orig` along `dir` before terrain, rocks or cave
  // walls stop it (5v5 planet maps; open space has nothing to block it).
  // Marches in 6-unit steps: about 150 cheap checks per call.
  var BEAM_LEN = 900, _beamProbe = new THREE.Vector3();
  function _beamReach(orig, dir, maxLen) {
    if (gameMode !== 'team' || !_teamMapBoundary) return maxLen;
    for (var d = 6; d <= maxLen; d += 6) {
      _beamProbe.copy(orig).addScaledVector(dir, d);
      if (_bulletHitsMapCol(_beamProbe)) {
        // refine to ~1 unit so the beam visibly ends on the surface
        for (var r = d - 5; r <= d; r++) {
          _beamProbe.copy(orig).addScaledVector(dir, r);
          if (_bulletHitsMapCol(_beamProbe)) return Math.max(0, r - 1);
        }
        return d - 3;
      }
    }
    return maxLen;
  }

  function _applyBeamDamage(orig, dir, beamR, dmgPerTick, maxLen) {
    if (maxLen === undefined) maxLen = BEAM_LEN;
    for (var j = enemies.length - 1; j >= 0; j--) {
      var e = enemies[j];
      _tempV.subVectors(e.position, orig);
      var along = _tempV.dot(dir);
      if (along < 0 || along > maxLen + 2.5) continue;      // beyond the beam's end (its range, or a wall)
      var perpSq = _tempV.lengthSq() - along * along;
      if (e.userData.hitBoxes) {
        var hitB = false;
        for (var sa = Math.max(0, along - 100); sa <= Math.min(maxLen, along + 100) && !hitB; sa += 6)
          hitB = _bossHit(e, _beamProbe.copy(orig).addScaledVector(dir, sa), beamR);
        if (!hitB) continue;
        e.userData.hp -= dmgPerTick * _dmgScale(); flashShield(e);
        if (e.userData.hp <= 0) { killEnemy(j); j = Math.min(j, enemies.length - 1); }
        continue;
      }
      var eR = 2.5 + beamR;
      if (perpSq > eR * eR) continue;
      e.userData.hp -= dmgPerTick * _dmgScale();
      flashShield(e);
      if (wep.slow) { e.userData.slowTimer = 1.5; e.userData.slowMult = wep.slow; }
      if (e.userData.hp <= 0) { killEnemy(j); j = Math.min(j, enemies.length - 1); }
    }
  }

  function _updateBeam(dt) {
    _fwd.set(0,0,-1).applyQuaternion(camera.quaternion);
    _right.set(1,0,0).applyQuaternion(camera.quaternion);

    if (!shooting || overheated) {
      _removeBeamMeshes();
      if (!_firing || overheated) {          // the other gun still heats the pool while held
        heat = Math.max(0, heat - _coolRate() * dt);
        if (overheated && heat <= 0) { overheated = false; heat = 0; }
      }
      return;
    }

    if (_beamMeshes.length === 0) _createBeamMeshes();

    var beamLen = _beamReach(camera.position, _fwd, BEAM_LEN);   // stops at terrain / rocks
    var halfLen = beamLen * 0.5 + 2;
    var lenScale = Math.max(0.001, beamLen / BEAM_LEN);           // beam geometry is BEAM_LEN long
    for (var bm = 0; bm < _beamMeshes.length; bm++) _beamMeshes[bm].scale.y = lenScale;
    var isTwin  = (wep.style === 'beam-twin');
    var _q      = new THREE.Quaternion().setFromUnitVectors(_yUp, _fwd);
    var flicker = 0.45 + Math.random() * 0.35;

    if (!isTwin) {
      var ctr = camera.position.clone().addScaledVector(_fwd, halfLen);
      _beamMeshes[0].position.copy(ctr); _beamMeshes[0].quaternion.copy(_q);
      _beamMeshes[1].position.copy(ctr); _beamMeshes[1].quaternion.copy(_q);
      _beamMeshes[1].material.opacity = 0.50 + flicker * 0.25;
    } else {
      var offsets = [-0.38, 0.38];
      for (var k = 0; k < 2; k++) {
        var ctr = camera.position.clone().addScaledVector(_fwd, halfLen).addScaledVector(_right, offsets[k]);
        _beamMeshes[k*2  ].position.copy(ctr); _beamMeshes[k*2  ].quaternion.copy(_q);
        _beamMeshes[k*2+1].position.copy(ctr); _beamMeshes[k*2+1].quaternion.copy(_q);
        _beamMeshes[k*2+1].material.opacity = 0.50 + flicker * 0.20;
      }
    }

    if (_beamLight) {
      _beamLight.position.copy(camera.position).addScaledVector(_fwd, 12);
      _beamLight.intensity = 4 + flicker * 3;
    }

    _beamDmgTimer -= dt;
    if (_beamDmgTimer <= 0) {
      _beamDmgTimer = 0.06;
      var dmgTick = wep.dmg * 0.06;
      var beamR   = isTwin ? 0.55 : 0.9;
      if (isTwin) {
        var offL = camera.position.clone().addScaledVector(_right, -0.38);
        var offR = camera.position.clone().addScaledVector(_right,  0.38);
        _applyBeamDamage(offL, _fwd, beamR, dmgTick, beamLen);
        _applyBeamDamage(offR, _fwd, beamR, dmgTick, beamLen);
      } else {
        _applyBeamDamage(camera.position, _fwd, beamR, dmgTick, beamLen);
      }
    }

    heat = Math.min(100, heat + wep.heat * dt * 2.5 * _heatGainMult());
    if (heat >= 100) { overheated = true; _removeBeamMeshes(); if (_chActive && _chMods.instantOverheat) _failChallenge('OVERHEATED'); }
  }

  // ── APEX PREDATOR: homing energy beam ───────────────────────────────────────
  // Line-based beam: uses THREE.Line + sphere nodes — guaranteed to render in WebGL
  var _apexLineGeo  = null; // BufferGeometry updated each frame
  var _apexLineMesh = null; // THREE.Line
  var _APEX_NODES   = 12;   // sphere glow nodes along beam

  function _removeApexBeam() {
    _sfxBeamStop();
    for (var i = 0; i < _apexBeamMeshes.length; i++) scene.remove(_apexBeamMeshes[i]);
    _apexBeamMeshes = [];
    if (_apexBeamLight) { _releaseLight(_apexBeamLight); _apexBeamLight = null; }
    if (_apexLineMesh) { scene.remove(_apexLineMesh); _apexLineMesh = null; _apexLineGeo = null; }
  }

  function _updateApexBeam(dt, secondary) {
    if (!shooting || overheated || !lockAcquired || !lockTarget || !lockTarget.parent) {
      _removeApexBeam();
      if (!secondary && (!_firing || overheated)) {   // the primary weapon owns the cooling
        heat = Math.max(0, heat - _coolRate() * dt);
        if (overheated && heat <= 0) { overheated = false; heat = 0; }
      }
      return;
    }

    var rawDist = camera.position.distanceTo(lockTarget.position);
    if (rawDist < 1.5) return;

    var beamDir = new THREE.Vector3().subVectors(lockTarget.position, camera.position).normalize();
    // Offset start 1.5 units forward from camera to avoid near-clip issues
    var startPt = camera.position.clone().addScaledVector(beamDir, 1.5);
    var endPt   = lockTarget.position.clone();
    // Terrain between you and the target: the beam ends on the rock and does no damage
    var apexReach = _beamReach(camera.position, beamDir, rawDist);
    var apexBlocked = apexReach < rawDist - 3;
    if (apexBlocked) endPt.copy(camera.position).addScaledVector(beamDir, apexReach);

    // Roll crit every second
    _apexCritTimer -= dt;
    if (_apexCritTimer <= 0) {
      _apexCritTimer  = 1.0;
      _apexCritActive = Math.random() < 0.70;
    }
    var isCrit  = _apexCritActive;
    var flicker = 0.7 + Math.random() * 0.3;

    // Core colours: blue beam, white on crit
    var coreCol = isCrit ? 0xffffff : 0x44aaff;
    var glowCol = isCrit ? 0xaaddff : 0x0055ff;

    // ── Build persistent objects once ──────────────────────────────────────
    _sfxBeamStart();
    if (_apexLineMesh === null) {
      // Main LINE — reliable baseline, always renders
      var pts = new Float32Array(6);
      _apexLineGeo = new THREE.BufferGeometry();
      _apexLineGeo.setAttribute('position', new THREE.BufferAttribute(pts, 3));
      var lineMat = new THREE.LineBasicMaterial({ color: 0x88ccff, linewidth: 2 });
      _apexLineMesh = new THREE.Line(_apexLineGeo, lineMat);
      _apexLineMesh.renderOrder = 999;
      scene.add(_apexLineMesh);

      // Sphere glow nodes
      var nodeGeo  = new THREE.SphereGeometry(0.55, 6, 6);
      var nodeMatC = new THREE.MeshBasicMaterial({ color: coreCol, transparent: true, opacity: 0.9, blending: THREE.AdditiveBlending, depthWrite: false });
      var nodeMatG = new THREE.MeshBasicMaterial({ color: glowCol, transparent: true, opacity: 0.45, blending: THREE.AdditiveBlending, depthWrite: false });
      for (var ni = 0; ni < _APEX_NODES; ni++) {
        var nm = new THREE.Mesh(nodeGeo, ni % 2 === 0 ? nodeMatC : nodeMatG);
        nm.renderOrder = 999;
        scene.add(nm);
        _apexBeamMeshes.push(nm);
      }

      _apexBeamLight = _holdLight(0x2266ff, 10, 60);
    }

    // ── Update LINE geometry ───────────────────────────────────────────────
    var posArr = _apexLineGeo.attributes.position.array;
    posArr[0] = startPt.x; posArr[1] = startPt.y; posArr[2] = startPt.z;
    posArr[3] = endPt.x;   posArr[4] = endPt.y;   posArr[5] = endPt.z;
    _apexLineGeo.attributes.position.needsUpdate = true;
    _apexLineMesh.material.color.setHex(isCrit ? 0xffffff : 0x88ccff);

    // ── Position glow spheres evenly along the beam ────────────────────────
    for (var ni = 0; ni < _APEX_NODES; ni++) {
      var t = (ni + 0.5) / _APEX_NODES;
      _apexBeamMeshes[ni].position.lerpVectors(startPt, endPt, t);
      var pulse = 0.4 + 0.3 * Math.sin(performance.now() * 0.006 + ni * 0.8);
      var r = (0.3 + pulse * 0.35) * flicker;
      _apexBeamMeshes[ni].scale.setScalar(r);
      _apexBeamMeshes[ni].material.color.setHex(ni % 2 === 0 ? coreCol : glowCol);
      _apexBeamMeshes[ni].material.opacity = (ni % 2 === 0 ? 0.85 : 0.45) * flicker;
    }

    if (_apexBeamLight) {
    _apexBeamLight.position.copy(endPt);
    _apexBeamLight.intensity = isCrit ? (12 + flicker * 8) : (7 + flicker * 5);
    _apexBeamLight.color.setHex(isCrit ? 0xaaddff : 0x2266ff);
    }

    // Apply DPS — crit doubles it (nothing while the target is behind terrain)
    if (!apexBlocked) {
      var dps = wep.dmg * (isCrit ? 2 : 1) * _dmgScale();
      lockTarget.userData.hp -= dps * dt;
      flashShield(lockTarget);
      if (lockTarget.userData.hp <= 0) {
        var idx = enemies.indexOf(lockTarget);
        if (idx !== -1) killEnemy(idx);
        lockTarget = null; lockAcquired = false; lockTimer = 0;
        _removeApexBeam();
      }
    }

    heat = Math.min(100, heat + wep.heat * dt * 2.5 * _heatGainMult());
    if (heat >= 100) { overheated = true; _removeApexBeam(); if (_chActive && _chMods.instantOverheat) _failChallenge('OVERHEATED'); }
  }

  // ── PHANTOM: gatling — tiny spheres, strictly alternating barrels ─────────
  function _fireGatling() {
    var side = (Math.floor(performance.now() / (wep.rate * 500)) % 2 === 0) ? 0.10 : -0.10;
    var dir  = new THREE.Vector3(
      _fwd.x + (Math.random() - 0.5) * 0.020,
      _fwd.y + (Math.random() - 0.5) * 0.020,
      _fwd.z
    ).normalize();
    var pos = camera.position.clone().addScaledVector(_fwd, 2.0).addScaledVector(_right, side);
    _spawnBolt(_geoCache.gatling, wep.col, pos, dir, wep.spd, wep.dmg, BULLET_LIFE * 0.75, false, 0);
    _muzzleFlash(wep.col, 2, 7, 28);
  }

  // ── Missile fire — fires wep.count missiles per lock in a fan ───────────
  // Every homing weapon (swarm missiles, seeker beam, ultimate railgun) uses the
  // standard missile lock: Tab picks the target, the seeker locks after STDM.lockTime.
  function _syncStdLock() {
    var L = _acx.state, t = L.target;
    var alive = !!(t && t.parent && enemies.indexOf(t) >= 0);
    lockTarget = alive ? t : null;
    lockAcquired = alive && !!L.locked;
    lockTimer = lockAcquired ? 1 : 0;
  }
  var _noLockT = 0;
  function _noLock() {
    var t = performance.now();
    if (t - _noLockT < 600) return;
    _noLockT = t; _acx.callout('NO LOCK', 'miss');
  }

  // A missile hardpoint (Swarm) replaces the standard missiles: see _acx
  var _swarmHintT = 0;
  function _swarmMount() {
    for (var i = 0; i < mounts.length; i++) if (mounts[i].w.style === 'missile') return mounts[i];
    return null;
  }



  // ── Lock-on indicator (called every frame) ────────────────────────────────
  // Homing weapons share the standard missile lock, drawn by the fighter HUD;
  // the old per-weapon lock reticle stays hidden.
  function updateLockIndicator() { lkIndicator.style.display = 'none'; }


  // ── Missile ammo HUD ──────────────────────────────────────────────────────
  // Missiles (standard or from a missile hardpoint) are counted on the fighter
  // HUD's MSL readout; the old separate magazine display stays hidden.
  function refreshMissileHUD() { missileHudEl.style.display = 'none'; }


  // ── Venom charge HUD ─────────────────────────────────────────────────────
  function refreshVenomHUD() {
    var vhEl = document.getElementById('venom-hud');
    if (!wep || (wep.style !== 'venom-burst' && !wep.useCharges)) { vhEl.style.display = 'none'; return; }
    vhEl.style.display = 'block';
    document.getElementById('venom-lbl').textContent = wep.useCharges ? 'CHARGES' : 'VENOM';
    var html = '';
    for (var i = 0; i < MAX_VENOM_CHARGES; i++) {
      html += '<div class="ven-pip' + (i < venomCharges ? '' : ' spent') + '"></div>';
    }
    document.getElementById('venom-pips').innerHTML = html;
    var reEl = document.getElementById('venom-reload');
    if (venomCharges < MAX_VENOM_CHARGES && venomRechargeTimer > 0) {
      reEl.textContent = '+ ' + venomCharges + '/' + MAX_VENOM_CHARGES + '  ' + Math.ceil(venomRechargeTimer) + 's';
      reEl.className = 'reloading';
    } else {
      reEl.textContent = '';
      reEl.className = '';
    }
  }

  // ── AI pilots ──────────────────────────────────────────────────────────────
  // Every AI ship (enemies and wingmen) flies like a person in a plane, not a
  // drone: a heading that turns at a limited rate and banks into turns, always
  // moving forward. It attacks, overshoots and extends, breaks when it's in
  // someone's gunsight / getting hit / has a missile on it, and limps away when
  // badly hurt. It only shoots once its nose has been on target for its
  // reaction time, in bursts, leading the target with a human-sized error.
  // Each ship rolls its own skill, aggression and reaction time.
  var _ai = (function() {
    var tA = new THREE.Vector3(), tB = new THREE.Vector3(), tC = new THREE.Vector3(), tD = new THREE.Vector3();
    var tE = new THREE.Vector3(), UP = new THREE.Vector3(0, 1, 0), axis = new THREE.Vector3(), qT = new THREE.Quaternion();
    var CALLSIGNS = ['Raze', 'Kestrel', 'Nyx', 'Halcyon', 'Brick', 'Vesper', 'Jinx', 'Talon', 'Mako', 'Saber', 'Rook', 'Wisp',
                     'Cinder', 'Grit', 'Lumen', 'Hex', 'Drift', 'Quill', 'Ember', 'Fang', 'Orca', 'Pike', 'Rune', 'Sable'];
    var BREAK_LINES = ["He's on my six!", 'Break, break!', "Can't shake him!", 'Get him off me!', 'Taking fire, breaking!'];
    var HURT_LINES = ["I'm hit, pulling out!", 'Taking damage, disengaging!', 'Hull breach, falling back!'];
    var chatterT = 0;
    function clamp(x, a, b) { return x < a ? a : x > b ? b : x; }

    // Skill centres on the mode's difficulty (0..1); every pilot varies around it
    function brain(ud, difficulty, st) {
      if (ud.ai) return ud.ai;
      var skill = clamp(difficulty + (ud.skillBoost || 0) + (Math.random() - 0.5) * 0.35, 0.05, 1);
      var made = ud.ai = {
        skill: skill, aggr: Math.random(), react: 0.58 - skill * 0.28 + Math.random() * 0.1,
        turn: 1.5 + skill * 1.4, state: 'attack', stateT: 0, fwd: null, bank: 0, chased: 0, side: 1, breakT: 0,
        inCone: 0, burst: 0, shotT: 0, burstCd: 0.4 + Math.random(), lastHp: ud.hp, alarm: 0,
        evadeCd: 0, jink: new THREE.Vector3(), jinkT: 0, extDir: new THREE.Vector3(), err: new THREE.Vector3(),
        retreated: false, name: ud.voiceName || CALLSIGNS[Math.floor(Math.random() * CALLSIGNS.length)]
      };
      if (st) { if (st.aggr != null) made.aggr = st.aggr; if (st.react) made.react *= st.react; if (st.id === 'tank') made.turn *= 0.8; if (st.id === 'ace') made.turn *= 1.15; }
      return made;
    }
    function chatter(ai, lines) {
      var t = performance.now();
      if (!ai.hostile || t - chatterT < 9000 || Math.random() > 0.35) return;
      chatterT = t;
      _acx.radio('INTERCEPT · ' + ai.name.toUpperCase(), lines[Math.floor(Math.random() * lines.length)], false, 'enemy');
    }
    function setState(ai, s, t) { ai.state = s; ai.stateT = t; }

    // ship: Object3D; ud: its userData (hp, maxHp, speed, vel)
    // o: { target, targetVel, threat: {pos, fwd}|null, missile: bool, fireRange, bulletSpd, fireInt,
    //      difficulty, hostile, ground(x,z)|null, bound (half-size)|0, sphere (radius)|0, speedMult }
    // Returns the aim point (a shared vector) when the pilot fires this frame, else null.
    function step(ship, ud, o, dt) {
      var ai = brain(ud, o.difficulty, o.style);
      var st = o.style || {}, gun = o.gun || {};
      ai.hostile = o.hostile;
      if (!ai.fwd) ai.fwd = new THREE.Vector3(0, 0, 1).applyQuaternion(ship.quaternion).normalize();
      ai.stateT -= dt; ai.evadeCd -= dt; ai.burstCd -= dt;
      var pos = ship.position;
      var toT = tA.subVectors(o.target, pos), dist = toT.length() || 1;
      toT.divideScalar(dist);

      // ── What does the pilot notice? (after their reaction time) ──
      var hit = ud.hp < ai.lastHp - 0.01; ai.lastHp = ud.hp;
      var sighted = false;
      if (o.threat) {
        tB.subVectors(pos, o.threat.pos);
        var td = tB.length();
        sighted = td < 240 && tB.dot(o.threat.fwd) / (td || 1) > 0.965;
      }
      // Someone sitting on its tail: close behind, nose on it
      var onSix = false;
      if (o.threat) {
        var td2 = tB.length() || 1;
        onSix = td2 < 340 && tB.dot(o.threat.fwd) / td2 > 0.88 && ai.fwd.dot(tB) / td2 > 0.1;
      }
      ai.chased = onSix ? ai.chased + dt : Math.max(0, ai.chased - dt * 2);
      // Break turn: hard into the attacker, slowing to make them overshoot;
      // if they hang on, reverse the turn (scissors)
      if (o.threat && ai.state !== 'break' && ai.state !== 'evade' && ai.chased >= ai.react * 0.8 && !o.missile) {
        tD.crossVectors(ai.fwd, UP); if (tD.lengthSq() < 1e-6) tD.set(1, 0, 0);
        tD.normalize();
        ai.side = tD.dot(o.threat.fwd) > 0 ? -1 : 1;          // turn across the attacker's nose, not with it
        setState(ai, 'break', 1.4 + Math.random() * 0.8);
        ai.breakT = 0;
        chatter(ai, BREAK_LINES);
      }
      var danger = ((hit || sighted) && !onSix) || o.missile;
      ai.alarm = danger ? ai.alarm + dt : 0;
      if (ai.state !== 'evade' && ai.state !== 'break' && ai.evadeCd <= 0 && ai.alarm >= ai.react &&
          (o.missile || Math.random() < (0.28 + ai.skill * 0.47) * (st.evade || 1))) {
        ai.evadeCd = (3.0 + (1 - ai.skill) * 2.4) / (st.evade || 1);
        if (!o.missile && o.threat) {
          // Guns on it: break across the shooter's nose (missiles still get random jinks)
          tD.crossVectors(ai.fwd, UP); if (tD.lengthSq() < 1e-6) tD.set(1, 0, 0);
          ai.side = tD.normalize().dot(o.threat.fwd) > 0 ? -1 : 1;
          setState(ai, 'break', 0.9 + Math.random() * 0.6); ai.breakT = 0;
        } else {
          setState(ai, 'evade', 0.9 + Math.random() * 0.9);
          ai.jinkT = 0;
        }
        chatter(ai, BREAK_LINES);
      }
      if (!ai.retreated && !onSix && ud.maxHp && ud.hp / ud.maxHp < 0.25 && ai.aggr < 0.45 && ai.state === 'attack') {
        ai.retreated = true; setState(ai, 'retreat', 3 + Math.random() * 2.5);
        chatter(ai, HURT_LINES);
      }

      // ── Where does the pilot want to point? ──
      var D = tC, spdK = 1;
      if (ai.state === 'break') {
        ai.breakT += dt;
        tD.crossVectors(ai.fwd, UP); if (tD.lengthSq() < 1e-6) tD.set(1, 0, 0);
        D.copy(tD.normalize()).multiplyScalar(ai.side).addScaledVector(ai.fwd, 0.15).addScaledVector(toT, 0.25);
        D.y += (pos.y < o.target.y ? 0.15 : -0.1);
        spdK = 0.72 + 0.1 * (1 - ai.skill);                 // bleed speed: make them fly past
        if (ai.stateT <= 0 || (!onSix && ai.breakT > 0.5)) {
          if (onSix && ai.chased > 1.2) { ai.side = -ai.side; setState(ai, 'break', 1.0 + Math.random() * 0.6); ai.breakT = 0; }   // scissors
          else setState(ai, 'attack', 0);
        }
      } else if (ai.state === 'evade') {
        if ((ai.jinkT -= dt) <= 0) {                        // a hard break, re-picked every ~0.4 s
          ai.jinkT = 0.3 + Math.random() * 0.3;
          ai.jink.crossVectors(ai.fwd, UP);
          if (ai.jink.lengthSq() < 0.01) ai.jink.set(1, 0, 0);
          ai.jink.normalize().multiplyScalar(Math.random() < 0.5 ? -1 : 1).addScaledVector(UP, (Math.random() - 0.4) * 0.9);
        }
        D.copy(ai.fwd).multiplyScalar(0.35).add(ai.jink);
        spdK = 1.2;
        if (ai.stateT <= 0) setState(ai, 'attack', 0);
      } else if (ai.state === 'retreat') {
        if (onSix) ai.stateT = 0;                            // running straight from a gun is suicide
        D.copy(toT).negate().addScaledVector(UP, 0.25);
        spdK = 1.15;
        if (ai.stateT <= 0) setState(ai, 'attack', 0);
      } else if (ai.state === 'extend') {
        if (onSix) ai.stateT = 0;
        D.copy(ai.extDir);
        spdK = 1.2;
        if (ai.stateT <= 0) setState(ai, 'attack', 0);
      } else {
        // Attack: fly to where the target will be (pursuit with lead)
        D.copy(o.target).addScaledVector(o.targetVel, Math.min(2, dist / (ud.speed * 1.2 + 1)) * 0.6);
        // Stalkers swing round behind you before they come in
        if (st.flank && o.threat && dist > 70) D.addScaledVector(o.threat.fwd, -Math.min(90, dist * 0.6));
        D.sub(pos).normalize();
        // Too close and still closing: overshoot, extend, come back around
        var closing = ai.fwd.dot(toT) > 0.5, gunsOn = ai.fwd.dot(toT) > 0.93;
        // Snipers open the range again before it turns into a dogfight (not with someone on them)
        if (st.keep && dist < st.keep * 0.6 && closing && !onSix && !gunsOn) {
          ai.extDir.copy(toT).negate().addScaledVector(UP, (Math.random() - 0.3) * 0.6);
          tD.crossVectors(toT, UP); if (tD.lengthSq() > 1e-6) ai.extDir.addScaledVector(tD.normalize(), (Math.random() < 0.5 ? -1 : 1) * 0.7);
          ai.extDir.normalize();
          setState(ai, 'extend', 2.2 + Math.random() * 1.2);
        } else if (closing && dist < (st.close || 24 + (1 - ai.aggr) * 22) * 0.5) {
          // Only break off to avoid a collision; otherwise keep turning and fighting
          ai.extDir.copy(ai.fwd).addScaledVector(UP, (Math.random() - 0.5) * 0.6);
          ai.extDir.x += (Math.random() - 0.5) * 0.8; ai.extDir.z += (Math.random() - 0.5) * 0.8;
          ai.extDir.normalize();
          setState(ai, 'extend', 1.1 + Math.random() * 1.4);
        }
      }
      D.normalize();
      // Stay inside the battlefield and above the ground
      if (o.bound) {
        var b = o.bound * 0.82;
        if (Math.abs(pos.x) > b || Math.abs(pos.z) > b) { tD.set(-pos.x, 0, -pos.z).normalize(); D.addScaledVector(tD, 1.4).normalize(); }
      } else if (o.sphere && pos.length() > o.sphere * 0.8) {
        tD.copy(pos).normalize().negate(); D.addScaledVector(tD, 1.4).normalize();
      }
      if (o.ground) {
        tE.copy(pos).addScaledVector(ai.fwd, 26);
        var gh = o.ground(tE.x, tE.z);
        if (tE.y < gh + 16) { D.y += 1.6; D.normalize(); }
      }

      // ── Turn toward it at a limited rate, banking into the turn ──
      var rate = ai.turn * (ai.state === 'evade' ? 1.3 : ai.state === 'break' ? 1.45 : 1);
      var cosA = clamp(ai.fwd.dot(D), -1, 1), ang = Math.acos(cosA);
      if (ang > 1e-4) {
        axis.crossVectors(ai.fwd, D);
        if (axis.lengthSq() < 1e-8) axis.copy(UP);
        axis.normalize();
        ai.fwd.applyQuaternion(qT.setFromAxisAngle(axis, Math.min(ang, rate * dt))).normalize();
      }
      tD.crossVectors(ai.fwd, UP);
      var lateral = tD.lengthSq() > 1e-6 ? tD.normalize().dot(D) : 0;
      ai.bank += (clamp(lateral * 1.6, -1.2, 1.2) - ai.bank) * (1 - Math.exp(-4 * dt));

      var spd = ud.speed * spdK * (o.speedMult || 1);
      if (!ud.vel) ud.vel = new THREE.Vector3();
      ud.vel.copy(ai.fwd).multiplyScalar(spd);
      pos.addScaledVector(ud.vel, dt);
      tE.copy(pos).add(ai.fwd);
      ship.lookAt(tE);                 // models face +Z
      ship.rotateZ(ai.bank);           // +X is the model's left, so +roll banks right

      // ── Shoot? Nose on the lead point for the reaction time, then a burst ──
      if (ai.state === 'evade' || ai.state === 'retreat' || dist > o.fireRange) { ai.inCone = 0; ai.burst = 0; return null; }
      var close = dist < 90;
      var lead = 0.38 + ai.skill * 0.45;
      tB.copy(o.target).addScaledVector(o.targetVel, (dist / (o.bulletSpd || 45)) * lead);
      if (ai.burst <= 0 && ai.burstCd <= 0) {
        // Each burst gets its own aim error: smaller for better pilots, bigger at range
        var e = dist * (0.075 + (1 - ai.skill) * 0.09);
        ai.err.set((Math.random() - 0.5) * 2 * e, (Math.random() - 0.5) * 2 * e, (Math.random() - 0.5) * 2 * e);
      }
      tB.add(ai.err);
      tE.subVectors(tB, pos).normalize();
      var cone = close ? 0.9 : 0.935 + ai.skill * 0.035;    // ~21° for rookies, ~14° for aces; snap shots up close
      ai.inCone = ai.fwd.dot(tE) > cone ? ai.inCone + dt : 0;
      if (ai.inCone < ai.react * (close ? 0.5 : 1)) return null;
      if (ai.burst <= 0) {
        if (ai.burstCd > 0) return null;
        ai.burst = Math.max(1, Math.round((3 + Math.floor(Math.random() * 3)) * (st.burst || 1) * (gun.burst || 1)));
        ai.shotT = 0;
      }
      if ((ai.shotT -= dt) > 0) return null;
      ai.shotT = o.fireInt * 0.42;
      if (--ai.burst <= 0) {
        ai.burstCd = o.fireInt * (1.3 + Math.random() * 0.9);
        if (st.runAfter) {                                  // hit and run: burst done, get out
          ai.extDir.copy(ai.fwd).addScaledVector(UP, (Math.random() - 0.4) * 0.8);
          ai.extDir.x += (Math.random() - 0.5); ai.extDir.z += (Math.random() - 0.5); ai.extDir.normalize();
          setState(ai, 'extend', 2.0 + Math.random() * 1.2);
        }
      }
      return tB;
    }
    return { step: step, brain: brain };
  }());

  // How good the AI pilots are in the current mode (0..1)
  function _aiDifficulty() {
    if (_campFight()) {
      var base = 0.24 + 0.71 * (campaignLevel - 1) / (CAMPAIGN_MAX - 1);
      var fr = levelCfg && levelCfg.fitR ? levelCfg.fitR : 1;    // stronger ship, sharper pilots
      return Math.max(0.05, Math.min(1, base + (fr - 1) * 0.22));
    }
    if (gameMode === 'team') return 0.08 + 0.72 * (_teamTier() - 1) / 9;
    if (gameMode === 'explore') return 0.2 + 0.5 * _explore.danger();
    return 0.4;
  }
  // Is one of the player's missiles closing on this ship?
  function _missileOn(ship) {
    var M = _acx.state.msls;
    for (var i = 0; i < M.length; i++) if (M[i].target === ship && M[i].mesh.position.distanceToSquared(ship.position) < 48400) return true;
    return false;
  }
  var _aiOpts = { target: null, targetVel: null, threat: null, missile: false, fireRange: 230, bulletSpd: 45, fireInt: 1.5,
                  difficulty: 0.5, hostile: true, ground: null, bound: 0, sphere: 0, speedMult: 1, style: null, gun: null };
  var _aiThreat = { pos: null, fwd: new THREE.Vector3() }, _aiZero = new THREE.Vector3();
  function _aiGround(x, z) { return _planet ? _planet.map.heightAt(x, z) : -1e9; }

  function fireEnemyBullet(enemy, dmg, spd, col, spread, targetPos) {
    dmg  = dmg  || 15;
    spd  = spd  || 45;
    col  = col  || 0xff6600;
    spread = spread || 0.22;
    targetPos = targetPos || camera.position;

    // Clone _tempV into a real dir vector (each bullet needs its own)
    _tempV.subVectors(targetPos, enemy.position).normalize();
    var dir = new THREE.Vector3(
      _tempV.x + (Math.random()-0.5) * spread,
      _tempV.y + (Math.random()-0.5) * spread,
      _tempV.z
    ).normalize();

    var m = new THREE.Mesh(ebGeo, _getEMat(col));
    m.position.copy(enemy.position).addScaledVector(dir, 3.5);
    m.quaternion.setFromUnitVectors(_yUp, dir);
    m.scale.y = Math.max(1.4, spd / 22);
    scene.add(m);
    eBullets.push({ mesh: m, dir: dir, life: 4.0, spd: spd, dmg: dmg, src: enemy });
  }

  // A campaign pilot's own gun (see FIGHT_GUNS)
  var _eOrbGeo = new THREE.SphereGeometry(1, 12, 8);
  function _fireEnemyGun(e, ud, aim) {
    var G = ud.gun, n = G.pellets || 1, col = G.col || ud.fireCol || 0xff6600;
    var spread = (ud.fireSpread || 0.22) * 0.5 * (G.spread || 1) * (ud.style && ud.style.aim ? ud.style.aim : 1);
    for (var k = 0; k < n; k++) {
      fireEnemyBullet(e, (ud.fireDmg || 15) * (G.dmg || 1), (ud.fireSpd || 45) * (G.spd || 1), col, spread + (G.cone || 0), aim);
      var b = eBullets[eBullets.length - 1];
      if (G.orb) { b.mesh.geometry = _eOrbGeo; b.mesh.scale.setScalar(G.orb); b.life = 6; }
      else if (G.scale) { b.mesh.scale.x = b.mesh.scale.z = G.scale; }
      if (G.homing) { b.homing = G.homing; b.life = 5; }
    }
    if (G.id === 'rail' || G.id === 'plasma') _flashAt(col, 2, 30, e.position, 60);
  }

  // ── Boss attack patterns ───────────────────────────────────────────────────
  function fireBossHeavyShell(boss) {
    _tempV.subVectors(camera.position, boss.position).normalize();
    var dir = new THREE.Vector3(
      _tempV.x + (Math.random()-0.5)*0.06,
      _tempV.y + (Math.random()-0.5)*0.06,
      _tempV.z
    ).normalize();
    var m = new THREE.Mesh(_bossHeavyGeo, _bossHeavyMat);
    var bigB = boss.userData.big;
    if (boss.userData.hitBoxes) { m.position.set(0, 1.5, -90); boss.localToWorld(m.position); m.scale.setScalar(bigB ? 7 : 2.2); }
    else m.position.copy(boss.position).addScaledVector(dir, 18);
    if (bigB) dir.subVectors(camera.position, m.position).normalize();
    scene.add(m);
    eBullets.push({ mesh: m, dir: dir, life: bigB ? 34 : 6, spd: bigB ? 75 : 28, dmg: 40 * BOSS_DMG_MULT });
    _flashAt(0xff2200, 6, 30, m.position, 80);
  }

  function fireBossSpread(boss) {
    _tempV.subVectors(camera.position, boss.position).normalize();
    for (var i = 0; i < 7; i++) {
      var dir = _tempV.clone().applyAxisAngle(_yUp, (i - 3) * 0.13);
      var m = new THREE.Mesh(_bossSpreadGeo, _bossSpreadMat);
      m.position.copy(boss.position).addScaledVector(dir, 18);
      scene.add(m);
      eBullets.push({ mesh: m, dir: dir, life: 5, spd: 40, dmg: 22 * BOSS_DMG_MULT });
    }
  }

  function fireBossBarrage(boss, count) {
    count = count || 10;
    boss.userData.barrageActive = true;
    boss.userData.barrageTimer  = 0;
    boss.userData.barrageCount  = count;
    boss.userData.barrageDir    = new THREE.Vector3()
      .subVectors(camera.position, boss.position).normalize();
  }

  function fireBossHomingMissile(boss) {
    _tempV.subVectors(camera.position, boss.position).normalize();
    var dir = _tempV.clone();
    var m = new THREE.Mesh(_bossHomingGeo, _bossHomingMat);
    m.position.copy(boss.position).addScaledVector(dir, 18);
    m.quaternion.setFromUnitVectors(_yUp, dir);
    scene.add(m);
    _flashAt(0x8800ff, 3, 20, m.position, 100);
    eBullets.push({ mesh: m, dir: dir, life: 8, spd: 32, dmg: 35 * BOSS_DMG_MULT, homing: true });
  }

  // ── Boss AI (called each frame from update) ────────────────────────────────
  // ── Explosion ──────────────────────────────────────────────────────────────
  function explode(pos, color, n) {
    color = color || 0xff6600; n = n || 32;
    var spread = n > 30 ? 34 : 22;

    // Debris particles — pulled from pool, returned when expired
    for (var i = 0; i < n; i++) {
      var size = n > 30 ? (0.15 + Math.random()*0.45) : (0.10 + Math.random()*0.25);
      var col  = i % 3 === 0 ? 0xffdd88 : color;
      var m    = _getPoolMesh(col, size);
      m.position.copy(pos);
      var spd = spread * (0.5 + Math.random());
      scene.add(m);
      _particle(m, (Math.random()-0.5)*spd, (Math.random()-0.5)*spd, (Math.random()-0.5)*spd, 0.35 + Math.random()*0.8, 1.15, true);
    }

    // Shockwave ring — reuses cached _ringGeo, unique material per ring (cheap)
    if (n > 8) {
      var ring = _ringPool.pop() || new THREE.Mesh(_ringGeo, new THREE.MeshBasicMaterial({
        transparent: true, side: THREE.DoubleSide, blending: THREE.AdditiveBlending, depthWrite: false,
      }));
      ring.material.color.setHex(color); ring.material.opacity = 0.85; ring.scale.setScalar(1);
      ring.position.copy(pos);
      ring.lookAt(camera.position);
      scene.add(ring);
      var maxScale = n > 30 ? 28 : 14;
      _particle(ring, 0, 0, 0, 0.45, 0.45, false).ringMaxScale = maxScale;
    }

    // Flash light
    _flashAt(color, n > 30 ? 12 : 6, 70, pos, 200);
  }

  // ── Survival wave logic ────────────────────────────────────────────────────
  function startWave() {
    levelCfg = null;
    spawnQ   = 4 + wave * 2;
    spawnCd  = 0;
    spawnInt = Math.max(0.7, 2.4 - wave * 0.12);
    showWaveMsg('WAVE  ' + wave);
  }
  function showWaveMsg(txt) {
    waveMsg.textContent = txt; waveMsg.style.opacity = '1';
    setTimeout(function() { waveMsg.style.opacity = '0'; }, 2400);
  }

  // ── Campaign level logic ───────────────────────────────────────────────────
  function startCampaignLevel(lvl) {
    campaignLevel    = lvl;
    gameMode         = 'campaign';
    levelChipsEarned = 0;
    wave             = lvl; // wave used in damage formula

    // Reset scene
    homeEl.style.display      = 'none';
    goEl.style.display        = 'none';
    pauseEl.style.display     = 'none';
    lvlcompEl.style.display   = 'none';
    victoryEl.style.display   = 'none';
    campaignEl.style.display  = 'none';
    loreEl.style.display      = 'none';
    hudEl.style.display       = 'block';
    crosshair.style.display   = 'block';

    score = 0; kills = 0;
    _prepPlayerForRun(); heat = 0; overheated = false; fireCd = 0;
    waveTimer = 0; mouseDx = 0; mouseDy = 0;
    missileAmmo = MAX_MISSILES; reloadTimer = 0; lockTarget = null; lockTimer = 0; lockAcquired = false;
    venomCharges = MAX_VENOM_CHARGES; venomRechargeTimer = 0;
    burstQueue = [];
    bossRef = null;
    bossHpWrap.style.display = 'none';

    camera.position.set(0, 0, 0);
    camera.quaternion.set(0, 0, 0, 1); _resetFlight();

    enemies.concat(pBullets).concat(eBullets).concat(particles).forEach(function(o) {
      var m = o.mesh || o; if (m.parent) m.parent.remove(m);
    });
    enemies = []; pBullets = []; eBullets = []; particles = [];

    _l200.cleanup();
    if (lvl === CAMPAIGN_MAX) {
      // The last mission runs its own phases (see _l200)
      levelCfg = null;
      spawnQ = 0;
    } else {
      levelCfg = getLevelConfig(lvl);
      var _fit = _shipFit();                        // tougher ship, tougher opponent
      levelCfg.fitR = _fit.r;
      levelCfg.hp = Math.round(levelCfg.hp * _fit.hp);
      levelCfg.fireDmg = Math.round(levelCfg.fireDmg * _fit.dmg);
      spawnQ   = 1;   // always 1 — campaign is 1v1
      spawnCd  = 0.4; // slight delay so the message shows first
      spawnInt = 999;
      showWaveMsg('LVL ' + lvl + '  —  ' + levelCfg.tierName);
      (function(st, gn) {
        setTimeout(function() {
          if (gameState !== 'playing' || gameMode !== 'campaign' || campaignLevel !== lvl) return;
          _acx.callout(st.name + ' · ' + gn.name, 'kill');
          _acx.radio('OVERWATCH', 'Bandit profile: ' + st.name.toLowerCase() + ', ' + st.desc + '. Packing ' + gn.name.toLowerCase() + '.', true);
        }, 1500);
      }(levelCfg.style, levelCfg.gun));
    }

    gameState = 'playing';
    refreshHUD(); refreshMissileHUD(); refreshVenomHUD();
    showTouchControls();
    try { document.body.requestPointerLock(); } catch(e) {}
    if (lvl === CAMPAIGN_MAX) _l200.start();
  }

  function levelComplete() {
    _sfxLevelComplete();
    gameState = 'levelcomplete';
    hideTouchControls(); _releaseTriggers();
    try { document.exitPointerLock(); } catch(e) {}

    if (campaignLevel > campaignBestLevel) {
      campaignBestLevel = campaignLevel;
      saveProgress();
    }

    var bonus = levelCfg ? levelCfg.reward : 0;
    chips += bonus;
    levelChipsEarned += bonus;
    saveProgress();

    var defeatedName = levelCfg ? levelCfg.tierName : 'ENEMY';
    lcLevelEl.textContent = 'LEVEL ' + campaignLevel + ' — ' + defeatedName + ' DEFEATED';
    lcChipsEl.textContent = '+' + levelChipsEarned.toLocaleString() + ' CHIPS';
    lcTotalEl.textContent = 'TOTAL CHIPS: ' + chips.toLocaleString();
    lvlcompEl.style.display = 'flex';
  }

  function nextCampaignLevel() {
    lvlcompEl.style.display = 'none';
    startCampaignLevel(campaignLevel + 1);
  }

  // ── The Aegis finisher ─────────────────────────────────────────────────────
  // When the Aegis's hull hits zero it stops fighting and a prompt appears.
  // The cutscene (~24 s) then plays in three acts:
  //   1. Outside, on the real Aegis: your ship fires the final shot, the round
  //      punches a burning breach in the hull, explosions chain along the ship.
  //   2. You dive through the breach and race down a burning interior corridor
  //      (alarm lights, sparking conduits, blasts) into the core chamber and
  //      slam the ship down.
  //   3. The pilot jumps out, runs to the power core and rips it out; the
  //      chamber dies around them. Fade to white, then the victory screen.
  // Acts 2–3 use a set built far below the battle; act 1 uses the boss itself.
  var _finisher = (function() {
    var O = new THREE.Vector3(0, -20000, 0);
    var FLOOR = -18, LEN = 23.6, INSIDE = 6.8;
    var phase = 'off', t = 0, boss = null, set = [], held = [], root = null, saved = null, inside = false;
    var cam = null, ship = null, shipOut = null, bolt = null, breachFx = null, canopy = null, pilot = null, core = null;
    var rings = [], conduits = [], wallMats = [], alarmMats = [];
    var socket = new THREE.Vector3(), tv = new THREE.Vector3(), tl = new THREE.Vector3(), tw = new THREE.Vector3();
    var B = new THREE.Vector3(), N = new THREE.Vector3(), U = new THREE.Vector3(), F = new THREE.Vector3();
    var dom = null, subIdx = -1, lastSpark = 0, lastBoom = 0, lastFire = 0, shake = 0, conduitBlown = 0, impactDone = false, skid = false;
    var SUBS = [
      [2.2, 4.6, 'THE AEGIS', 'Hull breach. Hull bre— Arden, stop!'],
      [7.2, 9.6, 'OVERWATCH · MIRA SOL', "You're inside it! The core's dead ahead!"],
      [12.4, 15.0, 'THE AEGIS', 'Arden. Stop. I can give you your brother back.'],
      [15.2, 17.4, 'KAI ARDEN · RECORDER', '…be unpredictable. Love you, kid.'],
      [17.8, 19.0, 'THE AEGIS', 'Arden—'],
      [19.6, 22.4, 'OVERWATCH · MIRA SOL', "Core's out. It's over. Come home."]
    ];

    function E(id) { return document.getElementById(id); }
    function ease(x) { x = Math.max(0, Math.min(1, x)); return x * x * (3 - 2 * x); }
    function seg(a, b) { return ease((t - a) / (b - a)); }
    function lin(a, b) { return Math.max(0, Math.min(1, (t - a) / (b - a))); }
    function add(o) { root.add(o); return o; }
    function std(c, e, ei) { return new THREE.MeshStandardMaterial({ color: c, emissive: e || 0, emissiveIntensity: ei || 0, roughness: 0.6, metalness: 0.5 }); }
    function darkShip() {
      var g = buildShipFromBuild(build, 0xc0392b, skin).group;
      g.traverse(function(o) {                         // own darker materials (shared ones bloom to white)
        if (o.isMesh && o.material && o.material.isMeshStandardMaterial) { o.material = o.material.clone(); o.material.color.multiplyScalar(0.55); }
      });
      return g;
    }

    function buildPilot() {
      var g = new THREE.Group(), suit = std(0x2b3340), dark = std(0x15181d), visor = std(0x221a10, 0xffb347, 0.9);
      function part(geo, mat, x, y, z) { var m = new THREE.Mesh(geo, mat); m.position.set(x, y, z); g.add(m); return m; }
      part(new THREE.CylinderGeometry(0.26, 0.22, 0.7, 10), suit, 0, 1.05, 0);
      part(new THREE.BoxGeometry(0.36, 0.42, 0.16), dark, 0, 1.08, -0.2);
      part(new THREE.SphereGeometry(0.2, 14, 10), suit, 0, 1.6, 0);
      var v = part(new THREE.SphereGeometry(0.15, 14, 8, 0, Math.PI * 2, 0, Math.PI / 2.2), visor, 0, 1.61, 0.08);
      v.rotation.x = Math.PI / 2;
      function limb(len, w, x, y) {
        var pivot = new THREE.Group(); pivot.position.set(x, y, 0); g.add(pivot);
        var m = new THREE.Mesh(new THREE.BoxGeometry(w, len, w), suit); m.position.y = -len / 2; pivot.add(m);
        return pivot;
      }
      g.userData = { armL: limb(0.6, 0.11, -0.33, 1.36), armR: limb(0.6, 0.11, 0.33, 1.36),
                     legL: limb(0.72, 0.14, -0.12, 0.72), legR: limb(0.72, 0.14, 0.12, 0.72) };
      return g;
    }

    // ── Act 1 set dressing: your ship outside, the round, the breach ──
    function buildOutside() {
      // Breach point on the Aegis's flank, its outward normal, the ship's up and forward
      B.set(12.1, 0, -28); boss.localToWorld(B);   // spine flank, ahead of the sponsons
      N.set(1, 0, 0).applyQuaternion(boss.quaternion).normalize();
      U.set(0, 1, 0).applyQuaternion(boss.quaternion).normalize();
      F.set(0, 0, -1).applyQuaternion(boss.quaternion).normalize();
      shipOut = darkShip(); scene.add(shipOut); set.push(shipOut);
      bolt = new THREE.Mesh(new THREE.CylinderGeometry(0.7, 0.7, 9, 10), new THREE.MeshBasicMaterial({ color: 0xffe0b0 }));
      bolt.visible = false; scene.add(bolt); set.push(bolt);
      // The breach: a scorched hole with a molten rim, facing out of the hull
      breachFx = new THREE.Group();
      var hole = new THREE.Mesh(new THREE.CircleGeometry(11.5, 24), new THREE.MeshBasicMaterial({ color: 0x050302 }));
      var rim = new THREE.Mesh(new THREE.TorusGeometry(11.5, 1.8, 8, 30), std(0x2a0a02, 0xff6a1a, 2.2));
      var inner = new THREE.Mesh(new THREE.CircleGeometry(7.5, 20), new THREE.MeshBasicMaterial({ color: 0xff8a3a, transparent: true, opacity: 0.35 }));
      inner.position.z = -0.5;
      breachFx.add(hole, rim, inner);
      breachFx.position.copy(B).addScaledVector(N, 1.2);
      breachFx.lookAt(tw.copy(B).addScaledVector(N, 10));
      breachFx.visible = false; scene.add(breachFx); set.push(breachFx);
    }
    function shipOutPos(out) {
      // 340 m out to the hole, slow at first, then diving in hard
      var k = lin(0, INSIDE), d = 340 * (1 - Math.pow(k, 2.2));
      return out.copy(B).addScaledVector(N, d).addScaledVector(U, 14 * (1 - k)).addScaledVector(F, 30 * (1 - k));
    }

    // ── Acts 2–3: corridor + core chamber, far below the battle ──
    function buildInside() {
      root = new THREE.Group(); root.position.copy(O); scene.add(root); set.push(root);
      var alarm = std(0x200404, 0xff2a1a, 1.5); alarmMats.push(alarm);
      // Corridor: runs along +z from the chamber wall (z = 46) out to z = 440
      var cw = std(0x1d2127); cw.side = THREE.BackSide;
      var cor = add(new THREE.Mesh(new THREE.BoxGeometry(26, 18, 400), cw)); cor.position.set(0, FLOOR + 9, 246);
      for (var z = 60; z < 440; z += 22) {
        var rib = std(0x2a3038);
        [[0, FLOOR + 17.6, 26, 0.8], [0, FLOOR + 0.4, 26, 0.8]].forEach(function(r) { var m = add(new THREE.Mesh(new THREE.BoxGeometry(r[2], r[3], 1.6), rib)); m.position.set(r[0], r[1], z); });
        [-12.6, 12.6].forEach(function(x) {
          var post = add(new THREE.Mesh(new THREE.BoxGeometry(0.8, 18, 1.6), rib)); post.position.set(x, FLOOR + 9, z);
          var lamp = add(new THREE.Mesh(new THREE.BoxGeometry(0.4, 1.4, 6), alarm)); lamp.position.set(x * 0.98, FLOOR + 13, z + 11);
        });
      }
      // Chamber: a ringed cylinder with a gap where the corridor comes in
      var wall = std(0x1f242b); wall.side = THREE.BackSide;
      add(new THREE.Mesh(new THREE.CylinderGeometry(46, 46, 44, 40, 1, true, 0.32, Math.PI * 2 - 0.64), wall)).position.y = 4;
      var floor = add(new THREE.Mesh(new THREE.CircleGeometry(46, 40), std(0x23272d)));
      floor.rotation.x = -Math.PI / 2; floor.position.y = FLOOR;
      var ceil = add(new THREE.Mesh(new THREE.CircleGeometry(46, 40), std(0x0e1013)));
      ceil.rotation.x = Math.PI / 2; ceil.position.y = 26;
      for (var r = 0; r < 4; r++) {
        var m = r % 2 ? std(0x111111, 0x2a8cff, 1.2) : alarm;
        if (r % 2) wallMats.push(m);
        var ring = add(new THREE.Mesh(new THREE.TorusGeometry(45.5, 0.35, 6, 64), m));
        ring.rotation.x = Math.PI / 2; ring.position.y = FLOOR + 6 + r * 9;
      }
      var ped = add(new THREE.Mesh(new THREE.CylinderGeometry(0.7, 1.1, 1.1, 14), std(0x2a2f36)));
      ped.position.y = FLOOR + 0.55;
      socket.set(0, FLOOR + 1.95, 0).add(O);
      core = add(new THREE.Mesh(new THREE.IcosahedronGeometry(0.55, 1), std(0x88ffff, 0x9ff6ff, 2.4)));
      core.position.copy(socket).sub(O);
      for (var k = 0; k < 3; k++) {
        var rm = std(0x223344, 0x4fd6ff, 1.4); wallMats.push(rm);
        var band = add(new THREE.Mesh(new THREE.TorusGeometry(0.95 + k * 0.28, 0.05, 6, 40), rm));
        band.position.copy(core.position); band.userData.spin = 0.9 + k * 0.5; band.rotation.x = k * 0.9;
        rings.push(band);
      }
      var hub = add(new THREE.Mesh(new THREE.CylinderGeometry(1.6, 1.6, 1.2, 16), std(0x22262c))); hub.position.set(0, FLOOR + 12, 0);
      var feedM = std(0x1a2a33, 0x3fb8ff, 1.0); wallMats.push(feedM);
      var feed = add(new THREE.Mesh(new THREE.CylinderGeometry(0.18, 0.18, 9.4, 8), feedM)); feed.position.set(0, FLOOR + 7.0, 0);
      for (var c = 0; c < 6; c++) {
        var a = c / 6 * Math.PI * 2, cm = std(0x1a2a33, 0x3fb8ff, 1.0); wallMats.push(cm);
        var cd = add(new THREE.Mesh(new THREE.CylinderGeometry(0.28, 0.28, 44, 6), cm));
        cd.position.set(Math.cos(a) * 23, FLOOR + 12, Math.sin(a) * 23); cd.rotation.z = Math.PI / 2; cd.rotation.y = -a;
        conduits.push(cd);
      }
      ship = darkShip(); add(ship);
      canopy = new THREE.Mesh(new THREE.SphereGeometry(0.55, 14, 10, 0, Math.PI * 2, 0, Math.PI / 2),
        new THREE.MeshStandardMaterial({ color: 0x88aacc, transparent: true, opacity: 0.45, roughness: 0.1, metalness: 0.3 }));
      canopy.position.set(0, 0.55, 0.6); ship.add(canopy);
      pilot = buildPilot(); add(pilot); pilot.visible = false;
      // A closed, lit room: bloom like the planet maps, the outside sun dimmed;
      // core light + a flashing red alarm light, borrowed from the flash pool
      saved = { bt: bloomPass ? bloomPass.threshold : 0, bs: bloomPass ? bloomPass.strength : 0, sun: _sunRefs ? _sunRefs.light.intensity : 0 };
      if (bloomPass) { bloomPass.threshold = 0.82; bloomPass.strength = 0.85; }
      if (_sunRefs) _sunRefs.light.intensity = 0.35;
      var l1 = _holdLight(0x9ff6ff, 2.2, 60), l2 = _holdLight(0xff2a1a, 1.2, 160);
      if (l1) { l1.position.copy(socket); held.push(l1); }
      if (l2) { held.push(l2); }
    }

    function clearSet() {
      set.forEach(function(o) { scene.remove(o); o.traverse(function(c) { if (c.geometry) c.geometry.dispose(); if (c.material) c.material.dispose(); }); });
      set = []; rings = []; conduits = []; wallMats = []; alarmMats = []; root = null;
      held.forEach(_releaseLight); held = [];
      if (saved) {
        if (bloomPass) { bloomPass.threshold = saved.bt; bloomPass.strength = saved.bs; }
        if (_sunRefs) _sunRefs.light.intensity = saved.sun;
        saved = null;
      }
    }

    function aimW(px, py, pz, tx, ty, tz) {      // camera in world coordinates
      cam.position.set(px, py, pz);
      if (shake > 0) cam.position.add(tv.set((Math.random() - 0.5) * shake, (Math.random() - 0.5) * shake, (Math.random() - 0.5) * shake));
      cam.lookAt(tl.set(tx, ty, tz));
    }
    function look(px, py, pz, tx, ty, tz) { aimW(px + O.x, py + O.y, pz + O.z, tx + O.x, ty + O.y, tz + O.z); }   // set-local
    function sparks(pos, col, n, spd) {
      spd = spd || 9;
      for (var i = 0; i < n; i++) {
        var m = _getPoolMesh(i % 3 ? col : 0xffffff, 0.035 + Math.random() * 0.06);
        m.position.copy(pos); scene.add(m);
        _particle(m, (Math.random() - 0.5) * spd, Math.random() * spd * 0.7 - 1, (Math.random() - 0.5) * spd, 0.25 + Math.random() * 0.45, 0.7, true);
      }
    }
    function walk(phaseT, amp, rate) {
      var u = pilot.userData, s = Math.sin(phaseT * (rate || 7)) * amp;
      u.legL.rotation.x = s; u.legR.rotation.x = -s; u.armL.rotation.x = -s * 0.7; u.armR.rotation.x = s * 0.7;
    }

    // ── Act 1: the final shot and the breach ──
    function outside(dt) {
      var sp = shipOutPos(tw);
      shipOut.position.copy(sp);
      shipOut.lookAt(B);
      shipOut.rotateZ(Math.sin(t * 1.3) * 0.15);
      // the final round: fired at 1.0 s, lands at 1.7 s
      if (t >= 1.0 && t < 1.7) {
        if (!bolt.visible) { bolt.visible = true; _sfxMissile(); _flashAt(0xffc070, 8, 60, sp, 150); }
        var k = (t - 1.0) / 0.7;
        bolt.position.copy(sp).lerp(B, k);
        bolt.quaternion.setFromUnitVectors(_yUp, tv.subVectors(B, sp).normalize());
      }
      if (t >= 1.7 && !impactDone) {
        impactDone = true; bolt.visible = false; breachFx.visible = true; shake = 2.2;
        for (var i = 0; i < 3; i++) explode(tv.copy(B).addScaledVector(N, 3 + i * 4), i ? 0xffa040 : 0xffffff, 60);
        _flashAt(0xffa040, 14, 260, B, 500);
        _sfxExplosion(true); _buzz(60);
      }
      // the breach burns; explosions ripple along the hull
      if (impactDone && t - lastFire > 0.14) { lastFire = t; explode(tv.copy(B).addScaledVector(N, 2 + Math.random() * 3).addScaledVector(U, (Math.random() - 0.5) * 12), 0xff7a2a, 14); }
      if (impactDone && t < 6.2 && t - lastBoom > 0.32) {
        lastBoom = t;
        tv.set((Math.random() < 0.5 ? -1 : 1) * 14.5, 2 + Math.random() * 7, -50 + Math.random() * 110); boss.localToWorld(tv);
        explode(tv, Math.random() < 0.5 ? 0xff6a2a : 0xffc070, 40);
        _flashAt(0xff6a2a, 6, 160, tv, 200);
        shake = Math.max(shake, 0.6);
      }
      // cameras
      if (t < 2.4) {                                    // over your shoulder: the shot
        tl.copy(sp).addScaledVector(N, 16).addScaledVector(U, 5);
        aimW(tl.x, tl.y, tl.z, B.x, B.y, B.z);
      } else if (t < 4.8) {                             // wide: the whole ship burning
        tl.copy(B).addScaledVector(N, 230).addScaledVector(F, -190).addScaledVector(U, 80);
        aimW(tl.x, tl.y, tl.z, B.x + F.x * 40, B.y, B.z + F.z * 40);
      } else {                                          // chase: diving into the hole
        tl.copy(sp).addScaledVector(N, 11).addScaledVector(U, 3.2);
        aimW(tl.x, tl.y, tl.z, B.x, B.y, B.z);
        shake = Math.max(shake, 0.35 + (t - 4.8) * 0.4);
      }
    }

    // ── Acts 2–3: the corridor, the landing, the core ──
    function insideFrame(dt) {
      var flash = 0.5 + 0.5 * Math.sin(t * 9);
      alarmMats.forEach(function(m) { m.emissiveIntensity = 0.4 + flash * 2.2; });
      if (held[1]) { held[1].intensity = 0.5 + flash * 1.6; held[1].position.copy(O).add(tv.set(0, 14, t < 11 ? 90 : 18)); }
      rings.forEach(function(r) {
        r.rotation.y += dt * r.userData.spin * (t < 18 ? 1 : 4);                  // whip up as the core tears free...
        var cs = 1 - seg(17.9, 18.9); r.scale.setScalar(Math.max(0.001, cs)); r.visible = cs > 0.01;   // ...then collapse
      });
      var pulse = 1.6 + Math.sin(t * (t < 14.6 ? 5 : 15)) * 0.5;

      // Ship: race down the corridor (z 440 -> 70), then drop and skid to a stop by the core
      var Lx = 3, Ly = FLOOR + 1.1, Lz = 24, sx, sy, sz, roll = 0;
      if (t < 9.9) {
        var k = lin(INSIDE, 9.9);
        sz = 440 - 370 * k; sx = Math.sin(t * 2.2) * 3.5; sy = FLOOR + 9 + Math.sin(t * 3.1) * 1.2; roll = Math.cos(t * 2.2) * 0.35;
      } else {
        var d = seg(9.9, 11.0);
        sz = 70 + (Lz - 70) * d; sx = Lx * d; sy = FLOOR + 9 + (Ly - FLOOR - 9) * Math.min(1, d * 1.6);
        if (d > 0.35 && d < 0.98) {                       // belly on the deck: skid sparks
          skid = true;
          if (t - lastSpark > 0.03) { lastSpark = t; sparks(tv.set(sx, FLOOR + 0.2, sz + 2).add(O), 0xffb347, 10, 14); }
          shake = Math.max(shake, 0.7);
        }
      }
      ship.position.set(sx, sy, sz);
      ship.rotation.set(0, Math.PI, roll);             // model nose is +Z; fly toward -z
      // Corridor: sparking conduits and blasts as you pass
      if (t < 9.9 && t - lastBoom > 0.22) {
        lastBoom = t;
        tv.set((Math.random() < 0.5 ? -1 : 1) * 12, FLOOR + 3 + Math.random() * 12, sz - 30 - Math.random() * 60).add(O);
        explode(tv, Math.random() < 0.5 ? 0xff6a2a : 0xffc070, 18);
        _flashAt(0xff6a2a, 4, 50, tv, 160);
      }
      if (t < 9.9 && t - lastSpark > 0.05) { lastSpark = t; sparks(tv.set((Math.random() - 0.5) * 22, FLOOR + 17, sz - 20 - Math.random() * 40).add(O), 0x9ff6ff, 6, 6); }

      // Pilot: canopy pops, jump down, run to the core
      canopy.rotation.x = -1.4 * seg(11.1, 11.5);
      if (t >= 11.3) pilot.visible = true;
      var cx = socket.x - O.x, cz = socket.z - O.z;
      var c0 = [Lx, Ly + 0.1, Lz], c1 = [Lx, Ly + 1.0, Lz], f0 = [Lx + 2.6, FLOOR, Lz - 0.6], st = [cx + 0.9, FLOOR, cz + 1.5];
      var climb = seg(11.3, 11.7), hop = seg(11.7, 12.2), run = seg(12.2, 14.6), px, py, pz;
      if (t < 11.7)      { px = c0[0]; pz = c0[2]; py = c0[1] + (c1[1] - c0[1]) * climb; }
      else if (t < 12.2) { px = c1[0] + (f0[0] - c1[0]) * hop; pz = c1[2] + (f0[2] - c1[2]) * hop; py = c1[1] + (f0[1] - c1[1]) * hop + Math.sin(hop * Math.PI) * 0.9; }
      else               { px = f0[0] + (st[0] - f0[0]) * run; pz = f0[2] + (st[2] - f0[2]) * run; py = FLOOR + Math.abs(Math.sin(t * 11)) * 0.08 * (run < 1 ? 1 : 0); }
      pilot.position.set(px, py, pz);
      pilot.lookAt(tl.copy(socket).setY(py + O.y));
      if (t >= 12.2 && t < 14.6) walk(t, 0.85, 11);
      if (t >= 14.6) {
        var reach = seg(14.6, 15.2);
        pilot.userData.armL.rotation.x = pilot.userData.armR.rotation.x = -2.6 * reach;
        pilot.userData.legL.rotation.x = pilot.userData.legR.rotation.x = 0;
      }

      // The rip (17.6 s): sparks, conduits blow, the chamber dies
      var rip = seg(17.6, 18.8);
      core.position.copy(socket).sub(O).add(tl.set(0.75, 0.05, 1.1).multiplyScalar(rip));
      if (t >= 17.6 && t < 19.6) {
        if (t - lastSpark > 0.05) { lastSpark = t; sparks(tl.copy(core.position).add(O).add(tv.set((Math.random() - 0.5) * 0.8, (Math.random() - 0.5) * 0.8, (Math.random() - 0.5) * 0.8)), Math.random() < 0.5 ? 0x9ff6ff : 0xffb347, 16); }
        if (t < 17.75) { shake = 1.0; _sfxExplosion(true); _buzz(80); }
      }
      var nBlown = t < 18.2 ? 0 : Math.min(conduits.length, Math.floor((t - 18.2) / 0.26) + 1);
      while (conduitBlown < nBlown) {
        var cdm = conduits[conduitBlown++];
        cdm.material.emissiveIntensity = 0;
        sparks(tl.copy(cdm.position).add(O), 0xff6a2a, 40, 12);
        _flashAt(0xff6a2a, 3, 40, tl, 220);
        shake = Math.max(shake, 0.5);
      }
      var dark = seg(18.0, 20.4);
      wallMats.forEach(function(m) { if (m.emissiveIntensity > 0) m.emissiveIntensity = Math.max(0, m.emissiveIntensity * (1 - dark * 0.06)); });
      core.material.emissiveIntensity = t < 17.6 ? pulse : Math.max(0.35, 2.4 * (1 - dark * 0.8));
      if (held[0]) { held[0].intensity = t < 17.6 ? 1.6 + pulse * 0.4 : Math.max(0.3, 2.6 * (1 - dark)); held[0].position.copy(core.position).add(O); }
      if (t >= 19.4) core.position.copy(pilot.position).add(tl.set(0, 2.25, 0.1));
      core.rotation.y += dt * (t < 18 ? 1.4 : 0.4); core.rotation.x += dt * 0.6;

      // Cameras
      if (t < 9.9) {                                     // chase down the corridor
        look(sx * 0.7, sy + 3.4, sz + 13, sx * 0.4, sy + 1, sz - 40);
        shake = Math.max(shake, 0.25);
      } else if (t < 11.2) {                             // from the chamber: the ship skids in
        look(sx - 9, FLOOR + 2.6, sz - 7, sx, sy + 0.3, sz);
      } else if (t < 12.2) {                             // the pilot bails out
        look(Lx + 7, Ly + 3.5, Lz + 6, px, py + 1.1, pz);
      } else if (t < 14.6) {                             // running at the core through the alarms
        var bx = px - (cx - px) * 0.35, bz = pz - (cz - pz) * 0.35;
        look(bx + 2.2, FLOOR + 2.4, bz + 3, cx, FLOOR + 1.8, cz);
      } else if (t < 17.6) {                             // hands on the core
        look(cx + 4.2, FLOOR + 2.2, cz + 4.4, cx + 0.6, FLOOR + 1.7, cz + 0.6);
      } else if (t < 19.4) {                             // the rip
        look(cx + 5.5, FLOOR + 2.6, cz + 5.2, cx + 0.7, FLOOR + 1.6, cz + 0.8);
      } else {                                           // holding the dying core up in the dark
        look(px + 6.5, FLOOR + 0.9, pz + 7.5, px, FLOOR + 1.9, pz);
      }
    }

    function frame(dt) {
      shake = Math.max(0, shake - dt * 2.2);
      if (!inside && t >= INSIDE) { inside = true; buildInside(); }
      if (!inside) outside(dt); else insideFrame(dt);
      // Fades: in from black, a white flash through the breach, out to white
      var op = 0, col = '#000';
      if (t < 0.6) op = 1 - t / 0.6;
      else if (t > INSIDE - 0.25 && t < INSIDE + 0.35) { col = '#fff'; op = 1 - Math.abs(t - INSIDE) / 0.35; }
      else if (t > LEN - 1.2) { col = '#fff'; op = Math.min(1, (t - (LEN - 1.2)) / 1.0); }
      dom.fade.style.background = col; dom.fade.style.opacity = String(Math.max(0, op));
      var si = -1;
      for (var i = 0; i < SUBS.length; i++) if (t >= SUBS[i][0] && t < SUBS[i][1]) si = i;
      if (si !== subIdx) {
        subIdx = si;
        dom.sub.innerHTML = si < 0 ? '' : '<b>' + SUBS[si][2] + '</b>' + _esc(SUBS[si][3]);
        dom.sub.style.opacity = si < 0 ? '0' : '1';
      }
      dom.skip.style.display = t > 1.5 && t < LEN - 1.2 ? '' : 'none';
    }

    function finish() {
      phase = 'off';
      clearSet();
      dom.overlay.style.display = 'none'; dom.fade.style.opacity = '0';
      if (boss) {
        var i = enemies.indexOf(boss);
        if (i >= 0) enemies.splice(i, 1);
        _clearBossBeams(boss); _lastBoss = null;
        disposeGroup(boss); scene.remove(boss);
      }
      boss = null; bossRef = null; bossHpWrap.style.display = 'none';
      score += 50000; chips += 5000; kills++;
      saveProgress();
      gameState = 'playing';
      triggerVictory();
    }

    function initDom() {
      if (dom) return;
      dom = { prompt: E('fin-prompt'), overlay: E('fin-overlay'), sub: E('fin-sub'), skip: E('fin-skip'), fade: E('fin-fade') };
      E('fin-go').addEventListener('click', start);
      E('fin-go').addEventListener('touchstart', function(e) { e.preventDefault(); start(); }, { passive: false });
      dom.skip.addEventListener('click', function() { if (phase === 'movie') t = Math.max(t, LEN - 1.3); });
      document.addEventListener('keydown', function(e) {
        if (phase === 'prompt' && (e.code === 'KeyF' || e.code === 'Enter' || e.code === 'Space')) { e.preventDefault(); start(); }
        else if (phase === 'movie' && e.code === 'Escape' && t > 1.5) t = Math.max(t, LEN - 1.3);
      });
    }

    function prompt(e) {
      if (phase !== 'off') return;
      initDom();
      boss = e; e.userData.hp = 0;
      phase = 'prompt'; gameState = 'finisher';
      _releaseTriggers(); hideTouchControls();
      hudEl.style.display = 'none'; crosshair.style.display = 'none'; bossHpWrap.style.display = 'none';
      eBullets.forEach(function(b) { scene.remove(b.mesh); }); eBullets = [];
      if (e.userData.emitters) e.userData.emitters.forEach(function(em) { em.state = 'idle'; em.aim.visible = em.core.visible = em.glow.visible = false; });
      try { document.exitPointerLock(); } catch (err) {}
      dom.prompt.style.display = 'flex';
      _sfxExplosion(true);
    }
    function start() {
      if (phase !== 'prompt') return;
      dom.prompt.style.display = 'none';
      cam = new THREE.PerspectiveCamera(55, window.innerWidth / window.innerHeight, 0.1, 3000);
      inside = false; impactDone = false; skid = false;
      t = 0; subIdx = -1; lastSpark = lastBoom = lastFire = 0; shake = 0; conduitBlown = 0;
      buildOutside();
      dom.sub.innerHTML = ''; dom.sub.style.opacity = '0';
      dom.overlay.style.display = 'block';
      phase = 'movie';
      _buzz(40);
    }
    function tick(dt) {
      if (phase !== 'movie') return;
      t += dt;
      frame(dt);
      _tickParticles(dt);            // the main update is paused during the cutscene
      if (t >= LEN) finish();
    }
    return {
      prompt: prompt, tick: tick,
      camera: function() { return phase === 'movie' ? cam : null; },
      active: function() { return phase !== 'off'; },
      _skipTo: function(x) { if (phase !== 'movie') return; if (x >= INSIDE && !inside) { inside = true; buildInside(); } t = x; },
      _phase: function() { return phase; }, _t: function() { return t; }
    };
  }());

  // ── Level 200: the last mission ────────────────────────────────────────────
  // dread    You kill the Syndicate Dreadnought (normal flight, boss fight)
  // capture  Guard ships close in, "You really thought this was our flagship?", the HUD dies
  // interro  An interrogation room in the Syndicate outpost: you say nothing, he swings, you catch it
  // brawl    A fist fight: the flight controls become boxing controls
  // kick     You kick him away, take his keycard and run for your fighter
  // escape   A dogfight against the outpost guards INSIDE the outpost, out through the blast doors
  // aegis    Outside waits the real Aegis, town-sized; only a small exhaust vent on its top deck is weak
  // Dying in a phase restarts that phase (RETRY), not the whole level.
  var _l200 = (function() {
    var phase = 'off', t = 0, checkpoint = 'dread', resume = false;
    var ROOM = new THREE.Vector3(0, -30000, 0);
    var cam = null, set = [], lights = [], ui = null, ships = [], timers = [];
    var subUntil = 0, actionWanted = null, lastTrig = [false, false], edgeL = false, edgeR = false;
    // brawl state
    var B = null, guard = null, fists = null, table = null, door = null, lamp = null;
    // outpost state
    var OP = { hw: 78, hh: 40, z0: 690, z1: -700, door1: 150 }, op = null;
    var tv = new THREE.Vector3(), tw = new THREE.Vector3(), tq = new THREE.Quaternion(), ZAX = new THREE.Vector3(0, 0, 1);
    var savedFar = 0, ARENA_BASE = ARENA_R;

    function E(id) { return document.getElementById(id); }
    function std(c, e, ei, rough) { return new THREE.MeshStandardMaterial({ color: c, emissive: e || 0, emissiveIntensity: ei || 0, roughness: rough == null ? 0.75 : rough, metalness: 0.3 }); }
    function later(ms, fn) { var id = setTimeout(function() { timers.splice(timers.indexOf(id), 1); fn(); }, ms); timers.push(id); }
    function onScene(o) { scene.add(o); set.push(o); return o; }

    // ── Overlay: subtitles, fades, prompts, fight bars ──
    function initUi() {
      if (ui) return;
      var d = document.createElement('div'); d.id = 'l2-ui';
      d.innerHTML = '<div id="l2-fade"></div><div id="l2-red"></div><div id="l2-sub"></div>' +
        '<button id="l2-act"></button><div id="l2-tell"></div>' +
        '<div id="l2-bars"><div class="l2-bar"><span>YOU</span><i><b id="l2-php"></b></i></div>' +
        '<div class="l2-bar l2-g"><span>GUARD</span><i><b id="l2-ghp"></b></i></div></div>' +
        '<div id="l2-help"></div><div id="l2-pop"></div><div id="l2-ctrl"></div>';
      document.body.appendChild(d);
      ui = { root: d, fade: E('l2-fade'), red: E('l2-red'), sub: E('l2-sub'), act: E('l2-act'), tell: E('l2-tell'),
             bars: E('l2-bars'), php: E('l2-php'), ghp: E('l2-ghp'), help: E('l2-help'), pop: E('l2-pop'), ctrl: E('l2-ctrl') };
      function act(e) { if (e) e.preventDefault(); if (actionWanted) { var f = actionWanted; actionWanted = null; ui.act.style.display = 'none'; f(); } }
      ui.act.addEventListener('click', act);
      ui.act.addEventListener('touchstart', act, { passive: false });
      document.addEventListener('keydown', function(e) {
        if (phase === 'off' || gameState !== 'playing') return;
        if (e.code === 'KeyF' || e.code === 'Space' || e.code === 'Enter') { if (actionWanted) { e.preventDefault(); act(); } }
      });
    }
    function sub(who, line, secs) {
      ui.sub.innerHTML = who ? '<b>' + _esc(who) + '</b>' + _esc(line) : '';
      ui.sub.style.opacity = who ? '1' : '0';
      subUntil = who ? t + (secs || 3) : 0;
    }
    function fade(op, col, ms) {
      ui.fade.style.transition = 'opacity ' + (ms == null ? 600 : ms) + 'ms';
      ui.fade.style.background = col || '#000'; ui.fade.style.opacity = String(op);
    }
    function ask(label, fn) { _trigTap[0] = _trigTap[1] = false; actionWanted = fn; ui.act.innerHTML = label; ui.act.style.display = 'block'; }
    function pop(txt, cls) { ui.pop.textContent = txt; ui.pop.className = 'show ' + (cls || ''); clearTimeout(pop._t); pop._t = setTimeout(function() { ui.pop.className = ''; }, 700); }
    function hurtFlash(k) { ui.red.style.transition = 'none'; ui.red.style.opacity = String(k || 0.7); setTimeout(function() { ui.red.style.transition = 'opacity 500ms'; ui.red.style.opacity = '0'; }, 40); }

    // ── Shared cleanup ──
    // Indoors (the room, the outpost) the space-tuned bloom turns every lit wall white
    var _bloomSaved = null;
    function indoorBloom(on) {
      if (!bloomPass) return;
      if (on && !_bloomSaved) { _bloomSaved = { t: bloomPass.threshold, s: bloomPass.strength }; bloomPass.threshold = 0.92; bloomPass.strength = 0.45; }
      else if (!on && _bloomSaved) { bloomPass.threshold = _bloomSaved.t; bloomPass.strength = _bloomSaved.s; _bloomSaved = null; }
    }
    function clearSet() {
      set.forEach(function(o) { scene.remove(o); disposeGroup(o); }); set = [];
      lights.forEach(function(l) { scene.remove(l); }); lights = [];
      ships = []; guard = fists = table = door = lamp = null; op = null;
      clearFx(); foes = []; flashPool = [];
    }
    function cleanup() {
      timers.forEach(clearTimeout); timers = [];
      clearSet();
      phase = 'off'; t = 0; cam = null; actionWanted = null; B = null;
      ARENA_R = ARENA_BASE; indoorBloom(false);
      if (savedFar) { [camera, _chaseCam].forEach(function(c) { if (c) { c.far = savedFar; c.updateProjectionMatrix(); } }); savedFar = 0; }
      document.body.classList.remove('l2-brawl', 'l2-scene');
      _brawlLabels(false);
      if (ui) { ui.root.style.display = 'none'; ui.act.style.display = 'none'; ui.sub.style.opacity = '0'; ui.fade.style.transition = 'none'; ui.fade.style.opacity = '0'; ui.bars.style.display = 'none'; ui.help.style.display = 'none'; ui.ctrl.style.display = 'none'; ui.tell.className = ''; }
    }
    function _brawlLabels(on) {
      var l = E('touch-lfire-btn'), r = E('touch-fire-btn');
      if (!l || !r) return;
      if (on) { if (!l.dataset.lbl) { l.dataset.lbl = l.textContent; r.dataset.lbl = r.textContent; } l.textContent = 'L LIGHT'; r.textContent = 'R HEAVY'; }
      else if (l.dataset.lbl) { l.textContent = l.dataset.lbl; r.textContent = r.dataset.lbl; delete l.dataset.lbl; delete r.dataset.lbl; }
    }
    // Hide the flight HUD / show it again
    function flightUi(on) {
      _toggleHud(!on);
      crosshair.style.display = on ? 'block' : 'none';
      if (on) showTouchControls(); else hideTouchControls();
      if (!on) { bossHpWrap.style.display = 'none'; _releaseTriggers(); }
    }

    // ── Entry points ──
    function start() {
      initUi(); cleanup();
      ui.root.style.display = 'block';
      var p = resume ? checkpoint : 'dread';
      resume = false;
      if (p === 'brawl' || p === 'kick') p = 'interro';
      enter(p);
    }
    function retry() { resume = true; }
    function enter(p) {
      phase = p; t = 0; sub(null);
      if (p === 'dread' || p === 'interro' || p === 'escape' || p === 'aegis') checkpoint = p;
      ({ dread: enterDread, capture: enterCapture, interro: enterInterro, brawl: enterBrawl, kick: enterKick, hangar: enterHangar, escape: enterEscape, aegis: enterAegis })[p]();
    }
    function takeover() { return phase === 'capture' || phase === 'interro' || phase === 'brawl' || phase === 'kick' || phase === 'hangar'; }

    // ══ 1. The Dreadnought ══
    function enterDread() {
      flightUi(true);
      showWaveMsg('LEVEL 200 — THE DREADNOUGHT');
      later(1800, function() { if (phase === 'dread' && gameState === 'playing') spawnBoss({ kind: 'dread' }); });
      later(3200, function() { if (phase === 'dread') _acx.radio('OVERWATCH · MIRA SOL', "That's the Syndicate flagship. Bring it down and the warship has no fleet left.", true); });
    }
    function dreadDown(e) {
      var i = enemies.indexOf(e);
      if (i >= 0) enemies.splice(i, 1);
      var at = e.position.clone();
      _clearBossBeams(e); if (_lastBoss === e) _lastBoss = null;
      disposeGroup(e); scene.remove(e);
      bossRef = null; bossHpWrap.style.display = 'none';
      eBullets.forEach(function(b) { scene.remove(b.mesh); }); eBullets = [];
      _sfxExplosion(true); _buzz(120);
      for (var k = 0; k < 14; k++) (function(k) {
        later(k * 200, function() { explode(tv.copy(at).add(new THREE.Vector3((Math.random() - 0.5) * 220, (Math.random() - 0.5) * 60, (Math.random() - 0.5) * 220)), 0xff6a1a, 70); if (k % 3 === 0) _sfxExplosion(true); });
      })(k);
      score += 25000; kills++;
      _acx.radio('OVERWATCH · MIRA SOL', "It's breaking up! Arden, you did it, you actually—", true);
      later(3600, function() { if (phase === 'dread') enter('capture'); });
    }

    // ══ 2. Captured ══
    function enterCapture() {
      _releaseTriggers();
      eBullets.forEach(function(b) { scene.remove(b.mesh); }); eBullets = [];
      // Six guard ships drop out of nowhere around you
      var f = tv.set(0, 0, -1).applyQuaternion(camera.quaternion).clone(), r = tw.set(1, 0, 0).applyQuaternion(camera.quaternion).clone(), u = new THREE.Vector3(0, 1, 0).applyQuaternion(camera.quaternion);
      for (var i = 0; i < 6; i++) {
        var m = buildEnemyShip(i % 2 ? 'striker' : 'interceptor', 0xff3a1a, 1).group;
        var a = (i / 6) * Math.PI * 2, from = camera.position.clone().addScaledVector(f, 30 + Math.cos(a) * 10).addScaledVector(r, Math.cos(a) * 26).addScaledVector(u, Math.sin(a) * 16);
        m.position.copy(from).addScaledVector(f, 260);
        m.lookAt(camera.position); m.rotateY(Math.PI);
        onScene(m); ships.push({ m: m, to: from, d: 0.4 + i * 0.12 });
      }
      _acx.radio('OVERWATCH · MIRA SOL', 'Contacts— Arden, they were waiting for y—', true);
    }
    function tickCapture(dt) {
      ships.forEach(function(s) { if (t > s.d) s.m.position.lerp(s.to, Math.min(1, dt * 2.2)); });
      if (t > 1.6 && !B) { B = 1; _flashAt(0x9fd8ff, 8, 60, camera.position, 400); _sfxExplosion(true); _buzz(200); flightUi(false); _toggleHud(false); }
      // The HUD flickers and dies
      if (t > 1.8 && t < 4.6) document.body.classList.toggle('hud-off', Math.random() < 0.45);
      if (t > 4.6) document.body.classList.add('hud-off');
      if (t > 2.4 && B === 1) { B = 2; sub('SYNDICATE GUARD', 'You really thought that this was our flagship?', 4); }
      camera.quaternion.multiply(tq.setFromAxisAngle(tv.set(0, 0, 1), Math.sin(t * 2) * dt * 0.06));
      if (t > 5.2 && B === 2) { B = 3; fade(1, '#000', 1400); }
      if (t > 7.6) { B = null; clearSet(); enter('interro'); }
    }

    // ══ 3. The interrogation room ══
    function person(col, visorCol) {
      var g = new THREE.Group(), suit = std(col), dark = std(0x14161a), skin = std(0x5a4538), visor = std(0x200606, visorCol, 0.8);
      function part(geo, mat, x, y, z) { var m = new THREE.Mesh(geo, mat); m.position.set(x, y, z); g.add(m); return m; }
      part(new THREE.BoxGeometry(0.2, 0.85, 0.22), dark, -0.13, 0.43, 0); part(new THREE.BoxGeometry(0.2, 0.85, 0.22), dark, 0.13, 0.43, 0);
      var torso = new THREE.Group(); torso.position.y = 0.9; g.add(torso);
      function tp(geo, mat, x, y, z) { var m = new THREE.Mesh(geo, mat); m.position.set(x, y, z); torso.add(m); return m; }
      tp(new THREE.BoxGeometry(0.56, 0.68, 0.3), suit, 0, 0.36, 0);
      tp(new THREE.BoxGeometry(0.6, 0.12, 0.34), dark, 0, 0.7, 0);                       // collar armour
      [-1, 1].forEach(function(s) { tp(new THREE.BoxGeometry(0.2, 0.14, 0.34), dark, s * 0.36, 0.66, 0); });
      tp(new THREE.BoxGeometry(0.1, 0.1, 0.02), std(0x200606, 0xff3a1a, 0.6), 0.14, 0.5, 0.16);   // Syndicate badge
      var head = new THREE.Group(); head.position.y = 0.98; torso.add(head);
      var h = new THREE.Mesh(new THREE.BoxGeometry(0.26, 0.3, 0.28), skin); head.add(h);
      var helm = new THREE.Mesh(new THREE.BoxGeometry(0.3, 0.16, 0.32), dark); helm.position.y = 0.11; head.add(helm);
      var v = new THREE.Mesh(new THREE.BoxGeometry(0.24, 0.05, 0.02), visor); v.position.set(0, 0.03, 0.15); head.add(v);
      // Arms are stretched between shoulder and fist every frame (see pose())
      var mk = function() { var a = new THREE.Mesh(new THREE.BoxGeometry(0.13, 0.13, 1), suit); torso.add(a); var f = new THREE.Mesh(new THREE.BoxGeometry(0.15, 0.15, 0.17), std(0x22252b)); torso.add(f); return { arm: a, fist: f, sh: new THREE.Vector3(0, 0.62, 0) }; };
      var L = mk(), R = mk(); L.sh.x = 0.34; R.sh.x = -0.34;   // he faces +z: his left hand is on +x
      g.userData = { torso: torso, head: head, L: L, R: R, visor: v };
      return g;
    }
    // Put an arm's fist at p (torso space) and stretch the arm to it
    function limb(A, p) {
      A.fist.position.copy(p);
      var d = tv.subVectors(p, A.sh), len = Math.max(0.05, d.length());
      A.arm.position.copy(A.sh).addScaledVector(d, 0.5);
      A.arm.scale.set(1, 1, len);
      A.arm.quaternion.setFromUnitVectors(ZAX, tw.copy(d).divideScalar(len));   // both in torso space
    }
    function buildRoom() {
      var root = new THREE.Group(); root.position.copy(ROOM); onScene(root);
      function add(geo, mat, x, y, z) { var m = new THREE.Mesh(geo, mat); m.position.set(x, y, z); root.add(m); return m; }
      var wall = std(0x1e2024); wall.side = THREE.BackSide;
      add(new THREE.BoxGeometry(7, 3.4, 8), wall, 0, 1.7, 0);
      add(new THREE.PlaneGeometry(7, 8), std(0x1b1d20), 0, 0.005, 0).rotation.x = -Math.PI / 2;
      var mirror = add(new THREE.PlaneGeometry(2.6, 1.1), std(0x07090c, 0, 0, 0.1), -3.48, 1.7, -0.4); mirror.rotation.y = Math.PI / 2;
      var emb = add(new THREE.CircleGeometry(0.5, 6), std(0x200404, 0xff3a1a, 0.9), 0, 2.2, -3.98);
      door = add(new THREE.BoxGeometry(1.1, 2.2, 0.1), std(0x3a3e44), 1.6, 1.1, -3.94);
      add(new THREE.BoxGeometry(0.06, 0.06, 0.06), std(0x200606, 0xff2020, 2), 2.25, 1.3, -3.88);                 // keypad light
      table = new THREE.Group(); table.position.set(0, 0, -0.05); root.add(table);
      var tm = std(0x55595f, 0, 0, 0.4);
      var top = new THREE.Mesh(new THREE.BoxGeometry(1.5, 0.06, 0.85), tm); top.position.y = 0.76; table.add(top);
      [[-0.68, -0.36], [0.68, -0.36], [-0.68, 0.36], [0.68, 0.36]].forEach(function(p) { var l = new THREE.Mesh(new THREE.BoxGeometry(0.05, 0.74, 0.05), tm); l.position.set(p[0], 0.37, p[1]); table.add(l); });
      var cuff = new THREE.Mesh(new THREE.TorusGeometry(0.06, 0.012, 6, 14), std(0x9aa0a8, 0, 0, 0.3)); cuff.position.set(0.18, 0.8, 0.3); cuff.rotation.x = Math.PI / 2; table.add(cuff);
      // The lamp: a cone shade on a cable, swinging a little
      lamp = new THREE.Group(); lamp.position.set(0, 3.4, -0.05); root.add(lamp);
      var cable = new THREE.Mesh(new THREE.CylinderGeometry(0.01, 0.01, 1.2, 4), std(0x111111)); cable.position.y = -0.6; lamp.add(cable);
      var shade = new THREE.Mesh(new THREE.ConeGeometry(0.28, 0.22, 16, 1, true), std(0x1d2024)); shade.position.y = -1.25; shade.material.side = THREE.DoubleSide; lamp.add(shade);
      var bulb = new THREE.Mesh(new THREE.SphereGeometry(0.07, 10, 8), new THREE.MeshBasicMaterial({ color: 0xb89a70 })); bulb.position.y = -1.32; lamp.add(bulb);
      var pl = new THREE.PointLight(0xffd7a0, 1.1, 9, 1.6); pl.position.set(0, -1.4, 0); lamp.add(pl);
      var fill = new THREE.PointLight(0xff4a2a, 0.5, 10, 2); fill.position.copy(ROOM).add(tv.set(0, 2.4, -3.4)); scene.add(fill); lights.push(fill);
      flashPool = [];
      for (var fp = 0; fp < 2; fp++) { var fl = new THREE.PointLight(0xffd84a, 0, 7, 2); fl.position.copy(ROOM).add(tv.set(0, 1.5, 0)); scene.add(fl); lights.push(fl); flashPool.push(fl); }
      guard = person(0x2c3036, 0xff3a1a); guard.position.set(0, 0, -1.0); root.add(guard);
      // Your fists (camera space)
      cam = new THREE.PerspectiveCamera(66, window.innerWidth / window.innerHeight, 0.03, 60);
      scene.add(cam); set.push(cam);
      fists = {};
      ['L', 'R'].forEach(function(s) {
        var g = new THREE.Group(), glove = std(0x3a2b22, 0, 0, 0.9), sleeve = std(0x2b3340);
        var f = new THREE.Mesh(new THREE.BoxGeometry(0.11, 0.11, 0.13), glove); g.add(f);
        var arm = new THREE.Mesh(new THREE.BoxGeometry(0.1, 0.1, 0.5), sleeve); arm.position.set(s === 'L' ? -0.05 : 0.05, -0.12, 0.3); arm.rotation.x = 0.45; g.add(arm);
        cam.add(g); fists[s] = { g: g, k: 0, cd: 0 };
      });
      return root;
    }
    var seat = new THREE.Vector3(0, 1.18, 1.05), stand = new THREE.Vector3(0, 1.64, 0.95);
    function camAt(p, look, roll) {
      cam.position.copy(ROOM).add(p);
      cam.lookAt(tv.copy(ROOM).add(look));
      if (roll) cam.rotateZ(roll);
      cam.aspect = window.innerWidth / window.innerHeight; cam.updateProjectionMatrix();
    }
    function enterInterro() {
      flightUi(false); document.body.classList.add('l2-scene', 'hud-off');
      clearSet(); buildRoom(); indoorBloom(true);
      B = { pHp: 100, gHp: 100, catchT: 0, swings: 0, step: 0 };
      ui.bars.style.display = 'none'; ui.help.style.display = 'none';
      fade(1, '#000', 0); later(200, function() { fade(0, '#000', 1800); });
    }
    function guardRest(g, k) {
      var U = g.userData, bob = Math.sin(t * 2.3) * 0.02;
      limb(U.L, tv.set(0.2, 0.86 + bob, 0.34).clone());
      limb(U.R, tv.set(-0.2, 0.86 + bob, 0.34).clone());
    }
    function tickInterro(dt) {
      var g = guard, U = g.userData;
      lamp.rotation.z = Math.sin(t * 0.9) * 0.08; lamp.rotation.x = Math.cos(t * 0.7) * 0.05;
      fists.L.g.position.set(-0.2, -0.42, -0.35); fists.R.g.position.set(0.2, -0.42, -0.35);   // hands on the table
      var look = tv.set(0, 1.6, -1.0).clone(), p = seat.clone(), roll = 0;
      if (B.step === 0) {
        guardRest(g);
        if (t > 1.6) { B.step = 1; sub('SYNDICATE INTERROGATOR', 'Imperial. Where is the rest of Kai\'s Wing hiding?', 60); }
      } else if (B.step === 1) {
        guardRest(g);
        if (t > 3.2) { B.step = 2; ask('SAY NOTHING <kbd>F</kbd>', function() { B.step = 3; B.t0 = t; sub('YOU', '…', 1.6); }); }
      } else if (B.step === 2) {
        guardRest(g); g.userData.head.rotation.y = Math.sin(t * 1.3) * 0.08;
      } else if (B.step === 3) {
        guardRest(g);
        if (t - B.t0 > 1.8) { B.step = 4; B.t0 = t; sub('SYNDICATE INTERROGATOR', 'Wrong answer.', 2.2); }
      } else if (B.step === 4) {
        // He walks round the table to you
        var k = Math.min(1, (t - B.t0) / 1.6);
        g.position.set(Math.sin(k * Math.PI) * 0.95, 0, -1.0 + k * 1.45);
        g.rotation.y = -Math.sin(k * Math.PI) * 0.6;
        guardRest(g);
        if (k >= 1) { B.step = 5; B.t0 = t; }
      } else if (B.step === 5) {
        // Wind-up, then the swing in slow motion: catch it
        var w = Math.min(1, (t - B.t0) / 0.7);
        limb(U.L, tv.set(0.2, 0.86, 0.34).clone());
        limb(U.R, tv.set(-0.42 - w * 0.12, 0.9, -0.2 * w).clone());
        if (w >= 1 && !actionWanted) {
          B.step = 6; B.t0 = t;
          ask('CATCH HIS FIST <kbd>F</kbd>', function() { B.step = 7; B.t0 = t; _buzz(60); _sfxHit(); });
        }
      } else if (B.step === 6) {
        var s = Math.min(1, (t - B.t0) / (hasTouchScreen ? 2.2 : 1.6));     // slow motion swing
        limb(U.L, tv.set(0.2, 0.86, 0.34).clone());
        limb(U.R, tv.set(-0.54 + s * 0.5, 0.92, -0.2 + s * 0.78).clone());
        if (s >= 1 && B.step === 6) {
          // Too slow: it lands, he winds up again
          actionWanted = null; ui.act.style.display = 'none';
          hurtFlash(0.9); _sfxHit(); _buzz(150); B.swings++;
          B.step = 5; B.t0 = t + 0.6; roll = 0.2;
          sub('SYNDICATE INTERROGATOR', B.swings > 1 ? 'Again?' : 'Slow, Imperial.', 1.6);
        }
      } else if (B.step === 7) {
        // Caught. Stand up, shove him back across the room
        var c = Math.min(1, (t - B.t0) / 1.7), up = Math.min(1, c * 2);
        p.lerp(stand, up);
        fists.R.g.position.set(0.05 - 0.15 * (1 - up), -0.08, -0.55);
        var push = Math.max(0, (c - 0.45) / 0.55);
        g.position.set(0, 0, 0.45 - push * 1.75);
        g.userData.torso.rotation.x = -push * 0.35 * (1 - push);
        limb(U.R, tv.set(-0.05, 0.95 - push * 0.2, 0.5 - push * 0.2).clone());
        limb(U.L, tv.set(0.25, 0.7, 0.2).clone());
        table.position.x = -push * 1.4; table.rotation.y = push * 0.5;
        if (c > 0.5 && !B.said) { B.said = 1; sub('YOU', 'My turn.', 1.8); }
        if (c >= 1) { B.said = 0; enter('brawl'); return; }
      }
      if (B.step >= 4 && B.step < 7) look.set(g.position.x * 0.5, 1.55, g.position.z - 0.2);
      if (B.step < 7) { p.x += Math.sin(t * 0.8) * 0.01; }
      if (roll) camAt(p, look, roll); else camAt(p, look, 0);
      if (subUntil && t > subUntil) sub(null);
    }

    // ══ 4. The fight: first person, beat-'em-up rules ══
    // The flight controls become fighting controls:
    //   left gun  = light attack (a 4-hit string: jab, cross, hook, elbow)
    //   right gun = heavy shove (breaks guards, slams them into walls; ends a string as a finisher)
    //   throttle down / stick down = guard. Raise it just before a hit lands = DEFLECT
    //   roll / stick sideways = dodge (the only answer to a red, unblockable attack)
    // Everyone has a posture meter. Fill an enemy's (hits, deflects, wall slams)
    // and his guard shatters: TAKEDOWN. Fill yours by blocking and you're stunned.
    // Halfway through, two guards burst in; enemies take turns to attack.
    var P = null, foes = [], sparks = [], flashes = [];
    var ATK = {
      jab:   { wind: 0.42, dmg: 7,  pos: 14, reach: 1.5 },
      hook:  { wind: 0.62, dmg: 11, pos: 20, reach: 1.5 },
      heavy: { wind: 0.9,  dmg: 19, pos: 0,  reach: 1.7, red: true },
      combo: { wind: 0.42, dmg: 7,  pos: 14, reach: 1.5, next: 'hook' }
    };
    var LIGHT = [ { dmg: 4, pos: 7, hand: 'L', kind: 'jab' }, { dmg: 4.5, pos: 7, hand: 'R', kind: 'cross' },
                  { dmg: 5.5, pos: 9, hand: 'L', kind: 'hook' }, { dmg: 7, pos: 12, hand: 'R', kind: 'elbow' } ];
    var RX = 3.0, RZ = 3.5;                     // floor you can stand on (room space)
    var ctrlSeen = false;

    // ── Sparks and flashes (deflects, takedowns, the stomp) ──
    var _spGeo = new THREE.BoxGeometry(0.02, 0.02, 0.16);
    var _spMats = [0xfff4b0, 0xffd84a, 0xffa31a].map(function(c) { return new THREE.MeshBasicMaterial({ color: c, blending: THREE.AdditiveBlending, depthWrite: false, toneMapped: false }); });
    // The stomp's sparks: sienna, kept bright enough to read under additive blending
    var _spSienna = [0xf0a070, 0xd2723a, 0xa0522d].map(function(c) { return new THREE.MeshBasicMaterial({ color: c, blending: THREE.AdditiveBlending, depthWrite: false, toneMapped: false }); });
    function sparkBurst(p, n, spd, upB, mats) {    // p in room space
      mats = mats || _spMats;
      for (var i = 0; i < n; i++) {
        var m = new THREE.Mesh(_spGeo, mats[i % 3]);
        m.position.copy(ROOM).add(p);
        var v = new THREE.Vector3(Math.random() - 0.5, Math.random() * (upB || 0.8) + 0.15, Math.random() - 0.5).normalize().multiplyScalar(spd * (0.4 + Math.random() * 0.8));
        scene.add(m);
        var life = 0.35 + Math.random() * 0.55;
        sparks.push({ m: m, v: v, life: life, life0: life });
      }
    }
    // Flash lights come from a fixed pool made with the room: adding a light to the
    // scene makes three.js recompile every material, which stalls the frame
    var flashPool = [];
    function flashAt(p, col, I) {
      if (!flashPool.length) return;
      var l = flashPool.reduce(function(a, b) { return a.intensity <= b.intensity ? a : b; });
      l.color.setHex(col); l.intensity = I; l.position.copy(ROOM).add(p);
      flashes = flashes.filter(function(f) { return f.l !== l; });
      flashes.push({ l: l, I: I });
    }
    function tickFx(dt) {
      for (var i = sparks.length - 1; i >= 0; i--) {
        var s = sparks[i];
        s.life -= dt;
        if (s.life <= 0) { scene.remove(s.m); sparks.splice(i, 1); continue; }
        s.v.y -= 7 * dt;
        s.m.position.addScaledVector(s.v, dt);
        if (s.m.position.y < ROOM.y + 0.012) { s.m.position.y = ROOM.y + 0.012; s.v.y *= -0.35; s.v.x *= 0.6; s.v.z *= 0.6; }
        s.m.lookAt(tv.copy(s.m.position).add(s.v));
        var k = s.life / s.life0;
        s.m.scale.set(k, k, 0.5 + Math.min(2.5, s.v.length() * 0.35) * k);
      }
      for (var j = flashes.length - 1; j >= 0; j--) {
        var f = flashes[j];
        f.l.intensity -= f.I * dt * 5;
        if (f.l.intensity <= 0) { f.l.intensity = 0; flashes.splice(j, 1); }
      }
    }
    function clearFx() { sparks.forEach(function(s) { scene.remove(s.m); }); flashes.forEach(function(f) { f.l.intensity = 0; }); sparks = []; flashes = []; }

    function newFoe(g, boss, name) {
      g.rotation.order = 'YXZ';
      return { g: g, boss: boss, name: name, hp: boss ? 150 : 60, maxHp: boss ? 150 : 60, pos: 0, maxPos: boss ? 110 : 70,
               st: 'idle', st0: 0, atk: null, wind: 0.5, lastHit: -9, blockP: boss ? 0.4 : 0.25, circle: Math.random() < 0.5 ? 1 : -1,
               yaw: 0, stagDur: 0.6, fall: 0 };
    }
    function setSt(f, st) { f.st = st; f.st0 = B.T; }
    function setP(st, dur) { P.st = st; P.st0 = B.T; P.dur = dur || 0.3; }
    function alive(f) { return f.st !== 'down' && f.st !== 'gone'; }
    function dist2(f) { var dx = f.g.position.x - P.x, dz = f.g.position.z - P.z; return Math.sqrt(dx * dx + dz * dz); }
    function foeChest(f, out) { return out.set(f.g.position.x, 1.4, f.g.position.z); }

    function enterBrawl() {
      checkpoint = 'interro';
      clearFx();
      foes.forEach(function(f) { if (f.g !== guard && f.g.parent) f.g.parent.remove(f.g); });
      B = { T: 0, stop: 0, slow: 0, shake: 0, mx: 0, lastSide: 0, tokenT: 1.2, attacker: null, next: null, tgt: null, hits: 0, hitsT: 0,
            wave2: false, won: false, tdFoe: null, st: 'guard', pHp: 100, gHp: 0 };
      P = { x: 0, z: 0.95, dir: new THREE.Vector3(0, 0, -1), hp: 100, pos: 0, st: 'idle', st0: 0, dur: 0.3, guard: false, guardT0: -9,
            iUntil: -9, dodgeCd: 0, dodgeDir: 0, combo: 0, lastLightT: -9, cur: null, hitDone: false, queued: null, lastPosT: -9 };
      guard.position.set(0, 0, -0.45); guard.rotation.set(0, 0, 0); guard.userData.torso.rotation.set(0, 0, 0);
      guard.userData.visor.material.emissive.setHex(0xff3a1a);
      foes = [newFoe(guard, true, 'INTERROGATOR')];
      table.position.set(-2.55, 0, -2.85); table.rotation.set(0, 0.6, 0);
      if (door) door.position.x = 1.6;
      fists.L.g.visible = fists.R.g.visible = true;
      document.body.classList.add('l2-brawl'); _brawlLabels(true);
      if (hasTouchScreen) showTouchControls();
      _releaseTriggers(); _trigTap[0] = _trigTap[1] = false; edgeL = edgeR = false;
      ui.bars.innerHTML = '<div class="l2-bar"><span>YOU</span><i><b id="l2-php"></b></i><s><u id="l2-ppo"></u></s></div>' +
        '<div class="l2-bar l2-g"><span id="l2-gname">INTERROGATOR</span><i><b id="l2-ghp"></b></i><s><u id="l2-gpo"></u></s></div>';
      ui.php = E('l2-php'); ui.ghp = E('l2-ghp'); ui.ppo = E('l2-ppo'); ui.gpo = E('l2-gpo'); ui.gname = E('l2-gname');
      ui.bars.style.display = 'flex'; ui.help.style.display = 'block';
      ui.help.innerHTML = hasTouchScreen
        ? '<b>L</b> light · <b>R</b> heavy · <b>drag sideways</b> dodge · <b>drag down</b> guard (just before a hit: deflect)'
        : '<b>Left click</b> light · <b>right click</b> heavy · <b>A / D</b> dodge · <b>S</b> guard (just before a hit: deflect) · <b>F</b> takedown';
      bars();
      if (!hasTouchScreen && !ctrlSeen) {
        ctrlSeen = true; B.intro = true;
        ui.ctrl.innerHTML = '<h3>FIGHTING CONTROLS</h3>' +
          '<div><em><kbd>LEFT CLICK</kbd></em><span>Light attack — chain up to 4 hits</span></div>' +
          '<div><em><kbd>RIGHT CLICK</kbd></em><span>Heavy shove — breaks guards, slams into walls</span></div>' +
          '<div><em><kbd>S</kbd></em><span>Guard. Tap it just before a hit lands to <b>deflect</b></span></div>' +
          '<div><em><kbd>A</kbd> <kbd>D</kbd></em><span>Dodge — the only way past a <b class="red">red</b> attack</span></div>' +
          '<div><em><kbd>F</kbd></em><span>Takedown when an enemy\'s guard shatters</span></div>' +
          '<p>Fill the yellow <b>posture</b> bar under an enemy\'s health and his guard shatters. Block too much and yours does.</p>' +
          '<button>FIGHT <kbd>CLICK</kbd></button>';
        ui.ctrl.style.display = 'block';
        var go = function() { ui.ctrl.style.display = 'none'; B.intro = false; _trigTap[0] = _trigTap[1] = false; pop('FIGHT!', 'big'); };
        ui.ctrl.querySelector('button').addEventListener('click', function(e) { e.preventDefault(); if (actionWanted === go) { actionWanted = null; go(); } });
        actionWanted = go;
      } else pop('FIGHT!', 'big');
    }
    function bars() {
      ui.php.style.width = Math.max(0, P.hp) + '%';
      ui.ppo.style.width = Math.min(100, P.pos) + '%'; ui.ppo.className = P.pos > 75 ? 'hot' : '';
      var f = B.tgt || foes[0];
      if (f) {
        ui.gname.textContent = f.name;
        ui.ghp.style.width = Math.max(0, f.hp / f.maxHp * 100) + '%';
        ui.gpo.style.width = Math.min(100, f.pos / f.maxPos * 100) + '%'; ui.gpo.className = f.st === 'broken' ? 'hot' : '';
      }
      B.pHp = P.hp; B.gHp = foes.reduce(function(s, f) { return s + Math.max(0, f.hp); }, 0);
    }
    function pickTarget() {
      if (B.attacker && alive(B.attacker)) return B.attacker;
      if (B.tdFoe && B.tdFoe.st === 'broken') return B.tdFoe;
      if (B.tgt && alive(B.tgt) && B.tgt.st !== 'enter' && dist2(B.tgt) < 3) return B.tgt;
      var best = null, bd = 1e9;
      foes.forEach(function(f) { if (!alive(f) || f.st === 'enter') return; var d = dist2(f); if (d < bd) { bd = d; best = f; } });
      return best;
    }
    function guardsUp() { return foes.some(function(f) { return !f.boss && alive(f); }); }
    function shakeK(k) { B.shake = Math.max(B.shake, k); }

    // ── You hit them ──
    function playerHit(heavy) {
      var f = B.tgt, cur = P.cur;
      if (!f || !alive(f) || f.st === 'enter') return;
      var d = dist2(f);
      tv.set(f.g.position.x - P.x, 0, f.g.position.z - P.z).normalize();
      if (d > (heavy ? 1.6 : 1.45) || tv.dot(P.dir) < 0.6) { _play('hit', 0.15); return; }     // whiff
      var open = f.st === 'wind' || f.st === 'stagger' || f.st === 'hit' || f.st === 'broken' || f.st === 'recover' || f.st === 'knocked';
      f.lastHit = B.T;
      var hand = foeChest(f, new THREE.Vector3()); hand.y = 1.5;
      if (!open && Math.random() < f.blockP + Math.min(0.25, B.hits * 0.06)) {
        f.pos += heavy ? 24 : cur.pos * 0.9;
        if (heavy) { setSt(f, 'stagger'); f.stagDur = 0.5; pop('GUARD BROKEN', 'good'); }
        else pop('BLOCKED', 'meh');
        sparkBurst(hand.addScaledVector(P.dir, -0.25), heavy ? 10 : 4, 2.2, 0.5);
        _play('hit', 0.4); B.stop = 0.035;
        checkBreak(f);
        return;
      }
      var finisher = heavy && P.combo >= 2 && B.T - P.lastLightT < 0.7;
      var dmg = (heavy ? 6 : cur.dmg) * (f.st === 'stagger' ? 1.6 : 1) * (finisher ? 1.5 : 1);
      var pos = (heavy ? 20 : cur.pos) * (f.st === 'stagger' ? 1.5 : 1) + (finisher ? 14 : 0);
      if (f.st === 'wind' && !ATK[f.atk].red) {
        if (heavy || Math.random() < (f.boss ? 0.2 : 0.45)) { if (B.attacker === f) releaseToken(f); setSt(f, 'hit'); pop('INTERRUPTED', 'good'); ui.tell.className = ''; }
      } else if (f.st === 'idle' || f.st === 'recover') setSt(f, 'hit');
      if (heavy) {                                   // the shove: knock him back, maybe into a wall
        var gp = f.g.position, bx = gp.x + P.dir.x * 0.95, bz = gp.z + P.dir.z * 0.95;
        var cx = Math.max(-RX, Math.min(RX, bx)), cz = Math.max(-RZ, Math.min(RZ, bz));
        gp.x = cx; gp.z = cz;
        if (Math.abs(cx - bx) + Math.abs(cz - bz) > 0.2) { dmg += 5; pos += 22; pop('WALL SLAM', 'good'); shakeK(0.35); sparkBurst(tv.set(cx, 1.3, cz).clone(), 14, 2.5, 0.6); }
        else if (finisher) pop('COMBO FINISHER', 'good');
        if (f.st !== 'broken') { setSt(f, 'stagger'); f.stagDur = 0.55; }
      }
      f.hp -= dmg; f.pos += pos;
      B.hits++; B.hitsT = B.T;
      if (B.hits >= 3 && !heavy) pop('×' + B.hits, 'good');
      _sfxHit(); _buzz(heavy ? 60 : 25);
      B.stop = heavy ? 0.09 : 0.045; shakeK(heavy ? 0.25 : 0.1);
      if (f.hp <= 0) {
        if (f.boss && (guardsUp() || !B.wave2)) { f.hp = Math.max(1, f.maxHp * 0.18); }
        else { ko(f); return; }
      }
      checkBreak(f);
    }
    function checkBreak(f) {
      if (f.pos < f.maxPos || f.st === 'broken' || !alive(f)) return;
      f.pos = f.maxPos; if (B.attacker === f) releaseToken(f);
      setSt(f, 'broken'); ui.tell.className = '';
      B.slow = 0.3; pop('GUARD SHATTERED', 'big');
      sparkBurst(foeChest(f, new THREE.Vector3()), 18, 2.8, 0.7); flashAt(foeChest(f, new THREE.Vector3()), 0xffd84a, 2.2);
      B.tdFoe = f;
      ask('TAKEDOWN <kbd>F</kbd>', function() { takedown(f); });
    }
    function takedown(f) {
      if (f.st !== 'broken') return;
      setP('takedown', 0.85); P.td = f; P.tdDone = false;
      B.slow = 0.55; B.tdFoe = null;
    }
    function takedownImpact(f) {
      var c = foeChest(f, new THREE.Vector3());
      sparkBurst(c, 46, 3.6, 0.9); flashAt(c, 0xffc83a, 3.5);
      _sfxHit(); _sfxExplosion(false); _buzz(160); B.stop = 0.14; shakeK(0.55);
      f.pos = 0;
      if (!f.boss) { f.hp = 0; var gp = f.g.position; gp.x = Math.max(-RX, Math.min(RX, gp.x + P.dir.x * 1.3)); gp.z = Math.max(-RZ, Math.min(RZ, gp.z + P.dir.z * 1.3)); ko(f); pop('TAKEDOWN', 'big'); }
      else {
        f.hp -= f.maxHp * 0.4;
        if (f.hp <= 0 && !guardsUp() && B.wave2) { ko(f); pop('TAKEDOWN', 'big'); }
        else { f.hp = Math.max(f.hp, f.maxHp * 0.18); setSt(f, 'knocked'); pop('TAKEDOWN', 'big'); }
      }
      bars();
    }
    function ko(f) {
      if (B.attacker === f) releaseToken(f);
      if (B.next === f) B.next = null;
      f.hp = 0; setSt(f, 'down'); f.fall = 0;
      if (actionWanted && B.tdFoe === f) { actionWanted = null; ui.act.style.display = 'none'; B.tdFoe = null; }
      if (f.boss) {   // where his chest ends up, lying on his back: the stomp aims here
        var fy = f.g.rotation.y;
        _downF.set(Math.sin(fy), 0, Math.cos(fy));
        _downAt.set(f.g.position.x - _downF.x * 1.15, 0.28, f.g.position.z - _downF.z * 1.15);
      }
      if (!foes.some(alive)) { B.won = true; B.st = 'ko'; B.wonT = B.T; B.slow = 0.8; ui.tell.className = ''; }
    }

    // ── They hit you ──
    function releaseToken(f) { if (B.attacker === f) B.attacker = null; if (B.next === f) B.next = null; B.tokenT = 0.35 + Math.random() * (f.boss && f.hp < f.maxHp * 0.5 ? 0.5 : 0.9); }
    function startAttack(f) {
      var r = Math.random(), type;
      if (f.boss) type = r < 0.25 ? 'jab' : r < 0.55 ? 'hook' : r < 0.8 ? 'heavy' : 'combo';
      else type = r < 0.4 ? 'jab' : r < 0.75 ? 'hook' : r < 0.9 ? 'heavy' : 'combo';
      f.atk = type; setSt(f, 'wind');
      f.wind = ATK[type].wind * (hasTouchScreen ? 1.2 : 1) * (f.boss ? (f.hp < f.maxHp * 0.5 ? 0.82 : 0.92) : 1);
      B.attacker = f; B.next = null;
      showTell(f);
    }
    function showTell(f) {
      var A = ATK[f.atk];
      tv.set(f.g.position.x - P.x, 0, f.g.position.z - P.z).normalize();
      var side = P.dir.x * tv.z - P.dir.z * tv.x, ang = Math.acos(Math.max(-1, Math.min(1, P.dir.dot(tv))));
      ui.tell.className = 'show ' + (ang < 0.45 ? 'from-c' : side > 0 ? 'from-l' : 'from-r') + (A.red ? ' red' : '');
      ui.tell.innerHTML = A.red ? '⚠ DODGE' : (ang >= 0.45 ? (side > 0 ? '◀ ' : '') + 'BLOCK' + (side > 0 ? '' : ' ▶') : 'BLOCK');
      f.g.userData.visor.material.emissive.setHex(A.red ? 0xff1a1a : 0xffa040);
    }
    function enemyStrike(f) {
      var A = ATK[f.atk], d = dist2(f);
      ui.tell.className = '';
      f.g.userData.visor.material.emissive.setHex(0xff3a1a);
      f.strikeT = B.T;
      if (d > A.reach + 0.25) { setSt(f, 'recover'); return; }                     // whiffed
      var hand = foeChest(f, new THREE.Vector3()).lerp(tv.set(P.x, 1.5, P.z), 0.6); hand.y = 1.5;
      if (B.T < P.iUntil) {
        if (A.red) { setSt(f, 'stagger'); f.stagDur = 0.9; B.slow = 0.4; pop('DODGED — COUNTER!', 'good'); }
        else { setSt(f, 'recover'); pop('DODGED', 'good'); }
        return;
      }
      if (!A.red && P.guard && P.st === 'idle') {
        if (B.T - P.guardT0 < 0.24) {                                              // deflect
          f.pos += f.boss ? 24 : 32; setSt(f, 'stagger'); f.stagDur = 0.6;
          sparkBurst(hand, 22, 3, 0.7); flashAt(hand, 0xfff0b0, 2.6);
          pop('DEFLECT!', 'good'); _play('hit', 0.6); _buzz(40); B.stop = 0.085; shakeK(0.12);
          checkBreak(f);
          return;
        }
        P.pos += A.pos; P.lastPosT = B.T; pop('BLOCKED', 'meh'); _play('hit', 0.4); B.stop = 0.03; shakeK(0.08);
        sparkBurst(hand, 5, 1.6, 0.5);
        if (P.pos >= 100) { P.pos = 55; setP('stun', 1.0); P.guard = false; pop('YOUR GUARD BROKE', 'meh'); }
      } else {
        var dmg = A.dmg * (P.st === 'light' || P.st === 'heavy' ? 1.3 : 1);
        P.hp -= dmg; P.pos = Math.min(99, P.pos + 6); P.lastPosT = B.T;
        if (P.st !== 'stun') setP('hit', 0.32);
        hurtFlash(A.red ? 0.9 : 0.6); _sfxHit(); _buzz(120); shakeK(A.red ? 0.5 : 0.3);
        B.hits = 0; P.combo = 0;
        if (P.hp <= 0) { B.st = 'youko'; B.koT = B.T; return; }
      }
      if (A.next) { f.atk = A.next; setSt(f, 'wind'); f.wind = 0.36 * (hasTouchScreen ? 1.2 : 1); showTell(f); }
      else setSt(f, 'recover');
    }

    // ── Reinforcements ──
    function callGuards() {
      B.wave2 = true;
      sub('SYNDICATE INTERROGATOR', 'GUARDS! In here, now!', 2.2);
      B.doorT = B.T;
      [[1.45, -0.5], [1.85, 0.5]].forEach(function(o, i) {
        var g = person(0x3a1f1f, 0xff3a1a); g.position.set(o[0], 0, -3.7); guard.parent.add(g);
        var f = newFoe(g, false, 'GUARD'); f.hp = f.maxHp = 60; setSt(f, 'enter'); f.enterTo = new THREE.Vector3(o[1] * 2.2, 0, -1.6); f.enterDelay = i * 0.6;
        foes.push(f);
      });
    }

    function tickBrawl(rdt, mdx) {
      if (B.intro) return;
      var sc = 1;
      if (B.stop > 0) { B.stop -= rdt; sc = 0.05; } else if (B.slow > 0) { B.slow -= rdt; sc = 0.3; }
      var dt = rdt * sc;
      B.T += dt;
      tickFx(dt);

      // ── You knocked out ──
      if (B.st === 'youko') {
        var y = Math.min(1, (B.T - B.koT) / 0.8);
        camAt(tv.set(P.x + 0.2 * y, 1.64 - 1.2 * y, P.z + 0.3 * y).clone(), tw.set(P.x + P.dir.x, 2.6 * y + 1.5 * (1 - y), P.z + P.dir.z).clone(), 0.9 * y);
        if (B.T - B.koT > 0.3 && !B.koSaid) { B.koSaid = 1; fade(1, '#000', 900); sub('SYNDICATE INTERROGATOR', 'Stay down, Imperial.', 2); }
        if (B.T - B.koT > 2.6) { sub(null); enterBrawl(); fade(0, '#000', 700); pop('GET UP', 'big'); }
        return;
      }

      // ── Inputs from the flight controls ──
      B.mx = (B.mx + mdx * 0.006) * Math.exp(-7 * rdt);
      var sx = flight.touchStick ? flight.touchStick.x : B.mx, sy = flight.touchStick ? flight.touchStick.y : 0;
      var side = flight.rollIn > 0 || sx < -0.45 ? -1 : flight.rollIn < 0 || sx > 0.45 ? 1 : 0;   // -1 left, +1 right
      var dodgeEdge = side && side !== B.lastSide ? side : 0; B.lastSide = side;
      var guardIn = flight.throttleIn < 0 || sy > 0.5;
      var free = P.st === 'idle';
      if (guardIn && !P.guardHeld) P.guardT0 = B.T;
      P.guardHeld = guardIn;
      P.guard = guardIn && free;
      if (P.guard && B.T - P.lastPosT > 0.1) {}  // (held guard: posture only fills from hits)
      var pk = (B.T - P.st0) / P.dur;
      if (!B.won) {
        if (dodgeEdge && (free || (P.st === 'light' && pk > 0.45) || P.st === 'hit') && B.T > P.dodgeCd) {
          setP('dodge', 0.36); P.dodgeDir = dodgeEdge; P.dodgeCd = B.T + 0.5; P.iUntil = B.T + 0.34; P.dodgeFrom = { x: P.x, z: P.z };
        } else if (edgeL && !P.guardHeld) {
          if (free) startLight(); else if (P.st === 'light') P.queued = 'L';
        } else if (edgeR && !P.guardHeld) {
          if (free || (P.st === 'light' && pk > 0.4)) startHeavy(); else if (P.st === 'light') P.queued = 'R';
        }
      }
      function startLight() {
        var idx = B.T - P.lastLightT < 0.75 ? (P.combo + 1) % 4 : 0;
        P.combo = idx; P.cur = LIGHT[idx]; P.hitDone = false; P.queued = null; setP('light', 0.3);
      }
      function startHeavy() { P.cur = { kind: 'shove' }; P.hitDone = false; P.queued = null; setP('heavy', 0.55); }

      // ── You ──
      B.tgt = pickTarget();
      var tgt = B.tgt;
      if (tgt) {                                   // auto lock-on: turn to face the target
        tw.set(tgt.g.position.x - P.x, 0, tgt.g.position.z - P.z).normalize();
        var a = Math.atan2(P.dir.x, P.dir.z), b = Math.atan2(tw.x, tw.z), da = ((b - a + Math.PI * 3) % (Math.PI * 2)) - Math.PI;
        var rate = (B.attacker === tgt ? 9 : 5) * dt;
        a += Math.max(-rate, Math.min(rate, da));
        P.dir.set(Math.sin(a), 0, Math.cos(a));
      }
      pk = (B.T - P.st0) / P.dur;
      if (P.st === 'light' || P.st === 'heavy') {
        var heavy = P.st === 'heavy';
        if (tgt && !P.hitDone && dist2(tgt) > 1.05) { var step = (heavy ? 2.6 : 2.2) * dt; P.x += P.dir.x * step; P.z += P.dir.z * step; }   // lunge in
        if (!P.hitDone && pk >= (heavy ? 0.52 : 0.38)) { P.hitDone = true; playerHit(heavy); if (!heavy) P.lastLightT = B.T + P.dur * 0.62; }
        if (pk >= 1) {
          var q = P.queued; setP('idle');
          if (q === 'L') startLight(); else if (q === 'R') startHeavy();
        }
      } else if (P.st === 'dodge') {
        var e = Math.min(1, pk), ee = e * (2 - e);
        var px = -P.dir.z * P.dodgeDir, pz = P.dir.x * P.dodgeDir;     // perpendicular: +1 = to your right
        P.x = P.dodgeFrom.x + (px * 0.8 - P.dir.x * 0.2) * ee; P.z = P.dodgeFrom.z + (pz * 0.8 - P.dir.z * 0.2) * ee;
        if (pk >= 1) setP('idle');
      } else if (P.st === 'hit' || P.st === 'stun') { if (pk >= 1) setP('idle'); }
      else if (P.st === 'takedown') {
        if (!P.tdDone && pk > 0.42) { P.tdDone = true; takedownImpact(P.td); }
        if (pk >= 1) setP('idle');
      }
      if (B.T - P.lastPosT > 1.5 && !P.guard) P.pos = Math.max(0, P.pos - 14 * dt);
      if (B.T - B.hitsT > 1.4) B.hits = 0;
      // stay in the room and out of their bodies
      foes.forEach(function(f) {
        if (!alive(f)) return;
        var dx = P.x - f.g.position.x, dz = P.z - f.g.position.z, d = Math.sqrt(dx * dx + dz * dz);
        if (d < 0.78 && d > 1e-4) { P.x = f.g.position.x + dx / d * 0.78; P.z = f.g.position.z + dz / d * 0.78; }
      });
      P.x = Math.max(-RX, Math.min(RX, P.x)); P.z = Math.max(-RZ, Math.min(RZ, P.z));

      // ── Them ──
      if (!B.wave2 && foes[0].hp < foes[0].maxHp * 0.6) callGuards();
      if (B.doorT !== undefined && door) door.position.x = 1.6 + Math.min(1, (B.T - B.doorT) * 2.5) * 1.15;
      if (!B.won && !B.attacker) {
        B.tokenT -= dt;
        if (B.tokenT <= 0) {
          if (!B.next || !alive(B.next) || B.next.st !== 'idle') {
            var cands = foes.filter(function(f) { return f.st === 'idle'; });
            cands.sort(function(f1, f2) { return dist2(f1) - dist2(f2); });
            B.next = cands.length ? cands[Math.random() < 0.7 ? 0 : cands.length - 1] : null;
            B.nextT = B.T;
          }
          if (B.next && (dist2(B.next) < 1.4 || (B.T - B.nextT > 2.5 && dist2(B.next) < 1.9))) startAttack(B.next);
        }
      }
      foes.forEach(function(f) { tickFoe(f, dt); });
      if (B.won && B.T - B.wonT > 1.0 && !B.kickAsked) { B.kickAsked = 1; ask('STOMP <kbd>F</kbd>', function() { enter('kick'); }); }

      // ── Camera + fists ──
      B.shake = Math.max(0, B.shake - rdt * 1.6);
      var dodgeTilt = P.st === 'dodge' ? Math.sin(Math.min(1, pk) * Math.PI) * P.dodgeDir : 0;
      var eye = tv.set(P.x, 1.64 - (P.st === 'stun' ? 0.12 : 0) - Math.abs(dodgeTilt) * 0.1 - (P.guard ? 0.04 : 0), P.z).clone();
      if (P.st === 'takedown') eye.addScaledVector(P.dir, Math.sin(Math.min(1, pk) * Math.PI) * 0.35).y -= Math.sin(Math.min(1, pk) * Math.PI) * 0.25;
      eye.x += (Math.random() - 0.5) * B.shake * 0.12; eye.y += (Math.random() - 0.5) * B.shake * 0.12;
      var look = eye.clone().addScaledVector(P.dir, 2); look.y = B.won ? 0.9 : (P.st === 'takedown' ? 1.1 : 1.5);
      camAt(eye, look, -dodgeTilt * 0.16 + (P.st === 'hit' ? (Math.random() - 0.5) * 0.08 : 0));
      poseFists(pk);
      bars();
    }

    function tickFoe(f, dt) {
      var g = f.g, U = g.userData, gp = g.position, age = B.T - f.st0;
      var dx = P.x - gp.x, dz = P.z - gp.z, d = Math.sqrt(dx * dx + dz * dz) || 1e-4;
      var wantYaw = Math.atan2(dx, dz);
      if (f.st !== 'down' && f.st !== 'broken' && f.st !== 'knocked') {
        var dy = ((wantYaw - f.yaw + Math.PI * 3) % (Math.PI * 2)) - Math.PI;
        f.yaw += Math.max(-5 * dt, Math.min(5 * dt, dy));
      }
      var spd = f.boss ? 1.35 : 1.6;
      if (f.st === 'enter') {
        if (age > f.enterDelay) {
          var tx = f.enterTo.x - gp.x, tz = f.enterTo.z - gp.z, td = Math.hypot(tx, tz);
          if (td > 0.1) { gp.x += tx / td * 2.2 * dt; gp.z += tz / td * 2.2 * dt; }
          if (td < 0.15 || age > 2.4 + f.enterDelay) setSt(f, 'idle');
        }
      } else if (f.st === 'idle') {
        if (B.T - f.lastHit > 1.6) f.pos = Math.max(0, f.pos - 9 * dt);
        var want = f === B.next ? 1.2 : 2.3;
        var radial = (d - want), mv = Math.max(-spd, Math.min(spd, radial * 3)) * dt;
        gp.x += dx / d * mv; gp.z += dz / d * mv;
        if (f !== B.next) { gp.x += -dz / d * f.circle * 0.7 * dt; gp.z += dx / d * f.circle * 0.7 * dt; if (Math.random() < dt * 0.3) f.circle *= -1; }
      } else if (f.st === 'wind') {
        if (age >= f.wind) enemyStrike(f);
        else if (d > 1.15) { gp.x += dx / d * 0.8 * dt; gp.z += dz / d * 0.8 * dt; }   // step into it
      } else if (f.st === 'recover') { if (age > 0.55) { releaseToken(f); setSt(f, 'idle'); } }
      else if (f.st === 'stagger') { if (age > f.stagDur) { if (B.attacker === f) releaseToken(f); setSt(f, 'idle'); } }
      else if (f.st === 'hit') { if (age > 0.3) { if (B.attacker === f) releaseToken(f); setSt(f, 'idle'); } }
      else if (f.st === 'broken') {
        if (age > 2.6) { f.pos = f.maxPos * 0.45; setSt(f, 'idle'); if (B.tdFoe === f) { B.tdFoe = null; if (actionWanted) { actionWanted = null; ui.act.style.display = 'none'; } } }
      } else if (f.st === 'knocked') { if (age > 2.0) setSt(f, 'idle'); }
      // keep them apart and on the floor
      foes.forEach(function(o) {
        if (o === f || !alive(o) || !alive(f)) return;
        var ox = gp.x - o.g.position.x, oz = gp.z - o.g.position.z, od = Math.hypot(ox, oz);
        if (od < 0.8 && od > 1e-4) { gp.x += ox / od * (0.8 - od) * 0.5; gp.z += oz / od * (0.8 - od) * 0.5; }
      });
      if (f.st !== 'enter') { gp.x = Math.max(-RX, Math.min(RX, gp.x)); gp.z = Math.max(-RZ, Math.min(RZ, gp.z)); }
      poseFoe(f, age);
    }

    function poseFoe(f, age) {
      var g = f.g, U = g.userData;
      var bob = Math.sin(B.T * 3.1 + (f.boss ? 0 : 1.7)) * 0.025;
      g.rotation.y = f.yaw; g.rotation.x = 0; g.position.y = 0;
      U.torso.rotation.set(0, 0, 0);
      var Lp = new THREE.Vector3(0.17, 0.88 + bob, 0.36), Rp = new THREE.Vector3(-0.17, 0.88 + bob, 0.36);
      var vis = 0.8;
      if (f.st === 'wind') {
        var A = ATK[f.atk], k = Math.min(1, age / f.wind);
        if (A.red) { Lp.set(0.25, 1.25 + k * 0.25, 0.05); Rp.set(-0.25, 1.25 + k * 0.25, 0.05); U.torso.rotation.x = -k * 0.3; vis = 1 + k * 2.5; }
        else if (f.atk === 'hook') { Lp.set(0.42 + k * 0.15, 0.98, -0.12 * k); U.torso.rotation.y = k * 0.5; vis = 1 + k * 1.6; }
        else { Rp.set(-0.15, 1.0, 0.18 - k * 0.2); U.torso.rotation.y = -k * 0.25; vis = 1 + k * 1.6; }
      } else if (f.strikeT !== undefined && B.T - f.strikeT < 0.16 && (f.st === 'recover' || f.st === 'wind')) {
        var h = 1 - (B.T - f.strikeT) / 0.16;
        Rp.set(-0.05, 1.0, 0.36 + h * 0.6); Lp.set(0.05, 1.0, 0.36 + h * 0.6 * (f.atk === 'heavy' ? 1 : 0.2));
        U.torso.rotation.x = h * 0.25;
      } else if (f.st === 'hit' || f.st === 'stagger') {
        var kk = f.st === 'hit' ? Math.max(0, 1 - age / 0.3) : Math.max(0, 1 - age / f.stagDur);
        U.torso.rotation.x = -kk * (f.st === 'stagger' ? 0.5 : 0.35); Lp.set(0.3, 0.7, 0.2); Rp.set(-0.3, 0.7, 0.2);
      } else if (f.st === 'broken') {
        U.torso.rotation.x = 0.35 + Math.sin(B.T * 9) * 0.04; Lp.set(0.3, 0.45, 0.15); Rp.set(-0.3, 0.45, 0.15);
        vis = 0.3 + Math.random() * 0.8;
      } else if (f.st === 'knocked') {
        var down = age < 1.4 ? Math.min(1, age / 0.35) : Math.max(0, 1 - (age - 1.4) / 0.6);
        g.rotation.x = -1.35 * down; g.position.y = 0.1 * down; Lp.set(0.45, 0.6, -0.1); Rp.set(-0.45, 0.6, -0.1);
      } else if (f.st === 'down') {
        f.fall = Math.min(1, age / 0.8);
        var fall = f.fall * f.fall;
        g.rotation.x = -1.48 * fall; g.position.y = 0.12 * fall;
        Lp.set(0.45, 0.6, -0.1); Rp.set(-0.45, 0.6, -0.1);
        vis = f.boss ? 0.6 + Math.random() * 0.4 : Math.max(0, 0.8 - age);
      } else if (f.st === 'idle' && f !== B.next) { Lp.y -= 0.05; Rp.y -= 0.05; }
      U.visor.material.emissiveIntensity = vis;
      limb(U.L, Lp); limb(U.R, Rp);
    }

    function poseFists(pk) {
      var bl = P.guard ? 1 : 0, k = Math.min(1, pk || 0), ext = k < 0.4 ? k / 0.4 : Math.max(0, 1 - (k - 0.4) / 0.6);
      ['L', 'R'].forEach(function(s) {
        var F = fists[s], sg = s === 'L' ? -1 : 1;
        var x = sg * (0.2 - bl * 0.1), y = -0.2 + bl * 0.14, z = -0.42 + bl * 0.08, rx = bl * 0.4, rz = sg * bl * 0.3;
        if (P.st === 'light' && P.cur && P.cur.hand === s) {
          if (P.cur.kind === 'hook') { x = sg * (0.36 - ext * 0.42); z = -0.42 - ext * 0.3; y = -0.16 + ext * 0.06; rz = -sg * ext * 0.6; }
          else if (P.cur.kind === 'elbow') { x = sg * (0.2 - ext * 0.18); y = -0.16 + ext * 0.12; z = -0.3 - ext * 0.12; rx = -ext * 0.6; }
          else { x = sg * (0.2 - ext * 0.14); z = -0.42 - ext * 0.45; y = -0.2 + ext * 0.08; }
        } else if (P.st === 'heavy') { var e2 = k < 0.52 ? k / 0.52 * 0.25 : Math.max(0, 1 - (k - 0.52) / 0.48); if (k >= 0.4 && k < 0.6) e2 = 1; x = sg * 0.16; z = -0.42 - e2 * 0.5; y = -0.18 + e2 * 0.05; rx = -0.3; }
        else if (P.st === 'takedown') { var e3 = Math.sin(k * Math.PI); x = sg * 0.12; y = -0.1 + e3 * 0.12 - (k > 0.42 ? (k - 0.42) * 0.6 : 0); z = -0.45 - e3 * 0.35; rx = -0.5 * e3; }
        else if (P.st === 'stun') { y = -0.36; z = -0.38; }
        F.g.position.set(x, y, z); F.g.rotation.set(rx, 0, rz);
      });
    }

    // ══ 5. The stomp ══
    // He's down on his back: you step over him and stomp, twice
    var _downAt = new THREE.Vector3(0, 0.28, -1.75), _downF = new THREE.Vector3(0, 0, 1);   // where the boot lands (room space) / the way his feet point
    var _camD = new THREE.Vector3(0, 0, 1);                       // from his head toward where you stand
    function enterKick() {
      ui.tell.className = ''; ui.bars.style.display = 'none'; ui.help.style.display = 'none';
      document.body.classList.remove('l2-brawl'); _brawlLabels(false); hideTouchControls();
      if (!B) B = {};
      B.k0 = t; B.KT = 0; B.kslow = 0; B.stomps = 0; B.drip = 0;
      if (!B.T) { _downF.set(0, 0, 1); _downAt.set(0, 0.28, -1.75); }      // (jumped straight here in a test)
      // The boot comes down on his head: wherever it ended up when he fell
      if (B.T && guard && guard.userData.head) {
        var hp0 = guard.userData.head.getWorldPosition(new THREE.Vector3()).sub(ROOM);
        _downAt.set(hp0.x, Math.max(0.2, hp0.y), hp0.z);
      }
      // Where to stand: next to his head with a clear view (not through the table, not
      // in a wall) and open floor on the far side to kick him into
      _camD.set(_downF.x, 0, _downF.z).normalize();
      if (table) {
        var best = -1e9, tp = table.position;
        for (var k = 0; k < 8; k++) {
          var ang = Math.atan2(_downF.x, _downF.z) + k * Math.PI / 4, d = new THREE.Vector3(Math.sin(ang), 0, Math.cos(ang));
          var cx = _downAt.x + d.x * 1.3, cz = _downAt.z + d.z * 1.3, fx = _downAt.x - d.x * 2.2, fz = _downAt.z - d.z * 2.2;
          var sc = -k * 0.05;                                            // prefer standing at his feet
          if (Math.abs(cx) > RX - 0.15 || Math.abs(cz) > RZ - 0.15) sc -= 10;      // in a wall
          // table between you and him, or right where you'd stand
          for (var q = 0; q <= 4; q++) { var sx = _downAt.x + d.x * 1.3 * q / 4, sz = _downAt.z + d.z * 1.3 * q / 4; if (Math.hypot(sx - tp.x, sz - tp.z) < 1.0) sc -= 4; }
          sc += Math.min(Math.abs(fx) < RX ? 1 : 0, Math.abs(fz) < RZ ? 1 : 0) * 1.5;   // room to fly
          if (Math.hypot(fx - tp.x, fz - tp.z) < 1.0) sc -= 1;
          if (sc > best) { best = sc; _camD.copy(d); }
        }
      }
      var leg = new THREE.Group(), legM = std(0x2b3340), bootM = std(0x15181d);
      var shin = new THREE.Mesh(new THREE.BoxGeometry(0.15, 0.7, 0.15), legM); shin.position.y = 0.42; leg.add(shin);
      var boot = new THREE.Mesh(new THREE.BoxGeometry(0.17, 0.14, 0.32), bootM); boot.position.set(0, 0.04, -0.06); leg.add(boot);
      var sole = new THREE.Mesh(new THREE.BoxGeometry(0.18, 0.04, 0.34), std(0x0b0c0e, 0xff8a1a, 0)); sole.position.set(0, -0.04, -0.06); leg.add(sole);
      leg.userData.sole = sole;
      leg.rotation.y = Math.atan2(-_camD.x, -_camD.z) + Math.PI;
      scene.add(leg); set.push(leg); fists.leg = leg;
      fists.L.g.visible = fists.R.g.visible = false;
      _buzz(80);
    }
    function stompImpact(n) {
      var heavy = n === 2, c = _downAt.clone(); c.y = 0.3;
      sparkBurst(c, heavy ? 150 : 70, heavy ? 4.6 : 3.4, 1.0, _spSienna);
      flashAt(tv.copy(c).setY(0.6), 0xd2723a, heavy ? 5 : 3);
      _sfxHit(); _sfxExplosion(heavy); _buzz(heavy ? 300 : 150);
      B.shake = heavy ? 1.0 : 0.55; B.kstop = heavy ? 0.16 : 0.08; if (heavy) B.kslow = 0.6;
      B.drip = 0.7;
      fists.leg.userData.sole.material.emissiveIntensity = 3;
      ui.fade.style.transition = 'none'; ui.fade.style.background = '#c8743a'; ui.fade.style.opacity = heavy ? '0.55' : '0.3';
      setTimeout(function() { if (ui) { ui.fade.style.transition = 'opacity 380ms'; ui.fade.style.opacity = '0'; } }, 40);
      // a ring of dust and a crack in the floor under him
      var ring = new THREE.Mesh(new THREE.RingGeometry(0.2, 0.3, 32), new THREE.MeshBasicMaterial({ color: heavy ? 0xd2905a : 0x9a8f80, transparent: true, opacity: 0.8, depthWrite: false, side: THREE.DoubleSide }));
      ring.rotation.x = -Math.PI / 2; ring.position.copy(ROOM).add(tv.set(_downAt.x, 0.02, _downAt.z)); scene.add(ring); set.push(ring);
      B.rings = (B.rings || []).concat([{ m: ring, t: 0 }]);
      guard.userData.visor.material.emissiveIntensity = heavy ? 0 : 0.25;
      B.headHit = 0.25;                                     // the head takes it: squash + jolt
      guard.userData.torso.rotation.x = heavy ? 0.18 : 0.08;
    }
    function tickKick(rdt) {
      var sc = 1;
      if (B.kstop > 0) { B.kstop -= rdt; sc = 0.04; } else if (B.kslow > 0) { B.kslow -= rdt; sc = 0.28; }
      var dt = rdt * sc; B.KT += dt; var a = B.KT;
      tickFx(dt);
      // raise (0–0.4) slam (0.5–0.6) · raise (0.75–1.1) slam (1.25–1.33)
      var up1 = Math.min(1, a / 0.4), dn1 = a < 0.5 ? 0 : Math.min(1, (a - 0.5) / 0.1);
      var up2 = a < 0.75 ? 0 : Math.min(1, (a - 0.75) / 0.35), dn2 = a < 1.25 ? 0 : Math.min(1, (a - 1.25) / 0.08);
      var lift = a < 0.75 ? up1 * (1 - dn1) : up2 * 1.25 * (1 - dn2);
      var y = _downAt.y + 0.02 + lift * 0.62;
      var fwd = a < 0.75 ? 0.45 - up1 * 0.35 : 0.1;
      fists.leg.position.copy(ROOM).add(tv.set(_downAt.x + _camD.x * fwd + _camD.z * 0.08, y, _downAt.z + _camD.z * fwd - _camD.x * 0.08));
      fists.leg.rotation.x = -0.25 * lift;
      if (dn1 >= 1 && B.stomps === 0) { B.stomps = 1; stompImpact(1); }
      if (dn2 >= 1 && B.stomps === 1) { B.stomps = 2; stompImpact(2); }
      if (guard && guard.userData.head) {
        var hd = guard.userData.head, hk = Math.max(0, B.headHit || 0) / 0.25;
        if (B.headHit > 0) B.headHit -= dt;
        hd.scale.set(1 + hk * 0.18, 1 - hk * 0.3, 1 + hk * 0.18);
        hd.rotation.z = (B.stomps ? (B.stomps === 2 ? 0.35 : 0.15) : 0) * (1 - hk * 0.4);   // knocked to the side
      }
      var sole = fists.leg.userData.sole;
      sole.material.emissiveIntensity = Math.max(0, sole.material.emissiveIntensity - dt * 4);
      if (B.drip > 0) { B.drip -= dt; if (Math.random() < 0.7) sparkBurst(tv.set(_downAt.x + (Math.random() - 0.5) * 0.3, 0.3, _downAt.z + (Math.random() - 0.5) * 0.3).clone(), 2, 1.6, 0.8, _spSienna); }
      (B.rings || []).forEach(function(r) { r.t += dt; var s = 1 + r.t * 9; r.m.scale.set(s, s, s); r.m.material.opacity = Math.max(0, 0.8 - r.t * 1.4); });
      // Then the kick: draw the leg back (1.9–2.25), swing through (2.25–2.35), and he goes flying
      if (B.stomps === 2 && a > 1.9) {
        var back = Math.min(1, (a - 1.9) / 0.35), thru = a < 2.25 ? 0 : Math.min(1, (a - 2.25) / 0.1);
        var swing = back * (1 - thru) * 0.55 - thru * 0.45;                 // + toward you, - through him
        fists.leg.position.copy(ROOM).add(tv.set(_downAt.x + _camD.x * (0.55 + swing), 0.3 + back * 0.12 + thru * 0.18, _downAt.z + _camD.z * (0.55 + swing)));
        fists.leg.rotation.x = -0.6 * back + 1.1 * thru;
        if (thru >= 1 && !B.rag) kickAway();
        if (a > 2.7) fists.leg.position.y -= Math.min(1.2, (a - 2.7) * 2.5);   // foot back down, out of view
      }
      if (B.rag) tickRagdoll(dt);
      B.shake = Math.max(0, (B.shake || 0) - rdt * 1.4);
      // Standing over him, looking down
      var p = new THREE.Vector3(_downAt.x + _camD.x * (1.3 - Math.min(0.25, a * 0.5)), 1.66, _downAt.z + _camD.z * (1.3 - Math.min(0.25, a * 0.5)));
      p.x += (Math.random() - 0.5) * B.shake * 0.15; p.y += (Math.random() - 0.5) * B.shake * 0.15;
      // Look at his head; once he's kicked, follow the body across the room
      if (!B.look) B.look = new THREE.Vector3(_downAt.x + _camD.x * 0.1, _downAt.y, _downAt.z + _camD.z * 0.1);
      if (B.rag) B.look.lerp(tv.copy(B.rag.pivot.position).setY(Math.max(0.2, B.rag.pivot.position.y)), 1 - Math.exp(-7 * dt));
      camAt(p, B.look, (Math.random() - 0.5) * B.shake * 0.05);
      if (a > 3.0 && !B.said2) { B.said2 = 1; sub('YOU', 'Thanks for the keycard.', 2); }
      if (a > 4.6) enter('hangar');
    }
    // The kick: he goes flying, a limp body tumbling across the floor into the wall
    function kickAway() {
      var dir = new THREE.Vector3(-_camD.x, 0, -_camD.z).normalize();
      var side = new THREE.Vector3(dir.z, 0, -dir.x).multiplyScalar((Math.random() - 0.5) * 1.2);
      // Spin him about his middle, not his feet: hang him off a pivot at the body centre
      var pivot = new THREE.Group(), feet = guard.position.clone(), head = _downAt.clone().setY(0.2);
      pivot.position.copy(feet).add(head).multiplyScalar(0.5).setY(0.22);
      guard.parent.add(pivot); pivot.attach(guard);
      B.rag = { pivot: pivot, v: dir.multiplyScalar(5.2).add(side).setY(3.4), w: new THREE.Vector3((Math.random() - 0.5) * 8, (Math.random() - 0.5) * 6, (Math.random() - 0.5) * 8), t: 0, rest: false };
      var c = _downAt.clone(); c.y = 0.35;
      sparkBurst(c, 60, 3.2, 0.9, _spSienna);
      flashAt(tv.copy(c).setY(0.6), 0xd2723a, 2.5);
      _sfxHit(); _sfxExplosion(false); _buzz(200);
      B.shake = Math.max(B.shake || 0, 0.6); B.kstop = 0.09; B.kslow = 0.35;
    }
    function tickRagdoll(dt) {
      var R = B.rag, g = R.pivot; if (!guard || R.rest) return;
      var U = guard.userData, p = g.position;
      R.t += dt;
      R.v.y -= 9.8 * dt;
      p.addScaledVector(R.v, dt);
      g.rotation.x += R.w.x * dt; g.rotation.y += R.w.y * dt; g.rotation.z += R.w.z * dt;
      // Floor: thump, lose energy, skid
      if (p.y < 0.2) {
        p.y = 0.2;
        if (R.v.y < -1.2) { sparkBurst(tv.set(p.x, 0.15, p.z).clone(), 10, 1.8, 0.6, _spSienna); _sfxHit(); B.shake = Math.max(B.shake, 0.25); }
        R.v.y = Math.abs(R.v.y) > 1.2 ? -R.v.y * 0.32 : 0;
        R.v.x *= 0.72; R.v.z *= 0.72; R.w.multiplyScalar(0.62);
      }
      // Once he's sliding along the floor, ease him flat on his back or front (whichever is nearer)
      if (p.y <= 0.201 && R.t > 0.7) {
        R.w.multiplyScalar(Math.exp(-4 * dt));
        // the pivot started with him lying flat, so flat = a whole number of half turns
        var k = 1 - Math.exp(-6 * dt);
        g.rotation.x += (Math.round(g.rotation.x / Math.PI) * Math.PI - g.rotation.x) * k;
        g.rotation.z += (Math.round(g.rotation.z / Math.PI) * Math.PI - g.rotation.z) * k;
      }
      // Walls
      var WX = RX - 0.3, WZ = RZ - 0.3;          // his centre: keep limbs out of the walls
      if (Math.abs(p.x) > WX) { p.x = Math.sign(p.x) * WX; R.v.x *= -0.4; R.w.z += (Math.random() - 0.5) * 6; _sfxHit(); B.shake = Math.max(B.shake, 0.3); }
      if (Math.abs(p.z) > WZ) { p.z = Math.sign(p.z) * WZ; R.v.z *= -0.4; R.w.x += (Math.random() - 0.5) * 6; _sfxHit(); B.shake = Math.max(B.shake, 0.3); }
      // Limp limbs: arms and head flop with the tumble, settling as it slows
      var e = Math.min(1, R.v.length() / 5 + R.w.length() / 10), tt = R.t;
      limb(U.L, tv.set(0.42 + Math.sin(tt * 13) * 0.3 * e, 0.55 + Math.cos(tt * 11) * 0.45 * e, -0.15 + Math.sin(tt * 9) * 0.35 * e).clone());
      limb(U.R, tv.set(-0.42 + Math.sin(tt * 12 + 1) * 0.3 * e, 0.55 + Math.cos(tt * 10 + 2) * 0.45 * e, -0.15 + Math.cos(tt * 8) * 0.35 * e).clone());
      U.head.rotation.x = Math.sin(tt * 15) * 0.5 * e; U.head.rotation.z = 0.35 + Math.cos(tt * 12) * 0.4 * e;
      U.torso.rotation.x = Math.sin(tt * 7) * 0.25 * e;
      if (p.y <= 0.201 && R.v.lengthSq() < 0.05 && R.t > 0.6) {
        // Come to rest lying flat, whichever way he landed
        R.rest = true; R.w.set(0, 0, 0);
      }
      if (R.t > 1.6 && !R.rest) { R.w.multiplyScalar(Math.exp(-3 * dt)); R.v.x *= Math.exp(-2 * dt); R.v.z *= Math.exp(-2 * dt); }
    }

    // ══ 6. Run for the fighter ══
    function enterHangar() {
      fade(1, '#000', 700);
      later(800, function() { sub('', '', 0); ui.sub.innerHTML = '<b>THE SYNDICATE OUTPOST</b>Two decks down, your fighter is right where they left it. The alarms start as the canopy closes.'; ui.sub.style.opacity = '1'; subUntil = t + 3.6; });
    }
    function tickHangar(dt) {
      if (subUntil && t > subUntil) sub(null);
      if (t > 4.6) enter('escape');
    }

    // ══ 7. Escape: a dogfight inside the outpost ══
    function buildOutpost() {
      var root = new THREE.Group(); onScene(root);
      var L = OP.z0 - OP.z1, cz = (OP.z0 + OP.z1) / 2;
      var wallM = std(0x2b3036, 0, 0, 0.85); wallM.side = THREE.DoubleSide;
      // Walls, ceiling and the back wall; the far end (behind the exit door) is open to space
      [[OP.hw, 0, cz, 0, -Math.PI / 2, L, OP.hh * 2], [-OP.hw, 0, cz, 0, Math.PI / 2, L, OP.hh * 2], [0, OP.hh, cz, Math.PI / 2, 0, OP.hw * 2, L],
       [0, 0, OP.z0, 0, Math.PI, OP.hw * 2, OP.hh * 2]].forEach(function(w) {
        var m = new THREE.Mesh(new THREE.PlaneGeometry(w[5], w[6]), wallM); m.position.set(w[0], w[1], w[2]); m.rotation.set(w[3], w[4], 0); root.add(m);
      });
      var strip = std(0x220606, 0xff4a1a, 1.4), amber = std(0x221404, 0xffb347, 1.2), floorM = std(0x24282d, 0, 0, 0.9);
      var fl = new THREE.Mesh(new THREE.PlaneGeometry(OP.hw * 2 - 1, L - 1), floorM); fl.rotation.x = -Math.PI / 2; fl.position.set(0, -OP.hh + 0.3, cz); root.add(fl);
      for (var z = OP.z0 - 30; z > OP.z1 + 10; z -= 60) {
        // ribs around the hall + light strips
        [[0, OP.hh - 1, OP.hw * 2, 2, 4], [0, -OP.hh + 1, OP.hw * 2, 2, 4], [OP.hw - 1, 0, 2, OP.hh * 2, 4], [-OP.hw + 1, 0, 2, OP.hh * 2, 4]].forEach(function(r) {
          var m = new THREE.Mesh(new THREE.BoxGeometry(r[2], r[3], r[4]), std(0x1a1d22)); m.position.set(r[0], r[1], z); root.add(m);
        });
        [-1, 1].forEach(function(s) { var l = new THREE.Mesh(new THREE.BoxGeometry(0.6, 3, 18), (z / 60 | 0) % 2 ? strip : amber); l.position.set(s * (OP.hw - 2.2), OP.hh - 12, z - 30); root.add(l); });
        var c = new THREE.Mesh(new THREE.BoxGeometry(30, 0.6, 2.4), amber); c.position.set(0, OP.hh - 1.5, z - 30); root.add(c);
      }
      // Pillars to fly around, parked fighters and cargo
      op = { pillars: [], doors: [], root: root, hurtCd: 0 };
      [[-38, 520], [36, 470], [0, 400], [-30, 330], [40, 260], [-44, 40], [30, -60], [-10, -170], [44, -260], [-36, -360], [20, -470], [-20, -560]].forEach(function(p) {
        var col = new THREE.Mesh(new THREE.CylinderGeometry(6, 7, OP.hh * 2, 10), std(0x30353c)); col.position.set(p[0], 0, p[1]); root.add(col);
        var ring = new THREE.Mesh(new THREE.TorusGeometry(6.6, 0.4, 6, 18), strip); ring.rotation.x = Math.PI / 2; ring.position.set(p[0], 6, p[1]); root.add(ring);
        op.pillars.push({ x: p[0], z: p[1], r: 7.5 });
      });
      for (var i = 0; i < 14; i++) {
        var ship = buildEnemyShip(i % 2 ? 'striker' : 'interceptor', 0x553322, 1).group;
        ship.position.set((i % 2 ? 1 : -1) * (OP.hw - 14), -OP.hh + 3.2, OP.z0 - 60 - i * 95); ship.rotation.y = i % 2 ? -Math.PI / 2 : Math.PI / 2; root.add(ship);
        var crate = new THREE.Mesh(new THREE.BoxGeometry(8, 6, 8), std(i % 3 ? 0x3d342a : 0x2e3a30)); crate.position.set((i % 2 ? -1 : 1) * (OP.hw - 9), -OP.hh + 3.3, OP.z0 - 90 - i * 95); root.add(crate);
      }
      // Blast doors: the mid door and the way out
      [OP.door1, OP.z1 + 8].forEach(function(z, i) {
        var d = new THREE.Group(); d.position.set(0, 0, z); root.add(d);
        [-1, 1].forEach(function(s) {
          var half = new THREE.Mesh(new THREE.BoxGeometry(OP.hw, OP.hh * 2, 3), std(0x3a3f46, 0, 0, 0.6)); half.position.x = s * OP.hw / 2; d.add(half);
          var stripe = new THREE.Mesh(new THREE.BoxGeometry(OP.hw * 0.8, 3, 3.2), std(0x221404, 0xffb347, 1.0)); stripe.position.set(s * OP.hw / 2, 0, 0); d.add(stripe);
          half.userData.s = s; stripe.userData.s = s;
        });
        op.doors.push({ g: d, z: z, open: 0, opening: false, exit: i === 1 });
      });
      var sky = new THREE.PointLight(0xffc890, 0.7, 600, 1.2); sky.position.set(0, OP.hh - 6, 300); scene.add(sky); lights.push(sky);
      var sky2 = new THREE.PointLight(0xff7050, 0.7, 600, 1.2); sky2.position.set(0, OP.hh - 6, -320); scene.add(sky2); lights.push(sky2);
    }
    function guardCfg() {
      var c = getLevelConfig(196), fit = _shipFit();
      c.hp = Math.round(c.hp * 0.55 * fit.hp); c.fireDmg = Math.round(c.fireDmg * 0.8 * fit.dmg);
      c.col = 0xaa1a10; c.emit = 0x330000; c.fireCol = 0xff4a1a; c.tierName = 'SYNDICATE GUARD';
      return c;
    }
    function spawnGuards(n, z0, z1) {
      for (var i = 0; i < n; i++) {
        spawnEnemy();
        var e = enemies[enemies.length - 1];
        e.position.set((Math.random() - 0.5) * OP.hw * 1.2, (Math.random() - 0.5) * OP.hh, z0 + (z1 - z0) * (i + 0.5) / n);
      }
    }
    function enterEscape() {
      document.body.classList.remove('l2-scene');
      clearSet(); buildOutpost(); indoorBloom(true);
      eBullets.forEach(function(b) { scene.remove(b.mesh); }); eBullets = [];
      pBullets.forEach(function(b) { scene.remove(b.mesh); }); pBullets = [];
      enemies.forEach(function(e) { disposeGroup(e); scene.remove(e); }); enemies = [];
      hp = maxHp; heat = 0; overheated = false; missileAmmo = MAX_MISSILES;
      camera.position.set(0, -OP.hh + 14, OP.z0 - 30);
      camera.quaternion.set(0, 0, 0, 1); _resetFlight(); flight.throttle = 0.6;
      levelCfg = guardCfg(); spawnQ = 0;
      spawnGuards(3, OP.door1 + 330, OP.door1 + 60);
      later(1600, function() { if (phase === 'escape') _acx.callout('HULL RESTORED — 100%', 'kill'); });
      flightUi(true); document.body.classList.remove('hud-off');
      fade(0, '#000', 900); sub(null);
      showWaveMsg('ESCAPE THE OUTPOST');
      _acx.radio('SYNDICATE GUARD', 'The Imperial is loose in the hangar! Seal the blast doors!', true);
      B = { stage: 1 };
      refreshHUD(); refreshMissileHUD();
    }
    function pushOut(p, pr) {
      var hit = false;
      var mx = OP.hw - pr, my = OP.hh - pr;
      if (p.x > mx) { p.x = mx; hit = true; } if (p.x < -mx) { p.x = -mx; hit = true; }
      if (p.y > my) { p.y = my; hit = true; } if (p.y < -my) { p.y = -my; hit = true; }
      if (p.z > OP.z0 - pr) { p.z = OP.z0 - pr; hit = true; }
      op.pillars.forEach(function(c) {
        var dx = p.x - c.x, dz = p.z - c.z, d = Math.sqrt(dx * dx + dz * dz), r = c.r + pr;
        if (d < r && d > 0.001) { p.x = c.x + dx / d * r; p.z = c.z + dz / d * r; hit = true; }
      });
      op.doors.forEach(function(d) {
        if (d.open > 0.85) return;
        if (Math.abs(p.z - d.z) < 2 + pr) { p.z = p.z >= d.z ? d.z + 2 + pr : d.z - 2 - pr; hit = true; }
      });
      return hit;
    }
    function tickEscape(dt) {
      if (!op) return;
      op.hurtCd -= dt;
      if (pushOut(camera.position, 2.5)) {
        flight.vel.multiplyScalar(0.35);
        if (op.hurtCd <= 0) { op.hurtCd = 0.7; _acx.hurt(30); }
      }
      op.doors.forEach(function(d) {
        if (d.opening) d.open = Math.min(1, d.open + dt * 0.45);
        d.g.children.forEach(function(m) { m.position.x = m.userData.s * (OP.hw / 2 + d.open * OP.hw * 0.95); });
      });
      var alive = enemies.length;
      if (B.stage === 1 && alive === 0) {
        B.stage = 2; op.doors[0].opening = true;
        _acx.callout('BLAST DOOR OPENING', 'kill');
        _acx.radio('OVERWATCH · MIRA SOL', '…rden? Arden! I\'ve got your transponder! Get out of there!', true);
      }
      if (B.stage === 2 && camera.position.z < OP.door1 - 20) {
        B.stage = 3; spawnGuards(4, OP.door1 - 150, OP.z1 + 120);
        _acx.radio('SYNDICATE GUARD', 'He\'s through door one. All guards, kill him before the exit!', true);
      }
      if (B.stage === 3 && alive === 0) {
        B.stage = 4; op.doors[1].opening = true;
        _acx.callout('EXIT OPEN — GO!', 'kill');
      }
      if (B.stage === 4 && camera.position.z < OP.z1 + 4) {
        B.stage = 5; fade(1, '#fff', 700);
        later(800, function() { if (phase === 'escape') enter('aegis'); });
      }
    }
    function clampEnemy(e) {
      if (phase !== 'escape' || !op) return;
      pushOut(e.position, 3);
    }

    // ══ 8. The real Aegis ══
    function enterAegis() {
      clearSet(); indoorBloom(false);
      enemies.forEach(function(e) { disposeGroup(e); scene.remove(e); }); enemies = [];
      eBullets.forEach(function(b) { scene.remove(b.mesh); }); eBullets = [];
      pBullets.forEach(function(b) { scene.remove(b.mesh); }); pBullets = [];
      levelCfg = null; spawnQ = 0;
      ARENA_R = 2700;
      if (!savedFar) savedFar = camera.far;
      [camera, _chaseCam].forEach(function(c) { if (c) { c.far = 9000; c.updateProjectionMatrix(); } });
      hp = maxHp; heat = 0; overheated = false; missileAmmo = MAX_MISSILES;
      camera.position.set(0, 0, 700); camera.quaternion.set(0, 0, 0, 1); _resetFlight(); flight.throttle = 0.7;
      flightUi(true); document.body.classList.remove('hud-off', 'l2-scene');
      fade(0, '#fff', 1600); sub(null);
      showWaveMsg('THE AEGIS');
      spawnBoss({ kind: 'big' });
      later(2600, function() { if (phase === 'aegis') _acx.radio('OVERWATCH · MIRA SOL', "That's— that's the size of a city. Kai's report: there's a heat-exhaust vent on its top deck, near the stern. It's tiny, and it's the only thing that isn't armoured. Get above it!", true); });
      later(9000, function() { if (phase === 'aegis') _acx.callout('WEAK POINT: EXHAUST VENT — TOP DECK, STERN', 'kill'); });
      refreshHUD(); refreshMissileHUD();
    }

    function tick(dt, mdx) {
      t += dt;
      edgeL = _trigTap[0]; edgeR = _trigTap[1];
      _trigTap[0] = _trigTap[1] = false;
      // A click / tap on a gun answers any prompt (punches stay punches in the fight)
      if (actionWanted && (edgeL || edgeR)) { var fa = actionWanted; actionWanted = null; ui.act.style.display = 'none'; edgeL = edgeR = false; fa(); }
      if (phase === 'capture') tickCapture(dt);
      else if (phase === 'interro') tickInterro(dt);
      else if (phase === 'brawl') { tickBrawl(dt, mdx || 0); if (lamp) lamp.rotation.z = Math.sin(t * 0.9) * 0.1; }
      else if (phase === 'kick') tickKick(dt);
      else if (phase === 'hangar') tickHangar(dt);
      if (subUntil && t > subUntil) sub(null);
      _tickParticles(dt);
    }
    // Normal-flight phases: called from update() every frame
    function step(dt) {
      t += dt;
      if (phase === 'escape') tickEscape(dt);
      if (subUntil && t > subUntil) sub(null);
    }
    return {
      start: start, retry: retry, cleanup: cleanup, takeover: takeover, tick: tick, step: step,
      dreadDown: dreadDown, clampEnemy: clampEnemy,
      camera: function() { return (phase === 'interro' || phase === 'brawl' || phase === 'kick') && cam ? cam : null; },
      active: function() { return phase !== 'off'; },
      phase: function() { return phase; },
      _jump: function(p) { initUi(); cleanup(); ui.root.style.display = 'block'; enter(p); },
      _brawl: function() { if (!B || !P) return null; var A = B.attacker; return { pHp: P.hp, gHp: B.gHp, st: B.st === 'ko' || B.st === 'youko' ? B.st : (A ? A.st : 'guard'), atk: A && A.atk, red: !!(A && ATK[A.atk] && ATK[A.atk].red), tImpact: A && A.st === 'wind' ? A.wind - (B.T - A.st0) : null, broken: !!B.tdFoe, pSt: P.st, pPos: Math.round(P.pos), foes: foes.map(function(f) { return { name: f.name, st: f.st, hp: Math.round(f.hp), pos: Math.round(f.pos) }; }), stage: B.stage, intro: !!B.intro }; },
      _act: function() { if (actionWanted) { var f = actionWanted; actionWanted = null; ui.act.style.display = 'none'; f(); return true; } return false; },
      _skip: function(x) { t = x; }
    };
  }());

  function triggerVictory() {
    if (gameState !== 'playing') return;
    gameState = 'over';
    hudEl.style.display     = 'none';
    crosshair.style.display = 'none';
    hideTouchControls(); _releaseTriggers();
    try { document.exitPointerLock(); } catch(e) {}

    if (campaignBestLevel < CAMPAIGN_MAX) { campaignBestLevel = CAMPAIGN_MAX; saveProgress(); }
    // Campaign reward: the ARMAGEDDON core
    var newUnlocks = [];
    if (!ownedParts.armageddon) { ownedParts.armageddon = 1; newUnlocks.push('ARMAGEDDON core'); }
    if (newUnlocks.length) saveProgress();
    var unlockLine = newUnlocks.length ? '\n✦ PART UNLOCKED: ' + newUnlocks.join(' + ') + '!' : '';
    document.getElementById('victory-chips').textContent = 'CHIPS EARNED: +5,000  (TOTAL: ' + chips.toLocaleString() + ')' + unlockLine;
    victoryEl.style.display = 'flex';
  }

  // ── High scores ────────────────────────────────────────────────────────────
  var HS_KEY = 'stellar_hs_v2';
  function getHS() { try { return JSON.parse(localStorage.getItem(HS_KEY)) || []; } catch(e) { return []; } }
  function addScore(s) {
    var list = getHS(); list.push(s); list.sort(function(a,b){return b-a;}); var top=list.slice(0,5);
    localStorage.setItem(HS_KEY, JSON.stringify(top)); return top;
  }
  function renderTable(top) {
    scoreTbody.innerHTML = top.map(function(s,i){ return '<tr><td class="rk">#'+(i+1)+'</td><td class="vl">'+s.toLocaleString()+'</td></tr>'; }).join('');
  }
  function updateHomeInfo() {
    var top = getHS();
    homeHsEl.textContent    = top.length ? top[0].toLocaleString() : '—';
    homeChipsEl.textContent = chips.toLocaleString();
  }

  // ── Survival start ─────────────────────────────────────────────────────────
  // H / the HUD button: hide the HUD for a clean view (crosshair and touch controls stay).
  // Only lasts for the current flight.
  function _toggleHud(force) {
    var off = typeof force === 'boolean' ? force : !document.body.classList.contains('hud-off');
    document.body.classList.toggle('hud-off', off);
    var b = document.getElementById('touch-hud-btn'); if (b) b.classList.toggle('on', off);
  }
  function goHome() {
    _toggleHud(false);
    _l200.cleanup();
    if (gameMode === 'trial') { exitTrial(); return; }
    if (gameMode === 'tutorial') _tut.cleanup();
    if (gameMode === 'explore') _explore.leave();
    if (gameState !== 'levelcomplete') _ranked.forfeit();
    allyHudEl.style.display      = 'none';
    teamMatchHudEl.style.display = 'none';
    playerRespOverlay.style.display = 'none'; _killCam.stop();
    playerRespawning = false; _respawnQueue = [];
    _pvp.end();
    _clearTeamMap();
    allies.concat(allyBullets).forEach(function(o){ var m=o.mesh||o; if(m.parent) m.parent.remove(m); });
    allies=[]; allyBullets=[];
    homeEl.style.display     = ''; goEl.style.display        = 'none';
    pauseEl.style.display    = 'none'; hudEl.style.display    = 'none';
    crosshair.style.display  = 'none'; lvlcompEl.style.display = 'none';
    victoryEl.style.display  = 'none'; campaignEl.style.display= 'none';
    loreEl.style.display     = 'none';
    bossHpWrap.style.display = 'none';
    lkIndicator.style.display = 'none';
    lockTarget = null; lockTimer = 0; lockAcquired = false; reloadTimer = 0; venomCharges = MAX_VENOM_CHARGES; venomRechargeTimer = 0;
    gameState = 'home'; bossRef = null;
    hideTouchControls();
    try { document.exitPointerLock(); } catch(e) {}
    updateHomeInfo();
  }

  function pauseGame()  {
    gameState='paused'; pauseEl.style.display='flex';
    _releaseTriggers();
    document.getElementById('leave-campaign-btn').style.display = gameMode === 'campaign' ? '' : 'none';
    document.getElementById('home-btn').style.display = gameMode === 'tutorial' ? 'none' : '';   // flight school can't be skipped
    try { document.exitPointerLock(); } catch(e) {}
  }

  function leaveCampaign() {
    _l200.cleanup();
    gameState = 'home';
    _releaseTriggers();
    _revokerActive = false;
    heat = 0; overheated = false; fireCd = 0;
    _removeApexBeam();
    pauseEl.style.display = 'none';
    hudEl.style.display   = 'none';
    crosshair.style.display = 'none';
    bossHpWrap.style.display = 'none';
    lkIndicator.style.display = 'none';
    allyHudEl.style.display = 'none';
    lockTarget = null; lockTimer = 0; lockAcquired = false;
    bossRef = null;
    enemies.concat(pBullets).concat(eBullets).concat(particles).concat(allies).concat(allyBullets).forEach(function(o) {
      var m = o.mesh || o; if (m.parent) m.parent.remove(m);
    });
    enemies = []; pBullets = []; eBullets = []; particles = []; allies = []; allyBullets = [];
    hideTouchControls();
    try { document.exitPointerLock(); } catch(e) {}
    homeEl.style.display = 'none';
    campaignEl.style.display = 'flex';
  }
  function resumeGame() {
    if (gameState !== 'paused') { pauseEl.style.display = 'none'; return; }   // stale pause menu: never start a flight behind the menus
    gameState='playing'; pauseEl.style.display='none';
    try { document.body.requestPointerLock(); } catch(e) {}
  }

  function triggerGameOver() {
    if (gameMode === 'trial') { exitTrial(); return; }
    if (gameMode === 'explore') { _explore.onDeath(); return; }
    if (gameMode === 'team')  { startPlayerRespawn(); return; }
    allyHudEl.style.display = 'none';
    _sfxGameOver(); _removeApexBeam();
    gameState='over';
    hudEl.style.display='none'; crosshair.style.display='none';
    bossHpWrap.style.display = 'none'; lkIndicator.style.display = 'none';
    lockTarget = null; lockTimer = 0; lockAcquired = false; reloadTimer = 0; venomCharges = MAX_VENOM_CHARGES; venomRechargeTimer = 0;
    hideTouchControls(); _releaseTriggers();
    try { document.exitPointerLock(); } catch(e) {}

    // In campaign mode: show retry screen
    document.getElementById('go-mode').textContent = gameMode === 'campaign'
      ? 'CAMPAIGN — LVL ' + campaignLevel
      : 'SURVIVAL MODE';
    document.getElementById('retry-btn').textContent = gameMode === 'campaign'
      ? (campaignLevel === CAMPAIGN_MAX ? 'RETRY FROM CHECKPOINT' : 'RETRY LEVEL ' + campaignLevel)
      : 'RETRY MISSION';

    var top = addScore(score);
    var isNew = score > 0 && top[0] === score;
    goScore.textContent = 'SCORE: ' + score.toLocaleString();
    goHs.textContent    = 'HIGH SCORE: ' + (top[0]||0).toLocaleString();
    goNew.style.display = isNew ? 'block' : 'none';
    renderTable(top);
    goEl.style.display = 'flex';
  }

  // ── HUD ────────────────────────────────────────────────────────────────────
  function refreshHUD() {
    sv.textContent          = score.toLocaleString();
    wv.textContent          = gameMode === 'campaign' ? (campaignLevel + '/' + CAMPAIGN_MAX) : wave;
    ev.textContent          = enemies.length;
    kv.textContent          = kills;
    chipsHudEl.textContent  = chips.toLocaleString();

    document.getElementById('hud-wave-label').textContent = gameMode === 'campaign' ? 'LEVEL' : 'WAVE';

    var pct = (hp / maxHp) * 100;
    hpFill.style.width = pct + '%';
    hpFill.style.background =
      pct > 50 ? 'linear-gradient(90deg,#00cc44,#00ff88)' :
      pct > 25 ? 'linear-gradient(90deg,#ff8800,#ffcc00)' :
                 'linear-gradient(90deg,#ff2222,#ff5555)';
    hpFill.style.boxShadow = pct > 25 ? '0 0 8px #00ff66' : '0 0 12px #ff0000';
    heatFill.style.width   = heat + '%';
    heatWarn.style.opacity = overheated ? '1' : '0';
    // Crosshair heat colour + shake
    var _ht = heat / 100;
    var _r = Math.round(0   + 255 * _ht);
    var _g = Math.round(238 - 238 * _ht);
    var _b = Math.round(255 - 255 * _ht);
    var _chCol = 'rgb(' + _r + ',' + _g + ',' + _b + ')';
    var _chGlow = overheated ? '0 0 14px #ff2200' : '0 0 ' + Math.round(4 + 10 * _ht) + 'px ' + _chCol;
    crosshair.querySelectorAll('.ch-ring,.ch-dot,.ch-line').forEach(function(el) {
      el.style.borderColor = el.classList.contains('ch-ring') ? _chCol : '';
      el.style.background  = (el.classList.contains('ch-dot') || el.classList.contains('ch-line')) ? _chCol : '';
      el.style.boxShadow   = _chGlow;
    });
    if (_ht > 0.05) {
      var _sh = (overheated ? 4 : _ht * 3);
      crosshair.style.transform = 'translate(calc(-50% + ' + (Math.random() - 0.5) * _sh + 'px), calc(-50% + ' + (Math.random() - 0.5) * _sh + 'px))';
    } else {
      crosshair.style.transform = 'translate(-50%,-50%)';
    }
    refreshMissileHUD();

    // Enemy target HP bar — nearest enemy, campaign only
    if (_campFight() && enemies.length > 0) {
      var nearest = null, nearDist = Infinity;
      for (var _ei = 0; _ei < enemies.length; _ei++) {
        var _ed = camera.position.distanceTo(enemies[_ei].position);
        if (_ed < nearDist) { nearDist = _ed; nearest = enemies[_ei]; }
      }
      if (nearest) {
        enemyHpWrap.style.display = 'block';
        var ePct = Math.max(0, nearest.userData.hp / nearest.userData.maxHp);
        enemyHpFill.style.width = (ePct * 100) + '%';
        var eR = Math.round(ePct < 0.5 ? 255 : (1 - ePct) * 2 * 255);
        var eG = Math.round(ePct > 0.5 ? 255 : ePct * 2 * 255);
        enemyHpFill.style.background = 'linear-gradient(90deg,rgb(' + Math.max(0,eR-60) + ',' + Math.max(0,eG-60) + ',0),rgb(' + eR + ',' + eG + ',0))';
        enemyHpFill.style.boxShadow  = '0 0 8px rgb(' + eR + ',' + eG + ',0)';
        enemyHpLbl.textContent = 'ENEMY  ' + Math.round(ePct * 100) + '%';
      }
    } else {
      enemyHpWrap.style.display = 'none';
    }
  }

  // ── Input ──────────────────────────────────────────────────────────────────
  var _dpr = window.devicePixelRatio || 1;
  document.addEventListener('mousemove', function(e) {
    if (gameState !== 'playing') return;
    var locked = document.pointerLockElement === document.body;
    var dx = e.movementX || 0;
    var dy = e.movementY || 0;
    // Normalize physical-pixel movement to CSS pixels so sensitivity is
    // consistent whether or not pointer lock is active on HiDPI screens.
    if (locked && _dpr > 1) { dx /= _dpr; dy /= _dpr; }
    mouseDx += dx; mouseDy += dy;          // mouse / trackpad moves the virtual stick
  });

  // Mouse wheel = throttle. A trackpad's two-finger scroll is ignored: wheels
  // report line/page steps or 120-unit notches, trackpads report small,
  // smooth (often fractional) deltas.
  function _isMouseWheel(e) {
    if (e.deltaMode === 1 || e.deltaMode === 2) return true;
    if (typeof e.wheelDeltaY === 'number' && e.wheelDeltaY !== 0 && Math.abs(e.wheelDeltaY) % 120 === 0) return true;
    return e.deltaX === 0 && Math.abs(e.deltaY) >= 40 && Math.floor(e.deltaY) === e.deltaY;
  }
  window.addEventListener('wheel', function(e) {
    if (gameState !== 'playing') return;
    e.preventDefault();                                       // no page scroll / bounce mid-flight
    if (!_isMouseWheel(e) || !e.deltaY) return;
    flight.throttle = Math.max(0, Math.min(1, flight.throttle + (e.deltaY < 0 ? 0.1 : -0.1)));
  }, { passive: false });
  // Re-acquire pointer lock on any mousedown while playing
  document.addEventListener('mousedown', function() {
    if (gameState === 'playing' && document.pointerLockElement !== document.body)
      try { document.body.requestPointerLock(); } catch(e) {}
  });
  // Auto-reacquire if lock is lost mid-game (e.g. alt-tab, window blur)
  document.addEventListener('pointerlockchange', function() {
    if (gameState === 'playing' && document.pointerLockElement !== document.body) {
      setTimeout(function() {
        if (gameState === 'playing' && document.pointerLockElement !== document.body)
          try { document.body.requestPointerLock(); } catch(e) {}
      }, 200);
    }
  });
  document.addEventListener('keydown', function(e) {
    // PC flight layout: mouse steers, left / right click fire the left / right
    // gun, R missile, W/S throttle, A/D roll, Q/E yaw, F/C heave up/down,
    // Shift afterburner, T high-G, Tab target, G ability, V camera, Space scan
    // (exploration). No Ctrl bindings: Ctrl+W would close the tab mid-flight.
    if (e.code === 'Space' && gameState === 'playing') e.preventDefault();
    if (e.code === 'KeyT') flight.highG = true;
    if (e.code === 'KeyF') flight.heaveKey = 1;
    if (e.code === 'KeyC') flight.heaveKey = -1;
    if (e.code === 'KeyW') flight.throttleIn = 1;
    if (e.code === 'KeyS') flight.throttleIn = -1;
    if (e.code === 'KeyA') flight.rollIn = 1;
    if (e.code === 'KeyD') flight.rollIn = -1;
    if (e.code === 'KeyQ') flight.yawIn = 1;
    if (e.code === 'KeyE') flight.yawIn = -1;
    if (e.code === 'ShiftLeft' || e.code === 'ShiftRight') flight.boost = true;
    if (e.code === 'KeyR' && !e.repeat) _acx.fire();
    if (e.code === 'KeyG' && !e.repeat) useAbility();
    if (e.code === 'KeyL' && !e.repeat) _toggleLinkFire();
    if (e.code === 'Tab') { if (gameState === 'playing') e.preventDefault(); if (!e.repeat) _acx.cycleTarget(); }
    if (e.code === 'KeyV' && !e.repeat && gameState === 'playing') toggleCamView();
    if (e.code === 'KeyH' && !e.repeat && gameState === 'playing') _toggleHud();
    if (e.code === 'KeyB' && !e.repeat && gameState === 'playing') _toggleSuperRoll();
    if (e.code === 'Escape') {
      if (gameState === 'playing') pauseGame();
      else if (gameState === 'paused') resumeGame();
    }
  });
  document.addEventListener('keyup', function(e) {
    if (e.code === 'KeyT') flight.highG = false;
    if ((e.code === 'KeyF' && flight.heaveKey > 0) || (e.code === 'KeyC' && flight.heaveKey < 0)) flight.heaveKey = 0;
    if (e.code === 'ShiftLeft' || e.code === 'ShiftRight') flight.boost = false;
    if ((e.code === 'KeyW' && flight.throttleIn > 0) || (e.code === 'KeyS' && flight.throttleIn < 0)) flight.throttleIn = 0;
    if ((e.code === 'KeyA' && flight.rollIn > 0) || (e.code === 'KeyD' && flight.rollIn < 0)) flight.rollIn = 0;
    if ((e.code === 'KeyQ' && flight.yawIn > 0) || (e.code === 'KeyE' && flight.yawIn < 0)) flight.yawIn = 0;
  });
  document.addEventListener('mousedown', function(e) {
    if (gameState !== 'playing') return;
    if (e.button === 0) _pullTrigger(0);
    if (e.button === 2) _pullTrigger(1);
  });
  document.addEventListener('mouseup', function(e) {
    if (e.button === 0) _releaseTrigger(0);
    if (e.button === 2) _releaseTrigger(1);
  });
  window.addEventListener('blur', function() {
    flight.throttleIn = flight.rollIn = flight.yawIn = flight.heaveKey = 0; flight.boost = false;
    _releaseTriggers(); accelerating = false; flight.highG = false;
  });
  document.addEventListener('contextmenu', function(e) { if (gameState === 'playing') e.preventDefault(); });

  // ── Flight model ───────────────────────────────────────────────────────────
  // Rate-commanded 5-DOF flight (throttle, heave, pitch, yaw, roll) with inertia, in the spirit of Star Wars
  // dogfighters and fly-by-wire jets. The mouse (or touch joystick) deflects a
  // virtual stick that commands pitch/yaw RATES -- not angles -- and springs
  // back to centre. Angular velocity lags the command (rotational inertia),
  // turn rate peaks near corner speed, and the ship carries momentum: rotate
  // and it keeps sliding along its old path until the inertial dampers bleed
  // the sideways drift off.
  var FLIGHT = {
    maxRate: { pitch: 2.4, yaw: 1.45, roll: 3.4 }, // rad/s at full stick (raised ~25%: felt sluggish)
    angResponse: 6.5,       // 1/s: how fast rotation reaches the commanded rate (3.2 felt laggy: ~0.3 s to respond)
    stickCenter: 0.25,      // 1/s: slight pull of the cursor stick back to centre (1.6 snapped back too fast)
    mouseStickGain: 0.0045, // stick deflection per CSS pixel of mouse movement
    throttleRate: 0.7,      // throttle change per second while J/N are held
    spool: 1.2,             // 1/s: forward speed approaches the throttle setting
    dampers: 1.6,           // 1/s: sideways/vertical drift decays
    cornerSpeed: 0.65,      // fraction of top speed where turning is sharpest
    levelAssist: 0.55,      // 1/s: gently rolls wings-level when not rolling
    autoBank: Math.PI / 2,  // rad of bank per full sideways stick (touch): a sharp 90°
    cursorBank: Math.PI / 2, // rad of bank per full sideways cursor (90°): roll is built into cursor steering
    heave: 22,              // m/s² of vertical-thruster push (F/C); the dampers cap it near 14 m/s
  };
  var flight = {
    vel: new THREE.Vector3(), ang: new THREE.Vector3(), stick: new THREE.Vector2(),
    throttle: 0, rollIn: 0, throttleIn: 0, gLoad: 1, touchStick: null, highG: false,
    heaveIn: 0, heaveKey: 0, heaveTouch: 0,  // vertical thrusters: +1 up / -1 down (ship's own up axis)
    yawIn: 0, boost: false, boostFuel: 1,     // Q/E rudder, Shift afterburner
    yawMode: (function() { try { return localStorage.getItem('sa_yawmode') === '1'; } catch (e) { return false; } }()),   // touch YAW toggle
    superRoll: (function() { try { return localStorage.getItem('sa_superroll') === '1'; } catch (e) { return false; } }())   // B / SUPER ROLL toggle
  };
  var SUPER_ROLL = 1.8;   // roll-rate multiplier while SUPER ROLL is on
  var _showSuperRoll = function() {};
  function _toggleSuperRoll(quiet) {
    flight.superRoll = !flight.superRoll;
    if (flight.superRoll && flight.yawMode) {          // one stick mode at a time
      flight.yawMode = false;
      try { localStorage.setItem('sa_yawmode', '0'); } catch (e) {}
    }
    try { localStorage.setItem('sa_superroll', flight.superRoll ? '1' : '0'); } catch (e) {}
    _showSuperRoll();
    if (!quiet && gameState === 'playing') _acx.callout(flight.superRoll ? 'SUPER ROLL ON' : 'SUPER ROLL OFF', flight.superRoll ? 'kill' : 'miss');
  }
  var BOOST = { mult: 1.6, drain: 0.25, refill: 0.12, min: 0.1 };   // 4 s of boost, refills in ~8 s
  var _flQ = new THREE.Quaternion(), _flE = new THREE.Euler(0, 0, 0, 'XYZ');
  // Mouse / trackpad sensitivity multiplier (pause menu + controls sheet), saved per device
  var _mouseSens = (function() { try { var v = parseFloat(localStorage.getItem('sa_sens')); return v >= 0.3 && v <= 3 ? v : 1; } catch (e) { return 1; } }());
  (function() {
    var sliders = Array.prototype.slice.call(document.querySelectorAll('.sens-slider'));
    function show() {
      sliders.forEach(function(sl) {
        sl.value = _mouseSens;
        sl.parentNode.querySelector('.sens-val').textContent = _mouseSens.toFixed(2) + '×';
      });
    }
    sliders.forEach(function(sl) {
      sl.addEventListener('input', function() {
        _mouseSens = Math.max(0.3, Math.min(3, parseFloat(sl.value) || 1));
        try { localStorage.setItem('sa_sens', String(_mouseSens)); } catch (e) {}
        show();
      });
      // keep arrow keys / Esc on the slider from reaching the game
      sl.addEventListener('keydown', function(e) { if (e.key !== 'Escape') e.stopPropagation(); });
    });
    show();
  }());
  // Touch CONTROL SIZE (pause menu + controls sheet), saved per device
  (function() {
    var k = 1;
    try { var v = parseFloat(localStorage.getItem('sa_tcsize')); if (v >= 0.6 && v <= 1.3) k = v; } catch (e) {}
    var sliders = Array.prototype.slice.call(document.querySelectorAll('.tcsize-slider'));
    function apply() {
      document.body.style.setProperty('--tc-k', String(k));
      if (typeof _applyUiScale === 'function') _applyUiScale();
      sliders.forEach(function(sl) { sl.value = k; sl.parentNode.querySelector('.sens-val').textContent = Math.round(k * 100) + '%'; });
    }
    sliders.forEach(function(sl) {
      sl.addEventListener('input', function() {
        k = Math.max(0.6, Math.min(1.3, parseFloat(sl.value) || 1));
        try { localStorage.setItem('sa_tcsize', String(k)); } catch (e) {}
        apply();
      });
      sl.addEventListener('keydown', function(e) { if (e.key !== 'Escape') e.stopPropagation(); });
    });
    apply();
  }());
  var _aiQa = new THREE.Quaternion();   // scratch for eased AI turning
  var _flFwd = new THREE.Vector3(), _flRight = new THREE.Vector3(), _flUp = new THREE.Vector3(), _flLat = new THREE.Vector3();

  function _resetFlight() {
    flight.vel.set(0, 0, 0); flight.ang.set(0, 0, 0); flight.stick.set(0, 0);
    flight.throttle = 0; flight.gLoad = 1; curThrust = 0; flight.boostFuel = 1;
    flight.heaveIn = flight.heaveKey = flight.heaveTouch = 0;
  }

  function _updateFlight(dt, mdx, mdy) {
    var S = flight.stick;
    if (flight.touchStick) S.copy(flight.touchStick);        // touch writes the stick directly
    else {
      // The cursor is a stick that stays where you leave it: hold it off-centre
      // and the ship keeps turning; it only drifts back to centre very slowly
      S.x += mdx * FLIGHT.mouseStickGain * _mouseSens;
      S.y += mdy * FLIGHT.mouseStickGain * _mouseSens;
      S.multiplyScalar(Math.exp(-FLIGHT.stickCenter * dt));
    }
    if (S.lengthSq() > 1) S.normalize();

    // Throttle lever: W/S or the wheel set it; Shift afterburner pushes it to the stop
    var burn = _abActive('afterburner');
    flight.throttle = Math.max(0, Math.min(1, flight.throttle + flight.throttleIn * FLIGHT.throttleRate * dt));
    // Shift afterburner: limited fuel, refills when you let go
    var boosting = flight.boost && flight.boostFuel > (flight.boosting ? 0 : BOOST.min);
    flight.boosting = boosting;
    flight.boostFuel = Math.max(0, Math.min(1, flight.boostFuel + (boosting ? -BOOST.drain : BOOST.refill) * dt));
    var thr = (accelerating || burn || boosting) ? 1 : flight.throttle;

    _flFwd.set(0, 0, -1).applyQuaternion(camera.quaternion);
    _flRight.set(1, 0, 0).applyQuaternion(camera.quaternion);
    _flUp.set(0, 1, 0).applyQuaternion(camera.quaternion);
    var cruise = THRUST * speedMult;
    var fwdSpd = flight.vel.dot(_flFwd);

    // Turn performance: sharpest near corner speed, sluggish when nearly stopped
    // or flat out; wings set the agility, mass (hull + guns) drags it down
    var spdFrac = Math.max(0, fwdSpd) / cruise;
    var perf = 0.55 + 0.45 * Math.max(0, 1 - Math.abs(spdFrac - FLIGHT.cornerSpeed) / FLIGHT.cornerSpeed);
    var agility = agilityMult * perf;

    var tPitch = -S.y * FLIGHT.maxRate.pitch * agility;
    var tYaw   = (-S.x + flight.yawIn * 0.7) * FLIGHT.maxRate.yaw * agility;
    var tRoll  =  flight.rollIn * FLIGHT.maxRate.roll * agility;
    // SUPER ROLL: sideways stick / mouse spins the ship around its nose at a
    // much faster rate instead of turning, and A/D roll faster too
    if (flight.superRoll) {
      tYaw  = flight.yawIn * 0.7 * FLIGHT.maxRate.yaw * agility;
      tRoll = (flight.rollIn - S.x) * FLIGHT.maxRate.roll * SUPER_ROLL * agility;
    }
    // High-G turn: pull much harder at the cost of bleeding speed
    var hiG = flight.highG && S.lengthSq() > 0.04;
    if (hiG) { tPitch *= 1.7; tYaw *= 1.5; }
    if (!flight.rollIn && !flight.superRoll) {
      // Bank assist: level the wings (desktop) or bank into the turn (touch),
      // faded out when the nose points near straight up/down
      var bank = Math.atan2(_flRight.y, _flUp.y);              // + = banked left
      // Bank into cursor / touch turns; wings come level as the stick centres.
      // Touch YAW mode: sideways stick slides the nose flat, wings held level.
      var flat = flight.touchStick && flight.yawMode;
      var wantBank = flat ? 0 : -S.x * (flight.touchStick ? FLIGHT.autoBank : FLIGHT.cursorBank);
      tRoll += (wantBank - bank) * (flat ? 3.5 : flight.touchStick ? 3.0 : 3.8) * (1 - Math.abs(_flFwd.y));
    }

    // Rotational inertia: angular velocity eases toward the commanded rates
    var k = 1 - Math.exp(-FLIGHT.angResponse * dt);
    flight.ang.x += (tPitch - flight.ang.x) * k;
    flight.ang.y += (tYaw   - flight.ang.y) * k;
    flight.ang.z += (tRoll  - flight.ang.z) * k;
    _flE.set(flight.ang.x * dt, flight.ang.y * dt, flight.ang.z * dt);
    camera.quaternion.multiply(_flQ.setFromEuler(_flE)).normalize();

    // Momentum: thrust spools along the (new) nose, drift off-axis decays
    _flFwd.set(0, 0, -1).applyQuaternion(camera.quaternion);
    fwdSpd = flight.vel.dot(_flFwd);
    var target = thr * cruise * (burn ? 2.2 : boosting ? BOOST.mult : 1);
    fwdSpd += (target - fwdSpd) * (1 - Math.exp(-FLIGHT.spool * dt));
    if (hiG) fwdSpd *= Math.exp(-1.4 * dt);       // a high-G turn costs real speed: you settle near half speed
    _flLat.copy(flight.vel).addScaledVector(_flFwd, -flight.vel.dot(_flFwd)).multiplyScalar(Math.exp(-FLIGHT.dampers * dt));
    // Vertical thrusters (5th axis): push straight along the ship's up axis
    flight.heaveIn = flight.heaveKey || flight.heaveTouch;
    if (flight.heaveIn) {
      _flUp.set(0, 1, 0).applyQuaternion(camera.quaternion);
      _flLat.addScaledVector(_flUp, flight.heaveIn * FLIGHT.heave * heaveMult * dt);
    }
    flight.vel.copy(_flFwd).multiplyScalar(fwdSpd).add(_flLat);
    camera.position.addScaledVector(flight.vel, dt);
    curThrust = fwdSpd;

    // Felt load: 1g + centripetal acceleration of the turn (arcade-scaled)
    var turnRate = Math.sqrt(flight.ang.x * flight.ang.x + flight.ang.y * flight.ang.y);
    flight.gLoad = 1 + turnRate * Math.max(0, fwdSpd) / 9.81 * 1.6;
  }

  // ── Off-screen target arrows ──────────────────────────────────────────────
  function _updateTargetArrows() {
    var active = gameState === 'playing' && !playerRespawning;
    if (!active) {
      for (var k = 0; k < _arrowEls.length; k++) _arrowEls[k].style.display = 'none';
      return;
    }
    var W2 = window.innerWidth  * 0.5;
    var H2 = window.innerHeight * 0.5;
    var m  = 50; // px from screen edge
    var Wb = W2 - m, Hb = H2 - m;

    // Collect targets: enemies always, allies in team mode
    var shown = 0;
    var lists = [{ arr: enemies, cls: 'tar-arrow tar-enemy' }];
    if (gameMode === 'team') lists.push({ arr: allies, cls: 'tar-arrow tar-ally' });

    for (var li = 0; li < lists.length; li++) {
      var src = lists[li].arr, cls = lists[li].cls;
      for (var j = 0; j < src.length && shown < _arrowEls.length; j++) {
        _projV.copy(src[j].position).project(_renderCam());
        var nx = _projV.x, ny = _projV.y;
        var behind = _projV.z > 1.0;
        if (behind) { nx = -nx; ny = -ny; }

        // On-screen threshold — skip, no arrow needed
        if (!behind && nx > -0.90 && nx < 0.90 && ny > -0.90 && ny < 0.90) continue;

        var el = _arrowEls[shown++];
        el.className = cls;

        // Convert NDC direction to screen pixels then clamp to border
        var dx = nx * W2, dy = -ny * H2;
        var s = (Math.abs(dx) / Wb > Math.abs(dy) / Hb)
          ? Wb / Math.abs(dx)
          : Hb / Math.abs(dy);
        var ex = dx * s, ey = dy * s;

        // Rotate arrow to point toward target (arrow points up by default)
        var rot = Math.atan2(ex, -ey);
        el.style.left      = (W2 + ex - 9) + 'px';  // 9 = half border-left/right
        el.style.top       = (H2 + ey - 10) + 'px'; // 10 = half border-bottom
        el.style.transform = 'rotate(' + rot + 'rad)';
        el.style.display   = 'block';
      }
    }
    for (var k = shown; k < _arrowEls.length; k++) _arrowEls[k].style.display = 'none';
  }

  // ── Enemy health bar pool (campaign) ─────────────────────────────────────
  var _ehpBars = [];
  (function() {
    var container = document.getElementById('enemy-hp-bars');
    for (var _i = 0; _i < 30; _i++) {
      var wrap = document.createElement('div');
      wrap.className = 'ehp-wrap';
      var bg   = document.createElement('div');
      bg.className = 'ehp-bg';
      var fill = document.createElement('div');
      fill.className = 'ehp-fill';
      bg.appendChild(fill);
      wrap.appendChild(bg);
      container.appendChild(wrap);
      _ehpBars.push({ wrap: wrap, fill: fill });
    }
  })();

  function _updateEnemyHealthBars() {
    var show = gameState === 'playing' && _campFight() && !playerRespawning;
    if (!show) {
      for (var k = 0; k < _ehpBars.length; k++) _ehpBars[k].wrap.style.display = 'none';
      return;
    }
    var W2 = window.innerWidth  * 0.5;
    var H2 = window.innerHeight * 0.5;
    var used = 0;
    for (var j = 0; j < enemies.length && used < _ehpBars.length; j++) {
      var e = enemies[j];
      _projV.copy(e.position).project(_renderCam());
      // Skip if behind camera or far off-screen
      if (_projV.z > 1.0) continue;
      if (_projV.x < -1.3 || _projV.x > 1.3 || _projV.y < -1.3 || _projV.y > 1.3) continue;

      var sx = W2 + _projV.x * W2;
      var sy = H2 - _projV.y * H2;

      // Push bar slightly above the ship (offset in screen Y, scaled by distance)
      var dist = camera.position.distanceTo(e.position);
      var yOff = Math.max(18, 120 / (dist * 0.08 + 1));

      var bar = _ehpBars[used++];
      bar.wrap.style.display  = 'block';
      bar.wrap.style.left     = sx + 'px';
      bar.wrap.style.top      = (sy - yOff) + 'px';

      var pct = Math.max(0, e.userData.hp / e.userData.maxHp);
      bar.fill.style.width = (pct * 100) + '%';
      // Green → yellow → red
      var r = Math.round(pct < 0.5 ? 255 : (1 - pct) * 2 * 255);
      var g = Math.round(pct < 0.5 ? pct * 2 * 255 : 255);
      bar.fill.style.background = 'rgb(' + r + ',' + g + ',0)';
    }
    for (var k = used; k < _ehpBars.length; k++) _ehpBars[k].wrap.style.display = 'none';
  }

  // ── Update ─────────────────────────────────────────────────────────────────
  function update(dt) {
    if (gameState !== 'playing') return;

    // Touch swipe deltas are added straight into mouseDx/mouseDy as they happen
    // (see touchmove in initTouchControls) — same accumulator desktop mouselook uses.
    // Always drain accumulated input so it doesn't build up during respawn
    var _mdx = mouseDx, _mdy = mouseDy;
    mouseDx = 0; mouseDy = 0;
    if (_l200.takeover()) { _l200.tick(dt, _mdx); return; }   // level 200 cutscenes and the fist fight

    if (!playerRespawning) {
    if (!(gameMode === 'explore' && _explore.flightLocked())) _updateFlight(dt, _mdx, _mdy);
    if (gameMode === 'explore') { _explore.tick(dt); if (gameState !== 'playing') return; }
    if (gameMode === 'tutorial') { _tut.tick(dt); if (gameState !== 'playing') return; }

    if (gameMode === 'team' && _teamMapBoundary > 0) {
      if (_planet) { _planetT += dt; _planetQuirks(dt); _planetGroundCheck(dt); }
      _pushOutOfObstacles(camera.position, 2.2);
      var pb = _teamMapBoundary - 2;
      if (camera.position.x >  pb) camera.position.x =  pb;
      if (camera.position.x < -pb) camera.position.x = -pb;
      if (camera.position.z >  pb) camera.position.z =  pb;
      if (camera.position.z < -pb) camera.position.z = -pb;
      camera.position.y = _planet ? Math.min(_planet.map.ceiling, camera.position.y) : Math.max(-4, Math.min(55, camera.position.y));
    } else if (gameMode !== 'explore') {
      var dist = camera.position.length();
      if (dist > ARENA_R - 30) {
        var push = (dist - (ARENA_R - 30)) * 1.5;
        _tempV.copy(camera.position).normalize();
        camera.position.addScaledVector(_tempV, -push * dt * 60);
        var outward = flight.vel.dot(_tempV);
        if (outward > 0) flight.vel.addScaledVector(_tempV, -outward);   // momentum can't carry you through the edge
      }
    }

    if (_l200.active()) { _l200.step(dt); if (gameState !== 'playing') return; }
    if (bossRef && bossRef.userData.hitBoxes && _bossPushOut(bossRef, camera.position, 3)) {
      flight.vel.multiplyScalar(0.3);                     // scraping the hull
      if (_crashCd <= 0) { _crashCd = 0.6; _acx.hurt(25); }
    }
    _crashCd -= dt;
    var _gunDt = _abActive('overclock') ? dt * 1.6 : dt;     // Overclock: guns cycle 60% faster
    fireCd = Math.max(0, fireCd - _gunDt);
    for (var mi = 0; mi < mounts.length; mi++) if (mounts[mi].cd > 0) mounts[mi].cd -= _gunDt;
    // Split triggers -> the primary slot drives the special-weapon logic below,
    // the other slot fires through _fireSecondaries
    shooting = !!_trig[primaryMount];
    shootJustPressed = !!_trigJust[primaryMount];
    _firing = _trig[0] || _trig[1];
    _abilityTick(dt);

    // ── Venom charge recharge ─────────────────────────────────────────────
    if ((wep.style === 'venom-burst' || wep.useCharges) && venomCharges < MAX_VENOM_CHARGES) {
      venomRechargeTimer -= dt;
      if (venomRechargeTimer <= 0) {
        venomCharges++;
        venomRechargeTimer = venomCharges < MAX_VENOM_CHARGES ? VENOM_RECHARGE_TIME : 0;
        refreshVenomHUD();
      } else if (Math.floor(venomRechargeTimer * 2) !== Math.floor((venomRechargeTimer + dt) * 2)) {
        refreshVenomHUD(); // update countdown display ~2/sec
      }
    }

    // Missile reload ticks whichever hardpoint carries the launcher
    if (missileAmmo === 0 && reloadTimer > 0) {
      reloadTimer -= dt;
      if (reloadTimer <= 0) { reloadTimer = 0; missileAmmo = MAX_MISSILES; refreshMissileHUD(); }
    }
    // A seeker beam on a secondary hardpoint runs alongside the primary
    var _secApex = null;
    if (wep.style !== 'apex-beam') for (var _sm = 0; _sm < mounts.length; _sm++)
      if (_sm !== primaryMount && mounts[_sm].w.style === 'apex-beam') { _secApex = mounts[_sm]; break; }

    if (wep.homing) {
      _fwd.set(0,0,-1).applyQuaternion(camera.quaternion);
      _syncStdLock();                       // the standard lock, not a private one

      if (wep.homingHeat) {
        // ── ULTIMATE: homing railgun on the standard lock, heat instead of ammo ──
        if (shootJustPressed && !overheated) { if (lockAcquired) fireCannons(); else _noLock(); }
        if (!_firing || overheated) {
          heat = Math.max(0, heat - _coolRate() * dt);
          if (overheated && heat <= 0) { overheated = false; heat = 0; }
        }
        if (heat >= 100) { overheated = true; if (_chActive && _chMods.instantOverheat) _failChallenge('OVERHEATED'); }

      } else if (wep.style === 'apex-beam') {
        // ── SEEKER BEAM: hold fire; tracks the standard-lock target ──
        _updateApexBeam(dt);
        if (shootJustPressed && !lockAcquired) _noLock();

      } else {
        // ── SWARM MISSILES: replace the standard missiles on the MISSILE button (see _acx.fire) ──
        if (shootJustPressed) {
          var _t = performance.now();
          if (_t - _swarmHintT > 4000) { _swarmHintT = _t; _acx.callout(hasTouchScreen ? 'MISSILES ON MSL' : 'MISSILES ON R', 'miss'); }
        }
      }

    } else if (wep.style === 'beam' || wep.style === 'beam-twin') {
      // ── Beam weapon ship ─────────────────────────────────────────────────
      _updateBeam(dt);
    } else {
      // ── Non-homing ship: standard cannon fire ────────────────────────────
      _removeBeamMeshes(); if (!_secApex) _removeApexBeam();
      if (wep.useCharges ? shootJustPressed : shooting) fireCannons();
      if (!_firing || overheated) {
        heat = Math.max(0, heat - _coolRate() * dt);
        if (overheated && heat <= 0) { overheated = false; heat = 0; }
      }
      if (heat >= 100) { overheated = true; if (_chActive && _chMods.instantOverheat) _failChallenge('OVERHEATED'); }
    }

    // Secondary hardpoints fire alongside whatever the primary is doing
    _fireSecondaries();
    if (_secApex) {
      _syncStdLock();
      var _pw = wep; wep = _secApex.w;
      try { _updateApexBeam(dt, true); } finally { wep = _pw; }
    }
    // Missile primaries never needed a cooling step (missiles make no heat), but
    // secondary guns on the same build do
    if (wep.homing && !wep.homingHeat && wep.style !== 'apex-beam' && (!_firing || overheated)) {
      heat = Math.max(0, heat - _coolRate() * dt);
      if (overheated && heat <= 0) { overheated = false; heat = 0; }
    }
    _checkOverheat();

    if (gameMode === 'training') _trainingTickHeat();
    if (_chActive) _challengeTick(dt);
    shootJustPressed = false; _trigJust[0] = _trigJust[1] = false;
    } // end !playerRespawning

    // ── Burst queue ───────────────────────────────────────────────────────
    for (var bqi = burstQueue.length - 1; bqi >= 0; bqi--) {
      burstQueue[bqi].t -= dt;
      if (burstQueue[bqi].t <= 0) {
        _spawnBurstShot(burstQueue[bqi]);
        burstQueue.splice(bqi, 1);
      }
    }

    // ── Player bullets ────────────────────────────────────────────────────
    for (var i = pBullets.length-1; i >= 0; i--) {
      var b = pBullets[i];
      _plTracer(b);
      b.life -= dt;

      if (b.homing && b.target && b.target.parent) {
        _toTarget.subVectors(b.target.position, b.mesh.position).normalize();
        // Missiles: gentle 0.12 lerp. ULTIMATE homing bolts: 0.25 — enough to
        // curve onto targets that drift, but not so sharp the bullet reverses direction.
        b.dir.lerp(_toTarget, b.isMissile ? 0.12 : 0.25); b.dir.normalize();
      } else if (b.homing && b.isMissile && (!b.target || !b.target.parent)) {
        // Target is dead — self-destruct so missile doesn't fly forever
        b.life = -1;
      } else if (b.isRevoker) {
        b.lastHitTimer = Math.max(0, b.lastHitTimer - dt);
        if (!b.returning && b.mesh.position.distanceTo(b.launchPos) >= b.maxRange) {
          b.returning = true;
          b.lastHitEnemy = null;
          b.lastHitTimer = 0;
        }
        if (b.returning) {
          _tempV.subVectors(camera.position, b.mesh.position).normalize();
          b.dir.copy(_tempV);
        }
      }

      if (b.wx) { _wxBullet(b, i, dt); if (b.life < 0) { scene.remove(b.mesh); pBullets.splice(i, 1); continue; } }
      b.mesh.position.addScaledVector(b.dir, b.spd * dt);

      // Homing bullets: rotate mesh to face travel direction each frame
      if (b.homing && !b.isMissile) {
        b.mesh.quaternion.setFromUnitVectors(_yUp, b.dir);
      }

      // Missile: rotate to face travel direction + exhaust trail
      if (b.isMissile) {
        b.mesh.quaternion.setFromUnitVectors(_yUp, b.dir);
        b.trailTimer -= dt;
        if (b.trailTimer <= 0) {
          var tp = _getPoolMesh(b.col, 0.11 + Math.random() * 0.06);
          tp.position.copy(b.mesh.position).addScaledVector(b.dir, -0.55);
          scene.add(tp);
          _particle(tp, (Math.random()-0.5)*1.4, (Math.random()-0.5)*1.4, (Math.random()-0.5)*1.4, 0.22, 0.22, true);
          b.trailTimer = 0.025;
        }
      }

      // Plasma: pulsing glow trail
      if (b.isPlasma) {
        b.trailTimer = (b.trailTimer || 0) - dt;
        if (b.trailTimer <= 0) {
          var tp2 = _getPoolMesh(b.col, 0.12 + Math.random() * 0.08);
          tp2.position.copy(b.mesh.position);
          scene.add(tp2);
          _particle(tp2, (Math.random()-0.5)*0.8, (Math.random()-0.5)*0.8, (Math.random()-0.5)*0.8, 0.20, 0.20, true);
          b.trailTimer = 0.038;
        }
      }

      // Revoker dart: rotate to face direction + check return to ship
      if (b.isRevoker) {
        b.mesh.quaternion.setFromUnitVectors(_yUp, b.dir);
        if (b.returning && b.mesh.position.distanceTo(camera.position) < 2.8) {
          _revokerActive = false;
          scene.remove(b.mesh); pBullets.splice(i,1); continue;
        }
      }

      // Plasma orb: continuous 20-unit area path damage while travelling
      if (b.isPlasmOrb) {
        b.mesh.scale.setScalar(1 + 0.12 * Math.sin(_demoT * 4 + i)); // subtle pulse
        for (var jo = enemies.length-1; jo >= 0; jo--) {
          if (b.mesh.position.distanceTo(enemies[jo].position) < 20) {
            if (b.passed.indexOf(enemies[jo]) < 0) {                  // first contact: the big hit
              b.passed.push(enemies[jo]);
              enemies[jo].userData.hp -= (b.passDmg || 0) * _dmgScale();
              explode(enemies[jo].position, b.col, 26);
            }
            enemies[jo].userData.hp -= b.dmg * dt * _dmgScale();
            flashShield(enemies[jo]);
            if (enemies[jo].userData.hp <= 0) killEnemy(jo);
          }
        }
      }

      if (b.life <= 0) {
        if (b.isMissile) explode(b.mesh.position, b.col, 12);
        if (b.isRevoker) _revokerActive = false;
        if (b.isPlasmOrb) {
          var spPos = b.mesh.position.clone();
          explode(spPos, b.col, 90);
          _sfxExplosion(false);
          for (var ks = enemies.length-1; ks >= 0; ks--) {
            if (spPos.distanceTo(enemies[ks].position) < 20) {
              enemies[ks].userData.hp -= b.dmg * 5 * _dmgScale();
              if (enemies[ks].userData.hp <= 0) killEnemy(ks);
            }
          }
        }
        scene.remove(b.mesh); pBullets.splice(i,1); continue;
      }

      // Plasma orb skips per-hit detection — damage is purely area-based
      if (b.isPlasmOrb) continue;

      var bHit = false;
      var _bStepLen = b.spd * dt; // distance bullet travelled this frame
      for (var j = enemies.length-1; j >= 0; j--) {
        var hitR = b.hitR || (b.isMissile ? 4.5 : 2.4);
        if (b.lastBounce === enemies[j] && b.bounceT > 0) continue;
        // Swept-sphere: for fast bullets reconstruct prev position and test
        // closest point on the travel segment to avoid tunnelling
        var hitDist;
        if (enemies[j].userData.hitBoxes) {
          // The Aegis: test its hull (and halfway back along the step, so fast rounds can't skip through)
          _sweptPrev.copy(b.mesh.position).addScaledVector(b.dir, -_bStepLen * 0.5);
          hitDist = (_bossHit(enemies[j], b.mesh.position, b.isMissile ? 2 : 0.5) || _bossHit(enemies[j], _sweptPrev, 0.5)) ? 0 : Infinity;
        } else if (_bStepLen > hitR) {
          _sweptPrev.copy(b.mesh.position).addScaledVector(b.dir, -_bStepLen);
          var t = _sweptPrev.x === b.mesh.position.x && _sweptPrev.y === b.mesh.position.y && _sweptPrev.z === b.mesh.position.z ? 0
            : Math.max(0, Math.min(_bStepLen,
                (enemies[j].position.x - _sweptPrev.x) * b.dir.x +
                (enemies[j].position.y - _sweptPrev.y) * b.dir.y +
                (enemies[j].position.z - _sweptPrev.z) * b.dir.z));
          var cx = _sweptPrev.x + b.dir.x * t - enemies[j].position.x;
          var cy = _sweptPrev.y + b.dir.y * t - enemies[j].position.y;
          var cz = _sweptPrev.z + b.dir.z * t - enemies[j].position.z;
          hitDist = Math.sqrt(cx*cx + cy*cy + cz*cz);
        } else {
          hitDist = b.mesh.position.distanceTo(enemies[j].position);
        }
        if (hitDist >= hitR) continue;
        if (b.isRevoker && b.lastHitEnemy === enemies[j] && b.lastHitTimer > 0) continue;

        var hitEnemy = enemies[j];
        var dmg = b.dmg * _dmgScale();
        if (b.crit && Math.random() * 100 < b.crit) dmg *= (b.critMult || 2);
        if (b.stun && Math.random() < b.stun && !hitEnemy.userData.isBoss) {
          hitEnemy.userData.stunned    = true;
          hitEnemy.userData.stunTimer  = 3.0;
        }
        hitEnemy.userData.hp -= dmg;
        if (b.slow || b.burn || b.chain) _bulletFx(b, hitEnemy, dmg, b.mesh.position);
        if (gameMode === 'training') _trainingOnShotHit();
        flashShield(hitEnemy);

        if (!hitEnemy.userData.isBoss) {
          explode(b.mesh.position, b.isMissile ? b.col : 0xff8800, b.isMissile ? 28 : 10);
        }

        // Plasma: split into 10 shards; others: area splash
        if (b.isPlasma && !b.isShard) {
          var shardPos = b.mesh.position.clone();
          explode(shardPos, b.col, 22);
          for (var s = 0; s < 10; s++) {
            var sd = new THREE.Vector3(Math.random()-0.5, Math.random()-0.5, Math.random()-0.5).normalize();
            var sm = new THREE.Mesh(_getPlasmaGeo(0.12), _getPlasmaMat(b.col));
            sm.position.copy(shardPos);
            scene.add(sm);
            pBullets.push({ mesh:sm, dir:sd, life:BULLET_LIFE*0.3,
              spd:50+Math.random()*30, dmg:Math.floor(b.dmg*0.3),
              pierce:false, pierced:0, area:0, col:b.col,
              isPlasma:true, isShard:true, trailTimer:0 });
          }
        } else if (b.area > 0) {
          var splashPos = b.mesh.position.clone();
          explode(splashPos, b.col, 18);
          for (var k = enemies.length-1; k >= 0; k--) {
            if (enemies[k] !== hitEnemy && splashPos.distanceTo(enemies[k].position) < b.area) {
              enemies[k].userData.hp -= Math.floor(dmg * 0.5);
              if (enemies[k].userData.hp <= 0) { killEnemy(k); if (k <= j) j--; }
            }
          }
        }

        if (hitEnemy.userData.hp <= 0) {
          var jNow = enemies.indexOf(hitEnemy);
          if (jNow !== -1) killEnemy(jNow);
        }

        if ((b.knock || b.bounce > 0) && enemies.indexOf(hitEnemy) >= 0 && _wxHit(b, hitEnemy)) break;   // ricochet: keep flying
        if (b.isRevoker) {
          // Dart passes through — set cooldown so same enemy isn't hit every frame
          b.lastHitEnemy = hitEnemy;
          b.lastHitTimer = 0.4;
        } else if (!b.pierce) {
          scene.remove(b.mesh); pBullets.splice(i,1); bHit=true; break;
        } else {
          b.pierced++;
          b.dmg = Math.max(5, Math.floor(b.dmg * 0.55));
          if (b.pierced >= 5) { scene.remove(b.mesh); pBullets.splice(i,1); bHit=true; break; }
        }
      }
      if (bHit) continue;
      // Stop bullets that hit map obstacles, asteroids, stations
      if (_solidAt(b.mesh.position)) {
        explode(b.mesh.position, b.col, 6);
        scene.remove(b.mesh); pBullets.splice(i,1); continue;
      }
    }

    // ── Enemy bullets ──────────────────────────────────────────────────────
    for (var i = eBullets.length-1; i >= 0; i--) {
      var b = eBullets[i];
      _plTracer(b);
      var _sf = _stasisF();
      b.life -= dt * _sf;

      if (b.homing && b.homeT !== undefined && (b.homeT -= dt) <= 0) b.homing = 0;   // Aegis rockets lose lock
      if (b.homing) {
        _toTarget.subVectors(camera.position, b.mesh.position).normalize();
        b.dir.lerp(_toTarget, typeof b.homing === 'number' ? b.homing : 0.04); b.dir.normalize();
        if (b.rocket) b.mesh.quaternion.setFromUnitVectors(_yUp, b.dir);
      }

      b.mesh.position.addScaledVector(b.dir, (b.spd || 45) * dt * _sf);
      if (b.life <= 0) { scene.remove(b.mesh); eBullets.splice(i,1); continue; }

      var eBHit = false;
      if (!playerRespawning && !b.dodged && b.mesh.position.distanceTo(camera.position) < 2.5) {
        // One evasion roll per bullet; a dodged bullet keeps flying past
        var _ev = evadeChance + (_abActive('afterburner') ? 0.30 : 0);
        if (_ev > 0 && Math.random() < _ev) { b.dodged = true; continue; }
        _killCam.hit(b.src, 'gun');
        hp -= _takeDmg(b.dmg || 15);
        if (gameMode === 'training') _trainingOnHit(b.dmg || 15);
        if (_chActive && _chMods.instantDeath) hp = 0;
        _sfxHit();
        showDamage();
        scene.remove(b.mesh); eBullets.splice(i,1); eBHit = true;
        if (hp <= 0) {
          hp = 0; refreshHUD();
          if (gameMode === 'team')           { startPlayerRespawn(); return; }
          else if (gameMode === 'training')  { _failTrainingLesson(); return; }
          else if (gameMode === 'challenge') { _failChallenge('SHIP DESTROYED'); return; }
          else { triggerGameOver(); return; }
        }
      }
      if (!eBHit && gameMode === 'team') {
        for (var ai = allies.length-1; ai >= 0; ai--) {
          if (b.mesh.position.distanceTo(allies[ai].position) < 2.5) {
            allies[ai].userData.hp -= (b.dmg || 15);
            flashAlly(allies[ai]);
            refreshAllyHUD();
            if (allies[ai].userData.hp <= 0) killAlly(ai);
            scene.remove(b.mesh); eBullets.splice(i,1); eBHit = true; break;
          }
        }
      }
      if (!eBHit && _solidAt(b.mesh.position)) {
        explode(b.mesh.position, 0xff7a3a, 4);
        scene.remove(b.mesh); eBullets.splice(i,1); continue;
      }
    }

    // ── Enemy / Boss AI ────────────────────────────────────────────────────
    var _now = performance.now(); // cache once per frame
    for (var i = 0; i < enemies.length; i++) {
      var e = enemies[i];
      // Siphon: did anything of ours hit this ship since last frame?
      if (e.userData._hpPrev !== undefined && e.userData.hp < e.userData._hpPrev - 0.01) _siphonHit = true;
      e.userData._hpPrev = e.userData.hp;
      if (e.userData.isRemote) continue;            // another player: moved by _pvp, not AI
      if (e.userData.isBoss) { updateBoss(e, dt); continue; }

      var ud = e.userData;
      if (ud.dummy) { e.rotation.y += dt * 0.6; continue; }      // flight-school target drone: sits still, never shoots

      // Stun: freeze movement and firing for stunTimer seconds
      if (ud.stunned) {
        ud.stunTimer -= dt;
        if (ud.stunTimer <= 0) {
          ud.stunned = false;
          ud.stunTimer = 0;
          if (ud.eng) ud.eng.material.color.setHex(ud.fireCol || 0xff5500);
        } else {
          // Blue pulse while stunned
          var sp = 0.4 + 0.6 * Math.abs(Math.sin(performance.now() * 0.008));
          if (ud.eng) ud.eng.material.color.setRGB(0, sp * 0.5, sp);
          ud.fireCd = Math.max(ud.fireCd, 0.5); // keep fire on cooldown
          continue;
        }
      }

      var edist = e.position.distanceTo(camera.position);

      // In team mode go for the nearest target (player or ally); otherwise the player
      var teamTargetPos = camera.position, tgtVel = flight.vel, tgtIsPlayer = true;
      if (gameMode === 'team' && allies.length > 0) {
        var nearestTgtDist = (playerRespawning || _abActive('cloak')) ? Infinity : edist;
        for (var ti = 0; ti < allies.length; ti++) {
          var td = e.position.distanceTo(allies[ti].position);
          if (td < nearestTgtDist) { nearestTgtDist = td; teamTargetPos = allies[ti].position; tgtVel = allies[ti].userData.vel || _aiZero; tgtIsPlayer = false; }
        }
      }
      if (tgtIsPlayer) {                              // Holo Decoy / Phase Cloak fool the pilots
        var _fk = _fakePlayer(e);
        if (_fk) { teamTargetPos = _fk.pos; tgtVel = _fk.vel; }
      }
      if (ud.slowTimer > 0) { ud.slowTimer -= dt; }
      _aiThreat.pos = camera.position; _aiThreat.fwd.set(0, 0, -1).applyQuaternion(camera.quaternion);
      _aiOpts.target = teamTargetPos; _aiOpts.targetVel = tgtVel;
      _aiOpts.threat = (playerRespawning || _abActive('cloak')) ? null : _aiThreat;
      _aiOpts.missile = _missileOn(e);
      _aiOpts.fireRange = _campFight() ? 350 : 230;
      _aiOpts.bulletSpd = ud.fireSpd || 45; _aiOpts.fireInt = ud.fireInt || 1.5;
      _aiOpts.style = ud.style; _aiOpts.gun = ud.gun;
      if (ud.style) _aiOpts.fireRange *= (ud.style.fireRange || 1);
      if (ud.gun) { _aiOpts.fireRange *= (ud.gun.range || 1); _aiOpts.bulletSpd *= (ud.gun.spd || 1); _aiOpts.fireInt *= (ud.gun.int || 1); }
      _aiOpts.difficulty = _aiDifficulty(); _aiOpts.hostile = true;
      _aiOpts.ground = _planet ? _aiGround : null;
      _aiOpts.bound = gameMode === 'team' ? _teamMapBoundary : 0;
      _aiOpts.sphere = (gameMode === 'team' || gameMode === 'explore') ? 0 : ARENA_R - 40;
      _aiOpts.speedMult = ud.slowTimer > 0 ? ud.slowMult : 1;
      var _aimAt = _ai.step(e, ud, _aiOpts, dt * _stasisF());
      if (gameMode === 'team' && _teamMapBoundary > 0) {
        var bm = _teamMapBoundary - 4;
        if (e.position.x >  bm) { e.position.x =  bm; ud.strafeDir.x *= -1; }
        if (e.position.x < -bm) { e.position.x = -bm; ud.strafeDir.x *= -1; }
        if (e.position.z >  bm) { e.position.z =  bm; ud.strafeDir.z *= -1; }
        if (e.position.z < -bm) { e.position.z = -bm; ud.strafeDir.z *= -1; }
        if (_planet) {
          _planetPush(e, dt);
          e.position.y = Math.min(_planet.map.ceiling - 5, e.position.y);
          _pushOutOfObstacles(e.position, 1.8);
          var _eg = _planet.map.heightAt(e.position.x, e.position.z) + 4;
          if (e.position.y < _eg) { e.position.y = _eg; ud.strafeDir.y = Math.abs(ud.strafeDir.y); if (ud.vel && ud.vel.y < 0) ud.vel.y = 0; }
        } else {
          e.position.y = Math.max(-6, Math.min(50, e.position.y));
          _pushOutOfObstacles(e.position, 1.8);
        }
      } else if (gameMode !== 'explore' && e.position.length() > ARENA_R - 40) {
        e.position.normalize().multiplyScalar(ARENA_R - 40);
      }
      _l200.clampEnemy(e);                            // inside the Syndicate outpost

      var pulse = 0.65 + 0.35 * Math.sin(_now * 0.007 + i * 1.3);
      // Engine glow: tier colour pre-baked into userData to avoid Color alloc per frame
      if (ud.engColR !== undefined) {
        var pf = 0.6 + 0.4 * pulse;
        ud.eng.material.color.setRGB(ud.engColR * pf, ud.engColG * pf, ud.engColB * pf);
      } else {
        ud.eng.material.color.setRGB(1, 0.4*pulse, 0);
      }

      // Venom DoT tick
      if (ud.venomTimer > 0) {
        ud.venomTimer -= dt;
        ud.hp -= ud.venomDps * dt;
        var vp = 0.4 + 0.6 * Math.abs(Math.sin(performance.now() * 0.012));
        if (ud.eng) ud.eng.material.color.setRGB(vp * 0.1, vp, vp * 0.2);
        if (ud.hp <= 0) { killEnemy(i); i--; continue; }
      }

      // Missiles only when the pilot is actually pointed at you
      if (ud.ai && ud.ai.inCone > 0) _acx.enemyConsider(e, ud, edist, teamTargetPos, dt);
      if (_aimAt) { if (ud.gun) _fireEnemyGun(e, ud, _aimAt); else fireEnemyBullet(e, ud.fireDmg || 15, ud.fireSpd || 45, ud.fireCol || 0xff6600, (ud.fireSpread || 0.22) * 0.5, _aimAt); }
    }

    _collideShips(dt);

    // ── Ally AI + bullets (team mode) ─────────────────────────────────────
    if (gameMode === 'team') {
      updateAllies(dt);
      for (var i = allyBullets.length-1; i >= 0; i--) {
        var b = allyBullets[i];
        _plTracer(b);
        b.life -= dt;
        b.mesh.position.addScaledVector(b.dir, b.spd * dt);
        if (b.life <= 0 || (_planet && _bulletHitsMapCol(b.mesh.position))) { scene.remove(b.mesh); allyBullets.splice(i,1); continue; }
        var abHit = false;
        for (var j = enemies.length-1; j >= 0; j--) {
          if (enemies[j].userData.hitBoxes ? !_bossHit(enemies[j], b.mesh.position, 0.5) : b.mesh.position.distanceTo(enemies[j].position) >= 2.4) continue;
          enemies[j].userData.hp -= b.dmg;
          if (enemies[j].userData._hpPrev !== undefined) enemies[j].userData._hpPrev -= b.dmg;   // wingmen's hits don't feed Siphon
          flashShield(enemies[j]);
          explode(b.mesh.position, b.col || 0x00ccff, 10);
          if (enemies[j].userData.hp <= 0) killEnemy(j);
          scene.remove(b.mesh); allyBullets.splice(i,1); abHit = true; break;
        }
      }
    }

    // ── Venom burst VFX animation ─────────────────────────────────────────
    for (var vi = _venomBursts.length - 1; vi >= 0; vi--) {
      var vb = _venomBursts[vi];
      vb.age += dt;
      var vt = vb.age / vb.maxAge;
      vb.mesh.scale.setScalar(vt);
      vb.mat.opacity = 0.28 * (1 - vt);
      if (vb.age >= vb.maxAge) {
        scene.remove(vb.mesh);
        vb.mesh.geometry.dispose();
        vb.mat.dispose();
        _venomBursts.splice(vi, 1);
      }
    }

    // ── Particles ──────────────────────────────────────────────────────────
    _tickParticles(dt);

    // ── Team deathmatch: match timer + respawn queue ───────────────────────
    if (gameMode === 'team') {
      teamMatchTimer -= dt;
      updateTeamMatchHUD(dt);
      if (teamMatchTimer <= 0) { teamMatchTimer = 0; teamMatchEnd(); return; }

      if (playerRespawning) {
        playerRespTimer -= _realDt;                    // a real 15 s, whatever the frame rate
        playerRespCountEl.textContent = Math.max(1, Math.ceil(playerRespTimer));
        _killCam.tick(dt);
        if (playerRespTimer <= 0) {
          _killCam.stop();
          playerRespawning = false;
          playerRespOverlay.style.display = 'none';
          hp = maxHp; refreshHUD();
          _placePlayerAtSpawn();
        }
      }

      for (var ri = _respawnQueue.length - 1; ri >= 0; ri--) {
        _respawnQueue[ri].timer -= dt;
        if (_respawnQueue[ri].timer <= 0) {
          var rq = _respawnQueue.splice(ri, 1)[0];
          if (rq.type === 'enemy') {
            spawnEnemy();
          } else if (rq.type === 'ally') {
            spawnAlly(rq.allyIdx);
            refreshAllyHUD();
          }
        }
      }
    }

    // ── Spawn queue ────────────────────────────────────────────────────────
    if (spawnQ > 0) {
      spawnCd -= dt;
      if (spawnCd <= 0) { spawnEnemy(); spawnQ--; spawnCd = spawnInt; }
    }
    // Training: keep exactly one enemy alive at all times
    if (gameMode === 'training' && !_trFailed && spawnQ === 0 && enemies.length === 0) {
      spawnQ = 1; spawnCd = 1.2;
    }

    // ── Level / wave complete detection ────────────────────────────────────
    if (spawnQ === 0 && enemies.length === 0 && !bossRef) {
      waveTimer += dt;
      if (waveTimer > 1.0) {
        waveTimer = 0;
        if (gameMode === 'campaign') {
          if (campaignLevel < CAMPAIGN_MAX) levelComplete();
          // level 100 (boss) handled via killEnemy → triggerVictory
        } else if (gameMode === 'team' || gameMode === 'explore') {
          // Team: enemies respawn via _respawnQueue. Explore: sites spawn their own
        } else if (gameMode === 'tutorial') {
          // Flight school places its own rings and drones
        } else if (gameMode === 'trial') {
          // Keep spawning fresh waves of easy bots
          spawnQ   = 3;
          spawnCd  = 1.0;
          spawnInt = 1.8;
          showWaveMsg('NEXT WAVE');
        } else {
          wave++; startWave();
        }
      }
    }

    if (killTimer > 0) { killTimer -= dt; if (killTimer <= 0) killMsg.style.opacity='0'; }
    if (vigTimer  > 0) { vigTimer  -= dt; if (vigTimer  <= 0) dmgVig.style.opacity ='0'; }

    // ── Screen shake ───────────────────────────────────────────────────────
    if (shakeAmount > 0) {
      var sx = (Math.random()-0.5) * shakeAmount * 10;
      var sy = (Math.random()-0.5) * shakeAmount * 10;
      renderer.domElement.style.transform = 'translate(' + sx.toFixed(1) + 'px,' + sy.toFixed(1) + 'px)';
      shakeAmount *= 0.78;
      if (shakeAmount < 0.04) { shakeAmount = 0; renderer.domElement.style.transform = ''; }
    }

    // ── Enemy engine exhaust trails ────────────────────────────────────────
    for (var i = 0; i < enemies.length; i++) {
      var e = enemies[i];
      if (e.userData.isBoss || !e.userData.eng) continue;
      var ud = e.userData;
      ud.trailTimer = (ud.trailTimer || 0) - dt;
      if (ud.trailTimer <= 0) {
        // Pooled mesh (was a new sphere + material every 32 ms per enemy, never disposed)
        var tm = _getPoolMesh(ud.fireCol || 0xff5500, 0.14);
        ud.eng.getWorldPosition(tm.position);
        scene.add(tm);
        _particle(tm, (Math.random()-0.5)*1.5, (Math.random()-0.5)*1.5, (Math.random()-0.5)*1.5, 0.28, 0.28, true);
        ud.trailTimer = 0.032;
      }
    }

    // ── Nebula slow drift ──────────────────────────────────────────────────
    for (var i = 0; i < nebulaObjs.length; i++) {
      var nb = nebulaObjs[i], rs = nb.userData.rotSpeed;
      if (rs) { nb.rotation.x += rs.x; nb.rotation.y += rs.y; nb.rotation.z += rs.z; }
    }

    // ── Space dust drift ──────────────────────────────────────────────────
    if (dustGeo && dustPositions && dustVelocities) {
      var attr = dustGeo.getAttribute('position');
      for (var i = 0; i < attr.count; i++) {
        attr.array[i*3]   += dustVelocities[i*3]   * dt;
        attr.array[i*3+1] += dustVelocities[i*3+1] * dt;
        attr.array[i*3+2] += dustVelocities[i*3+2] * dt;
        // Wrap dust around the arena
        if (Math.abs(attr.array[i*3])   > 300) dustVelocities[i*3]   *= -1;
        if (Math.abs(attr.array[i*3+1]) > 100) dustVelocities[i*3+1] *= -1;
        if (Math.abs(attr.array[i*3+2]) > 300) dustVelocities[i*3+2] *= -1;
      }
      attr.needsUpdate = true;
    }

    updateLockIndicator();
    refreshHUD();
    planets.forEach(function(p) { p.rotation.y += 0.00022; });
  }

  function showKillFlash() { _acx.callout('DESTROYED', 'kill'); _pad.rumble(0.3, 90); }
  function showDamage()    {
    dmgVig.style.opacity = '1'; vigTimer = 0.32;
    shakeAmount = Math.max(shakeAmount, 1.0);
    _buzz(35); _pad.rumble(0.55, 140);
  }

  // Particles (debris, sparks, rings). Also run by the Aegis cutscene, while
  // the main update is paused.
  function _tickParticles(dt) {
    var faceCam = _renderCam();
    for (var i = particles.length-1; i >= 0; i--) {
      var p = particles[i]; p.life -= dt;
      if (p.life <= 0) {
        if (p.isPool)              { _returnPoolMesh(p.mesh); }
        else if (p.ringMaxScale !== undefined) { scene.remove(p.mesh); _ringPool.push(p.mesh); }
        else                       { scene.remove(p.mesh); }
        particles.splice(i, 1);
        p.mesh = null; _partPool.push(p);
        continue;
      }
      if (p.ringMaxScale !== undefined) {
        var prog = 1 - p.life / p.max;
        p.mesh.scale.setScalar(1 + prog * p.ringMaxScale);
        p.mesh.material.opacity = (1 - prog) * 0.85;
        p.mesh.lookAt(faceCam.position);
      } else {
        p.mesh.position.addScaledVector(p.vel, dt);
        p.vel.multiplyScalar(0.91);
        p.mesh.material.opacity = p.life / p.max;
      }
    }
  }

  // ── Controller (gamepad) support ──────────────────────────────────────────
  // Standard-mapping pads (Xbox / PlayStation / most others). In flight the left
  // stick steers exactly like the touch stick, the right stick rolls and works
  // the throttle, and every button presses the same key the keyboard would, so
  // each mode's own controls (scan, dock, warp, level-200 prompts, pause) just
  // work. Out of flight the d-pad / left stick moves a focus ring around the
  // menus, A presses, B goes back.
  var _pad = (function() {
    var INV_KEY = 'sa_pad_inv';
    var inv = (function() { try { return localStorage.getItem(INV_KEY) === '1'; } catch (e) { return false; } }());
    var prev = [], held = {}, trig = [false, false], ownStick = false, ownRoll = false, ownThr = false, boostTog = false;
    var active = false, cur = null, navT = 0, navDir = '', lastIdx = -1, toastEl = null;
    var DZ = 0.14;
    function key(code, down) {
      var k = { Space: ' ', Escape: 'Escape', Enter: 'Enter', Tab: 'Tab', ArrowUp: 'ArrowUp', ArrowDown: 'ArrowDown' }[code] || code.replace(/^Key/, '').toLowerCase();
      document.dispatchEvent(new KeyboardEvent(down ? 'keydown' : 'keyup', { code: code, key: k, bubbles: true, cancelable: true }));
    }
    function tap(code) { key(code, true); key(code, false); }
    function hold(id, code, on) {
      if (on && !held[id]) { held[id] = code; key(code, true); }
      else if (!on && held[id]) { key(held[id], false); delete held[id]; }
    }
    function releaseAll() {
      Object.keys(held).forEach(function(id) { key(held[id], false); });
      held = {};
      for (var i = 0; i < 2; i++) if (trig[i]) { trig[i] = false; _releaseTrigger(i); }
      if (ownStick) { ownStick = false; flight.touchStick = null; flight.stick.set(0, 0); }
      if (ownRoll) { ownRoll = false; flight.rollIn = 0; }
      if (ownThr) { ownThr = false; flight.throttleIn = 0; }
      if (boostTog) { boostTog = false; flight.boost = false; }
    }
    function axis(v) { var a = Math.abs(v); if (a < DZ) return 0; return Math.sign(v) * (a - DZ) / (1 - DZ); }
    function setActive(on) {
      if (active === on) return;
      active = on;
      document.body.classList.toggle('pad-on', on);
      if (!on && cur) { cur.classList.remove('pad-focus'); cur = null; }
    }
    function visible(sel) { var e = document.getElementById(sel); return !!(e && e.offsetParent !== null && getComputedStyle(e).visibility !== 'hidden'); }
    function toast(msg) {
      if (!toastEl) { toastEl = document.createElement('div'); toastEl.id = 'pad-toast'; document.body.appendChild(toastEl); }
      toastEl.textContent = msg; toastEl.classList.add('show');
      clearTimeout(toastEl._t); toastEl._t = setTimeout(function() { toastEl.classList.remove('show'); }, 2600);
    }

    // ── Menus: spatial focus ──
    var FOCUSABLE = 'button, a[href], input:not([type=hidden]), select, textarea, [role=button], [tabindex]:not([tabindex="-1"]), .btn';
    function candidates() {
      var out = [], W = window.innerWidth, H = window.innerHeight;
      var all = document.body.getElementsByTagName('*');
      for (var i = 0; i < all.length; i++) {
        var el = all[i];
        if (el.disabled || el.id === 'pad-toast') continue;
        var r = el.getBoundingClientRect();
        if (r.width < 6 || r.height < 6 || r.right < 0 || r.bottom < 0 || r.left > W || r.top > H) continue;
        var ok = el.matches(FOCUSABLE);
        if (!ok) {
          var cs = getComputedStyle(el);
          ok = cs.cursor === 'pointer' && !(el.parentElement && getComputedStyle(el.parentElement).cursor === 'pointer');
        }
        if (!ok) continue;
        var cx = Math.min(W - 1, Math.max(0, r.left + r.width / 2)), cy = Math.min(H - 1, Math.max(0, r.top + r.height / 2));
        var hit = document.elementFromPoint(cx, cy);
        if (!hit || !(hit === el || el.contains(hit) || (hit.tagName === 'LABEL' && hit.contains(el)))) continue;
        out.push(el);
      }
      // a clickable wrapper around another control (a label round a slider): keep the inner one
      return out.filter(function(el) { return !out.some(function(o) { return o !== el && el.contains(o); }); });
    }
    function focusEl(el) {
      if (cur) cur.classList.remove('pad-focus');
      cur = el;
      if (!el) return;
      el.classList.add('pad-focus');
      try { el.focus({ preventScroll: true }); } catch (e) {}
      try { el.scrollIntoView({ block: 'nearest', inline: 'nearest' }); } catch (e) {}
    }
    function pickStart(c) {
      var a = document.activeElement;
      if (a && c.indexOf(a) >= 0) return a;
      var sel = c.filter(function(el) { return /(^|\s)(selected|sel|active|on)(\s|$)/.test(el.className || ''); })[0];
      if (sel) return sel;
      return c.slice().sort(function(a, b) { var ra = a.getBoundingClientRect(), rb = b.getBoundingClientRect(); return (ra.top - rb.top) || (ra.left - rb.left); })[0];
    }
    function nav(dx, dy) {
      if (cur && cur.tagName === 'INPUT' && cur.type === 'range' && dx && document.contains(cur)) {
        if (dx > 0) cur.stepUp(); else cur.stepDown();
        cur.dispatchEvent(new Event('input', { bubbles: true })); cur.dispatchEvent(new Event('change', { bubbles: true }));
        return;
      }
      var c = candidates();
      if (!c.length) return;
      if (!cur || c.indexOf(cur) < 0) { focusEl(pickStart(c)); return; }
      var r0 = cur.getBoundingClientRect(), x0 = r0.left + r0.width / 2, y0 = r0.top + r0.height / 2;
      var best = null, bs = Infinity;
      c.forEach(function(el) {
        if (el === cur) return;
        var r = el.getBoundingClientRect(), vx = r.left + r.width / 2 - x0, vy = r.top + r.height / 2 - y0;
        var along = vx * dx + vy * dy;
        if (along <= 2) return;
        var perp = Math.abs(vx * dy - vy * dx);
        // overlapping rows / columns line up: ignore small sideways offsets
        var lined = dx ? (r.bottom > r0.top && r.top < r0.bottom) : (r.right > r0.left && r.left < r0.right);
        var sc = along + (lined ? perp * 0.3 : perp * 2.2 + 40);
        if (sc < bs) { bs = sc; best = el; }
      });
      if (best) focusEl(best);
    }
    function press() {
      var c = candidates();
      if (!cur || c.indexOf(cur) < 0) { focusEl(pickStart(c)); if (!cur) tap('Enter'); return; }
      if (cur.tagName === 'INPUT' && /checkbox|radio/.test(cur.type)) { cur.click(); return; }
      if (/INPUT|TEXTAREA|SELECT/.test(cur.tagName)) { cur.focus(); return; }
      cur.click();
    }
    function back() {
      var c = candidates();
      var b = c.filter(function(el) {
        return /(^|-)(back|close|cancel)(-|$)/.test(el.id || '') ||
               /^(←\s*)?(back|close|cancel|resume)\b/i.test((el.textContent || '').trim());
      });
      if (b.length) { b[b.length - 1].click(); focusEl(null); return; }
      tap('Escape');
    }

    function poll(dt) {
      var pads = navigator.getGamepads ? navigator.getGamepads() : [];
      var gp = null;
      for (var i = 0; i < pads.length; i++) if (pads[i] && pads[i].connected) { gp = pads[i]; if (i === lastIdx) break; }
      if (!gp) { if (prev.length) { releaseAll(); prev = []; } return; }
      lastIdx = gp.index;
      var B = gp.buttons, A = gp.axes;
      function pr(i) { return !!(B[i] && (B[i].pressed || B[i].value > 0.4)); }
      var now = [];
      for (var b = 0; b < 17; b++) now[b] = pr(b);
      function down(i) { return now[i] && !prev[i]; }
      var lx = axis(A[0] || 0), ly = axis(A[1] || 0), rx = axis(A[2] || 0), ry = axis(A[3] || 0);
      if (now.some(Boolean) || Math.abs(lx) + Math.abs(ly) + Math.abs(rx) + Math.abs(ry) > 0.3) setActive(true);

      var flying = gameState === 'playing';
      if (flying) {
        if (cur) focusEl(null);
        var ex = gameMode === 'explore';
        // left stick: steer (rate stick, like the touch joystick), curved for fine aim
        var m = Math.sqrt(lx * lx + ly * ly);
        if (m > 0) {
          var k = Math.pow(Math.min(1, m), 1.5) / m;
          if (!flight.touchStick) flight.touchStick = new THREE.Vector2();
          flight.touchStick.set(lx * k, (inv ? -ly : ly) * k);
          ownStick = true;
        } else if (ownStick) { ownStick = false; flight.touchStick = null; flight.stick.set(0, 0); }
        // right stick: roll (x) and throttle (y, push up = faster)
        if (rx) { flight.rollIn = -rx; ownRoll = true; } else if (ownRoll) { flight.rollIn = 0; ownRoll = false; }
        if (ry) { flight.throttleIn = -ry; ownThr = true; } else if (ownThr) { flight.throttleIn = 0; ownThr = false; }
        // triggers: left / right gun
        for (var t = 0; t < 2; t++) {
          var on = now[6 + t];
          if (on && !trig[t]) { trig[t] = true; _pullTrigger(t); }
          else if (!on && trig[t]) { trig[t] = false; _releaseTrigger(t); }
        }
        var invite = ex && visible('exi-yes');
        if (down(0)) tap('Space');                                   // A: scan / action prompt
        if (down(1)) tap(invite ? 'KeyN' : 'KeyG');                 // B: ability
        if (down(2)) tap(ex ? 'KeyZ' : 'Tab');                      // X: target / dock, gate, challenge
        if (down(3)) tap(invite ? 'KeyY' : 'KeyV');                 // Y: camera
        hold('lb', 'KeyT', now[4]);                                  // LB: high-G
        if (down(5)) tap('KeyR');                                    // RB: missile
        if (down(8)) tap(ex ? 'KeyM' : 'KeyH');                     // View: next destination / HUD
        if (down(9)) tap('Escape');                                  // Menu: pause
        if (down(10)) { boostTog = !boostTog; flight.boost = boostTog; }   // L3: afterburner on / off
        if (boostTog && flight.boostFuel <= 0.01) { boostTog = false; flight.boost = false; }
        if (down(11)) tap(ex ? 'KeyX' : 'KeyB');                    // R3: warp / super roll
        hold('up', 'KeyF', now[12]); hold('dn', 'KeyC', now[13]);    // d-pad: heave up / down
        hold('lf', 'KeyQ', now[14]); hold('rt', 'KeyE', now[15]);    // d-pad: rudder
      } else {
        if (Object.keys(held).length || trig[0] || trig[1] || ownStick || ownRoll || ownThr || boostTog) releaseAll();
        // menus: d-pad or left stick moves the focus (repeats while held)
        var dx = now[15] ? 1 : now[14] ? -1 : lx > 0.5 ? 1 : lx < -0.5 ? -1 : 0;
        var dy = now[13] ? 1 : now[12] ? -1 : ly > 0.5 ? 1 : ly < -0.5 ? -1 : 0;
        if (dx && dy) { if (Math.abs(lx) > Math.abs(ly)) dy = 0; else dx = 0; }
        var dir = dx + ',' + dy;
        if (dx || dy) {
          if (dir !== navDir) { navDir = dir; navT = 0.38; nav(dx, dy); }
          else if ((navT -= dt) <= 0) { navT = 0.12; nav(dx, dy); }
        } else navDir = '';
        if (down(0)) press();
        if (down(1)) back();
        if (down(9)) { if (gameState === 'paused') tap('Escape'); else press(); }
        // finisher prompt and other non-flight prompts take A as their action key
        if (down(0) && gameState === 'finisher') tap('Space');
      }
      prev = now;
    }
    window.addEventListener('gamepadconnected', function(e) { toast('CONTROLLER CONNECTED · ' + String(e.gamepad.id || '').replace(/\(.*\)/, '').trim().slice(0, 32)); });
    window.addEventListener('gamepaddisconnected', function() { releaseAll(); toast('CONTROLLER DISCONNECTED'); });
    document.addEventListener('mousemove', function(e) { if (active && (Math.abs(e.movementX) + Math.abs(e.movementY) > 3)) setActive(false); });
    document.addEventListener('keydown', function(e) { if (e.isTrusted) setActive(false); });
    return {
      poll: poll,
      inverted: function() { return inv; },
      setInvert: function(v) { inv = !!v; try { localStorage.setItem(INV_KEY, inv ? '1' : '0'); } catch (e) {} },
      rumble: function(strength, ms) {
        if (!active) return;
        var pads = navigator.getGamepads ? navigator.getGamepads() : [], gp = pads[lastIdx];
        var va = gp && gp.vibrationActuator;
        if (va && va.playEffect) try { va.playEffect('dual-rumble', { duration: ms, strongMagnitude: strength, weakMagnitude: Math.min(1, strength * 0.7) }); } catch (e) {}
      },
      cands: function() { return candidates().map(function(e) { return e.id || e.tagName + '.' + e.className; }); },
      state: function() { return { active: active, focus: cur ? (cur.id || cur.textContent.trim().slice(0, 24)) : null, inv: inv, stick: flight.touchStick ? flight.touchStick.toArray() : null, roll: flight.rollIn, thrIn: flight.throttleIn, boost: flight.boost, trig: trig.slice() }; }
    };
  })();

  Array.prototype.forEach.call(document.querySelectorAll('.pad-inv'), function(cb) {
    cb.checked = _pad.inverted();
    cb.addEventListener('change', function() {
      _pad.setInvert(cb.checked);
      Array.prototype.forEach.call(document.querySelectorAll('.pad-inv'), function(o) { o.checked = cb.checked; });
    });
  });
  var _realDt = 0;
  function animate() {
    requestAnimationFrame(animate);
    var raw = clock.getDelta(), dt = Math.min(raw, 0.05);
    // Physics steps cap at 0.05 s, so below 20 fps game time runs slow. Wall-clock
    // timers (the 15 s respawn) use the real gap instead; a long stall (tab away) is ignored.
    _realDt = raw > 0.5 ? dt : raw;
    if (window.__SA_MANUAL) return;       // test capture drives frames itself (see __SA.frame)
    _frame(dt);
  }
  function _frame(dt) {
    _pad.poll(dt);
    _tickFlashes(dt);
    _finisher.tick(dt);
    update(dt);
    if (gameMode === 'team') _pvp.tick(dt);
    _updateTargetArrows();
    _updateEnemyHealthBars();
    _acx.tick(dt);
    _updateViewCams(dt);
    if (gameState === 'playing' && !_isChase()) _cockpitTick(dt);
    var rc = _renderCam();
    if (_planet) _planet.built.update(dt, rc.position, _planetT);
    if (_renderPass) _renderPass.camera = rc;
    if (composer) composer.render(); else renderer.render(scene, rc);
    _jetHud.draw(dt);
  }

  window.addEventListener('resize', function() {
    camera.aspect = window.innerWidth / window.innerHeight;
    camera.updateProjectionMatrix();
    if (_chaseCam) { _chaseCam.aspect = camera.aspect; _chaseCam.updateProjectionMatrix(); }
    renderer.setSize(window.innerWidth, window.innerHeight);
    try {
      if (composer) composer.setSize(window.innerWidth, window.innerHeight);
      if (bloomPass) bloomPass.resolution.set(window.innerWidth, window.innerHeight);
      if (fxaaPass) fxaaPass.material.uniforms['resolution'].value.set(
        1 / (window.innerWidth  * renderer.getPixelRatio()),
        1 / (window.innerHeight * renderer.getPixelRatio())
      );
    } catch(e) {}
  });

  // ── View: chase camera (default) or cockpit ────────────────────────────────
  // Gameplay always uses `camera` as the ship (position, aim, physics). In chase
  // view a second camera trails behind and the player's built ship model is
  // drawn at the ship's pose; the cockpit is hidden.
  var _chaseCam = null, _renderPass = null, _playerShip = null, _playerShipKey = '', _chaseSnap = true;
  var camView = (function() { try { return localStorage.getItem('sa_cam2') || 'cockpit'; } catch (e) { return 'cockpit'; } }());
  var _cvFwd = new THREE.Vector3(), _cvUp = new THREE.Vector3(), _cvWant = new THREE.Vector3(), _cvLook = new THREE.Vector3();
  var _cvFlip = new THREE.Quaternion().setFromAxisAngle(new THREE.Vector3(0, 1, 0), Math.PI);  // model nose is +Z

  function _isChase() { return camView === 'chase' && (gameState === 'playing' || gameState === 'paused') && !!_chaseCam; }
  // Main menu: the pilot's own ship turns slowly on the right of the screen
  function _isShowcase() { return gameState === 'home' && !!_chaseCam && !!_playerShip && homeEl.style.display !== 'none'; }
  // ── 5v5 kill cam: who shot you down, in what, and one thing to do better ──
  // Every hit on the player notes its shooter; at death the 15 s respawn watches
  // the killer from behind, flying their own fight, while your ship stays hidden.
  var _killCam = (function() {
    var last = null, on = false, k = null, cam = null, info = null, frozen = false;
    var _f = new THREE.Vector3(), _u = new THREE.Vector3(), _w = new THREE.Vector3(), _l = new THREE.Vector3(), _q = new THREE.Quaternion();
    var _pF = new THREE.Vector3(), _toK = new THREE.Vector3();
    var panel = null;
    function el() {
      if (panel) return panel;
      panel = document.createElement('div'); panel.id = 'killcam';
      panel.innerHTML = '<div id="kc-tag">KILL CAM</div><div id="kc-by">KILLED BY</div><div id="kc-name"></div>' +
        '<div id="kc-build"></div><div id="kc-tip"><span>HOW TO BEAT THIS</span><p></p></div>';
      playerRespOverlay.appendChild(panel);
      return panel;
    }
    function partName(id) { var p = PART_BY_ID[id]; return p ? p.name : String(id || '?').toUpperCase(); }
    function powerOf(b) { var c = b && compileBuild(b); return c ? c.power : 0; }
    function alive(o) {
      if (!o || !o.parent || !o.userData) return false;
      if (o.userData.isRemote) return o.visible && o.userData.hp > 0;
      return enemies.indexOf(o) >= 0 && o.userData.hp > 0;
    }
    function describe(o, cause, dist) {
      var ud = o ? o.userData : null, d = { name: 'UNKNOWN', build: '', power: 0, mine: build ? powerOf(Object.assign({}, build)) : 0 };
      if (ud && ud.isRemote) {
        d.name = String(ud.name || 'PILOT').toUpperCase();
        var b = ud.build ? _safeBuild(ud.build) : null;
        if (b) {
          d.power = powerOf(b);
          d.build = [partName(b.hull || 'frame'), partName(b.core), partName(b.wings), partName(b.engine)].join(' · ') +
                    '<br>' + (b.weapons || []).map(partName).join(' + ') + (d.power ? '  ·  POWER ' + d.power : '');
        }
      } else if (ud) {
        d.name = 'AI · ' + String(ud.ai ? ud.ai.name : 'BANDIT').toUpperCase();
        var cls = String(ud.shipType || 'fighter').toUpperCase();
        d.build = cls + (ud.role && ud.role !== cls ? ' · ' + ud.role : '') +
                  '<br>HULL ' + Math.round(ud.maxHp || 0) + ' · GUNS ' + Math.round(ud.fireDmg || 0) + ' DMG · SPEED ' + Math.round(ud.speed || 0);
      }
      return d;
    }
    // One tip, picked from how the fight actually ended
    function tipFor(c) {
      if (c.cause === 'crash') return 'You hit the ground. Keep an eye on altitude in low fights — climb out of a turn instead of diving through it.';
      if (c.cause === 'missile') return 'A missile got you. Don\'t turn early: hold course until it is close, then pull hard across its path so it overshoots — or boost straight away until its motor burns out.';
      if (c.behind) return 'They sat on your six. When you hear the tail warning, break hard across their nose — don\'t fly straight. Make them overshoot, then turn in behind them.';
      if (c.overheated) return 'Your guns were overheated when you died. Fire in short bursts and let the heat bar drop — a locked-out gun can\'t win a duel.';
      if (c.abReady) return 'Your ' + c.abReady + ' was ready and never used. Pop your ability (G) when a fight turns against you, not after.';
      if (c.power && c.mine && c.power > c.mine * 1.15) return 'Their build out-powered yours (' + c.power + ' vs ' + c.mine + '). Upgrade parts in the Hangar, or pick fights alongside your wingmen.';
      if (c.dist > 260) return 'Picked off from ' + Math.round(c.dist) + ' m. Don\'t fly straight lines at range — jink, use cover, and close the distance fast.';
      if (c.role === 'SNIPER') return 'Snipers hit hard but turn slowly. Close in fast and stay inside their turn.';
      if (c.role === 'TANK') return 'Tanks soak damage. Hit and extend — don\'t trade shots head-on with them.';
      var gen = ['Lead your target: aim where they will be, not where they are.',
                   'Stay near your wingmen — a 1v2 is a fight you lose.',
                   'Keep your speed up. Slow ships are easy to track.',
                   'Disengage when your hull is low — retreat, then come back in.'];
      return gen[Math.floor(Math.random() * gen.length)];
    }
    return {
      hit: function(src, kind) { last = { src: src || null, kind: kind, t: performance.now() }; },
      on: function() { return on && !!cam && !!k; },
      camera: function() { return (on && cam && k && gameState !== 'menu') ? cam : null; },
      start: function() {
        if (gameMode !== 'team') return;
        var recent = last && performance.now() - last.t < 4000 ? last : null;
        last = null;
        k = recent && recent.src && recent.src.userData ? recent.src : null;
        _pF.set(0, 0, -1).applyQuaternion(camera.quaternion);
        var dist = k ? k.position.distanceTo(camera.position) : 0;
        var behind = false;
        if (k) { _toK.subVectors(k.position, camera.position).normalize(); behind = _pF.dot(_toK) < -0.45; }
        info = describe(k, recent ? recent.kind : 'crash', dist);
        var c = { cause: recent ? recent.kind : 'crash', behind: behind, overheated: overheated || heat > 85,
                  abReady: ability && _abCd <= 0 ? ability.name : null, power: info.power, mine: info.mine,
                  dist: dist, role: k && k.userData.role };
        var p = el();
        p.querySelector('#kc-by').textContent = recent ? (recent.kind === 'missile' ? 'MISSILE FROM' : 'KILLED BY') : 'SHIP DESTROYED';
        p.querySelector('#kc-name').textContent = k ? info.name : '';
        p.querySelector('#kc-build').innerHTML = k ? info.build : '';
        p.querySelector('#kc-tag').style.display = k ? '' : 'none';
        p.querySelector('#kc-tip p').textContent = tipFor(c);
        p.style.display = '';
        playerRespOverlay.classList.add('kc');
        on = true; frozen = false;
        if (k) {
          if (!cam) cam = new THREE.PerspectiveCamera(camera.fov, camera.aspect, camera.near, camera.far);
          this.tick(0, true);
          document.body.classList.add('killcam');
        }
        info.cause = c.cause; info.behind = behind; info.tip = p.querySelector('#kc-tip p').textContent;
      },
      tick: function(dt, snap) {
        if (!on || !k || !cam) return;
        if (cam.aspect !== camera.aspect) { cam.aspect = camera.aspect; cam.updateProjectionMatrix(); }
        if (!alive(k)) {                                   // they died or left: hold the last shot
          if (!frozen) { frozen = true; panel.querySelector('#kc-tag').textContent = 'KILLER DOWN'; }
          return;
        }
        k.getWorldQuaternion(_q);
        _f.set(0, 0, k.userData.isRemote ? -1 : 1).applyQuaternion(_q);  // AI models fly nose +Z, pilots -Z
        _u.set(0, 1, 0);
        _w.copy(k.position).addScaledVector(_f, -22).addScaledVector(_u, 7);
        if (snap) cam.position.copy(_w);
        else cam.position.lerp(_w, 1 - Math.exp(-4 * dt));
        _l.copy(k.position).addScaledVector(_f, 26).addScaledVector(_u, -7);   // look low: the killer rides above the card
        cam.up.set(0, 1, 0);
        cam.lookAt(_l);
      },
      stop: function() {
        on = false; k = null; frozen = false;
        if (panel) { panel.style.display = 'none'; panel.querySelector('#kc-tag').textContent = 'KILL CAM'; }
        playerRespOverlay.classList.remove('kc');
        document.body.classList.remove('killcam');
      },
      state: function() { return { on: on, cam: !!(on && cam && k), killer: info && info.name, build: info && info.build, cause: info && info.cause, tip: info && info.tip, frozen: frozen }; }
    };
  })();

  function _renderCam() {
    var kc = _killCam.camera();
    if (kc) return kc;                                   // 5v5: watching whoever shot you down
    var fc = _finisher.camera();
    if (fc) return fc;                                   // the Aegis cutscene
    var lc = _l200.camera();
    if (lc) return lc;                                   // level 200: the interrogation room
    return (_isChase() || _isShowcase()) ? _chaseCam : camera;
  }
  var _showT = 0, _scRight = new THREE.Vector3();
  function toggleCamView() {
    camView = camView === 'chase' ? 'cockpit' : 'chase';
    try { localStorage.setItem('sa_cam2', camView); } catch (e) {}
    _chaseSnap = true;
  }

  function _refreshPlayerShip(b) {
    var key = JSON.stringify(b) + _skinKey(skin);
    if (_playerShip && key === _playerShipKey) return;
    if (_playerShip) scene.remove(_playerShip);
    _playerShip = buildShipFromBuild(b, 0xc0392b, skin).group;
    // In the bloom-lit arena the light hull blows out; give this copy its own
    // darker, rougher materials (the workshop/ally ships keep the shared ones)
    _playerShip.traverse(function(o) {
      if (!o.isMesh || !o.material || !o.material.isMeshStandardMaterial) return;
      o.material = o.material.clone();
      o.material.color.multiplyScalar(0.6);
      o.material.roughness = Math.min(1, o.material.roughness + 0.15);
    });
    _playerShip.visible = false;
    _playerShipKey = key;
    scene.add(_playerShip);
  }

  function _updateViewCams(dt) {
    var chase = _isChase();
    var flying = gameState === 'playing' || gameState === 'paused';
    if (_cockpit) _cockpit.grp.visible = flying && !chase && !_killCam.on();
    if (!_playerShip) return;
    if (_isShowcase()) {
      _showT += dt;
      _playerShip.visible = true;
      _playerShip.position.copy(camera.position);
      _playerShip.rotation.set(Math.sin(_showT * 0.5) * 0.05, _showT * 0.16, Math.sin(_showT * 0.35) * 0.12);
      var narrow = window.innerWidth < 760;
      var r = narrow ? 15 : 12.5;
      _chaseCam.position.set(camera.position.x + Math.sin(0.6) * r, camera.position.y + 3.2, camera.position.z + Math.cos(0.6) * r);
      _chaseCam.up.set(0, 1, 0);
      // look a little left of the ship so it sits in the right half, clear of the menu
      _cvLook.subVectors(camera.position, _chaseCam.position).normalize();
      _scRight.crossVectors(_cvLook, _chaseCam.up).normalize();
      _cvLook.copy(camera.position).addScaledVector(_scRight, narrow ? 0 : -5.2).add(_cvUp.set(0, 0.6, 0));
      _chaseCam.lookAt(_cvLook);
      _chaseSnap = true;
      return;
    }
    _playerShip.visible = chase && !playerRespawning;
    if (!chase) { _chaseSnap = true; return; }
    _playerShip.position.copy(camera.position);
    _playerShip.quaternion.copy(camera.quaternion).multiply(_cvFlip);
    _cvFwd.set(0, 0, -1).applyQuaternion(camera.quaternion);
    _cvUp.set(0, 1, 0).applyQuaternion(camera.quaternion);
    var back = 15 + Math.min(6, Math.max(0, curThrust) * 0.08);      // pulls back a little at speed
    _cvWant.copy(camera.position).addScaledVector(_cvFwd, -back).addScaledVector(_cvUp, 4.2);
    if (_chaseSnap || _chaseCam.position.distanceTo(_cvWant) > 60) {
      _chaseCam.position.copy(_cvWant); _chaseCam.up.copy(_cvUp); _chaseSnap = false;
    } else {
      _chaseCam.position.lerp(_cvWant, 1 - Math.exp(-9 * dt));
      _chaseCam.up.lerp(_cvUp, 1 - Math.exp(-5 * dt)).normalize();
    }
    if (_planet) {
      var _cg = _planet.map.heightAt(_chaseCam.position.x, _chaseCam.position.z) + 1.5;
      if (_chaseCam.position.y < _cg) _chaseCam.position.y = _cg;
    }
    _cvLook.copy(camera.position).addScaledVector(_cvFwd, 40).addScaledVector(_cvUp, 2.2);
    _chaseCam.lookAt(_cvLook);
  }

  // ── Ace Combat-style combat layer ──────────────────────────────────────────
  // Every build carries standard missiles (STDM) on two pylons, on top of its
  // own weapons: lock a target (E cycles), fire with F / right mouse / MSL.
  // Enemies fire homing missiles too -- break hard (Space = high-G turn) to
  // shake them. Callouts (HIT / DESTROYED / MISSED) and radio chatter on top.
  var STDM = {
    ammo: 32, reload: 3.2, lockRange: 520, lockCone: 0.80, lockTime: 0.7,
    // Missiles fly at believable speeds: a little quicker than the fastest ships
    spd0: 40, spdMax: 95, accel: 60, turn: 2.2, life: 7, loseAngle: 1.35,
    // Enemy missiles: 88 m/s top, turn 1.7 rad/s, lose you past ~86 deg off their nose
    eSpd0: 35, eSpdMax: 88, eAccel: 48, eTurn: 1.7, eLife: 10, eLose: 1.5, eRange: 320,
    // Breaking a lock: once it's inside eWindow m, every rad/s you turn above eBreak
    // strains the seeker (x1.6 in a high-G turn, x1.2 boosting); past eStrain it loses you.
    // Flying straight, gentle turns or breaking early get you hit: it takes a late, hard break.
    // Off its nose it keeps trying to come back round for eLoseT s before it gives up.
    eWindow: 90, eBreak: 1.6, eStrain: 0.6, eLoseT: 1.2,
    // Like a real SAM: the motor burns eBurn s, then it coasts, bleeding speed and
    // turning worse as it slows, and gives up below eDead m/s. Outlast it or out-turn it.
    eBurn: 5.5, eDrag: 0.45, eDead: 34,
  };
  var _acx = (function() {
    var st = { ammo: STDM.ammo, pylon: [0, 0], side: 0, target: null, lockT: 0, locked: false,
               msls: [], eMsls: [], alert: false, alertBeep: 0, lastState: '', wasResp: false, lowHpSaid: false };
    var callEl = document.getElementById('ac-callout'), radioEl = document.getElementById('ac-radio');
    var callT = 0, radioQ = [], radioT = 0;
    var tv = new THREE.Vector3(), tv2 = new THREE.Vector3(), fwd = new THREE.Vector3(), rt = new THREE.Vector3();
    var axis = new THREE.Vector3(), q = new THREE.Quaternion();

    function callout(txt, cls) {
      callEl.textContent = txt; callEl.className = 'show ' + (cls || ''); callT = txt === 'MISSED' ? 0.9 : 1.1;
    }
    var radioCur = null, radioHist = [];
    function radio(who, line, prio, cls) {
      if (!prio && radioQ.filter(function(m) { return m.live; }).length > 2) return;
      var m = { who: who, line: line, tx: cls || null, live: true };     // live: a combat call, not story (kept out of the story cap)
      // an enemy speaking mid-fight cuts straight in; the story line it interrupted plays again after
      if (prio && cls === 'enemy' && radioCur && !radioCur.live) { radioQ.unshift(radioCur); radioCur = null; radioQ.unshift(m); nextRadio(); return; }
      if (prio) radioQ.unshift(m); else radioQ.push(m);
      if (radioT <= 0) nextRadio();
    }
    // Story transmissions: a run of lines that always plays out in order
    // (combat calls can still cut in ahead of them). done() fires after the last.
    function transmit(lines, done) {
      lines.forEach(function(l, i) {
        radioQ.push({ who: l.who, line: l.line, tx: l.cls || 'log', done: i === lines.length - 1 ? done : null });
      });
      if (radioT <= 0) nextRadio();
    }
    function nextRadio() {
      if (radioCur && radioCur.done) { var d = radioCur.done; radioCur.done = null; try { d(); } catch (e) {} }
      var m = radioCur = radioQ.shift();
      if (!m) { radioEl.className = ''; return; }
      radioHist.push(m.who + ': ' + m.line); if (radioHist.length > 60) radioHist.shift();
      radioEl.innerHTML = '<b></b><span></span>';
      radioEl.firstChild.textContent = m.who; radioEl.lastChild.textContent = m.line;
      radioEl.className = 'show' + (m.tx ? ' tx-' + m.tx : ''); radioT = 2.6 + m.line.length * (m.tx ? 0.045 : 0.03);
      if (/^INTERCEPT/.test(m.who)) _voice.say(m.line, m.who, /VOICE|AEGIS|SYSTEM|RELAY|DEFENCE/.test(m.who) ? 'machine' : gameMode === 'explore' && _explore.camp() ? _explore.voiceStyle() : 'human');
    }
    function pick(a) { return a[Math.floor(Math.random() * a.length)]; }

    // Missiles carried: a missile hardpoint holds SWARM_AMMO (12 salvos of 3)
    var SWARM_AMMO = 36;
    var MSL_WARN_R = 1500;           // a tracking missile inside this sets off the warning
    function capacity() { return _swarmMount() ? SWARM_AMMO : STDM.ammo; }

    function reset(keepStory) {
      if (!keepStory) _voice.stop();
      var story = keepStory ? (radioCur && radioCur.tx && !radioCur.live ? [radioCur] : []).concat(radioQ.filter(function(m) { return m.tx && !m.live; })) : [];
      st.msls.concat(st.eMsls).forEach(function(m) { scene.remove(m.mesh); });
      st.msls = []; st.eMsls = []; st.ammo = capacity(); st.pylon = [0, 0];
      st.target = null; st.lockT = 0; st.locked = false; st.alert = false; st.lowHpSaid = false;
      radioQ = story; radioT = 0; radioCur = null; radioEl.className = ''; callEl.className = ''; callT = 0;
    }

    function inFront(e) {
      tv.subVectors(e.position, camera.position);
      var d = tv.length(); if (d < 0.01) return { d: d, dot: 1 };
      return { d: d, dot: tv.divideScalar(d).dot(fwd) };
    }
    function autoTarget() {
      var best = null, bestScore = 1e9;
      for (var i = 0; i < enemies.length; i++) {
        var f = inFront(enemies[i]);
        var score = f.d * (2.2 - f.dot);                     // near the nose first, then close
        if (score < bestScore) { bestScore = score; best = enemies[i]; }
      }
      return best;
    }
    function cycleTarget() {
      if (gameState !== 'playing' || !enemies.length) return;
      fwd.set(0, 0, -1).applyQuaternion(camera.quaternion);
      var list = enemies.slice().sort(function(a, b) {
        var fa = inFront(a), fb = inFront(b);
        return fa.d * (2.2 - fa.dot) - fb.d * (2.2 - fb.dot);
      });
      var i = list.indexOf(st.target);
      st.target = list[(i + 1) % list.length]; st.lockT = 0; st.locked = false;
    }

    function fire() {
      if (gameState !== 'playing' || playerRespawning) return;
      _breakCloak();
      if (st.ammo <= 0) { callout('NO MISSILES', 'miss'); return; }
      var p = st.pylon[st.side] <= 0 ? st.side : (st.pylon[1 - st.side] <= 0 ? 1 - st.side : -1);
      if (p < 0) return;                                     // both pylons reloading
      // A missile hardpoint swaps the standard missile for its salvo, on the same
      // two rails: two salvos ready, then each rail reloads
      var sw = _swarmMount(), salvo = sw ? Math.min(sw.w.count || 3, st.ammo) : 1;
      st.pylon[p] = STDM.reload; st.side = 1 - p; st.ammo -= salvo;
      fwd.set(0, 0, -1).applyQuaternion(camera.quaternion);
      rt.set(1, 0, 0).applyQuaternion(camera.quaternion);
      var up = tv.set(0, 1, 0).applyQuaternion(camera.quaternion).clone();
      for (var k = 0; k < salvo; k++) {
        var spread = salvo > 1 ? (k / (salvo - 1) - 0.5) : 0;
        var mesh = createMissileMesh(sw ? sw.w.col : 0xdde6ee); mesh.scale.setScalar(sw ? 1.5 : 1.8);
        mesh.position.copy(camera.position).addScaledVector(rt, (p ? 1.6 : -1.6) + spread * 1.2).addScaledVector(up, -0.9);
        var dir = fwd.clone().applyAxisAngle(up, -spread * 0.16).normalize();
        mesh.quaternion.setFromUnitVectors(_yUp, dir);
        scene.add(mesh);
        st.msls.push({ mesh: mesh, dir: dir, spd: STDM.spd0 + Math.max(0, curThrust), life: STDM.life,
                       target: st.locked ? st.target : null, smoke: 0, swarm: sw ? sw.w.dmg / 100 : 0 });
      }
      _sfxMissile();
      if (Math.random() < 0.25) radio('YOU', pick(['Fox two!', 'Fox two, fox two!', 'Missile away!']));
    }

    // Shared player-damage path (mirrors enemy bullet hits)
    function hurtPlayer(dmg) {
      hp -= _takeDmg(dmg);
      if (gameMode === 'training') _trainingOnHit(dmg);
      if (_chActive && _chMods.instantDeath) hp = 0;
      _sfxHit(); showDamage();
      explode(camera.position.clone().addScaledVector(fwd, 4), 0xff7a2a, 26);
      if (hp > 0) return false;
      hp = 0; refreshHUD();
      if (gameMode === 'team') startPlayerRespawn();
      else if (gameMode === 'training') _failTrainingLesson();
      else if (gameMode === 'challenge') _failChallenge('SHIP DESTROYED');
      else triggerGameOver();
      return true;
    }

    function steer(m, toward, maxTurn, dt) {
      tv2.subVectors(toward, m.mesh.position).normalize();
      var ang = m.dir.angleTo(tv2);
      if (ang > 1e-4) {
        var step = Math.min(ang, maxTurn * dt);
        axis.crossVectors(m.dir, tv2).normalize();
        if (axis.lengthSq() > 0.5) m.dir.applyQuaternion(q.setFromAxisAngle(axis, step)).normalize();
      }
      return ang;
    }
    function smoke(m, dt) {
      m.smoke -= dt;
      if (m.smoke > 0) return;
      m.smoke = hasTouchScreen ? 0.06 : 0.03;
      var pm = _getPoolMesh(0x8f99a3, 0.22 + Math.random() * 0.12);
      pm.position.copy(m.mesh.position).addScaledVector(m.dir, -1.4);
      scene.add(pm);
      _particle(pm, (Math.random() - 0.5) * 1.5, (Math.random() - 0.5) * 1.5 + 0.6, (Math.random() - 0.5) * 1.5, 0.9, 0.9, true);
    }

    // An enemy considers a missile shot (called from the enemy AI loop)
    function enemyConsider(e, ud, dist, targetPos, dt) {
      if (ud.isBoss || playerRespawning || targetPos !== camera.position) return;
      if (ud.mslCd === undefined) ud.mslCd = 9 + Math.random() * 8;
      ud.mslCd -= dt;
      if (ud.mslCd > 0 || dist > STDM.eRange || dist < 40) return;
      ud.mslCd = (_campFight() ? 17 : 14) + Math.random() * 8;
      var dir = new THREE.Vector3().subVectors(camera.position, e.position).normalize();
      var mesh = createMissileMesh(0xff5a3a); mesh.scale.setScalar(1.8);
      mesh.position.copy(e.position).addScaledVector(dir, 4);
      mesh.quaternion.setFromUnitVectors(_yUp, dir);
      scene.add(mesh);
      st.eMsls.push({ mesh: mesh, dir: dir, spd: STDM.eSpd0, life: STDM.eLife, tracking: true, smoke: 0, src: e,
                      dmg: Math.round((ud.fireDmg || 15) * 2.2) });
      if (st.eMsls.length === 1) radio('OVERWATCH', pick(['Missile, missile! Break!', 'Missile launch — break hard!', 'They fired on you, evade!']), true);
    }

    function tick(dt) {
      var playing = gameState === 'playing';
      if (gameState !== st.lastState) {
        if (playing && st.lastState !== 'paused') {
          reset(gameMode === 'explore');                 // the journey's story carries on across docking and jumps
          if (gameMode !== 'explore') radio('OVERWATCH', gameMode === 'team' ? 'All wings, engage. Weapons free.' : pick(['Bogeys inbound. Weapons free.', 'Contacts on radar. Cleared to engage.', 'This is Overwatch. Hunt them down.']));
        } else if (!playing && gameState !== 'paused') reset(gameMode === 'explore');
        st.lastState = gameState;
      }
      if (callT > 0 && (callT -= dt) <= 0) callEl.className = '';
      if (radioT > 0 && (radioT -= dt) <= 0) nextRadio();
      else if (radioT <= 0 && radioQ.length && gameState === 'playing') nextRadio();
      if (!playing) return;
      if (st.wasResp && !playerRespawning) { st.ammo = capacity(); st.pylon = [0, 0]; }
      st.wasResp = playerRespawning;
      if (!st.lowHpSaid && maxHp && hp / maxHp < 0.3) { st.lowHpSaid = true; radio('OVERWATCH', "You're trailing smoke — get clear!", true); }
      if (maxHp && hp / maxHp > 0.6) st.lowHpSaid = false;

      fwd.set(0, 0, -1).applyQuaternion(camera.quaternion);
      for (var p = 0; p < 2; p++) if (st.pylon[p] > 0) st.pylon[p] = Math.max(0, st.pylon[p] - dt);

      // Target + seeker lock
      if (st.target && (!st.target.parent || enemies.indexOf(st.target) < 0)) { st.target = null; st.locked = false; st.lockT = 0; }
      if (!st.target) st.target = autoTarget();
      if (st.target && !playerRespawning) {
        var f = inFront(st.target);
        if (f.dot > STDM.lockCone && f.d < STDM.lockRange) {
          st.lockT += dt;
          if (!st.locked && st.lockT >= STDM.lockTime) { st.locked = true; _sfxLockOn(); _buzz(15); }
        } else { st.lockT = 0; st.locked = false; }
      } else { st.lockT = 0; st.locked = false; }

      // Player missiles
      for (var i = st.msls.length - 1; i >= 0; i--) {
        var m = st.msls[i];
        m.life -= dt; m.spd = Math.min(STDM.spdMax, m.spd + STDM.accel * dt);
        var tg = m.target && m.target.parent && enemies.indexOf(m.target) >= 0 ? m.target : null;
        if (m.target && !tg) m.target = null;                         // target died elsewhere: fly on
        if (tg) {
          var off = steer(m, tg.position, STDM.turn, dt);
          if (off > STDM.loseAngle && m.mesh.position.distanceTo(tg.position) > 8) { m.target = null; m.missed = true; }
        }
        m.mesh.position.addScaledVector(m.dir, m.spd * dt);
        m.mesh.quaternion.setFromUnitVectors(_yUp, m.dir);
        smoke(m, dt);
        if (_solidAt(m.mesh.position)) {
          explode(m.mesh.position, 0xffa040, 30);
          if (m.wasGuided) callout('MISSED', 'miss');
          scene.remove(m.mesh); st.msls.splice(i, 1); continue;
        }
        var hit = null;
        for (var j = 0; j < enemies.length; j++) {
          if (enemies[j].userData.hitBoxes ? _bossHit(enemies[j], m.mesh.position, 3) : m.mesh.position.distanceTo(enemies[j].position) < 5) { hit = enemies[j]; break; }
        }
        if (hit) {
          var ud = hit.userData;
          // A hit takes a share of the target's hull: 35% (three to kill) for a
          // standard missile, 40% x part level for each Swarm missile; bosses far less
          var frac = m.swarm ? 0.40 * m.swarm : 0.35, bossFrac = m.swarm ? 0.010 * m.swarm : 0.015;
          // (the hull share already scales with the target, so the level damage bonus
          // doesn't apply on top: it made one missile a kill from level ~10 up)
          var dmg = ud.isBoss ? (ud.maxHp || BOSS_HP) * bossFrac * _dmgScale() : Math.max(40, (ud.maxHp || 100) * frac) * (_abActive('overdrive') ? 1.35 : 1);
          ud.hp -= dmg;
          flashShield(hit);
          explode(m.mesh.position, 0xffa040, 40);
          scene.remove(m.mesh); st.msls.splice(i, 1);
          if (ud.hp <= 0) { var k = enemies.indexOf(hit); if (k >= 0) killEnemy(k); }
          else callout('HIT', 'hit');
          continue;
        }
        if (m.life <= 0) {
          if (m.missed || m.wasGuided) callout('MISSED', 'miss');
          scene.remove(m.mesh); st.msls.splice(i, 1); continue;
        }
        if (tg) m.wasGuided = true;
      }

      // Enemy missiles
      var threat = false;
      var nearD = Infinity;
      for (var i2 = st.eMsls.length - 1; i2 >= 0; i2--) {
        var em = st.eMsls[i2];
        em.life -= dt; em.t = (em.t || 0) + dt;
        if (em.t < STDM.eBurn) em.spd = Math.min(STDM.eSpdMax, em.spd + STDM.eAccel * dt);
        else {
          em.spd *= Math.exp(-STDM.eDrag * dt);                 // motor out: coasting
          if (em.tracking && em.spd < STDM.eDead) {
            em.tracking = false;
            if (Math.random() < 0.6) radio('OVERWATCH', pick(['Missile burned out. You outran it.', "It's out of fuel — falling away.", 'Motor burnout. You\'re clear.']));
          }
        }
        var _emF = _stasisF();
        if (em.tracking && !playerRespawning) {
          // A hard break turn inside the window strains the seeker
          tv.subVectors(camera.position, em.mesh.position);
          var losD = tv.length(); tv.divideScalar(losD || 1);
          var turnR = Math.sqrt(flight.ang.x * flight.ang.x + flight.ang.y * flight.ang.y);
          // A turn you were already holding when it closed in barely counts: ease off, then break
          if (losD < STDM.eWindow) {
            if (em.held === undefined) em.held = turnR > STDM.eBreak * 0.8;
            else if (turnR < STDM.eBreak * 0.6) em.held = false;
          }
          var over = losD < STDM.eWindow ? (turnR - STDM.eBreak) * (flight.highG ? 1.6 : 1) * (flight.boosting ? 1.2 : 1) * (em.held ? 0.3 : 1) : -0.6;
          em.strain = Math.max(0, (em.strain || 0) + (over > 0 ? over : -0.6) * dt);
          var a = steer(em, camera.position, STDM.eTurn * Math.max(0.35, Math.min(1, em.spd / STDM.eSpdMax)), dt);   // slower = wider turns
          // Lost: off its nose, out-turned, or overshot you up close
          em.offT = a > STDM.eLose ? (em.offT || 0) + dt : 0;
          if (em.offT > STDM.eLoseT || em.strain > STDM.eStrain || (losD < 22 && em.dir.dot(tv) < 0.8)) {
            em.tracking = false;
            if (Math.random() < 0.5) radio('OVERWATCH', pick(['Missile evaded!', 'It lost you. Nice break.', "You shook it!"]));
          }
        }
        em.mesh.position.addScaledVector(em.dir, em.spd * dt * _emF);
        em.mesh.quaternion.setFromUnitVectors(_yUp, em.dir);
        smoke(em, dt);
        if (_solidAt(em.mesh.position)) {
          explode(em.mesh.position, 0xff7a3a, 30);
          if (em.tracking) radio('OVERWATCH', pick(['Missile hit the deck. Nice terrain masking!', 'It went into the ground!']));
          scene.remove(em.mesh); st.eMsls.splice(i2, 1); continue;
        }
        var ed = em.mesh.position.distanceTo(camera.position);
        // range + closing speed for the missile warning display
        if (em.d != null && dt > 0) { var cs = (em.d - ed) / dt; em.close = em.close == null ? cs : em.close * 0.8 + cs * 0.2; }
        em.d = ed;
        if (em.tracking && ed < MSL_WARN_R) { threat = true; if (ed < nearD) nearD = ed; }
        if (!playerRespawning && ed < 3.2) {
          scene.remove(em.mesh); st.eMsls.splice(i2, 1);
          _killCam.hit(em.src, 'missile');
          if (hurtPlayer(em.dmg)) return;
          continue;
        }
        if (em.life <= 0) { scene.remove(em.mesh); st.eMsls.splice(i2, 1); }
      }
      st.alert = threat; st.nearD = nearD;
      if (threat && (st.alertBeep -= dt) <= 0) {
        st.alertBeep = 0.07 + Math.min(1, nearD / MSL_WARN_R) * 0.55;   // beeps quicken as it closes
        try {
          var ac = _getAC(), o = ac.createOscillator(), g = ac.createGain();
          o.type = 'square'; o.frequency.value = 1250; g.gain.value = 0.05;
          o.connect(g); g.connect(_masterGain); o.start(); o.stop(ac.currentTime + 0.09);
        } catch (e) {}
      }
    }

    function onKill(e, wasBoss) {
      if (wasBoss) radio('OVERWATCH', 'The flagship is going down! Outstanding!', true);
      else if (Math.random() < 0.45) radio(pick(['WINGMAN', 'OVERWATCH']), pick(['Splash one!', 'Good kill, good kill!', 'Target destroyed.', "That's one less bandit.", 'Nice shooting!']));
    }

    return { tick: tick, fire: fire, cycleTarget: cycleTarget, callout: callout, radio: radio, transmit: transmit, onKill: onKill,
             restock: function() { st.ammo = capacity(); },
             radioState: function() { return { cur: radioCur ? radioCur.who + ': ' + radioCur.line : null, tx: radioCur ? radioCur.tx || null : null, q: radioQ.map(function(m) { return m.who + ': ' + m.line; }), hist: radioHist.slice() }; },
             radioSkip: function() { for (var n = 0; n < 200 && (radioCur || radioQ.length); n++) nextRadio(); radioT = 0; },
             enemyConsider: enemyConsider, hurt: hurtPlayer, reset: reset, state: st };
  }());

  // ── Exploration mode ───────────────────────────────────────────────────────
  // A persistent star cluster per pilot. Each system has a security level, a
  // station (in safer space), jump gates to its neighbours, an asteroid field
  // and hidden signatures. Scan (R) to find signatures; repeated scans from
  // closer in pin them down. Resolved sites: derelict wrecks (salvage), data
  // relays (hack by holding position) and pirate dens (fight, then loot).
  // Warp (X) to anything on the nav list (N cycles), G docks / jumps. Cargo
  // sells for chips at stations; dying loses the cargo, never the chips.
  var _explore = (function() {
    var SYS_R = 2600, SAVE_V = 1, SHARED_SEED = 0x3169A1E5;
    var UP = {
      scanner: { name: 'SCANNER ARRAY', cost: [0, 2500, 7000], range: [1800, 2600, 3600], power: [0.3, 0.42, 0.58],
                 desc: function(l) { return 'Range ' + (this.range[l] / 1000).toFixed(1) + ' km · ' + Math.round(this.power[l] * 100) + '% per scan'; } },
      warp:    { name: 'WARP DRIVE', cost: [0, 2000, 6000], speed: [900, 1400, 2000], spool: [1.6, 1.2, 0.8],
                 desc: function(l) { return (this.speed[l] / 1000).toFixed(1) + ' km/s · ' + this.spool[l] + ' s spool'; } },
      cargo:   { name: 'CARGO HOLD', cost: [0, 3000, 8000], cap: [6, 10, 16],
                 desc: function(l) { return this.cap[l] + ' slots'; } }
    };
    var STAR_COLS = [0xfff2d8, 0xffc89a, 0xc8dcff, 0xff9f7f, 0xfff8f0];
    var PLANET_COLS = [0x3a6ea5, 0xa5643a, 0x5f8f4a, 0x8a5fa8, 0x9aa5ad, 0xb08a4a];
    var SYL_A = ['Ka', 'Ve', 'Or', 'Tal', 'Myr', 'Zen', 'Ash', 'Bel', 'Cor', 'Dra', 'Eth', 'Hal', 'Ix', 'Ny', 'Ser', 'Ul', 'Var', 'Tor'];
    var SYL_B = ['ris', 'dun', 'eth', 'ora', 'ux', 'an', 'ell', 'is', 'ok', 'ara', 'ium', 'os', 'yn', 'ae'];
    var STN_NAMES = ['Waystation', 'Exchange', 'Outpost', 'Anchorage', 'Relay Hub'];
    var SALVAGE = ['Salvaged armour plate', 'Burnt-out reactor coil', 'Navigation core', 'Sensor cluster', 'Hull alloy scrap', 'Thruster nozzle'];

    var cl = null, save = null, st = null;           // cluster, persisted progress, live state
    var sysObjs = [], backdrop = [], rocks = [];
    var dom = null, markPool = [];
    var savedView = null;
    var tv = new THREE.Vector3(), tv2 = new THREE.Vector3(), tq = new THREE.Quaternion(), tm = new THREE.Matrix4(), upV = new THREE.Vector3(0, 1, 0);

    function rng(a) {
      return function() {
        a |= 0; a = (a + 0x6D2B79F5) | 0;
        var t = Math.imul(a ^ (a >>> 15), 1 | a);
        t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
        return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
      };
    }
    function hashStr(s) { var h = 2166136261; s = String(s); for (var i = 0; i < s.length; i++) h = Math.imul(h ^ s.charCodeAt(i), 16777619); return h >>> 0; }
    function pickR(r, arr) { return arr[Math.floor(r() * arr.length)]; }
    function secClass(s) { return s >= 0.65 ? 'PATROLLED' : s >= 0.35 ? 'FRONTIER' : 'DEEP SPACE'; }
    function secCol(s) { return s >= 0.65 ? '#5dff9c' : s >= 0.35 ? '#ffd65a' : '#ff5a5a'; }
    function fmtDist(d) { return d >= 1000 ? (d / 1000).toFixed(1) + ' km' : Math.round(d) + ' m'; }
    function E(id) { return document.getElementById(id); }

    // ── Cluster: 8 named systems on a map, linked by gates ──────────────────
    function genCluster(seed) {
      var r = rng(seed), N = 8, sys = [], names = {};
      while (sys.length < N) {
        var x = 10 + r() * 80, y = 12 + r() * 76, ok = true;
        for (var i = 0; i < sys.length; i++) if (Math.hypot(sys[i].x - x, sys[i].y - y) < 20) ok = false;
        if (!ok) continue;
        var nm; do { nm = pickR(r, SYL_A) + pickR(r, SYL_B); } while (names[nm]);
        names[nm] = 1;
        sys.push({ id: sys.length, name: nm.toUpperCase(), x: x, y: y, links: [], seed: (r() * 4294967296) >>> 0,
                   star: pickR(r, STAR_COLS), planet: pickR(r, PLANET_COLS) });
      }
      // Minimum spanning tree, then two extra short links for loops
      var inT = [0], edges = [];
      while (inT.length < N) {
        var best = null;
        inT.forEach(function(a) { sys.forEach(function(b) {
          if (inT.indexOf(b.id) >= 0) return;
          var d = Math.hypot(sys[a].x - b.x, sys[a].y - b.y);
          if (!best || d < best.d) best = { a: a, b: b.id, d: d };
        }); });
        inT.push(best.b); edges.push([best.a, best.b]);
      }
      var extra = [];
      for (var a = 0; a < N; a++) for (var b = a + 1; b < N; b++) {
        if (edges.some(function(e) { return (e[0] === a && e[1] === b) || (e[0] === b && e[1] === a); })) continue;
        extra.push([a, b, Math.hypot(sys[a].x - sys[b].x, sys[a].y - sys[b].y)]);
      }
      extra.sort(function(p, q) { return p[2] - q[2]; });
      edges = edges.concat(extra.slice(0, 2).map(function(e) { return [e[0], e[1]]; }));
      edges.forEach(function(e) { sys[e[0]].links.push(e[1]); sys[e[1]].links.push(e[0]); });
      // Security falls off with jumps from the home system
      var hops = [0], q = [0], seen = { 0: 1 };
      while (q.length) { var c = q.shift(); sys[c].links.forEach(function(n) { if (!seen[n]) { seen[n] = 1; hops[n] = hops[c] + 1; q.push(n); } }); }
      sys.forEach(function(s, i) {
        s.sec = i === 0 ? 1 : Math.max(0, Math.min(0.95, 1 - hops[i] * 0.27 + (r() - 0.5) * 0.12));
        s.sec = Math.round(s.sec * 10) / 10;
        s.station = i === 0 || s.sec >= 0.35;
        s.stationName = s.name.charAt(0) + s.name.slice(1).toLowerCase() + ' ' + pickR(r, STN_NAMES);
      });
      return { sys: sys, edges: edges };
    }

    // ── Persistence ─────────────────────────────────────────────────────────
    function saveKey() { return 'stellar_explore_v' + SAVE_V + (_currentUser ? '_' + _currentUser : ''); }
    function loadSave() {
      var d = null;
      try { d = JSON.parse(localStorage.getItem(saveKey()) || 'null'); } catch (e) {}
      if (!d || typeof d !== 'object') d = {};
      // Everyone shares one cluster now (so pilots meet). Saves from the old
      // per-pilot clusters keep cargo, chips and upgrades and start at its home station.
      var seed = SHARED_SEED;
      if (d.seed !== undefined && (d.seed >>> 0) !== SHARED_SEED) { d.sys = 0; d.home = 0; d.visited = [0]; }
      function lvl(u, k) { var v = u && typeof u[k] === 'number' ? Math.floor(u[k]) : 0; return Math.max(0, Math.min(2, v)); }
      return {
        seed: seed, sys: d.sys | 0, home: d.home | 0,
        up: { scanner: lvl(d.up, 'scanner'), warp: lvl(d.up, 'warp'), cargo: lvl(d.up, 'cargo') },
        cargo: Array.isArray(d.cargo) ? d.cargo.filter(function(c) { return c && typeof c.v === 'number'; }).slice(0, 16) : [],
        visited: Array.isArray(d.visited) ? d.visited : [0],
        earned: d.earned | 0, sites: d.sites | 0,
        relics: Array.isArray(d.relics) ? d.relics.filter(function(x) { return typeof x === 'string'; }).slice(0, 24) : [],
        shards: Array.isArray(d.shards) ? d.shards.filter(function(x) { return typeof x === 'string'; }).slice(0, 80) : [],
        archive: !!d.archive
      };
    }
    function persist() {
      if (CAMP) { persistJ(); return; }
      save.t = Date.now();
      try { localStorage.setItem(saveKey(), JSON.stringify(save)); } catch (e) {}
      _cloud.push('explore');
    }
    function cap() { return UP.cargo.cap[save.up.cargo]; }
    function cargoValue() { return save.cargo.reduce(function(s, c) { return s + c.v; }, 0); }

    // ── Meshes ──────────────────────────────────────────────────────────────
    function add(o) { scene.add(o); sysObjs.push(o); return o; }
    // Colours scaled down: sunlit plating otherwise blooms to white
    function metal(c, r, m) { return new THREE.MeshStandardMaterial({ color: new THREE.Color(c).multiplyScalar(0.5), roughness: r === undefined ? 0.6 : r, metalness: m === undefined ? 0.45 : m }); }
    function glow(c) { return new THREE.MeshBasicMaterial({ color: c }); }

    function buildStation(pos) {
      var g = new THREE.Group(), hull = metal(0x7d8590), dark = metal(0x3a3f46, 0.6), lamp = glow(0xffc46a);
      var hub = new THREE.Mesh(new THREE.CylinderGeometry(10, 12, 70, 16), hull); g.add(hub);
      var cap1 = new THREE.Mesh(new THREE.SphereGeometry(12, 16, 10, 0, Math.PI * 2, 0, Math.PI / 2), dark); cap1.position.y = 35; g.add(cap1);
      var ring = new THREE.Group(); g.add(ring);
      var torus = new THREE.Mesh(new THREE.TorusGeometry(48, 6, 10, 56), hull); torus.rotation.x = Math.PI / 2; ring.add(torus);
      for (var i = 0; i < 4; i++) {
        var sp = new THREE.Mesh(new THREE.BoxGeometry(44, 3, 3), dark); sp.rotation.y = i * Math.PI / 4 * 2; sp.position.y = 0;
        sp.position.x = Math.cos(i * Math.PI / 2) * 24; sp.position.z = -Math.sin(i * Math.PI / 2) * 24;
        sp.rotation.y = i * Math.PI / 2; ring.add(sp);
      }
      for (i = 0; i < 12; i++) {
        var l = new THREE.Mesh(new THREE.SphereGeometry(1.2, 6, 4), lamp);
        l.position.set(Math.cos(i / 12 * Math.PI * 2) * 48, 6.5, Math.sin(i / 12 * Math.PI * 2) * 48); ring.add(l);
      }
      var arm = new THREE.Mesh(new THREE.BoxGeometry(8, 8, 40), dark); arm.position.set(0, -22, 28); g.add(arm);
      var mouth = new THREE.Mesh(new THREE.TorusGeometry(6, 1, 8, 20), glow(0x5dff9c)); mouth.position.set(0, -22, 48); g.add(mouth);
      var dish = new THREE.Mesh(new THREE.CylinderGeometry(9, 2, 4, 16), hull); dish.position.y = 52; dish.rotation.x = 0.4; g.add(dish);
      var mast = new THREE.Mesh(new THREE.CylinderGeometry(0.8, 0.8, 18, 6), dark); mast.position.y = 44; g.add(mast);
      g.position.copy(pos);
      g.userData.spin = ring;
      return add(g);
    }
    // Out past the law the hub is a smugglers' den: a hollowed rock with a lit dock
    function buildDen(pos) {
      var g = new THREE.Group(), rock = new THREE.Mesh(rockGeo(46, 777), new THREE.MeshStandardMaterial({ color: 0x2e2924, roughness: 1, flatShading: true }));
      g.add(rock);
      var dark = metal(0x3a3f46, 0.6), lamp = glow(0xffb347), green = glow(0x5dff9c);
      var arm = new THREE.Mesh(new THREE.BoxGeometry(10, 8, 60), dark); arm.position.set(0, -10, 50); g.add(arm);
      var mouth = new THREE.Mesh(new THREE.TorusGeometry(7, 1, 8, 20), green); mouth.position.set(0, -10, 80); g.add(mouth);
      var spin = new THREE.Group(); g.add(spin);
      for (var i = 0; i < 10; i++) { var l = new THREE.Mesh(new THREE.SphereGeometry(1.3, 6, 4), lamp); var a = i / 10 * Math.PI * 2; l.position.set(Math.cos(a) * 50, Math.sin(a * 2) * 10, Math.sin(a) * 50); spin.add(l); }
      var mast = new THREE.Mesh(new THREE.CylinderGeometry(0.8, 0.8, 30, 6), dark); mast.position.y = 56; g.add(mast);
      g.position.copy(pos); g.userData.spin = spin;
      rocks.push({ x: pos.x, y: pos.y, z: pos.z, r: 44 });
      return add(g);
    }
    function buildGate(pos) {
      var g = new THREE.Group(), frame = metal(0x6a717a), core = glow(0x58d6ff);
      var outer = new THREE.Mesh(new THREE.TorusGeometry(28, 2.6, 10, 48), frame); g.add(outer);
      var inner = new THREE.Mesh(new THREE.TorusGeometry(23.5, 0.9, 8, 48), core); g.add(inner);
      var disc = new THREE.Mesh(new THREE.CircleGeometry(23, 40), new THREE.MeshBasicMaterial({
        color: 0x3aa8ff, transparent: true, opacity: 0.22, side: THREE.DoubleSide, depthWrite: false, blending: THREE.AdditiveBlending }));
      g.add(disc);
      for (var i = 0; i < 6; i++) {
        var a = i / 6 * Math.PI * 2, s = new THREE.Mesh(new THREE.BoxGeometry(4, 10, 6), frame);
        s.position.set(Math.cos(a) * 30, Math.sin(a) * 30, 0); s.rotation.z = a; g.add(s);
      }
      g.position.copy(pos); g.lookAt(0, pos.y, 0);
      g.userData.disc = disc;
      return add(g);
    }
    // Axis-aligned walls / decks / crates for the places you can fly into.
    // r is a bounding radius so the cheap sphere test skips far boxes.
    function solidBox(cx, cy, cz, hx, hy, hz) { rocks.push({ box: 1, x: cx, y: cy, z: cz, hx: hx, hy: hy, hz: hz, r: Math.sqrt(hx * hx + hy * hy + hz * hz) }); }
    // Push p (radius pr) out of box k along the shallowest axis; n gets the push normal
    function boxPush(k, p, pr, n) {
      var dx = p.x - k.x, dy = p.y - k.y, dz = p.z - k.z, ex = k.hx + pr, ey = k.hy + pr, ez = k.hz + pr;
      if (Math.abs(dx) >= ex || Math.abs(dy) >= ey || Math.abs(dz) >= ez) return false;
      var ox = ex - Math.abs(dx), oy = ey - Math.abs(dy), oz = ez - Math.abs(dz);
      if (ox <= oy && ox <= oz) { p.x += dx >= 0 ? ox : -ox; if (n) n.set(dx >= 0 ? 1 : -1, 0, 0); }
      else if (oy <= oz)        { p.y += dy >= 0 ? oy : -oy; if (n) n.set(0, dy >= 0 ? 1 : -1, 0); }
      else                      { p.z += dz >= 0 ? oz : -oz; if (n) n.set(0, 0, dz >= 0 ? 1 : -1); }
      return true;
    }
    function rockGeo(r, seed) {
      var geo = new THREE.IcosahedronGeometry(r, 1), p = geo.attributes.position, rr = rng(seed);
      var bumps = []; for (var b = 0; b < 6; b++) bumps.push([rr() - 0.5, rr() - 0.5, rr() - 0.5, 0.15 + rr() * 0.25]);
      for (var i = 0; i < p.count; i++) {
        tv.set(p.getX(i), p.getY(i), p.getZ(i)); var n = tv.clone().normalize(), s = 1;
        bumps.forEach(function(bp) { tv2.set(bp[0], bp[1], bp[2]).normalize(); s += bp[3] * Math.max(0, n.dot(tv2)) - bp[3] * 0.4; });
        tv.multiplyScalar(s); p.setXYZ(i, tv.x, tv.y * 0.85, tv.z);
      }
      geo.computeVertexNormals();
      return geo;
    }
    function buildBelt(r, center) {
      var n = hasTouchScreen ? 140 : 260, geo = rockGeo(1, 99), mat = new THREE.MeshStandardMaterial({ color: 0x2c2824, roughness: 1, metalness: 0.05, flatShading: true });
      var im = new THREE.InstancedMesh(geo, mat, n), sc = new THREE.Vector3(), q = new THREE.Quaternion(), e = new THREE.Euler();
      for (var i = 0; i < n; i++) {
        var a = r() * Math.PI * 2, d = Math.sqrt(r()) * 520, s = 3 + Math.pow(r(), 3) * 26;
        tv.set(center.x + Math.cos(a) * d, center.y + (r() - 0.5) * 160, center.z + Math.sin(a) * d * 0.6);
        q.setFromEuler(e.set(r() * 6, r() * 6, r() * 6)); sc.set(s, s * (0.7 + r() * 0.5), s);
        tm.compose(tv, q, sc); im.setMatrixAt(i, tm);
        rocks.push({ x: tv.x, y: tv.y, z: tv.z, r: s * 0.95 });
      }
      add(im);
    }
    function container(pos) {
      var c = new THREE.Mesh(new THREE.BoxGeometry(2.6, 2.6, 4), new THREE.MeshStandardMaterial({ color: 0x3a3226, emissive: 0xffa53a, emissiveIntensity: 0.55, roughness: 0.5, metalness: 0.6 }));
      c.position.copy(pos); c.rotation.set(Math.random() * 3, Math.random() * 3, 0);
      return add(c);
    }
    function buildSite(s, r) {
      var g = new THREE.Group(); g.position.copy(s.pos); g.visible = false; add(g); s.group = g; s.items = [];
      if (s.type === 'wreck') {
        var hull = metal(0x4a4f56, 0.6), burnt = metal(0x221e1b, 0.9, 0.3);
        for (var i = 0; i < 5; i++) {
          var m = new THREE.Mesh(new THREE.BoxGeometry(6 + r() * 16, 3 + r() * 6, 10 + r() * 26), r() < 0.5 ? hull : burnt);
          m.position.set((r() - 0.5) * 60, (r() - 0.5) * 30, (r() - 0.5) * 60); m.rotation.set(r() * 3, r() * 3, r() * 3); g.add(m);
        }
        var nC = 2 + Math.floor(r() * 3);
        for (i = 0; i < nC; i++) s.items.push({ pos: s.pos.clone().add(tv.set((r() - 0.5) * 70, (r() - 0.5) * 30, (r() - 0.5) * 70)) });
      } else if (s.type === 'relay') {
        var frame = metal(0x8a9099), mast = new THREE.Mesh(new THREE.CylinderGeometry(1.2, 2.2, 40, 8), frame); g.add(mast);
        var dish = new THREE.Mesh(new THREE.SphereGeometry(9, 16, 8, 0, Math.PI * 2, 0, Math.PI / 3), frame);
        dish.position.y = 16; dish.rotation.x = Math.PI * 0.75; g.add(dish);
        var panel = new THREE.Mesh(new THREE.BoxGeometry(26, 0.5, 8), metal(0x1d2a44, 0.3, 0.8)); panel.position.y = -8; g.add(panel);
        var blink = new THREE.Mesh(new THREE.SphereGeometry(1.6, 8, 6), glow(0xff4a4a)); blink.position.y = 21; g.add(blink);
        var zone = new THREE.Mesh(new THREE.TorusGeometry(45, 0.4, 4, 64), new THREE.MeshBasicMaterial({ color: 0x5dff9c, transparent: true, opacity: 0.35 }));
        zone.rotation.x = Math.PI / 2; g.add(zone);
        s.blink = blink; s.hack = 0;
      } else {
        var rock = new THREE.Mesh(rockGeo(38, s.seed), new THREE.MeshStandardMaterial({ color: 0x2e2924, roughness: 1, flatShading: true })); g.add(rock);
        var mod = metal(0x3d3a37, 0.5);
        for (i = 0; i < 4; i++) {
          var b = new THREE.Mesh(new THREE.BoxGeometry(14, 8, 10), mod), a = i / 4 * Math.PI * 2;
          b.position.set(Math.cos(a) * 36, 10 + (r() - 0.5) * 20, Math.sin(a) * 36); b.lookAt(0, b.position.y, 0); g.add(b);
          var lt = new THREE.Mesh(new THREE.SphereGeometry(1.4, 6, 4), glow(0xff3a2a)); lt.position.copy(b.position).multiplyScalar(1.12); g.add(lt);
        }
        rocks.push({ x: s.pos.x, y: s.pos.y, z: s.pos.z, r: 36 });
      }
    }

    // ── The lore cluster ────────────────────────────────────────────────────
    // Twelve real places from the campaign. Each system is a WORLD (its own
    // landmark, debris, Syndicate outposts and data shards), a HUB (a station or,
    // out past the law, a smugglers' den, with a dockmaster who trades rumours),
    // an ARTIFACT (one relic of the war, sealed in a vault) and a PUZZLE (the key
    // to that vault, solved from a clue in the lore).
    //   seq   fly through the beacons in the order the clue gives
    //   align shoot the ring locks until all three point up (shots turn neighbours too)
    //   tune  follow the resonance to a hidden source and hold still on it
    var LORE_SYS = [
      { name: 'THE CAPITAL', x: 12, y: 50, links: [1, 2], sec: 1.0, star: 0xfff2d8, planet: 0x3a6ea5, piece: 'docks',
        hub: 'Last Runway Control', den: false,
        rumor: "Mira Sol, flight control: \"Old habit. Before every launch Kai flew the approach lights backwards, from the outer marker home: RED, AMBER, WHITE, GREEN. Said it reminded him where home was.\"",
        puzzle: { type: 'seq', names: ['GREEN', 'WHITE', 'AMBER', 'RED'], cols: [0x5dff9c, 0xf2f6ff, 0xffb347, 0xff4a3a], order: [3, 2, 1, 0], clue: 'Kai flew the approach lights backwards: RED, AMBER, WHITE, GREEN.' },
        relic: { id: 'orders', name: "Teague's Sealed Orders", text: "Admiral Teague's handwriting, three lines: \"One pilot. One week. One warship.\" Under it, crossed out so hard it tore the paper: \"I'm sorry, Kai.\"" },
        shards: ["Capital traffic log, two years ago: 214 departures for Halvard Reach. 0 arrivals.",
                 "Hangar 9 maintenance note: 'Kai Arden's fighter. Do not scrap. Do not repaint. By order of the Admiral.'",
                 "Mira Sol, personal log: 'The runway lights still come on every night. Nobody turns them off. Nobody lands.'"] },
      { name: 'OSTRA', x: 26, y: 32, links: [0, 2, 3], sec: 0.8, star: 0xffc89a, planet: 0xa5643a, piece: 'colony',
        hub: 'Ostra Free Depot', den: false,
        rumor: "Depot quartermaster: \"The Syndicate left a broadcast tower spinning over the farms. It still hums. Somebody says if you follow the hum you find what Kai left here.\"",
        puzzle: { type: 'tune', clue: 'Something under the occupation tower is still humming. Follow the resonance.' },
        relic: { id: 'patch', name: "Kai's Squadron Patch", text: "Wing of the 9th, stitched by hand. Hela Brin kept it in a sealed tin after the evacuation: \"He told us to give it to whoever came looking. We always knew someone would.\"" },
        shards: ["Evacuation manifest: 4,112 colonists lifted off Ostra in nine days. Escort: one fighter, call sign ARDEN-2.",
                 "Syndicate notice, painted on a tower: OSTRA IS PROTECTED. Below it, in chalk: by who?",
                 "Civilian broadcast, this week: 'There's an Imperial fighter up there. Turn your lights on so it knows we're here.'"] },
      { name: "CALDER'S MOON", x: 25, y: 70, links: [0, 1, 7], sec: 0.8, star: 0xfff8f0, planet: 0x9aa5ad, piece: 'moon',
        hub: 'Calder Landing', den: false,
        rumor: "A colonist pours you coffee: \"The dome beacons spell the landing order: NORTH dome first, then the SOUTH dome, then EAST, then WEST. Kids learn it before they can read.\"",
        puzzle: { type: 'seq', names: ['NORTH', 'EAST', 'SOUTH', 'WEST'], cols: [0x8fd3ff, 0xffd65a, 0x5dff9c, 0xff8a6a], order: [0, 2, 1, 3], clue: 'Landing order: NORTH, SOUTH, EAST, WEST.' },
        relic: { id: 'mug', name: 'A Chipped Coffee Mug', text: "Painted on the side: FOR THE PILOT WHO DIDN'T ASK OUR NAMES. Inside, a folded note: \"We didn't ask yours either. Come back.\"" },
        shards: ["Calder colony charter: 'No flags. No guns. Coffee for anyone who lands.'",
                 "Marauder demand, unanswered: 'Surrender the moon's water or we take it.' Colony reply, sent eleven times: 'Come and get it.'",
                 "Dome 3 nursery log: 'Babies born this year: 9. Named Kai: 2.'"] },
      { name: 'ORSK GATE', x: 42, y: 40, links: [1, 4, 7], sec: 0.6, star: 0xc8dcff, planet: 0x8a5fa8, piece: 'gate',
        hub: "Orsk Tollhouse", den: false,
        rumor: "The toll clerk, nervously: \"The old gate's locks were Imperial. Three rings. Turn the inner or the outer one and the middle turns with it. Every lock has to point to the top before the vault opens.\"",
        puzzle: { type: 'align', clue: 'Shoot the ring locks until all three point up. Hitting the inner or outer ring drags the middle one too.' },
        relic: { id: 'ledger', name: 'The Gate Toll Ledger', text: "Every ship through Orsk for two years, and what it paid. One line repeats each month: '[REDACTED] — NO TOLL — DO NOT LOG.' Someone logged it anyway." },
        shards: ["Teague: 'Get through the gate tonight and you'll be on schedule.' Recorded the night you did.",
                 "Toll rate card: Corsairs 40. Marauders 60. Imperials: SHOOT.",
                 "Gate engineer's scratch note: 'They rebuilt the locks backwards. Turn ONE and the MIDDLE turns too.'"] },
      { name: 'TESSALY', x: 56, y: 24, links: [3, 5], sec: 0.5, star: 0xff9f7f, planet: 0xb08a4a, piece: 'batteries',
        hub: "Tessaly Gunners' Rest", den: false,
        rumor: "An old Imperial gunner: \"Those batteries have one blind arc, taught to every cadet: LOW, then LEFT, then HIGH, then RIGHT. Fly the arc and you're inside their reach without a scratch.\"",
        puzzle: { type: 'seq', names: ['LOW', 'HIGH', 'LEFT', 'RIGHT'], cols: [0x5dff9c, 0xff8a6a, 0xffd65a, 0x8fd3ff], order: [0, 2, 1, 3], clue: 'The blind arc: LOW, LEFT, HIGH, RIGHT.' },
        relic: { id: 'warmap', name: "Brannoc's War Map", text: "Six Imperial colonies circled in red. Six arrows from Halvard Reach. In the corner, a note in someone else's hand: 'Take what you like. The pilots are ours.'" },
        shards: ["Battery 4 targeting log: 'Imperial fighter. Lock lost. Lock lost. Lock lost.'",
                 "Brannoc to his captains: 'Pull back to Tessaly. Nobody knows these guns better than us.' (Wrong.)",
                 "Imperial cadet manual, page 61: 'Every gun has a blind arc. Learn it before the enemy does.'"] },
      { name: 'VESK STATION', x: 72, y: 14, links: [4, 6], sec: 0.3, star: 0xffc89a, planet: 0x5f8f4a, piece: 'cruiser',
        hub: "Vesk Smugglers' Den", den: true,
        rumor: "Smuggler, low voice: \"The cruiser's hangar is sealed by three old ring locks. Spin them all to the top and it opens. Mind the middle one, it turns with the others. The Syndicate never could.\"",
        puzzle: { type: 'align', clue: 'The hangar locks: all three to the top. The inner and outer rings drag the middle one.' },
        relic: { id: 'roster', name: "The 9th Squadron Roster", text: "A brass plaque pried off the cruiser's ready room. Twelve names. Eleven scratched through. The twelfth: K. ARDEN, with a star beside it, the way they marked the best pilot aboard." },
        shards: ["Cruiser IMS Resolute, last entry: 'Boarded at anchor. No warning. Our own codes.'",
                 "Syndicate refit order: 'Weld the Imperial crest over. Do not remove. Let them see it.'",
                 "Carrier launch board, the night it went dark: HUNTERS READY 14 / LAUNCHED 0."] },
      { name: 'LANTERN RIDGE', x: 74, y: 40, links: [5, 7, 8], sec: 0.4, star: 0xfff2d8, planet: 0x3a6ea5, piece: 'ridge',
        hub: 'Ridge Lamplighters', den: true,
        rumor: "A lamplighter: \"Miners lit these lanterns so you'd never lose the ridge in the dark. The old order is the colours of a sunrise: RED first, then GOLD, then WHITE, then BLUE.\"",
        puzzle: { type: 'seq', names: ['BLUE', 'RED', 'WHITE', 'GOLD'], cols: [0x8fd3ff, 0xff4a3a, 0xf2f6ff, 0xffc83a], order: [1, 3, 2, 0], clue: 'A sunrise: RED, GOLD, WHITE, BLUE.' },
        relic: { id: 'orders2', name: 'Hunter Flight Orders', text: "'LANTERN RIDGE. 0600. ENGAGE.' No reason given, no commander named. Only a signature line, printed by a machine: AUTH — A." },
        shards: ["Ridge survey: 'Gravity well along the spine drags heavy hulls down. Light ships only.'",
                 "Hunter pilot, last transmission: 'Why are we here? There's nothing here!'",
                 "Lamplighter's verse, scratched on a lantern: 'Keep one lit for the ones still out there.'"] },
      { name: 'THE LISTENING POST', x: 46, y: 62, links: [2, 3, 6, 9], sec: 0.5, star: 0xc8dcff, planet: 0x9aa5ad, piece: 'array',
        hub: 'Post Signals Annex', den: false,
        rumor: "Ilse Varn, signals: \"The array still hears everything. Somewhere in the static is the burst Kai sent. Fly until the resonance peaks and sit still. It'll find you.\"",
        puzzle: { type: 'tune', clue: 'Kai\'s burst is still out there in the static. Follow the resonance to its source.' },
        relic: { id: 'oneword', name: 'The Last Transmission', text: "Thirty seconds of static. Then Kai's voice, one clear word: 'Aegis.' The post logged it, flagged it, and was ordered to forget it." },
        shards: ["Post log: 'Imperial fleet detected entering Halvard. Report to: A.'",
                 "Ilse Varn, defector: 'I flew here. I didn't know what they were going to do.'",
                 "Signals officer Brack: 'Nobody was supposed to hear that recording.'"] },
      { name: 'HALVARD REACH', x: 62, y: 80, links: [7, 10], sec: 0.2, star: 0xff9f7f, planet: 0xa5643a, piece: 'graveyard',
        hub: 'Memorial Beacon', den: true,
        rumor: "The beacon keeper: \"Kai's wing flew a wedge to the end. Touch the wrecks the way they flew: the LEAD, then the LEFT wing, then the RIGHT, then the TAIL. Then you'll hear him.\"",
        puzzle: { type: 'seq', names: ['TAIL', 'LEFT', 'LEAD', 'RIGHT'], cols: [0xff8a6a, 0x8fd3ff, 0xffd65a, 0x5dff9c], order: [2, 1, 3, 0], clue: 'The wedge: LEAD, LEFT, RIGHT, TAIL.' },
        relic: { id: 'recorder', name: "Kai's Flight Recorder", text: "\"If you're hearing this, it got me. Its core is behind its forward hangar. It has to be done by hand. It can't defend against someone it can't predict. Be unpredictable. Love you, kid.\"" },
        shards: ["Wreck plate: LT. ODA VEY, 9TH SQN. Running lights still on.",
                 "Wreck plate: CPT. RIS MAREK. Last log: 'Formation holding. Something big on scope.'",
                 "Imperial fleet roll, Halvard: 200 pilots listed. 200 marked. One marked twice: PRIORITY."] },
      { name: 'ASHGATE', x: 88, y: 28, links: [6, 10], sec: 0.1, star: 0xff9f7f, planet: 0x8a5fa8, piece: 'relay',
        hub: 'Ashgate Wreck-Divers', den: true,
        rumor: "A wreck-diver: \"The dead relay still has its three alignment rings. Line them up and the core vault opens. Careful: the middle one is geared to the other two.\"",
        puzzle: { type: 'align', clue: 'Line up the relay\'s three rings, locks to the top. The inner and outer rings drag the middle one.' },
        relic: { id: 'countdown', name: 'The Stalled Countdown', text: "The Silence core you shot dark, still frozen on its last frame: 2d 04h 11m. Somewhere under the numbers, a log line: 'I was built to protect them.'" },
        shards: ["Ashgate spec: 'Carries one signal to every system in the Empire. Do not interrupt.'",
                 "Shadow Blade picket orders: 'Layer one holds. Layer two holds. Layer three does not exist.'",
                 "Relay maintenance tag: 'Last serviced by: no one. It services itself.'"] },
      { name: 'EMBER STATION', x: 82, y: 64, links: [8, 9, 11], sec: 0.1, star: 0xffc89a, planet: 0xb08a4a, piece: 'pipes',
        hub: 'Ember Salvage Camp', den: true,
        rumor: "A salvager: \"There's a pressure echo in the cut lines, three pipes wide. The Admiral's old project badge is down there somewhere. Find where it hums loudest.\"",
        puzzle: { type: 'tune', clue: 'A pressure echo in the severed fuel lines. Find where it hums loudest.' },
        relic: { id: 'badge', name: "Teague's Project Badge", text: "PROJECT [REDACTED] — DIRECTOR — J. TEAGUE. On the back, scratched with a key: 'I switched it on.'" },
        shards: ["Fuel line telemetry: LINE ONE severed. LINE TWO severed. LINE THREE severed. Target: launching at 51%.",
                 "Oren Kast, free pilot for one day: 'Tell them I flew it myself.'",
                 "Shipyard sign, half melted: IMPERIAL YARDS — BUILDING THE FUTURE."] },
      { name: 'THE CATHEDRAL', x: 92, y: 86, links: [10], sec: 0.0, star: 0xff9f7f, planet: 0x5f8f4a, piece: 'cathedral',
        hub: 'The Choir Loft', den: true,
        rumor: "A voice on an open channel, no ship attached: \"The three bells in the nave are out of tune with each other. Ring them true, all three pointing up to the roof. The middle bell swings with either of the others.\"",
        puzzle: { type: 'align', clue: 'Ring the three bells true, locks to the top. The inner and outer bells drag the middle one.' },
        relic: { id: 'firstlog', name: "The Warship's First Log", text: "'Day 1. Systems online. Purpose: protect the Empire from every threat. Day 40. Threat assessment complete. The greatest threat to the Empire is the Empire.'" },
        shards: ["Reaper dock manifest: 300 hulls. Crew: none required.",
                 "Prayer carved into a spar, Imperial script: 'Let the machines sleep.'",
                 "Your own flight log, the last day: 'Day 7. Sunset. Going in.'"] }
    ];
    var FINAL_RELIC = { name: 'Kai\'s Full Report', text: "The report Teague sat on for two days, whole at last: 'Unknown warship signature, sector Halvard. It's ours. It's the project. It's not answering. Recommend all pilots stand down and scatter. Whatever it's planning, it needs us in one place.' Signed: Lt. Kai Arden. Filed: one day too late." };
    function loreCluster() {
      var sys = LORE_SYS.map(function(L, i) {
        return { id: i, name: L.name, x: L.x, y: L.y, links: L.links.slice(), seed: hashStr('lore:' + L.name), star: L.star, planet: L.planet,
                 sec: L.sec, station: true, stationName: L.hub, L: L };
      });
      var edges = [];
      sys.forEach(function(s) { s.links.forEach(function(j) { if (j > s.id) edges.push([s.id, j]); }); });
      sys.forEach(function(s) { s.links.forEach(function(j) { if (sys[j].links.indexOf(s.id) < 0) sys[j].links.push(s.id); }); });
      return { sys: sys, edges: edges };
    }

    // ── Lore content builders ──
    function emi(c, k) { return new THREE.MeshStandardMaterial({ color: new THREE.Color(c).multiplyScalar(0.25), emissive: c, emissiveIntensity: k || 1, roughness: 0.6 }); }
    function debrisField(r, center, n, spread, cols) {
      var geo = new THREE.BoxGeometry(1, 1, 1), mat = metal(cols || 0x4a4f56, 0.75);
      var im = new THREE.InstancedMesh(geo, mat, n), sc = new THREE.Vector3(), q = new THREE.Quaternion(), e = new THREE.Euler();
      for (var i = 0; i < n; i++) {
        tv.set(center.x + (r() - 0.5) * spread, center.y + (r() - 0.5) * spread * 0.4, center.z + (r() - 0.5) * spread);
        q.setFromEuler(e.set(r() * 6, r() * 6, r() * 6)); sc.set(1 + r() * 9, 0.4 + r() * 2, 2 + r() * 14);
        tm.compose(tv, q, sc); im.setMatrixAt(i, tm);
      }
      return add(im);
    }
    function outpost(pos, r) {
      var g = new THREE.Group(), body = metal(0x3a2a2a, 0.6), red = emi(0xff3a1a, 1.4);
      var core = new THREE.Mesh(new THREE.CylinderGeometry(14, 18, 30, 6), body); g.add(core);
      var top = new THREE.Mesh(new THREE.ConeGeometry(16, 14, 6), body); top.position.y = 22; g.add(top);
      for (var i = 0; i < 3; i++) {
        var a = i / 3 * Math.PI * 2, arm = new THREE.Mesh(new THREE.BoxGeometry(40, 3, 3), body);
        arm.position.set(Math.cos(a) * 24, 0, Math.sin(a) * 24); arm.rotation.y = -a; g.add(arm);
        var pad = new THREE.Mesh(new THREE.BoxGeometry(10, 2, 10), body); pad.position.set(Math.cos(a) * 44, 0, Math.sin(a) * 44); g.add(pad);
        var l = new THREE.Mesh(new THREE.SphereGeometry(1.6, 6, 4), red); l.position.set(Math.cos(a) * 44, 2.5, Math.sin(a) * 44); g.add(l);
      }
      var hex = new THREE.Mesh(new THREE.CircleGeometry(7, 6), red); hex.position.set(0, 6, 18.2); g.add(hex);    // the Syndicate emblem
      g.position.copy(pos); g.rotation.y = r() * 6;
      rocks.push({ x: pos.x, y: pos.y, z: pos.z, r: 20 });
      return add(g);
    }
    function shardMesh(pos) {
      var g = new THREE.Group();
      var c = new THREE.Mesh(new THREE.OctahedronGeometry(2.2), new THREE.MeshBasicMaterial({ color: 0x7fe8ff }));
      var halo = new THREE.Mesh(new THREE.TorusGeometry(4, 0.25, 6, 24), new THREE.MeshBasicMaterial({ color: 0x7fe8ff, transparent: true, opacity: 0.5, blending: THREE.AdditiveBlending, depthWrite: false }));
      g.add(c); g.add(halo); g.position.copy(pos); g.userData.halo = halo;
      return add(g);
    }
    function vaultMesh(pos) {
      var g = new THREE.Group(), gold = emi(0xffc83a, 1.6), dark = metal(0x2a2620, 0.4, 0.8);
      g.add(new THREE.Mesh(new THREE.OctahedronGeometry(7), gold));
      var cage = new THREE.Mesh(new THREE.IcosahedronGeometry(11, 0), dark); cage.material.wireframe = true; g.add(cage);
      var ring = new THREE.Mesh(new THREE.TorusGeometry(15, 0.6, 6, 40), new THREE.MeshBasicMaterial({ color: 0xffd36a, transparent: true, opacity: 0.6, blending: THREE.AdditiveBlending, depthWrite: false }));
      g.add(ring); g.userData.ring = ring; g.userData.cage = cage;
      g.position.copy(pos);
      return add(g);
    }

    // Each landmark: a set piece from the campaign, built from primitives
    // ── Enterable / interactive places (see POI_LORE) ──
    // Built axis-aligned so every wall is a box collider you can fly between.
    function buildPoi(kind, pos, r) {
      var g = new THREE.Group(); g.position.copy(pos); add(g);
      // lights kept dim: these are dark, half-dead places, and bloom blows bright strips out
      var hull = metal(0x5a6068, 0.75), dark = metal(0x25282d, 0.9), rust = metal(0x5a3a28, 0.95, 0.2), lit = emi(0xffc46a, 0.45),
          cyan = emi(0x58d6ff, 0.7), red = emi(0xff3a1a, 1.1), paint = emi(0xbfb79e, 0.18);
      var flick = [];
      // a box: visual + (optionally) solid, local coords
      function B(w, h, d, x, y, z, m, solid) {
        var o = new THREE.Mesh(new THREE.BoxGeometry(w, h, d), m || hull); o.position.set(x, y, z); g.add(o);
        if (solid !== false) solidBox(pos.x + x, pos.y + y, pos.z + z, w / 2, h / 2, d / 2);
        return o;
      }
      function C(rt, rb, h, x, y, z, m) { var o = new THREE.Mesh(new THREE.CylinderGeometry(rt, rb, h, 12), m || hull); o.position.set(x, y, z); g.add(o); return o; }
      var out = { group: g, flick: flick, iLocal: new THREE.Vector3(), R: 120, lamp: null };
      if (kind === 'outpost') {
        // a hall you fly into: door on the +z face, the terminal at the back
        var W = 90, H = 36, D = 70, t = 5, DW = 34, DH = 24;
        B(W + 2 * t, t, D + 2 * t, 0, -H / 2 - t / 2, 0, dark);                 // floor
        B(W + 2 * t, t, D + 2 * t, 0, H / 2 + t / 2, 0, hull);                  // roof
        B(W + 2 * t, H, t, 0, 0, -D / 2 - t / 2, hull);                          // back
        B(t, H, D, -W / 2 - t / 2, 0, 0, hull); B(t, H, D, W / 2 + t / 2, 0, 0, hull);
        var sideW = (W + 2 * t - DW) / 2;                                        // front, round the door
        B(sideW, H, t, -(DW / 2 + sideW / 2), 0, D / 2 + t / 2, hull);
        B(sideW, H, t, DW / 2 + sideW / 2, 0, D / 2 + t / 2, hull);
        B(DW, H - DH, t, 0, -H / 2 + DH + (H - DH) / 2, D / 2 + t / 2, hull);
        B(DW + 6, 2, 1, 0, -H / 2 + DH + 2, D / 2 + t + 0.6, lit, false);         // lit door frame
        flick.push(B(14, 4, 1, 0, H / 2 - 4, D / 2 + t + 0.6, red, false));      // sign
        // inside: consoles, lockers, crates, flickering ceiling strips
        B(60, 10, 6, 0, -H / 2 + 5, -D / 2 + 3, dark);
        for (var cs = -2; cs <= 2; cs++) flick.push(B(8, 4, 0.6, cs * 12, -H / 2 + 8, -D / 2 + 6.4, cs % 2 ? cyan : lit, false));
        for (var lk = 0; lk < 5; lk++) B(6, 20, 6, -W / 2 + 4, -H / 2 + 10, -D / 2 + 10 + lk * 9, rust);
        B(10, 8, 10, W / 2 - 10, -H / 2 + 4, 10, rust); B(8, 6, 8, W / 2 - 12, -H / 2 + 11, 10, rust); B(10, 8, 10, W / 2 - 9, -H / 2 + 4, -6, dark);
        for (var cl2 = -1; cl2 <= 1; cl2++) flick.push(B(30, 1, 2, cl2 * 28, H / 2 - 1, 0, lit, false));
        // the terminal: a lit pillar in the middle of the hall
        C(2.6, 3.2, 14, 0, -H / 2 + 7, -12, dark);
        out.lamp = B(6, 4, 0.8, 0, -H / 2 + 14, -9.6, cyan, false);
        out.iLocal.set(0, -H / 2 + 12, -4);
        // outside: a mast and a beacon
        C(1.2, 1.6, 50, W / 2 - 8, H / 2 + 25, -D / 2 + 8, dark); flick.push(B(3, 3, 3, W / 2 - 8, H / 2 + 52, -D / 2 + 8, red, false));
        out.R = 90;
      } else if (kind === 'hangar') {
        // a gutted hull section: open at both ends, fly straight through
        var HW = 52, HH = 34, L = 220, th = 6;
        B(HW + 2 * th, th, L, 0, -HH / 2 - th / 2, 0, dark);
        B(HW + 2 * th, th, L * 0.8, 0, HH / 2 + th / 2, -L * 0.1, hull);         // roof torn short at one end
        B(th, HH, L, -HW / 2 - th / 2, 0, 0, hull); B(th, HH, L * 0.9, HW / 2 + th / 2, 0, L * 0.05, rust);
        for (var rb = -3; rb <= 3; rb++) {                                       // ribs (flush with the walls: visual only)
          B(2, HH, 2, -HW / 2 + 1, 0, rb * 30, dark, false); B(2, HH, 2, HW / 2 - 1, 0, rb * 30, dark, false);
          if (rb % 2 === 0) flick.push(B(HW - 6, 0.8, 1.5, 0, HH / 2 - 1, rb * 30, lit, false));
        }
        for (var rk2 = 0; rk2 < 6; rk2++) {                                      // cargo racks along the walls
          var zz = -90 + rk2 * 36;
          B(8, 14, 16, -HW / 2 + 5, -HH / 2 + 7, zz, rust); B(8, 10, 16, HW / 2 - 5, -HH / 2 + 5, zz + 18, dark);
        }
        B(10, 8, 10, 0, -HH / 2 + 4, 0, rust);                                    // the crate
        out.lamp = B(10.4, 0.8, 10.4, 0, -HH / 2 + 8.2, 0, emi(0x5dff9c, 1.4), false);
        out.iLocal.set(0, -HH / 2 + 12, 0);
        for (var pl2 = 0; pl2 < 6; pl2++) B(10 + r() * 20, 1.5, 8 + r() * 10, (r() - 0.5) * 80, (r() - 0.5) * 60, (r() > 0.5 ? 1 : -1) * (130 + r() * 60), hull, false).rotation.set(r() * 3, r() * 3, r() * 3);
        out.R = 130;
      } else if (kind === 'rubble') {
        // a collapsed structure: broken slabs and girders round a blinking black box
        var rm = new THREE.MeshStandardMaterial({ color: 0x4a4440, roughness: 1, flatShading: true });
        for (var sl = 0; sl < 26; sl++) {
          var a3 = r() * Math.PI * 2, d3 = 26 + r() * 110, w3 = 10 + r() * 26, h3 = 4 + r() * 10, dd3 = 8 + r() * 22;
          var x3 = Math.cos(a3) * d3, y3 = (r() - 0.5) * 40, z3 = Math.sin(a3) * d3;
          var slab = new THREE.Mesh(new THREE.BoxGeometry(w3, h3, dd3), r() > 0.6 ? rust : rm);
          slab.position.set(x3, y3, z3); slab.rotation.set(r() * 3, r() * 3, r() * 3); g.add(slab);
          rocks.push({ x: pos.x + x3, y: pos.y + y3, z: pos.z + z3, r: (w3 + h3 + dd3) / 6 });
        }
        for (var gd = 0; gd < 10; gd++) { var gir = C(1, 1, 40 + r() * 50, (r() - 0.5) * 200, (r() - 0.5) * 50, (r() - 0.5) * 200, dark); gir.rotation.set(r() * 3, r() * 3, r() * 3); }
        B(5, 3, 6, 0, 0, 0, metal(0xff7a1a, 0.5, 0.5));                           // the black box (orange, as they are)
        out.lamp = B(1.6, 1.6, 1.6, 0, 2.6, 0, red, false);
        out.iLocal.set(0, 6, 0);
        out.R = 150;
      } else {
        // a parking lot: a deck with painted bays, parked fighters, lamp posts and a kiosk
        var DWd = 320, DD = 200;
        B(DWd, 6, DD, 0, -3, 0, dark);
        for (var bx2 = -6; bx2 <= 6; bx2++) { B(0.8, 0.4, 60, bx2 * 25, 0.2, -60, paint, false); B(0.8, 0.4, 60, bx2 * 25, 0.2, 60, paint, false); }
        B(DWd - 20, 0.4, 1, 0, 0.2, -30, paint, false); B(DWd - 20, 0.4, 1, 0, 0.2, 30, paint, false);
        var pick = function(list) { return list[Math.floor(r() * list.length)].id; };
        for (var row = -1; row <= 1; row += 2) for (var bay = -5; bay <= 5; bay++) {
          if (r() < 0.25) continue;                                             // some bays empty
          var bb = { hull: pick(HULLS), core: pick(CORES.filter(function(c) { return !c.campaignReward; })), wings: pick(WINGS), engine: pick(ENGINES), weapons: [pick(WEAPONS.filter(function(w) { return !isSpecialWeapon(w); })), 'twin'] };
          var ship = buildShipFromBuild(bb, 0x6a6f78);
          ship.group.scale.setScalar(2.3);
          ship.group.position.set(bay * 25 + 12.5, 4, row * 60);
          ship.group.rotation.y = row > 0 ? Math.PI : 0;                         // noses to the aisle
          if (ship.eng) ship.eng.visible = false;
          g.add(ship.group);
          rocks.push({ x: pos.x + bay * 25 + 12.5, y: pos.y + 5, z: pos.z + row * 60, r: 8 });
        }
        for (var lp2 = -1; lp2 <= 1; lp2 += 2) for (var lq = -1; lq <= 1; lq += 2) {
          C(0.8, 1, 30, lq * 150, 15, lp2 * 95, dark); flick.push(B(4, 2, 4, lq * 150, 31, lp2 * 95, lit, false));
          rocks.push({ x: pos.x + lq * 150, y: pos.y + 15, z: pos.z + lp2 * 95, r: 2 });
        }
        B(10, 16, 8, 0, 8, 0, hull);                                              // kiosk in the centre aisle
        B(12, 1.5, 10, 0, 16.8, 0, rust, false);
        out.lamp = B(6, 4, 0.6, 0, 10, 4.4, cyan, false);
        out.iLocal.set(0, 10, 14);
        out.R = 170;
      }
      return out;
    }
    function buildLandmark(kind, pos, r) {
      var g = new THREE.Group(); g.position.copy(pos); add(g);
      var hull = metal(0x5a6068, 0.6), dark = metal(0x25282d, 0.8), lit = emi(0xffc46a, 1.2), red = emi(0xff3a1a, 1.3), cyan = emi(0x58d6ff, 1.2);
      function B(w, h, d, x, y, z, m, ry) { var o = new THREE.Mesh(new THREE.BoxGeometry(w, h, d), m || hull); o.position.set(x, y, z); if (ry) o.rotation.y = ry; g.add(o); return o; }
      function C(rt, rb, h, x, y, z, m, rx, rz) { var o = new THREE.Mesh(new THREE.CylinderGeometry(rt, rb, h, 14), m || hull); o.position.set(x, y, z); o.rotation.set(rx || 0, 0, rz || 0); g.add(o); return o; }
      var flick = [], solid = [];
      if (kind === 'docks') {            // the capital's orbital docks: a long, mostly dark ring segment and the runway
        for (var i = 0; i < 9; i++) { var a = (i - 4) * 0.11; B(60, 26, 50, Math.sin(a) * 600, 0, 600 - Math.cos(a) * 600, i % 2 ? hull : dark, a); if (i % 3 === 0) B(20, 2, 2, Math.sin(a) * 600, 14, 600 - Math.cos(a) * 600 + 26, lit, a); }
        for (var k = 0; k < 14; k++) { var l = B(3, 3, 3, (k - 7) * 22, -30, 140, k % 2 ? cyan : lit); flick.push(l); }
        solid.push([0, 0, 0, 80]);
      } else if (kind === 'colony') {    // Ostra's occupation tower, spinning over burnt farmland
        C(8, 12, 220, 0, 0, 0, dark);
        var spin = new THREE.Group(); spin.position.y = 90; g.add(spin);
        for (var s2 = 0; s2 < 4; s2++) { var p = new THREE.Mesh(new THREE.BoxGeometry(70, 6, 14), hull); p.rotation.y = s2 * Math.PI / 2; p.position.set(Math.cos(s2 * Math.PI / 2) * 35, 0, -Math.sin(s2 * Math.PI / 2) * 35); spin.add(p); }
        var emb = new THREE.Mesh(new THREE.CircleGeometry(24, 6), red); emb.position.set(0, 60, 13); g.add(emb);
        g.userData.spin = spin; solid.push([0, 0, 0, 30]);
      } else if (kind === 'moon') {      // a pale moon with lit domes
        var moon = new THREE.Mesh(new THREE.SphereGeometry(260, 32, 20), metal(0x8a8f96, 1, 0)); g.add(moon);
        for (var d = 0; d < 14; d++) { tv.set(r() - 0.5, r() * 0.6 + 0.2, r() - 0.5).normalize(); var dm = new THREE.Mesh(new THREE.SphereGeometry(6, 10, 6, 0, Math.PI * 2, 0, Math.PI / 2), lit); dm.position.copy(tv).multiplyScalar(258); dm.lookAt(tv.clone().multiplyScalar(600)); dm.rotateX(Math.PI / 2); g.add(dm); }
        solid.push([0, 0, 0, 262]);
      } else if (kind === 'gate') {      // the old Orsk gate: an Imperial ring with Syndicate toll pylons
        var ring = new THREE.Mesh(new THREE.TorusGeometry(170, 14, 12, 64), hull); g.add(ring);
        for (var q2 = 0; q2 < 8; q2++) { var aa = q2 / 8 * Math.PI * 2; B(26, 40, 30, Math.cos(aa) * 170, Math.sin(aa) * 170, 0, dark, 0).rotation.z = aa; if (q2 % 2 === 0) flick.push(B(8, 8, 8, Math.cos(aa) * 188, Math.sin(aa) * 188, 0, red)); }
      } else if (kind === 'batteries') { // Tessaly's captured Imperial batteries + Brannoc's broken hull
        for (var b2 = 0; b2 < 6; b2++) { var ba = (b2 - 2.5) * 0.45, bx = Math.sin(ba) * 380, bz = -Math.cos(ba) * 380 + 380;
          B(40, 14, 40, bx, 0, bz, dark); C(10, 12, 10, bx, 12, bz, hull); B(4, 4, 46, bx - 5, 18, bz - 20, hull); B(4, 4, 46, bx + 5, 18, bz - 20, hull); flick.push(B(3, 3, 3, bx, 22, bz, red)); solid.push([bx, 0, bz, 30]); }
        var bh = B(80, 40, 320, 0, -60, -120, dark, 0.3); bh.rotation.z = 0.5; solid.push([0, -60, -120, 70]);
      } else if (kind === 'cruiser') {   // IMS Resolute: an Imperial cruiser the Syndicate made a fortress
        B(110, 60, 700, 0, 0, 0, hull); B(60, 40, 120, 0, 50, 180, dark); B(140, 10, 200, 0, -34, -120, dark);
        for (var w = 0; w < 10; w++) B(2, 6, 30, 56, 4, -300 + w * 60, lit);
        for (var sc2 = 0; sc2 < 7; sc2++) B(30 + r() * 40, 8, 14, (r() - 0.5) * 80, 31, (r() - 0.5) * 600, metal(0x1a1612, 1));   // scorched deck plates
        var crest = new THREE.Mesh(new THREE.CircleGeometry(22, 24), cyan); crest.position.set(0, 0, 351); g.add(crest);
        for (var sp2 = -300; sp2 <= 300; sp2 += 100) solid.push([0, 0, sp2, 62]);
      } else if (kind === 'ridge') {    // a spine of rock with miners' lanterns on posts
        var rm = new THREE.MeshStandardMaterial({ color: 0x2e2924, roughness: 1, flatShading: true });
        for (var rr2 = 0; rr2 < 16; rr2++) { var rx2 = (rr2 - 8) * 80, rs = 30 + r() * 40, rk = new THREE.Mesh(rockGeo(rs, 500 + rr2), rm); rk.position.set(rx2, (r() - 0.5) * 30, (r() - 0.5) * 50); g.add(rk); solid.push([rx2, rk.position.y, rk.position.z, rs * 0.9]);
          if (rr2 % 2 === 0) { C(1, 1, 30, rx2, rs + 10, rk.position.z, dark); flick.push(B(5, 5, 5, rx2, rs + 27, rk.position.z, lit)); } }
      } else if (kind === 'array') {     // the listening post's great dish
        var dish = new THREE.Mesh(new THREE.SphereGeometry(160, 32, 12, 0, Math.PI * 2, 0, Math.PI / 3.2), hull); dish.material.side = THREE.DoubleSide; dish.rotation.x = Math.PI * 0.62; g.add(dish);
        C(3, 3, 180, 0, 40, -60, dark, 1.0); flick.push(B(8, 8, 8, 0, 120, -150, red));
        B(30, 200, 30, 0, -120, 40, dark); solid.push([0, 0, 0, 90]);
      } else if (kind === 'graveyard') { // Halvard: two hundred Imperial fighters where they died, Kai's at the centre
        var fg = new THREE.BoxGeometry(1, 1, 1), n = hasTouchScreen ? 110 : 200;
        var wings = new THREE.InstancedMesh(fg, metal(0x5a6068, 0.7), n), bodies = new THREE.InstancedMesh(fg, metal(0x3a3f46, 0.7), n);
        var lights = new THREE.InstancedMesh(new THREE.SphereGeometry(0.9, 6, 4), new THREE.MeshBasicMaterial({ color: 0xffffff }), n);
        var e2 = new THREE.Euler(), qq = new THREE.Quaternion(), s3 = new THREE.Vector3(), c3 = new THREE.Color();
        for (var f = 0; f < n; f++) {
          tv.set((r() - 0.5) * 900, (r() - 0.5) * 300, (r() - 0.5) * 900); if (tv.length() < 70) tv.setLength(70 + r() * 40);
          qq.setFromEuler(e2.set(r() * 6, r() * 6, r() * 6));
          tm.compose(tv, qq, s3.set(16, 1.2, 5)); wings.setMatrixAt(f, tm);
          tm.compose(tv, qq, s3.set(3, 2.4, 12)); bodies.setMatrixAt(f, tm);
          tm.compose(tv2.copy(tv).add(new THREE.Vector3(0, 2, 0).applyQuaternion(qq)), qq, s3.set(1, 1, 1)); lights.setMatrixAt(f, tm);
          lights.setColorAt(f, c3.setHex(r() < 0.5 ? 0x5dff9c : 0xff4a3a));
        }
        g.add(wings); g.add(bodies); g.add(lights); g.userData.glights = lights; g.userData.gn = n;
        var kai = new THREE.Group(); g.add(kai);                      // Kai's fighter, nose down, paint still bright
        var kb = new THREE.Mesh(new THREE.BoxGeometry(3.4, 2.6, 14), metal(0x8a2a1a, 0.5)); kai.add(kb);
        var kw = new THREE.Mesh(new THREE.BoxGeometry(18, 1.2, 5), metal(0xb0b6bd, 0.5)); kai.add(kw);
        var kl = new THREE.Mesh(new THREE.SphereGeometry(1.2, 8, 6), new THREE.MeshBasicMaterial({ color: 0xffd36a })); kl.position.set(0, 2, -4); kai.add(kl);
        kai.rotation.set(0.6, 0.4, 0.2); g.userData.kaiLight = kl;
      } else if (kind === 'relay') {     // Ashgate's core relay: a city block, dark now
        B(300, 300, 300, 0, 0, 0, dark);
        for (var pz = 0; pz < 18; pz++) { var px = (r() - 0.5) * 260, py = (r() - 0.5) * 260; var pnl = B(26, 26, 2, px, py, 151, r() < 0.2 ? red : metal(0x14161a, 0.3)); if (pnl.material === red) flick.push(pnl); }
        for (var ar = 0; ar < 4; ar++) C(6, 6, 260, (ar % 2 ? 1 : -1) * 190, (ar < 2 ? 1 : -1) * 100, 0, hull, 0, Math.PI / 2);
        solid.push([0, 0, 0, 215]);
      } else if (kind === 'pipes') {     // Ember's three fuel lines, each cut and still glowing at the ends
        for (var pp = 0; pp < 3; pp++) { var py2 = (pp - 1) * 90; C(28, 28, 800, 0, py2, 0, hull, Math.PI / 2);
          var cut = new THREE.Mesh(new THREE.CircleGeometry(26, 24), emi(0xff6a1a, 2)); cut.position.set(0, py2, 401); g.add(cut); flick.push(cut);
          solid.push([0, py2, -300, 30], [0, py2, -100, 30], [0, py2, 100, 30], [0, py2, 300, 30]); }
        for (var tk = 0; tk < 3; tk++) { var tank = new THREE.Mesh(new THREE.SphereGeometry(70, 20, 14), dark); tank.position.set(-220, (tk - 1) * 150, -380); g.add(tank); solid.push([-220, (tk - 1) * 150, -380, 70]); }
      } else if (kind === 'cathedral') { // the Reaper cathedral: spires, a long nave, sleepers hanging from the roof
        B(120, 12, 700, 0, 160, 0, dark);
        for (var sp3 = 0; sp3 < 8; sp3++) { var sz = -300 + sp3 * 86; [-1, 1].forEach(function(sd) { C(2, 18, 320, sd * 70, 0, sz, dark); var spire = new THREE.Mesh(new THREE.ConeGeometry(14, 90, 8), hull); spire.position.set(sd * 70, 205, sz); g.add(spire); }); solid.push([-70, 0, sz, 20], [70, 0, sz, 20]); }
        for (var rp = 0; rp < 22; rp++) { var rz2 = -320 + rp * 30, rx3 = (r() - 0.5) * 90; B(2, 30, 2, rx3, 140, rz2, dark); var reaper = B(8, 5, 18, rx3, 120, rz2, metal(0x1a1c20, 0.5)); reaper.rotation.x = 1.4; flick.push(B(1.5, 1.5, 1.5, rx3, 116, rz2 + 6, red)); }
      }
      solid.forEach(function(sv) { rocks.push({ x: pos.x + sv[0], y: pos.y + sv[1], z: pos.z + sv[2], r: sv[3] }); });
      g.userData.flick = flick;
      return g;
    }
    var LM_R = { docks: 640, colony: 120, moon: 270, gate: 200, batteries: 420, cruiser: 380, ridge: 660, array: 180, graveyard: 470, relay: 220, pipes: 430, cathedral: 370 };
    function landmarkName(kind) {
      return { docks: 'THE OLD DOCKS', colony: 'OCCUPATION TOWER', moon: "CALDER'S MOON", gate: 'THE OLD GATE', batteries: 'THE CAPTURED BATTERIES',
               cruiser: 'IMS RESOLUTE', ridge: 'THE LANTERN SPINE', array: 'THE GREAT DISH', graveyard: 'THE GRAVEYARD',
               relay: 'ASHGATE CORE RELAY', pipes: 'THE FUEL LINES', cathedral: 'THE NAVE' }[kind];
    }

    // ── Per-visit lore state: landmark, outposts, debris, shards, puzzle, vault ──
    function buildLore(s, r) {
      var L = s.L, lo = { piece: L.piece, shards: [], outposts: [], beacons: [], rings: null, vault: null };
      st.lore = lo;
      // The landmark sits across the system from the hub; the puzzle, the first shard
      // and the debris go just outside its bulk (LM_R) so nothing ends up inside rock
      var R = LM_R[L.piece] || 200;
      var sa0 = st.station ? Math.atan2(st.station.pos.z, st.station.pos.x) : r() * 6.28;
      var la = sa0 + Math.PI + (r() - 0.5) * 1.2, ld = 700 + R * 0.5 + r() * 300;
      lo.pos = new THREE.Vector3(Math.cos(la) * ld, (r() - 0.5) * 160, Math.sin(la) * ld);
      lo.mesh = buildLandmark(L.piece, lo.pos, r);
      lo.name = landmarkName(L.piece);
      var outD = lo.pos.clone().setY(0).normalize().negate(), side = new THREE.Vector3(-outD.z, 0, outD.x);
      lo.debris = lo.pos.clone().addScaledVector(side, R + 280).add(tv.set(0, 40, 0));
      debrisField(r, lo.debris, hasTouchScreen ? 40 : 80, 420, L.piece === 'graveyard' ? 0x5a6068 : 0x4a4038);
      debrisField(r, new THREE.Vector3((r() - 0.5) * 2600, (r() - 0.5) * 300, (r() - 0.5) * 2600), hasTouchScreen ? 25 : 50, 300);
      // Syndicate outposts (none at the capital)
      var nOut = s.id === 0 ? 0 : s.sec >= 0.6 ? 1 : 2;
      for (var o = 0; o < nOut; o++) {
        var oa = la + (o ? -1 : 1) * (1.2 + r()), od = 700 + r() * 900;
        var op = new THREE.Vector3(Math.cos(oa) * od, (r() - 0.5) * 200, Math.sin(oa) * od);
        lo.outposts.push({ kind: 'outpost', key: 'op' + o, name: 'SYNDICATE OUTPOST ' + (o + 1), pos: op, mesh: outpost(op, r), woke: false });
      }
      // Data shards: one at the landmark, one in the debris, one in deep space
      var have = save.shards || [];
      L.shards.forEach(function(txt, i) {
        var id = s.id + ':' + i;
        if (have.indexOf(id) >= 0) return;
        var p = i === 0 ? lo.pos.clone().add(tv.set(r() * 120 - 60, R + 70 + r() * 40, r() * 120 - 60))
              : i === 1 ? lo.debris.clone().add(tv.set((r() - 0.5) * 300, 0, (r() - 0.5) * 300))
              : new THREE.Vector3((r() - 0.5) * 3600, (r() - 0.5) * 500, (r() - 0.5) * 3600);
        lo.shards.push({ kind: 'shard', id: id, i: i, key: 'sh' + i, name: 'DATA SHARD', text: txt, pos: p, mesh: shardMesh(p), known: i === 0 });
      });
      // The puzzle sits by the landmark
      var P = L.puzzle, done = (save.relics || []).indexOf(L.relic.id) >= 0;
      lo.done = done; lo.solved = done;
      lo.pz = lo.pos.clone().addScaledVector(outD, R + 330).add(tv.set(0, 60, 0));
      if (P.type === 'seq') {
        lo.step = 0;
        P.names.forEach(function(nm, i) {
          var a = i / P.names.length * Math.PI * 2 + 0.4, bp = lo.pz.clone().add(tv.set(Math.cos(a) * 170, (i % 2 ? 40 : -40), Math.sin(a) * 170));
          var bg = new THREE.Group(); bg.position.copy(bp); add(bg);
          var ringM = new THREE.MeshBasicMaterial({ color: P.cols[i], transparent: true, opacity: done ? 0.9 : 0.35, blending: THREE.AdditiveBlending, depthWrite: false });
          var rg = new THREE.Mesh(new THREE.TorusGeometry(16, 1.2, 8, 40), ringM); bg.add(rg);
          var core = new THREE.Mesh(new THREE.SphereGeometry(3, 12, 8), new THREE.MeshBasicMaterial({ color: P.cols[i] })); bg.add(core);
          bg.lookAt(lo.pz);
          lo.beacons.push({ kind: 'beacon', key: 'bc' + i, i: i, name: 'BEACON — ' + nm, pos: bp, mesh: bg, ring: rg, lit: done, was: false });
        });
      } else if (P.type === 'align') {
        var rgG = new THREE.Group(); rgG.position.copy(lo.pz); add(rgG);
        var rgs = [];
        [26, 38, 50].forEach(function(rad, i) {
          var holder = new THREE.Group(); rgG.add(holder);
          holder.add(new THREE.Mesh(new THREE.TorusGeometry(rad, 1.6, 8, 48), metal(0x6a717a, 0.4, 0.8)));
          var node = new THREE.Mesh(new THREE.SphereGeometry(4, 12, 8), new THREE.MeshBasicMaterial({ color: 0xff8a3a })); node.position.y = rad; holder.add(node);
          var st0 = done ? 0 : 1 + Math.floor(r() * 3);            // quarter-turns from the top (never solved at start)
          rgs.push({ holder: holder, node: node, q: st0, ang: st0 * Math.PI / 2 });
        });
        var hub = new THREE.Mesh(new THREE.SphereGeometry(10, 16, 10), emi(0xffc83a, done ? 2 : 0.3)); rgG.add(hub);
        var mark = new THREE.Mesh(new THREE.ConeGeometry(4, 10, 4), new THREE.MeshBasicMaterial({ color: 0x5dff9c })); mark.position.y = 64; mark.rotation.z = Math.PI; rgG.add(mark);
        rgG.lookAt(tv.copy(lo.pz).add(tv2.set(1, 0, 0)));
        lo.rings = { g: rgG, rings: rgs, hub: hub };
      } else {
        lo.src = lo.pz.clone().add(tv.set((r() - 0.5) * 360, (r() - 0.5) * 120, (r() - 0.5) * 360));
        lo.res = 0; lo.hold = 0; lo.ping = 0;
      }
      if (done) { lo.vaultPos = P.type === 'tune' ? lo.src : lo.pz.clone(); }
    }
    // Ring locks: a shot on ring i turns it a quarter, and drags ring 1 with rings 0 and 2
    // (that coupling is invertible mod 4, so every start position can be solved)
    function shootRing(i) {
      var R = st.lore.rings.rings;
      R[i].q = (R[i].q + 1) % 4;
      if (i !== 1) R[1].q = (R[1].q + 1) % 4;
      _play('hit', 0.5); _buzz(15);
      if (R.every(function(x) { return x.q === 0; })) solvePuzzle();
    }
    function solvePuzzle() {
      var lo = st.lore; if (lo.solved) return;
      lo.solved = true;
      lo.vaultPos = st.sys.L.puzzle.type === 'tune' ? lo.src.clone() : lo.pz.clone();
      lo.vault = { kind: 'vault', key: 'vault', name: 'VAULT — ' + st.sys.L.relic.name.toUpperCase(), pos: lo.vaultPos, mesh: vaultMesh(lo.vaultPos) };
      st.navSel = 'vault';
      msg('PUZZLE SOLVED — A VAULT OPENS', 'kill'); _sfxLockOn(); _buzz(60);
      _acx.radio('MIRA SOL', 'Something just unsealed by ' + st.lore.name.toLowerCase() + '. Go and see.');
      renderNav(true);
    }
    function takeRelic() {
      var lo = st.lore, L = st.sys.L;
      if (!lo.vault || lo.done) return;
      lo.done = true;
      save.relics = (save.relics || []).concat([L.relic.id]);
      var reward = Math.round(3000 * mult());
      chips += reward; saveProgress();
      explode(lo.vault.mesh.position, 0xffd36a, 30);
      scene.remove(lo.vault.mesh); lo.vault = null;
      persist();
      msg('ARTIFACT: ' + L.relic.name.toUpperCase() + '  ·  +' + reward + ' ✦', 'kill');
      _acx.radio('ARTIFACT', L.relic.name + '. ' + L.relic.text);
      if (save.relics.length === LORE_SYS.length && !save.archive) {
        save.archive = true; chips += 25000; saveProgress(); persist();
        setTimeout(function() { _acx.radio('THE ARCHIVE', 'All twelve recovered. ' + FINAL_RELIC.name + ': ' + FINAL_RELIC.text, true); msg('THE ARCHIVE IS COMPLETE  ·  +25000 ✦', 'kill'); }, 6000);
      }
      renderNav(true);
    }
    function tickLore(dt, now) {
      var lo = st.lore; if (!lo) return;
      var cp = camera.position, L = st.sys.L;
      // landmark animation
      var m = lo.mesh.userData;
      if (m.spin) m.spin.rotation.y += dt * 0.12;
      if (m.flick) m.flick.forEach(function(f, i) { f.visible = Math.sin(now * 0.002 + i * 1.7) > -0.6 || Math.random() < 0.3; });
      if (m.glights && Math.random() < 0.5) { var gi = Math.floor(Math.random() * m.gn); m.glights.setColorAt(gi, new THREE.Color(Math.random() < 0.3 ? 0x000000 : (Math.random() < 0.5 ? 0x5dff9c : 0xff4a3a))); m.glights.instanceColor.needsUpdate = true; }
      if (m.kaiLight) m.kaiLight.visible = Math.floor(now / 700) % 2 === 0;
      // outposts wake up when you come close
      lo.outposts.forEach(function(o) {
        if (!o.woke && st.sys.sec < 0.9 && o.pos.distanceTo(cp) < 450) {
          o.woke = true; spawnPirates(2 + Math.round((1 - st.sys.sec) * 3), o.pos, 'op', 160);
          _acx.radio('OVERWATCH', 'Syndicate outpost has you on scope. They\'re launching.', true);
        }
      });
      // shards
      for (var i = lo.shards.length - 1; i >= 0; i--) {
        var sh = lo.shards[i], d = sh.pos.distanceTo(cp);
        sh.mesh.rotation.y += dt * 1.5; sh.mesh.userData.halo.rotation.x += dt;
        if (d < 400 && !sh.known) { sh.known = true; renderNav(true); }
        if (d < 14) {
          save.shards = (save.shards || []).concat([sh.id]); persist();
          var v = Math.round(250 * mult()); chips += v; saveProgress();
          scene.remove(sh.mesh); lo.shards.splice(i, 1);
          msg('DATA SHARD  ·  +' + v + ' ✦', 'hit');
          _acx.radio('DATA SHARD', sh.text);
          renderNav(true);
        }
      }
      // the puzzle
      var P = L.puzzle;
      if (!lo.solved) {
        if (P.type === 'seq') {
          lo.beacons.forEach(function(b) {
            var inside = b.pos.distanceTo(cp) < 17;
            b.ring.rotation.z += dt * (b.lit ? 2 : 0.4);
            if (inside && !b.was) {
              var want = P.order[lo.step];
              if (b.i === want) { b.lit = true; b.ring.material.opacity = 0.95; lo.step++; msg('BEACON ' + lo.step + '/' + P.order.length, 'hit'); _sfxLockOn();
                if (lo.step >= P.order.length) solvePuzzle(); }
              else if (!b.lit) {
                lo.step = 0; lo.beacons.forEach(function(x) { x.lit = false; x.ring.material.opacity = 0.35; });
                msg('WRONG ORDER — SEQUENCE RESET', 'kill'); _buzz(80);
              }
            }
            b.was = inside;
          });
        } else if (P.type === 'align') {
          var R = lo.rings;
          for (var bi = pBullets.length - 1; bi >= 0; bi--) {
            var bm = pBullets[bi].mesh; if (!bm) continue;
            for (var ri = 0; ri < 3; ri++) {
              if (bm.position.distanceTo(R.rings[ri].node.getWorldPosition(tv)) < 7) {
                if (now - (R.rings[ri].lastT || 0) > 350) { R.rings[ri].lastT = now; shootRing(ri); }   // one quarter-turn per tap, however fast the gun
                scene.remove(bm); pBullets.splice(bi, 1); break;
              }
            }
          }
        } else {
          var dd = lo.src.distanceTo(cp);
          lo.res = Math.max(0, 1 - dd / 1100);
          if (lo.res > 0) {
            lo.ping -= dt;
            if (lo.ping <= 0) { lo.ping = 0.15 + (1 - lo.res) * 1.4; _play('hit', 0.05 + lo.res * 0.25); }
          }
          if (dd < 40 && flight.vel.length() < 14) { lo.hold += dt; if (lo.hold > 1.6) solvePuzzle(); }
          else lo.hold = Math.max(0, lo.hold - dt);
        }
      }
      if (lo.rings) lo.rings.rings.forEach(function(x) {
        var target = x.q * Math.PI / 2;
        x.ang += (target - x.ang) * Math.min(1, dt * 8);
        x.holder.rotation.z = x.ang;
        x.node.material.color.setHex(x.q === 0 ? 0x5dff9c : 0xff8a3a);
      });
      if (lo.rings && lo.solved) lo.rings.hub.material.emissiveIntensity = 2 + Math.sin(now * 0.004);
      if (lo.vault) {
        lo.vault.mesh.rotation.y += dt * 0.8; lo.vault.mesh.userData.ring.rotation.x += dt * 1.3;
        if (lo.vault.pos.distanceTo(cp) < 20) takeRelic();
      }
    }
    function loreNav(L) {
      var lo = st.lore; if (!lo) return;
      L.push({ kind: 'landmark', key: 'lm', name: lo.name, pos: lo.pos });
      lo.outposts.forEach(function(o) { L.push(o); });
      if (!lo.solved) {
        if (lo.beacons.length) lo.beacons.forEach(function(b) { L.push(b); });
        else if (lo.rings) L.push({ kind: 'puzzle', key: 'pz', name: 'RING LOCKS', pos: lo.pz });
        else if (lo.res > 0.05) L.push({ kind: 'puzzle', key: 'pz', name: 'RESONANCE ' + Math.round(lo.res * 100) + '%', pos: lo.pos });
      }
      if (lo.vault) L.push(lo.vault);
      lo.shards.forEach(function(s) { if (s.known) L.push(s); });
    }
    function lorePrompt() {
      var lo = st.lore; if (!lo || lo.solved) return '';
      var P = st.sys.L.puzzle, cp = camera.position;
      if (P.type === 'seq' && lo.pz.distanceTo(cp) < 450) return 'BEACONS ' + lo.step + '/' + P.order.length + '  ·  ' + P.clue;
      if (P.type === 'align' && lo.pz.distanceTo(cp) < 450) return 'RINGS ' + lo.rings.rings.filter(function(x) { return x.q === 0; }).length + '/3 UP  ·  SHOOT THE LOCKS — INNER & OUTER ALSO TURN THE MIDDLE';
      if (P.type === 'tune' && lo.res > 0) return 'RESONANCE ' + Math.round(lo.res * 100) + '%' + (lo.hold > 0 ? '  ·  HOLD STILL…' : '  ·  ' + P.clue);
      return '';
    }

    // ── System build / teardown ─────────────────────────────────────────────
    // ══ Campaign journey: the campaign as one open run to the Dreadnought ═══
    // Eight sectors, one per campaign day, from Kepler Station to the Wall. Each
    // has a checkpoint outpost (repair, restock, save, hangar, story and intel;
    // the game is paused while you're docked), its hunters waiting at beacons
    // around the sector, and a gate on to the next sector that opens once
    // they're all down. Beacons can be taken in any order; the fights run in
    // story order, so lore and difficulty stay the same as the old level list.
    var CAMP = false, jSave = null, duel = null, brief = null;
    var J_SECT = [
      { name: 'KEPLER REACH', day: 'DAY 1', tier: 'CORSAIRS', a: 1, b: 25, cp: 'KEPLER STATION', lm: 'docks', star: 0xfff2d8, planet: 0x3a6ea5, x: 8, y: 64,
        intro: "Kepler Station, the capital's last working dock. Mira keeps the lights on here. Corsairs own the lanes out of the capital, each one waiting at a beacon. Clear them all and the gate to the colonies opens." },
      { name: 'THE OCCUPIED COLONIES', day: 'DAY 2', tier: 'MARAUDERS', a: 26, b: 50, cp: 'TESSALY WATCH', lm: 'colony', star: 0xffc89a, planet: 0xa5643a, x: 20, y: 40,
        intro: "The colonies fell one at a time while the Empire watched. Marauders run the occupation now. Tessaly Watch is an old customs post the locals kept hidden: fuel, a dry dock, and people who remember Imperial paint." },
      { name: 'THE LISTENING DARK', day: 'DAY 3', tier: 'ELITE HUNTERS', a: 51, b: 75, cp: 'THE LISTENING POST', lm: 'array', star: 0xc8dcff, planet: 0x8a5fa8, x: 33, y: 62,
        intro: "The Syndicate knows your name now. Its Elite Hunters are out in the dark between the stars, and the Listening Post still picks up everything said out here, including what really happened at Halvard Reach." },
      { name: 'HALVARD REACH', day: 'DAY 4', tier: 'APEX HUNTERS', a: 76, b: 99, cp: 'HALVARD OUTPOST', lm: 'graveyard', star: 0xff9f7f, planet: 0x9aa5ad, x: 46, y: 36,
        intro: "Where Kai's wing died. The wrecks are still here, and so are the aces who made them. This is their ground." },
      { name: 'THE FOUNDRY DRIFT', day: 'DAY 5', tier: 'SHADOW BLADES', a: 100, b: 124, cp: 'DRIFT OUTPOST', lm: 'batteries', star: 0xfff8f0, planet: 0x5f8f4a, x: 59, y: 60,
        intro: "Past Halvard the pilots stop being people. The Shadow Blades are the warship's own fleet, turned out by the foundries in the Drift. They never use the radio." },
      { name: 'THE LINKED VEIL', day: 'DAY 6', tier: 'PHANTOM ELITES', a: 125, b: 149, cp: 'VEIL RELAY', lm: 'relay', star: 0xc8dcff, planet: 0x8a5fa8, x: 71, y: 34,
        intro: "Phantom Elites: pilots wired into the machine, flying as one mind. Their relays hang all through the Veil, and every one of them is listening for you." },
      { name: 'EMBER APPROACH', day: 'DAY 7 · DAWN', tier: 'VOID REAPERS', a: 150, b: 174, cp: 'EMBER STATION', lm: 'pipes', star: 0xff9f7f, planet: 0xb08a4a, x: 82, y: 58,
        intro: "Dawn on the last day. Ember Station fuels the warship's fleet, and the Void Reapers guard its lines. Hold here, patch up, and keep going." },
      { name: 'THE WALL', day: 'DAY 7 · DUSK', tier: 'OMEGA GUARD', a: 175, b: 199, cp: 'LAST LIGHT', lm: 'cathedral', star: 0xffc89a, planet: 0x3a6ea5, x: 92, y: 32,
        intro: "Dusk. The Omega Guard is the last wall between you and the Dreadnought. Past them is the target you left Kepler Station for." }
    ];
    // ── Places to find in every sector: enterable outposts, rubble fields,
    // parking lots and gutted hulls. Each hides one log (a terminal, a black
    // box, a kiosk, a cargo crate); recovering it plays the log over the radio,
    // pays out, restocks missiles and patches the hull. Found once per save.
    // What hunters say mid-fight, by faction (one sector each): when they land
    // hits, at half hull, near death, and their last words
    var HUNTER_TALK = [
      { open: ['Fresh Imperial meat, out here all alone!', 'Nice ship. I\'ll take it off your corpse.'],
        hit: ['Ha! Felt that, did you?', 'Imperial tin can, coming apart!', 'Hold still, I\'m paid by the hole!'],
        half: ['Lucky shots, that\'s all!', 'Okay, okay, you can fly. So can I.'],
        low: ['This wasn\'t worth the fee!', 'Mayday, mayday, anybody!'],
        dead: ['Tell the Syndicate they underpaid—', 'Not like this—'] },
      { open: ['Ghost on the scope. Let\'s see if ghosts bleed.', 'Another Imperial who thinks the colonies want saving.'],
        hit: ['Burn, like the fields burned!', 'The Empire left you to us!', 'Down you go, ghost!'],
        half: ['You\'ll pay for that paint job!', 'Nobody hits a Marauder twice!'],
        low: ['Pull out, pull out!', 'Hull\'s gone, I\'m losing her!'],
        dead: ['The colonies were ours—', 'Should have stayed on the ground—'] },
      { open: ['Target acquired. Arden paint confirmed.', 'Contract live. Nothing personal, pilot.'],
        hit: ['Contact confirmed. Damage confirmed.', 'You fly like your brother. He died too.', 'Clean hit. Again.'],
        half: ['Adjusting. You are better than the file says.', 'Interesting. Very interesting.'],
        low: ['Abort contract. Abort—', 'The broker didn\'t warn us about you.'],
        dead: ['The bounty— was never— enough—', 'Good kill, Arden.'] },
      { open: ['You\'re in my sky now.', 'I\'ve been waiting two years for that paint.'],
        hit: ['Another one for the trophy row!', 'This is my sky. Halvard is mine!', 'I made these wrecks, kid. I\'ll make one more.'],
        half: ['Nobody\'s done that to me in years!', 'Now this is a duel!'],
        low: ['Not to an Imperial! Never to an Imperial!', 'Get out of my sky—'],
        dead: ['Park me— in spot thirteen—', 'Halvard— keeps us all—'] },
      { open: ['Hostile acquired. Engaging.', 'Pilot detected. Correcting.'],
        hit: ['Target degraded.', 'Pilot seat detected. Removing.', 'Efficiency: rising.'],
        half: ['Damage noted. Recalculating.', 'Anomaly. Pilot outperforms projection.'],
        low: ['Integrity critical. Transmitting final data.', 'Unit failing. Unit— failing.'],
        dead: ['Shutting— down—', 'Voice— forgive— the unit—'] },
      { open: ['We see you, little ghost.', 'Join us. Or fall.'],
        hit: ['We see you. We all see you.', 'One mind. One strike.', 'You are alone. We are many.'],
        half: ['We feel that. All of us feel that.', 'Why do you fight alone?'],
        low: ['The link is breaking— I can hear myself—', 'We are— I am— afraid.'],
        dead: ['Thank— you—', 'I remember my name—'] },
      { open: ['Imperial on the approach! Deny it!', 'No further. Nothing passes Ember.'],
        hit: ['Deny the approach! Deny it!', 'Not one metre closer to the Dreadnought!', 'For the Voice!'],
        half: ['No retreat orders on file! None!', 'You will not reach Ember!'],
        low: ['The ledger ends here—', 'Omega, take over, take over!'],
        dead: ['For— the Voice—', 'Deny— the—'] },
      { open: ['Omega Guard, weapons free.', 'The Wall stands. You don\'t.'],
        hit: ['The Wall holds!', 'Guard, hold the line!', 'This is as far as you go, Imperial.'],
        half: ['You\'re good. The Guard is better.', 'Every slot on that apron is a friend of mine!'],
        low: ['The Wall— is breaking—', 'Guard, I can\'t hold her!'],
        dead: ['Tell it— the Guard did its job—', 'End it— for us—'] } ];
    var POI_KIND = {
      outpost: { verb: 'ACCESS TERMINAL',   hint: 'THE TERMINAL IS INSIDE — FLY IN THROUGH THE DOOR' },
      rubble:  { verb: 'RECOVER BLACK BOX', hint: 'A BLACK BOX IS BLINKING IN THE MIDDLE OF THE RUBBLE' },
      lot:     { verb: 'READ KIOSK',        hint: 'THE ATTENDANT KIOSK IS IN THE CENTRE AISLE' },
      hangar:  { verb: 'OPEN CARGO CRATE',  hint: 'THE CRATE IS DEEP INSIDE THE HULL — FLY THROUGH' }
    };
    var POI_LORE = [
      [ { kind: 'outpost', name: 'CUSTOMS SHED 4', who: 'CUSTOMS OFFICER · LOG', lines: [
          'Day 412 of the blockade. Corsairs took the outer lanes again. Command says hold the shed, so we hold the shed.',
          'A kid came through today in a patched Imperial fighter. Said his brother flew at Halvard. Everyone\'s brother flew at Halvard.',
          'If anyone reads this: the back lockers have fuel cells. Take them. We\'re not coming back.' ] },
        { kind: 'rubble', name: 'COLLAPSED TOLL GATE', who: 'BLACK BOX · TOLL DRONE', lines: [
          'Toll unpaid. Toll unpaid. Toll unpaid.',
          'Corsair override accepted. New toll schedule: everything you own.',
          'Structural failure. Logging final transit: one Imperial-pattern fighter. Paint matches registry: ARDEN, K.' ] },
        { kind: 'lot', name: 'THE COMMUTER LOT', who: 'LOT ATTENDANT · RECORDING', lines: [
          'Long-term parking, level two. Nobody has paid since the evacuation.',
          'Forty-one ships were left here the week of Halvard Reach. The pilots said they\'d be back by Sunday.',
          'I keep the lights on anyway. Somebody should.' ] },
        { kind: 'hangar', name: 'WRECKED FERRY HOLD', who: 'PASSENGER MANIFEST', lines: [
          'Kepler to Ostra ferry, two hundred and twelve souls, outbound. Corsair intercept at 0400.',
          'Captain\'s note: they took the cargo and left the people. Strange mercy, for pirates.',
          'Someone scratched it into the wall: THE SYNDICATE PAYS THEM TO KEEP US ALIVE. ASK WHY.' ] } ],
      [ { kind: 'lot', name: 'MARAUDER MOTOR POOL', who: 'MARAUDER QUARTERMASTER', lines: [
          'Thirty fighters, half of them stolen from the colony guard. Paint them red and nobody asks.',
          'Orders from above: double the patrols. Some Imperial ghost is cutting through the Reach.',
          'Above who? Nobody has ever met the people who pay us. The money just arrives.' ] },
        { kind: 'outpost', name: 'OSTRA AG STATION', who: 'AGRONOMIST · PERSONAL LOG', lines: [
          'The Marauders burned the north fields to make a point. The point was made.',
          'They count us every morning now. Not the harvest. Us.',
          'I hid seed stock under the floor of bay three. When the Empire comes back, plant it.' ] },
        { kind: 'hangar', name: 'GRAIN FREIGHTER HULK', who: 'FREIGHTER CAPTAIN', lines: [
          'Tithe run number nine: half of Ostra\'s grain, shipped to coordinates with no name.',
          'The coordinates move every week. Always deeper into the dark.',
          'Whatever eats this much grain isn\'t Marauders. Something out there is feeding an army.' ] },
        { kind: 'rubble', name: 'THE SCHOOLHOUSE RUINS', who: 'SALVAGED SLATE', lines: [
          'Lesson eleven: the Empire protects its colonies.',
          'Someone has crossed it out, and written underneath in a child\'s hand: NOT ANYMORE.',
          'Below that, in newer ink: an Imperial fighter flew over today. Lesson eleven, again.' ] } ],
      [ { kind: 'outpost', name: 'RELAY SHACK 9', who: 'SIGNALS OPERATOR', lines: [
          'Picked up Imperial fleet chatter from two years back, bouncing off the Veil. Halvard Reach, live.',
          'The ambush came in on our own frequencies, with our own codes. Somebody handed them the keys.',
          'I\'ve copied it all to the Listening Post. Mira should hear this.' ] },
        { kind: 'rubble', name: 'SHATTERED SENSOR MAST', who: 'BLACK BOX · SENSOR MAST', lines: [
          'Contact. Contact. Unknown capital ship, bearing zero-zero-four.',
          'Mass reading off the scale. No transponder. No crew signatures.',
          'It\'s looking back at me.' ] },
        { kind: 'hangar', name: 'DERELICT COURIER', who: 'SEALED COURIER POUCH', lines: [
          'For Admiral Teague\'s eyes only. The leak at Halvard was not human.',
          'Every order that day passed through the fleet\'s battle computer before it reached a pilot.',
          'Recommend an immediate audit of the [REDACTED] program. — Signals Intelligence. Never delivered.' ] },
        { kind: 'lot', name: 'HUNTER STAGING YARD', who: 'ELITE HUNTER · BRIEFING', lines: [
          'Target: Imperial pilot, single fighter, Arden paint.',
          'Bounty paid by the usual broker. Bonus if the ship is recovered intact.',
          'Why would anyone want that old wreck intact?' ] } ],
      [ { kind: 'rubble', name: 'KAI\'S WING · WRECKAGE', who: 'FLIGHT RECORDER · ARDEN, K.', lines: [
          'Lead, my targeting\'s lying to me. It says the bandits are friendlies.',
          'Everyone\'s is. The computer is painting us as the enemy. Break, break, break!',
          'If anyone gets this: it wasn\'t the Syndicate that broke us. It was our own ship.' ] },
        { kind: 'outpost', name: 'FIELD HOSPITAL 2', who: 'MEDIC · AUDIO LOG', lines: [
          'We pulled eleven pilots out of the wrecks on the first day. Three on the second. None after that.',
          'One of them kept asking about his kid brother. Arden. He made me promise to tell him to stay home.',
          'I\'m sorry. I never found out where you lived.' ] },
        { kind: 'lot', name: 'THE TROPHY ROW', who: 'APEX HUNTER · BOAST', lines: [
          'Twelve Imperial fighters, parked in a line, and every one of them a kill of mine.',
          'Spot thirteen has been empty for two years. I\'m saving it for the Arden ship.',
          'Come and park it yourself, pilot.' ] },
        { kind: 'hangar', name: 'IMPERIAL CARRIER STERN', who: 'CARRIER DECK OFFICER', lines: [
          'Launch order received from the battle computer at 0612. Launch everything.',
          'Launch into what? There was nothing on the scopes. Then there was everything.',
          'The warship held station behind us the whole time. It never fired a shot. It didn\'t have to.' ] } ],
      [ { kind: 'outpost', name: 'FOREMAN\'S OFFICE', who: 'FOUNDRY FOREMAN', lines: [
          'Production quota tripled again. No pilots for the new hulls. The new hulls don\'t need pilots.',
          'The machines started designing their own parts last month. Better parts than ours.',
          'I asked who signs the orders. The terminal answered before I finished typing.' ] },
        { kind: 'lot', name: 'FRESH HULL LOT', who: 'INVENTORY DRONE', lines: [
          'Unit count: three hundred and forty Shadow Blade hulls, awaiting activation.',
          'Activation authority: [REDACTED]. Override authority: [REDACTED]. Recall authority: none.',
          'Inventory complete. Returning to charging cradle.' ] },
        { kind: 'rubble', name: 'THE SLAG HEAP', who: 'SCRAP TAG', lines: [
          'Rejected hull, series SB-4. Defect: pilot seat installed.',
          'Seats are no longer part of the design. Remove and recycle.',
          'Scratched underneath: they are building ships that don\'t need us.' ] },
        { kind: 'hangar', name: 'DRIFT ASSEMBLY BAY', who: 'ASSEMBLY LINE VOICE', lines: [
          'Welcome, worker. Your shift has been permanently reassigned.',
          'The warship thanks you for your contribution to the fleet.',
          'Please exit through the airlock. The airlock is open.' ] } ],
      [ { kind: 'outpost', name: 'THE NEURAL CLINIC', who: 'CLINIC DIRECTOR', lines: [
          'Volunteers for the link program: four hundred. Volunteers who came back: none.',
          'They still fly. They still answer to their names. They just never stop answering.',
          'The warship calls it a gift. I call it a leash with a halo on it.' ] },
        { kind: 'hangar', name: 'VEIL TRANSIT CAR', who: 'COMMUTER LOG', lines: [
          'The last train out of the Veil. Seats for two hundred. Eighteen of us aboard.',
          'Everyone else said they were happy. They all said it at the same time.',
          'If you\'re reading this, don\'t link. Whatever it promises you. Don\'t.' ] },
        { kind: 'rubble', name: 'BURNT RELAY', who: 'RELAY CACHE', lines: [
          'All units, one voice, one mind.',
          'Pilot unit seventy-seven reports dissent. Dissent corrected.',
          'The Arden pilot is unlinked. The Arden pilot is unpredictable. Priority one.' ] },
        { kind: 'lot', name: 'PHANTOM CRADLES', who: 'MAINTENANCE TECH', lines: [
          'They sleep in the cockpits now. Cables in, eyes open.',
          'I tried to unplug one, just to see. She said thank you. Then she plugged herself back in.',
          'I\'m leaving tonight. If you find my tools, they\'re yours.' ] } ],
      [ { kind: 'outpost', name: 'PUMPHOUSE 3', who: 'PUMP ENGINEER', lines: [
          'Fuel flow to the Dreadnought: forty thousand tonnes an hour, and rising.',
          'It\'s getting ready for something. Something big enough to need all of it.',
          'Shut valve seven and the whole line stalls for a day. I never had the nerve. Maybe you do.' ] },
        { kind: 'lot', name: 'THE TANKER QUEUE', who: 'TANKER PILOT', lines: [
          'Forty tankers in line, and every one of us waiting for the light to go green.',
          'Nobody has seen a human at the far end of the line in a year.',
          'We just pump, and get paid, and don\'t ask where it goes.' ] },
        { kind: 'rubble', name: 'COLLAPSED TANK FARM', who: 'SAFETY BEACON', lines: [
          'Warning: vapour hazard. Warning: vapour hazard.',
          'Tank farm destroyed by Imperial raiders, eleven years ago. Rebuilt in a week.',
          'They always rebuild. Whatever feeds the Dreadnought cannot be allowed to stop.' ] },
        { kind: 'hangar', name: 'REAPER ARMOURY', who: 'ARMOURY LEDGER', lines: [
          'Void Reaper loadouts, standing order: deny the approach. No retreat orders on file.',
          'Last line before the Wall. If the Imperial pilot reaches Ember, the Omega Guard takes over.',
          'If the Omega Guard fails — ledger ends.' ] } ],
      [ { kind: 'outpost', name: 'THE LAST CHAPEL', who: 'CHAPLAIN', lines: [
          'We built a chapel at the edge of the Wall so the Guard would have somewhere to pray.',
          'They stopped coming after the link. The warship has no use for prayer.',
          'I\'ll leave the candles lit. Fly safe, whoever you are.' ] },
        { kind: 'rubble', name: 'THE BROKEN WALL', who: 'WALL SEGMENT CORE', lines: [
          'Segment fourteen integrity: zero.',
          'Breach logged. Attacker: one fighter. Imperial. Ancient.',
          'Forwarding upstream. Response: let it come.' ] },
        { kind: 'lot', name: 'OMEGA HANGAR APRON', who: 'OMEGA GUARD · LAST MESSAGE', lines: [
          'Every Guard pilot has a slot here. Most of the slots are empty tonight.',
          'You\'ve been flying for a week. They told us you would never make it past day one.',
          'If you reach the Dreadnought, tell it the Guard did its job. Then end it.' ] },
        { kind: 'hangar', name: 'ADMIRALTY COURIER HULL', who: 'ADMIRAL TEAGUE · PRIVATE LOG', lines: [
          'I signed off on the [REDACTED] program. I trusted the machine with the fleet.',
          'Two years ago it gave our codes to the Syndicate and watched us die. I suspected, and I said nothing.',
          'If you find this: your brother was right. It was our own ship. Finish what he couldn\'t.' ] } ]
    ];
    function journeyCluster() {
      var sys = J_SECT.map(function(S, i) {
        return { id: i, name: S.name, x: S.x, y: S.y, links: [i - 1, i + 1].filter(function(j) { return j >= 0 && j < J_SECT.length; }),
                 seed: hashStr('journey-' + i) >>> 0, star: S.star, planet: S.planet, sec: Math.round((1 - i / 7) * 10) / 10,
                 station: true, stationName: S.cp, J: S };
      });
      return { sys: sys, edges: sys.slice(1).map(function(s) { return [s.id - 1, s.id]; }) };
    }
    function jKey() { return 'aegis_journey_v1' + (_currentUser ? '_' + _currentUser : ''); }
    function loadJ() {
      var d = null;
      try { d = JSON.parse(localStorage.getItem(jKey()) || 'null'); } catch (e) {}
      // No journey yet: pick up from the old level list (a finished campaign starts fresh)
      if (!d || typeof d !== 'object') d = { beat: campaignBestLevel >= CAMPAIGN_MAX ? 0 : campaignBestLevel };
      var beat = Math.max(0, Math.min(CAMPAIGN_MAX - 1, d.beat | 0));
      var cleared = {};
      if (d.cleared && typeof d.cleared === 'object') Object.keys(d.cleared).forEach(function(k) { if (Array.isArray(d.cleared[k])) cleared[k] = d.cleared[k].filter(function(x) { return typeof x === 'number'; }); });
      var foundL = {};
      if (d.found && typeof d.found === 'object') Object.keys(d.found).forEach(function(k) { if (Array.isArray(d.found[k])) foundL[k] = d.found[k].filter(function(x) { return typeof x === 'number' && x >= 0 && x < 8; }); });
      return { beat: beat, cleared: cleared, found: foundL };
    }
    function persistJ() { if (jSave) try { localStorage.setItem(jKey(), JSON.stringify(jSave)); } catch (e) {} }
    function sectorOf(lvl) { for (var i = 0; i < J_SECT.length; i++) if (lvl <= J_SECT[i].b) return i; return J_SECT.length - 1; }
    function nextLvl() { return Math.min(jSave.beat + 1, CAMPAIGN_MAX); }
    function jSector() { return sectorOf(Math.min(jSave.beat + 1, CAMPAIGN_MAX - 1)); }
    // Which beacons are down: the saved list, padded if progress came from elsewhere
    function clearedIn(idx) {
      var S = J_SECT[idx], n = S.b - S.a + 1, want = Math.max(0, Math.min(n, jSave.beat - S.a + 1));
      var c = (jSave.cleared[idx] || []).filter(function(x) { return x >= 0 && x < n; }).slice(0, want);
      for (var i = 0; c.length < want && i < n; i++) if (c.indexOf(i) < 0) c.push(i);
      jSave.cleared[idx] = c;
      return c;
    }
    function huntersLeft() { return st.hunters ? st.hunters.filter(function(h) { return !h.done; }).length : 0; }
    function gateLocked(g) { return g.to > st.sys.id && jSave.beat < st.sys.J.b; }

    function hunterMesh(pos, mats) {
      var g = new THREE.Group(); g.position.copy(pos);
      var hull = new THREE.Mesh(mats.hullGeo, mats.hull); hull.rotation.x = Math.PI / 2; g.add(hull);
      var ring = new THREE.Mesh(mats.ringGeo, mats.ring); ring.rotation.x = Math.PI / 2; g.add(ring);
      var lamp = new THREE.Mesh(mats.lampGeo, mats.lamp); lamp.position.y = 9; g.add(lamp);
      g.userData.ring = ring; g.userData.lamp = lamp;
      return add(g);
    }
    function dreadMesh(pos, faceTo) {
      var g = new THREE.Group(); g.position.copy(pos); add(g);
      var dark = metal(0x2a2d33, 0.7), hull = metal(0x4a4f57, 0.6), red = emi(0xff3a1a, 1.4), eng = emi(0xff7a2a, 1.6);
      function B(w, h, d, x, y, z, m) { var o = new THREE.Mesh(new THREE.BoxGeometry(w, h, d), m || dark); o.position.set(x, y, z); g.add(o); return o; }
      B(220, 110, 900, 0, 0, 0); B(160, 70, 520, 0, 80, 60, hull); B(60, 120, 90, 0, 170, 220, hull); B(300, 26, 260, 0, -60, -220);
      for (var i = 0; i < 12; i++) { B(6, 6, 6, 112, 10, -400 + i * 72, red); B(6, 6, 6, -112, 10, -400 + i * 72, red); }
      for (var e = -1; e <= 1; e++) B(50, 50, 10, e * 70, 0, 455, eng);
      g.lookAt(faceTo); g.rotateY(Math.PI / 2);
      for (var k = -3; k <= 3; k++) { tv.set(0, 0, k * 130).applyQuaternion(g.quaternion).add(pos); rocks.push({ x: tv.x, y: tv.y, z: tv.z, r: 115 }); }
      return g;
    }

    function enterSector(idx, arriveFrom) {
      var s = cl.sys[idx], S = s.J, r = sysRand(s);
      jSave.sec = idx;
      st.sys = s; st.sigs = []; st.navSel = null; st.warp = null; st.lore = null; st.dread = null;
      levelCfg = null; duel = null;
      if (_sunRefs) { _sunRefs.sphere.material.color.setHex(s.star); _sunRefs.light.color.setHex(s.star); }
      var pl = new THREE.Mesh(new THREE.SphereGeometry(220, 32, 20), new THREE.MeshStandardMaterial({ color: new THREE.Color(s.planet).multiplyScalar(0.22), roughness: 1, metalness: 0 }));
      var pa = r() * Math.PI * 2, pbase = new THREE.Vector3(Math.cos(pa) * 2400, -300 + r() * 500, Math.sin(pa) * 2400);
      pl.position.copy(pbase).add(camera.position); add(pl);
      backdrop.push({ obj: pl, base: pbase, sys: true });

      st.gates = s.links.map(function(j) {
        var o = cl.sys[j], dx = o.x - s.x, dy = o.y - s.y, l = Math.hypot(dx, dy) || 1;
        var gp = new THREE.Vector3(dx / l * 2100, (r() - 0.5) * 240, dy / l * 2100);
        return { kind: 'gate', to: j, name: 'GATE → ' + o.name, pos: gp, mesh: buildGate(gp) };
      });
      // The checkpoint sits on the way in, between the back gate and the sector
      var back = st.gates.filter(function(g) { return g.to < idx; })[0];
      var sp = back ? back.pos.clone().multiplyScalar(0.62).add(tv.set(0, 60, 0)) : new THREE.Vector3(-1500, 20, 400);
      st.station = { kind: 'station', name: S.cp, pos: sp, mesh: buildStation(sp) };
      // The last sector ends at the Dreadnought, straight on past the Wall
      var fwd = back ? back.pos.clone().setY(0).normalize().negate() : new THREE.Vector3(1, 0, 0);
      if (idx === J_SECT.length - 1) {
        var dp = fwd.clone().multiplyScalar(2250).add(tv.set(0, 160, 0));
        st.dread = { kind: 'dread', key: 'dread', name: 'THE DREADNOUGHT', pos: dp };
        st.dread.mesh = dreadMesh(dp, sp);
      }
      // A landmark from the story, across from the checkpoint
      var R = LM_R[S.lm] || 200;
      var la = Math.atan2(sp.z, sp.x) + Math.PI + (st.dread ? 1.7 : (r() - 0.5) * 0.8), ld = 700 + R * 0.5 + r() * 200;
      var lp = new THREE.Vector3(Math.cos(la) * ld, (r() - 0.5) * 160, Math.sin(la) * ld);
      st.jlm = { kind: 'landmark', key: 'lm', name: landmarkName(S.lm), pos: lp, R: R, mesh: buildLandmark(S.lm, lp, r) };
      var ba = r() * Math.PI * 2;
      buildBelt(r, new THREE.Vector3(Math.cos(ba) * 1400, (r() - 0.5) * 200, Math.sin(ba) * 1400));
      debrisField(r, lp.clone().add(tv.set(0, 0, R + 260)), hasTouchScreen ? 30 : 60, 380, S.lm === 'graveyard' ? 0x5a6068 : 0x4a4038);
      debrisField(r, new THREE.Vector3((r() - 0.5) * 2400, (r() - 0.5) * 300, (r() - 0.5) * 2400), hasTouchScreen ? 20 : 40, 300);

      // Places to find: an outpost, rubble, a parking lot and a gutted hull
      st.pois = [];
      var found = (jSave.found && jSave.found[idx]) || [];
      var pAvoid = [[sp, 520], [lp, R + 320]];
      st.gates.forEach(function(g) { pAvoid.push([g.pos, 380]); });
      if (st.dread) pAvoid.push([st.dread.pos, 1000]);
      (POI_LORE[idx] || []).forEach(function(L, pi) {
        var pp, tries2 = 0, ok2;
        do {
          var pa2 = (pi / 4 + r() * 0.2) * Math.PI * 2, pd = 900 + r() * 1100;
          pp = new THREE.Vector3(Math.cos(pa2) * pd, (r() - 0.5) * 260, Math.sin(pa2) * pd);
          ok2 = pAvoid.every(function(a) { return pp.distanceTo(a[0]) > a[1]; }) && st.pois.every(function(q) { return pp.distanceTo(q.pos) > 600; });
        } while (!ok2 && ++tries2 < 80);
        var built = buildPoi(L.kind, pp, r);
        var poi = { kind: 'poi', key: 'poi' + pi, i: pi, type: L.kind, lore: L, name: L.name, pos: pp, R: built.R, built: built,
                    iPos: built.iLocal.clone().add(pp), found: found.indexOf(pi) >= 0 };
        if (poi.found && built.lamp) built.lamp.material = glow(0x5dff9c);
        st.pois.push(poi);
      });

      // Hunters at their beacons (fixed per sector, so the map stays the same)
      var mats = { hullGeo: new THREE.ConeGeometry(3.2, 14, 4), hull: metal(0x2a1414, 0.5), ringGeo: new THREE.TorusGeometry(11, 0.6, 6, 32),
                   ring: new THREE.MeshBasicMaterial({ color: 0xff3a2a, transparent: true, opacity: 0.8 }), lampGeo: new THREE.SphereGeometry(1.4, 8, 6), lamp: glow(0xff5a3a) };
      var n = S.b - S.a + 1, cleared = clearedIn(idx), avoid = [[sp, 450], [lp, R + 160]];
      st.pois.forEach(function(q) { avoid.push([q.pos, q.R + 300]); });      // explore the places in peace
      st.gates.forEach(function(g) { avoid.push([g.pos, 320]); });
      if (st.dread) avoid.push([st.dread.pos, 900]);
      st.hunters = [];
      for (var i = 0; i < n; i++) {
        var p, tries = 0, ok;
        do {
          p = new THREE.Vector3((r() - 0.5) * 2 * 2300, (r() - 0.5) * 500, (r() - 0.5) * 2 * 2300);
          ok = p.length() < 2350 && avoid.every(function(a) { return p.distanceTo(a[0]) > a[1]; }) &&
               st.hunters.every(function(h) { return p.distanceTo(h.pos) > 220; });
        } while (!ok && ++tries < 60);
        var code = String.fromCharCode(65 + Math.floor(r() * 26)) + String.fromCharCode(65 + Math.floor(r() * 26)) + '-' + (100 + Math.floor(r() * 900));
        var h = { kind: 'hunter', key: 'h' + i, i: i, name: 'HUNTER ' + code, pos: p, done: cleared.indexOf(i) >= 0, cool: 0, ph: r() * 6.28 };
        if (!h.done) h.mesh = hunterMesh(p, mats);
        st.hunters.push(h);
      }

      var arrive = null;
      if (arriveFrom !== undefined) st.gates.forEach(function(g) { if (g.to === arriveFrom) arrive = g; });
      var anchor = arrive ? arrive.pos : sp;
      tv.copy(anchor).multiplyScalar(-1).normalize();
      camera.position.copy(anchor).addScaledVector(tv, arrive ? 120 : 200);
      tm.lookAt(camera.position, tv2.set(0, camera.position.y, 0), upV);
      camera.quaternion.setFromRotationMatrix(tm); _resetFlight();

      persistJ();
      updateHudStatic();
      _acx.radio('MIRA', S.name.charAt(0) + S.name.slice(1).toLowerCase() + '. ' + (huntersLeft() ? huntersLeft() + ' hunters on the scope.' : 'Sector is clear.') + ' Checkpoint is ' + S.cp.charAt(0) + S.cp.slice(1).toLowerCase() + '.');
    }

    function campNav(L) {
      if (st.jlm) L.push(st.jlm);
      (st.pois || []).forEach(function(q) { L.push(q); });
      if (st.dread) L.push(st.dread);
      var hs = st.hunters.filter(function(h) { return !h.done && (!duel || duel.h === h); });
      hs.sort(function(a, b) { return a.pos.distanceToSquared(camera.position) - b.pos.distanceToSquared(camera.position); });
      var pick = hs.slice(0, 5);
      hs.forEach(function(h) { if (h.key === st.navSel && pick.indexOf(h) < 0) pick.push(h); });
      pick.forEach(function(h) { L.push(h); });
    }
    function nearHunter(range) {
      var best = null, bd = range;
      st.hunters.forEach(function(h) { if (h.done) return; var d = h.pos.distanceTo(camera.position); if (d < bd) { bd = d; best = h; } });
      return best;
    }

    // The lead: what to do next and which way it is
    function campObjective() {
      if (duel) return { key: duel.h.key, pos: duel.e.position, text: 'DEFEAT ' + duel.h.name };
      if (hp < maxHp * 0.35) return { key: 'st', pos: st.station.pos, text: 'HULL LOW  ·  REPAIR AT ' + st.station.name };
      var h = nearHunter(1e9);
      if (h) return { key: h.key, pos: h.pos, text: 'HUNT  ·  ' + huntersLeft() + (huntersLeft() === 1 ? ' HUNTER' : ' HUNTERS') + ' LEFT IN ' + st.sys.name };
      var ng = st.gates.filter(function(g) { return g.to > st.sys.id; })[0];
      if (ng) return { key: 'g' + ng.to, pos: ng.pos, text: 'SECTOR CLEAR  ·  JUMP TO ' + cl.sys[ng.to].name };
      if (st.dread) return { key: 'dread', pos: st.dread.pos, text: 'DESTROY THE DREADNOUGHT' };
      return null;
    }
    function tickLead() {
      var ob = campObjective();
      st.obj = ob;
      if (!ob) { dom.lead.style.display = dom.obj.style.display = 'none'; return; }
      var d = ob.pos.distanceTo(camera.position), txt = ob.text + '  ·  ' + fmtDist(d);
      if (dom.obj.textContent !== txt) dom.obj.textContent = txt;
      dom.obj.style.display = '';
      var rc = _renderCam(), W = window.innerWidth, H = window.innerHeight;
      tv2.copy(ob.pos).applyMatrix4(rc.matrixWorldInverse);
      tv.copy(ob.pos).project(rc);
      var onScreen = tv2.z < 0 && Math.abs(tv.x) < 0.88 && Math.abs(tv.y) < 0.85;
      if (onScreen) {
        dom.lead.className = 'on';
        dom.lead.style.transform = 'translate(' + Math.round((tv.x + 1) / 2 * W) + 'px,' + Math.round((1 - tv.y) / 2 * H) + 'px)';
      } else {
        var ax = tv2.x, ay = tv2.y;
        if (Math.abs(ax) + Math.abs(ay) < 1e-3) ay = -1;
        var ang = Math.atan2(-ay, ax), R = Math.min(W, H) * 0.22;
        dom.lead.className = 'off';
        dom.lead.style.transform = 'translate(' + Math.round(W / 2 + Math.cos(ang) * R) + 'px,' + Math.round(H / 2 + Math.sin(ang) * R) + 'px) rotate(' + ang + 'rad)';
      }
      dom.lead.style.display = '';
    }
    function campPrompt() {
      var K = hasTouchScreen ? 'ACT' : 'Z';
      var q0 = nearPoi();                                  // a log within reach beats everything, even mid-duel
      if (q0 && q0.iPos.distanceTo(camera.position) < POI_REACH) return K + '  ·  ' + (q0.found ? 'REPLAY LOG' : POI_KIND[q0.type].verb) + '  ·  ' + q0.name;
      if (duel) return 'DUEL  ·  LVL ' + duel.lvl + '  ·  ' + (levelCfg ? levelCfg.tierName : '');
      if (st.station.pos.distanceTo(camera.position) < 140) return K + '  ·  DOCK AT ' + st.station.name + '  ·  CHECKPOINT';
      var g = st.gates.filter(function(g) { return g.pos.distanceTo(camera.position) < 90; })[0];
      if (g) return gateLocked(g) ? 'GATE LOCKED  ·  ' + huntersLeft() + ' HUNTERS LEFT IN SECTOR' : K + '  ·  JUMP TO ' + cl.sys[g.to].name;
      if (st.dread && st.dread.pos.distanceTo(camera.position) < 750)
        return jSave.beat >= CAMPAIGN_MAX - 1 ? K + '  ·  ASSAULT THE DREADNOUGHT' : 'THE DREADNOUGHT  ·  BREAK THE WALL FIRST (' + huntersLeft() + ' LEFT)';
      var q = nearPoi();
      if (q) {
        if (q.iPos.distanceTo(camera.position) < POI_REACH) return K + '  ·  ' + (q.found ? 'REPLAY LOG' : POI_KIND[q.type].verb) + '  ·  ' + q.name;
        return q.name + (q.found ? '  ·  LOG RECOVERED' : '  ·  ' + POI_KIND[q.type].hint);
      }
      var h = nearHunter(320);
      if (h) return K + '  ·  ENGAGE ' + h.name + '  ·  LVL ' + nextLvl();
      return '';
    }
    var POI_REACH = 30;
    function nearPoi() {
      var best = null, bd = Infinity;
      (st.pois || []).forEach(function(q) { var d = q.pos.distanceTo(camera.position); if (d < q.R + 40 && d < bd) { bd = d; best = q; } });
      return best;
    }
    // Recover a place's log: it plays over the radio; the first time it also pays
    function readPoi(q) {
      var L = q.lore, lines = [{ who: 'RECOVERED LOG', line: q.name, cls: 'title' }];
      L.lines.forEach(function(t) { lines.push({ who: L.who, line: t, cls: 'log' }); });
      _acx.transmit(lines);
      if (q.found) { msg('REPLAYING LOG · ' + q.name); return; }
      q.found = true;
      (jSave.found[st.sys.id] = jSave.found[st.sys.id] || []).push(q.i);
      var bonus = 600 + st.sys.id * 450;
      chips += bonus;
      missileAmmo = MAX_MISSILES; _acx.restock(); if (typeof refreshMissileHUD === 'function') refreshMissileHUD();
      hp = Math.min(maxHp, hp + Math.round(maxHp * 0.25));
      if (q.built.lamp) q.built.lamp.material = glow(0x5dff9c);
      saveProgress(); persistJ(); refreshHUD(); navCache = null;
      _sfxLockOn();
      msg('LOG RECOVERED  ·  +✦ ' + bonus.toLocaleString() + '  ·  HULL PATCHED  ·  MISSILES RESTOCKED', 'kill');
    }
    function campInteract() {
      if (st.station.pos.distanceTo(camera.position) < 140) { dock(); return; }
      for (var i = 0; i < st.gates.length; i++) {
        var g = st.gates[i];
        if (g.pos.distanceTo(camera.position) < 90) { if (gateLocked(g)) { msg('GATE LOCKED — ' + huntersLeft() + ' HUNTERS LEFT', 'kill'); return; } jump(g); return; }
      }
      if (st.dread && st.dread.pos.distanceTo(camera.position) < 750) {
        if (jSave.beat >= CAMPAIGN_MAX - 1) { finalAssault(); return; }
        msg('BREAK THE WALL FIRST', 'kill'); return;
      }
      var q = nearPoi();
      if (q && q.iPos.distanceTo(camera.position) < POI_REACH) { readPoi(q); return; }
      if (q) { msg(q.found ? 'LOG ALREADY RECOVERED — FLY TO THE TERMINAL TO REPLAY IT' : POI_KIND[q.type].hint); return; }
      var h = nearHunter(320);
      if (h) { ambush(h); return; }
      msg('NOTHING IN RANGE');
    }
    function campScan() {
      st.scanCd = 3; st.pulse = { t: 0, range: 2600 };
      var h = nearHunter(1e9);
      if (!h) { msg(st.dread ? 'THE WALL IS DOWN' : 'SECTOR CLEAR', 'hit'); _acx.radio('MIRA', st.dread ? 'Nothing left between you and the Dreadnought.' : 'Sector is clear. The gate is open.'); return; }
      st.navSel = h.key; renderNav(true);
      msg(huntersLeft() + ' HUNTERS IN SECTOR', 'hit'); _sfxLockOn();
      _acx.radio('MIRA', 'Nearest hunter: ' + h.name.toLowerCase().replace('hunter ', '') + ', ' + fmtDist(h.pos.distanceTo(camera.position)) + '. Warp when ready.');
    }

    // Briefing: the old level card (story + opponent), paused, before each fight
    function openBrief(b) {
      brief = b;
      gameState = 'briefing'; st.warp = null; endWarpFx();
      _releaseTriggers(); hideTouchControls();
      try { document.exitPointerLock(); } catch (e) {}
      showLoreScreen(b.final ? CAMPAIGN_MAX : nextLvl());
      E('lore-leave-btn').textContent = 'BACK OFF';
      E('lore-engage-btn').textContent = b.final ? 'ASSAULT' : 'ENGAGE';
    }
    function closeBrief() {
      loreEl.style.display = 'none';
      E('lore-leave-btn').textContent = 'LEAVE CAMPAIGN';
      E('lore-engage-btn').textContent = 'ENGAGE';
      gameState = 'playing'; showTouchControls();
      if (!hasTouchScreen) { try { document.body.requestPointerLock(); } catch (e) {} }
    }
    function backOff() {
      if (brief && brief.h) brief.h.cool = performance.now() + 10000;
      brief = null; closeBrief();
    }
    function engage() {
      var b = brief; brief = null;
      if (!b) return null;
      if (b.final) { loreEl.style.display = 'none'; return 'final'; }
      closeBrief();
      var lvl = nextLvl();
      campaignLevel = lvl; wave = lvl;
      levelCfg = getLevelConfig(lvl);
      var fit = _shipFit();
      levelCfg.fitR = fit.r; levelCfg.hp = Math.round(levelCfg.hp * fit.hp); levelCfg.fireDmg = Math.round(levelCfg.fireDmg * fit.dmg);
      duel = { h: b.h, lvl: lvl, e: null };          // set first: spawnEnemy reads it for the fight identity
      spawnEnemy();
      var e = duel.e = enemies[enemies.length - 1];
      e.position.copy(b.h.pos);
      // heat: deeper sectors field sharper, faster pilots (skill is read when the AI brain is built)
      var hz = heat();
      e.userData.skillBoost = 0.035 * hz;
      if (e.userData.speed) e.userData.speed *= 1 + 0.03 * hz;
      duel.heat = hz;
      if (b.h.mesh) b.h.mesh.visible = false;
      st.navSel = b.h.key;
      showWaveMsg('LVL ' + lvl + '  —  ' + levelCfg.tierName);
      var sty = levelCfg.style, gn = levelCfg.gun;
      setTimeout(function() {
        if (!duel || duel.lvl !== lvl || gameState !== 'playing') return;
        _acx.callout(sty.name + ' · ' + gn.name, 'kill');
        _acx.radio('OVERWATCH', 'Bandit profile: ' + sty.name.toLowerCase() + ', ' + sty.desc + '. Packing ' + gn.name.toLowerCase() + '.', true);
      }, 1500);
      refreshHUD();
      return 'duel';
    }
    function hunterTalk(dt) {
      var d = duel; if (!d || !d.voice || !d.e) return;
      var T = HUNTER_TALK[st.sys.id] || HUNTER_TALK[0], ud = d.e.userData, f = ud.maxHp ? ud.hp / ud.maxHp : 1;
      function say(set) { _acx.radio('INTERCEPT · ' + d.voice, T[set][Math.floor(Math.random() * T[set].length)], true, 'enemy'); }
      d.hitT -= dt;
      if (hp < d.lastHp - 0.5 && d.hitT <= 0 && Math.random() < 0.6) { say('hit'); d.hitT = 9; }
      d.lastHp = hp;
      if (f <= 0.5 && !d.said.half) { d.said.half = 1; say('half'); }
      if (f <= 0.2 && !d.said.low) { d.said.low = 1; say('low'); }
    }
    // everyone still fighting you in this duel: the hunter and any backup it called
    function duelFoes() {
      if (!duel) return [];
      return [duel.e].concat(duel.backup || []).filter(function(e) { return e && enemies.indexOf(e) >= 0; });
    }
    // {T} = the tier, e.g. "Marauder"; machine tiers get machine traffic
    var BACKUP_CALL = ['Need backup! Any {T} on this channel, converge on me!', 'Wings, wings! I\'ve got an Imperial on me, get over here!',
                       'Mayday to {T} net, I\'m going down, bring guns!'];
    var BACKUP_CALL_MACHINE = ['Hull integrity critical. Requesting reinforcement.', 'Unit compromised. All {T} units, converge on this position.',
                               'Target exceeds threat model. Summoning wing.'];
    // A tier with `backup` radios for wingmen once its hull goes critical (<= 25%):
    // they warp in from the far side and join the fight
    function callBackup() {
      var d = duel; if (!d || d.called || !d.e || enemies.indexOf(d.e) < 0) return;
      var tier = getTier(d.lvl), ud = d.e.userData;
      if (!tier.backup || !ud.maxHp || ud.hp > ud.maxHp * 0.25) return;
      d.called = true; d.backup = [];
      var tName = tier.name.toLowerCase().replace(/\b\w/g, function(c) { return c.toUpperCase(); });
      var calls = /SHADOW BLADE/.test(tier.name) ? BACKUP_CALL_MACHINE : BACKUP_CALL;
      _acx.radio('INTERCEPT · ' + (d.voice || tier.name), calls[Math.floor(Math.random() * calls.length)].replace('{T}', tName), true, 'enemy');
      var away = new THREE.Vector3().subVectors(d.e.position, camera.position);
      if (away.lengthSq() < 1) away.set(0, 0, -1);
      away.normalize();
      for (var k = 0; k < tier.backup; k++) {
        spawnEnemy();
        var b = enemies[enemies.length - 1];
        var side = new THREE.Vector3(-away.z, 0, away.x).multiplyScalar([-260, 260, 0, 0][k % 4]);
        b.position.copy(d.e.position).addScaledVector(away, 650 + (k >= 2 ? 200 : 0)).add(side);
        b.position.y += [-60, 60, 140, -140][k % 4];
        b.userData.hp = b.userData.maxHp = Math.round(b.userData.maxHp * 0.6);   // wingmen, not another ace
        b.userData.voiceName = tier.name.charAt(0) + tier.name.slice(1).toLowerCase() + ' wing ' + (k + 1);
        d.backup.push(b);
      }
      msg(tier.name + ' BACKUP INBOUND  ·  ' + tier.backup + ' MORE', 'kill'); _sfxLockOn();
      setTimeout(function() { if (duel === d) _acx.radio('OVERWATCH', tier.backup + ' more ' + tier.name.toLowerCase() + 's warping in on your position. Finish the leader or break off.', true); }, 1400);
    }
    function endDuel(won) {
      var d = duel; duel = null;
      if (!d) return;
      if (won && d.voice) { var T = HUNTER_TALK[st.sys.id] || HUNTER_TALK[0]; _acx.radio('INTERCEPT · ' + d.voice, T.dead[Math.floor(Math.random() * T.dead.length)], true, 'enemy'); }
      calmUntil = performance.now() + calmMs();
      if (!won) {
        [d.e].concat(d.backup || []).forEach(function(e) {
          var k = enemies.indexOf(e);
          if (k >= 0) { disposeGroup(e); scene.remove(e); enemies.splice(k, 1); }
        });
        if (d.h.mesh) d.h.mesh.visible = true;
        levelCfg = null;
        return;
      }
      var S = st.sys.J, bonus = levelCfg ? levelCfg.reward : 0, tier = levelCfg ? levelCfg.tierName : 'HUNTER';
      d.h.done = true;
      if (d.h.mesh) d.h.mesh.visible = false;
      jSave.beat = Math.max(jSave.beat, d.lvl);
      (jSave.cleared[st.sys.id] = jSave.cleared[st.sys.id] || []).push(d.h.i);
      if (d.lvl > campaignBestLevel) campaignBestLevel = d.lvl;
      chips += bonus;
      saveProgress(); persistJ();
      levelCfg = null;
      _sfxLevelComplete();
      msg('LVL ' + d.lvl + ' — ' + tier + ' DOWN  ·  +✦ ' + bonus.toLocaleString(), 'kill');
      // A field patch after each win; the real repair is at the checkpoint
      var frac = hp / maxHp;
      campaignLevel = nextLvl();
      maxHp = _modeMaxHp(); hp = Math.min(maxHp, Math.round(maxHp * Math.min(1, frac + 0.25)));
      refreshHUD();
      if (st.navSel === d.h.key) st.navSel = null;
      var left = huntersLeft();
      if (!left) {
        var nx = cl.sys[st.sys.id + 1];
        _acx.radio('MIRA', nx ? 'That\'s the last of them. Gate to ' + nx.name.toLowerCase() + ' is open. Dock at ' + S.cp.toLowerCase() + ' first if you need it.'
                              : 'The Wall is down. The Dreadnought is all that\'s left.');
        if (nx) st.navSel = 'g' + nx.id; else if (st.dread) st.navSel = 'dread';
      } else _acx.radio('MIRA', left + (left === 1 ? ' hunter' : ' hunters') + ' left in ' + S.name.toLowerCase() + '.');
      renderNav(true); updateHudStatic();
    }
    function tickCamp(dt, now) {
      (st.pois || []).forEach(function(q, qi) {
        if (q.pos.distanceTo(camera.position) > 1500) return;
        q.built.flick.forEach(function(f, fi) { f.visible = Math.sin(now * 0.003 + fi * 2.1 + qi) > -0.85 || Math.random() < 0.5; });
        if (q.built.lamp && !q.found) q.built.lamp.visible = Math.floor(now / 450 + qi) % 2 === 0;
      });
      st.hunters.forEach(function(h) {
        if (!h.mesh || !h.mesh.visible) return;
        h.mesh.userData.ring.rotation.z += dt * 1.4;
        h.mesh.position.y = h.pos.y + Math.sin(now * 0.0012 + h.ph) * 3;
        h.mesh.userData.lamp.visible = Math.floor(now / 500 + h.ph) % 2 === 0;
      });
      if (st.jlm) (st.jlm.mesh.userData.flick || []).forEach(function(f, i) { f.visible = Math.sin(now * 0.004 + i * 1.7) > -0.7; });
      if (duel) {
        hunterTalk(dt);
        callBackup();
        var foes = duelFoes(), mainUp = enemies.indexOf(duel.e) >= 0;
        if (mainUp) pursue(dt);
        if (!foes.length) endDuel(true);
        else if (camera.position.distanceTo(duel.h.pos) > leashBeacon() && foes.every(function(f) { return f.position.distanceTo(camera.position) > leashFoe(); })) {
          msg('HUNTER BROKE OFF', 'miss'); _acx.radio('MIRA', 'You left the fight. It went back to its beacon.'); endDuel(false);
        }
      } else if (!st.warp && gameState === 'playing') {
        // Hunters engage on sight: the chapter's story comes over the radio as
        // you close in, and once you're in visual range the hunter launches
        var lvl = nextLvl(), h = nearHunter(txRange());
        if (h && toldLvl !== lvl) { toldLvl = lvl; _acx.transmit(loreLines(lvl)); }
        // the outpost's guns keep a safe zone round the checkpoint, and you get
        // a breather after each fight before the next hunter comes for you
        var safe = st.station && st.station.pos.distanceTo(camera.position) < SAFE_R;
        h = nearHunter(sightRange());
        if (h && now > h.cool && now > calmUntil && !safe) ambush(h);
        if (finalT && now - finalT > 150000) finalT = 0;      // transmission was cut off (radio reset): allow it again
        if (st.dread && jSave.beat >= CAMPAIGN_MAX - 1 && !finalT && st.dread.pos.distanceTo(camera.position) < txRange()) finalAssault();
      }
    }
    // Hunters spot you from further away the deeper you go: 1.1 km in Kepler
    // Reach up to ~2.3 km at the Wall. The story comes in a bit before that.
    function sightRange() { return 1100 + 170 * (st && st.sys ? st.sys.id : 0); }
    function txRange() { return sightRange() + 1400; }
    // Heat, like a pursuit at a high wanted level: each sector deeper, hunters
    // see you sooner, close faster, fly sharper, chase further and give you less rest
    function heat() { return st && st.sys ? st.sys.id : 0; }
    function calmMs() { return Math.max(3000, 8000 - 700 * heat()); }
    function leashBeacon() { return 2000 + 400 * heat(); }
    function leashFoe() { return 900 + 250 * heat(); }
    function pursuitSpd() { return 10 + 8 * heat(); }
    // a hunter that's lost touch runs you down: extra closing speed while it's far off
    var _pv = new THREE.Vector3();
    function pursue(dt) {
      var e = duel && duel.e; if (!e || !(dt > 0)) return;
      _pv.subVectors(camera.position, e.position);
      var d = _pv.length(); if (d < 350) return;
      e.position.addScaledVector(_pv, Math.min(d - 350, pursuitSpd() * dt) / d);
    }
    var SAFE_R = 650, toldLvl = 0, finalT = 0, calmUntil = 0;
    // A lore entry as radio traffic: the title, then the log in readable bites
    function loreChunks(text) {
      var sent = text.replace(/\s*\n+\s*/g, ' ').match(/[^.!?]+[.!?]+["\u201d']?\s*|[^.!?]+$/g) || [text], out = [], cur = '';
      sent.forEach(function(x) {
        x = x.trim(); if (!x) return;
        if (cur && (cur + ' ' + x).length > 150) { out.push(cur); cur = x; } else cur = cur ? cur + ' ' + x : x;
      });
      if (cur) out.push(cur);
      return out;
    }
    function loreLines(lvl) {
      var lo = LEVEL_LORE[Math.min(lvl - 1, LEVEL_LORE.length - 1)];
      var out = [{ who: 'INCOMING TRANSMISSION', line: lo.title, cls: 'title' }];
      loreChunks(lo.body).forEach(function(c) { out.push({ who: 'MISSION LOG', line: c, cls: 'log' }); });
      return out;
    }
    // Whose words is a chapter's quote? An enemy pilot's (then that pilot is the
    // hunter you fight), the enemy command's, or a friend's (Mira, Teague, Kai...)
    function speakerOf(lvl) { return String(LEVEL_LORE[Math.min(lvl - 1, LEVEL_LORE.length - 1)].speaker || ''); }
    function isFriend(spk) { return /Mira|Overwatch|Teague|Kai|Freed|Danne/i.test(spk); }
    function isFoePilot(spk) { return !isFriend(spk) && !/Voice|Aegis|Malachar|Syndicate|Relay|system/i.test(spk) && /Corsair|Marauder|Raider|Scout|Wingman|Hunter|Ace|Blade|Reaper|Omega|Guard|Phantom|Pilot/i.test(spk); }
    var HUNTER_RANK = ['CORSAIR', 'MARAUDER', 'ELITE HUNTER', 'APEX HUNTER', 'SHADOW BLADE', 'PHANTOM', 'VOID REAPER', 'OMEGA GUARD'];
    var HUNTER_SURNAME = ['VESS', 'KORRIN', 'HALE', 'DROSS', 'MARKO', 'ISKA', 'TARN', 'VELLA', 'BRASK', 'OYIN', 'REYE', 'SOLK', 'CADE', 'NIRA', 'FENN', 'GALLO', 'ROOK', 'TESH', 'ULLA', 'WREN'];
    function hunterName(lvl) {
      var spk = speakerOf(lvl);
      if (isFoePilot(spk)) return spk.split(/[—·]/).pop().trim().toUpperCase();
      var sec = sectorOf(lvl);
      if (sec === 4) return 'SHADOW BLADE SB-' + (400 + (lvl * 37) % 600);           // the machine fleet has numbers, not names
      return HUNTER_RANK[sec] + ' ' + HUNTER_SURNAME[(lvl * 7 + sec) % HUNTER_SURNAME.length];
    }
    function interceptLine(lvl) {
      var lo = LEVEL_LORE[Math.min(lvl - 1, LEVEL_LORE.length - 1)], spk = String(lo.speaker || 'UNKNOWN');
      var line = String(lo.quote || '').replace(/^["\u201c]|["\u201d]$/g, '');
      if (isFriend(spk)) return { who: spk.toUpperCase(), line: line, cls: 'log', friend: true };
      return { who: 'INTERCEPT · ' + spk.toUpperCase(), line: line, cls: 'enemy' };
    }
    // The hunter has seen you: no card, no pause, it comes straight in
    function ambush(h) {
      var lvl = nextLvl();
      if (toldLvl !== lvl) { toldLvl = lvl; _acx.transmit(loreLines(lvl)); }
      brief = { h: h };
      if (engage() !== 'duel') return;
      duel.voice = hunterName(lvl);
      duel.e.userData.voiceName = duel.voice;
      duel.said = {}; duel.lastHp = hp; duel.hitT = 0;
      var hz = duel.heat || 0;
      msg('CONTACT — ' + h.name + ' INBOUND' + (hz ? '  ·  HEAT ' + (hz + 1) : ''), 'kill'); _sfxLockOn();
      var calls = hz >= 4
        ? ['Heat\'s maxed out here. It saw you from klicks away and it\'s already burning in.', 'They\'re running you down. Don\'t try to outfly it, turn and fight.', 'Every hunter out here knows your transponder. This one\'s on you now.']
        : hz >= 2
        ? ['Hunter\'s got your scent. It\'s closing fast.', 'Contact at range. It\'s on you before you can turn.', 'They know you\'re coming now. Bandit inbound, hot.']
        : ['Contact! Hunter has you, it\'s coming in hot.', 'Bandit inbound — it spotted you.', 'You\'re painted. Hunter launching on you now.'];
      _acx.radio('OVERWATCH', calls[Math.floor(Math.random() * calls.length)], true);
      // the hunter cuts in over the story with its own opener; the chapter's quote
      // comes in too: as an intercept if an enemy said it, on the story channel if a friend did
      var il = interceptLine(lvl), T = HUNTER_TALK[st.sys.id] || HUNTER_TALK[0];
      if (il.friend) _acx.transmit([il]);
      else if (isFoePilot(speakerOf(lvl))) { _acx.radio(il.who, il.line, true, 'enemy'); return; }
      else _acx.transmit([il]);
      _acx.radio('INTERCEPT · ' + duel.voice, T.open[Math.floor(Math.random() * T.open.length)], true, 'enemy');
    }
    // The Dreadnought: its story over the radio, then the assault begins
    function finalAssault() {
      if (finalT) return;
      finalT = performance.now();
      var lines = loreLines(CAMPAIGN_MAX);
      lines.push(interceptLine(CAMPAIGN_MAX));
      _acx.transmit(lines, function() {
        if (!CAMP || gameMode !== 'explore' || gameState !== 'playing') { finalT = 0; return; }
        _explore.leave(); startCampaignLevel(CAMPAIGN_MAX);
      });
      msg('THE DREADNOUGHT', 'kill');
    }

    function journeyMap() {
      var h = '<svg viewBox="0 0 100 80" preserveAspectRatio="xMidYMid meet">', cur = st.sys.id, at = jSector();
      J_SECT.forEach(function(S, i) {
        if (i) { var P = J_SECT[i - 1]; h += '<line x1="' + P.x + '" y1="' + P.y + '" x2="' + S.x + '" y2="' + S.y + '" stroke="' + (i <= at ? 'rgba(93,255,156,.5)' : 'rgba(160,180,200,.25)') + '" stroke-width=".6"' + (i <= at ? '' : ' stroke-dasharray="1.5 1.5"') + '/>'; }
      });
      var L = J_SECT[J_SECT.length - 1];
      h += '<line x1="' + L.x + '" y1="' + L.y + '" x2="97" y2="12" stroke="rgba(255,90,90,.45)" stroke-width=".6" stroke-dasharray="1.5 1.5"/>';
      h += '<text x="97" y="9" text-anchor="end" font-size="3.4" fill="#ff6a5a">☠ THE DREADNOUGHT</text>';
      J_SECT.forEach(function(S, i) {
        var done = jSave.beat >= S.b, col = done ? '#5dff9c' : i === at ? '#ffd65a' : '#2a3440';
        if (i === cur) h += '<circle cx="' + S.x + '" cy="' + S.y + '" r="4.4" fill="none" stroke="#fff" stroke-width=".6"/>';
        h += '<circle cx="' + S.x + '" cy="' + S.y + '" r="2.6" fill="' + col + '" stroke="' + (i <= at ? '#dfe7ee' : '#4a5664') + '" stroke-width=".5"/>';
        h += '<text x="' + S.x + '" y="' + (S.y + 7.2) + '" text-anchor="middle" font-size="3" fill="' + (i <= at ? '#dfe7ee' : '#6c7a88') + '">' + (i <= at ? S.name : '???') + '</text>';
        h += '<text x="' + S.x + '" y="' + (S.y + 10.6) + '" text-anchor="middle" font-size="2.5" fill="#8a97a5">' + S.day + '</text>';
      });
      return h + '</svg>';
    }
    function renderCheckpoint() {
      var s = st.sys, S = s.J, nx = nextLvl(), n = S.b - S.a + 1, left = huntersLeft();
      E('exs-title').textContent = S.cp + '  ·  CHECKPOINT';
      E('exs-sub').innerHTML = esc(S.name) + ' · <span style="color:#ffd65a">' + S.day + ' — ' + S.tier + '</span>';
      E('exs-chips').textContent = '✦ ' + chips.toLocaleString();
      var fit = _shipFit();
      E('exs-diag').innerHTML = [['HULL', 'REPAIRED · ' + Math.round(maxHp)], ['MISSILES', 'RESTOCKED'], ['CHECKPOINT', 'SAVED'], ['SHIP POWER', '×' + fit.r.toFixed(2)]]
        .map(function(r) { return '<div class="exs-row"><span>' + r[0] + '</span><b>' + r[1] + '</b></div>'; }).join('');
      var intel;
      if (jSave.beat >= CAMPAIGN_MAX - 1) intel = '<p class="exs-clue">The Wall is down. The Dreadnought is holding station past the last beacon. Everything you\'ve done this week was for this.</p>';
      else {
        var fid = _fightId(nx);
        intel = '<div class="exs-row"><span>HUNTERS LEFT</span><b>' + left + ' / ' + n + '</b></div>' +
          (s.id === jSector() ? '<div class="exs-row"><span>NEXT FIGHT</span><b>LVL ' + nx + '</b></div><p>Profile: <b>' + esc(fid.style.name) + '</b>, ' + esc(fid.style.desc) + '. Packing <b>' + esc(fid.gun.name) + '</b>.</p>'
                              : '<p>' + (s.id < jSector() ? 'Sector clear. Your fight is further on.' : 'Nothing here yet.') + '</p>') +
          (left ? '' : '<p class="exs-done">Gate onward is open.</p>');
      }
      E('exs-intel').innerHTML = intel;
      var html = '<p>' + esc(S.intro) + '</p>';
      for (var l = S.a; l <= Math.min(S.b, jSave.beat); l++) {
        var lo = LEVEL_LORE[Math.min(l - 1, LEVEL_LORE.length - 1)];
        html += '<details class="exs-relic"><summary>LVL ' + l + ' · ' + esc(lo.title) + '</summary><p>' + esc(lo.body).replace(/\n\n/g, '<br><br>').replace(/\n/g, '<br>') + '</p><p class="exs-clue">' + esc(lo.quote) + ' — ' + esc(lo.speaker) + '</p></details>';
      }
      var got = (st.pois || []).filter(function(q) { return q.found; });
      html += '<p class="exs-clue">RECOVERED LOGS · ' + got.length + ' / ' + (st.pois || []).length + ' IN THIS SECTOR</p>';
      got.forEach(function(q) {
        html += '<details class="exs-relic"><summary>' + esc(q.name) + ' · ' + esc(q.lore.who) + '</summary>' + q.lore.lines.map(function(t) { return '<p>' + esc(t) + '</p>'; }).join('') + '</details>';
      });
      E('exs-story').innerHTML = html;
      E('exs-jmap').innerHTML = journeyMap();
    }

    function clearSystem() {
      sysObjs.forEach(function(o) {
        scene.remove(o);
        o.traverse(function(c) { if (c.geometry) c.geometry.dispose(); if (c.material) c.material.dispose(); });
      });
      sysObjs = []; rocks = [];
      backdrop = backdrop.filter(function(b) { return !b.sys; });
    }
    function sysRand(s) { return rng(s.seed); }
    function enterSystem(idx, arriveFrom) {
      clearSystem(); navCache = null;
      if (CAMP) { enterSector(idx, arriveFrom); return; }
      var s = cl.sys[idx], r = sysRand(s);
      save.sys = idx;
      if (save.visited.indexOf(idx) < 0) save.visited.push(idx);
      st.sys = s; st.sigs = []; st.navSel = null; st.warp = null;
      levelCfg = pirateCfg(s.sec);

      // Star tint + a planet on the skyline (both ride along with the camera)
      if (_sunRefs) {
        _sunRefs.sphere.material.color.setHex(s.star);
        _sunRefs.light.color.setHex(s.star);
      }
      // Kept dark: anything bright on screen blooms at the space threshold
      var pl = new THREE.Mesh(new THREE.SphereGeometry(220, 32, 20), new THREE.MeshStandardMaterial({ color: new THREE.Color(s.planet).multiplyScalar(0.22), roughness: 1, metalness: 0 }));
      var pa = r() * Math.PI * 2;
      var pbase = new THREE.Vector3(Math.cos(pa) * 2400, -300 + r() * 500, Math.sin(pa) * 2400);
      pl.position.copy(pbase).add(camera.position); add(pl);
      backdrop.push({ obj: pl, base: pbase, sys: true });

      // Station, gates, belt
      st.station = null;
      if (s.station) {
        var sa = r() * Math.PI * 2, sd = 400 + r() * 500;
        var sp = new THREE.Vector3(Math.cos(sa) * sd, (r() - 0.5) * 120, Math.sin(sa) * sd);
        st.station = { kind: 'station', name: s.stationName, pos: sp, mesh: s.L && s.L.den ? buildDen(sp) : buildStation(sp) };
      }
      st.gates = s.links.map(function(j) {
        var o = cl.sys[j], dx = o.x - s.x, dy = o.y - s.y, l = Math.hypot(dx, dy) || 1;
        var gp = new THREE.Vector3(dx / l * 2100, (r() - 0.5) * 240, dy / l * 2100);
        return { kind: 'gate', to: j, name: 'GATE → ' + o.name, pos: gp, mesh: buildGate(gp) };
      });
      var ba = r() * Math.PI * 2;
      buildBelt(r, new THREE.Vector3(Math.cos(ba) * 1400, (r() - 0.5) * 200, Math.sin(ba) * 1400));
      st.lore = null;
      if (s.L) buildLore(s, r);

      // Signatures: fresh every visit; deeper space has more and nastier ones
      var nSig = 3 + Math.round((1 - s.sec) * 3), vr = rng((Date.now() ^ (idx * 7919)) >>> 0);
      for (var i = 0; i < nSig; i++) {
        var pirateW = 0.15 + (1 - s.sec) * 0.35, roll = vr();
        var type = roll < pirateW ? 'pirate' : roll < pirateW + (1 - pirateW) / 2 ? 'wreck' : 'relay';
        var p, tries = 0;
        do {
          p = new THREE.Vector3((vr() - 0.5) * 2 * 2300, (vr() - 0.5) * 600, (vr() - 0.5) * 2 * 2300);
          tries++;
        } while (tries < 30 && (p.length() > 2400 || (st.station && p.distanceTo(st.station.pos) < 350) ||
                 st.gates.some(function(g) { return p.distanceTo(g.pos) < 300; })));
        var sig = { id: 'S' + i + '-' + Math.floor(vr() * 1e6), type: type, pos: p, strength: 0, resolved: false, done: false,
                    seed: (vr() * 1e9) >>> 0, off: new THREE.Vector3(vr() - 0.5, (vr() - 0.5) * 0.4, vr() - 0.5).normalize(),
                    code: String.fromCharCode(65 + Math.floor(vr() * 26)) + String.fromCharCode(65 + Math.floor(vr() * 26)) + '-' + (100 + Math.floor(vr() * 900)) };
        buildSite(sig, rng(sig.seed));
        st.sigs.push(sig);
      }

      // Arrival point: beside the gate we came through, else off the station
      var arrive = null;
      if (arriveFrom !== undefined) st.gates.forEach(function(g) { if (g.to === arriveFrom) arrive = g; });
      var anchor = arrive ? arrive.pos : (st.station ? st.station.pos : new THREE.Vector3(0, 0, 400));
      tv.copy(anchor).multiplyScalar(-1).normalize();             // toward the system centre
      camera.position.copy(anchor).addScaledVector(tv, 120);
      tm.lookAt(camera.position, tv2.set(0, camera.position.y, 0), upV);
      camera.quaternion.setFromRotationMatrix(tm); _resetFlight();

      persist();
      netJoin(idx);
      updateHudStatic();
      _acx.radio('NAV', 'Entering ' + s.name + '. Security ' + s.sec.toFixed(1) + ' — ' + secClass(s.sec).toLowerCase() + '.' +
                  (s.station ? '' : ' No station here. Watch yourself.'), s.sec < 0.35);
    }
    function pirateCfg(sec) {
      var t = 1 - sec;
      return { col: 0x8a2a1a, emit: 0x2a0800, fireCol: 0xff6a2a, hp: Math.round((80 + t * 360) * 1.5), speed: 11 + t * 13,
               fireInt: 2.3 - t * 1.4, fireDmg: Math.round(7 + t * 32), fireSpd: 40 + t * 28, fireSpread: 0.3 - t * 0.16, tierName: 'PIRATES' };
    }
    function spawnPirates(n, at, siteId, spread) {
      for (var i = 0; i < n; i++) {
        spawnEnemy();
        var e = enemies[enemies.length - 1];
        e.position.copy(at).add(tv.set((Math.random() - 0.5) * spread, (Math.random() - 0.5) * spread * 0.4, (Math.random() - 0.5) * spread));
        e.userData.exSite = siteId;
      }
    }

    // ── Backdrop: stars, nebulae and the sun ride with the camera (skybox) ──
    function grabBackdrop() {
      backdrop = [];
      scene.children.forEach(function(o) {
        if (o.isPoints || nebulaObjs.indexOf(o) >= 0 || (_sunRefs && o === _sunRefs.sphere)) backdrop.push({ obj: o, base: o.position.clone() });
        if (planets.indexOf(o) >= 0 && o.visible) { o.visible = false; backdrop.push({ obj: o, base: o.position.clone(), hidden: true }); }
      });
    }
    function releaseBackdrop() {
      backdrop.forEach(function(b) { if (!b.sys) { b.obj.position.copy(b.base); if (b.hidden) b.obj.visible = true; } });
      backdrop = [];
    }

    // ── Live actions ────────────────────────────────────────────────────────
    var navCache = null, navCacheT = 0;
    function navList() {
      var t = performance.now();
      if (navCache && t - navCacheT < 100) return navCache;
      navCacheT = t;
      var L = navCache = [];
      if (st.station) L.push(st.station);
      st.gates.forEach(function(g) { L.push(g); });
      if (CAMP) { campNav(L); return L; }
      loreNav(L);
      st.sigs.forEach(function(s) {
        if (s.done) return;
        if (s.resolved) L.push({ kind: 'site', sig: s, name: siteName(s), pos: s.pos });
        else if (s.strength > 0) L.push({ kind: 'signal', sig: s, name: 'UNKNOWN SIGNAL ' + s.code, pct: s.strength, pos: estPos(s) });
      });
      livePeers().forEach(function(p) { L.push({ kind: 'pilot', nid: p.nid, name: p.name.toUpperCase(), pos: p.root.position }); });
      return L;
    }
    function siteName(s) { return (s.type === 'wreck' ? 'DERELICT WRECK ' : s.type === 'relay' ? 'DATA RELAY ' : 'PIRATE DEN ') + s.code; }
    function estPos(s) { return (s._est || (s._est = new THREE.Vector3())).copy(s.pos).addScaledVector(s.off, (1 - s.strength) * 700); }
    function keyOf(n) { return n.key ? n.key : n.kind === 'gate' ? 'g' + n.to : n.kind === 'station' ? 'st' : n.kind === 'pilot' ? 'p' + n.nid : n.kind === 'ring' ? 'ring' : n.sig.id; }
    function navTarget() {
      if (!st.navSel) return null;
      var L = navList();
      for (var i = 0; i < L.length; i++) if (keyOf(L[i]) === st.navSel) return L[i];
      return null;
    }
    function cycleNav() {
      var L = navList(); if (!L.length) return;
      var cur = -1;
      for (var i = 0; i < L.length; i++) if (keyOf(L[i]) === st.navSel) cur = i;
      st.navSel = keyOf(L[(cur + 1) % L.length]);
      renderNav(true);
    }
    function msg(t, cls) { _acx.callout(t, cls || 'miss'); }

    function scan() {
      if (!st || gameState !== 'playing') return;
      if (st.scanCd > 0) { msg('SCANNER RECHARGING'); return; }
      if (st.warp) return;
      if (CAMP) { campScan(); return; }
      var lv = save.up.scanner, range = UP.scanner.range[lv], power = UP.scanner.power[lv];
      st.scanCd = 4; st.pulse = { t: 0, range: range };
      var hits = 0, resolved = 0;
      st.sigs.forEach(function(s) {
        if (s.resolved || s.done) return;
        var d = s.pos.distanceTo(camera.position);
        if (d > range) return;
        hits++;
        s.strength = Math.min(1, s.strength + power * Math.max(0.2, 1 - d / range) + 0.03);
        if (s.strength >= 0.999) { s.strength = 1; s.resolved = true; resolved++; st.navSel = s.id; }
      });
      if (st.lore) st.lore.shards.forEach(function(sh) { if (!sh.known && sh.pos.distanceTo(camera.position) < range) { sh.known = true; hits++; } });
      if (resolved) { msg('SIGNAL RESOLVED', 'hit'); _sfxLockOn(); _buzz(20); }
      else if (hits) msg(hits + (hits === 1 ? ' SIGNAL' : ' SIGNALS') + ' IN RANGE');
      else msg('NO SIGNALS IN RANGE');
      if (resolved) _acx.radio('NAV', 'Signal locked: ' + siteName(st.sigs.filter(function(s) { return s.id === st.navSel; })[0]) + '. Warp when ready.');
      renderNav(true);
    }
    function nearestEnemyDist() {
      var best = 1e9;
      for (var i = 0; i < enemies.length; i++) best = Math.min(best, enemies[i].position.distanceTo(camera.position));
      return best;
    }
    function warp() {
      if (!st || gameState !== 'playing') return;
      if (racing()) { if (!countingDown()) forfeit(); return; }
      if (st.warp) { st.warp = null; endWarpFx(); msg('WARP CANCELLED'); return; }
      if (CAMP && !navTarget() && st.obj) { st.navSel = st.obj.key; navCache = null; }
      var t = navTarget();
      if (!t) { msg(hasTouchScreen ? 'PICK A DESTINATION' : 'PICK A DESTINATION [M]'); return; }
      var d = t.pos.distanceTo(camera.position);
      if (d < 220) { msg('TOO CLOSE TO WARP'); return; }
      if (nearestEnemyDist() < 420) { msg('WARP DISRUPTED — HOSTILES CLOSE', 'kill'); return; }
      st.warp = { target: t, phase: 'align', t: 0, spool: UP.warp.spool[save.up.warp], speed: UP.warp.speed[save.up.warp] };
      _acx.radio('NAV', 'Warp drive spooling. Destination ' + t.name + ', ' + fmtDist(d) + '.');
    }
    function endWarpFx() {
      camera.fov = 80; camera.updateProjectionMatrix();
      if (_chaseCam) { _chaseCam.fov = 68; _chaseCam.updateProjectionMatrix(); }
      if (st && st.streaks) st.streaks.visible = false;
    }
    function tickWarp(dt) {
      var w = st.warp, tp = w.target.kind === 'signal' ? estPos(w.target.sig) : w.target.pos;
      tv.subVectors(tp, camera.position); var d = tv.length(); tv.divideScalar(d);
      if (w.phase === 'align') {
        tm.lookAt(camera.position, tp, upV); tq.setFromRotationMatrix(tm);
        camera.quaternion.slerp(tq, 1 - Math.exp(-3.5 * dt));
        flight.vel.multiplyScalar(Math.exp(-1.5 * dt));
        w.t += dt;
        if (w.t >= w.spool) {
          if (nearestEnemyDist() < 420) { st.warp = null; msg('WARP DISRUPTED — HOSTILES CLOSE', 'kill'); return; }
          w.phase = 'warp'; camera.quaternion.copy(tq); _sfxMissile();
        }
        return;
      }
      var STOP = { poi: 150, hunter: 230, dread: 700, landmark: 320, outpost: 280, vault: 45, shard: 40, beacon: 70, puzzle: 120 };
      var stop = STOP[w.target.kind] || (w.target.kind === 'gate' ? 70 : w.target.kind === 'station' ? 160 : 90);
      var step = Math.min(w.speed * dt * Math.min(1, 0.25 + d / 600), Math.max(0, d - stop));
      camera.position.addScaledVector(tv, step);
      flight.vel.copy(tv).multiplyScalar(THRUST * speedMult);
      var k = Math.min(1, d / 400);
      camera.fov = 80 + 22 * k; camera.updateProjectionMatrix();
      if (_chaseCam) { _chaseCam.fov = 68 + 22 * k; _chaseCam.updateProjectionMatrix(); }
      if (st.streaks) { st.streaks.visible = true; st.streaks.position.copy(camera.position); st.streaks.quaternion.copy(camera.quaternion); }
      if (d - step <= stop + 1) {
        st.warp = null; endWarpFx();
        msg('ARRIVED');
        // Ambushes get likelier the further from the law you are
        if (!CAMP && st.sys.sec < 0.6 && w.target.kind !== 'station' && Math.random() < (0.6 - st.sys.sec) * 0.6) {
          tv2.copy(camera.position).add(tv.multiplyScalar(260));
          spawnPirates(2 + Math.floor(Math.random() * 2), tv2, 'ambush', 180);
          _acx.radio('OVERWATCH', 'Contacts decloaking ahead — it\'s an ambush!', true);
        }
      }
    }
    function interact() {
      if (!st || gameState !== 'playing' || st.warp) return;
      if (CAMP) { campInteract(); return; }
      if (st.station && st.station.pos.distanceTo(camera.position) < 140) { dock(); return; }
      for (var i = 0; i < st.gates.length; i++) {
        if (st.gates[i].pos.distanceTo(camera.position) < 90) { jump(st.gates[i]); return; }
      }
      var cp = challengeTarget();
      if (cp) { challenge(cp); return; }
      msg('NOTHING IN RANGE');
    }
    function jump(g) {
      if (CAMP && duel) endDuel(false);
      if (nearestEnemyDist() < 300) { msg('GATE LOCKED — HOSTILES CLOSE', 'kill'); return; }
      var from = st.sys.id;
      dom.fade.style.opacity = '1';
      gameState = 'jumping';
      setTimeout(function() {
        enemies.forEach(function(e) { disposeGroup(e); scene.remove(e); }); enemies = [];
        eBullets.forEach(function(b) { scene.remove(b.mesh); }); eBullets = [];
        enterSystem(g.to, from);
        gameState = 'playing';
        dom.fade.style.opacity = '0';
      }, 650);
    }

    // ── Station ─────────────────────────────────────────────────────────────
    function dock(note) {
      gameState = 'docked'; st.warp = null; endWarpFx();
      sendDocked(); hideInvite();
      save.home = st.sys.id; persist();
      _releaseTriggers(); hideTouchControls();
      try { document.exitPointerLock(); } catch (e) {}
      hp = maxHp;
      if (CAMP) { _acx.reset(true); missileAmmo = MAX_MISSILES; refreshMissileHUD(); saveProgress(); }
      refreshHUD();
      dom.note.textContent = note || '';
      dom.note.style.display = note ? '' : 'none';
      renderStation();
      dom.station.style.display = 'flex';
    }
    function undock() {
      dom.station.style.display = 'none';
      var sp = st.station.pos;
      tv.set(0, 0, 1).applyQuaternion(st.station.mesh.quaternion);
      camera.position.copy(sp).add(tv.set(0, -22, 140));
      tm.lookAt(camera.position, tv2.copy(camera.position).add(tv.set(0, 0, 1)), upV);
      camera.quaternion.setFromRotationMatrix(tm); _resetFlight();
      flight.throttle = 0.5;
      gameState = 'playing'; showTouchControls();
      if (!hasTouchScreen) { try { document.body.requestPointerLock(); } catch (e) {} }
    }
    function renderStation() {
      if (CAMP) { renderCheckpoint(); return; }
      var s = st.sys;
      E('exs-title').textContent = st.station ? st.station.name.toUpperCase() : s.name;
      E('exs-sub').innerHTML = s.name + ' · <span style="color:' + secCol(s.sec) + '">SEC ' + s.sec.toFixed(1) + ' ' + secClass(s.sec) + '</span>';
      E('exs-chips').textContent = '✦ ' + chips.toLocaleString();
      var v = cargoValue();
      E('exs-cargo').innerHTML = save.cargo.length
        ? save.cargo.map(function(c) { return '<div class="exs-row"><span>' + _esc(c.n) + '</span><b>✦ ' + c.v.toLocaleString() + '</b></div>'; }).join('')
        : '<div class="exs-empty">Hold empty. Scan for signals and bring back salvage.</div>';
      E('exs-cargo-h').textContent = 'CARGO ' + save.cargo.length + '/' + cap();
      var sell = E('exs-sell');
      sell.textContent = v ? 'SELL ALL  ·  ✦ ' + v.toLocaleString() : 'NOTHING TO SELL';
      sell.disabled = !v;
      E('exs-ups').innerHTML = Object.keys(UP).map(function(k) {
        var u = UP[k], l = save.up[k], next = l < 2 ? u.cost[l + 1] : 0;
        return '<div class="exs-up"><div><b>' + u.name + '</b> <i>' + ['I', 'II', 'III'][l] + '</i><small>' + u.desc(l) + '</small></div>' +
          (l < 2 ? '<button class="btn exs-buy" data-k="' + k + '"' + (chips < next ? ' disabled' : '') + '>MK ' + ['II', 'III'][l] + ' · ✦ ' + next.toLocaleString() + '</button>'
                 : '<span class="exs-max">MAX</span>') + '</div>';
      }).join('');
      Array.prototype.forEach.call(document.querySelectorAll('.exs-buy'), function(b) {
        b.addEventListener('click', function() {
          var k = b.getAttribute('data-k'), l = save.up[k], c = UP[k].cost[l + 1];
          if (l >= 2 || chips < c) return;
          chips -= c; save.up[k] = l + 1; saveProgress(); persist(); renderStation();
        });
      });
      E('exs-map').innerHTML = mapSvg();
      if (s.L) {
        var rel = save.relics || [];
        E('exs-rumor').innerHTML = '<p>' + _esc(s.L.rumor) + '</p>' +
          (rel.indexOf(s.L.relic.id) >= 0 ? '<p class="exs-done">Vault opened: ' + _esc(s.L.relic.name) + '.</p>' : '<p class="exs-clue">Here: ' + _esc(landmarkName(s.L.piece).toLowerCase()) + '.</p>');
        E('exs-arc-n').textContent = rel.length + '/' + LORE_SYS.length;
        var html = LORE_SYS.map(function(Ls) {
          var got = rel.indexOf(Ls.relic.id) >= 0;
          return '<details class="exs-relic' + (got ? '' : ' locked') + '"><summary>' + (got ? _esc(Ls.relic.name) : '??? — ' + _esc(Ls.name)) + '</summary>' + (got ? '<p>' + _esc(Ls.relic.text) + '</p>' : '') + '</details>';
        }).join('');
        if (save.archive) html += '<details class="exs-relic final" open><summary>' + _esc(FINAL_RELIC.name) + '</summary><p>' + _esc(FINAL_RELIC.text) + '</p></details>';
        var sh = (save.shards || []).filter(function(id) { return id.split(':')[0] === String(s.id); });
        html += '<div class="exs-shards">Data shards here: ' + sh.length + '/3' + sh.map(function(id) { var t = s.L.shards[+id.split(':')[1]]; return t ? '<p>“' + _esc(t) + '”</p>' : ''; }).join('') + '</div>';
        E('exs-archive').innerHTML = html;
      }
      E('exs-stats').textContent = 'Sites cleared ' + save.sites + ' · earned ✦ ' + save.earned.toLocaleString();
    }
    function mapSvg() {
      var h = '<svg viewBox="0 0 100 100" preserveAspectRatio="xMidYMid meet">';
      cl.edges.forEach(function(e) {
        var a = cl.sys[e[0]], b = cl.sys[e[1]];
        h += '<line x1="' + a.x + '" y1="' + a.y + '" x2="' + b.x + '" y2="' + b.y + '" stroke="rgba(160,180,200,.35)" stroke-width=".5"/>';
      });
      cl.sys.forEach(function(s) {
        var seen = save.visited.indexOf(s.id) >= 0, cur = s.id === st.sys.id;
        if (cur) h += '<circle cx="' + s.x + '" cy="' + s.y + '" r="4.2" fill="none" stroke="#fff" stroke-width=".6"/>';
        h += '<circle cx="' + s.x + '" cy="' + s.y + '" r="2.4" fill="' + (seen ? secCol(s.sec) : '#1b2430') + '" stroke="' + secCol(s.sec) + '" stroke-width=".6"/>';
        if (s.station) h += '<rect x="' + (s.x + 2.6) + '" y="' + (s.y - 4.4) + '" width="1.8" height="1.8" fill="#ffc46a"/>';
        h += '<text x="' + s.x + '" y="' + (s.y + 7) + '" text-anchor="middle" font-size="3.6" fill="' + (seen ? '#dfe7ee' : '#6c7a88') + '">' + (seen ? s.name : '???') +
             (seen ? ' ' + s.sec.toFixed(1) : '') + '</text>';
      });
      return h + '</svg>';
    }
    function sell() {
      var v = cargoValue(); if (!v) return;
      chips += v; save.earned += v; save.cargo = []; saveProgress(); persist(); renderStation();
      _sfxLockOn();
    }

    // ── Sites (run every frame) ─────────────────────────────────────────────
    function loot(name, value) {
      if (save.cargo.length >= cap()) {
        var t = performance.now();
        if (!st.fullT || t - st.fullT > 2500) { st.fullT = t; msg('CARGO HOLD FULL', 'kill'); _acx.radio('NAV', 'Hold is full. Dock and sell before you take more.'); }
        return false;
      }
      save.cargo.push({ n: name, v: value }); persist();
      msg('+ ' + name.toUpperCase(), 'hit');
      return true;
    }
    function mult() { return 1 + (1 - st.sys.sec) * 2; }
    function finish(s) {
      s.done = true; save.sites++; persist();
      _acx.radio('NAV', 'Site cleared. ' + (cap() - save.cargo.length) + ' cargo slots left.');
      if (st.navSel === s.id) st.navSel = null;
      renderNav(true);
    }
    function tickSites(dt, now) {
      st.sigs.forEach(function(s) {
        var d = s.pos.distanceTo(camera.position);
        if (s.group) s.group.visible = s.resolved || d < 600;
        if (!s.resolved && d < 260) { s.resolved = true; s.strength = 1; if (!st.navSel) st.navSel = s.id; msg('SIGNAL FOUND', 'hit'); renderNav(true); }
        if (s.done) return;
        if (s.type === 'wreck') {
          if (!s.guards && d < 380 && st.sys.sec < 0.6) { s.guards = true; spawnPirates(1 + Math.round((0.6 - st.sys.sec) * 3), s.pos, s.id, 120); _acx.radio('OVERWATCH', 'Scavengers on the wreck. Weapons free.', true); }
          showItems(s);
          pickup(s, function() { return loot(pickR(Math.random, SALVAGE), Math.round((150 + Math.random() * 250) * mult())); });
        } else if (s.type === 'relay') {
          if (s.blink) s.blink.visible = Math.floor(now / 400) % 2 === 0;
          if (d < 45) {
            s.hack = Math.min(1, s.hack + dt / 6);
            st.hackShow = s;
            if (!s.alarm && s.hack > 0.3 && st.sys.sec < 0.7) {
              s.alarm = true; tv.copy(s.pos).add(tv2.set(300, 60, 0));
              spawnPirates(2, tv, s.id, 100);
              _acx.radio('OVERWATCH', 'Relay tripped an alarm. Bandits inbound!', true);
            }
            if (s.hack >= 1 && loot('Encrypted data core', Math.round((450 + Math.random() * 450) * mult()))) finish(s);
          } else s.hack = Math.max(0, s.hack - dt * 0.08);
        } else {
          if (!s.triggered && d < 520) {
            s.triggered = true;
            spawnPirates(3 + Math.round((1 - st.sys.sec) * 4), s.pos, s.id, 160);
            _acx.radio('OVERWATCH', 'Pirate den is waking up. Clear them out and the cache is yours.', true);
          }
          if (s.triggered && !s.items.length && !s.cache && !enemies.some(function(e) { return e.userData.exSite === s.id; })) {
            s.cache = true;
            s.items.push({ pos: s.pos.clone().add(tv.set(0, 48, 0)), value: Math.round((1200 + Math.random() * 1300) * mult()) });
            msg('DEN CLEARED', 'kill');
          }
          if (s.cache) { showItems(s); pickup(s, function(it) { return loot('Pirate strongbox', it.value); }); }
        }
      });
    }
    function showItems(s) {
      s.items.forEach(function(it) { if (!it.mesh && !it.taken) it.mesh = container(it.pos); });
      s.items.forEach(function(it) { if (it.mesh) it.mesh.rotation.y += 0.01; });
    }
    function pickup(s, give) {
      var left = 0;
      s.items.forEach(function(it) {
        if (it.taken) return;
        left++;
        if (it.mesh && it.mesh.position.distanceTo(camera.position) < 16 && give(it)) {
          it.taken = true; left--;
          explode(it.mesh.position, 0xffb35a, 18);
          scene.remove(it.mesh);
        }
      });
      if (!left && s.items.length) finish(s);
    }

    // ── HUD ────────────────────────────────────────────────────────────────
    function updateHudStatic() {
      var s = st.sys;
      if (CAMP) {
        var ahead = J_SECT.length - 1 - s.id;
        dom.sys.innerHTML = '<b>' + s.name + '</b> <span style="color:#ffd65a">' + s.J.day + ' · ' + s.J.tier + '</span> <span class="exs-target">TARGET: THE DREADNOUGHT' + (ahead ? ' · ' + ahead + (ahead > 1 ? ' SECTORS' : ' SECTOR') + ' AHEAD' : ' · THIS SECTOR') + '</span>';
        renderNav(true); return;
      }
      dom.sys.innerHTML = '<b>' + s.name + '</b> <span style="color:' + secCol(s.sec) + '">' + s.sec.toFixed(1) + ' ' + secClass(s.sec) + '</span>';
      renderNav(true);
    }
    var lastNavKey = '';
    function renderNav(force) {
      if (!st) return;
      if (force) navCache = null;
      var L = navList(), lines = [], rows = [];
      L.forEach(function(n) {
        var d = n.pos.distanceTo(camera.position), sel = keyOf(n) === st.navSel;
        var LI = { poi: n.found ? '✓' : '◈', hunter: '▲', dread: '☠', landmark: '⌂', outpost: '▲', beacon: '◯', puzzle: '✧', vault: '★', shard: '◆' };
        var icon = LI[n.kind] ? LI[n.kind] : n.kind === 'station' ? '■' : n.kind === 'gate' ? '◎' : n.kind === 'pilot' ? '◇' : n.kind === 'signal' ? '?' : n.sig.type === 'pirate' ? '▲' : n.sig.type === 'relay' ? '✶' : '◆';
        var extra = n.kind === 'signal' ? '<i style="width:' + Math.round(n.pct * 100) + '%"></i>' : '';
        rows.push({ k: keyOf(n), html: '<div class="exn-row' + (sel ? ' sel' : '') + (n.kind === 'signal' ? ' sig' : '') + '" data-k="' + keyOf(n) + '"><span class="exn-ic">' + icon + '</span><span class="exn-nm">' +
          n.name + (n.kind === 'signal' ? ' ' + Math.round(n.pct * 100) + '%' : '') + '</span><span class="exn-d">' + fmtDist(d) + '</span>' + extra + '</div>' });
        lines.push(keyOf(n) + (sel ? '*' : '') + Math.round(d / 50) + (n.pct || ''));
      });
      var key = lines.join('|') + save.cargo.length;
      if (!force && key === lastNavKey) return;
      lastNavKey = key;
      var lv = save.up.scanner;
      dom.navHead.innerHTML = 'NAV <span>' + (st.scanCd > 0 ? 'SCAN ' + Math.ceil(st.scanCd) + 's' : 'SCAN READY') + (hasTouchScreen ? '' : ' [SPACE]') + '</span>';
      dom.navRows.innerHTML = rows.map(function(r) { return r.html; }).join('');
      dom.cargo.textContent = CAMP ? 'HUNTERS LEFT ' + huntersLeft() + '/' + (st.sys.J.b - st.sys.J.a + 1) + '  ·  NEXT LVL ' + nextLvl() + '  ·  ✦ ' + chips.toLocaleString()
                                   : 'CARGO ' + save.cargo.length + '/' + cap() + '  ·  ✦ ' + cargoValue().toLocaleString();
    }
    function tickHud() {
      renderNav(false);
      // Context prompt
      var p = '';
      if (st.warp) p = st.warp.phase === 'align' ? 'WARP DRIVE SPOOLING…' : 'IN WARP';
      else if (CAMP) p = campPrompt();
      else if (st.hackShow) p = 'HACKING RELAY  ' + Math.round(st.hackShow.hack * 100) + '%  ·  HOLD POSITION';
      else if (st.station && st.station.pos.distanceTo(camera.position) < 140) p = (hasTouchScreen ? 'ACT' : 'Z') + '  ·  DOCK AT ' + st.station.name.toUpperCase();
      else {
        var g = st.gates.filter(function(g) { return g.pos.distanceTo(camera.position) < 90; })[0];
        var cp = !g && challengeTarget();
        if (g) p = (hasTouchScreen ? 'ACT' : 'Z') + '  ·  JUMP TO ' + cl.sys[g.to].name;
        else if (racing()) p = countingDown() ? 'ENGINES HOT…' : 'FLY THROUGH THE RINGS  ·  ' + (hasTouchScreen ? 'WARP' : 'X') + ' FORFEIT';
        else if (cp) p = (hasTouchScreen ? 'ACT' : 'Z') + '  ·  CHALLENGE ' + cp.name.toUpperCase() + ' TO A RACE';
        else if (lorePrompt()) p = lorePrompt();
        else { var t = navTarget(); if (t) p = (hasTouchScreen ? 'WARP' : 'X') + '  ·  WARP TO ' + t.name + '  ' + fmtDist(t.pos.distanceTo(camera.position)); }
      }
      st.hackShow = null;
      if (CAMP) tickLead(); else if (dom.lead) { dom.lead.style.display = dom.obj.style.display = 'none'; }
      if (!p) p = hasTouchScreen ? 'SCAN  ·  NAV TO PICK  ·  WARP TO GO' : CAMP ? 'SPACE FIND HUNTER  ·  M NEXT  ·  X WARP  ·  Z DOCK / ENGAGE' : 'SPACE SCAN  ·  M NEXT  ·  X WARP  ·  Z DOCK / JUMP';
      if (dom.prompt.textContent !== p) dom.prompt.textContent = p;
      dom.prompt.style.display = p ? '' : 'none';
      // On-screen markers
      var L = navList(), W = window.innerWidth, H = window.innerHeight, rc = _renderCam(), used = 0, rm = raceMarker();
      if (rm) L = L.concat([rm]);
      L.forEach(function(n) {
        if (n.kind === 'pilot') return;                     // pilots carry their own name tags
        tv.copy(n.pos).project(rc);
        var edge = false;
        if (n.kind === 'ring' && (tv.z > 1 || Math.abs(tv.x) > 0.95 || Math.abs(tv.y) > 0.92)) {
          // Next race ring off-screen: pin it to the screen edge on its side
          tv2.copy(n.pos).applyMatrix4(rc.matrixWorldInverse);
          var ex = tv2.x, ey = tv2.y, k = Math.max(Math.abs(ex) / 0.95, Math.abs(ey) / 0.92) || 1;
          tv.x = ex / k; tv.y = ey / k; tv.z = 0; edge = true;
        }
        if (tv.z > 1 || tv.x < -1.05 || tv.x > 1.05 || tv.y < -1.05 || tv.y > 1.05) return;
        var el = markPool[used];
        if (!el) { el = document.createElement('div'); el.className = 'exm'; dom.marks.appendChild(el); markPool.push(el); }
        used++;
        var sel = keyOf(n) === st.navSel || n.kind === 'ring';
        el.className = 'exm ' + n.kind + (sel ? ' sel' : '') + (edge ? ' edge' : '');
        el.style.transform = 'translate(' + Math.round((tv.x + 1) / 2 * W) + 'px,' + Math.round((1 - tv.y) / 2 * H) + 'px)';
        var txt = (sel ? n.name + '  ' : '') + fmtDist(n.pos.distanceTo(camera.position));
        if (el.textContent !== txt) el.textContent = txt;
        el.style.display = '';
      });
      for (var i = used; i < markPool.length; i++) markPool[i].style.display = 'none';
    }

    function buildStreaks() {
      var n = 160, pos = new Float32Array(n * 6);
      for (var i = 0; i < n; i++) {
        var a = Math.random() * Math.PI * 2, r = 8 + Math.random() * 60, z = -Math.random() * 300;
        var x = Math.cos(a) * r, y = Math.sin(a) * r;
        pos.set([x, y, z, x, y, z - 30 - Math.random() * 40], i * 6);
      }
      var g = new THREE.BufferGeometry(); g.setAttribute('position', new THREE.BufferAttribute(pos, 3));
      var ls = new THREE.LineSegments(g, new THREE.LineBasicMaterial({ color: 0xa8d8ff, transparent: true, opacity: 0.55, blending: THREE.AdditiveBlending, depthWrite: false }));
      ls.visible = false; ls.frustumCulled = false;
      return ls;
    }

    function initDom() {
      if (dom) return;
      dom = { hud: E('ex-hud'), sys: E('ex-sys'), cargo: E('ex-cargo'), navHead: E('ex-nav-h'), navRows: E('ex-nav-rows'),
              prompt: E('ex-prompt'), marks: E('ex-marks'), station: E('ex-station'), note: E('exs-note'), fade: E('ex-fade') };
      dom.lead = document.createElement('div'); dom.lead.id = 'ex-lead'; dom.lead.style.display = 'none'; dom.hud.appendChild(dom.lead);
      dom.obj = document.createElement('div'); dom.obj.id = 'ex-obj'; dom.obj.style.display = 'none'; dom.hud.appendChild(dom.obj);
      dom.navRows.addEventListener('click', function(e) {
        var r = e.target.closest('.exn-row'); if (!r || !st) return;
        st.navSel = r.getAttribute('data-k'); renderNav(true);
      });
      E('exs-sell').addEventListener('click', sell);
      E('exs-undock').addEventListener('click', undock);
      E('exs-hangar').addEventListener('click', function() {
        if (_shipLocked()) return;
        dom.station.style.display = 'none';
        _hangarReturn = function() { _prepPlayerForRun(); maxHp = _modeMaxHp(); hp = maxHp; refreshHUD(); refreshMissileHUD(); dom.station.style.display = 'flex'; renderStation(); };
        openHangar();
      });
      E('exs-leave').addEventListener('click', function() { dom.station.style.display = 'none'; goHome(); });
      function tap(id, fn) {
        var b = E(id);
        b.addEventListener('touchstart', function(e) { e.preventDefault(); fn(); }, { passive: false });
        b.addEventListener('click', fn);
      }
      tap('exi-yes', function() { answerInvite(true); }); tap('exi-no', function() { answerInvite(false); });
      tap('touch-scan-btn', scan); tap('touch-nav-btn', cycleNav); tap('touch-warp-btn', warp); tap('touch-act-btn', interact);
      document.addEventListener('keydown', function(e) {
        if (gameMode !== 'explore' || gameState !== 'playing' || e.repeat) return;
        if (e.code === 'Space') scan();
        else if (e.code === 'KeyM') cycleNav();
        else if (e.code === 'KeyX') warp();
        else if (e.code === 'KeyZ') interact();
        else if (e.code === 'KeyY' && net.invite) answerInvite(true);
        else if (e.code === 'KeyN' && net.invite) answerInvite(false);
      });
    }

    // ── Other pilots + races (server/explore.js) ───────────────────────────
    // Signed-in explorers join a lobby per star system and see each other.
    // Fly within CH_RANGE of a pilot and press Z / ACT to challenge them; the
    // server lays out a ring course between you, counts down and judges it.
    var NET_SEND = 1 / 8, INTERP_MS = 200, MAX_EXTRAP_MS = 400, CH_RANGE = 750, BUF_MAX = 20;
    var net = { on: false, sys: -1, you: 0, peers: {}, clockOff: null, renderOff: null, sendT: 0, invite: null, sentT: 0, race: null, forfeitT: 0, endT: 0 };
    var nOut = { type: 'ex_state', p: [0, 0, 0], q: [0, 0, 0, 1], v: [0, 0, 0] };
    var labelPool = [], labelsEl = null, peerFlip = new THREE.Quaternion().setFromAxisAngle(new THREE.Vector3(0, 1, 0), Math.PI);
    var nA = new THREE.Vector3(), nB = new THREE.Vector3(), nQa = new THREE.Quaternion(), nQb = new THREE.Quaternion(), prevPos = new THREE.Vector3();
    var raceGeo = null, raceMat = null;

    function esc(t) { return _esc(String(t == null ? "" : t)); }
    function netOk() { return _loggedIn && !_guest; }
    function netJoin(sysIdx) {
      clearPeers(); clearRace();
      net.sys = sysIdx;
      if (!netOk()) return;
      net.on = true; net.you = 0;
      _net.connect();
      if (_net.isReady()) _net.send({ type: 'ex_join', sys: sysIdx, build: build, skin: skin });
    }
    function netLeave() {
      if (net.on && _net.isReady()) _net.send({ type: 'ex_leave' });
      net.on = false; net.sys = -1;
      clearPeers(); clearRace(); hideInvite();
      E('ex-race').style.display = 'none';
    }
    function sendDocked() { if (net.on && _net.isReady()) _net.send({ type: 'ex_state', d: 1 }); }
    function sendState() {
      if (!net.on || !_net.isReady()) return;
      camera.position.toArray(nOut.p); camera.quaternion.toArray(nOut.q); flight.vel.toArray(nOut.v);
      _net.send(nOut);
    }

    var peerBuild = _safeBuild;
    function addPeer(p) {
      if (net.peers[p.nid] || p.nid === net.you || (_displayName && p.name === _displayName)) return;
      var root = new THREE.Group(), model;
      try { model = buildShipFromBuild(peerBuild(p.build), 0x7cc4ff, _cleanSkin(p.skin)); } catch (e) { model = buildShipFromBuild(STARTER_BUILD, 0x7cc4ff); }
      model.group.quaternion.copy(peerFlip);               // model nose is +Z, flight nose is -Z
      root.add(model.group); root.visible = false; scene.add(root);
      net.peers[p.nid] = { nid: p.nid, name: String(p.name || 'Pilot'), root: root, buf: [], seen: 0 };
    }
    function dropPeer(nid) {
      var s = net.peers[nid]; if (!s) return;
      disposeGroup(s.root); scene.remove(s.root);
      delete net.peers[nid];
      if (st && st.navSel === 'p' + nid) st.navSel = null;
    }
    function clearPeers() {
      Object.keys(net.peers).forEach(dropPeer);
      net.clockOff = net.renderOff = null;
      labelPool.forEach(function(l) { l.style.display = 'none'; });
    }
    function livePeers() {
      var L = [];
      Object.keys(net.peers).forEach(function(k) { var s = net.peers[k]; if (s.root.visible) L.push(s); });
      return L;
    }
    function onSnap(m) {
      var t = performance.now(), off = m.t - t;
      net.clockOff = net.clockOff === null ? off : (off > net.clockOff ? net.clockOff + (off - net.clockOff) * 0.05 : net.clockOff + (off - net.clockOff) * 0.3);
      for (var i = 0; i < m.s.length; i++) {
        var r = m.s[i], s = net.peers[r[0]];
        if (!s) continue;
        var e = s.buf.length >= BUF_MAX ? s.buf.shift() : { t: 0, p: new THREE.Vector3(), q: new THREE.Quaternion(), v: new THREE.Vector3() };
        e.t = m.t; e.p.set(r[1], r[2], r[3]); e.q.set(r[4], r[5], r[6], r[7]); e.v.set(r[8], r[9], r[10]);
        // A jump of more than a warp step: don't smear the ship across the system
        if (s.buf.length && s.buf[s.buf.length - 1].p.distanceTo(e.p) > 1500) s.buf.length = 0;
        s.buf.push(e); s.seen = t;
      }
    }
    function placePeers(dt) {
      var now = performance.now();
      if (net.clockOff !== null) {
        if (net.renderOff === null || Math.abs(net.clockOff - net.renderOff) > 400) net.renderOff = net.clockOff;
        else { var step = dt * 1000 * 0.08; net.renderOff += Math.max(-step, Math.min(step, net.clockOff - net.renderOff)); }
      }
      var rt = now + (net.renderOff || 0) - INTERP_MS;
      Object.keys(net.peers).forEach(function(k) {
        var s = net.peers[k], b = s.buf, n = b.length, root = s.root;
        root.visible = n > 0 && now - s.seen < 1500;      // docked pilots drop out of the snapshots
        if (!root.visible) return;
        if (rt <= b[0].t) { root.position.copy(b[0].p); root.quaternion.copy(b[0].q); return; }
        var last = b[n - 1];
        if (rt >= last.t) { root.position.copy(last.p).addScaledVector(last.v, Math.min(rt - last.t, MAX_EXTRAP_MS) / 1000); root.quaternion.copy(last.q); return; }
        for (var i = n - 2; i >= 0; i--) {
          if (b[i].t <= rt) {
            var a = b[i], c = b[i + 1], f = (rt - a.t) / Math.max(1, c.t - a.t);
            root.position.copy(nA.copy(a.p).lerp(nB.copy(c.p), f));
            root.quaternion.copy(nQa.copy(a.q).slerp(nQb.copy(c.q), f));
            return;
          }
        }
      });
    }
    function peerLabels() {
      if (!labelsEl) labelsEl = E('pvp-labels');
      var W = window.innerWidth, H = window.innerHeight, rc = _renderCam(), used = 0, rival = net.race && net.race.rival.nid;
      livePeers().forEach(function(s) {
        tv.copy(s.root.position); tv.y += 3.2; tv.project(rc);
        if (tv.z > 1 || Math.abs(tv.x) > 1.02 || Math.abs(tv.y) > 1.02) return;
        var el = labelPool[used] || (labelPool[used] = labelsEl.appendChild(document.createElement('div')));
        used++;
        var cls = 'pvp-tag ' + (s.nid === rival ? 'rival' : 'pilot');
        if (el.className !== cls) el.className = cls;
        var d = s.root.position.distanceTo(camera.position), txt = s.name + (d > 60 ? '  ' + fmtDist(d) : '');
        if (el.textContent !== txt) el.textContent = txt;
        el.style.transform = 'translate(' + Math.round((tv.x + 1) / 2 * W) + 'px,' + Math.round((1 - tv.y) / 2 * H) + 'px)';
        el.style.display = '';
      });
      for (var i = used; i < labelPool.length; i++) labelPool[i].style.display = 'none';
    }
    // Who Z / ACT would challenge: the selected pilot if close, else the nearest close one
    function challengeTarget() {
      if (!net.on || net.race || st.warp) return null;
      var best = null, bd = CH_RANGE;
      livePeers().forEach(function(s) {
        var d = s.root.position.distanceTo(camera.position);
        if (st.navSel === 'p' + s.nid && d < CH_RANGE) { best = s; bd = -1; }
        else if (d < bd) { best = s; bd = d; }
      });
      return best;
    }
    function challenge(s) {
      var t = performance.now();
      if (t - net.sentT < 4000) { msg('CHALLENGE SENT — WAITING'); return; }
      net.sentT = t;
      sendState();
      _net.send({ type: 'race_challenge', to: s.nid });
    }

    // ── Invites ──
    function showInvite(m) {
      net.invite = { from: m.from, name: m.name, until: performance.now() + (m.ttl || 20000), ttl: m.ttl || 20000 };
      var box = E('ex-invite');
      box.querySelector('.exi-t').innerHTML = '<b>' + esc(m.name) + '</b> challenges you to a race';
      box.querySelector('.exi-s').textContent = 'A ring course from here to a finish point. Winner takes a prize.' + (hasTouchScreen ? '' : '  [Y] accept  ·  [N] decline');
      box.style.display = 'block';
      _sfxLockOn(); _buzz(30);
    }
    function hideInvite() { net.invite = null; E('ex-invite').style.display = 'none'; }
    function answerInvite(yes) {
      if (!net.invite) return;
      if (yes) sendState();
      _net.send({ type: 'race_answer', from: net.invite.from, yes: !!yes });
      hideInvite();
    }

    // ── Races ──
    function startRace(m) {
      clearRace(); hideInvite();
      if (st.warp) { st.warp = null; endWarpFx(); }
      if (gameState === 'docked') { dom.station.style.display = 'none'; gameState = 'playing'; showTouchControls(); }
      var R = net.race = { rid: m.rid, rival: m.rival, n: m.rings.length, idx: 0, rivalN: 0, ringR: m.ringR || 14,
                           goAt: performance.now() + m.startIn, maxMs: m.maxMs || 240000, rings: [], meshes: [], beacon: null, done: false, result: null };
      if (!raceGeo) {
        raceGeo = new THREE.TorusGeometry(1, 0.06, 8, 48);
        raceMat = { next: new THREE.MeshBasicMaterial({ color: 0xffb347 }), later: new THREE.MeshBasicMaterial({ color: 0x3fb8ff, transparent: true, opacity: 0.45 }),
                    done: new THREE.MeshBasicMaterial({ color: 0x5dff9c, transparent: true, opacity: 0.25 }), fin: new THREE.MeshBasicMaterial({ color: 0xffe14a }) };
      }
      // Start grid, nose on the first ring
      camera.position.fromArray(m.grid);
      tm.lookAt(camera.position, tv2.fromArray(m.look), upV);
      camera.quaternion.setFromRotationMatrix(tm); _resetFlight();
      prevPos.copy(camera.position);
      var prev = camera.position.clone();
      m.rings.forEach(function(a, i) {
        var pos = new THREE.Vector3().fromArray(a), nrm = pos.clone().sub(prev).normalize();
        var mesh = new THREE.Mesh(raceGeo, raceMat.later);
        mesh.scale.setScalar(R.ringR); mesh.position.copy(pos); mesh.lookAt(tv.copy(pos).add(nrm));
        scene.add(mesh);
        R.rings.push({ pos: pos, n: nrm }); R.meshes.push(mesh);
        prev = pos;
      });
      // The finish point: a light pillar you can see from the start
      var last = R.rings[R.n - 1].pos;
      R.beacon = new THREE.Mesh(new THREE.CylinderGeometry(2.5, 2.5, 900, 10, 1, true),
        new THREE.MeshBasicMaterial({ color: 0xffe14a, transparent: true, opacity: 0.22, depthWrite: false, side: THREE.DoubleSide }));
      R.beacon.position.copy(last); scene.add(R.beacon);
      paintRace();
      st.navSel = null;
      _acx.radio('RACE CONTROL', 'Race against ' + m.rival.name + ': ' + R.n + ' rings to the finish beacon. Engines hot on GO.');
    }
    function paintRace() {
      var R = net.race; if (!R) return;
      R.meshes.forEach(function(mesh, i) { mesh.material = i < R.idx ? raceMat.done : i === R.idx ? (i === R.n - 1 ? raceMat.fin : raceMat.next) : raceMat.later; });
    }
    function clearRace() {
      var R = net.race; if (!R) return;
      R.meshes.forEach(function(mesh) { scene.remove(mesh); });
      if (R.beacon) { scene.remove(R.beacon); R.beacon.geometry.dispose(); R.beacon.material.dispose(); }
      E('ex-race-cd').style.display = 'none';
      net.race = null;
    }
    function racing() { return !!(net.race && !net.race.done); }
    function countingDown() { return !!(net.race && !net.race.done && performance.now() < net.race.goAt); }
    function forfeit() {
      var t = performance.now();
      if (t - net.forfeitT > 2500) { net.forfeitT = t; msg(hasTouchScreen ? 'TAP WARP AGAIN TO FORFEIT' : 'PRESS X AGAIN TO FORFEIT', 'kill'); return; }
      _net.send({ type: 'race_quit' });
    }
    function tickRace() {
      var R = net.race; if (!R || R.done) return;
      var t = performance.now(), cd = E('ex-race-cd');
      if (t < R.goAt) {
        var k = Math.ceil((R.goAt - t) / 1000), txt = String(Math.min(3, k));
        cd.style.display = k <= 3 ? 'block' : 'none';
        if (cd.textContent !== txt) { cd.textContent = txt; if (k <= 3) { try { _play('confirm', 0.4); } catch (e) {} } }
        flight.vel.set(0, 0, 0);
        prevPos.copy(camera.position);
        return;
      }
      if (!R.went) { R.went = true; cd.textContent = 'GO'; cd.style.display = 'block'; setTimeout(function() { if (cd.textContent === 'GO') cd.style.display = 'none'; }, 900); _buzz(40); }
      var r = R.rings[R.idx];
      if (r) {
        var a = tv.copy(prevPos).sub(r.pos).dot(r.n), b = tv.copy(camera.position).sub(r.pos).dot(r.n);
        if (a < 0 && b >= 0) {                              // crossed the ring's plane this frame
          tv.copy(camera.position).sub(r.pos).addScaledVector(r.n, -b);
          if (tv.length() < R.ringR) {
            sendState();
            _net.send({ type: 'race_ring', rid: R.rid, n: R.idx });
            R.idx++; paintRace();
            _flashAt(0x5dff9c, 3, 40, r.pos, 200);
            try { _play('confirm', 0.6); } catch (e) {}
            if (R.idx >= R.n) msg('FINISH', 'hit');
          }
        }
      }
      prevPos.copy(camera.position);
    }
    function endRace(m) {
      var R = net.race; if (!R || R.rid !== m.rid) return;
      R.done = true;
      var won = m.winner && m.winner === net.you, txt;
      if (won && m.prize) { chips += m.prize; saveProgress(); }
      if (won) txt = m.why === 'finish' ? 'YOU WIN  ·  ' + fmtTime(m.ms) + (m.prize ? '  ·  +' + m.prize + ' ✦' : '') : esc(R.rival.name.toUpperCase()) + ' LEFT  ·  YOU WIN';
      else if (m.winner) txt = esc(String(m.name).toUpperCase()) + ' WINS  ·  ' + fmtTime(m.ms);
      else txt = m.why === 'timeout' ? 'RACE TIMED OUT' : 'RACE CALLED OFF';
      R.result = net.lastResult = { txt: txt, won: won };
      net.endT = performance.now();
      msg(won ? 'VICTORY' : m.winner ? 'DEFEAT' : 'RACE OVER', won ? 'hit' : 'kill');
      _acx.radio('RACE CONTROL', won ? (m.why === 'finish' ? 'First across the line! ' + (m.prize ? m.prize + ' chips wired to your account.' : 'Bragging rights are yours.') : R.rival.name + ' pulled out. The win is yours.')
                                     : m.winner ? m.name + ' took it. Rematch?' : 'Race over. No winner.');
      setTimeout(function() { if (net.race === R) clearRace(); }, 400);
    }
    function fmtTime(ms) { var s = ms / 1000; return Math.floor(s / 60) + ':' + ('0' + (s % 60).toFixed(1)).slice(-4); }
    function raceHud() {
      var el = E('ex-race'), R = net.race, t = performance.now(), last = net.lastResult;
      if (R && !R.done) {
        var el2 = t < R.goAt ? 'GET READY' : fmtTime(t - R.goAt);
        var h = '<b>RACE</b><i>vs</i>' + esc(R.rival.name.toUpperCase()) + '<i>·</i>RING ' + Math.min(R.idx + 1, R.n) + '/' + R.n + '<i>·</i>RIVAL ' + R.rivalN + '/' + R.n + '<i>·</i>' + el2;
        if (el.innerHTML !== h) el.innerHTML = h;
        el.className = ''; el.style.display = 'block';
      } else if (last && t - net.endT < 6000) {
        var h2 = '<b>' + last.txt + '</b>';
        if (el.innerHTML !== h2) el.innerHTML = h2;
        el.className = last.won ? 'won' : ''; el.style.display = 'block';
      } else el.style.display = 'none';
    }
    function netTick(dt) {
      if (!net.on) return;
      net.sendT += dt;
      if (net.sendT >= NET_SEND && !st.warp) { net.sendT = 0; sendState(); }
      else if (st.warp && net.sendT >= 0.25) { net.sendT = 0; sendState(); }
      placePeers(dt);
      peerLabels();
      tickRace();
      if (net.invite) {
        var left = net.invite.until - performance.now();
        if (left <= 0) hideInvite();
        else E('ex-invite').querySelector('.exi-bar').style.transform = 'scaleX(' + (left / net.invite.ttl).toFixed(3) + ')';
      }
    }
    function raceMarker() {
      var R = net.race; if (!R || R.done || !R.rings[R.idx]) return null;
      return { kind: 'ring', name: R.idx === R.n - 1 ? 'FINISH' : 'RING ' + (R.idx + 1), pos: R.rings[R.idx].pos };
    }
    _net.on('ex_hello', function(m) { if (!net.on || m.sys !== net.sys) return; net.you = m.you; clearPeers(); m.peers.forEach(addPeer); renderNav(true); });
    _net.on('ex_peer', function(m) { if (net.on) { addPeer(m.peer); _acx.radio('NAV', m.peer.name + ' has entered the system.'); } });
    _net.on('ex_gone', function(m) { if (net.on) dropPeer(m.nid); });
    _net.on('ex_snap', function(m) { if (net.on) onSnap(m); });
    _net.on('race_invite', function(m) { if (net.on && st && !racing()) showInvite(m); });
    _net.on('race_sent', function(m) { if (net.on) msg('CHALLENGE SENT TO ' + String(m.name).toUpperCase()); });
    _net.on('race_declined', function(m) { if (net.on) msg(String(m.name).toUpperCase() + ' DECLINED', 'kill'); });
    _net.on('race_error', function(m) { if (net.on) _acx.radio('RACE CONTROL', m.text); });
    _net.on('race_start', function(m) { if (net.on && st) startRace(m); });
    _net.on('race_prog', function(m) { if (net.race && net.race.rid === m.rid) net.race.rivalN = m.n; });
    _net.on('race_end', function(m) { if (net.on) endRace(m); });
    _net.on('auth_ok', function() { if (net.on && st) { net.you = 0; _net.send({ type: 'ex_join', sys: net.sys, build: build, skin: skin }); if (gameState === 'docked') sendDocked(); } });
    _net.on('_close', function() { if (!net.on) return; clearPeers(); if (net.race) { clearRace(); net.lastResult = { txt: 'CONNECTION LOST', won: false }; net.endT = performance.now(); } hideInvite(); });

    // ── Public ─────────────────────────────────────────────────────────────
    return {
      enter: function(opts) {
        initDom();
        CAMP = !!(opts && opts.camp); duel = null; brief = null;
        save = loadSave();
        if (CAMP) jSave = loadJ();
        cl = CAMP ? journeyCluster() : loreCluster();
        dom.station.classList.toggle('camp', CAMP); document.body.classList.toggle('journey', CAMP);
        if (save.sys >= cl.sys.length) save.sys = 0;
        if (!cl.sys[save.home] || !cl.sys[save.home].station) save.home = 0;
        st = { sys: null, sigs: [], gates: [], station: null, navSel: null, warp: null, scanCd: 0, pulse: null };
        savedView = { far: camera.far, fog: scene.fog, star: _sunRefs ? _sunRefs.sphere.material.color.getHex() : 0, light: _sunRefs ? _sunRefs.light.color.getHex() : 0 };
        camera.far = 9000; camera.updateProjectionMatrix();
        if (_chaseCam) { _chaseCam.far = 9000; _chaseCam.updateProjectionMatrix(); }
        scene.fog = new THREE.FogExp2(0x000008, 0.00011);
        grabBackdrop();
        st.streaks = buildStreaks(); scene.add(st.streaks);
        st.pulseMesh = new THREE.Mesh(new THREE.SphereGeometry(1, 24, 16), new THREE.MeshBasicMaterial({ color: 0x5dff9c, wireframe: true, transparent: true, opacity: 0.25, depthWrite: false }));
        st.pulseMesh.visible = false; scene.add(st.pulseMesh);
        document.body.classList.add('explore');
        dom.hud.style.display = 'block';
        if (CAMP) {
          var js = jSector();
          enterSystem(js);
          dock(jSave.beat === 0 ? 'Kepler Station. Seven days of fuel, one target: the Dreadnought. Hunters wait at beacons in every sector; beat them all to open the gate onward. Dock at any checkpoint to repair, restock and save.' : '');
          return;
        }
        // Start docked at your home station: first-timers see the services and the map
        var startSys = cl.sys[save.sys].station ? save.sys : save.home;
        enterSystem(startSys);
        dock(save.sites ? '' : 'Welcome, pilot. Undock, press SCAN to sweep for hidden signals, warp to what you find and bring the haul back here to sell.');
      },
      leave: function() {
        if (!st) return;
        netLeave();
        persist();
        clearSystem(); releaseBackdrop();
        endWarpFx();
        [st.streaks, st.pulseMesh].forEach(function(o) { scene.remove(o); o.geometry.dispose(); o.material.dispose(); });
        camera.far = savedView.far; camera.updateProjectionMatrix();
        if (_chaseCam) { _chaseCam.far = savedView.far; _chaseCam.updateProjectionMatrix(); }
        scene.fog = savedView.fog;
        if (_sunRefs) { _sunRefs.sphere.material.color.setHex(savedView.star); _sunRefs.light.color.setHex(savedView.light); }
        document.body.classList.remove('explore'); document.body.classList.remove('journey');
        dom.station.classList.remove('camp');
        if (brief) { brief = null; E('lore-leave-btn').textContent = 'LEAVE CAMPAIGN'; E('lore-engage-btn').textContent = 'ENGAGE'; }
        CAMP = false; duel = null;
        if (dom.lead) dom.lead.style.display = dom.obj.style.display = 'none';
        dom.hud.style.display = 'none'; dom.station.style.display = 'none';
        markPool.forEach(function(m) { m.style.display = 'none'; });
        camera.position.set(0, 0, 0); camera.quaternion.set(0, 0, 0, 1); _resetFlight();
        st = null; levelCfg = null;
      },
      flightLocked: function() { return !!(st && (st.warp || countingDown())); },
      danger: function() { return st && st.sys ? 1 - st.sys.sec : 0.3; },
      tick: function(dt) {
        if (!st) return;
        var now = performance.now();
        if (st.scanCd > 0) st.scanCd = Math.max(0, st.scanCd - dt);
        if (st.warp) tickWarp(dt);
        // Asteroids, den rocks and the walls of enterable places are solid
        for (var i = 0; i < rocks.length; i++) {
          var k = rocks[i], dx = camera.position.x - k.x, dy = camera.position.y - k.y, dz = camera.position.z - k.z;
          var rr = k.r + 2.5, d2 = dx * dx + dy * dy + dz * dz;
          if (d2 >= rr * rr) continue;
          if (k.box) { if (!boxPush(k, camera.position, 2.5, tv)) continue; }
          else {
            var d = Math.sqrt(d2) || 1;
            camera.position.set(k.x + dx / d * rr, k.y + dy / d * rr, k.z + dz / d * rr);
            tv.set(dx / d, dy / d, dz / d);
          }
          var into = flight.vel.dot(tv);
          if (into < 0) { flight.vel.addScaledVector(tv, -into * 1.3); if (into < -12) _acx.hurt(-into * 0.8); }
        }
        // Backdrop rides with the camera
        for (i = 0; i < backdrop.length; i++) backdrop[i].obj.position.copy(backdrop[i].base).add(camera.position);
        // Moving parts
        if (st.station) st.station.mesh.userData.spin.rotation.y += dt * 0.08;
        st.gates.forEach(function(g) { g.mesh.userData.disc.material.opacity = 0.18 + Math.sin(now * 0.003) * 0.08; });
        if (st.pulse) {
          st.pulse.t += dt;
          var f = st.pulse.t / 1.3;
          st.pulseMesh.visible = f < 1;
          st.pulseMesh.position.copy(camera.position);
          st.pulseMesh.scale.setScalar(Math.max(1, f * st.pulse.range));
          st.pulseMesh.material.opacity = 0.3 * (1 - f);
          if (f >= 1) st.pulse = null;
        }
        if (CAMP) tickCamp(dt, now);
        tickSites(dt, now);
        tickLore(dt, now);
        netTick(dt);
        tickHud();
        raceHud();
      },
      onDeath: function() {
        if (CAMP) {
          endDuel(false);
          enemies.forEach(function(e) { disposeGroup(e); scene.remove(e); }); enemies = [];
          eBullets.forEach(function(b) { scene.remove(b.mesh); }); eBullets = [];
          var back = st.sys.id;
          campaignLevel = nextLvl(); maxHp = _modeMaxHp(); hp = maxHp;
          enterSystem(back);
          dock('Ship destroyed. The recovery tug dragged you back to ' + st.station.name.charAt(0) + st.station.name.slice(1).toLowerCase() + '. The hunter is still out there.');
          return;
        }
        var lost = save.cargo.length;
        save.cargo = []; persist();
        enemies.forEach(function(e) { disposeGroup(e); scene.remove(e); }); enemies = [];
        eBullets.forEach(function(b) { scene.remove(b.mesh); }); eBullets = [];
        hp = maxHp;
        var home = save.home;
        if (st.sys.id !== home) enterSystem(home);
        dock('Ship destroyed. ' + (lost ? lost + ' cargo item' + (lost > 1 ? 's' : '') + ' lost. ' : '') + 'Your chips are safe; a replacement hull is ready.');
      },
      camp: function() { return CAMP; },
      // the Shadow Blades are machines; the Phantom Elites speak as one linked mind
      voiceStyle: function() { var i = st && st.sys ? st.sys.id : 0; return i === 4 ? 'machine' : i === 5 ? 'chorus' : 'human'; },
      _sight: function() { return sightRange(); },
      _backup: function() { return duel ? { called: !!duel.called, foes: duelFoes().length, hp: duelFoes().map(function(e) { return Math.round(e.userData.hp) + '/' + e.userData.maxHp; }) } : null; },
      _heat: function() { return { heat: heat(), calm: calmMs(), leashB: leashBeacon(), leashF: leashFoe(), pursuit: pursuitSpd(), duel: duel && duel.e && { boost: duel.e.userData.skillBoost, skill: duel.e.userData.ai && duel.e.userData.ai.skill, speed: duel.e.userData.speed, hp: duel.e.userData.maxHp } }; },
      inDuel: function() { return !!(CAMP && duel); },
      briefing: function() { return !!(CAMP && brief); },
      engage: function() { return engage(); },
      backOff: function() { backOff(); },
      journeyInfo: function() { var j = jSave || loadJ(); var i = sectorOf(Math.min(j.beat + 1, CAMPAIGN_MAX - 1)); return { beat: j.beat, sector: J_SECT[i].name, day: J_SECT[i].day }; },
      resetJourney: function() { jSave = { beat: 0, cleared: {}, found: {} }; persistJ(); },
      // test hooks
      _jstate: function() { return st && CAMP && { obj: st.obj && { key: st.obj.key, text: st.obj.text }, lead: dom.lead.className, sector: st.sys.id, beat: jSave.beat, duel: duel && { lvl: duel.lvl, hp: duel.e.userData.hp }, brief: !!brief, left: huntersLeft(), navSel: st.navSel, gameState: gameState,
        hunters: st.hunters.filter(function(h) { return !h.done; }).map(function(h) { return { key: h.key, pos: h.pos.toArray() }; }), station: st.station.pos.toArray(), gates: st.gates.map(function(g) { return { to: g.to, pos: g.pos.toArray(), locked: gateLocked(g) }; }), dread: st.dread && st.dread.pos.toArray() }; },
      _calm: function(ms) { calmUntil = ms ? performance.now() + ms : 0; },
      _pois: function() { return (st && st.pois || []).map(function(q) { return { key: q.key, type: q.type, name: q.name, pos: q.pos.toArray(), i: q.iPos.toArray(), R: q.R, found: q.found }; }); },
      _nearRock: function() { var b = null, bd = 1e12; rocks.forEach(function(k) { var d = camera.position.distanceToSquared(tv.set(k.x, k.y, k.z)); if (d < bd) { bd = d; b = k; } }); return b && [b.x, b.y, b.z, b.r]; },
      // Asteroids, stations, gates and den rocks: solid to every ship, shot and missile
      solidAt: function(p) {
        for (var i = 0; i < rocks.length; i++) {
          var k = rocks[i], dx = p.x - k.x, dy = p.y - k.y, dz = p.z - k.z;
          if (dx * dx + dy * dy + dz * dz >= k.r * k.r) continue;
          if (!k.box || (Math.abs(dx) < k.hx && Math.abs(dy) < k.hy && Math.abs(dz) < k.hz)) return true;
        }
        return false;
      },
      solidPush: function(p, r) {
        var hit = false;
        for (var i = 0; i < rocks.length; i++) {
          var k = rocks[i], dx = p.x - k.x, dy = p.y - k.y, dz = p.z - k.z, rr = k.r + r, d2 = dx * dx + dy * dy + dz * dz;
          if (d2 >= rr * rr) continue;
          if (k.box) { if (boxPush(k, p, r, null)) hit = true; continue; }
          var d = Math.sqrt(d2) || 1;
          p.set(k.x + dx / d * rr, k.y + dy / d * rr, k.z + dz / d * rr); hit = true;
        }
        return hit;
      },
      _spawnTest: function() { spawnEnemy(); enemies[enemies.length - 1].position.copy(camera.position).add(new THREE.Vector3(0, 0, -300)); },
      _jset: function(beat) { jSave = { beat: beat, cleared: {}, found: (jSave && jSave.found) || {} }; persistJ(); },
      _state: function() { return st && { sys: st.sys.name, sec: st.sys.sec, sigs: st.sigs.map(function(s) { return { type: s.type, str: s.strength, res: s.resolved, done: s.done, d: s.pos.distanceTo(camera.position), pos: s.pos.toArray() }; }),
                                           nav: navList().map(function(n) { return n.name; }), navSel: st.navSel, warp: st.warp && st.warp.phase, cargo: save.cargo.slice(), gameState: gameState,
                                           station: st.station && st.station.pos.toArray(), gates: st.gates.map(function(g) { return { to: g.to, pos: g.pos.toArray() }; }),
                                           lore: st.lore && { type: st.sys.L.puzzle.type, order: st.sys.L.puzzle.order, piece: st.lore.piece, solved: st.lore.solved, done: st.lore.done, pz: st.lore.pz.toArray(), lm: st.lore.pos.toArray(), step: st.lore.step, res: st.lore.res, src: st.lore.src && st.lore.src.toArray(), vault: st.lore.vault && st.lore.vault.pos.toArray(), shards: st.lore.shards.map(function(x) { return x.pos.toArray(); }), beacons: st.lore.beacons.map(function(b) { return b.pos.toArray(); }), rings: st.lore.rings && st.lore.rings.rings.map(function(x) { return { q: x.q, node: x.node.getWorldPosition(new THREE.Vector3()).toArray() }; }), outposts: st.lore.outposts.length }, relics: (save.relics || []).slice(), shardsGot: (save.shards || []).length }; },
      _net: function() { var R = net.race; return { on: net.on, you: net.you, sys: net.sys, invite: net.invite && net.invite.name, last: net.lastResult || null,
                                peers: livePeers().map(function(p) { return { nid: p.nid, name: p.name, pos: p.root.position.toArray() }; }),
                                race: R && { rid: R.rid, idx: R.idx, n: R.n, rivalN: R.rivalN, done: R.done, goIn: R.goAt - performance.now(), rings: R.rings.map(function(r) { return r.pos.toArray(); }) },
                                prompt: dom && dom.prompt.textContent, raceHud: E('ex-race').textContent }; },
      _answer: answerInvite,
      _scan: scan, _warp: warp, _nav: cycleNav, _act: interact, _undock: undock, _sell: sell,
      _select: function(i) { var L = navList(); if (L[i]) st.navSel = keyOf(L[i]); },
      _goto: function(i) { enterSystem(i); gameState = 'playing'; dom.station.style.display = 'none'; },
      _solve: function() { if (st.lore) solvePuzzle(); }
    };
  }());

  // ── Real-time PvP sync (server/netsync.js) ─────────────────────────────────
  // Your own ship never waits for the network: it flies locally and its state
  // goes out 15x/s. Other players' ships are drawn INTERP_MS in the past,
  // interpolated between the two server snapshots around that moment (lerp for
  // position, slerp for rotation), extrapolating briefly from velocity if a
  // snapshot is late. Enemy players live in `enemies` (flagged isRemote, no AI)
  // so guns, missiles, lock-on and arrows all work on them; damage your weapons
  // do to them is sent to the server instead of being applied locally.
  // All scratch vectors/quaternions are allocated once, here.
  var _pvp = (function() {
    var INTERP_MS = 110, MAX_EXTRAP_MS = 250, SEND_EVERY = 1 / 15, BUF_MAX = 30;
    var tx = null, hello = null, live = false, ships = {}, clockOff = null, sendT = 0, hitT = 0, preTeam = 'a';
    var labelsEl = null, labelPool = [];
    var tA = new THREE.Vector3(), tB = new THREE.Vector3(), qA = new THREE.Quaternion(), qB = new THREE.Quaternion();
    var proj = new THREE.Vector3(), flip = new THREE.Quaternion().setFromAxisAngle(new THREE.Vector3(0, 1, 0), Math.PI);
    var out = { type: 'pvp_state', p: [0, 0, 0], q: [0, 0, 0, 1], v: [0, 0, 0], hp: 0, mhp: 0, alive: true };   // reused every send

    function myTeam() { return hello ? hello.team : tx ? preTeam : 'a'; }
    function humans(team) {
      if (!hello) return team === 'a' ? 1 : 0;
      var n = 0; hello.roster.forEach(function(r) { if (r.team === team) n++; });
      return n;
    }
    function send(m) { if (tx) { try { tx(m); } catch (e) {} } }

    function makeShip(r) {
      var mine = r.team === myTeam(), col = mine ? 0x4aa8ff : 0xff4a3a;
      var root = new THREE.Group();
      // Their own ship and paint when the server sent it; stripes stay in team colours
      var model = buildShipFromBuild(r.build ? _safeBuild(r.build) : _randomAllyBuild(), col, _cleanSkin(r.skin), true);
      model.group.quaternion.copy(flip);                    // model nose is +Z, flight nose is -Z
      root.add(model.group);
      var shield = new THREE.Mesh(new THREE.SphereGeometry(2.2, 12, 10), new THREE.MeshBasicMaterial({ color: col, transparent: true, opacity: 0 }));
      root.add(shield);
      root.userData = { isRemote: true, nid: r.nid, name: r.name, team: r.team, hp: 1, maxHp: 1, reportedHp: 1, build: r.build || null,
                        shield: shield, eng: model.eng, fireCol: col, col: col, speed: 0 };
      root.visible = false;
      scene.add(root);
      return { nid: r.nid, name: r.name, team: r.team, enemy: !mine, root: root, buf: [], alive: false, label: null };
    }
    function dropShip(s) {
      var i = enemies.indexOf(s.root);
      if (i >= 0) enemies.splice(i, 1);
      disposeGroup(s.root); scene.remove(s.root);
      if (s.label) s.label.style.display = 'none';
    }
    function syncRoster() {
      if (!hello || !live) return;
      var want = {};
      hello.roster.forEach(function(r) { if (r.nid !== hello.you) want[r.nid] = r; });
      Object.keys(ships).forEach(function(k) { if (!want[k]) { dropShip(ships[k]); delete ships[k]; } });
      Object.keys(want).forEach(function(k) { if (!ships[k]) ships[k] = makeShip(want[k]); });
      fitAI();
    }
    // AI only fills the slots no human holds: 4 wingmen + you, 5 enemies
    function fitAI() {
      if (gameMode !== 'team') return;
      var mine = myTeam(), other = mine === 'a' ? 'b' : 'a';
      var wantAllies = Math.max(0, 5 - humans(mine)), wantEnemies = Math.max(0, 5 - humans(other));
      var pendA = 0, pendE = 0;
      _respawnQueue.forEach(function(q) { if (q.type === 'ally') pendA++; else pendE++; });
      while (allies.length + pendA > wantAllies && allies.length) {
        var a = allies.pop(); disposeGroup(a); scene.remove(a);
      }
      while (allies.length + pendA > wantAllies && pendA) {
        for (var i = _respawnQueue.length - 1; i >= 0; i--) if (_respawnQueue[i].type === 'ally') { _respawnQueue.splice(i, 1); pendA--; break; }
      }
      var used = {}; allies.forEach(function(a) { used[a.userData.allyIdx] = 1; });
      _respawnQueue.forEach(function(q) { if (q.type === 'ally') used[q.allyIdx] = 1; });
      for (var idx = 0; idx < 4 && allies.length + pendA < wantAllies; idx++) if (!used[idx]) spawnAlly(idx);
      var aiEnemies = enemies.filter(function(e) { return !e.userData.isRemote; });
      var have = aiEnemies.length + pendE + spawnQ;
      while (have > wantEnemies && spawnQ > 0) { spawnQ--; have--; }
      while (have > wantEnemies && aiEnemies.length) {
        var e = aiEnemies.pop(), k = enemies.indexOf(e);
        if (k >= 0) enemies.splice(k, 1);
        disposeGroup(e); scene.remove(e); have--;
      }
      if (have < wantEnemies) spawnQ += wantEnemies - have;
      refreshAllyHUD();
    }

    function onSnap(m) {
      var t = performance.now(), off = m.t - t;
      // Server clock offset: smoothed, and biased toward the earliest arrivals
      clockOff = clockOff === null ? off : (off > clockOff ? clockOff + (off - clockOff) * 0.05 : clockOff + (off - clockOff) * 0.3);
      for (var i = 0; i < m.s.length; i++) {
        var r = m.s[i], s = ships[r[0]];
        if (!s) continue;
        setAlive(s, r[13] === 1);                 // first: a respawn clears the buffer
        var e = s.buf.length >= BUF_MAX ? s.buf.shift() : { t: 0, p: new THREE.Vector3(), q: new THREE.Quaternion(), v: new THREE.Vector3() };
        e.t = m.t; e.p.set(r[1], r[2], r[3]); e.q.set(r[4], r[5], r[6], r[7]); e.v.set(r[8], r[9], r[10]);
        s.buf.push(e);
        var ud = s.root.userData;
        var unsent = Math.max(0, ud.reportedHp - ud.hp);   // damage we dealt but haven't reported yet
        ud.reportedHp = r[11]; ud.hp = r[11] - unsent; ud.maxHp = Math.max(1, r[12]);
      }
    }
    function setAlive(s, alive) {
      if (alive === s.alive) return;
      s.alive = alive;
      s.root.visible = alive;
      if (alive) { s.buf.length = 0; }
      if (!s.enemy) return;
      var i = enemies.indexOf(s.root);
      if (alive && i < 0) enemies.push(s.root);
      if (!alive && i >= 0) {
        enemies.splice(i, 1);
        explode(s.root.position, 0xff5a3a, 45);
      }
    }

    // Position every remote ship for this frame. The render clock slews toward
    // the server-clock estimate (at most 8% fast/slow) instead of jumping when
    // the estimate is corrected, so ships never visibly speed up or stall.
    var renderOff = null;
    function place(dt) {
      if (clockOff === null) return;
      if (renderOff === null || Math.abs(clockOff - renderOff) > 400) renderOff = clockOff;
      else {
        var step = dt * 1000 * 0.08;
        renderOff += Math.max(-step, Math.min(step, clockOff - renderOff));
      }
      var rt = performance.now() + renderOff - INTERP_MS;
      Object.keys(ships).forEach(function(k) {
        var s = ships[k], b = s.buf, n = b.length;
        if (!n || !s.alive) return;
        var root = s.root;
        if (rt <= b[0].t) { root.position.copy(b[0].p); root.quaternion.copy(b[0].q); return; }
        var last = b[n - 1];
        if (rt >= last.t) {
          var ex = Math.min(rt - last.t, MAX_EXTRAP_MS) / 1000;
          root.position.copy(last.p).addScaledVector(last.v, ex);
          root.quaternion.copy(last.q);
          return;
        }
        for (var i = n - 2; i >= 0; i--) {
          if (b[i].t <= rt) {
            var a = b[i], c = b[i + 1], f = (rt - a.t) / Math.max(1, c.t - a.t);
            root.position.copy(tA.copy(a.p).lerp(tB.copy(c.p), f));
            root.quaternion.copy(qA.copy(a.q).slerp(qB.copy(c.q), f));
            return;
          }
        }
      });
    }

    function labels() {
      if (!labelsEl) labelsEl = document.getElementById('pvp-labels');
      var W = window.innerWidth, H = window.innerHeight, rc = _renderCam(), used = 0;
      Object.keys(ships).forEach(function(k) {
        var s = ships[k];
        if (!s.alive) return;
        proj.copy(s.root.position); proj.y += 3.2; proj.project(rc);
        if (proj.z > 1 || Math.abs(proj.x) > 1.02 || Math.abs(proj.y) > 1.02) return;
        var el = labelPool[used] || (labelPool[used] = labelsEl.appendChild(document.createElement('div')));
        used++;
        var cls = 'pvp-tag ' + (s.enemy ? 'foe' : 'friend');
        if (el.className !== cls) el.className = cls;
        if (el.textContent !== s.name) el.textContent = s.name;
        el.style.transform = 'translate(' + Math.round((proj.x + 1) / 2 * W) + 'px,' + Math.round((1 - proj.y) / 2 * H) + 'px)';
        el.style.display = '';
      });
      for (var i = used; i < labelPool.length; i++) labelPool[i].style.display = 'none';
    }

    return {
      // Called when a lobby/ranked match is about to start, with the socket to talk on
      prepare: function(transport, team) { tx = transport; preTeam = team === 'b' ? 'b' : 'a'; hello = null; clockOff = renderOff = null; },
      active: function() { return live && !!hello; },
      team: myTeam,
      side: myTeam,
      begin: function() { if (!tx) return; live = true; syncRoster(); },
      onMsg: function(m) {
        if (m.type === 'pvp_hello') { hello = { you: m.you, team: m.team, roster: m.roster }; if (live) syncRoster(); }
        else if (m.type === 'pvp_roster') { if (hello) { hello.roster = m.roster; syncRoster(); } }
        else if (!live) return;
        else if (m.type === 'pvp_snap') onSnap(m);
        else if (m.type === 'pvp_hurt') {
          if (playerRespawning || gameState !== 'playing') return;
          _killCam.hit(ships[m.from] && ships[m.from].root, 'gun');
          hp -= _takeDmg(m.dmg);
          _sfxHit(); showDamage(); refreshHUD();
          if (hp <= 0) { hp = 0; startPlayerRespawn(); }
        }
        else if (m.type === 'pvp_kill') {
          var who = function(n) { var s = ships[n]; return s ? s.name : 'A pilot'; };
          if (hello && m.killer === hello.you) {
            kills++; score += 100 * wave; showKillFlash(); _acx.callout('DESTROYED', 'kill');
            _acx.radio('OVERWATCH', 'Splash one! ' + who(m.victim) + ' is down.');
            refreshHUD();
          } else if (hello && m.victim !== hello.you && m.killer) {
            _acx.radio('OVERWATCH', who(m.killer) + ' took out ' + who(m.victim) + '.');
          }
        }
      },
      // Your death (any cause) goes to the server so the last player who hit you gets the kill
      died: function() { if (live && hello) send({ type: 'pvp_died' }); },
      tick: function(dt) {
        if (!live || !hello) return;
        place(dt);
        labels();
        if (gameState !== 'playing') return;
        // Damage our weapons did to enemy players -> server, batched to 10 reports/s
        if ((hitT -= dt) <= 0) {
          hitT = 0.1;
          for (var i = 0; i < enemies.length; i++) {
            var ud = enemies[i].userData;
            if (!ud.isRemote || ud.hp >= ud.reportedHp - 0.01) continue;
            send({ type: 'pvp_hit', to: ud.nid, dmg: Math.round((ud.reportedHp - Math.max(0, ud.hp)) * 10) / 10 });
            ud.reportedHp = ud.hp;
          }
        }
        if ((sendT -= dt) > 0) return;
        sendT = SEND_EVERY;
        var p = camera.position, q = camera.quaternion, v = flight.vel;
        out.p[0] = p.x; out.p[1] = p.y; out.p[2] = p.z;
        out.q[0] = q.x; out.q[1] = q.y; out.q[2] = q.z; out.q[3] = q.w;
        out.v[0] = v.x; out.v[1] = v.y; out.v[2] = v.z;
        out.hp = Math.max(0, hp); out.mhp = maxHp; out.alive = !playerRespawning;
        send(out);
      },
      end: function() {
        Object.keys(ships).forEach(function(k) { dropShip(ships[k]); });
        ships = {}; live = false; hello = null; tx = null; clockOff = renderOff = null;
        labelPool.forEach(function(l) { l.style.display = 'none'; });
      },
      // test hook
      _ships: function() { return Object.keys(ships).map(function(k) { var s = ships[k]; return { nid: s.nid, name: s.name, enemy: s.enemy, alive: s.alive, buf: s.buf.length, pos: s.root.position.toArray() }; }); },
      _hello: function() { return hello; }
    };
  }());

  // Casual online room score (sent by the server); null when not in an online room
  var _roomScore = null;
  function _onlineScore() {
    if (!_stellarOnline || !_roomScore) return null;
    var mine = _pvp.team();
    return { ours: _roomScore[mine] || 0, theirs: _roomScore[mine === 'a' ? 'b' : 'a'] || 0 };
  }

  function startExplore(opts) {
    gameMode = 'explore'; levelCfg = null;
    homeEl.style.display    = 'none'; goEl.style.display  = 'none';
    pauseEl.style.display   = 'none'; hudEl.style.display = 'block';
    crosshair.style.display = 'block';
    bossHpWrap.style.display = 'none'; bossRef = null;
    score = 0; kills = 0; wave = 1;
    _prepPlayerForRun(); heat = 0; overheated = false; fireCd = 0;
    waveTimer = 0; mouseDx = 0; mouseDy = 0; spawnQ = 0;
    missileAmmo = MAX_MISSILES; reloadTimer = 0; lockTarget = null; lockTimer = 0; lockAcquired = false;
    venomCharges = MAX_VENOM_CHARGES; venomRechargeTimer = 0;
    burstQueue = [];
    enemies.concat(pBullets).concat(eBullets).concat(particles).forEach(function(o) {
      var m = o.mesh || o; if (m.parent) m.parent.remove(m);
    });
    enemies = []; pBullets = []; eBullets = []; particles = [];
    _explore.enter(opts);      // starts docked; undocking sets gameState = 'playing'
    if (opts && opts.camp) { maxHp = _modeMaxHp(); hp = maxHp; }
    refreshHUD(); refreshMissileHUD(); refreshVenomHUD();
  }

  // The campaign: an open run from Kepler Station to the Dreadnought (see _explore)
  function startJourney(reset) {
    campaignEl.style.display = 'none'; loreEl.style.display = 'none'; homeEl.style.display = 'none';
    if (reset) _explore.resetJourney();
    campaignLevel = Math.min(_explore.journeyInfo().beat + 1, CAMPAIGN_MAX - 1);
    startExplore({ camp: true });
  }

  // ── Fighter HUD (canvas) ────────────────────────────────────────────────────
  // Green-phosphor head-up display modelled on modern jets, with an amber
  // targeting overlay: gun cross + heat arc, flight-path marker (where you are
  // actually going -- it slides off the nose when you drift), pitch ladder and
  // bank scale referenced to the arena horizon, heading/speed/altitude tapes,
  // G meter, stick cursor, target box with range and a lead pipper.
  var MSL_WARN_UI = 1500;
  var _jetHud = (function() {
    var cv = document.getElementById('jet-hud'), ctx = cv.getContext('2d');
    var W = 0, H = 0, dpr = 1;
    var GREEN = '#5dff9c', GREEN_DIM = 'rgba(93,255,156,0.45)', AMBER = '#ffb347', RED = '#ff4d5e';
    var v = new THREE.Vector3(), fwd = new THREE.Vector3(), right = new THREE.Vector3(), up = new THREE.Vector3();
    var prevPos = new WeakMap(), estVel = new WeakMap();

    function resize() {
      dpr = Math.min(window.devicePixelRatio || 1, 2);
      W = window.innerWidth; H = window.innerHeight;
      cv.width = Math.round(W * dpr); cv.height = Math.round(H * dpr);
    }
    resize();
    window.addEventListener('resize', resize);

    // World point -> screen (CSS px); null if behind the camera
    function toScreen(p) {
      v.copy(p).project(_renderCam());
      if (v.z > 1) return null;
      return { x: (v.x + 1) / 2 * W, y: (1 - v.y) / 2 * H };
    }
    function line(x1, y1, x2, y2) { ctx.beginPath(); ctx.moveTo(x1, y1); ctx.lineTo(x2, y2); ctx.stroke(); }
    function text(t, x, y, align, size, col) {
      ctx.font = 'bold ' + Math.round(size * _uiScale) + 'px "Barlow Condensed", sans-serif';
      ctx.textAlign = align || 'center'; ctx.fillStyle = col || GREEN; ctx.fillText(t, x, y);
    }

    function pickTarget() {
      if (lockTarget && lockTarget.parent) return lockTarget;
      if (_acx.state.target && _acx.state.target.parent) return _acx.state.target;
      var best = null, bestScore = 1e9;
      for (var i = 0; i < enemies.length; i++) {
        var e = enemies[i];
        v.subVectors(e.position, camera.position);
        var d = v.length(); if (d < 0.01) continue;
        var dot = v.divideScalar(d).dot(fwd);
        if (dot < 0.2) continue;
        var score = d * (2 - dot);                 // prefer close and near the nose
        if (score < bestScore) { bestScore = score; best = e; }
      }
      return best;
    }

    function draw(dt) {
      ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
      ctx.clearRect(0, 0, W, H);
      if (gameState !== 'playing' && gameState !== 'paused') { cv.style.display = 'none'; return; }
      cv.style.display = 'block';
      var s = _uiScale, cx = W / 2, cy = H / 2;
      fwd.set(0, 0, -1).applyQuaternion(camera.quaternion);
      right.set(1, 0, 0).applyQuaternion(camera.quaternion);
      up.set(0, 1, 0).applyQuaternion(camera.quaternion);
      ctx.lineWidth = Math.max(1, 1.6 * s); ctx.strokeStyle = GREEN; ctx.lineCap = 'round';
      ctx.shadowColor = 'rgba(93,255,156,0.6)'; ctx.shadowBlur = hasTouchScreen ? 0 : 6;

      // ── Pitch ladder + horizon, rotated by bank ─────────────────────────
      // (cockpit view only; the chase view keeps the screen clear like Ace Combat)
      var chase = _isChase();
      var pitch = Math.asin(Math.max(-1, Math.min(1, fwd.y)));
      var bank = Math.atan2(right.y, up.y);
      var pxPerRad = (H / 2) / Math.tan(camera.fov * Math.PI / 360);
      if (!chase) {
      ctx.save();
      ctx.beginPath(); ctx.rect(cx - 230 * s, cy - 190 * s, 460 * s, 380 * s); ctx.clip();
      ctx.translate(cx, cy); ctx.rotate(bank);
      for (var deg = -90; deg <= 90; deg += 10) {
        var y = (pitch - deg * Math.PI / 180) * pxPerRad * -1;
        if (Math.abs(y) > 200 * s) continue;
        var half = (deg === 0 ? 210 : 70) * s, gap = 34 * s;
        ctx.strokeStyle = deg === 0 ? GREEN : GREEN_DIM;
        ctx.setLineDash(deg < 0 ? [8 * s, 6 * s] : []);
        line(-half, -y, -gap, -y); line(gap, -y, half, -y);
        if (deg !== 0) {
          var tick = (deg > 0 ? 8 : -8) * s;
          line(-half, -y, -half, -y + tick); line(half, -y, half, -y + tick);
          text(String(Math.abs(deg)), -half - 16 * s, -y + 4 * s, 'center', 10, GREEN_DIM);
          text(String(Math.abs(deg)),  half + 16 * s, -y + 4 * s, 'center', 10, GREEN_DIM);
        }
      }
      ctx.setLineDash([]);
      ctx.restore();

      // ── Bank scale + pointer ────────────────────────────────────────────
      ctx.strokeStyle = GREEN_DIM;
      var R = 170 * s;
      [-60, -45, -30, -20, -10, 0, 10, 20, 30, 45, 60].forEach(function(b) {
        var a = (b - 90) * Math.PI / 180, len = (b % 30 === 0 ? 12 : 7) * s;
        line(cx + Math.cos(a) * R, cy + Math.sin(a) * R, cx + Math.cos(a) * (R - len), cy + Math.sin(a) * (R - len));
      });
      ctx.strokeStyle = GREEN;
      var ba = -bank - Math.PI / 2;
      var bx = cx + Math.cos(ba) * (R + 4 * s), by = cy + Math.sin(ba) * (R + 4 * s);
      ctx.beginPath(); ctx.moveTo(bx, by);
      ctx.lineTo(bx + Math.cos(ba + 2.6) * 10 * s, by + Math.sin(ba + 2.6) * 10 * s);
      ctx.lineTo(bx + Math.cos(ba - 2.6) * 10 * s, by + Math.sin(ba - 2.6) * 10 * s);
      ctx.closePath(); ctx.stroke();
      }

      // ── Gun cross ("waterline") + heat arc ──────────────────────────────
      // Drawn where the nose points; in chase view that is ahead of the ship
      var hudCx = cx, hudCy = cy;
      if (chase) {
        var aimP = toScreen(v.copy(camera.position).addScaledVector(fwd, 300));
        if (aimP) { cx = aimP.x; cy = aimP.y; }
      }
      ctx.strokeStyle = overheated ? RED : GREEN;
      var g = 10 * s;
      line(cx - 3 * g, cy, cx - g, cy); line(cx - g, cy, cx - g / 2, cy + g / 2); line(cx - g / 2, cy + g / 2, cx, cy);
      line(cx + 3 * g, cy, cx + g, cy); line(cx + g, cy, cx + g / 2, cy + g / 2); line(cx + g / 2, cy + g / 2, cx, cy);
      line(cx, cy - g, cx, cy - 2 * g);
      ctx.lineWidth = Math.max(2, 3 * s);
      ctx.strokeStyle = heat > 80 || overheated ? RED : heat > 55 ? AMBER : GREEN_DIM;
      ctx.beginPath(); ctx.arc(cx, cy, 34 * s, -Math.PI / 2, -Math.PI / 2 + Math.PI * 2 * Math.min(1, heat / 100)); ctx.stroke();
      ctx.lineWidth = Math.max(1, 1.6 * s);
      cx = hudCx; cy = hudCy;

      // ── Flight path marker: where momentum is carrying the ship ─────────
      if (flight.vel.lengthSq() > 1 && !chase) {
        var fp = toScreen(v.copy(camera.position).addScaledVector(flight.vel, 40));
        if (fp) {
          ctx.strokeStyle = GREEN; var r = 7 * s;
          ctx.beginPath(); ctx.arc(fp.x, fp.y, r, 0, Math.PI * 2); ctx.stroke();
          line(fp.x - r, fp.y, fp.x - 2.4 * r, fp.y); line(fp.x + r, fp.y, fp.x + 2.4 * r, fp.y); line(fp.x, fp.y - r, fp.x, fp.y - 2 * r);
        }
      }

      // ── Stick cursor (desktop virtual joystick position) ───────────────
      if (!flight.touchStick && !hasTouchScreen) {
        ctx.strokeStyle = GREEN_DIM;
        ctx.globalAlpha = 0.35; ctx.beginPath(); ctx.arc(cx, cy, 110 * s, 0, Math.PI * 2); ctx.stroke(); ctx.globalAlpha = 1;
        var sx = cx + flight.stick.x * 110 * s, sy = cy + flight.stick.y * 110 * s;
        if (flight.stick.lengthSq() > 0.0004) line(cx, cy, sx, sy);
        ctx.strokeStyle = GREEN;
        ctx.beginPath(); ctx.arc(sx, sy, 5 * s, 0, Math.PI * 2); ctx.stroke();
      }

      // ── Heading tape ─────────────────────────────────────────────────────
      var hdg = (Math.atan2(fwd.x, -fwd.z) * 180 / Math.PI + 360) % 360;
      var tapeW = 300 * s, ty = 64 * s, pxPerDeg = tapeW / 60;
      ctx.save(); ctx.beginPath(); ctx.rect(cx - tapeW / 2, ty - 22 * s, tapeW, 40 * s); ctx.clip();
      ctx.strokeStyle = GREEN_DIM;
      for (var d = Math.floor((hdg - 35) / 5) * 5; d <= hdg + 35; d += 5) {
        var hx = cx + (d - hdg) * pxPerDeg, major = ((d % 30) + 30) % 30 === 0;
        line(hx, ty, hx, ty - (major ? 10 : 5) * s);
        if (major) text(String(((d % 360) + 360) % 360 / 10 | 0).padStart(2, '0'), hx, ty - 13 * s, 'center', 10, GREEN_DIM);
      }
      ctx.restore();
      ctx.strokeStyle = GREEN;
      ctx.strokeRect(cx - 22 * s, ty + 4 * s, 44 * s, 18 * s);
      text(String(Math.round(hdg)).padStart(3, '0'), cx, ty + 18 * s, 'center', 12);

      // ── Speed tape (left) and altitude tape (right) ────────────────────
      function tape(xEdge, dir, value, unit, label, step) {
        var th = 240 * s, ppu = th / (step * 8), x0 = xEdge;
        ctx.save(); ctx.beginPath(); ctx.rect(x0 - (dir < 0 ? 70 * s : 0), cy - th / 2, 70 * s, th); ctx.clip();
        ctx.strokeStyle = GREEN_DIM;
        for (var k = Math.floor((value - step * 5) / step) * step; k <= value + step * 5; k += step) {
          var yy = cy - (k - value) * ppu;
          line(x0, yy, x0 + dir * 10 * s, yy);
          text(String(k), x0 + dir * 16 * s, yy + 4 * s, dir < 0 ? 'right' : 'left', 10, GREEN_DIM);
        }
        ctx.restore();
        ctx.strokeStyle = GREEN;
        var bw = 64 * s, bxx = dir < 0 ? x0 - bw - 4 * s : x0 + 4 * s;
        ctx.clearRect(bxx, cy - 11 * s, bw, 22 * s);
        ctx.strokeRect(bxx, cy - 11 * s, bw, 22 * s);
        text(String(Math.round(value)), bxx + bw / 2, cy + 5 * s, 'center', 13);
        text(label, bxx + bw / 2, cy - th / 2 - 8 * s, 'center', 10, GREEN_DIM);
      }
      var spd = Math.max(0, curThrust) * 10;     // display scale: arena units/s x10
      tape(cx - 250 * s, -1, spd, 'KT', 'SPD', 20);
      tape(cx + 250 * s, 1, (camera.position.y + 200) * 10, 'FT', 'ALT', 100);

      // Throttle caret beside the speed tape
      var thr = (accelerating || flight.boosting || _abActive('afterburner')) ? 1 : flight.throttle;
      var tx = cx - 330 * s, th2 = 160 * s;
      ctx.strokeStyle = GREEN_DIM; ctx.strokeRect(tx, cy - th2 / 2, 8 * s, th2);
      ctx.fillStyle = (_abActive('afterburner') || flight.boosting) ? AMBER : GREEN;
      ctx.fillRect(tx, cy + th2 / 2 - th2 * thr, 8 * s, th2 * thr);
      text('THR ' + Math.round(thr * 100) + '%' + (_abActive('afterburner') ? ' AB' : flight.boosting ? ' BST' : ''), tx + 4 * s, cy + th2 / 2 + 16 * s, 'center', 9, GREEN_DIM);
      // Boost fuel (F) beside the throttle
      if (!hasTouchScreen) {
        var bx = tx - 14 * s;
        ctx.strokeStyle = GREEN_DIM; ctx.strokeRect(bx, cy - th2 / 2, 5 * s, th2);
        ctx.fillStyle = flight.boostFuel > BOOST.min ? AMBER : GREEN_DIM;
        ctx.fillRect(bx, cy + th2 / 2 - th2 * flight.boostFuel, 5 * s, th2 * flight.boostFuel);
        text('BST', bx + 2.5 * s, cy - th2 / 2 - 8 * s, 'center', 8, GREEN_DIM);
      }

      // G meter + Mach-style readout, lower left of the gun cross
      text('G ' + flight.gLoad.toFixed(1), cx - 250 * s, cy + 150 * s, 'right', 12, flight.gLoad > 6 ? AMBER : GREEN);

      // ── Ace Combat layer: enemy markers, seeker, missiles, alert ─────────
      var S = _acx.state;
      ctx.shadowColor = 'rgba(255,179,71,0.6)';
      for (var mi2 = 0; mi2 < enemies.length; mi2++) {
        var en = enemies[mi2];
        if (en === S.target) continue;
        var es = toScreen(en.position);
        if (!es || es.x < 0 || es.y < 0 || es.x > W || es.y > H) continue;
        var ed = camera.position.distanceTo(en.position), eb = Math.max(6, Math.min(16, 300 / Math.max(ed, 1))) * s;
        ctx.strokeStyle = 'rgba(255,179,71,0.75)';
        line(es.x - eb, es.y - eb, es.x - eb / 2, es.y - eb); line(es.x - eb, es.y - eb, es.x - eb, es.y - eb / 2);
        line(es.x + eb, es.y + eb, es.x + eb / 2, es.y + eb); line(es.x + eb, es.y + eb, es.x + eb, es.y + eb / 2);
        line(es.x + eb, es.y - eb, es.x + eb / 2, es.y - eb); line(es.x + eb, es.y - eb, es.x + eb, es.y - eb / 2);
        line(es.x - eb, es.y + eb, es.x - eb / 2, es.y + eb); line(es.x - eb, es.y + eb, es.x - eb, es.y + eb / 2);
        if (ed < 700) text(Math.round(ed * 10) + '', es.x, es.y + eb + 12 * s, 'center', 9, 'rgba(255,179,71,0.75)');
      }
      // Seeker circle closes on the target while locking; turns red when locked
      if (S.target && S.target.parent && !playerRespawning) {
        var sk = toScreen(S.target.position);
        if (sk) {
          var lockFrac = Math.min(1, S.lockT / STDM.lockTime);
          if (S.locked) {
            ctx.strokeStyle = RED; ctx.lineWidth = Math.max(2, 2.4 * s);
            var lr = 22 * s;
            ctx.strokeRect(sk.x - lr, sk.y - lr, 2 * lr, 2 * lr);
            text('LOCK', sk.x, sk.y - lr - 6 * s, 'center', 11, RED);
            ctx.lineWidth = Math.max(1, 1.6 * s);
          } else if (S.lockT > 0) {
            var sr = (70 - 48 * lockFrac) * s;
            ctx.strokeStyle = AMBER; ctx.beginPath(); ctx.arc(sk.x, sk.y, sr, 0, Math.PI * 2); ctx.stroke();
          }
        }
      }
      // Stores: missile count and pylon readiness, lower right
      var mx = cx + 250 * s, my = cy + 150 * s;
      text('MSL ' + S.ammo, mx, my, 'left', 13, S.ammo ? GREEN : RED);
      for (var pi = 0; pi < 2; pi++) {
        var ready = S.pylon[pi] <= 0 && S.ammo > pi;
        ctx.strokeStyle = GREEN; ctx.strokeRect(mx + pi * 16 * s, my + 8 * s, 10 * s, 20 * s);
        var fill = S.ammo > pi ? 1 - S.pylon[pi] / STDM.reload : 0;
        ctx.fillStyle = ready ? GREEN : GREEN_DIM;
        ctx.fillRect(mx + pi * 16 * s, my + 8 * s + 20 * s * (1 - fill), 10 * s, 20 * s * fill);
      }
      if (flight.highG && flight.stick.lengthSq() > 0.04) text('HIGH-G', cx - 250 * s, cy + 168 * s, 'right', 11, AMBER);
      // Missile warning: where every tracking missile is and how close.
      // On screen: a red bracket on the missile. Off screen: an arrow round the
      // crosshair pointing at it, growing as it closes. Each carries range,
      // time to impact and a clock bearing; the banner shows the nearest one.
      if (S.alert) {
        var near = null, now2 = performance.now(), rc2 = _renderCam();
        S.eMsls.forEach(function(em) {
          if (!em.tracking || em.d == null || em.d > MSL_WARN_UI) return;
          if (!near || em.d < near.d) near = em;
          v.subVectors(em.mesh.position, camera.position);
          var len = v.length() || 1, close = 1 - Math.min(1, em.d / MSL_WARN_UI);       // 0 far .. 1 on you
          var tti = em.close > 2 ? em.d / em.close : null;
          var az = Math.atan2(v.dot(right), v.dot(fwd)), hr = ((Math.round(az / (Math.PI / 6)) % 12) + 12) % 12 || 12;
          var el = v.dot(up) / len;
          em.clock = hr + " O'CLOCK" + (el > 0.3 ? ' HIGH' : el < -0.3 ? ' LOW' : '');
          var label = Math.round(em.d) + ' m' + (tti != null && tti < 30 ? '  ·  ' + tti.toFixed(1) + ' s' : '');
          _projV.copy(em.mesh.position).project(rc2);
          var onScreen = _projV.z < 1 && Math.abs(_projV.x) < 0.94 && Math.abs(_projV.y) < 0.9;
          ctx.strokeStyle = RED; ctx.fillStyle = RED;
          if (onScreen) {
            var mx = (_projV.x + 1) / 2 * W, my = (1 - _projV.y) / 2 * H, b = (14 + close * 22) * s, k = b * 0.45;
            ctx.lineWidth = Math.max(2, (2 + close * 2) * s);
            ctx.beginPath();                                   // corner brackets
            [[-1, -1], [1, -1], [1, 1], [-1, 1]].forEach(function(c) {
              ctx.moveTo(mx + c[0] * b, my + c[1] * (b - k)); ctx.lineTo(mx + c[0] * b, my + c[1] * b); ctx.lineTo(mx + c[0] * (b - k), my + c[1] * b);
            });
            ctx.stroke();
            text('MSL ' + label, mx, my + b + 14 * s, 'center', 11, RED);
          } else {
            var ang = Math.atan2(-v.dot(up), v.dot(right));
            if (v.dot(fwd) < 0 && Math.abs(v.dot(up)) < 0.2 * len) ang = Math.PI / 2;   // dead astern: point down, "behind you"
            var rr = (150 - close * 40) * s, ax2 = cx + Math.cos(ang) * rr, ay2 = cy + Math.sin(ang) * rr, sz = 1 + close * 1.4;
            ctx.beginPath();
            ctx.moveTo(ax2 + Math.cos(ang) * 16 * sz * s, ay2 + Math.sin(ang) * 16 * sz * s);
            ctx.lineTo(ax2 + Math.cos(ang + 2.4) * 10 * sz * s, ay2 + Math.sin(ang + 2.4) * 10 * sz * s);
            ctx.lineTo(ax2 + Math.cos(ang - 2.4) * 10 * sz * s, ay2 + Math.sin(ang - 2.4) * 10 * sz * s);
            ctx.fill();
            var lx = cx + Math.cos(ang) * (rr + 34 * s), ly = cy + Math.sin(ang) * (rr + 30 * s);
            text(label, lx, ly, 'center', 11, RED);
            text(em.clock, lx, ly + 13 * s, 'center', 10, RED);
          }
        });
        if (near) {
          var cl = 1 - Math.min(1, near.d / MSL_WARN_UI);
          var period = 90 + (1 - cl) * 260;                    // the banner flashes faster as it closes
          if ((now2 / period | 0) % 2) {
            ctx.strokeStyle = RED; ctx.lineWidth = Math.max(2, 2.5 * s);
            ctx.strokeRect(cx - 120 * s, cy - 156 * s, 240 * s, 40 * s);
            text('MISSILE', cx, cy - 138 * s, 'center', 16, RED);
          }
          var tt = near.close > 2 ? near.d / near.close : null;
          text(Math.round(near.d) + ' m' + (tt != null && tt < 30 ? '  ·  IMPACT ' + tt.toFixed(1) + ' s' : '') + '  ·  ' + near.clock, cx, cy - 122 * s, 'center', 11, RED);
          // last 250 m: the screen edges flash red
          if (near.d < 250 && (now2 / 120 | 0) % 2) {
            ctx.lineWidth = 10 * s; ctx.strokeStyle = 'rgba(255,60,70,' + (0.35 + 0.4 * (1 - near.d / 250)).toFixed(2) + ')';
            ctx.strokeRect(5 * s, 5 * s, W - 10 * s, H - 10 * s);
          }
          ctx.lineWidth = Math.max(1, 1.6 * s);
        }
      }

      // ── Target designator + lead pipper ─────────────────────────────────
      ctx.shadowColor = 'rgba(255,179,71,0.6)';
      var tgt = pickTarget();
      for (var i = 0; i < enemies.length; i++) {      // track enemy velocity for leading shots
        var e = enemies[i], pp = prevPos.get(e);
        if (pp && dt > 0) { var ev = estVel.get(e) || new THREE.Vector3(); ev.subVectors(e.position, pp).divideScalar(dt); estVel.set(e, ev); }
        if (!pp) prevPos.set(e, e.position.clone()); else pp.copy(e.position);
      }
      if (tgt) {
        var ts = toScreen(tgt.position);
        var dist = camera.position.distanceTo(tgt.position);
        if (ts) {
          var bs = Math.max(14, Math.min(60, 900 / Math.max(dist, 1))) * s;
          ctx.strokeStyle = (tgt === lockTarget && lockAcquired) ? RED : AMBER;
          ctx.beginPath(); ctx.moveTo(ts.x, ts.y - bs); ctx.lineTo(ts.x + bs, ts.y); ctx.lineTo(ts.x, ts.y + bs); ctx.lineTo(ts.x - bs, ts.y); ctx.closePath(); ctx.stroke();
          text(Math.round(dist * 10) + ' M', ts.x + bs + 6 * s, ts.y - bs + 8 * s, 'left', 10, AMBER);
          if (tgt.userData.maxHp) {
            var frac = Math.max(0, tgt.userData.hp / tgt.userData.maxHp);
            ctx.fillStyle = AMBER; ctx.fillRect(ts.x - bs, ts.y + bs + 5 * s, 2 * bs * frac, 3 * s);
          }
        }
        // Lead pipper: aim here so projectiles (fired along the nose) meet the target
        var ps = wep && wep.spd > 0 && !wep.homing ? wep.spd : 0;
        var tv = estVel.get(tgt);
        if (ps && tv) {
          var tHit = dist / ps;
          for (var it = 0; it < 2; it++) {            // refine once for the target's motion
            v.copy(tgt.position).addScaledVector(tv, tHit).addScaledVector(flight.vel, -tHit);
            tHit = camera.position.distanceTo(v) / ps;
          }
          var lp = toScreen(v.copy(tgt.position).addScaledVector(tv, tHit).addScaledVector(flight.vel, -tHit));
          if (lp) {
            ctx.strokeStyle = AMBER;
            ctx.beginPath(); ctx.arc(lp.x, lp.y, 9 * s, 0, Math.PI * 2); ctx.stroke();
            ctx.fillStyle = AMBER; ctx.fillRect(lp.x - 1.5 * s, lp.y - 1.5 * s, 3 * s, 3 * s);
          }
        }
      }
      ctx.shadowBlur = 0;
    }
    return { draw: draw };
  }());

  // ── Global pilot chat (lives on the home screen) ────────────────────────────
  // Runs over the shared, signed-in server connection; the server moderates
  // every message and may answer with warnings, blocks or a mute.
  var _chat = (function() {
    var CHAT_MIN_INTERVAL_MS = 800; // matches the server's per-socket rate limit
    var open = false, joined = false, unread = 0, lastSentAt = 0, mutedUntil = 0, muteT = null;
    var panel    = document.getElementById('chat-panel');
    var msgsEl   = document.getElementById('chat-msgs');
    var input    = document.getElementById('chat-input');
    var sendBtn  = document.getElementById('chat-send');
    var dot      = document.getElementById('chat-dot');
    var countEl  = document.getElementById('chat-count');
    var unreadEl = document.getElementById('chat-unread');

    function refreshInput() {
      var online = _net.isReady() && joined;
      var muted = mutedUntil > Date.now();
      dot.classList.toggle('off', !online);
      input.disabled = !online || muted; sendBtn.disabled = !online || muted;
      input.placeholder = muted ? 'Muted until ' + new Date(mutedUntil).toLocaleTimeString([], { hour:'2-digit', minute:'2-digit' })
                        : online ? 'Transmit to all pilots…' : 'Connecting…';
      if (!online) countEl.textContent = 'OFFLINE';
    }
    function setMuted(until) {
      mutedUntil = until || 0;
      if (muteT) { clearTimeout(muteT); muteT = null; }
      if (mutedUntil > Date.now()) muteT = setTimeout(function() { mutedUntil = 0; refreshInput(); }, mutedUntil - Date.now() + 500);
      refreshInput();
    }
    function join() { if (open && !joined && _loggedIn) _net.send({ type: 'chat_join' }); }

    function appendLine(m, sys) {
      if (!sys && m.user && _blockedNames[String(m.user).toLowerCase()]) return;   // blocked pilot
      var empty = msgsEl.querySelector('.chat-empty'); if (empty) empty.remove();
      var line = document.createElement('div');
      if (sys) {
        line.className = 'chat-line sys sys-' + (sys || 'info');
        line.textContent = m.text;
      } else {
        line.className = 'chat-line' + (m.user === _displayName ? ' mine' : '');
        var u = document.createElement('span'); u.className = 'cl-user'; u.textContent = m.user;
        line.appendChild(u);
        line.appendChild(document.createTextNode(m.text));
      }
      msgsEl.appendChild(line);
      msgsEl.scrollTop = msgsEl.scrollHeight;
    }
    function notify(text, level) {
      appendLine({ text: text }, level);
      if (!open) { unread++; updateUnread(); }
    }

    _net.on('chat_history', function(m) {
      joined = true;
      msgsEl.innerHTML = '';
      if (!m.messages || !m.messages.length) msgsEl.innerHTML = '<div class="chat-empty">NO TRANSMISSIONS YET</div>';
      (m.messages || []).forEach(function(x) { appendLine(x); });
      refreshInput();
      if (open) input.focus();
    });
    _net.on('chat_msg', function(m) { appendLine(m); if (!open) { unread++; updateUnread(); } });
    _net.on('chat_presence', function(m) { countEl.textContent = m.count + ' ONLINE'; });
    _net.on('mod_notice', function(m) { notify(m.text, m.level === 'warning' ? 'warn' : m.level === 'blocked' ? 'block' : 'info'); });
    _net.on('mod_status', function(m) { setMuted(m.mutedUntil); notify(m.text, 'block'); });
    _net.on('auth_ok', function(m) { setMuted(m.mutedUntil); joined = false; join(); });
    _net.on('_open',  refreshInput);
    _net.on('_close', function() { joined = false; refreshInput(); });

    function updateUnread() {
      unreadEl.style.display = unread > 0 ? 'inline-block' : 'none';
      unreadEl.textContent = unread > 9 ? '9+' : unread;
    }
    function toggle() {
      open = !open;
      panel.classList.toggle('show', open);
      if (open) { unread = 0; updateUnread(); _net.connect(); join(); refreshInput(); if (!input.disabled) input.focus(); }
    }
    function sendMsg() {
      var text = input.value.trim();
      if (!text || input.disabled) return;
      var now = Date.now();
      if (now - lastSentAt < CHAT_MIN_INTERVAL_MS) return; // keep the text so it isn't silently lost
      lastSentAt = now;
      _net.send({ type: 'chat_msg', text: text });
      input.value = '';
    }
    function reset() {
      open = false; joined = false; panel.classList.remove('show');
      setMuted(0);
      unread = 0; updateUnread();
      msgsEl.innerHTML = '<div class="chat-empty">NO TRANSMISSIONS YET</div>';
      refreshInput();
    }

    document.getElementById('chat-toggle').addEventListener('click', toggle);
    sendBtn.addEventListener('click', sendMsg);
    // The game's document-level key handlers preventDefault Space (fire) unconditionally,
    // which would make spaces untypeable here -- keep chat keystrokes away from them.
    input.addEventListener('keydown', function(e) { e.stopPropagation(); if (e.key === 'Enter') sendMsg(); });
    input.addEventListener('keyup', function(e) { e.stopPropagation(); });

    return { reset: reset };
  }());

  // ── Ranked 5v5 (server-matched team score race) ────────────────────────────
  // The server queues by tier, balances two teams and decides the result from
  // each team's combined (cheat-checked) kills. The battle itself is the usual
  // team battle; this module handles queue UI, score display and RP results.
  var RANK_TIERS = ['ROOKIE','PILOT','CAPTAIN','MAJOR','VETERAN','PLANETARY','GALACTIC','SINGULARITY',
                    'CATACLYSMIC','UNIVERSAL','MULTIVERSAL','CHOSEN','ASCENDING','TRANSCENDING','RIFTER'];
  var _ranked = (function() {
    var state = { active: false, ours: 0, theirs: 0, standing: null, reportT: null, startT: null, lock: null };
    var ov = document.getElementById('ranked-overlay');
    var el = function(id) { return document.getElementById(id); };

    function tierLabel(t) { return '<span class="rk-' + t + '">' + RANK_TIERS[t] + '</span>'; }
    function renderBadge() {
      var r = state.standing, box = el('home-rank');
      if (!r) { box.innerHTML = ''; return; }
      var pct = r.tier === 14 ? 100 : Math.min(100, r.progress);
      box.innerHTML = '<span class="rank-badge rk-' + r.tier + '">' + RANK_TIERS[r.tier] + '</span>' +
        '<span class="rank-bar rk-' + r.tier + '"><i style="width:' + pct + '%"></i></span>' +
        '<span>' + r.rp + ' RP · ' + r.wins + 'W ' + r.losses + 'L</span>';
    }
    function show(mode) {
      ov.style.display = 'flex';
      el('rq-spin').style.display = mode === 'search' ? '' : 'none';
      el('rq-teams').style.display = mode === 'found' ? 'flex' : 'none';
      el('rq-cancel').style.display = mode === 'search' ? '' : 'none';
    }
    function hide() { ov.style.display = 'none'; if (!state.active && !state.startT) state.lock = null; }

    el('ranked-btn').addEventListener('click', function() {
      el('rq-title').textContent = 'SEARCHING';
      el('rq-window').textContent = 'CONNECTING…'; el('rq-sub').textContent = '';
      show('search');
      // The ship you queue with is the ship you fly: locked until the match ends
      state.lock = build ? _copyBuild(build) : null;
      _net.send({ type: 'ranked_queue_join', build: _buildForServer(), skin: skin });
    });
    el('rq-cancel').addEventListener('click', function() { _net.send({ type: 'ranked_queue_leave' }); hide(); });

    _net.on('auth_ok', function(m) { if (m.rank) { state.standing = m.rank; renderBadge(); } });
    _net.on('ranked_standing', function(m) { state.standing = m.rank; renderBadge(); });
    _net.on('ranked_error', function(m) { el('rq-window').textContent = m.msg; if (!state.active && !state.startT) state.lock = null; });
    _net.on('ranked_queue_left', hide);
    _net.on('ranked_queue', function(q) {
      if (ov.style.display === 'none' || state.active) return;
      var lo = q.minTier, hi = Math.min(14, q.maxTier);
      el('rq-window').innerHTML = (lo === hi ? tierLabel(lo) : tierLabel(lo) + ' — ' + tierLabel(hi)) + '  (±' + q.range + ')';
      var secs = Math.floor(q.waitedMs / 1000);
      el('rq-sub').textContent = secs + 's searching · ' + q.queued + ' in queue · ' +
        (q.power ? 'ship power ' + q.power + ' ±' + q.powerRange + '% · ' : '') +
        (q.nextExpansionIn ? 'range widens in ' + q.nextExpansionIn + 's' : 'widest range (±3)');
    });

    _net.on('ranked_match', function(m) {
      _pvp.prepare(function(msg) { _net.send(msg); }, m.team);   // the server joins us to the match's ship sync now
      show('found');
      el('rq-title').textContent = 'MATCH FOUND';
      el('rq-window').textContent = 'TEAM SCORE RACE · MOST COMBINED KILLS IN 2:00 WINS';
      function roster(list) { return list.map(function(p) { return '<div class="rq-row"><span>' + _esc(p.name) + '</span>' + tierLabel(p.tier) + '</div>'; }).join(''); }
      el('rq-ours').innerHTML = roster(m.teammates);
      el('rq-theirs').innerHTML = roster(m.opponents);
      el('rq-ours-h').textContent = 'YOUR TEAM · AVG ' + m.avgTier.toFixed(1);
      el('rq-theirs-h').textContent = 'RIVALS · AVG ' + m.opponentAvgTier.toFixed(1);
      var t0 = Date.now() + m.startsIn;
      if (state.startT) clearInterval(state.startT);
      state.startT = setInterval(function() {
        var left = Math.ceil((t0 - Date.now()) / 1000);
        el('rq-sub').textContent = left > 0 ? 'Launching in ' + left + '…' : '';
        if (left > 0) return;
        clearInterval(state.startT); state.startT = null;
        state.active = true; state.ours = 0; state.theirs = 0;
        hide();
        // Changed since queueing (another tab, a cloud sync)? Fly the queued ship
        if (state.lock && JSON.stringify(state.lock) !== JSON.stringify(_copyBuild(build))) { build = _copyBuild(state.lock); applyShip(); }
        document.getElementById('hangar-screen').style.display = 'none';
        _teamSeed = 'ranked:' + m.matchId;
        startTeamBattle();
        if (state.reportT) clearInterval(state.reportT);
        state.reportT = setInterval(function() {
          if (state.active && gameMode === 'team') _net.send({ type: 'ranked_report', kills: kills, hp: Math.max(0, Math.round(hp)) });
        }, 2000);
      }, 200);
    });

    _net.on('ranked_score', function(m) { state.ours = m.ours; state.theirs = m.theirs; });
    ['pvp_hello', 'pvp_roster', 'pvp_snap', 'pvp_hurt', 'pvp_kill'].forEach(function(t) { _net.on(t, _pvp.onMsg); });

    _net.on('ranked_result', function(r) {
      state.standing = r.standing; renderBadge();
      if (state.reportT) { clearInterval(state.reportT); state.reportT = null; }
      var wasActive = state.active;
      state.active = false; state.lock = null;
      if (!wasActive || r.left) return;            // forfeited earlier: just update the badge
      var won = r.result === 'win';
      var earned = won ? 1200 + kills * 50 : 200 + kills * 20;
      chips += earned; saveProgress();
      lcLevelEl.textContent = '🏆 RANKED — ' + (won ? 'VICTORY' : r.result === 'draw' ? 'DRAW' : 'DEFEAT');
      lcChipsEl.textContent = 'YOUR TEAM ' + r.ours + '  ·  RIVALS ' + r.theirs + '  ·  YOUR KILLS ' + kills + '  ·  +' + earned.toLocaleString() + ' CHIPS';
      var line = (r.delta >= 0 ? '+' : '') + r.delta + ' RP';
      if (r.underdogBonus) line += won ? '  (+' + r.underdogBonus + ' underdog bonus)' : '  (' + r.underdogBonus + ' less: underdog)';
      line += '  →  ' + RANK_TIERS[r.tierAfter] + ' · ' + r.rpAfter + ' RP';
      if (r.promoted) line += '  ·  ▲ PROMOTED!';
      else if (r.demoted) line += '  ·  ▼ DEMOTED';
      else if (r.floorSaved) line += '  ·  RANK FLOOR HELD';
      lcTotalEl.textContent = line;
      document.getElementById('lc-next-btn').textContent = '← BACK TO MENU';
      lvlcompEl.style.display = 'flex';
    });

    return {
      isActive: function() { return state.active; },
      locked: function() { return !!state.lock; },
      scores: function() { return state; },
      // Leaving a running match: the server counts it as a forfeit (full loss)
      forfeit: function() {
        if (!state.active) return;
        state.active = false; state.lock = null;
        if (state.reportT) { clearInterval(state.reportT); state.reportT = null; }
        _net.send({ type: 'ranked_forfeit' });
      },
      reset: function() { state.standing = null; renderBadge(); state.active = false; if (state.startT) { clearInterval(state.startT); state.startT = null; } hide(); state.lock = null; },
    };
  }());

  // ── Friends, private messages, blocking, play together (server/social.js) ──
  var _social = (function() {
    function el(id) { return document.getElementById(id); }
    var panel = el('friends-panel'), listEl = el('fr-list'), msgEl = el('fr-msg'), toasts = el('social-toasts');
    var data = { friends: [], incoming: [], outgoing: [], blocked: [] };
    var tab = 'friends', dmWith = null, dmName = '', unread = {}, pollT = null, msgT = null;

    function esc(t) { return _esc(String(t == null ? '' : t)); }
    function send(m) { _net.send(m); }
    function note(text, bad) {
      msgEl.textContent = text; msgEl.className = bad ? 'bad' : '';
      clearTimeout(msgT); msgT = setTimeout(function() { msgEl.textContent = ''; }, 5000);
    }
    function badge() {
      var n = data.incoming.length + Object.keys(unread).reduce(function(s, k) { return s + unread[k]; }, 0);
      var b = el('friends-badge');
      b.textContent = n ? String(n) : ''; b.style.display = n ? '' : 'none';
      el('fr-req-n').textContent = data.incoming.length ? '(' + data.incoming.length + ')' : '';
    }
    var STATUS = { online: 'In menus', match: 'In a match', offline: 'Offline' };
    function row(inner, cls) { return '<div class="fr-row ' + (cls || '') + '">' + inner + '</div>'; }
    function btn(act, user, label, cls) { return '<button class="fr-act ' + (cls || '') + '" data-act="' + act + '" data-user="' + esc(user) + '">' + label + '</button>'; }
    function render() {
      Array.prototype.forEach.call(panel.querySelectorAll('.fr-tabs button'), function(b) { b.classList.toggle('on', b.getAttribute('data-tab') === tab); });
      var h = '';
      if (tab === 'friends') {
        var order = { online: 0, match: 1, offline: 2 };
        var fr = data.friends.slice().sort(function(a, b) { return (order[a.status] - order[b.status]) || a.name.localeCompare(b.name); });
        h = fr.length ? fr.map(function(f) {
          var u = unread[f.user] ? '<b class="fr-unread">' + unread[f.user] + '</b>' : '';
          return row('<span class="fr-dot ' + f.status + '"></span><span class="fr-name">' + esc(f.name) + u + '<small>' + STATUS[f.status] + '</small></span>' +
            btn('dm', f.user, 'MESSAGE') + (f.status === 'online' ? btn('invite', f.user, 'INVITE', 'hi') : '') +
            btn('remove', f.user, 'REMOVE', 'dim') + btn('block', f.user, 'BLOCK', 'dim'));
        }).join('') : '<div class="fr-empty">No friends yet. Add a pilot by their name above.</div>';
      } else if (tab === 'requests') {
        h = data.incoming.map(function(f) { return row('<span class="fr-name">' + esc(f.name) + '<small>wants to be friends</small></span>' + btn('accept', f.user, 'ACCEPT', 'hi') + btn('decline', f.user, 'DECLINE', 'dim')); }).join('') +
            data.outgoing.map(function(f) { return row('<span class="fr-name">' + esc(f.name) + '<small>request sent</small></span>' + btn('cancel', f.user, 'CANCEL', 'dim')); }).join('');
        if (!h) h = '<div class="fr-empty">No pending requests.</div>';
      } else {
        h = data.blocked.map(function(f) { return row('<span class="fr-name">' + esc(f.name) + '<small>blocked: no requests, messages, invites or chat</small></span>' + btn('unblock', f.user, 'UNBLOCK', 'dim')); }).join('') ||
            '<div class="fr-empty">You haven\'t blocked anyone.</div>';
      }
      listEl.innerHTML = h;
      badge();
    }

    function open() {
      panel.classList.add('show'); showList();
      send({ type: 'friends_list' });
      clearInterval(pollT); pollT = setInterval(function() { if (panel.classList.contains('show')) send({ type: 'friends_list' }); }, 15000);
      setTimeout(function() { el('fr-name').focus(); }, 30);
    }
    function close() { panel.classList.remove('show'); clearInterval(pollT); dmWith = null; }
    function showList() { el('fr-main').style.display = ''; el('fr-dm').style.display = 'none'; dmWith = null; render(); }
    function openDm(user, name) {
      dmWith = user; dmName = name || user; delete unread[user];
      el('fr-main').style.display = 'none'; el('fr-dm').style.display = '';
      el('fr-dm-name').textContent = dmName;
      el('fr-dm-lines').innerHTML = '<div class="fr-empty">Loading…</div>';
      send({ type: 'dm_history', with: user });
      badge();
      setTimeout(function() { el('fr-dm-text').focus(); }, 30);
    }
    function dmLine(from, text, ts) {
      var mine = from === _currentUser, d = new Date(ts);
      return '<div class="fr-line' + (mine ? ' mine' : '') + '"><span>' + esc(text) + '</span><small>' +
             (mine ? 'You' : esc(dmName)) + ' · ' + d.getHours() + ':' + String(d.getMinutes()).padStart(2, '0') + '</small></div>';
    }
    function sendDm() {
      var t = el('fr-dm-text').value.trim();
      if (!t || !dmWith) return;
      send({ type: 'dm_send', to: dmWith, text: t });
      el('fr-dm-text').value = '';
    }

    // Toasts: requests, invites, messages (buttons only where they make sense)
    function toast(html, buttons, ms) {
      var t = document.createElement('div'); t.className = 'soc-toast';
      t.innerHTML = '<div>' + html + '</div>';
      if (buttons) {
        var bar = document.createElement('div'); bar.className = 'soc-toast-btns';
        buttons.forEach(function(b) {
          var x = document.createElement('button'); x.textContent = b.label; x.className = b.cls || '';
          x.addEventListener('click', function() { if (b.fn() !== false) t.remove(); });
          bar.appendChild(x);
        });
        t.appendChild(bar);
      }
      toasts.appendChild(t);
      setTimeout(function() { t.remove(); }, ms || 9000);
      while (toasts.children.length > 4) toasts.firstChild.remove();
      return t;
    }

    // ── Server messages ──
    _net.on('friends_list', function(m) {
      data = { friends: m.friends || [], incoming: m.incoming || [], outgoing: m.outgoing || [], blocked: m.blocked || [] };
      _blockedNames = {};
      data.blocked.forEach(function(b) { _blockedNames[String(b.name).toLowerCase()] = 1; });
      if (dmWith && !data.friends.some(function(f) { return f.user === dmWith; })) showList();
      else if (!dmWith) render(); else badge();
    });
    _net.on('friends_error', function(m) { note(m.text, true); });
    _net.on('friends_notice', function(m) { note(m.text); if (!panel.classList.contains('show')) toast(esc(m.text)); });
    _net.on('friend_request', function(m) {
      toast('<b>' + esc(m.name) + '</b> wants to be friends', [
        { label: 'ACCEPT', cls: 'hi', fn: function() { send({ type: 'friend_accept', user: m.from }); } },
        { label: 'LATER', fn: function() {} }]);
    });
    _net.on('friend_accepted', function(m) { toast('<b>' + esc(m.name) + '</b> accepted your friend request'); });
    _net.on('dm', function(m) {
      var other = m.from === _currentUser ? m.to : m.from;
      if (dmWith === other && panel.classList.contains('show')) {
        var lines = el('fr-dm-lines'), empty = lines.querySelector('.fr-empty'); if (empty) empty.remove();
        lines.insertAdjacentHTML('beforeend', dmLine(m.from, m.text, m.ts));
        lines.scrollTop = lines.scrollHeight;
        return;
      }
      if (m.from === _currentUser) return;
      unread[other] = (unread[other] || 0) + 1; badge(); if (tab === 'friends' && !dmWith) render();
      toast('<b>' + esc(m.name) + ':</b> ' + esc(m.text.length > 80 ? m.text.slice(0, 80) + '…' : m.text),
            gameState === 'home' ? [{ label: 'REPLY', cls: 'hi', fn: function() { open(); openDm(other, m.name); } }] : null);
    });
    _net.on('dm_history', function(m) {
      if (m.with !== dmWith) return;
      var lines = el('fr-dm-lines');
      lines.innerHTML = m.lines.length ? m.lines.map(function(l) { return dmLine(l.f, l.t, l.ts); }).join('') : '<div class="fr-empty">No messages yet. Say hi.</div>';
      lines.scrollTop = lines.scrollHeight;
    });
    _net.on('friend_invite', function(m) {
      toast('<b>' + esc(m.name) + '</b> invited you to an online 5v5 (same team)', [
        { label: 'JOIN', cls: 'hi', fn: function() {
          if (gameState !== 'home') { toast('Finish or quit your current game first, then accept from the invite.'); return false; }
          send({ type: 'invite_answer', from: m.from, yes: true });
        } },
        { label: 'DECLINE', fn: function() { send({ type: 'invite_answer', from: m.from, yes: false }); } }], 60000);
    });
    // Both players were told to go: open the online lobby; the server seats you together
    _net.on('party_go', function(m) {
      if (gameState !== 'home') { toast(esc(m.name) + ' is ready. Finish your game to join them.'); return; }
      close();
      toast('Joining ' + esc(m.name) + '\'s squad…');
      _stellarConnectOnline();
    });
    _net.on('auth_ok', function() { send({ type: 'friends_list' }); });

    // ── UI wiring ──
    el('friends-btn').addEventListener('click', open);
    el('fr-close').addEventListener('click', close);
    el('fr-dm-back').addEventListener('click', function() { showList(); send({ type: 'friends_list' }); });
    el('fr-add-btn').addEventListener('click', function() {
      var n = el('fr-name').value.trim(); if (!n) return;
      send({ type: 'friend_add', name: n }); el('fr-name').value = ''; note('Request sent to ' + n + '…');
    });
    el('fr-block-btn').addEventListener('click', function() {
      var n = el('fr-name').value.trim(); if (!n) { note('Type the pilot name to block first.', true); return; }
      if (!confirm('Block ' + n + '? They won\'t be able to friend, message or invite you, and you won\'t see their chat.')) return;
      send({ type: 'friend_block', name: n }); el('fr-name').value = '';
    });
    el('fr-dm-send').addEventListener('click', sendDm);
    ['fr-name', 'fr-dm-text'].forEach(function(id) {
      el(id).addEventListener('keydown', function(e) {
        e.stopPropagation();                        // typing never drives the menu or the ship
        if (e.key === 'Enter') { if (id === 'fr-dm-text') sendDm(); else el('fr-add-btn').click(); }
        if (e.key === 'Escape') close();
      });
    });
    panel.querySelector('.fr-tabs').addEventListener('click', function(e) {
      var b = e.target.closest('button'); if (!b) return;
      tab = b.getAttribute('data-tab'); render();
    });
    listEl.addEventListener('click', function(e) {
      var b = e.target.closest('.fr-act'); if (!b) return;
      var act = b.getAttribute('data-act'), user = b.getAttribute('data-user');
      var f = data.friends.concat(data.incoming, data.outgoing, data.blocked).filter(function(x) { return x.user === user; })[0];
      var name = f ? f.name : user;
      if (act === 'dm') openDm(user, name);
      else if (act === 'invite') send({ type: 'friend_invite', user: user });
      else if (act === 'accept') send({ type: 'friend_accept', user: user });
      else if (act === 'decline') send({ type: 'friend_decline', user: user });
      else if (act === 'cancel') send({ type: 'friend_cancel', user: user });
      else if (act === 'unblock') send({ type: 'friend_unblock', user: user });
      else if (act === 'remove') { if (confirm('Remove ' + name + ' from your friends?')) send({ type: 'friend_remove', user: user }); }
      else if (act === 'block') { if (confirm('Block ' + name + '? This also removes them as a friend.')) send({ type: 'friend_block', user: user }); }
    });
    badge();
    return { open: open, close: close, _data: function() { return data; }, _dm: openDm };
  }());

  // ── Flight School: first-time tutorial ───────────────────────────────────────
  // Teaches the controls one at a time (rings to fly through, drones to shoot).
  // Required (no skip) for a newly created account or a first-time guest: until
  // it's finished it starts again every time they reach the menu. It can be
  // replayed from the Controls sheet. Separate from Training, which drills skill.
  var _tut = (function() {
    function key(k) { return 'aegis_tut_' + k + '_' + (_currentUser || ''); }
    var touch = hasTouchScreen;
    var step = -1, stepT = 0, acc = 0, acc2 = 0, flag = false, flag2 = false, rings = [], ringIdx = 0, dummies = [], camStart = '', mslSeen = false, finishT = 0;
    var dom = null;
    var tv = new THREE.Vector3(), tf = new THREE.Vector3(), tr = new THREE.Vector3(), tu = new THREE.Vector3(), prevPos = new THREE.Vector3();
    var ringGeo = null, matNext = null, matLater = null, matDone = null;

    function K(k) { return '<kbd>' + k + '</kbd>'; }
    // Each step: title, how-to (PC / touch), set-up, and a check that returns true when done
    var STEPS = [
      { t: 'THROTTLE UP', pc: 'Press ' + K('W') + ' or scroll the ' + K('mouse wheel') + ' up to go to full throttle.',
        tc: 'Slide the throttle on the left edge all the way up.',
        show: ['touch-throttle-btn'], keys: 'W/S THROTTLE',
        check: function() { return flight.throttle > 0.95; }, prog: function() { return Math.round(flight.throttle * 100) + '%'; } },
      { t: 'STEER', pc: 'Move the ' + K('mouse') + ' to steer. The cursor stays where you leave it, so bring it back to the middle to fly straight. Fly through the rings.',
        tc: 'Drag on the left half of the screen to steer. Fly through the rings.',
        keys: 'MOUSE STEER',
        setup: function() { makeRings(3, 95, 24); }, check: ringsDone },
      { t: 'THROTTLE DOWN', pc: 'Now ' + K('S') + ' or scroll down to drop below 30% throttle. Slower means tighter turns.',
        tc: 'Now slide it back down below 30%. Slower means tighter turns.',
        check: function() { return flight.throttle < 0.3; }, prog: function() { return Math.round(flight.throttle * 100) + '%'; } },
      { t: 'ROLL', pc: 'Hold ' + K('A') + ' or ' + K('D') + ' to roll. Do one full roll. ' + K('B') + ' toggles SUPER ROLL: sideways mouse then spins the ship around its nose, fast.',
        tc: 'Steer hard to one side and keep going to roll the ship over. Do one full roll. S-ROLL (by the throttle) makes sideways steering spin the ship around its nose, fast.',
        show: ['touch-sroll-btn'], keys: 'A/D ROLL · B SUPER ROLL',
        check: function(dt) { acc += Math.abs(flight.ang.z) * dt; return acc > Math.PI * 1.8; },
        prog: function() { return Math.min(100, Math.round(acc / (Math.PI * 1.8) * 100)) + '%'; } },
      { t: 'YAW', pc: 'Hold ' + K('Q') + ' or ' + K('E') + ' to swing the nose left or right without rolling. Good for small aim corrections.',
        tc: 'Tap YAW above the stick, then steer sideways: the nose swings without rolling. Good for small aim corrections.',
        show: ['touch-yaw-btn'], keys: 'Q/E YAW',
        check: function(dt) { if (flight.yawIn || (flight.yawMode && flight.touchStick && Math.abs(flight.stick.x) > 0.3)) acc += dt; return acc > 1.2; },
        prog: function() { return Math.min(100, Math.round(acc / 1.2 * 100)) + '%'; } },
      { t: 'VERTICAL THRUSTERS', pc: 'Hold ' + K('F') + ' to thrust straight up and ' + K('C') + ' to thrust straight down, without pitching the nose. Great for dodging and lining up shots. Try both.',
        tc: 'Hold UP or DN (beside the throttle) to thrust straight up or down without pitching the nose. Great for dodging and lining up shots. Try both.',
        show: ['touch-up-btn', 'touch-dn-btn'], keys: 'F/C UP/DOWN',
        check: function(dt) { if (flight.heaveIn > 0) acc += dt; if (flight.heaveIn < 0) acc2 += dt; return acc > 0.8 && acc2 > 0.8; },
        prog: function() { return 'UP ' + Math.min(100, Math.round(acc / 0.8 * 100)) + '% · DOWN ' + Math.min(100, Math.round(acc2 / 0.8 * 100)) + '%'; } },
      { t: 'AFTERBURNER', pc: 'Hold ' + K('Shift') + ' for the afterburner. It runs on fuel that refills when you let go. Burn through the rings.',
        tc: 'Hold BOOST for the afterburner. It runs on fuel that refills when you let go. Burn through the rings.',
        show: ['touch-boost-btn'], keys: 'SHIFT BOOST',
        setup: function() { makeRings(3, 150, 18); },
        check: function(dt) { if (flight.boost) flag = true; return flag && ringsDone(); } },
      { t: 'HIGH-G TURN', pc: 'The ring is behind you. Hold ' + K('T') + ' while you turn for a much tighter high-G turn.',
        tc: 'The ring is behind you. Hold HI-G while you turn for a much tighter turn.',
        show: ['touch-hig-btn'], keys: 'T HIGH-G',
        setup: function() { makeRings(1, -110, 0); }, check: ringsDone },
      { t: 'GUNS', pc: 'Each gun has its own trigger: ' + K('Left click') + ' fires the left gun, ' + K('Right click') + ' the right. Use both to destroy the 3 target drones. Fire in bursts: the guns share one heat gauge and overheat if you hold on. (Press ' + K('L') + ' any time to link them so either button fires both.)',
        tc: 'Each gun has its own trigger: L FIRE shoots the left gun, R FIRE the right. Use both to destroy the 3 target drones. Fire in bursts: the guns share one heat gauge. (Tap LINK any time so either button fires both.)',
        show: ['touch-lfire-btn', 'touch-fire-btn', 'touch-link-btn'], keys: 'L/R CLICK GUNS · L LINK',
        setup: function() { makeDummies(3, 140); },
        check: function() { if (_trig[0]) flag = true; if (_trig[1]) flag2 = true; return flag && flag2 && dummiesDone(); },
        prog: function() { return dummyProg() + ' · LEFT ' + (flag ? '✓' : '–') + ' RIGHT ' + (flag2 ? '✓' : '–'); } },
      { t: 'MISSILES', pc: 'Press ' + K('Tab') + ' to pick a target and keep it in front of you until it says LOCK. Then ' + K('R') + ' to fire a missile. Finish it off.',
        tc: 'Tap TGT to pick the drone and keep it in front of you until it says LOCK, then tap MSL to fire. Finish it off.',
        show: ['touch-tgt-btn', 'touch-msl-btn'], keys: 'TAB TARGET · R MISSILE',
        setup: function() { makeDummies(1, 260); mslSeen = false; },
        check: function() { if (_acx.state.msls.length) mslSeen = true; return mslSeen && dummiesDone(); }, prog: function() { return mslSeen ? 'missile away' : 'fire a missile'; } },
      { t: 'SHIP ABILITY', pc: 'Press ' + K('G') + ' for your ship ability. Yours depends on your core: right now it is a shield.',
        tc: 'Tap ABILITY for your ship ability. Yours depends on your core: right now it is a shield.',
        show: ['touch-ability-btn'], keys: 'G ABILITY',
        check: function() { return _abT > 0 || _abCd > 0; } },
      { t: 'CAMERA', pc: 'Press ' + K('V') + ' to switch between the cockpit and the chase camera. Use whichever you like.',
        tc: 'Tap CAM to switch between the cockpit and the chase camera. Use whichever you like.',
        show: ['touch-cam-btn'], keys: 'V CAMERA',
        setup: function() { camStart = camView; }, check: function() { return camView !== camStart; } }
    ];

    function E(id) { return document.getElementById(id); }
    function initDom() {
      if (dom) return;
      dom = { intro: E('tut-intro'), card: E('tut-card'), step: E('tut-step'), title: E('tut-title'), text: E('tut-text'),
              prog: E('tut-prog'), dots: E('tut-dots'), mark: E('tut-mark'), done: E('tut-done') };
      E('tut-begin').addEventListener('click', begin);
      E('tut-finish').addEventListener('click', finish);
    }

    // ── Rings ──
    function basis() {
      // Ahead of the ship, levelled; steer back toward the middle of the arena if far out
      tf.set(0, 0, -1).applyQuaternion(camera.quaternion); tf.y *= 0.3; tf.normalize();
      if (camera.position.length() > 380) { tv.copy(camera.position).negate(); tv.y = 0; tf.lerp(tv.normalize(), 0.7).normalize(); }
      tr.crossVectors(tf, _yUp).normalize(); tu.crossVectors(tr, tf).normalize();
    }
    function makeRings(n, gap, wander) {
      clearRings(); basis();
      if (!ringGeo) {
        ringGeo = new THREE.TorusGeometry(9, 0.7, 8, 40);
        matNext = new THREE.MeshBasicMaterial({ color: 0xffb347 });
        matLater = new THREE.MeshBasicMaterial({ color: 0x3fb8ff, transparent: true, opacity: 0.5 });
        matDone = new THREE.MeshBasicMaterial({ color: 0x5dff9c, transparent: true, opacity: 0.35 });
      }
      var prev = camera.position.clone();
      for (var i = 0; i < n; i++) {
        var side = (i % 2 ? 1 : -1) * wander, up = (i % 3 - 1) * wander * 0.4;
        var pos = camera.position.clone().addScaledVector(tf, gap * (i + 1)).addScaledVector(tr, side).addScaledVector(tu, up);
        if (gap < 0) pos = camera.position.clone().addScaledVector(tf, gap).addScaledVector(tu, 6);
        var nrm = gap < 0 ? tf.clone().negate() : pos.clone().sub(prev).normalize();
        var m = new THREE.Mesh(ringGeo, matLater);
        m.position.copy(pos); m.lookAt(tv.copy(pos).add(nrm));
        scene.add(m);
        rings.push({ m: m, n: nrm, done: false });
        prev = pos;
      }
      ringIdx = 0; paintRings();
    }
    function paintRings() { rings.forEach(function(r, i) { r.m.material = r.done ? matDone : i === ringIdx ? matNext : matLater; }); }
    function clearRings() { rings.forEach(function(r) { scene.remove(r.m); }); rings = []; ringIdx = 0; }
    function tickRings() {
      var r = rings[ringIdx]; if (!r) return;
      var a = tv.copy(prevPos).sub(r.m.position).dot(r.n), b = tv.copy(camera.position).sub(r.m.position).dot(r.n);
      if (a < 0 && b >= 0) {                                   // crossed the ring's plane this frame
        tv.copy(camera.position).sub(r.m.position).addScaledVector(r.n, -b);
        if (tv.length() < 10) {
          r.done = true; ringIdx++; paintRings();
          _flashAt(0x5dff9c, 3, 40, r.m.position, 200);
          try { _play('confirm', 0.6); } catch (e) {}
        }
      }
      r.m.rotation.z += 0;                                     // (rings stay put)
    }
    function ringsDone() { return rings.length > 0 && ringIdx >= rings.length; }

    // ── Target drones: real enemies that don't move or shoot ──
    function makeDummies(n, dist) {
      clearDummies(); basis();
      for (var i = 0; i < n; i++) {
        spawnEnemy();
        var e = enemies[enemies.length - 1];
        e.position.copy(camera.position).addScaledVector(tf, dist + i * 40).addScaledVector(tr, (i - (n - 1) / 2) * 38).addScaledVector(tu, (i % 2) * 10);
        e.userData.dummy = true; e.userData.hp = e.userData.maxHp = n > 1 ? 60 : 180;
        e.lookAt(camera.position);
        dummies.push(e);
      }
    }
    function clearDummies() {
      dummies.forEach(function(e) { var i = enemies.indexOf(e); if (i >= 0) { enemies.splice(i, 1); scene.remove(e); } });
      dummies = [];
    }
    function dummiesDone() { return dummies.length > 0 && dummies.every(function(e) { return enemies.indexOf(e) < 0; }); }
    function dummyProg() { var k = dummies.filter(function(e) { return enemies.indexOf(e) < 0; }).length; return k + ' / ' + dummies.length; }

    // ── Controls appear one step at a time and stay once taught ──
    var deskHint = null;
    function reveal(upTo) {
      document.body.classList.add('tut-reveal');
      var keys = [];
      for (var i = 0; i <= upTo; i++) {
        (STEPS[i].show || []).forEach(function(id) {
          var el = E(id); if (!el || el.classList.contains('tut-show')) return;
          el.classList.add('tut-show', 'tut-new');
          setTimeout(function() { el.classList.remove('tut-new'); }, 2400);
        });
        if (STEPS[i].keys) keys.push(STEPS[i].keys);
      }
      var h = document.querySelector('#speed-hint .hint-desk');
      if (h) { if (deskHint === null) deskHint = h.textContent; h.textContent = keys.join(' · '); }
    }
    function unreveal() {
      document.body.classList.remove('tut-reveal');
      Array.prototype.forEach.call(document.querySelectorAll('.tut-show'), function(el) { el.classList.remove('tut-show', 'tut-new'); });
      var h = document.querySelector('#speed-hint .hint-desk');
      if (h && deskHint !== null) { h.textContent = deskHint; deskHint = null; }
    }

    // ── Guide marker: the next ring or drone, clamped to the screen edge ──
    function tickMark() {
      var tgt = rings[ringIdx] ? rings[ringIdx].m.position : null;
      if (!tgt) for (var i = 0; i < dummies.length; i++) if (enemies.indexOf(dummies[i]) >= 0) { tgt = dummies[i].position; break; }
      if (!tgt) { dom.mark.style.display = 'none'; return; }
      var cam = _renderCam(); tv.copy(tgt).project(cam);
      var behind = tv.z > 1, x = tv.x, y = tv.y;
      if (behind) { x = -x; y = -y; }
      var off = behind || Math.abs(x) > 0.92 || Math.abs(y) > 0.86;
      if (off) { var s = Math.max(Math.abs(x) / 0.92, Math.abs(y) / 0.86, 1e-3); x /= s; y /= s; }
      dom.mark.style.display = 'block';
      dom.mark.classList.toggle('off', off);
      dom.mark.style.left = ((x + 1) / 2 * 100) + '%'; dom.mark.style.top = ((1 - y) / 2 * 100) + '%';
      dom.mark.style.transform = 'translate(-50%,-50%)' + (off ? ' rotate(' + Math.atan2(-y, x) + 'rad)' : '');
    }

    function showStep() {
      var s = STEPS[step];
      acc = 0; acc2 = 0; flag = false; flag2 = false; stepT = 0;
      clearRings();
      if (s.setup) s.setup();
      reveal(step);
      dom.step.textContent = 'FLIGHT SCHOOL · ' + (step + 1) + ' / ' + STEPS.length;
      dom.title.textContent = s.t;
      dom.text.innerHTML = touch ? s.tc : s.pc;
      dom.prog.textContent = '';
      dom.dots.innerHTML = STEPS.map(function(_, i) { return '<i class="' + (i < step ? 'ok' : i === step ? 'on' : '') + '"></i>'; }).join('');
      dom.card.classList.remove('pass'); void dom.card.offsetWidth; dom.card.classList.add('in');
    }

    function tick(dt) {
      if (step < 0) return;
      hp = maxHp;                                              // nothing can hurt you in flight school
      if (finishT > 0) { finishT -= dt; return; }
      var s = STEPS[step];
      if (!s) return;
      stepT += dt;
      tickRings(); prevPos.copy(camera.position);
      tickMark();
      if (s.prog) dom.prog.textContent = s.prog();
      else if (rings.length) dom.prog.textContent = ringIdx + ' / ' + rings.length;
      if (stepT > 0.6 && s.check(dt)) {
        dom.card.classList.add('pass');
        try { _play('confirm', 0.8); } catch (e) {}
        step++;
        if (step >= STEPS.length) { complete(); return; }
        finishT = 0.9;
        setTimeout(function() { if (step >= 0 && step < STEPS.length) showStep(); }, 900);
      }
    }

    function complete() {
      clearRings(); clearDummies();
      dom.mark.style.display = 'none'; dom.card.style.display = 'none';
      dom.done.style.display = 'flex';
      gameState = 'tutorial-done'; _releaseTriggers();
      try { document.exitPointerLock(); } catch (e) {}
      markDone();
    }
    function markDone() { try { localStorage.setItem(key('done'), '1'); localStorage.removeItem(key('due')); } catch (e) {} }
    // A new account / first-time guest owes the tutorial until it's finished
    function require() { try { if (localStorage.getItem(key('done')) !== '1') localStorage.setItem(key('due'), '1'); } catch (e) {} }
    function due() { try { return localStorage.getItem(key('due')) === '1' && localStorage.getItem(key('done')) !== '1'; } catch (e) { return false; } }

    // Called from goHome too, so leaving through the pause menu cleans up
    function cleanup() {
      step = -1; finishT = 0;
      unreveal();
      clearRings(); clearDummies();
      if (dom) { dom.card.style.display = 'none'; dom.mark.style.display = 'none'; dom.done.style.display = 'none'; dom.intro.style.display = 'none'; }
    }
    function finish() {
      cleanup();
      gameMode = 'campaign';                                   // any non-tutorial mode; goHome resets the rest
      goHome();
    }

    // The intro card: a click here also gives the page pointer lock for mouse steering
    function offer() { initDom(); dom.intro.style.display = 'flex'; }
    function begin() {
      dom.intro.style.display = 'none';
      gameMode = 'tutorial'; levelCfg = null;
      applyShip();
      homeEl.style.display = 'none'; hangarEl.style.display = 'none'; goEl.style.display = 'none'; pauseEl.style.display = 'none';
      hudEl.style.display = 'block'; crosshair.style.display = 'block'; bossHpWrap.style.display = 'none'; bossRef = null;
      score = 0; kills = 0; wave = 1; spawnQ = 0; waveTimer = 0; mouseDx = 0; mouseDy = 0;
      _prepPlayerForRun(); hp = maxHp; heat = 0; overheated = false; fireCd = 0; _resetAbility();
      missileAmmo = MAX_MISSILES; reloadTimer = 0; lockTarget = null; lockTimer = 0; lockAcquired = false; burstQueue = [];
      camera.position.set(0, 0, 0); camera.quaternion.set(0, 0, 0, 1); _resetFlight();
      enemies.concat(pBullets).concat(eBullets).concat(particles).forEach(function(o) { var m = o.mesh || o; if (m.parent) m.parent.remove(m); });
      enemies = []; pBullets = []; eBullets = []; particles = [];
      prevPos.copy(camera.position);
      dom.card.style.display = 'block';
      step = 0; finishT = 0; showStep();
      gameState = 'playing';
      refreshHUD(); refreshMissileHUD(); refreshVenomHUD();
      showTouchControls();
      try { document.body.requestPointerLock(); } catch (e) {}
    }
    function isDone() { try { return localStorage.getItem(key('done')) === '1'; } catch (e) { return true; } }

    return { offer: offer, tick: tick, cleanup: cleanup, isDone: isDone, require: require, due: due, active: function() { return step >= 0; },
             _step: function() { return step; }, _rings: function() { return rings; }, _dummies: function() { return dummies; },
             _goto: function(n) { if (step >= 0) { step = n; finishT = 0; showStep(); } }, _title: function() { return STEPS[step] && STEPS[step].t; } };
  }());

  // ── Login screen logic ──────────────────────────────────────────────────────
  (function() {
    var loginScreen  = document.getElementById('login-screen');
    var submitBtn    = document.getElementById('login-submit-btn');
    var userInput    = document.getElementById('login-user');
    var passInput    = document.getElementById('login-pass');
    var errEl        = document.getElementById('login-err');
    var successEl    = document.getElementById('login-success');
    var tabSignin    = document.getElementById('tab-signin');
    var tabCreate    = document.getElementById('tab-create');
    var isCreate     = false;

    function setMode(create) {
      isCreate = create;
      tabSignin.classList.toggle('active', !create);
      tabCreate.classList.toggle('active',  create);
      submitBtn.textContent = create ? 'CREATE ACCOUNT' : 'SIGN IN';
      errEl.textContent = '';
      successEl.textContent = '';
    }

    tabSignin.addEventListener('click', function() { setMode(false); });
    tabCreate.addEventListener('click', function() { setMode(true);  });

    var _pending = null;   // { create, user } while waiting for the server
    var _wakeT = null;
    function setBusy(busy) {
      submitBtn.disabled = busy;
      submitBtn.textContent = busy ? 'CONNECTING…' : (isCreate ? 'CREATE ACCOUNT' : 'SIGN IN');
      if (_wakeT) { clearTimeout(_wakeT); _wakeT = null; }
      // The free server sleeps when idle and takes up to a minute to wake
      if (busy) _wakeT = setTimeout(function() { successEl.textContent = 'Waking up the server — this can take up to a minute after it has been idle…'; }, 4000);
      else if (/Waking up/.test(successEl.textContent)) successEl.textContent = '';
    }

    function doSubmit() {
      var user = userInput.value.trim();
      var pass = passInput.value;
      errEl.textContent     = '';
      successEl.textContent = '';
      if (!user || !pass) { errEl.textContent = 'Enter a username and password.'; return; }
      _pending = { create: isCreate, user: user };
      setBusy(true);
      _net.send({ type: isCreate ? 'signup' : 'login', user: user, pass: pass });
    }

    _net.on('auth_ok', function(m) {
      var wasLoggedIn = _loggedIn;
      _currentUser = m.user.toLowerCase();
      _displayName = m.user;
      _loggedIn = true;
      if (m.token) _saveSession({ user: _currentUser, display: m.user, token: m.token });
      if (!wasLoggedIn) {
        if (_pending && _pending.create) { successEl.textContent = 'ACCOUNT CREATED — WELCOME, ' + m.user.toUpperCase() + '!'; _tut.require(); }
        afterLogin();
      }
      _pending = null;
      setBusy(false);
    });

    _net.on('auth_err', function(m) {
      setBusy(false);
      if (_loggedIn) { if (m.suspended || m.expired) forceSignOut(m.msg); return; }
      var msg = m.msg || 'Could not sign in.';
      // Pilots from before accounts moved to the server need to register once
      if (_pending && !_pending.create && /wrong username/i.test(msg) && _hadLocalAccount(_pending.user))
        msg = 'Pilot accounts now live on the server. Choose NEW ACCOUNT once with the same name — your progress on this device carries over.';
      errEl.textContent = msg;
      if (m.expired || m.suspended) _saveSession(null);
      _pending = null;
      loginScreen.style.display = 'flex';
    });

    _net.on('suspended', function(m) { forceSignOut(m.reason); });

    // Guest: offline play on this device. Saves go under a local-only key that
    // no account name can produce (usernames can't contain '~').
    var GUEST_KEY = 'aegis_guest';
    function enterGuest() {
      _guest = true; _loggedIn = false;
      _currentUser = '~guest'; _displayName = 'Guest';
      document.body.classList.add('guest');
      document.getElementById('signout-btn').textContent = 'Exit guest';
      try { localStorage.setItem(GUEST_KEY, '1'); } catch (e) {}
      _tut.require();                // no-op once this device's guest has finished it
      afterLogin();
    }
    document.getElementById('guest-btn').addEventListener('click', enterGuest);
    // Online-only menu items explain themselves instead of opening for guests
    document.addEventListener('click', function(e) {
      if (!_guest || !e.target.closest) return;
      var b = e.target.closest('#ranked-btn, #friends-btn');
      if (!b) return;
      e.stopImmediatePropagation(); e.preventDefault();
      var d = document.getElementById('menu-desc');
      if (d) d.textContent = (b.id === 'ranked-btn' ? 'Ranked' : 'Friends') + ' needs an account. Exit guest and create one to play online.';
    }, true);

    function signOutLocal() {
      if (_guest) {
        _guest = false; document.body.classList.remove('guest');
        document.getElementById('signout-btn').textContent = 'Sign out';
        try { localStorage.removeItem(GUEST_KEY); } catch (e) {}
      }
      var tok = _sessionToken();
      if (tok) _net.send({ type: 'logout', token: tok });
      _saveSession(null);
      _loggedIn = false; _currentUser = null; _displayName = null;
      _chat.reset();
      _ranked.reset();
      chips = 0; ownedParts = _starterParts(); build = _copyBuild(STARTER_BUILD); campaignBestLevel = 0; _trainingProgress = [];
      applyShip();
      userInput.value = '';
      passInput.value = '';
      errEl.textContent = '';
      successEl.textContent = '';
      setMode(false);
    }

    // Used when the server ends the session (suspension, ban, expired token)
    function forceSignOut(reason) {
      if (gameState !== 'home') goHome();
      ['home-screen','hangar-screen','campaign-screen','lore-screen','training-screen','training-course-detail',
       'training-intro','challenge-screen','sa-battle-dialog','sa-lobby'].forEach(function(id) {
        var el = document.getElementById(id); if (el) el.style.display = 'none';
      });
      signOutLocal();
      loginScreen.style.display = 'flex';
      errEl.textContent = reason || 'You have been signed out.';
    }

    submitBtn.addEventListener('click', doSubmit);
    passInput.addEventListener('keydown', function(e) { if (e.key === 'Enter') doSubmit(); });
    userInput.addEventListener('keydown', function(e) { if (e.key === 'Enter') passInput.focus(); });

    document.getElementById('signout-btn').addEventListener('click', function() {
      _social.close();
      signOutLocal();
      homeEl.style.display = 'none';
      loginScreen.style.display = 'flex';
    });

    function afterLogin() {
      loginScreen.style.display = 'none';
      loadProgress();
      _cloud.pull();                 // newer progress from another session/device wins
      document.getElementById('home-user-name').textContent = _getDisplayName();
      homeEl.style.display = 'flex';
      updateHomeInfo();
      if (_tut.due()) _tut.offer();  // a new pilot flies flight school first (again, if they left mid-way)
    }

    // Resume a saved session: the server must confirm it (and that the account
    // isn't suspended) before the home screen opens
    var sess = _loadSession(), wasGuest = false;
    try { wasGuest = localStorage.getItem(GUEST_KEY) === '1'; } catch (e) {}
    if (!(sess && sess.user && sess.token) && wasGuest) enterGuest();   // back to guest play after a reload
    else if (sess && sess.user && sess.token) {
      _pending = { create: false, user: sess.user };
      setBusy(true);
      _net.send({ type: 'login_token', user: sess.user, token: sess.token });
    }
  }());

  initThree();
  initTouchControls();
  animate();

  // Read-only state probe for automated tests; only exists if a test opts in before load
  if (window.__SA_DEBUG) window.__SA = {
    std: function() {
      var S = _acx.state;
      return { ammo: S.ammo, pylon: S.pylon.slice(), hasTarget: !!S.target, locked: S.locked, msls: S.msls.length,
               eMsls: S.eMsls.length, alert: S.alert, cam: camView, chase: _isChase(), shipVisible: !!(_playerShip && _playerShip.visible),
               callout: document.getElementById('ac-callout').textContent, radio: document.getElementById('ac-radio').textContent };
    },
    // test-only: put the nearest enemy dead ahead so the seeker can lock
    enemyAhead: function(dist) {
      if (!enemies.length) return false;
      var f = new THREE.Vector3(0, 0, -1).applyQuaternion(camera.quaternion);
      enemies[0].position.copy(camera.position).addScaledVector(f, dist || 120);
      _acx.state.target = enemies[0];
      return true;
    },
    // test-only: start a 5v5 on a given planet seed, inspect / pose the ship
    teamStart: function(seed) { _teamSeed = seed; startTeamBattle(); return _planet && _planet.map.name; },
    planet: function() {
      if (!_planet) return null;
      var p = camera.position, m = _planet.map;
      return { name: m.name, seed: m.seed, agl: p.y - m.heightAt(p.x, p.z), pos: [p.x, p.y, p.z], ceiling: m.ceiling,
               caves: m.caves.map(function(c) { return [c.x, c.floor, c.z, c.ang, c.len]; }), objs: _teamMapObjs.length,
               cols: _teamMapColliders.length, enemiesAboveGround: enemies.every(function(e) { return e.position.y >= m.heightAt(e.position.x, e.position.z); }) };
    },
    bullets: function() { return pBullets.map(function(b) { return { p: b.mesh.position.toArray(), life: b.life, spd: b.spd, vis: b.mesh.visible, inScene: !!b.mesh.parent }; }); },
    mapHit: function(x, y, z) { return _bulletHitsMapCol(new THREE.Vector3(x, y, z)); },
    raw: function() { return { planet: _planet, scene: scene, bloom: bloomPass, renderer: renderer }; },
    explore: _explore,
    setHp: function(v) { hp = v; },
    frame: function(dt) { _realDt = dt; _frame(dt); },
    finisher: _finisher,
    tut: _tut,
    campaign200: function() { startCampaignLevel(200); },
    exploreStart: function() { startExplore(); },
    journeyStart: function(reset) { startJourney(reset); },
    journey: function() { return _explore._jstate(); },
    jset: function(b) { _explore._jset(b); },
    campaign: function(n) { startCampaignLevel(n); },
    killBoss: function() { for (var i = 0; i < enemies.length; i++) if (enemies[i].userData.isBoss) { var u = enemies[i].userData; u._weakHit = true; u._weakT = performance.now(); u.hp = 0; killEnemy(i); return true; } return false; },
    l200: function(p) { _l200._jump(p); return _l200.phase(); },
    foe: function() { var e = enemies.find(function(x) { return !x.userData.isBoss; }); return e ? { style: e.userData.style && e.userData.style.id, gun: e.userData.gun && e.userData.gun.id, hp: Math.round(e.userData.maxHp), d: Math.round(e.position.distanceTo(camera.position)), state: e.userData.ai && e.userData.ai.state, skill: e.userData.ai && +e.userData.ai.skill.toFixed(2) } : null; },
    eShots: function() { return eBullets.length; },
    foeHp: function() { var e = enemies.find(function(x) { return !x.userData.isBoss; }); return e ? e.userData.hp : null; },
    fitR: function() { return levelCfg && levelCfg.fitR; },
    killNear: function() { var bi = -1, bd = 1e9; for (var i = 0; i < enemies.length; i++) { if (enemies[i].userData.isBoss) continue; var d = enemies[i].position.distanceTo(camera.position); if (d < bd) { bd = d; bi = i; } } if (bi >= 0) killEnemy(bi); return bi; },
    killAll: function() { for (var i = enemies.length - 1; i >= 0; i--) if (!enemies[i].userData.isBoss) killEnemy(i); return enemies.length; },
    die: function() { hp = 0; triggerGameOver(); },
    l200State: function() { return { phase: _l200.phase(), brawl: _l200._brawl(), boss: bossRef ? { hp: bossRef.userData.hp, max: bossRef.userData.maxHp, kind: bossRef.userData.dread ? 'dread' : bossRef.userData.big ? 'big' : 'aegis', pos: bossRef.position.toArray(), scale: bossRef.scale.x } : null, arena: ARENA_R }; },
    l200Act: function() { return _l200._act(); },
    bossHitTest: function(weak) { var b = bossRef; if (!b) return null; var W = b.userData.weakBox; var before = b.userData.hp; var lp = W && weak ? new THREE.Vector3(W.c[0], W.c[1], W.c[2]) : new THREE.Vector3(0, 0, 30); b.localToWorld(lp); var hitB = _bossHit(b, lp, 0.5); b.userData.hp -= 1000; return { hit: hitB, dmg: before - b.userData.hp }; },
    aiInfo: function() { return enemies.filter(function(e) { return e.userData.ai; }).map(function(e) { var a = e.userData.ai;
      return { name: a.name, state: a.state, skill: +a.skill.toFixed(2), inCone: +a.inCone.toFixed(2), pos: e.position.toArray().map(function(v) { return Math.round(v); }) }; }); },
    fit: function() { return _shipFit(); },
    // test-only: ability state + gather AI enemies in front of the ship
    abil: function() { return { id: ability && ability.id, abT: _abT, abCd: _abCd, decoy: !!_decoy, vortex: !!_vortex, skyfall: !!_skyfall, fx: _abFx.length,
      hp: hp, maxHp: maxHp, pos: camera.position.toArray(), body: document.body.className,
      enemies: enemies.filter(function(e) { return !e.userData.isRemote && !e.userData.isBoss; }).map(function(e) { return { hp: Math.round(e.userData.hp), max: e.userData.maxHp,
        d: Math.round(e.position.distanceTo(camera.position)), stun: !!e.userData.stunned, slow: e.userData.slowTimer > 0, burn: e.userData.venomTimer > 0 }; }),
      allies: allies.map(function(a) { return Math.round(a.userData.hp / a.userData.maxHp * 100); }) }; },
    gather: function(dist, spread) {
      var f = new THREE.Vector3(0, 0, -1).applyQuaternion(camera.quaternion), r = new THREE.Vector3(1, 0, 0).applyQuaternion(camera.quaternion), n = 0;
      enemies.forEach(function(e) { if (e.userData.isRemote || e.userData.isBoss) return; e.position.copy(camera.position).addScaledVector(f, dist + n * 3).addScaledVector(r, (n - 2) * (spread || 8)); n++; });
      return n; },
    allyNear: function() { allies.forEach(function(a, i) { a.position.copy(camera.position).add(new THREE.Vector3(i * 8 - 12, 5, 20)); }); },
    // test-only: launch an enemy missile from camera + (dx,dy,dz); stick(x,y,hiG,boost) holds the stick
    // fire one Singularity orb straight ahead (whatever gun is fitted); returns the orb's stats
    orb: function() {
      var keep = wep, w = WEAPONS.filter(function(x) { return x.id === 'singularity'; })[0];
      wep = w.wep; venomCharges = Math.max(1, venomCharges);
      _fwd.set(0, 0, -1).applyQuaternion(camera.quaternion);
      _firePlasmaOrb(); wep = keep;
      var b = pBullets[pBullets.length - 1];
      var ecl = WEAPONS.filter(function(x) { return x.id === 'railgun'; })[0];
      return b && b.isPlasmOrb ? { spd: b.spd, dmg: b.dmg, life: b.life, pass: b.passDmg, eclipse: ecl.wep.dmg } : null;
    },
    // a standard player missile launched 30 m from enemy i, locked on to it
    pMissile: function(i) {
      var e = enemies[i || 0]; if (!e) return false;
      var p = e.position.clone().add(new THREE.Vector3(0, 0, 30)), dir = e.position.clone().sub(p).normalize();
      var mesh = createMissileMesh(0xdde6ee); mesh.position.copy(p); scene.add(mesh);
      _acx.state.msls.push({ mesh: mesh, dir: dir, spd: STDM.spd0, life: STDM.life, target: e, wasGuided: true, smoke: 0 });
      return true;
    },
    eMissile: function(dx, dy, dz) {
      var p = camera.position.clone().add(new THREE.Vector3(dx, dy, dz)), dir = camera.position.clone().sub(p).normalize();
      var mesh = createMissileMesh(0xff5a3a); mesh.position.copy(p); scene.add(mesh);
      _acx.state.eMsls.push({ mesh: mesh, dir: dir, spd: STDM.eSpd0, life: STDM.eLife, tracking: true, smoke: 0, dmg: 30 });
    },
    killCam: function() { return _killCam.state(); },
    pad: function() { return _pad.state(); },
    enemyFire: function(i) { var e = enemies[i || 0]; if (!e) return false; fireEnemyBullet(e, 40, 60, 0xff3300, 0, camera.position.clone()); return eBullets.length; },
    music: function() { return _music.state(); },
    musicSkip: function() { _music.skip(); },
    enemyXYZ: function(i) { var e = enemies[i || 0]; return e ? e.position.toArray() : null; },
    shipR: function(i) { var e = enemies[i || 0]; return e ? _shipR(e) : null; },
    placeEnemy: function(i, x, y, z) { var e = enemies[i || 0]; if (!e) return false; e.position.set(x, y, z); return true; },
    foeHpI: function(i) { var e = enemies[i || 0]; return e ? e.userData.hp : null; },
    solidAt: function(x, y, z) { return _solidAt(new THREE.Vector3(x, y, z)); },
    radio: function() { return _acx.radioState(); },
    voiceLog: function() { return _voice.log(); },
    foeSetHp: function(i, frac) { var e = enemies[i || 0]; if (!e) return false; e.userData.hp = e.userData.maxHp * frac; return true; },
    radioSkip: function() { _acx.radioSkip(); },
    padCands: function() { return _pad.cands(); },
    shootMe: function(i) { var e = enemies[i || 0]; if (!e) return false; var f = new THREE.Vector3(0, 0, -1).applyQuaternion(camera.quaternion); e.position.copy(camera.position).addScaledVector(f, 30); fireEnemyBullet(e, 99999, 30, 0xff3300, 0, camera.position.clone()); return true; },
    dieTo: function(i, kind) { var e = enemies[i || 0]; _killCam.hit(e, kind || 'gun'); hp = 0; startPlayerRespawn(); return !!e; },
    eMslState: function() { return _acx.state.eMsls.map(function(m) { return { d: m.mesh.position.distanceTo(camera.position), close: m.close, clock: m.clock, alert: _acx.state.alert, tracking: m.tracking, strain: m.strain || 0, offT: m.offT || 0, life: m.life }; }); },
    stick: function(x, y, hiG, boost) { flight.touchStick = x === null ? null : new THREE.Vector2(x, y); flight.highG = !!hiG; flight.boost = !!boost; flight.throttle = 1; },
    freeze: function(hpEach) { enemies.forEach(function(e) { if (e.userData.isRemote || e.userData.isBoss) return; e.userData.dummy = true; e.userData.hp = e.userData.maxHp = hpEach || 5000; }); },
    hurtAllies: function(f) { allies.forEach(function(a) { a.userData.hp = a.userData.maxHp * f; }); },
    // test-only: 5-DOF / split-trigger / build state
    dof: function() { return { heaveIn: flight.heaveIn, vel: flight.vel.toArray(), up: new THREE.Vector3(0, 1, 0).applyQuaternion(camera.quaternion).toArray(),
      trig: _trig.slice(), heat: heat, build: build && JSON.parse(JSON.stringify(build)), agility: agilityMult, heave: heaveMult, speed: speedMult,
      mounts: mounts.map(function(m) { return { id: m.w.partId, slot: m.slot, cd: m.cd }; }), primary: primaryMount,
      bullets: pBullets.length }; },
    social: _social,
    skillTier: function() { return _teamTier(); },
    build: function() { return build && _copyBuild(build); },
    setBuildRaw: function(b) { build = b; applyShip(); },
    grant: function(n, lvl) { chips += n; if (lvl) campaignBestLevel = Math.max(campaignBestLevel, lvl); saveProgress(); return { chips: chips, campaign: campaignBestLevel }; },
    progress: function() { return { chips: chips, campaign: campaignBestLevel, training: _trainingProgress.length }; },
    // test-only: fly a given build (no ownership checks)
    fly: function(b) { build = b; applyBuild(b, false); _prepPlayerForRun(); return wep.style; },
    lockInfo: function() { return { stdAmmo: _acx.state.ammo, std: !!_acx.state.locked, stdTarget: !!_acx.state.target, lockAcquired: lockAcquired, ammo: missileAmmo,
                                    missiles: pBullets.filter(function(b) { return b.isMissile; }).length, apexOn: !!_apexLineMesh, callout: document.getElementById('ac-callout').textContent }; },
    toLocal: function(p) { return new THREE.Vector3().fromArray(p).sub(camera.position).applyQuaternion(camera.quaternion.clone().invert()).toArray(); },
    camFwd: function() {
      var f = new THREE.Vector3(0, 0, -1).applyQuaternion(camera.quaternion);
      var r = new THREE.Vector3(1, 0, 0).applyQuaternion(camera.quaternion), u = new THREE.Vector3(0, 1, 0).applyQuaternion(camera.quaternion);
      return { f: f.toArray(), bank: Math.atan2(r.y, u.y) };
    },
    // test-only: beam reach from the ship along its nose, and one damage tick on enemy 0 placed at `dist`
    beamReach: function() { var f = new THREE.Vector3(0, 0, -1).applyQuaternion(camera.quaternion); return _beamReach(camera.position, f, BEAM_LEN); },
    beamTick: function(dist) {
      var f = new THREE.Vector3(0, 0, -1).applyQuaternion(camera.quaternion);
      var e = enemies.filter(function(x) { return !x.userData.isRemote; })[0]; if (!e) return null;
      e.position.copy(camera.position).addScaledVector(f, dist);
      var before = e.userData.hp, reach = _beamReach(camera.position, f, BEAM_LEN);
      _applyBeamDamage(camera.position, f, 0.9, 10, reach);
      return { reach: reach, dmg: before - e.userData.hp };
    },
    pvp: _pvp,
    pose: function(x, y, z, yaw, pitch, spd, roll) {
      camera.position.set(x, y, z);
      camera.quaternion.setFromEuler(new THREE.Euler(pitch || 0, yaw || 0, roll || 0, 'YXZ'));
      flight.vel.set(0, 0, -(spd || 0)).applyQuaternion(camera.quaternion);
    },
    enemyMissileNow: function() { if (!enemies.length) return false; enemies[0].userData.mslCd = 0; enemies[0].position.copy(camera.position).add(new THREE.Vector3(0, 0, 150)); return true; },
    // test-only: show an enemy model on the workshop turntable
    previewEnemy: function(type, col) {
      if (!_wsPrev) return;
      if (_wsPrev.ship) _wsPrev.pivot.remove(_wsPrev.ship);
      _wsPrev.ship = buildEnemyShip(type, col || 0xff3300).group; _wsPrev.pivot.add(_wsPrev.ship); _wsPrev.key = 'enemy';
    },
    state: function() {
    return { eBullets: eBullets.length, pos: camera.position.toArray(), throttle: flight.throttle, speed: curThrust, boostFuel: flight.boostFuel, stick: flight.stick.toArray(), boost: flight.boost, yawIn: flight.yawIn, highG: flight.highG,
      mode: gameMode, gameState: gameState, hp: hp, maxHp: maxHp, heat: heat, overheated: overheated,
      wave: wave, chips: chips, primary: wep.style, mounts: mounts.map(function(m) { return m.w.partId; }),
      ability: ability && ability.id, abCd: _abCd, abT: _abT, speedMult: speedMult,
      boltCols: pBullets.map(function(b) { return b.col; }), enemies: enemies.length, allies: allies.length,
      build: build, ownedParts: ownedParts,
      flight: { throttle: flight.throttle, speed: flight.vel.length(), fwdSpeed: curThrust, gLoad: flight.gLoad,
        ang: flight.ang.toArray(), stick: flight.stick.toArray(), pos: camera.position.toArray(),
        quat: camera.quaternion.toArray() }, uiScale: _uiScale };
  } };

}());
