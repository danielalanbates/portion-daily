// Copyright (c) 2026 Daniel Bates / Bates LLC. All rights reserved.
// Portion Daily — every number the coaching engine uses, in one place, each
// with the docs/portion-daily/SCIENCE.md rule it comes from. Change a value
// here only together with that document (its "Defaults table" must agree; a
// unit test compares the two).

export const ENERGY = {
  RMR_ERROR: 0.10,              // A3  formula RMR is ±10 %
  TDEE_ERROR: 0.15,             // A3  starting TDEE is ±15 %
  PAL: {                        // A4  physical activity level by habitual activity
    sedentary: 1.40,            //     < 5,000 steps/day, desk job
    light: 1.55,                //     5,000–7,499
    moderate: 1.70,             //     7,500–9,999
    very: 1.85,                 //     ≥ 10,000, or a standing/walking job
    athlete: 2.00,              //     ≥ 12,500, heavy manual work or daily hard training
  },
  PAL_MAX: 2.40,                // A4
  CUNNINGHAM_TRAINING_DAYS: 4,  // A2  FFM equation becomes the default at about ≥ 4 h/week of training
  RHO_LOSS: 7700,               // A5  kcal per kg of weight change, loss phases
  RHO_LEAN: 6500,               // A5  when measured fat mass < 15 kg
  RHO_GAIN: 5600,               // A5  muscle-gain phases
  LEAN_FAT_MASS_KG: 15,         // A5
  OBS_WINDOW_DAYS: 21,          // A6  trailing window for the observed estimate (allowed 14–28)
  OBS_WINDOW_MIN: 14,           // A6
  OBS_WINDOW_MAX: 28,           // A6
  OBS_MIN_LOGGED_SHARE: 0.80,   // A6  at least 80 % of window days are "logged days"
  OBS_MIN_WEIGHINS_PER_WEEK: 4, // A6
  SETTLE_DAYS: 14,              // A5 A6 B6  ignore the first 14 days after a phase or diet-pattern change
  BLEND_HALF_DAYS: 14,          // A7  w = n / (n + 14)
  BLEND_LOOKBACK_DAYS: 56,      // A7  n counts valid days in the trailing 56
  OBS_SANITY_LOW: 0.70,         // A7  observed TDEE outside 0.70–1.35 × formula is not used
  OBS_SANITY_HIGH: 1.35,        // A7
  NOISE_KCAL: 100,              // A   differences under ~100 kcal/day between estimates are noise
  STEADY_STATE_KCAL_PER_KG: 22, // A8  a permanent 22 kcal/day change shifts eventual weight by ~1 kg
  FORECAST_MAX_WEEKS: 8,        // A8
  RECOMPUTE_KG: 2,              // A8  recompute the formula when trend weight moved ≥ 2 kg
  RECOMPUTE_DAYS: 28,           // A8  or every 4 weeks
};

export const TREND = {
  ALPHA: 0.10,                  // B1  smoothing constant for daily data (allowed 0.05–0.25)
  SEED_READINGS: 7,             // B1  seed with the mean of the first 7 readings
  RATE_WINDOW_DAYS: 14,         // B1  weekly rate = slope of the trend over the last 14 days
  RATE_WINDOW_CYCLE_DAYS: 28,   // B1 B5  users who menstruate: 21–28 days
  MIN_WEIGHINS_PER_WEEK: 4,     // B3  a week counts toward decisions with ≥ 4 weigh-ins
  LOW_CONFIDENCE_WEIGHINS: 3,   // B3  3 is the floor for a "low-confidence" label
  REBASELINE_GAP_DAYS: 30,      // B3  a gap of ≥ 30 days re-seeds the trend
  NOISE_PCT: 1.5,               // B4  a reading within ±1.5 % of trend is expected fluctuation
  WEEKLY_RHYTHM_PCT: 0.35,      // B4  typical weekday swing
};

