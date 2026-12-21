import { useEffect, useMemo, useRef, useState } from 'react';
import { Plus, Search, X } from 'lucide-react';

export interface EmojiCategory {
  id: string;
  label: string;
  icon: string;
  emojis: Array<{ ch: string; k: string }>;
}

export const EMOJI_CATEGORIES: EmojiCategory[] = [
  {
    id: 'smileys',
    label: 'Smileys & Emotions',
    icon: '😀',
    emojis: [
      { ch: '😀', k: 'grin happy smile' }, { ch: '😃', k: 'smile happy joy' }, { ch: '😄', k: 'grin laugh happy' },
      { ch: '😁', k: 'beam smile cheese' }, { ch: '😆', k: 'laugh haha xd' }, { ch: '😅', k: 'sweat laugh relief' },
      { ch: '🤣', k: 'rofl laugh tears' }, { ch: '😂', k: 'joy laugh cry tears' }, { ch: '🙂', k: 'smile slight' },
      { ch: '🙃', k: 'upside down silly' }, { ch: '😉', k: 'wink flirt' }, { ch: '😊', k: 'blush happy warm' },
      { ch: '😇', k: 'angel halo innocent' }, { ch: '🥰', k: 'love hearts smiling' }, { ch: '😍', k: 'heart eyes love' },
      { ch: '🤩', k: 'star eyes excited' }, { ch: '😘', k: 'kiss love heart' }, { ch: '😗', k: 'kiss' },
      { ch: '😋', k: 'yum tasty tongue' }, { ch: '😛', k: 'tongue playful' }, { ch: '😜', k: 'wink tongue crazy' },
      { ch: '🤪', k: 'zany goofy crazy' }, { ch: '😝', k: 'tongue laugh' }, { ch: '🤑', k: 'money rich' },
      { ch: '🤗', k: 'hug warm' }, { ch: '🤭', k: 'giggle oops cover mouth' }, { ch: '🤫', k: 'shush quiet secret' },
      { ch: '🤔', k: 'think hmm' }, { ch: '🫡', k: 'salute respect' }, { ch: '🤐', k: 'zipper quiet' },
      { ch: '🤨', k: 'raised eyebrow suspect' }, { ch: '😐', k: 'neutral flat' }, { ch: '😑', k: 'expressionless' },
      { ch: '😶', k: 'no mouth silent' }, { ch: '😏', k: 'smirk smug' }, { ch: '😒', k: 'unamused side eye' },
      { ch: '🙄', k: 'eye roll' }, { ch: '😬', k: 'grimace awkward' }, { ch: '😌', k: 'relieved calm' },
      { ch: '😔', k: 'pensive sad down' }, { ch: '😪', k: 'sleepy tired' }, { ch: '🤤', k: 'drool' },
      { ch: '😴', k: 'sleep zzz' }, { ch: '😷', k: 'mask sick' }, { ch: '🤒', k: 'fever sick' },
      { ch: '🤕', k: 'bandage hurt' }, { ch: '🤢', k: 'nausea gross' }, { ch: '🤮', k: 'vomit sick' },
      { ch: '🤧', k: 'sneeze tissue' }, { ch: '🥵', k: 'hot heat sweat' }, { ch: '🥶', k: 'cold freeze' },
      { ch: '🥴', k: 'woozy dizzy' }, { ch: '😵', k: 'dizzy stunned' }, { ch: '🤯', k: 'mind blown explode' },
      { ch: '🤠', k: 'cowboy hat' }, { ch: '🥳', k: 'party celebrate birthday' }, { ch: '🥸', k: 'disguise' },
      { ch: '😎', k: 'cool sunglasses' }, { ch: '🤓', k: 'nerd glasses' }, { ch: '🧐', k: 'monocle inspect' },
      { ch: '😕', k: 'confused' }, { ch: '🫤', k: 'meh diagonal' }, { ch: '😟', k: 'worried' },
      { ch: '🙁', k: 'frown sad' }, { ch: '😮', k: 'wow open mouth' }, { ch: '😯', k: 'hushed surprise' },
      { ch: '😲', k: 'astonished shock' }, { ch: '😳', k: 'flushed embarrassed' }, { ch: '🥺', k: 'pleading puppy eyes' },
      { ch: '🥹', k: 'holding tears touched' }, { ch: '😦', k: 'frown open' }, { ch: '😧', k: 'anguished' },
      { ch: '😨', k: 'fearful scared' }, { ch: '😰', k: 'anxious sweat' }, { ch: '😥', k: 'sad relief' },
      { ch: '😢', k: 'cry tear sad' }, { ch: '😭', k: 'sob cry loud tears' }, { ch: '😱', k: 'scream shock horror' },
      { ch: '😖', k: 'confounded' }, { ch: '😣', k: 'persevere' }, { ch: '😞', k: 'disappointed' },
      { ch: '😓', k: 'downcast sweat' }, { ch: '😩', k: 'weary tired' }, { ch: '😫', k: 'tired exhausted' },
      { ch: '🥱', k: 'yawn bored' }, { ch: '😤', k: 'steam triumph angry' }, { ch: '😡', k: 'angry mad red' },
      { ch: '😠', k: 'angry annoyed' }, { ch: '🤬', k: 'curse swear angry' }, { ch: '😈', k: 'devil smirk' },
      { ch: '👿', k: 'imp angry' }, { ch: '💀', k: 'skull dead laugh' }, { ch: '☠️', k: 'skull crossbones' },
      { ch: '🤡', k: 'clown' }, { ch: '👻', k: 'ghost spooky' }, { ch: '👽', k: 'alien' },
      { ch: '🤖', k: 'robot bot' }, { ch: '💩', k: 'poop funny' },
    ],
  },
  {
    id: 'people',
    label: 'People',
    icon: '👍',
    emojis: [
      { ch: '👍', k: 'thumbs up like ok yes good' }, { ch: '👎', k: 'thumbs down dislike no bad' },
      { ch: '👌', k: 'ok perfect' }, { ch: '🤌', k: 'pinched fingers chef kiss' }, { ch: '✌️', k: 'peace victory two' },
      { ch: '🤞', k: 'fingers crossed luck' }, { ch: '🤟', k: 'love you gesture' }, { ch: '🤘', k: 'rock on metal' },
      { ch: '🤙', k: 'call me shaka' }, { ch: '👈', k: 'point left' }, { ch: '👉', k: 'point right' },
      { ch: '👆', k: 'point up' }, { ch: '👇', k: 'point down' }, { ch: '☝️', k: 'one up' },
      { ch: '👋', k: 'wave hello hi bye' }, { ch: '🤚', k: 'raised back hand' }, { ch: '🖐️', k: 'hand five' },
      { ch: '✋', k: 'stop hand' }, { ch: '👏', k: 'clap applause bravo' }, { ch: '🙌', k: 'hooray praise hands' },
      { ch: '🫶', k: 'heart hands love' }, { ch: '👐', k: 'open hands' }, { ch: '🤲', k: 'palms up' },
      { ch: '🤝', k: 'handshake deal agree' }, { ch: '🙏', k: 'pray please thanks namaste' },
      { ch: '✍️', k: 'write pen' }, { ch: '💅', k: 'nail polish slay' }, { ch: '💪', k: 'muscle strong flex' },
      { ch: '👀', k: 'eyes look watch' }, { ch: '👁️', k: 'eye' }, { ch: '🧠', k: 'brain smart think' },
      { ch: '👑', k: 'crown king queen royalty' }, { ch: '🙋', k: 'raise hand volunteer' }, { ch: '🤷', k: 'shrug idk' },
      { ch: '🤦', k: 'facepalm' }, { ch: '💃', k: 'dance woman' }, { ch: '🕺', k: 'dance man' },
      { ch: '🏃', k: 'run fast' }, { ch: '🧘', k: 'yoga meditate calm' }, { ch: '🫂', k: 'hug people embrace' },
      { ch: '👶', k: 'baby' }, { ch: '🧒', k: 'child' }, { ch: '🧑', k: 'person' },
      { ch: '👩', k: 'woman' }, { ch: '👨', k: 'man' }, { ch: '🧔', k: 'beard man' },
      { ch: '👵', k: 'grandma older woman' }, { ch: '👴', k: 'grandpa older man' }, { ch: '🧑‍💻', k: 'developer coder laptop' },
      { ch: '🧑‍🎓', k: 'student graduate' }, { ch: '🧑‍🎤', k: 'singer music' }, { ch: '🧑‍🚀', k: 'astronaut space' },
      { ch: '🦸', k: 'superhero hero' }, { ch: '🥷', k: 'ninja' }, { ch: '👮', k: 'police officer' },
    ],
  },
  {
    id: 'animals',
    label: 'Animals & Nature',
    icon: '🐶',
    emojis: [
      { ch: '🐶', k: 'dog puppy pet' }, { ch: '🐱', k: 'cat kitty pet' }, { ch: '🐭', k: 'mouse' },
      { ch: '🐹', k: 'hamster' }, { ch: '🐰', k: 'rabbit bunny' }, { ch: '🦊', k: 'fox' },
      { ch: '🐻', k: 'bear' }, { ch: '🐼', k: 'panda' }, { ch: '🐨', k: 'koala' },
      { ch: '🐯', k: 'tiger' }, { ch: '🦁', k: 'lion king' }, { ch: '🐮', k: 'cow' },
      { ch: '🐷', k: 'pig' }, { ch: '🐸', k: 'frog' }, { ch: '🐵', k: 'monkey' },
      { ch: '🙈', k: 'see no evil monkey' }, { ch: '🙉', k: 'hear no evil monkey' }, { ch: '🙊', k: 'speak no evil monkey' },
      { ch: '🐔', k: 'chicken' }, { ch: '🐧', k: 'penguin' }, { ch: '🐦', k: 'bird' },
      { ch: '🦅', k: 'eagle' }, { ch: '🦆', k: 'duck' }, { ch: '🦉', k: 'owl' },
      { ch: '🐺', k: 'wolf' }, { ch: '🐴', k: 'horse' }, { ch: '🦄', k: 'unicorn magic' },
      { ch: '🐝', k: 'bee honey' }, { ch: '🦋', k: 'butterfly' }, { ch: '🐢', k: 'turtle slow' },
      { ch: '🐍', k: 'snake' }, { ch: '🐉', k: 'dragon' }, { ch: '🦕', k: 'dinosaur' },
      { ch: '🐬', k: 'dolphin' }, { ch: '🐳', k: 'whale ocean' }, { ch: '🦈', k: 'shark' },
      { ch: '🐙', k: 'octopus' }, { ch: '🦀', k: 'crab' }, { ch: '🌸', k: 'cherry blossom flower' },
      { ch: '🌹', k: 'rose flower love' }, { ch: '🌺', k: 'hibiscus flower' }, { ch: '🌻', k: 'sunflower' },
      { ch: '🌷', k: 'tulip flower' }, { ch: '🍀', k: 'clover luck' }, { ch: '🌿', k: 'herb leaf plant' },
      { ch: '🌳', k: 'tree' }, { ch: '🌴', k: 'palm beach' }, { ch: '🌵', k: 'cactus desert' },
      { ch: '☀️', k: 'sun sunny bright' }, { ch: '🌙', k: 'moon night' }, { ch: '⭐', k: 'star yellow favorite' },
      { ch: '🌟', k: 'glowing star shine' }, { ch: '✨', k: 'sparkles magic shine' }, { ch: '⚡', k: 'lightning bolt zap energy' },
      { ch: '🔥', k: 'fire lit hot flame' }, { ch: '🌈', k: 'rainbow colors' }, { ch: '❄️', k: 'snow cold winter' },
      { ch: '🌊', k: 'wave ocean water' }, { ch: '☁️', k: 'cloud sky' }, { ch: '🌧️', k: 'rain' },
    ],
  },
  {
    id: 'food',
    label: 'Food & Drink',
    icon: '🍕',
    emojis: [
      { ch: '🍎', k: 'apple red fruit' }, { ch: '🍊', k: 'orange fruit' }, { ch: '🍋', k: 'lemon yellow' },
      { ch: '🍌', k: 'banana fruit' }, { ch: '🍉', k: 'watermelon summer' }, { ch: '🍇', k: 'grapes' },
      { ch: '🍓', k: 'strawberry berry' }, { ch: '🍒', k: 'cherries' }, { ch: '🍑', k: 'peach' },
      { ch: '🥭', k: 'mango' }, { ch: '🍍', k: 'pineapple' }, { ch: '🥑', k: 'avocado' },
      { ch: '🥦', k: 'broccoli veggie' }, { ch: '🌽', k: 'corn' }, { ch: '🥕', k: 'carrot' },
      { ch: '🍞', k: 'bread' }, { ch: '🥐', k: 'croissant' }, { ch: '🧀', k: 'cheese' },
      { ch: '🍳', k: 'egg breakfast' }, { ch: '🥞', k: 'pancakes' }, { ch: '🍔', k: 'burger hamburger' },
      { ch: '🍟', k: 'fries potato' }, { ch: '🍕', k: 'pizza slice' }, { ch: '🌭', k: 'hotdog' },
      { ch: '🌮', k: 'taco' }, { ch: '🌯', k: 'burrito' }, { ch: '🍜', k: 'ramen noodles soup' },
      { ch: '🍝', k: 'pasta spaghetti' }, { ch: '🍣', k: 'sushi' }, { ch: '🍛', k: 'curry rice' },
      { ch: '🍚', k: 'rice' }, { ch: '🍿', k: 'popcorn movie' }, { ch: '🍩', k: 'donut sweet' },
      { ch: '🍪', k: 'cookie' }, { ch: '🎂', k: 'birthday cake' }, { ch: '🍰', k: 'cake slice' },
      { ch: '🧁', k: 'cupcake' }, { ch: '🍫', k: 'chocolate' }, { ch: '🍬', k: 'candy' },
      { ch: '🍦', k: 'ice cream' }, { ch: '☕', k: 'coffee cafe morning' }, { ch: '🍵', k: 'tea matcha' },
      { ch: '🧋', k: 'boba bubble tea' }, { ch: '🥤', k: 'soda drink' }, { ch: '🧃', k: 'juice box' },
      { ch: '🍺', k: 'beer cheers' }, { ch: '🥂', k: 'champagne toast cheers' }, { ch: '🍷', k: 'wine' },
      { ch: ' cocktail'.trim(), k: 'cocktail drink' },
    ].filter((e) => e.ch !== 'cocktail'),
  },
  {
    id: 'activities',
    label: 'Activities',
    icon: '⚽',
    emojis: [
      { ch: '⚽', k: 'soccer football' }, { ch: '🏀', k: 'basketball hoops' }, { ch: '🏈', k: 'football' },
      { ch: '⚾', k: 'baseball' }, { ch: '🎾', k: 'tennis' }, { ch: '🏐', k: 'volleyball' },
      { ch: '🏉', k: 'rugby' }, { ch: '🏏', k: 'cricket bat ball' }, { ch: '🏓', k: 'ping pong table tennis' },
      { ch: '🏸', k: 'badminton' }, { ch: '🥊', k: 'boxing glove' }, { ch: '⛳', k: 'golf' },
      { ch: '🏆', k: 'trophy win champion' }, { ch: '🥇', k: 'gold medal first' }, { ch: '🥈', k: 'silver medal second' },
      { ch: '🥉', k: 'bronze medal third' }, { ch: '🏅', k: 'medal award' }, { ch: '🎯', k: 'target bullseye goal' },
      { ch: '🎮', k: 'game controller gaming' }, { ch: '🕹️', k: 'joystick arcade' }, { ch: '🎲', k: 'dice game luck' },
      { ch: '♟️', k: 'chess strategy' }, { ch: '🎭', k: 'theater drama masks' }, { ch: '🎨', k: 'art paint palette' },
      { ch: '🎬', k: 'movie film clapper' }, { ch: '🎤', k: 'mic sing karaoke' }, { ch: '🎧', k: 'headphones music' },
      { ch: '🎸', k: 'guitar rock music' }, { ch: '🎹', k: 'piano keyboard music' }, { ch: '🥁', k: 'drum music' },
      { ch: '🎉', k: 'party popper celebrate congrats' }, { ch: '🎊', k: 'confetti celebrate' }, { ch: '🎈', k: 'balloon birthday' },
      { ch: '🎁', k: 'gift present box' }, { ch: '🎀', k: 'ribbon bow' }, { ch: '🎄', k: 'christmas tree' },
      { ch: '🎃', k: 'halloween pumpkin' }, { ch: '🧨', k: 'firecracker' }, { ch: '🎆', k: 'fireworks' },
      { ch: 'Sparkles'.replace('Sparkles', '🎇'), k: 'sparkler night' },
    ],
  },
  {
    id: 'travel',
    label: 'Travel & Places',
    icon: '🚀',
    emojis: [
      { ch: '🚗', k: 'car drive auto' }, { ch: '🚕', k: 'taxi cab' }, { ch: '🚙', k: 'suv car' },
      { ch: '🚌', k: 'bus transit' }, { ch: '🏎️', k: 'race car fast' }, { ch: '🚓', k: 'police car' },
      { ch: '🚑', k: 'ambulance' }, { ch: '🚲', k: 'bicycle bike' }, { ch: '🛵', k: 'scooter moped' },
      { ch: '🏍️', k: 'motorcycle' }, { ch: '✈️', k: 'airplane flight travel' }, { ch: '🚀', k: 'rocket launch space' },
      { ch: '🛸', k: 'ufo alien' }, { ch: '🚁', k: 'helicopter' }, { ch: '🚆', k: 'train rail' },
      { ch: '🚢', k: 'ship cruise boat' }, { ch: '⛵', k: 'sailboat' }, { ch: '🏠', k: 'house home' },
      { ch: '🏢', k: 'office building' }, { ch: '🏫', k: 'school' }, { ch: '🏥', k: 'hospital' },
      { ch: '🏰', k: 'castle' }, { ch: '🗼', k: 'tower' }, { ch: '🗽', k: 'statue liberty' },
      { ch: '🌍', k: 'earth globe world' }, { ch: '🌎', k: 'earth americas' }, { ch: '🌏', k: 'earth asia' },
      { ch: '🗺️', k: 'map travel' }, { ch: '🧭', k: 'compass navigate' }, { ch: '⛰️', k: 'mountain peak' },
      { ch: '🌋', k: 'volcano' }, { ch: '🏕️', k: 'camping tent' }, { ch: '🏖️', k: 'beach vacation' },
      { ch: '🏜️', k: 'desert' }, { ch: '🌆', k: 'city sunset' }, { ch: '🌃', k: 'night city stars' },
      { ch: '🌉', k: 'bridge night' }, { ch: '⏱️', k: 'timer' }, { ch: '🕰️', k: 'clock' },
      { ch: '⛽', k: 'fuel gas' },
    ],
  },
  {
    id: 'objects',
    label: 'Objects',
    icon: '💡',
    emojis: [
      { ch: '💡', k: 'idea light bulb' }, { ch: '🔦', k: 'flashlight' }, { ch: '💻', k: 'laptop computer work' },
      { ch: '🖥️', k: 'desktop monitor' }, { ch: '📱', k: 'phone mobile iphone' }, { ch: '☎️', k: 'telephone call' },
      { ch: '⌚', k: 'watch time' }, { ch: '📷', k: 'camera photo' }, { ch: '📸', k: 'camera flash' },
      { ch: '🎥', k: 'video camera movie' }, { ch: '🎙️', k: 'microphone podcast' }, { ch: '📺', k: 'tv screen' },
      { ch: '🔋', k: 'battery power' }, { ch: '🔌', k: 'plug charge' }, { ch: '💰', k: 'money bag cash' },
      { ch: '💵', k: 'dollar bill money' }, { ch: '💳', k: 'credit card pay' }, { ch: '💎', k: 'diamond gem jewel' },
      { ch: '🔔', k: 'bell notification alert' }, { ch: '🔕', k: 'mute silent bell' }, { ch: '📣', k: 'megaphone announce' },
      { ch: '🎵', k: 'music note' }, { ch: '🎶', k: 'music notes' }, { ch: '📚', k: 'books study read' },
      { ch: '📖', k: 'book open read' }, { ch: '📝', k: 'note memo write' }, { ch: '✏️', k: 'pencil' },
      { ch: '🖊️', k: 'pen' }, { ch: '📎', k: 'paperclip attach' }, { ch: '📌', k: 'pin pushpin' },
      { ch: '📅', k: 'calendar date' }, { ch: '📁', k: 'folder file' }, { ch: '🔒', k: 'lock secure private' },
      { ch: '🔓', k: 'unlock open' }, { ch: '🔑', k: 'key password' }, { ch: '🛡️', k: 'shield protect security' },
      { ch: '🔨', k: 'hammer tool' }, { ch: '🔧', k: 'wrench fix' }, { ch: '⚙️', k: 'gear settings' },
      { ch: '📦', k: 'box package delivery' }, { ch: '✉️', k: 'mail envelope email' }, { ch: '💊', k: 'pill medicine' },
      { ch: '🧸', k: 'teddy bear cute' }, { ch: '🛍️', k: 'shopping bags' }, { ch: '🕶️', k: 'sunglasses' },
    ],
  },
  {
    id: 'symbols',
    label: 'Symbols',
    icon: '❤️',
    emojis: [
      { ch: '❤️', k: 'red heart love' }, { ch: '🧡', k: 'orange heart' }, { ch: '💛', k: 'yellow heart' },
      { ch: '💚', k: 'green heart' }, { ch: '💙', k: 'blue heart' }, { ch: '💜', k: 'purple heart' },
      { ch: '🖤', k: 'black heart' }, { ch: '🤍', k: 'white heart' }, { ch: '🤎', k: 'brown heart' },
      { ch: '💔', k: 'broken heart sad' }, { ch: '❤️‍🔥', k: 'heart fire passion' }, { ch: '💖', k: 'sparkling heart' },
      { ch: '💗', k: 'growing heart' }, { ch: '💓', k: 'heartbeat' }, { ch: '💕', k: 'two hearts' },
      { ch: '💞', k: 'revolving hearts' }, { ch: '💯', k: '100 hundred perfect' }, { ch: '💢', k: 'anger symbol' },
      { ch: '💥', k: 'boom collision' }, { ch: '💫', k: 'dizzy star' }, { ch: '💦', k: 'sweat drops water' },
      { ch: '💨', k: 'dash wind fast' }, { ch: '✅', k: 'check done yes ok' }, { ch: '✔️', k: 'checkmark' },
      { ch: '❌', k: 'cross x no wrong' }, { ch: '❓', k: 'question mark' }, { ch: '❗', k: 'exclamation alert' },
      { ch: '⚠️', k: 'warning caution' }, { ch: '🚫', k: 'prohibited ban no' }, { ch: '➕', k: 'plus add' },
      { ch: '➖', k: 'minus subtract' }, { ch: '♾️', k: 'infinity forever' }, { ch: '♻️', k: 'recycle green' },
      { ch: '🔔', k: 'alert' }, { ch: '💬', k: 'speech bubble chat' }, { ch: '💭', k: 'thought bubble' },
      { ch: '🗯️', k: 'anger bubble' }, { ch: '💤', k: 'zzz sleep' }, { ch: '🔴', k: 'red circle' },
      { ch: '🟡', k: 'yellow circle' }, { ch: '🟢', k: 'green circle' }, { ch: '🔵', k: 'blue circle' },
      { ch: '🟣', k: 'purple circle' }, { ch: '⚫', k: 'black circle' }, { ch: '⚪', k: 'white circle' },
      { ch: '⬆️', k: 'arrow up' }, { ch: '⬇️', k: 'arrow down' }, { ch: '⬅️', k: 'arrow left' },
      { ch: '➡️', k: 'arrow right' }, { ch: '🔄', k: 'refresh repeat' },
    ],
  },
  {
    id: 'flags',
    label: 'Flags',
    icon: '🏁',
    emojis: [
      { ch: '🏁', k: 'checkered race finish flag' }, { ch: '🚩', k: 'red flag' }, { ch: '🏳️', k: 'white flag' },
      { ch: '🏴', k: 'black flag' }, { ch: '🏳️‍🌈', k: 'rainbow pride flag' }, { ch: '🇺🇸', k: 'usa united states america' },
      { ch: '🇬🇧', k: 'uk united kingdom britain' }, { ch: '🇮🇳', k: 'india' }, { ch: '🇨🇦', k: 'canada' },
      { ch: '🇦🇺', k: 'australia' }, { ch: '🇩🇪', k: 'germany' }, { ch: '🇫🇷', k: 'france' },
      { ch: '🇮🇹', k: 'italy' }, { ch: '🇪🇸', k: 'spain' }, { ch: '🇵🇹', k: 'portugal' },
      { ch: '🇳🇱', k: 'netherlands' }, { ch: '🇧🇷', k: 'brazil' }, { ch: '🇲🇽', k: 'mexico' },
      { ch: '🇦🇷', k: 'argentina' }, { ch: '🇯🇵', k: 'japan' }, { ch: '🇰🇷', k: 'south korea' },
      { ch: '🇨🇳', k: 'china' }, { ch: '🇸🇬', k: 'singapore' }, { ch: '🇦🇪', k: 'uae dubai emirates' },
      { ch: '🇸🇦', k: 'saudi arabia' }, { ch: '🇹🇷', k: 'turkey' }, { ch: '🇷🇺', k: 'russia' },
      { ch: '🇿🇦', k: 'south africa' }, { ch: '🇳🇬', k: 'nigeria' }, { ch: '🇪🇬', k: 'egypt' },
      { ch: '🇮🇩', k: 'indonesia' }, { ch: '🇵🇭', k: 'philippines' }, { ch: '🇵🇰', k: 'pakistan' },
      { ch: '🇧🇩', k: 'bangladesh' }, { ch: '🇻🇳', k: 'vietnam' }, { ch: '🇹🇭', k: 'thailand' },
      { ch: '🇲🇾', k: 'malaysia' }, { ch: '🇳🇿', k: 'new zealand' }, { ch: '🇸🇪', k: 'sweden' },
      { ch: '🇳🇴', k: 'norway' }, { ch: '🇨🇭', k: 'switzerland' }, { ch: '🇵🇱', k: 'poland' },
      { ch: '🇺🇦', k: 'ukraine' }, { ch: '🇮🇪', k: 'ireland' }, { ch: '🇬🇷', k: 'greece' },
    ],
  },
];

