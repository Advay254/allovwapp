/**
 * How a linked session introduces itself to WhatsApp. In Baileys 7 the second item selects the
 * platform type: "Desktop" is the desktop app platform, so the phone lists the device like other
 * desktop apps. "Chrome" and the other browser names make it read as a browser. Not a setting on
 * purpose. Sessions linked earlier keep their old name until they are linked again.
 */
export const LINKED_DEVICE_IDENTITY: [string, string, string] = ['Mac OS', 'Desktop', '10.15.7'];
