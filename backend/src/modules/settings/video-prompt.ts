/**
 * The Flow video prompt follows the language the post is translated into: Italian → Italian people,
 * a setting in Italy, the Italian flag and Italian dialogue.
 *
 * The prompt (Settings → Video prompt) may hold these placeholders, filled in for each video:
 *   {country} {adjective} {language} {native_language} {capital} {cities}
 *   {COUNTRY} {ADJECTIVE} {LANGUAGE}            (the same, in capitals, for headings)
 *   {settings}          bullet list of typical places in the country
 *   {flag_design}       bullet list describing the correct national flag
 *   {flag_short}        the flag in a few words
 *   {flag_lookalike}    the flag it is most often confused with
 *   {flag_mistakes}     wrong versions of the flag to avoid
 *   {not_country}       countries the setting must not look like
 *   {other_languages}   languages that must not be spoken
 *   {daylight}          the light of the country
 * A prompt without placeholders is used as it is.
 */

interface Country {
  country: string;
  adjective: string;
  language: string;
  native: string;
  capital: string;
  cities: string[];
  /** Typical landscape, for the last setting */
  landscape: string;
  daylight: string;
  flag: string[];
  flagShort: string;
  lookalike: string;
  mistakes: string;
  notCountry: string;
  otherLanguages: string;
  /** Own list of places (else a general one is made from the fields above) */
  settings?: string[];
}

