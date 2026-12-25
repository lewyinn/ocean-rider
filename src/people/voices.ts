import { isWoman, type BodyId } from './looks';

export interface Voice {
  name: string;
  lines: readonly string[];
}

export type Topic = 'beach' | 'dining' | 'staff' | 'vendor' | 'boat' | 'walking' | 'jogging' | 'game' | 'kite' | 'shop';

const MEN = ['Wayan', 'Made', 'Ketut', 'Nyoman', 'Gede', 'Budi', 'Marcus', 'Leo', 'Arif', 'Tom', 'Kai', 'Daniel'];
const WOMEN = ['Kadek', 'Putu', 'Ayu', 'Sari', 'Dewi', 'Maya', 'Emma', 'Nina', 'Laras', 'Zoe', 'Amara', 'Clara'];
const LINES_PER_PERSON = 3;

const TOPICS: Record<Topic, readonly string[]> = {
  beach: [
    'Halo! Best seat on the coast, right here.',
    'I came for a weekend. That was three months ago.',
    'Wait for sunset. The whole sky turns to mango.',
    'The sand is warm, the water is warmer.',
    'I counted four dolphins this morning.',
    'No plans today. That is the plan.',
    'Sit down for a while. Nobody is in a hurry here.',
  ],
  dining: [
    'Try the grilled fish. Extra sambal if you are brave.',
    'The coconut comes straight from that palm.',
    'We were going to surf, but then the food arrived.',
    'Every table here has a view. I checked.',
    'Nasi campur, sea breeze, no phone. Perfect.',
    'They let you bring your board in. I love this place.',
  ],
  staff: [
    'Selamat datang! Take any free chair.',
    'Coconuts are cold. Come to the counter whenever you like.',
    'The kitchen is open until the lamps go out.',
    'You surf? Then the first drink is on the house.',
  ],
  vendor: [
    'Kelapa muda! Fresh, cold, opened in ten seconds.',
    'My grandfather planted half of these palms.',
    'Business is good when the swell is good.',
  ],
  boat: ['The jukung leaves when you are ready.', 'I know every reef out there by its sound.'],
  walking: [
    'Halo! Lovely evening for a walk.',
    'We walk from one end to the other every day.',
    'The gelato stand is just a little further.',
    'Is that your board? It suits you.',
    'I heard the waves get bigger when it storms.',
  ],
  jogging: ['Morning run, evening surf. Repeat.', 'Cannot stop, lovely to see you!', 'Two more laps, then coffee.'],
  game: ['Next point wins! We said that an hour ago.', 'The sand slows you down. That is my excuse.'],
  kite: ['The wind is steady up there. Look at it dance.', 'Every kite here has a name. This one is Garuda.'],
  shop: [
    'A longboard forgives. A shortboard teaches.',
    'Swap boards as often as you like. That is what they are for.',
    'Fresh wax makes all the difference.',
  ],
};

export function createVoice(topic: Topic, body: BodyId, random: () => number): Voice {
  const names = isWoman(body) ? WOMEN : MEN;
  const lines = TOPICS[topic];
  const first = Math.floor(random() * lines.length);
  const count = Math.min(LINES_PER_PERSON, lines.length);
  return {
    name: names[Math.floor(random() * names.length)],
    lines: Array.from({ length: count }, (_, index) => lines[(first + index) % lines.length]),
  };
}
