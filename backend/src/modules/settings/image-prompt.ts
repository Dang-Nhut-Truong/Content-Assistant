/**
 * The prompt Google Flow (Image mode) gets with each collected image when a run remakes the images.
 * It is not shown in the app: the people, setting and flag follow the language the run translates to
 * (Finnish → Finland, Swedish → Sweden…).
 */

/** The country of each target language, as the prompt (Vietnamese) names it. */
const COUNTRY: Record<string, string> = {
  fi: 'Phần Lan',
  sv: 'Thụy Điển',
  no: 'Na Uy',
  nb: 'Na Uy',
  da: 'Đan Mạch',
  de: 'Đức',
  nl: 'Hà Lan',
  fr: 'Pháp',
  es: 'Tây Ban Nha',
  it: 'Ý',
  pt: 'Bồ Đào Nha',
  pl: 'Ba Lan',
  ru: 'Nga',
  uk: 'Ukraina',
  et: 'Estonia',
  tr: 'Thổ Nhĩ Kỳ',
  ar: 'Ả Rập Xê Út',
  hi: 'Ấn Độ',
  id: 'Indonesia',
  tl: 'Philippines',
  th: 'Thái Lan',
  ja: 'Nhật Bản',
  ko: 'Hàn Quốc',
  zh: 'Trung Quốc',
  vi: 'Việt Nam',
  en: 'Mỹ',
};

export const countryOf = (language: string) => COUNTRY[language.split('-')[0].toLowerCase()] ?? COUNTRY.fi;

export function imagePromptFor(language: string): string {
  const country = countryOf(language);
  return (
    'Dựa vào bức ảnh trên, hãy tạo giúp tôi một bức ảnh giống như vậy nhưng thay đổi màu tóc, trang phục, gương mặt của nhân vật. ' +
    'Không thay đổi giới tính nhân vật. Phải mô tả chi tiết hành động, bối cảnh, cánh cửa, túi xách,... biểu cảm nhân vật ' +
    '( khóc, buồn, vui, giận, hối hận,...), góc máy quay nhân vật phải thật giống ảnh gốc,... nó phải thật chi tiết diễn ra đúng như trong ảnh gốc. ' +
    'Làm sắc nét ảnh và kịch tích hơn, nếu có logo AI bên góc hãy loại bỏ logo đó. ' +
    `Thay đổi cho Nhân vật là Người ${country}, bối cảnh tại ${country}, đổi cờ sang nước ${country}.`
  );
}