const C: Record<string, Country> = {
  fi: {
    country: 'Finland', adjective: 'Finnish', language: 'Finnish', native: 'Suomi', capital: 'Helsinki', cities: ['Tampere', 'Turku', 'Oulu'],
    landscape: 'birch trees, pine forests, and authentic Finnish vegetation', daylight: 'Natural Finnish and Nordic daylight',
    flag: ['A clean white background.', 'A distinctive blue Nordic cross.', 'Correct, recognizable proportions and placement of the cross.', 'Accurate Finnish national flag colors and design.'],
    flagShort: 'a white background and a blue Nordic cross', lookalike: 'the Swedish flag', mistakes: 'a blue background with a yellow cross, a distorted cross',
    notCountry: 'American, Swedish', otherLanguages: 'English, Swedish',
    settings: [
      'A Finnish residential neighborhood with traditional wooden houses.',
      'A modern apartment in Helsinki.',
      'A traditional red or yellow wooden house in the Finnish countryside.',
      'A realistic residential street in Tampere, Turku, Oulu, or another Finnish city.',
      'A Finnish garden, courtyard, public building, or neighborhood park.',
      'A lakeside cottage surrounded by Finnish forests.',
      'A contemporary Finnish home with Scandinavian interior design.',
      'A natural Nordic landscape with birch trees, pine forests, and authentic Finnish vegetation.',
    ],
  },
  sv: {
    country: 'Sweden', adjective: 'Swedish', language: 'Swedish', native: 'Svenska', capital: 'Stockholm', cities: ['Gothenburg', 'Malmö', 'Uppsala'],
    landscape: 'pine and spruce forests, lakes, and red wooden cottages', daylight: 'Natural Swedish and Nordic daylight',
    flag: ['A blue background.', 'A yellow (golden) Nordic cross.', 'The vertical bar of the cross set toward the hoist side.', 'Accurate Swedish national flag colors and proportions.'],
    flagShort: 'a blue background and a yellow Nordic cross', lookalike: 'the Finnish or Norwegian flag', mistakes: 'a white background with a blue cross, a centered cross',
    notCountry: 'American, Finnish, Norwegian', otherLanguages: 'English, Finnish, Norwegian',
  },
  no: {
    country: 'Norway', adjective: 'Norwegian', language: 'Norwegian', native: 'Norsk', capital: 'Oslo', cities: ['Bergen', 'Trondheim', 'Stavanger'],
    landscape: 'fjords, mountains, and pine forests', daylight: 'Natural Norwegian and Nordic daylight',
    flag: ['A red background.', 'A blue Nordic cross outlined in white.', 'The vertical bar of the cross set toward the hoist side.', 'Accurate Norwegian national flag colors and proportions.'],
    flagShort: 'a red background and a white-bordered blue Nordic cross', lookalike: 'the Danish or Icelandic flag', mistakes: 'a plain white cross on red, a red cross on blue',
    notCountry: 'American, Swedish, Danish', otherLanguages: 'English, Swedish, Danish',
  },
  da: {
    country: 'Denmark', adjective: 'Danish', language: 'Danish', native: 'Dansk', capital: 'Copenhagen', cities: ['Aarhus', 'Odense', 'Aalborg'],
    landscape: 'green farmland, beech forests, and the sea coast', daylight: 'Natural Danish and Nordic daylight',
    flag: ['A red background.', 'A white Nordic cross.', 'The vertical bar of the cross set toward the hoist side.', 'Accurate Danish national flag colors and proportions.'],
    flagShort: 'a red background and a white Nordic cross', lookalike: 'the Swiss or Norwegian flag', mistakes: 'a centered square cross, a blue cross inside the white one',
    notCountry: 'American, Swedish, German', otherLanguages: 'English, Swedish, German',
  },
  de: {
    country: 'Germany', adjective: 'German', language: 'German', native: 'Deutsch', capital: 'Berlin', cities: ['Munich', 'Hamburg', 'Cologne'],
    landscape: 'rolling hills, forests, and half-timbered villages', daylight: 'Natural Central European daylight',
    flag: ['Three equal horizontal stripes.', 'Black on top, red in the middle, gold at the bottom.', 'No emblem in the center.', 'Accurate German national flag colors and order.'],
    flagShort: 'three horizontal stripes of black, red and gold', lookalike: 'the Belgian flag', mistakes: 'vertical stripes, a wrong stripe order',
    notCountry: 'American, Austrian, Dutch', otherLanguages: 'English, Dutch',
  },
  nl: {
    country: 'the Netherlands', adjective: 'Dutch', language: 'Dutch', native: 'Nederlands', capital: 'Amsterdam', cities: ['Rotterdam', 'Utrecht', 'The Hague'],
    landscape: 'flat green polders, canals, windmills, and tulip fields', daylight: 'Natural Dutch daylight',
    flag: ['Three equal horizontal stripes.', 'Red on top, white in the middle, blue at the bottom.', 'No emblem.', 'Accurate Dutch national flag colors and order.'],
    flagShort: 'three horizontal stripes of red, white and blue', lookalike: 'the French or Luxembourg flag', mistakes: 'vertical stripes, a light-blue bottom stripe',
    notCountry: 'American, Belgian, German', otherLanguages: 'English, German',
  },
  fr: {
    country: 'France', adjective: 'French', language: 'French', native: 'Français', capital: 'Paris', cities: ['Lyon', 'Marseille', 'Bordeaux'],
    landscape: 'vineyards, lavender fields, and stone villages', daylight: 'Natural French daylight',
    flag: ['Three equal vertical stripes.', 'Blue at the hoist side, white in the middle, red at the fly side.', 'No emblem.', 'Accurate French national flag colors and order.'],
    flagShort: 'three vertical stripes of blue, white and red', lookalike: 'the Dutch or Italian flag', mistakes: 'horizontal stripes, a wrong stripe order',
    notCountry: 'American, Italian, Belgian', otherLanguages: 'English, Italian',
  },
  es: {
    country: 'Spain', adjective: 'Spanish', language: 'Spanish', native: 'Español', capital: 'Madrid', cities: ['Barcelona', 'Seville', 'Valencia'],
    landscape: 'olive groves, sunny hills, and whitewashed villages', daylight: 'Warm, natural Spanish sunlight',
    flag: ['Three horizontal stripes: red, yellow, red.', 'The yellow middle stripe twice as tall as each red stripe.', 'The Spanish coat of arms on the yellow stripe, toward the hoist side.', 'Accurate Spanish national flag colors and proportions.'],
    flagShort: 'red, yellow and red horizontal stripes with the coat of arms', lookalike: 'the Catalan flag', mistakes: 'many thin red and yellow stripes, equal stripes',
    notCountry: 'American, Mexican, Italian', otherLanguages: 'English, Catalan, Portuguese',
  },
  it: {
    country: 'Italy', adjective: 'Italian', language: 'Italian', native: 'Italiano', capital: 'Rome', cities: ['Milan', 'Naples', 'Florence'],
    landscape: 'Tuscan hills, cypress trees, olive groves, and old stone villages', daylight: 'Warm, natural Italian sunlight',
    flag: ['Three equal vertical stripes.', 'Green at the hoist side, white in the middle, red at the fly side.', 'No emblem in the center.', 'Accurate Italian national flag colors and order.'],
    flagShort: 'three vertical stripes of green, white and red', lookalike: 'the Mexican or Irish flag', mistakes: 'horizontal stripes, an orange stripe, an eagle in the center',
    notCountry: 'American, Spanish, French', otherLanguages: 'English, Spanish',
  },
  pt: {
    country: 'Portugal', adjective: 'Portuguese', language: 'Portuguese', native: 'Português', capital: 'Lisbon', cities: ['Porto', 'Coimbra', 'Faro'],
    landscape: 'Atlantic coast, vineyards, and tiled old towns', daylight: 'Warm, natural Portuguese sunlight',
    flag: ['A vertical green band at the hoist side (two fifths) and a red band (three fifths).', 'The national coat of arms with the armillary sphere on the boundary between the two colors.', 'Accurate Portuguese national flag colors and proportions.'],
    flagShort: 'green and red vertical bands with the coat of arms', lookalike: 'the Brazilian flag', mistakes: 'equal halves, a missing coat of arms',
    notCountry: 'American, Brazilian, Spanish', otherLanguages: 'English, Spanish, Brazilian Portuguese',
  },
  pl: {
    country: 'Poland', adjective: 'Polish', language: 'Polish', native: 'Polski', capital: 'Warsaw', cities: ['Kraków', 'Gdańsk', 'Wrocław'],
    landscape: 'birch and pine forests, fields, and old town squares', daylight: 'Natural Central European daylight',
    flag: ['Two equal horizontal stripes.', 'White on top, red at the bottom.', 'Accurate Polish national flag colors and order.'],
    flagShort: 'a white stripe over a red stripe', lookalike: 'the Indonesian or Monaco flag', mistakes: 'red on top of white',
    notCountry: 'American, German, Russian', otherLanguages: 'English, German, Russian',
  },
  ru: {
    country: 'Russia', adjective: 'Russian', language: 'Russian', native: 'Русский', capital: 'Moscow', cities: ['Saint Petersburg', 'Kazan', 'Novosibirsk'],
    landscape: 'birch forests, wide rivers, and wooden villages', daylight: 'Natural Russian daylight',
    flag: ['Three equal horizontal stripes.', 'White on top, blue in the middle, red at the bottom.', 'Accurate Russian national flag colors and order.'],
    flagShort: 'white, blue and red horizontal stripes', lookalike: 'the Dutch or Slovak flag', mistakes: 'a wrong stripe order, an emblem',
    notCountry: 'American, Ukrainian, Polish', otherLanguages: 'English, Ukrainian',
  },
  uk: {
    country: 'Ukraine', adjective: 'Ukrainian', language: 'Ukrainian', native: 'Українська', capital: 'Kyiv', cities: ['Lviv', 'Odesa', 'Kharkiv'],
    landscape: 'golden wheat fields, sunflowers, and villages', daylight: 'Natural Ukrainian daylight',
    flag: ['Two equal horizontal stripes.', 'Blue on top, yellow at the bottom.', 'Accurate Ukrainian national flag colors and order.'],
    flagShort: 'a blue stripe over a yellow stripe', lookalike: 'the Swedish flag', mistakes: 'yellow on top of blue, a cross',
    notCountry: 'American, Russian, Polish', otherLanguages: 'English, Russian',
  },
  et: {
    country: 'Estonia', adjective: 'Estonian', language: 'Estonian', native: 'Eesti', capital: 'Tallinn', cities: ['Tartu', 'Pärnu', 'Narva'],
    landscape: 'pine forests, bogs, and the Baltic coast', daylight: 'Natural Estonian and Baltic daylight',
    flag: ['Three equal horizontal stripes.', 'Blue on top, black in the middle, white at the bottom.', 'Accurate Estonian national flag colors and order.'],
    flagShort: 'blue, black and white horizontal stripes', lookalike: 'the Finnish flag', mistakes: 'a wrong stripe order, a cross',
    notCountry: 'American, Finnish, Russian', otherLanguages: 'English, Finnish, Russian',
  },
  tr: {
    country: 'Turkey', adjective: 'Turkish', language: 'Turkish', native: 'Türkçe', capital: 'Ankara', cities: ['Istanbul', 'Izmir', 'Antalya'],
    landscape: 'Mediterranean coast, hills, and old towns with mosques', daylight: 'Warm, natural Turkish sunlight',
    flag: ['A red background.', 'A white crescent and a white five-pointed star, toward the hoist side.', 'Accurate Turkish national flag colors and proportions.'],
    flagShort: 'a red background with a white crescent and star', lookalike: 'the Tunisian flag', mistakes: 'a crescent inside a white circle, a green background',
    notCountry: 'American, Greek, Arab', otherLanguages: 'English, Arabic',
  },
  ar: {
    country: 'Saudi Arabia', adjective: 'Saudi', language: 'Arabic', native: 'العربية', capital: 'Riyadh', cities: ['Jeddah', 'Mecca', 'Dammam'],
    landscape: 'desert dunes, palm trees, and modern city skylines', daylight: 'Bright, natural Arabian sunlight',
    flag: ['A green background.', 'The white Arabic inscription of the Shahada.', 'A white sword beneath the inscription.', 'Accurate Saudi national flag colors and design.'],
    flagShort: 'a green background with the white Shahada and a sword', lookalike: 'the flag of another Arab country', mistakes: 'a missing inscription, a red or black stripe',
    notCountry: 'American, Egyptian, Emirati', otherLanguages: 'English',
  },
  hi: {
    country: 'India', adjective: 'Indian', language: 'Hindi', native: 'हिन्दी', capital: 'New Delhi', cities: ['Mumbai', 'Jaipur', 'Bengaluru'],
    landscape: 'colorful towns, palm trees, and green countryside', daylight: 'Warm, natural Indian sunlight',
    flag: ['Three equal horizontal stripes: saffron on top, white in the middle, green at the bottom.', 'A navy-blue Ashoka Chakra wheel with 24 spokes in the center.', 'Accurate Indian national flag colors and design.'],
    flagShort: 'saffron, white and green stripes with the blue Ashoka Chakra', lookalike: 'the Niger or Irish flag', mistakes: 'a missing wheel, an orange circle instead of the wheel',
    notCountry: 'American, Pakistani, Bangladeshi', otherLanguages: 'English',
  },
  id: {
    country: 'Indonesia', adjective: 'Indonesian', language: 'Indonesian', native: 'Bahasa Indonesia', capital: 'Jakarta', cities: ['Surabaya', 'Bandung', 'Yogyakarta'],
    landscape: 'rice terraces, palm trees, and volcanoes', daylight: 'Warm, natural tropical sunlight',
    flag: ['Two equal horizontal stripes.', 'Red on top, white at the bottom.', 'Accurate Indonesian national flag colors and order.'],
    flagShort: 'a red stripe over a white stripe', lookalike: 'the Polish flag', mistakes: 'white on top of red',
    notCountry: 'American, Malaysian, Thai', otherLanguages: 'English, Malay',
  },
  tl: {
    country: 'the Philippines', adjective: 'Filipino', language: 'Filipino', native: 'Tagalog', capital: 'Manila', cities: ['Cebu', 'Davao', 'Quezon City'],
    landscape: 'tropical beaches, palm trees, and rice fields', daylight: 'Warm, natural tropical sunlight',
    flag: ['A blue stripe on top and a red stripe at the bottom.', 'A white triangle at the hoist side.', 'A golden sun with eight rays in the triangle and a golden star in each of its corners.', 'Accurate Philippine national flag colors and design.'],
    flagShort: 'blue and red stripes with a white triangle, a golden sun and three stars', lookalike: 'the Czech flag', mistakes: 'a missing sun, red on top of blue',
    notCountry: 'American, Indonesian, Thai', otherLanguages: 'English, Spanish',
  },
  th: {
    country: 'Thailand', adjective: 'Thai', language: 'Thai', native: 'ไทย', capital: 'Bangkok', cities: ['Chiang Mai', 'Phuket', 'Pattaya'],
    landscape: 'temples, palm trees, and green rice fields', daylight: 'Warm, natural tropical sunlight',
    flag: ['Five horizontal stripes: red, white, blue, white, red.', 'The blue middle stripe twice as tall as the others.', 'Accurate Thai national flag colors and proportions.'],
    flagShort: 'red, white, blue, white and red horizontal stripes', lookalike: 'the Costa Rican flag', mistakes: 'equal stripes, a wrong color order',
    notCountry: 'American, Vietnamese, Chinese', otherLanguages: 'English',
  },
  ja: {
    country: 'Japan', adjective: 'Japanese', language: 'Japanese', native: '日本語', capital: 'Tokyo', cities: ['Osaka', 'Kyoto', 'Fukuoka'],
    landscape: 'cherry trees, mountains, and traditional wooden houses', daylight: 'Natural Japanese daylight',
    flag: ['A white background.', 'A single red circle (the sun disc) in the center.', 'No rays.', 'Accurate Japanese national flag colors and proportions.'],
    flagShort: 'a white background with a red circle in the center', lookalike: 'the Rising Sun flag or the Bangladeshi flag', mistakes: 'red rays, a green background',
    notCountry: 'American, Chinese, Korean', otherLanguages: 'English, Chinese, Korean',
  },
  ko: {
    country: 'South Korea', adjective: 'South Korean', language: 'Korean', native: '한국어', capital: 'Seoul', cities: ['Busan', 'Incheon', 'Daegu'],
    landscape: 'mountains, modern cities, and traditional hanok houses', daylight: 'Natural Korean daylight',
    flag: ['A white background.', 'A red and blue taegeuk circle in the center.', 'Four black trigrams, one near each corner.', 'Accurate South Korean national flag colors and design.'],
    flagShort: 'a white background with the red and blue taegeuk and four black trigrams', lookalike: 'the North Korean flag', mistakes: 'a red star, a missing trigram',
    notCountry: 'American, Japanese, Chinese', otherLanguages: 'English, Japanese, Chinese',
  },
  zh: {
    country: 'China', adjective: 'Chinese', language: 'Mandarin Chinese', native: '普通话', capital: 'Beijing', cities: ['Shanghai', 'Guangzhou', 'Chengdu'],
    landscape: 'mountains, rivers, and traditional towns', daylight: 'Natural Chinese daylight',
    flag: ['A red background.', 'One large yellow five-pointed star at the upper hoist corner.', 'Four smaller yellow stars in an arc beside it.', 'Accurate Chinese national flag colors and design.'],
    flagShort: 'a red background with one large and four small yellow stars', lookalike: 'the Vietnamese flag', mistakes: 'a single centered star',
    notCountry: 'American, Japanese, Korean', otherLanguages: 'English, Cantonese',
  },
  vi: {
    country: 'Vietnam', adjective: 'Vietnamese', language: 'Vietnamese', native: 'Tiếng Việt', capital: 'Hanoi', cities: ['Ho Chi Minh City', 'Da Nang', 'Hue'],
    landscape: 'rice fields, palm trees, and old streets', daylight: 'Warm, natural tropical sunlight',
    flag: ['A red background.', 'A single large yellow five-pointed star in the center.', 'Accurate Vietnamese national flag colors and design.'],
    flagShort: 'a red background with a yellow star in the center', lookalike: 'the Chinese flag', mistakes: 'several stars, a star in the corner',
    notCountry: 'American, Chinese, Thai', otherLanguages: 'English, Chinese',
  },
  en: {
    country: 'the United States', adjective: 'American', language: 'American English', native: 'English', capital: 'Washington, D.C.', cities: ['New York', 'Chicago', 'Los Angeles'],
    landscape: 'wide open countryside, suburbs, and small towns', daylight: 'Natural American daylight',
    flag: ['Thirteen horizontal stripes, alternating red and white.', 'A blue rectangle in the upper hoist corner with fifty white stars.', 'Accurate United States national flag colors and design.'],
    flagShort: 'red and white stripes with fifty white stars on blue', lookalike: 'the Liberian or Malaysian flag', mistakes: 'a wrong number of stripes, one big star',
    notCountry: 'British, Canadian', otherLanguages: 'British English with a strong accent, Spanish',
  },
};
C.nb = C.no;

