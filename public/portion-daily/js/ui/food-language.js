// Copyright (c) 2026 Daniel Bates / Bates LLC. All rights reserved.
// Portion Daily — the "Food names in" setting, shown in setup (food step) and
// in More → How you track → Food search. See data/language.js.
import { h, field } from './dom.js';
import { FOOD_LANGUAGES, deviceLanguage } from '../data/language.js';

/** "Food names in": packaged-food results keep to this language (data/language.js). '' = this device's language. */
export function foodLanguageField(value, onChange) {
  const device = FOOD_LANGUAGES.find((l) => l.value === deviceLanguage()) || FOOD_LANGUAGES[0];
  return field({ label: 'Food names in', hint: 'Packaged-food search shows only products named in this language. Your own foods always show, and the built-in list of common foods is in English.' },
    h('select', { class: 'select', 'aria-label': 'Food names in', onChange: (e) => onChange(e.target.value) },
      [h('option', { value: '', selected: !value }, `This device's language (${device.label.replace(/\s*\(.*\)$/, '')})`),
        ...FOOD_LANGUAGES.map((l) => h('option', { value: l.value, selected: value === l.value }, l.label))]));
}