export const SAFETY = {
  FLOOR_FEMALE_KCAL: 1200,      // D1 S5  never below this (women); fixed; never a goal
  FLOOR_MALE_KCAL: 1500,        // D1 S5  men, and when sex is not given
  ADVISORY_MALE_BELOW_KCAL: 1800, // D1  nutrient-adequacy advisory for men under 1,800 (and women at 1,200)
  BMI_FLOOR: 20,                // D2  no deficit below BMI 20, and no goal weight below it (v1.2)
  BMI_CLINICIAN_MESSAGE: 18.5,  // D2 D6  below this: a fixed "please see a clinician" message
  BMI_NO_TARGETS: 16,           // D2 S4  below this: no engine energy targets of any kind
  OLDER_AGE: 65,                // D2 D10 E5
  OLDER_BMI_FLOOR: 25,          // D2  age ≥ 65: no deficit under BMI 25, no override
  OLDEST_AGE: 75,               // D2  age ≥ 75: no deficit at any BMI
  MIN_AGE: 18,                  // D3 S2
  CAUTION_AGE_MAX: 24,          // S8  ages 18–24 are in the caution group
  CAUTION_BMI: 25,              // S8  BMI under 25 with a weight-loss goal
  BREASTFEEDING_EXTRA_KCAL: 400, // D4  330–400 kcal/day above maintenance; the upper figure, to stay on the safe side
  SCOFF_CUTOFF: 2,              // D5
  RAPID_LOSS_PCT: 1.5,          // D6 S6  > 1.5 % body weight per week for two weeks pauses the plan
  RATE_TRIGGER_AFTER_DAY: 14,   // D6 S6  the rate trigger waits for day 15 of a phase; the other monitors run from day 1
  EARLY_GUARD_PCT: 4,           // S6  days 1–14: mean of the last 3 weigh-ins more than 4 % under the phase-start weight
  LOW_INTAKE_DAYS: 4,           // D6  logged intake under the floor on ≥ 4 of 7 days
  VERY_LOW_INTAKE_KCAL: 800,    // S10 logged intake under 800 kcal …
  VERY_LOW_INTAKE_DAYS: 2,      // S10 … on ≥ 2 of 7 days
  BURN_OFF_DAYS: 3,             // D6  exercise logged "to burn off" food on ≥ 3 days in 7
  LOW_GOAL_ATTEMPTS: 2,         // S10 ≥ 2 attempts in 30 days to set a goal below the limit
  PAUSE_MIN_DAYS: 14,           // S10 a paused deficit restarts only after 14 days at maintenance
  REPEAT_PAUSE_DAYS: 90,        // S10 a second pause within 90 days → ED-safe mode
  GUARDED_FLOOR_FEMALE_KCAL: 1500, // S9a extra-care floor (women): 300 kcal above D1
  GUARDED_FLOOR_MALE_KCAL: 1800,   // S9a extra-care floor (men, and when sex is not given)
  GUARDED_RATE_PCT: 0.5,        // S9a extra care: planned loss at most 0.5 %/week
  KIDNEY_PROTEIN_PER_KG: 0.8,   // D9 S12
  KIDNEY_PROTEIN_MAX_PER_KG: 1.3, // D9 S12
  PROTEIN_MAX_FLAGGED: 1.6,     // S12 E9  with any D-flag or S3 flag
  PROTEIN_MAX_OLDER: 1.5,       // S12 E5  age ≥ 65
  BMI_CLINICIAN: 40,            // D10 a clinician reviews the plan first
  STATEMENT_DAYS: 180,          // D10 S4  the dated statement lapses after 180 days
  RESCREEN_DAYS: 180,           // S3  the whole screen is confirmed again every 180 days
  DEFICIT_CAP_FLAGGED_KCAL: 500, // S5 D10  age ≥ 65 and every plan unlocked by a statement
  HARD_TRAINING_HOURS: 5,       // D11 ≥ 5 h/week of training
  HARD_TRAINING_DEFICIT_SHARE: 0.20, // D11 S5  hard training with no measured body fat: deficit ≤ 20 % of TDEE …
  HARD_TRAINING_RATE_PCT: 0.5,  // D11  … and rate ≤ 0.5 %/week
  ENERGY_AVAILABILITY_KCAL_PER_KG_FFM: 30, // D11
  BF_FLOOR_MALE: 8,             // S4  no deficit at or under 8 % measured body fat (men)
  BF_FLOOR_FEMALE: 16,          // S4  16 % (women, and when sex is not given)
  MAX_PLANNED_RATE_PCT: 1.0,    // S6  planned loss never above 1.0 %/week
  INPUT_HEIGHT_CM: [120, 230],  // S2  targets are computed only inside these ranges
  INPUT_KG: [30, 400],          // S2
  INPUT_BMI: [12, 90],          // S2
  DEFICIT_WEEKS_PER_52: 32,     // S7  no more than 32 weeks of deficit in any rolling 52
  WATER_NOTE_ABOVE_ML: 3000,    // S17 a goal above 3.0 L shows a one-time "more is not better" note
  STEPS_CREDIT_MAX: 12500,      // S16 steps credited up to 12,500 a day
  STAKE_MAX_USD_PER_DAY: 3,     // S15 the user's own deposit is capped at the equivalent of US$3 a day
};