export function countryData(language: string): Country {
  return C[language.split('-')[0].toLowerCase()] ?? C.fi;
}

const bullets = (lines: string[]) => lines.map((l) => `- ${l}`).join('\n');

function settingsOf(c: Country) {
  return (
    c.settings ?? [
      `A ${c.adjective} residential neighborhood with typical local houses.`,
      `A modern apartment in ${c.capital}.`,
      `A traditional house in the ${c.adjective} countryside.`,
      `A realistic residential street in ${c.cities.join(', ')}, or another ${c.adjective} city.`,
      `A ${c.adjective} garden, courtyard, public building, or neighborhood park.`,
      `A contemporary ${c.adjective} home with local interior design.`,
      `A natural ${c.adjective} landscape with ${c.landscape}.`,
    ]
  );
}

/** The prompt for a post translated into `language`: its placeholders filled in. */
export function videoPromptFor(template: string, language: string): string {
  if (!/\{[a-zA-Z_]+\}/.test(template)) return template;
  const c = countryData(language);
  const values: Record<string, string> = {
    country: c.country,
    adjective: c.adjective,
    language: c.language,
    native_language: c.native,
    capital: c.capital,
    cities: c.cities.join(', '),
    settings: bullets(settingsOf(c)),
    flag_design: bullets(c.flag),
    flag_short: c.flagShort,
    flag_lookalike: c.lookalike,
    flag_mistakes: c.mistakes,
    not_country: c.notCountry,
    other_languages: c.otherLanguages,
    daylight: c.daylight,
  };
  return template.replace(/\{([a-zA-Z_]+)\}/g, (all, key: string) => {
    const v = values[key.toLowerCase()];
    if (v === undefined) return all;
    // {COUNTRY} → ITALY (headings); "the Netherlands" keeps its article in normal text
    if (key === key.toUpperCase() && key !== key.toLowerCase()) return v.replace(/^the /, '').toUpperCase();
    return v;
  });
}

