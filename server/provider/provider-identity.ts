/**
 * How a linked session introduces itself to WhatsApp. The second item must be a browser name:
 * WhatsApp only accepts new web pairings from a browser platform. Do not use "Desktop" (Baileys 7
 * sends it as the Electron or UWP app platform and new pairings are rejected) or an "android" name.
 * The phone lists the device as "Google Chrome (Ubuntu)". Not a setting on purpose.
 */
export const LINKED_DEVICE_IDENTITY: [string, string, string] = ['Ubuntu', 'Chrome', '20.0.04'];