interface EmojiPickerPopoverProps {
  onSelect: (emoji: string) => void;
  onClose: () => void;
  align?: 'left' | 'right';
}

export function EmojiPickerPopover({ onSelect, onClose, align = 'left' }: EmojiPickerPopoverProps) {
  const [activeCat, setActiveCat] = useState<string>('smileys');
  const [query, setQuery] = useState('');
  const boxRef = useRef<HTMLDivElement | null>(null);

  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      if (e.key === 'Escape') onClose();
    };
    const onDown = (e: MouseEvent) => {
      if (boxRef.current && !boxRef.current.contains(e.target as Node)) {
        onClose();
      }
    };
    window.addEventListener('keydown', onKey);
    document.addEventListener('mousedown', onDown);
    return () => {
      window.removeEventListener('keydown', onKey);
      document.removeEventListener('mousedown', onDown);
    };
  }, [onClose]);

  const trimmed = query.trim().toLowerCase();
  const visibleEmojis = useMemo(() => {
    if (!trimmed) {
      return EMOJI_CATEGORIES.find((c) => c.id === activeCat)?.emojis || EMOJI_CATEGORIES[0].emojis;
    }
    const out: Array<{ ch: string; k: string }> = [];
    const seen = new Set<string>();
    EMOJI_CATEGORIES.forEach((cat) => {
      cat.emojis.forEach((item) => {
        if (
          !seen.has(item.ch) &&
          (item.k.toLowerCase().includes(trimmed) || cat.label.toLowerCase().includes(trimmed))
        ) {
          seen.add(item.ch);
          out.push(item);
        }
      });
    });
    return out;
  }, [activeCat, trimmed]);

  return (
    <div
      ref={boxRef}
      role="dialog"
      aria-label="Emoji reaction picker"
      className={`absolute z-40 bottom-full mb-2 ${
        align === 'right' ? 'right-0' : 'left-0'
      } w-72 sm:w-80 bg-[#0d1124] border border-indigo-400/20 rounded-2xl shadow-2xl overflow-hidden`}
    >
      {/* Search bar */}
      <div className="p-2 border-b border-white/10 flex items-center gap-2">
        <div className="relative flex-1">
          <Search className="w-3.5 h-3.5 text-slate-400 absolute left-2.5 top-1/2 -translate-y-1/2" />
          <input
            type="search"
            value={query}
            onChange={(e) => setQuery(e.target.value)}
            placeholder="Search emojis..."
            autoFocus
            className="w-full pl-8 pr-3 py-1.5 rounded-lg bg-[#070a16] border border-white/10 text-xs text-white placeholder-slate-400 focus:border-purple-500"
          />
        </div>
        <button
          type="button"
          onClick={onClose}
          className="p-1 rounded-lg text-slate-400 hover:text-white hover:bg-white/10"
          aria-label="Close emoji picker"
        >
          <X className="w-3.5 h-3.5" />
        </button>
      </div>

      {/* Category tabs */}
      {!trimmed && (
        <div className="px-1.5 py-1.5 border-b border-white/8 flex items-center justify-between gap-0.5 overflow-x-auto bg-[#090d1d]">
          {EMOJI_CATEGORIES.map((cat) => (
            <button
              key={cat.id}
              type="button"
              onClick={() => setActiveCat(cat.id)}
              title={cat.label}
              aria-label={cat.label}
              className={`w-7 h-7 shrink-0 rounded-lg text-sm flex items-center justify-center transition-colors ${
                activeCat === cat.id
                  ? 'bg-purple-600/35 border border-purple-400/40'
                  : 'hover:bg-white/10 opacity-75 hover:opacity-100'
              }`}
            >
              {cat.icon}
            </button>
          ))}
        </div>
      )}

      {/* Label */}
      <div className="px-3 pt-2 pb-1 text-[10px] font-medium uppercase tracking-wider text-slate-400">
        {trimmed
          ? `Results (${visibleEmojis.length})`
          : EMOJI_CATEGORIES.find((c) => c.id === activeCat)?.label}
      </div>

      {/* Emoji grid */}
      <div className="px-2 pb-2 max-h-52 overflow-y-auto grid grid-cols-7 gap-1">
        {visibleEmojis.length === 0 ? (
          <p className="col-span-7 py-6 text-center text-xs text-slate-400">No emojis match "{query}".</p>
        ) : (
          visibleEmojis.map((item) => (
            <button
              key={`${item.ch}-${item.k}`}
              type="button"
              onClick={() => {
                onSelect(item.ch);
                onClose();
              }}
              className="w-8 h-8 rounded-lg hover:bg-purple-500/25 text-lg flex items-center justify-center transition-colors"
              title={item.k.split(' ')[0]}
            >
              {item.ch}
            </button>
          ))
        )}
      </div>
    </div>
  );
}