export const RATE = {
  // C1  fat-loss rate, % of body weight per week: [default, min, max]
  LOSS_BMI30: [0.75, 0.5, 1.0],
  LOSS_BMI25: [0.5, 0.25, 0.75],
  LOSS_BMI20: [0.5, 0.25, 0.5],
  LOSS_LEAN_TRAINED: [0.5, 0.25, 0.7],            // BMI under 20: no loss rate is offered (D2)
  LEAN_BF_MALE: 15,             // C1 E3  measured body fat at or under this is "lean" (men)
  LEAN_BF_FEMALE: 25,           // C1 E3  (women)
  NO_RT_CAP_PCT: 0.5,           // C4  without resistance training, cap at 0.5 unless BMI ≥ 30
  DEFICIT_CAP_SHARE: 0.25,      // C2  deficit ≤ 25 % of TDEE
  DEFICIT_CAP_SHARE_BMI30: 0.30, // C2  30 % when BMI ≥ 30
  DEFICIT_CAP_KCAL: 1000,       // C2
  FAT_MASS_CAP_KCAL_PER_KG: 69, // C2  when body fat is measured
  MAX_OBSERVED_LOSS_PCT: 1.0,   // C3  trend loss > 1.0 %/week for two weeks → raise calories
  RAPID_LOSS_KG_PER_WEEK: 1.5,  // C3  mandatory increase and a gallstone notice
  GAIN_NOVICE: [0.25, 0.25, 0.5], // C5  novice or intermediate
  GAIN_ADVANCED: [0.125, 0.125, 0.25], // C5  ≥ 5 years of consistent training
  ADVANCED_YEARS: 5,            // C5
  SURPLUS_SHARE: 0.10,          // C5  starting surplus = 10 % of TDEE (allowed 5–20 %)
  SURPLUS_SHARE_MIN: 0.05,
  SURPLUS_SHARE_MAX: 0.20,
  SURPLUS_CAP_KCAL: 480,        // C5  about 350–480 kcal/day at most
  RECOMP_DEFICIT_SHARE: 0.10,   // C6  maintenance to a 10–20 % deficit
  RECOMP_DEFICIT_CAP_KCAL: 500, // C6
  RECOMP_NOVICE_YEARS: 1,       // C6  new to resistance training (< 1 year)
  RECOMP_BMI: 27,               // C6
  RECOMP_BF_MALE: 25,           // C6
  RECOMP_BF_FEMALE: 35,         // C6
  FIRST_GOAL_PCT: [5, 10],      // C7  first goal offered at BMI ≥ 25: 5–10 % of starting weight
};

export const PROTEIN = {
  // g per kg of basis weight per day: [default, min, max]
  GENERAL: [1.2, 0.8, 1.6],     // E1  maintenance, 18–64, no resistance training
  DEFICIT: [1.6, 1.2, 2.2],     // E2  fat loss, general population
  DEFICIT_TRAINED: [2.0, 1.6, 2.4], // E3  fat loss, resistance-trained
  DEFICIT_LEAN_FFM: [2.5, 2.3, 3.1], // E3  per kg FAT-FREE mass, lean and measured
  TRAINED: [1.6, 1.6, 2.2],     // E4  muscle gain or maintenance with resistance training
  OLDER: [1.2, 1.0, 1.5],       // E5  age ≥ 65
  OLDER_ACTIVE: [1.3, 1.2, 1.5], // E5  age ≥ 65 and active, exercising or in a deficit
  GLP1: [1.4, 1.2, 1.6],        // E8
  GLP1_MIN_G: 80,               // E8  never below 80 g/day unless that exceeds 1.6 g/kg
  RECOMP: [2.0, 1.6, 2.2],      // C6
  BASIS_BMI: 25,                // E6  above BMI 25 only a quarter of the excess weight counts
  BASIS_EXCESS_SHARE: 0.25,     // E6
  MIN_PER_KG_FFM: 1.5,          // E6  when fat-free mass is measured
  CAP_PER_KG: 2.4,              // E9  hard cap with healthy kidneys
  CAP_PER_KG_FFM: 3.1,          // E9  under E3
  MEAL_DOSE_PER_KG: 0.4,        // E7  suggested per eating occasion (allowed 0.25–0.55)
  MEALS_MIN: 3,                 // E7
  MEALS_TRAINED: 4,             // E7
};