/** The master Flow prompt, for any country (default video prompt). */
export const VIDEO_PROMPT_ANY_COUNTRY = `# FLOW MASTER PROMPT — {ADJECTIVE} CINEMATIC VIDEO GENERATION

Create a photorealistic cinematic live-action video inspired by the uploaded reference image.

## 1. REFERENCE IMAGE INTERPRETATION

Use the uploaded image as the primary inspiration for the main characters, their relationships, the central action, the emotional atmosphere, and the overall storyline.

The generated video does not need to reproduce the original image exactly. You may naturally modify the background, location, camera angle, composition, environmental details, and secondary objects to create a more coherent and realistic cinematic scene.

Preserve the main idea, important actions, emotional tension, and narrative meaning of the reference image while adapting the entire scene authentically to {country}.

Do not merely animate the original photograph. Recreate the main action as a believable cinematic live-action scene.

## 2. MANDATORY {ADJECTIVE} CHARACTERS

All human characters appearing in the video must be portrayed as believable {adjective} people living in {country}.

Use natural {adjective} character styling, realistic human appearances, authentic facial expressions, and culturally appropriate everyday behavior.

Maintain consistent character identities, facial features, hairstyles, clothing, ages, and body proportions throughout the entire video.

Characters must behave naturally according to the emotional context of the scene. Their gestures, reactions, eye contact, and body language should feel spontaneous and believable.

Do not randomly introduce unrelated characters or change the identity of established characters between shots.

## 3. MANDATORY {ADJECTIVE} SETTING

The entire video must take place in {country}.

You are encouraged to adapt the original background and location to create an authentic {adjective} environment that supports the main storyline.

Choose a suitable {adjective} setting based on the scene, such as:

{settings}

Use realistic {adjective} architecture, local surroundings, environmental details, and natural lighting typical of {country}.

The location must look convincingly {adjective} rather than {not_country}, or belonging to another country.

Use culturally appropriate environmental details, including realistic {adjective} homes, windows, doors, furniture, gardens, streets, and everyday objects.

Do not feel restricted by the original image's background. Choose the {adjective} location that best supports the action and emotional atmosphere.

## 4. MANDATORY {ADJECTIVE} NATIONAL FLAG

**A clearly visible {adjective} national flag MUST appear in every generated video. This requirement is mandatory and must never be omitted.**

The flag must have the authentic {adjective} national flag design:

{flag_design}

Place at least one complete {adjective} national flag in a clearly visible position within the camera frame.

Preferred placement: a flagpole outside a {adjective} house, in a residential courtyard, beside a building entrance, or in another natural {adjective} setting.

If the scene takes place indoors, show the {adjective} flag clearly through a visible window or place it on a flagpole outside the building where it remains recognizable in the composition.

The flag must be unobstructed, correctly designed, and visible for several seconds. Whenever possible, maintain its visibility during the main action without distracting from the characters.

Use realistic flag fabric, natural folds, accurate colors, and gentle movement caused by a light breeze when appropriate.

Do not omit the flag. Do not replace it with {flag_lookalike} or any other national flag. Do not generate an incorrect {adjective} flag, {flag_mistakes}, or an incomplete flag.

If necessary, adjust the background, camera framing, window placement, or character positioning to ensure that the {adjective} national flag is clearly visible.

**The {adjective} flag is a mandatory visual element, not an optional background decoration.**

## 5. MANDATORY {LANGUAGE} LANGUAGE

**All spoken dialogue must be in natural, fluent {language} ({native_language}).**

Use believable native {language} pronunciation, authentic {language} intonation, emotionally appropriate delivery, realistic conversational timing, and accurate lip synchronization.

All characters must speak {language} naturally, as people would in everyday life in {country}.

Preserve the meaning and emotional intent of any dialogue implied by or provided alongside the reference image. Adapt the wording naturally into idiomatic {language} rather than translating mechanically word for word.

Use appropriate {language} expressions, sentence structures, conversational rhythms, and culturally natural ways of speaking.

Depending on the scene, dialogue may convey anger, sadness, disbelief, tension, relief, affection, or other emotions through realistic {language} speech.

No dialogue in other languages ({other_languages}). No random language switching. No unnecessary narration.

Do not add subtitles, captions, translations, or on-screen text unless explicitly requested.

If a character is visibly speaking, ensure that the spoken {language} dialogue matches the character's mouth movements and emotional expression.

If the reference image does not provide explicit dialogue, create only short, natural {language} lines when they improve the scene. Otherwise, allow realistic ambient sound and natural silence.

## 6. NATURAL CINEMATIC ACTION

Transform the reference image into a believable live-action cinematic scene set in {country}.

Characters should blink naturally, breathe, move their heads, shift their gaze, change facial expressions, use realistic gestures, and interact naturally with their surroundings.

Actions must follow a logical sequence with believable physical and emotional reactions.

Maintain continuity between movements, shots, and character interactions.

Use subtle cinematic camera movements, including smooth tracking shots, gentle push-ins, controlled pans, and natural framing changes when appropriate.

Use realistic depth of field, natural camera motion, and carefully composed shots to emphasize the main characters and central action.

Avoid frozen characters, robotic movement, exaggerated acting, sudden camera changes, unrealistic physical interactions, and unnatural facial animation.

The scene should feel like a professionally filmed live-action drama rather than an animated photograph.

## 7. VISUAL QUALITY AND CINEMATOGRAPHY

Photorealistic live-action cinematography.

Realistic skin texture, natural facial details, individual hair strands, authentic clothing materials, and physically believable environmental textures.

{daylight}, realistic shadows, balanced exposure, and cinematic color grading.

Use authentic weather and seasonal conditions typical of {country} when appropriate.

Ensure that lighting, shadows, reflections, and environmental conditions remain consistent throughout the scene.

Maintain consistent character appearances, realistic movement, coherent spatial relationships, and believable environmental details.

Use a cinematic composition with clear visual storytelling and emotionally engaging performances.

No cartoon appearance. No artificial-looking skin. No video-game graphics. No exaggerated visual effects. No unrealistic architectural details.

Avoid oversaturated colors, excessive sharpening, artificial facial smoothing, and unnatural lighting.

## 8. SCENE DESCRIPTION AND CREATIVE ADAPTATION

Use the uploaded reference image to determine the main characters, central action, relationships, emotional tone, and essential story elements.

Recreate the scene in a suitable {adjective} location, modifying the background, environment, secondary objects, and camera composition as necessary.

Keep the main storyline recognizable while allowing natural creative adaptation to {adjective} surroundings.

All characters must remain visually consistent throughout the video.

All locations, architectural details, and environmental elements must remain consistent with {country}.

All spoken dialogue must remain in {language}.

The {adjective} national flag must be clearly recognizable and visible for several seconds.

Integrate the flag naturally into the environment without allowing it to distract from the main characters or the emotional core of the scene.

Prioritize coherent storytelling, natural performances, realistic physical movement, and cinematic visual continuity.

## 9. FINAL REQUIREMENTS — NON-NEGOTIABLE

The generated video must satisfy all four mandatory conditions:

1. **{ADJECTIVE} PEOPLE:** Every human character must be portrayed as a believable {adjective} person.

2. **{COUNTRY} SETTING:** The entire scene must take place in an authentic, recognizable {adjective} environment.

3. **{ADJECTIVE} NATIONAL FLAG:** At least one complete, correctly designed {adjective} national flag, featuring {flag_short}, must be clearly visible for several seconds.

4. **{LANGUAGE} LANGUAGE:** All spoken dialogue must be natural {language}, with believable native pronunciation, appropriate emotional delivery, and accurate lip synchronization.

These requirements take priority over exact background matching to the uploaded image.

Create a smooth, realistic, emotionally engaging, photorealistic cinematic live-action video inspired by the reference image.

Adapt the original action to {country} while preserving the essential storyline, character relationships, emotional tension, and dramatic impact.

Do not merely animate the original photograph. Recreate its main action as a believable cinematic scene in {country}.

**FINAL PRIORITY: {ADJECTIVE} CHARACTERS + AUTHENTIC {ADJECTIVE} SETTING + CLEARLY VISIBLE {ADJECTIVE} NATIONAL FLAG + NATURAL {LANGUAGE} DIALOGUE.**`;