interface QuickReactionTriggerProps {
  quickEmojis: string[];
  onReact: (emoji: string) => void;
  align?: 'left' | 'right';
}

export function QuickReactionTrigger({ quickEmojis, onReact, align = 'left' }: QuickReactionTriggerProps) {
  const [open, setOpen] = useState(false);
  return (
    <div className="relative inline-flex items-center gap-0.5">
      {quickEmojis.map((em) => (
        <button
          key={em}
          type="button"
          onClick={() => onReact(em)}
          className="w-6 h-6 rounded-md bg-[#11172f] hover:bg-purple-500/30 border border-white/8 text-xs flex items-center justify-center transition-colors"
          aria-label={`React ${em}`}
        >
          {em}
        </button>
      ))}
      <button
        type="button"
        onClick={() => setOpen((v) => !v)}
        className="w-6 h-6 rounded-md bg-[#11172f] hover:bg-purple-500/30 border border-white/10 text-slate-300 hover:text-white flex items-center justify-center transition-colors"
        aria-label="More reactions"
        title="More reactions"
      >
        <Plus className="w-3.5 h-3.5" />
      </button>
      {open && (
        <EmojiPickerPopover
          onSelect={onReact}
          onClose={() => setOpen(false)}
          align={align}
        />
      )}
    </div>
  );
}

