window.GAME_VALUES = {
  // Movement & Physics
  moveSpeed: 13,
  slideSpeed: 24,
  slideDuration: 0.55,
  jumpVelocity: 11.5,
  gravity: 28,
  grappleSpeed: 36,
  grappleMaxRange: 45,
  teleportDistance: 13,
  teleportCooldown: 4.0,

  // Sensitivity
  lookSensitivity: 1.0,
  scopeSensitivity: 0.5,

  // Weapons
  weapons: [
    { name: 'RIFLE',   dmg: 22, pellets: 1, rate: 110,  mag: 30, ammo: 30, reload: 1100, range: 120, auto: true },
    { name: 'SHOTGUN', dmg: 18, pellets: 6, rate: 620,  mag: 8,  ammo: 8,  reload: 1300, range: 35,  auto: false },
    { name: 'SNIPER',  dmg: 95, pellets: 1, rate: 1050, mag: 5,  ammo: 5,  reload: 1600, range: 200, auto: false },
    { name: 'KATANA',  dmg: 65, pellets: 1, rate: 360,  mag: 99, ammo: 99, reload: 0,    range: 6.5, auto: false }
  ]
};