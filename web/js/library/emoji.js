// The emoji people reach for on thumbnails, with words to find them by. Any
// other emoji can be typed or pasted into the search box.
export const EMOJI = `😱 shock scared scream
😂 laugh cry funny
🤣 laugh rolling funny
😭 cry sad sob
🤯 mind blown shock
😳 flushed awkward
😡 angry mad
🤬 swear angry
😎 cool sunglasses
🥶 cold freeze
🥵 hot heat
🤔 think hmm question
🤨 suspicious eyebrow doubt
🙄 eye roll
😴 sleep tired bored
🤡 clown joke
💀 skull dead
👻 ghost spooky
👽 alien ufo
🤖 robot ai
👀 eyes look watch
👁️ eye see watching
🧠 brain smart
🫵 point you
👉 point right
👈 point left
👆 point up
👇 point down
👍 thumbs up like yes
👎 thumbs down dislike no
👏 clap
🙏 pray please thanks
💪 strong muscle
🤝 deal handshake
🔥 fire hot
💥 boom explosion
⚡ lightning fast power
✨ sparkles new
⭐ star rating
🌟 star glow
💯 hundred perfect
✅ check yes done
❌ cross no wrong
❗ exclamation alert
❓ question
⚠️ warning danger
🚨 siren alert police
🚫 banned no stop
🛑 stop
🔴 red live record
🟢 green go
💰 money bag rich
💵 cash dollar
💸 money flying spend
🤑 money face rich
📈 up chart growth
📉 down chart crash
🏆 trophy win
🥇 first gold medal
👑 crown king queen
💎 diamond gem
🎯 target aim
🚀 rocket launch
⏰ clock alarm time
⏳ hourglass time wait
🔒 lock secret
🔓 unlock
🔍 search look find
💡 idea light tip
🎁 gift free
📦 box package
📱 phone
💻 laptop computer
🎮 game controller
🕹️ joystick arcade
🎧 headphones music podcast
🎤 mic podcast sing
🎵 music note song
🎬 film clapper movie
📸 camera photo
📰 news paper
📺 tv
❤️ heart love red
💔 broken heart
🖤 black heart
🌍 earth world
🌙 moon night
☀️ sun day
🌊 wave ocean
❄️ snow cold
🌴 palm beach
🍕 pizza food
🍔 burger food
☕ coffee
🍿 popcorn movie
🐐 goat best
🐍 snake
🐶 dog
🐱 cat
🦈 shark
🚗 car
✈️ plane travel
🏠 house home
🏚️ abandoned house
⚔️ swords fight versus
🔫 water gun
💣 bomb
🧪 test tube science
💊 pill
🩸 blood
☢️ radioactive nuclear
🗿 stone face
🎃 pumpkin halloween
🎄 tree christmas
🎉 party celebrate`
  .split("\n")
  .map((line) => {
    const i = line.indexOf(" ");
    return { char: line.slice(0, i), words: line.slice(i + 1) };
  });

// A picture, a flag (two letters of a kind) or a keycap.
const EMOJI_CHAR = /\p{Extended_Pictographic}|\p{Regional_Indicator}{2}|[0-9#*]\uFE0F?\u20E3/u;

// Every emoji in a pasted text, whole: a family or a flag is many characters.
function typedEmoji(text) {
  if (typeof Intl.Segmenter !== "function") return [text.slice(0, 40)];
  const parts = [...new Intl.Segmenter("en", { granularity: "grapheme" }).segment(text)].map((s) => s.segment);
  return [...new Set(parts.filter((c) => EMOJI_CHAR.test(c)))].slice(0, 24);
}

export function findEmoji(query) {
  const q = String(query || "").trim().toLowerCase();
  if (!q) return EMOJI;
  if (EMOJI_CHAR.test(q)) return typedEmoji(q).map((char) => ({ char, words: "typed" }));
  const parts = q.split(/\s+/);
  return EMOJI.filter((e) => parts.every((p) => e.words.split(" ").some((w) => w.startsWith(p))));
}