interface ReactionSummaryBarProps {
  reactions: Record<string, string> | undefined;
  currentUid: string;
  onToggle: (emoji: string) => void;
}

export function ReactionSummaryBar({ reactions, currentUid, onToggle }: ReactionSummaryBarProps) {
  const entries = Object.values(reactions || {}).filter(Boolean);
  if (entries.length === 0) return null;
  const counts = new Map<string, number>();
  entries.forEach((em) => counts.set(em, (counts.get(em) || 0) + 1));
  const myEmoji = reactions?.[currentUid] || '';

  return (
    <div className="flex flex-wrap gap-1 px-1">
      {Array.from(counts.entries()).map(([emoji, count]) => {
        const isMine = myEmoji === emoji;
        return (
          <button
            key={emoji}
            type="button"
            onClick={() => onToggle(emoji)}
            className={`px-2 py-0.5 rounded-full text-xs inline-flex items-center gap-1 border transition-colors ${
              isMine
                ? 'bg-purple-600/30 border-purple-400/50 text-white'
                : 'bg-[#10152b] border-white/10 text-slate-200 hover:bg-indigo-500/20'
            }`}
            title={isMine ? 'Click to remove your reaction' : `React with ${emoji}`}
          >
            <span>{emoji}</span>
            <span className="font-mono text-[10px] tabular-nums">{count}</span>
          </button>
        );
      })}
    </div>
  );
}
