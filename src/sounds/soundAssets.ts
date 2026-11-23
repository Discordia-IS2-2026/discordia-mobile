/**
 * Archivos de los sonidos del catálogo (discordia-core/src/sounds/catalog.ts).
 * Metro solo empaqueta lo que se requiere con un string literal: cada sonido nuevo
 * del catálogo necesita su línea acá (scripts/sounds.test.ts lo verifica).
 */

export const CALL_RINGTONE_ASSETS: Readonly<Record<string, number>> = {
  'another-brick-in-the-wall': require("../../assets/sounds/calls/Another Brick In The Wall.mp3"),
  'back-in-black': require("../../assets/sounds/calls/Back In Black.mp3"),
  'boulevard-of-broken-dreams': require("../../assets/sounds/calls/Boulevard Of Broken Dreams.mp3"),
  'buried-alive': require("../../assets/sounds/calls/Buried Alive (8-bit).mp3"),
  'chop-suey': require("../../assets/sounds/calls/Chop suey.mp3"),
  'clint-eastwood': require("../../assets/sounds/calls/Clint Eastwood.mp3"),
  'dont-look-back-in-anger': require("../../assets/sounds/calls/Don't Look Back In Anger.mp3"),
  'edge-of-seventeen': require("../../assets/sounds/calls/Edge of Seventeen.mp3"),
  'every-breath-you-take': require("../../assets/sounds/calls/Every Breath You Take.mp3"),
  'highway-to-hell': require("../../assets/sounds/calls/Highway To Hell.mp3"),
  'home-sweet-home': require("../../assets/sounds/calls/Home Sweet Home.mp3"),
  'i-want-to-know-what-love-is': require("../../assets/sounds/calls/I Want To Know What Love Is.mp3"),
  'its-my-life': require("../../assets/sounds/calls/It's My Life.mp3"),
  'killer-queen': require("../../assets/sounds/calls/Killer Queen.mp3"),
  'livin-on-a-prayer': require("../../assets/sounds/calls/Livin' On A Prayer.mp3"),
  'message-in-a-bottle': require("../../assets/sounds/calls/Message in a Bottle.mp3"),
  'paint-it-black': require("../../assets/sounds/calls/Paint It Black.mp3"),
  'ride': require("../../assets/sounds/calls/Ride.mp3"),
  'sweet-child-o-mine': require("../../assets/sounds/calls/Sweet Child O' Mine.mp3"),
  'take-me-out': require("../../assets/sounds/calls/Take me out.mp3"),
  'the-less-i-know-the-better': require("../../assets/sounds/calls/The Less I Know The Better.mp3"),
  'thunderstruck': require("../../assets/sounds/calls/Thunderstruck.mp3"),
  'under-pressure': require("../../assets/sounds/calls/Under Pressure.mp3"),
  'uptown-girl': require("../../assets/sounds/calls/Uptown Girl.mp3"),
  'we-didnt-start-the-fire': require("../../assets/sounds/calls/We Didn't Start The Fire.mp3"),
  'you-shook-me-all-night-long': require("../../assets/sounds/calls/You Shook Me All Night Long.mp3"),
};

export const MESSAGE_SOUND_ASSETS: Readonly<Record<string, number>> = {
  'fainted': require("../../assets/sounds/message/Fainted.mp3"),
  'healing': require("../../assets/sounds/message/Healing.mp3"),
  'instant-transmission': require("../../assets/sounds/message/Instant-transmission.mp3"),
  'level-up': require("../../assets/sounds/message/Level-up.mp3"),
  'pikmin': require("../../assets/sounds/message/Pikmin.mp3"),
  'pop-ding': require("../../assets/sounds/message/Pop-ding.mp3"),
  'sms': require("../../assets/sounds/message/SMS.mp3"),
  'spin': require("../../assets/sounds/message/Spin.mp3"),
  'swap': require("../../assets/sounds/message/Swap.mp3"),
};