export const MACROS = {
  FAT_SHARE: 0.30,              // F1  default fat = 30 % of target energy (allowed 20–35 %)
  FAT_SHARE_MIN: 0.20,          // F1 F2
  FAT_SHARE_MAX: 0.35,          // F1
  FAT_SHARE_MIN_TRAINED_DEFICIT: 0.15, // F2  resistance-trained, deficit phase, at most 12 weeks
  FAT_MIN_PER_KG: 0.5,          // F2  g per kg basis weight
  CARB_SOFT_MIN_G: 130,         // F3  unless a low-carbohydrate or ketogenic pattern is chosen
  KETO_MAX_G: 50,               // F5  ketogenic: ≤ 50 g/day or ≤ 10 % of energy
  KETO_MAX_SHARE: 0.10,         // F5
  LOW_CARB_G: [50, 130],        // F5  low-carbohydrate band
  FIBER_PER_1000_KCAL: 14,      // F7
  FIBER_MIN_G: 25,              // F7
  SODIUM_FLAG_MG: 2300,         // F8
  SODIUM_WHO_MG: 2000,          // F8
  SODIUM_AHA_MG: 1500,          // F8
  ADDED_SUGAR_SHARE: 0.10,      // F9  < 10 % of energy
  ADDED_SUGAR_SHARE_STRICT: 0.05, // F9
  SAT_FAT_SHARE: 0.10,          // F10 < 10 % of energy
  SAT_FAT_SHARE_STRICT: 0.06,   // F10
  ALCOHOL_KCAL_PER_G: 7,        // F11
  WATER_FEMALE_ML: 1600,        // F12 optional default drink goal
  WATER_MALE_ML: 2000,          // F12
  WATER_UNSPECIFIED_ML: 1800,   // F12 (midpoint when sex is not given)
  WATER_RANGE_ML: [1000, 4000], // F12
};

export const LOGGING = {
  MIN_OCCASIONS: 2,             // J1  a "logged day" has ≥ 2 eating occasions …
  MIN_KCAL: 800,                // J1  … or ≥ 800 kcal recorded
  TARGET_DAYS: 6,               // J1  aim: ≥ 6 logged days a week
  CONSISTENT_DAYS: 4,           // J1  the minimum that counts as consistent
  ON_TARGET_SHARE: 0.10,        // J5 J10 H3  a day (or a mean) within ±10 % of target is on target
  PROTEIN_MET_SHARE: 0.90,      // J10 "at least 90 % of target"
  ITEM_ERROR: 0.20,             // J5  any single logged item is ±20 %
  DAY_ERROR: 0.10,              // J5  a day's total is ±10 %
  WEEKEND_DRIFT_PCT: 20,        // I7  Fri–Sun more than 20 % above Mon–Thu
  HAND_PORTION_ERROR: 0.25,     // J3  each hand-estimated portion is ±25 %
};

export const PHASE = {
  BASELINE_DAYS: 14,            // G10 every new user starts with 14 days at estimated maintenance
  LOSS_WEEKS: [12, 8, 16],      // G1  default, min, max
  LOSS_HARD_STOP_WEEKS: 24,     // G1  weeks in deficit before a mandatory maintenance phase
  LOSS_MAX_PCT: 10,             // G2  cumulative loss in one phase
  BREAK_EVERY_WEEKS: 6,         // G3  one week at maintenance after every 6 weeks of deficit
  BREAK_WEEKS: 1,               // G3  (allowed 1–2 after every 3–8)
  MAINTENANCE_MIN_WEEKS: 4,     // G7
  MAINTENANCE_DEFAULT_WEEKS: 8, // G7  the longer of 8 weeks and half the preceding loss phase
  STABLE_RATE_PCT: 0.15,        // G7 H2 H7  |rate| under 0.15 %/week is "stable" / on target
  GAIN_WEEKS: [16, 12, 52],     // G9
  MINICUT_WEEKS: [4, 2, 6],     // G9
  STABILITY_FIRST_WEEKS: 8,     // G10 offered to users who regained after earlier diets
  HOLIDAY_MAX_DAYS: 28,         // B7  a holiday at maintenance: up to four weeks (longer is a maintenance phase)
  HOLIDAY_CHECKIN_DAYS: 14,     // B7  the check-in two weeks after it ends
};

