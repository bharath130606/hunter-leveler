'use strict';

const HUNTER_TITLES = Object.freeze([
  // 1–10
  "Unawakened", "First Awakening", "Ember Seeker", "Gate Initiate", "Rift Walker", "Trial Taker", "Monster Tracker", "Iron Novice", "Dungeon Scout", "Rune Reader",
  // 11–20
  "Rising Hunter", "Fear Breaker", "Bronze Vanguard", "Mana Seeker", "Blade Initiate", "Silent Strider", "Shadow Scout", "Gate Pioneer", "Rift Survivor", "Battle Adept",
  // 21–30
  "Steel Hunter", "Rune Wielder", "Dungeon Strider", "Iron Sentinel", "Mana Weaver", "Phantom Scout", "Night Stalker", "Rift Guardian", "Storm Initiate", "Ashen Warrior",
  // 31–40
  "Elite Hunter", "Gate Conqueror", "Steel Vanguard", "Abyss Explorer", "Shadow Warden", "Soul Seeker", "Battle Forged", "Crimson Sentinel", "Frost Warden", "Thunderblade",
  // 41–50
  "Dungeon Veteran", "Phantom Warrior", "Rift Champion", "Arcane Striker", "Void Scout", "Nightblade", "Storm Guardian", "Ironblood", "Rune Champion", "Ascending Hunter",
  // 51–60
  "Mana Architect", "Shadowblade", "Gatebreaker", "Abyss Walker", "Crimson Vanguard", "Soul Guardian", "Phantom Knight", "Stormbringer", "Eternal Striver", "Rift Slayer",
  // 61–70
  "Elite Vanguard", "Moon Sentinel", "Dusk Warden", "Void Strider", "Thunder Knight", "Rune Master", "Ashen Champion", "Shadow Reaver", "Frost Sovereign", "Battle Ascendant",
  // 71–80
  "Abyss Sentinel", "Celestial Scout", "Nightfall Knight", "Rift Commander", "Mana Sovereign", "Phantom Commander", "Storm Conqueror", "Iron Dominion", "Soul Vanguard", "Eclipse Hunter",
  // 81–90
  "Void Guardian", "Crimson Commander", "Arcane Champion", "Starforged", "Shadow Commander", "Thunder Sovereign", "Abyss Champion", "Frost Conqueror", "Dread Vanguard", "Ascendant Knight",
  // 91–100
  "Gate Overlord", "Rift Overlord", "Astral Hunter", "Rune Sovereign", "Phantom Lord", "Storm Lord", "Eclipse Warden", "Celestial Warrior", "Void Champion", "Transcendent Hunter",
  // 101–110
  "Astral Commander", "Shadow Regent", "Abyss Regent", "Soul Architect", "Nightfall Sovereign", "Arcane Overlord", "Eclipse Commander", "Starblade", "Riftbreaker", "Celestial Sentinel",
  // 111–120
  "Void Regent", "Phantom Sovereign", "Crimson Overlord", "Eternal Knight", "Astral Vanguard", "Storm Emperor", "Rune Emperor", "Abyss Conqueror", "Celestial Champion", "Shadow Ascendant",
  // 121–130
  "Void Ascendant", "Eclipse Sovereign", "Soul Overlord", "Astral Sovereign", "Dread Emperor", "Nightfall Emperor", "Celestial Regent", "Rift Emperor", "Eternal Vanguard", "Starborn Conqueror",
  // 131–140
  "Abyss Emperor", "Phantom Emperor", "Arcane Emperor", "Astral Emperor", "Celestial Overlord", "Void Emperor", "Eclipse Emperor", "Shadow Emperor", "Eternal Conqueror", "Mythic Hunter",
  // 141–150
  "Mythic Vanguard", "Mythic Sentinel", "Mythic Champion", "Mythic Commander", "Mythic Sovereign", "Astral Monarch", "Storm Monarch", "Rune Monarch", "Crimson Monarch", "Eclipse Monarch",
  // 151–160
  "Phantom Monarch", "Frost Monarch", "Thunder Monarch", "Soul Monarch", "Abyss Monarch", "Celestial Monarch", "Arcane Monarch", "Void Monarch", "Dusk Monarch", "Starborn Monarch",
  // 161–170
  "Realm Guardian", "Realm Conqueror", "Realm Architect", "Realm Sovereign", "Realm Emperor", "Realm Monarch", "Dimensional Warden", "Dimensional Sovereign", "Dimensional Monarch", "Timeless Hunter",
  // 171–180
  "Timeless Guardian", "Timeless Sovereign", "Timeless Monarch", "Cosmic Vanguard", "Cosmic Champion", "Cosmic Sovereign", "Cosmic Emperor", "Cosmic Monarch", "Infinite Hunter", "Infinite Guardian",
  // 181–190
  "Infinite Conqueror", "Infinite Sovereign", "Infinite Emperor", "Infinite Monarch", "Origin Guardian", "Origin Sovereign", "Origin Monarch", "Primordial Hunter", "Primordial Sovereign", "Primordial Monarch",
  // 191–200
  "Transcendent Sovereign", "Transcendent Monarch", "Ascendant of Realms", "Architect of Eternity", "Sovereign of Infinity", "Monarch of Origins", "Beyond the Abyss", "Beyond All Realms", "Absolute Monarch", "Eternal Monarch"
]);

if (typeof module !== 'undefined') module.exports = HUNTER_TITLES;
