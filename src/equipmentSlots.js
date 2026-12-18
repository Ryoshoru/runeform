// Cache wear positions, ordered in pairs around the outfit preview.
// The OSRS activity icon occupies the jaw position. Arms and hair are
// body kits covered by other equipment, not additional item selectors.
const armour = [0, 2, 1, 4, 3, 5, 9, 7];
export const rs3Slots = [...armour, 14, 10, 18, 17, 12, 13];
export const osrsSlots = [...armour, 11, 10, 12, 13];
export const hiddenSlot = (slot) => slot === 12 || slot === 13;