export const HABIT = {
  PROGRAMME_DAYS: 70,           // J8  ten weeks by default (allowed 8–12)
  MAX_ACTIVE: 2,                // J8  one or two habits at a time
  PALM_PROTEIN_G: 25,           // J3  one palm of protein food ≈ 25 g protein
  CUPPED_HAND_CARBS_G: 25,      // J3  one cupped hand of starch or fruit ≈ 25 g carbohydrate
  THUMB_FAT_G: 10,              // J3  one thumb of fat ≈ 10 g fat
  VEG_FISTS: 5,                 // J3 J4  fists of vegetables a day (about half of two plates)
};

export const REVIEW = {
  SETTLE_DAYS: 14,              // H1  days 1–14 of a phase are excluded as water
  FIRST_CHANGE_DAY: 28,         // H1  no calorie change in the first 28 days of a phase
  MIN_DAYS_BETWEEN: 14,         // H1  then at most one adjustment every 14 days
  GATE_LOGGED_SHARE: 0.80,      // H3  logged days ≥ 80 % before calories are reduced
  STEP_MIN_KCAL: 50,            // H4  each change is 50–250 kcal/day …
  STEP_MAX_KCAL: 250,           // H4
  STEP_MAX_SHARE: 0.10,         // H4  … and at most 10 % of the current target
  STEP_ROUND_KCAL: 25,          // H4  rounded to 25 kcal
  STEP_DEFAULT_KCAL: 100,       // H4  used when the energy estimate gives no direction (engine choice inside the 50–250 band)
  PLATEAU_PCT: 0.25,            // H5  trend change under 0.25 % of body weight over 21 days (28 with a cycle)
  PLATEAU_DAYS: 21,             // H5
  PLATEAU_DAYS_CYCLE: 28,       // H5 B5
  BREAK_OFFER_DAY: 42,          // H5  a diet break is offered for a plateau from week 6 of the phase
  STEPS_DROP: 2000,             // H5  a fall of ≥ 2,000 steps/day from baseline is restored first
  TOO_FAST_MARGIN_PCT: 0.25,    // H6  faster than the plan + 0.25 %/week
  GAIN_WINDOW_DAYS: 28,         // H7  gain phases are judged over 4 weeks
  GAIN_STEP_SHARE: 0.05,        // H7  ± 5 % of the target
  REGAIN_YELLOW_KG: 1.4,        // L4
  REGAIN_YELLOW_PCT: 2,         // L4
  REGAIN_RED_KG: 2.3,           // L4
  REGAIN_RED_PCT: 3,            // L4
  KCAL_PER_KG_LOST: 22,         // H8  maintenance energy falls by roughly 22 kcal/day per kg lost
};

// Body check-ins by choice (rules J19, J20, S24). None of these numbers ever
// reaches a calorie or protein target: they are a record for the user.
export const BODY = {
  WAIST_MIN_CM: 40,             // J19 accepted tape readings
  WAIST_MAX_CM: 250,
  WHTR_MIN: 0.30,               // J19 J20 a ratio outside this span is a marking or typing slip
  WHTR_MAX: 1.00,
  WHTR_LINE: 0.5,               // J19 "keep your waist to less than half your height" (Browning 2010)
  BF_MIN: 3,                    // same span the engine accepts for a measured body fat (A2)
  BF_MAX: 70,
  RFM_RANGE_TAPE: 4,            // J19 ± points around the Relative Fat Mass estimate: about one SD of its error against DXA
  RFM_RANGE_PHOTO: 6,           // J20 ± points when the waist came from marks on photos (wider: unvalidated)
  WAIST_NOISE_CM: 2,            // J19 a tape change smaller than this is "about the same"
  WHTR_NOISE_PHOTO: 0.025,      // J20 the same for photo check-ins (about 4 cm at 170 cm)
  DIRECTION_MIN_DAYS: 28,       // J19 a direction is named only across check-ins at least four weeks apart
  PHOTO_GAP_DAYS: 21,           // J20 S24 the next photo check-in opens three weeks after the last
  FRONT_WIDTH_SPAN: [0.10, 0.50], // J20 waist width ÷ body height on the front photo that can be a person
  SIDE_DEPTH_SPAN: [0.07, 0.50],  // J20 the same for the side photo
};
