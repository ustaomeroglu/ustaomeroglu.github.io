/* Tümen — the units and the factions.
   Every number below is Medieval II: Total War's own (vanilla 1.5 export_descr_unit.txt): base soldier count, hit
   points, attack and charge, armour-piercing, spear bonus against horse, missile attack / range / ammunition, armour,
   defence skill, shield, morale, discipline and cost. For missile troops att / chg are the melee sidearm.
   Plain JS with no DOM access. */
(function (root) {
  'use strict';
  const TM = (root.TM = root.TM || {});

  // wpn: what the men fight with (sets reach and swing time). mount: light = pony, medium = unarmoured horse,
  // heavy = barded or armoured horse. forms: the base game's formations. icon: the drawing on the unit card.
  const U = (id, name, o) => Object.assign({ id, name, hp: 1, chg: 0, ap: false, spear: 0, mis: null, arm: 0, skill: 0, shield: 0, morale: 3, disc: 'normal', mounted: false, mount: 'none', forms: [], hide: 1, wpn: 'sword' }, o);
  const bow = (att, range, ammo) => ({ att, range, ammo: ammo || 30, ap: false, kind: 'arrow' });
  const xbow = (att, range) => ({ att, range, ammo: 30, ap: true, kind: 'bolt' });
  const LIST = [
    // ------------------------------------------------ levies and militia
    U('peasants', 'Peasants', { men: 60, att: 4, skill: 3, morale: 1, disc: 'low', wpn: 'club', cost: 110, icon: 'fork',
      desc: 'Farmhands with tools. Cheap bodies to fill a line; they break easily and die quickly.' }),
    U('rabble', 'Highland Rabble', { men: 60, att: 2, chg: 1, skill: 1, morale: 3, disc: 'impetuous', wpn: 'club', cost: 120, icon: 'fork',
      desc: 'Clansmen too poor for proper arms. Eager, but not much use against anything armoured.' }),
    U('spear_militia', 'Spear Militia', { men: 60, att: 5, chg: 2, spear: 8, skill: 1, shield: 6, wpn: 'spear', forms: ['schiltrom'], cost: 310, icon: 'spear',
      desc: 'Townsmen with spear and shield. Poor fighters, but a braced line of spears stops a cavalry charge.' }),
    U('sergeants', 'Sergeant Spearmen', { men: 60, att: 7, chg: 3, spear: 8, skill: 3, shield: 6, morale: 5, wpn: 'spear', forms: ['schiltrom'], cost: 420, icon: 'spear',
      desc: 'Professional spearmen: the steady backbone of a feudal army and a sure answer to knights.' }),
    U('armored_sergeants', 'Armoured Sergeants', { men: 60, att: 7, chg: 3, spear: 8, arm: 5, skill: 3, shield: 6, morale: 5, wpn: 'spear', forms: ['schiltrom'], cost: 540, icon: 'spear',
      desc: 'Mailed spearmen who can hold a line against horse and foot alike.' }),
    U('halberd_militia', 'Halberd Militia', { men: 48, att: 5, chg: 2, ap: true, spear: 4, skill: 1, morale: 3, wpn: 'polearm', forms: ['phalanx'], cost: 300, icon: 'halberd',
      desc: 'Halberds pierce armour and keep horsemen at bay, but the men behind them are lightly protected.' }),
    U('pike_militia', 'Pike Militia', { men: 60, att: 7, chg: 2, spear: 8, skill: 1, morale: 3, wpn: 'pike', forms: ['phalanx'], cost: 150, icon: 'pike',
      desc: 'A hedge of long pikes several ranks deep. Unbreakable from the front, helpless in the flank.' }),
    U('saracen_militia', 'Saracen Militia', { men: 60, att: 7, chg: 3, spear: 8, arm: 5, skill: 3, shield: 6, morale: 5, wpn: 'spear', forms: ['schiltrom'], cost: 490, icon: 'spear',
      desc: 'Well-armed city spearmen of the Muslim east, solid against horsemen.' }),
    U('byz_spearmen', 'Byzantine Spearmen', { men: 60, att: 5, chg: 2, spear: 8, skill: 1, shield: 6, wpn: 'spear', forms: ['schiltrom'], cost: 310, icon: 'spear',
      desc: 'The cheap spear line of the Empire: hold the horse back while better men do the killing.' }),
    U('nubian_spearmen', 'Nubian Spearmen', { men: 60, att: 7, chg: 3, spear: 4, skill: 3, shield: 6, morale: 5, wpn: 'spear', cost: 400, icon: 'spear',
      desc: 'Light, quick spearmen from the south with a lighter spear that braces poorly.' }),
    // ------------------------------------------------ heavy and shock infantry
    U('billmen', 'Billmen', { men: 48, att: 15, chg: 5, ap: true, skill: 3, morale: 5, wpn: 'polearm', cost: 230, icon: 'halberd',
      desc: 'English bills hack through mail. Deadly in attack, unarmoured themselves.' }),
    U('voulgiers', 'Voulgiers', { men: 48, att: 7, chg: 3, ap: true, spear: 4, arm: 5, skill: 3, morale: 5, wpn: 'polearm', forms: ['phalanx'], cost: 510, icon: 'halberd',
      desc: 'French glaive-men in mail who brace against horse and pierce armour.' }),
    U('dfk', 'Dismounted Feudal Knights', { men: 48, att: 13, chg: 3, arm: 7, skill: 8, shield: 6, morale: 9, wpn: 'sword', cost: 570, icon: 'sword',
      desc: 'Knights fighting on foot: heavily armoured swordsmen who grind down any line of militia.' }),
    U('dck', 'Dismounted Chivalric Knights', { men: 48, att: 13, chg: 3, arm: 8, skill: 8, shield: 6, morale: 9, wpn: 'sword', cost: 610, icon: 'sword',
      desc: 'The best-armoured foot of the west, slow but almost impossible to wear down.' }),
    U('zweihander', 'Zweihander', { men: 48, att: 14, chg: 6, arm: 7, skill: 4, morale: 9, wpn: '2h', cost: 680, icon: 'greatsword',
      desc: 'Great two-handed swords that cut paths through pike and spear. No shield, so arrows hurt.' }),
    U('highlanders', 'Highlanders', { men: 60, att: 11, chg: 3, ap: true, skill: 1, shield: 3, morale: 5, disc: 'impetuous', wpn: 'axe', cost: 400, icon: 'axe',
      desc: 'Fierce clansmen with axes. Hard-hitting and quick to charge, but unarmoured.' }),
    U('highland_nobles', 'Highland Nobles', { men: 48, att: 14, chg: 6, arm: 5, skill: 4, morale: 9, wpn: '2h', cost: 490, icon: 'greatsword',
      desc: 'Clan nobility with great claymores. A terrifying charge on foot.' }),
    U('noble_pikemen', 'Noble Pikemen', { men: 60, att: 11, chg: 4, spear: 8, arm: 8, skill: 4, morale: 9, wpn: 'pike', forms: ['phalanx'], cost: 570, icon: 'pike',
      desc: 'Armoured nobles with pikes: a moving steel wall that can hold anything to its front.' }),
    U('byz_infantry', 'Byzantine Infantry', { men: 48, att: 11, arm: 5, skill: 7, shield: 6, morale: 5, chg: 2, wpn: 'sword', cost: 400, icon: 'sword',
      desc: 'Disciplined imperial swordsmen with big shields. Good all-round line troops.' }),
    U('varangian', 'Varangian Guard', { men: 48, att: 20, chg: 6, ap: true, arm: 7, skill: 5, shield: 3, morale: 11, wpn: '2h', cost: 520, icon: 'axe',
      desc: "The Emperor's Norse axemen. The hardest-hitting infantry in the known world." }),
    U('janissary_heavy', 'Janissary Heavy Infantry', { men: 48, att: 12, chg: 4, ap: true, spear: 4, arm: 5, skill: 5, morale: 11, disc: 'disciplined', wpn: 'polearm', cost: 840, icon: 'halberd',
      desc: "The Sultan's elite slave-soldiers with heavy polearms. Disciplined to the last man." }),
    U('urban_militia', 'Urban Militia', { men: 48, att: 11, chg: 2, arm: 5, skill: 7, shield: 6, morale: 5, wpn: 'sword', cost: 400, icon: 'sword',
      desc: 'Well-equipped town swordsmen: sturdy, shielded line infantry.' }),
    U('tabardariyya', 'Tabardariyya', { men: 48, att: 20, chg: 6, ap: true, arm: 6, skill: 5, morale: 11, wpn: '2h', cost: 490, icon: 'axe',
      desc: 'Egyptian guardsmen with great axes. They hew through the heaviest armour.' }),
    // ------------------------------------------------ missile infantry
    U('peasant_archers', 'Peasant Archers', { men: 48, att: 2, chg: 1, skill: 1, morale: 3, wpn: 'knife', mis: bow(5, 120), cost: 220, icon: 'bow',
      desc: 'Village bowmen. Short range and little punch, but cheap.' }),
    U('crossbow_militia', 'Crossbow Militia', { men: 48, att: 2, chg: 1, skill: 1, morale: 3, wpn: 'knife', mis: xbow(9, 120), cost: 220, icon: 'xbow',
      desc: 'Town crossbowmen. Slow to reload, but every bolt pierces armour.' }),
    U('crossbowmen', 'Crossbowmen', { men: 48, att: 6, chg: 1, arm: 5, skill: 3, morale: 3, wpn: 'sword', mis: xbow(9, 120), cost: 330, icon: 'xbow',
      desc: 'Professional crossbowmen in mail. Armour-piercing bolts at a steady rate.' }),
    U('pavise_xbow', 'Pavise Crossbowmen', { men: 48, att: 6, chg: 1, arm: 5, skill: 3, shield: 6, morale: 3, wpn: 'sword', mis: xbow(12, 160), cost: 490, icon: 'xbow',
      desc: 'Steel crossbows shot from behind great standing shields. Long range and hard to shoot back at.' }),
    U('longbowmen', 'Longbowmen', { men: 48, att: 7, chg: 2, ap: true, skill: 1, shield: 3, morale: 3, wpn: 'knife', mis: Object.assign(bow(6, 160), { ap: true }), forms: ['stakes'], cost: 560, icon: 'bow',
      desc: 'English yeomen with the war bow: long range, armour-piercing arrows.' }),
    U('retinue_longbowmen', 'Retinue Longbowmen', { men: 48, att: 11, chg: 2, arm: 5, skill: 6, shield: 3, morale: 5, wpn: 'sword', mis: Object.assign(bow(8, 160), { ap: true }), forms: ['stakes'], cost: 710, icon: 'bow',
      desc: 'Veteran longbowmen in mail who can also hold their own with the sword.' }),
    U('highland_archers', 'Highland Archers', { men: 48, att: 7, chg: 1, ap: true, skill: 1, shield: 3, morale: 3, disc: 'low', wpn: 'axe', mis: bow(5, 120), cost: 320, icon: 'bow',
      desc: 'Clan bowmen who carry axes for when the enemy comes close.' }),
    U('trebizond_archers', 'Trebizond Archers', { men: 48, att: 8, chg: 2, skill: 4, shield: 3, morale: 5, wpn: 'sword', mis: bow(9, 160), cost: 460, icon: 'bow',
      desc: 'Fine archers from the Black Sea coast with powerful composite bows.' }),
    U('turkish_archers', 'Turkish Archers', { men: 48, att: 6, chg: 1, arm: 4, skill: 3, shield: 3, morale: 3, wpn: 'sword', mis: bow(7, 160), cost: 440, icon: 'bow',
      desc: 'Composite bows with long reach. The arrow storm that softens a line before the charge.' }),
    U('ottoman_infantry', 'Ottoman Infantry', { men: 48, att: 11, chg: 2, arm: 5, skill: 6, shield: 6, morale: 5, wpn: 'sword', mis: bow(9, 160), cost: 670, icon: 'bow',
      desc: 'Archers who are also capable swordsmen with shields.' }),
    U('desert_archers', 'Desert Archers', { men: 48, att: 6, chg: 1, skill: 3, shield: 3, morale: 3, wpn: 'knife', mis: bow(7, 160), cost: 390, icon: 'bow',
      desc: 'Hardy bowmen of the desert, untiring in the heat.' }),
    U('mongol_infantry', 'Mongol Infantry', { men: 48, att: 11, chg: 2, arm: 4, skill: 6, shield: 6, morale: 5, wpn: 'sword', mis: bow(9, 160), cost: 580, icon: 'bow',
      desc: 'Conquered peoples pressed into the horde: archers who can fight hand to hand.' }),
    U('dismounted_heavy_archers', 'Dismounted Heavy Archers', { men: 48, att: 9, chg: 4, ap: true, arm: 5, skill: 4, shield: 3, morale: 9, disc: 'disciplined', wpn: 'mace', mis: bow(9, 160), cost: 710, icon: 'bow',
      desc: 'Mongol heavy archers on foot: deadly shots with maces for close work.' }),
    // ------------------------------------------------ horse
    U('hobilars', 'Hobilars', { men: 32, att: 7, chg: 3, arm: 4, skill: 3, morale: 3, disc: 'low', mounted: true, mount: 'light', wpn: 'spear', cost: 280, icon: 'horse',
      desc: 'Light horse on ponies: scouts and chasers of routed men.' }),
    U('border_horse', 'Border Horse', { men: 32, att: 9, chg: 4, arm: 4, skill: 5, morale: 5, disc: 'low', mounted: true, mount: 'light', wpn: 'spear', cost: 390, icon: 'horse',
      desc: 'Fast reivers from the borders. Good for running down archers.' }),
    U('mounted_sergeants', 'Mounted Sergeants', { men: 32, att: 9, chg: 4, arm: 4, skill: 5, shield: 4, morale: 5, mounted: true, mount: 'medium', wpn: 'spear', cost: 470, icon: 'horse',
      desc: 'Medium cavalry of the feudal levy. Useful on the flanks.' }),
    U('feudal_knights', 'Feudal Knights', { men: 32, att: 10, chg: 6, arm: 7, skill: 5, shield: 4, morale: 9, disc: 'impetuous', mounted: true, mount: 'heavy', wpn: 'lance', forms: ['wedge'], cost: 730, icon: 'lance',
      desc: 'Lance-armed knights on barded horses. A crushing charge, if spears are not waiting.' }),
    U('chivalric_knights', 'Chivalric Knights', { men: 32, att: 13, chg: 8, arm: 8, skill: 5, shield: 4, morale: 11, disc: 'impetuous', mounted: true, mount: 'heavy', wpn: 'lance', forms: ['wedge'], cost: 930, icon: 'lance',
      desc: 'The flower of western chivalry. Few things survive their charge.' }),
    U('gothic_knights', 'Gothic Knights', { men: 32, att: 13, chg: 8, arm: 10, skill: 5, morale: 11, disc: 'low', mounted: true, mount: 'heavy', wpn: 'lance', forms: ['wedge'], cost: 1000, icon: 'lance',
      desc: 'Knights in full plate on armoured horses. Nearly immune to arrows; proud and hard to control.' }),
    U('kataphractoi', 'Kataphractoi', { men: 32, att: 10, chg: 6, arm: 8, skill: 5, shield: 3, morale: 9, disc: 'disciplined', mounted: true, mount: 'heavy', wpn: 'lance', forms: ['wedge'], cost: 790, icon: 'lance',
      desc: 'Armoured riders on armoured horses, the heavy fist of the Byzantine army.' }),
    U('sipahi_lancers', 'Sipahi Lancers', { men: 32, att: 11, chg: 5, arm: 5, skill: 6, shield: 4, morale: 9, mounted: true, mount: 'medium', wpn: 'lance', forms: ['wedge'], cost: 750, icon: 'lance',
      desc: 'Turkish lancers: fast, well-trained and dangerous on a flank.' }),
    U('quapukulu', 'Qapukulu', { men: 32, att: 13, chg: 6, arm: 8, skill: 6, shield: 4, morale: 11, disc: 'disciplined', mounted: true, mount: 'heavy', wpn: 'lance', forms: ['wedge'], cost: 1100, icon: 'lance',
      desc: "The Sultan's household cavalry, as heavy as any western knight and better drilled." }),
    U('mamluks', 'Mamluks', { men: 32, att: 11, chg: 5, arm: 6, skill: 6, shield: 3, morale: 9, disc: 'disciplined', mounted: true, mount: 'medium', wpn: 'lance', forms: ['wedge'], cost: 820, icon: 'lance',
      desc: 'Slave-soldier horsemen trained from boyhood. Superb in the charge and the melee.' }),
    U('mongol_light_lancers', 'Mongol Light Lancers', { men: 32, att: 10, chg: 6, arm: 4, skill: 5, shield: 3, morale: 9, disc: 'disciplined', mounted: true, mount: 'medium', wpn: 'lance', forms: ['wedge'], cost: 590, icon: 'lance',
      desc: 'Lancers of the horde who ride in once the arrows have done their work.' }),
    U('mongol_heavy_lancers', 'Mongol Heavy Lancers', { men: 32, att: 13, chg: 6, arm: 5, skill: 6, shield: 3, morale: 11, disc: 'disciplined', mounted: true, mount: 'heavy', wpn: 'lance', forms: ['wedge'], cost: 850, icon: 'lance',
      desc: 'The heavy shock horse of the Mongols, on armoured mounts.' }),
    // ------------------------------------------------ horse archers
    U('mounted_crossbowmen', 'Mounted Crossbowmen', { men: 32, att: 7, chg: 2, arm: 5, skill: 5, morale: 3, mounted: true, mount: 'light', wpn: 'sword', mis: xbow(5, 120), cost: 470, icon: 'horsebow',
      desc: 'Crossbowmen on ponies who shoot, ride off, and shoot again.' }),
    U('byz_cavalry', 'Byzantine Cavalry', { men: 32, att: 7, chg: 2, arm: 4, skill: 5, shield: 3, morale: 3, mounted: true, mount: 'medium', wpn: 'sword', mis: bow(6, 120, 25), cost: 530, icon: 'horsebow',
      desc: 'Bow-armed medium horse that can skirmish or close in.' }),
    U('vardariotai', 'Vardariotai', { men: 32, att: 10, chg: 4, arm: 5, skill: 9, shield: 3, morale: 11, disc: 'disciplined', mounted: true, mount: 'light', wpn: 'sword', mis: bow(9, 120, 25), cost: 800, icon: 'horsebow',
      desc: 'Elite imperial horse archers of steppe stock.' }),
    U('turcomans', 'Turcomans', { men: 32, att: 7, chg: 2, skill: 5, shield: 3, morale: 3, disc: 'low', mounted: true, mount: 'light', wpn: 'sword', mis: bow(6, 120, 25), cost: 510, icon: 'horsebow',
      desc: 'Nomad horse archers: they ride rings round slow armies and shoot them to pieces.' }),
    U('sipahis', 'Sipahis', { men: 32, att: 9, chg: 3, arm: 5, skill: 7, shield: 3, morale: 5, mounted: true, mount: 'medium', wpn: 'sword', mis: bow(8, 120, 25), cost: 760, icon: 'horsebow',
      desc: 'Armoured horse archers of the Turkish nobility.' }),
    U('mongol_horse_archers', 'Mongol Horse Archers', { men: 32, att: 8, chg: 4, skill: 6, morale: 9, disc: 'disciplined', mounted: true, mount: 'light', wpn: 'sword', mis: bow(8, 120, 25), cost: 590, icon: 'horsebow',
      desc: 'The heart of the horde. Never where you strike, always where you are weak.' }),
    U('mongol_heavy_archers', 'Mongol Heavy Archers', { men: 32, att: 8, chg: 4, ap: true, arm: 5, skill: 7, shield: 3, morale: 9, disc: 'disciplined', mounted: true, mount: 'medium', wpn: 'mace', mis: bow(8, 120, 25), cost: 900, icon: 'horsebow',
      desc: 'Armoured horse archers who can stand and fight when they must.' }),
    // ------------------------------------------------ generals (bodyguards have 2 hit points)
    U('gen_ne', "General's Bodyguard", { men: 16, hp: 2, att: 13, chg: 8, arm: 7, skill: 5, shield: 4, morale: 11, mounted: true, mount: 'heavy', wpn: 'lance', cls: 'gen', cost: 820, icon: 'crown',
      desc: 'The general and his household knights. While he lives and is near, men fight on longer.' }),
    U('gen_greek', "General's Bodyguard", { men: 16, hp: 2, att: 13, chg: 6, arm: 7, skill: 6, shield: 4, morale: 11, disc: 'disciplined', mounted: true, mount: 'heavy', wpn: 'lance', cls: 'gen', cost: 820, icon: 'crown',
      desc: 'The general and his armoured household cavalry. While he lives and is near, men fight on longer.' }),
    U('gen_me', "General's Bodyguard", { men: 16, hp: 2, att: 14, chg: 5, arm: 7, skill: 7, shield: 4, morale: 11, disc: 'disciplined', mounted: true, mount: 'heavy', wpn: 'lance', cls: 'gen', cost: 900, icon: 'crown',
      desc: 'The general and his mamluk guard. While he lives and is near, men fight on longer.' }),
    U('gen_mongol', "Khan's Bodyguard", { men: 16, hp: 2, att: 13, chg: 6, arm: 8, skill: 6, shield: 3, morale: 11, disc: 'disciplined', mounted: true, mount: 'heavy', wpn: 'lance', cls: 'gen', cost: 860, icon: 'crown',
      desc: 'A Mongol prince and his guard. While he lives and is near, men fight on longer.' }),
  ];
  // role: spear (braces against horse), inf (shock foot), missile, cav, ha (horse archers), gen
  LIST.forEach((T) => {
    if (!T.cls) T.cls = T.mounted ? (T.mis ? 'ha' : 'cav') : T.mis ? 'missile' : T.spear > 0 || T.wpn === 'pike' ? 'spear' : 'inf';
    T.tier = T.cost < 350 ? 1 : T.cost < 600 ? 2 : 3;
  });
  const UT = {};
  LIST.forEach((T) => { UT[T.id] = T; });
  TM.UT = UT;
  TM.UT_LIST = LIST;
  TM.CLASS_NAME = { spear: 'Spear infantry', inf: 'Melee infantry', missile: 'Missile infantry', cav: 'Cavalry', ha: 'Horse archers', gen: 'General' };
  TM.CLASS_ORDER = { gen: 0, spear: 1, inf: 2, missile: 3, cav: 4, ha: 5 };

  // ---------------------------------------------------------------- factions
  // banner: the charge painted on the flag, in the second colour
  TM.FACTIONS = [
    { id: 'england', name: 'England', color: '#c8392f', alt: '#f1c65a', banner: 'lions', gen: 'gen_ne',
      roster: ['peasants', 'spear_militia', 'armored_sergeants', 'billmen', 'dfk', 'dck', 'peasant_archers', 'longbowmen', 'retinue_longbowmen', 'hobilars', 'mounted_sergeants', 'feudal_knights', 'chivalric_knights'] },
    { id: 'france', name: 'France', color: '#3864c4', alt: '#f2d35c', banner: 'fleur', gen: 'gen_ne',
      roster: ['peasants', 'spear_militia', 'sergeants', 'armored_sergeants', 'voulgiers', 'dfk', 'dck', 'peasant_archers', 'crossbow_militia', 'crossbowmen', 'mounted_sergeants', 'feudal_knights', 'chivalric_knights'] },
    { id: 'hre', name: 'Holy Roman Empire', color: '#d8a51c', alt: '#1b1a17', banner: 'eagle', gen: 'gen_ne',
      roster: ['peasants', 'spear_militia', 'halberd_militia', 'armored_sergeants', 'zweihander', 'dfk', 'dck', 'crossbow_militia', 'pavise_xbow', 'mounted_crossbowmen', 'mounted_sergeants', 'feudal_knights', 'gothic_knights'] },
    { id: 'scotland', name: 'Scotland', color: '#5aa2dc', alt: '#f4f1e8', banner: 'saltire', gen: 'gen_ne',
      roster: ['rabble', 'spear_militia', 'pike_militia', 'noble_pikemen', 'highlanders', 'highland_nobles', 'armored_sergeants', 'highland_archers', 'border_horse', 'mounted_sergeants', 'feudal_knights'] },
    { id: 'byzantium', name: 'Byzantine Empire', color: '#8f48b4', alt: '#f2c94e', banner: 'cross', gen: 'gen_greek',
      roster: ['peasants', 'byz_spearmen', 'byz_infantry', 'varangian', 'peasant_archers', 'trebizond_archers', 'byz_cavalry', 'vardariotai', 'kataphractoi'] },
    { id: 'turks', name: 'Turks', color: '#1f9c88', alt: '#f6f1e2', banner: 'crescent', gen: 'gen_me',
      roster: ['peasants', 'saracen_militia', 'turkish_archers', 'ottoman_infantry', 'janissary_heavy', 'turcomans', 'sipahis', 'sipahi_lancers', 'quapukulu'] },
    { id: 'egypt', name: 'Egypt', color: '#e3812b', alt: '#fff3d0', banner: 'star', gen: 'gen_me',
      roster: ['peasants', 'saracen_militia', 'nubian_spearmen', 'urban_militia', 'tabardariyya', 'desert_archers', 'turcomans', 'mamluks'] },
    { id: 'mongols', name: 'Mongols', color: '#e9e1cb', alt: '#2a2723', banner: 'tamga', gen: 'gen_mongol',
      roster: ['mongol_infantry', 'dismounted_heavy_archers', 'mongol_horse_archers', 'mongol_light_lancers', 'mongol_heavy_lancers', 'mongol_heavy_archers'] },
  ];
  TM.FAC = {};
  TM.FACTIONS.forEach((f) => { TM.FAC[f.id] = f; });

  // ---------------------------------------------------------------- battle sizes and army building
  // mult scales the base game's soldier counts: 2.5 is Medieval II's Huge setting.
  TM.SIZES = [
    { id: 'skirmish', name: 'Skirmish', units: 8, mult: 1 },
    { id: 'battle', name: 'Field battle', units: 16, mult: 2.5 },
    { id: 'great', name: 'Great battle', units: 20, mult: 5 },
    { id: 'grand', name: 'Grand battle', units: 30, mult: 8 },
    { id: 'epic', name: 'Epic', units: 40, mult: 12 },
    { id: 'legend', name: 'Legendary', units: 48, mult: 20 },
  ];
  TM.DOCTRINES = [
    { id: 'balanced', name: 'Balanced', share: { spear: 0.27, inf: 0.18, missile: 0.25, cav: 0.18, ha: 0.12 } },
    { id: 'foot', name: 'Shield wall', share: { spear: 0.36, inf: 0.32, missile: 0.2, cav: 0.08, ha: 0.04 } },
    { id: 'archers', name: 'Archers', share: { spear: 0.25, inf: 0.1, missile: 0.48, cav: 0.1, ha: 0.07 } },
    { id: 'horse', name: 'Horse', share: { spear: 0.1, inf: 0.08, missile: 0.1, cav: 0.4, ha: 0.32 } },
  ];
  TM.QUALITIES = [{ id: 'levy', name: 'Levies', pref: 1 }, { id: 'standard', name: 'Standard', pref: 2 }, { id: 'elite', name: 'Veterans', pref: 3 }];
  TM.menFor = (T, mult) => Math.max(T.cls === 'gen' ? 6 : 8, Math.round(T.men * mult));

  // An army of n units (the general's guard included) in the faction's style. Returns [{ type, men }].
  TM.buildArmy = function (facId, opts) {
    const fac = TM.FAC[facId], n = Math.max(2, opts.units | 0), mult = opts.mult || 1;
    const doc = TM.DOCTRINES.find((d) => d.id === opts.doctrine) || TM.DOCTRINES[0];
    const q = (TM.QUALITIES.find((x) => x.id === opts.quality) || TM.QUALITIES[1]).pref;
    const rnd = TM.rng((opts.seed | 0) + 911);
    const byCls = {};
    fac.roster.forEach((id) => { const T = TM.UT[id]; (byCls[T.cls] = byCls[T.cls] || []).push(T); });
    // shares for the classes this faction has; the rest is shared out among them
    const share = {};
    let tot = 0;
    Object.keys(doc.share).forEach((c) => { if (byCls[c]) { share[c] = doc.share[c]; tot += share[c]; } });
    if (byCls.ha && !byCls.cav && doc.share.cav) { share.ha += doc.share.cav; tot += doc.share.cav; }
    if (byCls.cav && !byCls.ha && doc.share.ha) { share.cav += doc.share.ha; tot += doc.share.ha; }
    const slots = n - 1, counts = {};
    let given = 0;
    const order = Object.keys(share).sort((a, b) => share[b] - share[a]);
    order.forEach((c) => { counts[c] = Math.floor((share[c] / tot) * slots); given += counts[c]; });
    const rem = order.map((c) => [c, (share[c] / tot) * slots - counts[c]]).sort((a, b) => b[1] - a[1]);
    for (let i = 0; given < slots; i++, given++) counts[rem[i % rem.length][0]]++;
    const out = [{ type: TM.UT[fac.gen], men: TM.menFor(TM.UT[fac.gen], mult) }];
    order.forEach((c) => {
      const pool = byCls[c];
      const w = pool.map((T) => Math.pow(0.28, Math.abs(T.tier - q)) * (T.id === 'peasants' || T.id === 'rabble' ? 0.35 : 1));
      for (let k = 0; k < counts[c]; k++) {
        let r = rnd() * w.reduce((a, b) => a + b, 0), pick = pool[0];
        for (let i = 0; i < pool.length; i++) { r -= w[i]; if (r <= 0) { pick = pool[i]; break; } }
        out.push({ type: pick, men: TM.menFor(pick, mult) });
      }
    });
    return out;
  };
  TM.armyMen = (army) => army.reduce((s, a) => s + a.men, 0);
})(typeof window !== 'undefined' ? window : this);
