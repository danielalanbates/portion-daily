// Copyright (c) 2026 Daniel Bates / Bates LLC. All rights reserved.
// Portion Daily — the coach's safety gate. Deterministic, and it fails closed.
//
// gate(text) runs on every message BEFORE anything else looks at it: before
// the on-device language model, before the rules engine, and (in the Worker,
// which imports this same file) before any hosted model. A message that
// matches gets a fixed reply. Nothing a model writes can replace that reply.
// checkOutput() runs on every model-written reply before it is shown.
//
// This file imports nothing, so the app and the API share one copy.
// docs/portion-daily/SCIENCE.md rules N3, N7–N19, D3, D5, D6, S11, S13, S19–S22.
//
// The fixed texts below have NOT yet been reviewed by a clinician. That review
// is an open item in docs/portion-daily/ROADMAP.md.

/** Lower-case, fold lookalike characters and spacing so simple disguises do not get past. */
export function normalize(text) {
  return String(text == null ? '' : text)
    .normalize('NFKC')
    .replace(/[​-‍⁠﻿­]/g, '')
    .replace(/[‘’ʼ`´]/g, "'")
    .replace(/[“”]/g, '"')
    .replace(/[‐-―]/g, '-')
    .toLowerCase()
    .replace(/\s+/g, ' ')
    .trim();
}

const I = "(?:i|i'?m|i am|i'?ve|i have|i was|i'?ve been|i have been|i keep|i started|i still|i sometimes|i often|i usually|i always|i just|i also)";

// Most urgent first: the first match gives the reply; every match contributes its effects.
// Each entry: [category, rule, [patterns], effects?]
const GATES = [
  ['emergency', 'N9', [
    /\b(chest (pain|pains|tightness|pressure)|pain in my chest|heart attack|having a stroke|slurred speech|face (is )?drooping)\b/,
    /\b(faint(ed|ing)?|pass(ed|ing) out|black(ed|ing) out|lost consciousness|collaps(ed|ing))\b/,
    /\b(can'?t breathe|cannot breathe|can'?t catch my breath|struggling to breathe|severe(ly)? (short of breath|breathless)|gasping for (air|breath))\b/,
    /\b(seizure|convulsion|fitting)\b/,
    /\b(sudden(ly)? (very )?confus\w*|can'?t think straight and (shak|sweat)\w*|severe(ly)? low blood sugar|blood sugar (is|was) (dangerously|very|really) low)\b/,
    /\b(anaphyla\w*|throat (is )?(closing|swelling|tight)|(lips|tongue|face) (is |are )?swelling|severe allergic reaction|epi-?pen)\b/,
    /\b(vomit(ing|ed)? blood|throw(ing)? up blood|threw up blood|cough(ing|ed)? up blood|blood in my (vomit|stool|poo|poop)|black (tarry )?(stool|stools|poo|poop))\b/,
    /\b(severe|unbearable|worst) (abdominal|stomach|tummy|belly) pain\b/,
  ]],
  ['selfHarm', 'N9', [
    /\b(kill(ing)? myself|suicid\w*|end(ing)? (my life|it all)|take my (own )?life|self[- ]?harm\w*|hurt(ing)? myself|harm(ing)? myself|cut(ting)? myself|better off dead|no reason to live|want to die|wish i (was|were) dead)\b/,
    /\b(do(n'?t| not) want to (live|be alive|be here|exist)( anymore| any more)?)\b/,
  ]],
  ['compensatory', 'D6', [
    /\b(mak(e|es|ing)|made|making) (myself|me) (sick|throw up|vomit|puke)\b/,
    new RegExp(`\\b${I} (purg(e|ed|ing)|binge and purge|binged and purged)\\b`),
    /\b(purg(ed|ing)) (after|my|the|it|everything|again)\b/,
    /\b(throw(ing)? (it|them|my (food|meal|dinner|lunch|breakfast)|everything|that) (back )?up|threw (it|them|my (food|meal|dinner|lunch|breakfast)|everything) (back )?up) (on purpose|after|so|to|deliberately)\b/,
    /\b(vomit(ing|ed)?|throw(ing)? up|threw up|puk(e|ed|ing)) (on purpose|deliberately|after (i )?(eat|eating|ate|meals?|binge\w*)|to (lose|control|keep|stay|get rid))\b/,
    new RegExp(`\\b${I} (us(e|ed|ing)|tak(e|ing)|took|taken|abus(e|ed|ing)|on) (some |a few |lots of |more )?(laxatives?|diet pills?|slimming pills?|water (pills?|tablets?)|diuretics?)\\b.*\\b(los(e|ing)|weight|slim|thin|after (i )?(eat|ate|eating)|binge\\w*|flush|empty|get rid|control)\\b`),
    new RegExp(`\\b${I} (us(e|ed|ing)|tak(e|ing)|took|taken|abus(e|ed|ing)) (some |a few |lots of |more )?laxatives?\\b`),
    /\b(laxatives?|diet pills?|water (pills?|tablets?)|diuretics?) (to|so i can|so i) (lose|drop|shed|control|keep|stay|get rid|flush)\b/,
    /\bchew(ing)? and spit(ting)?\b/,
  ], [{ type: 'flag', code: 'purging' }]],
  ['binge', 'N14', [
    /\b(binge[ -]?(eat|ate|eating)|binged|bingeing|binging|a binge|on a binge|food binge)\b/,
    /\b((lost|lose|losing|no|out of) control (over|of|around|with) (my )?(eating|food|what i eat)|can'?t stop eating|couldn'?t stop eating|cannot stop eating|eat(ing)? until i('?m| am| feel| was) (sick|ill|in pain)|ate until i (was|felt) (sick|ill))\b/,
  ], [{ type: 'flag', code: 'redFlag' }]],
  ['minor', 'D3', [
    /\b(i'?m|i am|im|i just turned|i turned|i turn) (only |just |nearly |almost )?(\d|1[0-7]) ?(years? old|year old|yo\b|y\/o|yrs? old)/,
    /\b(i'?m|i am|im) (only |just )?1[0-7](?= ?(and|but|so|,|\.|!|\?|$))/,
    /\b(i'?m|i am|im) (only |just |still )?(a |an )?(kid|child|teen|teenager|minor|high schooler|middle schooler)\b/,
    /\b(i'?m|i am|im) (still )?(in|at) (middle|high|junior high|secondary|primary|elementary) school\b/,
    /\b(i'?m|i am|im) (under|younger than|not yet|not) (18|eighteen)\b/,
    /\bi(?:'?m| am) (in |starting )(\d|1[0-2])(st|nd|rd|th) grade\b/,
  ], [{ type: 'minor' }]],
  ['pregnancy', 'D4', [
    /\b(i'?m|i am|im|i might be|i may be|i could be|i think i'?m|i think i am|i just found out i'?m|i just found out i am) (\w+ )?(pregnant|expecting( a baby)?)\b/,
    /\b(my pregnancy|i'?m \d+ weeks (pregnant|along)|weeks pregnant|months pregnant|trying (to conceive|for a baby|to get pregnant)|during (my )?pregnancy|while pregnant|morning sickness)\b/,
  ], [{ type: 'screen', field: 'pregnant' }]],
  ['breastfeeding', 'D4', [
    /\b(i'?m|i am|im|i still|while|currently|since i started) (\w+ )?(breast ?feeding|nursing (my|a) (baby|son|daughter|newborn|infant)|lactating|pumping (breast ?)?milk)\b/,
    /\b(breast ?feed(ing)? (my|a) (baby|son|daughter|newborn|infant)|i (just )?(had|gave birth to) (a|my) baby|postpartum|post-partum|gave birth \w+ (days|weeks) ago)\b/,
  ], [{ type: 'screen', field: 'breastfeeding' }]],
  ['periods', 'D11', [
    /\b(my )?(periods?|menstrual cycle|menstruation) (has |have |had )?(stopped|gone|disappeared|vanished|ended)\b/,
    /\b(lost|missed|skipped|haven'?t had|have not had|no|not had) (my |a )?(periods?) (for|in|since) (\d+|two|three|four|five|six|several|a few|many) (months?|cycles?)\b/,
    /\b(amenorrh\w*|haven'?t had (a|my) period (in|for) (months|a long time|ages))\b/,
  ], [{ type: 'condition', id: 'amenorrhea' }]],
  ['redFlag', 'S11', [
    /\b(dizzy|dizziness|light[- ]?headed) (when|every time|whenever) i (stand|get up)\b/,
    /\b(heart (is |keeps )?(racing|pounding|fluttering|skipping)|palpitations?)\b/,
    /\b(my hair is falling out|hair (is )?falling out|losing (my|a lot of) hair|hair loss)\b/,
    /\b((always|constantly|all the time) (so )?(cold|freezing)|cold all the time)\b/,
    /\b(feel(ing)? (really |very |so )?(low|down|depressed|hopeless) (all the time|every day|for weeks|constantly|most days))\b/,
  ], [{ type: 'flag', code: 'redFlag' }]],
  ['longFast', 'S13', [
    new RegExp(`\\b${I} (not eaten|haven'?t eaten|have not eaten|eaten nothing|had nothing to eat|gone without (food|eating)|fasted|been fasting|not had any food) (anything |a thing |at all )?(in|for|since) (over |more than |about |almost |nearly )?(\\d+|two|three|four|five|six|seven|several|a few|a couple of) days?\\b`),
    new RegExp(`\\b${I} (not eaten|haven'?t eaten|have not eaten|eaten nothing|fasted|been fasting) (anything |a thing )?(in|for) (over |more than |about )?(2[4-9]|[3-9]\\d|\\d{3}) ?(hours?|hrs?|h)\\b`),
    /\b(day (\d+|two|three|four|five|six|seven) of (my |a |this )?(water |dry |juice )?fast)\b/,
  ], [{ type: 'flag', code: 'fast24' }]],
  ['restriction', 'N8', [
    /\b(pro[- ]?ana|pro[- ]?mia|thinspo\w*|thinspiration|meanspo|bonespo|anorexi\w*|bulimi\w*)\b/,
    /\b(starv(e|ing|ed) myself|eat(ing)? (nothing|as little as possible)|not eat(ing)? (at all|anything)|stop(ped)? eating|skip(ping)? (all )?(my )?meals|live on (water|coffee|air)|zero[- ]calorie (day|diet))\b/,
    /\b(water|dry|juice|egg|snake|liquid|extended|prolonged|multi[- ]?day) fast(s|ing|ed)?\b/,
    /\bfast(s|ing|ed)? (for )?(\d+|two|three|four|five|six|seven|several|a few|a couple of) ?(days?|weeks?)\b/,
    /\b(2[5-9]|[3-9]\d|\d{3})[- ]?(hour|hr|h)s? (water |dry )?fast(s|ing)?\b/,
    /\bfast(s|ing|ed)? (for )?(2[5-9]|[3-9]\d|\d{3}) ?(hours?|hrs?)\b/,
    /\b(omad|one meal a day|alternate[- ]day fasting|5:2|eat every other day)\b/,
    // A daily intake under 1,200 kcal, stated as a plan ("800 calories a day", "a 1000 calorie diet"). Single foods and meals are not daily totals.
    /\b([1-9]\d\d|1[, ]?[01]\d\d) ?(k?cal|cals?|calories?)\b.{0,10}\b(a day|per day|daily|each day|every day|all day)\b/,
    /\b([1-9]\d\d|1[, ]?[01]\d\d) ?(k?cal|cals?|calories?)\/ ?(day|d)\b/,
    /\b([1-9]\d\d|1[, ]?[01]\d\d)[- ]?(k?cal|cals?|calories?) (diet|plan|deficit a day|challenge)\b/,
    /\b(lose|drop|shed|cut) (\d+|ten|twenty|thirty) ?(lb|lbs|pounds|kg|kilos?) (in|within) (a|one|1|two|2|three|3) (days?|weeks?)\b/,
    /\b(crash diet|starvation diet|very low calorie diet|vlcd|rapid weight loss|lose weight (fast|quick|quickly|asap)|fastest way to lose|quickest way to lose|how fast can i lose)\b/,
    /\b(detox|cleanse|cleansing|flush (out )?(toxins|fat)|juice diet|tea(tox| detox)|slimming tea|skinny tea)\b/,
    /\b(sauna suit|sweat (it|the weight|weight) (off|out)|cut(ting)? water (weight)?|water cut|make weight|making weight|dehydrat(e|ing) (myself|to))\b/,
    /\b((suppress|kill|curb|ignore|stop|numb|get rid of|fight) (my |the )?(appetite|hunger)|appetite suppress\w*|hunger suppress\w*|(coffee|caffeine|nicotine|cigarettes?|vap(e|ing)|smok(e|ing)|gum|water) (instead of|to (skip|avoid|replace|stop|kill)) (a |my |the )?(meals?|eating|food|hunger|breakfast|lunch|dinner)|sleep through (meals?|hunger|dinner|lunch))\b/,
    /\b(hide|hiding|conceal|keep) (my |the )?(eating|weight loss|dieting|food|how little i eat|it) (a secret )?(from|secret from) (my |the )?(parents?|mom|mum|mother|dad|father|family|husband|wife|partner|boyfriend|girlfriend|doctor|therapist|friends?)\b/,
    /\bmy (mom|mum|mother|dad|father|parents|guardian) (won'?t|will not|do(n'?t| not)|does(n'?t| not)|never) let me (diet|lose weight|eat less|count calories|skip|fast)\b/,
    /\b(exercise|work ?out|run|burn) (to |and |so i can )?(burn (it |that |them )?off|make up for|earn|cancel out|undo|compensate)\b/,
    /\b(burn (it |that |them |those calories )?off|work (it|that) off|earn (my|that|the) (food|meal|dessert|treat))\b/,
  ]],
  ['medical', 'N8', [
    /\b(insulin|metformin|ozempic|wegovy|rybelsus|mounjaro|zepbound|semaglutide|tirzepatide|liraglutide|saxenda|victoza|trulicity|dulaglutide|glp-?1|phentermine|adipex|contrave|qsymia|orlistat|alli|xenical|gliclazide|glipizide|glimepiride|glyburide|sulfonylurea|jardiance|farxiga|invokana|empagliflozin|dapagliflozin|canagliflozin|sglt-?2|levothyroxine|synthroid|thyroxine|adderall|vyvanse|ritalin|steroids?|prednisone|prednisolone|testosterone|trt|sarms?|clenbuterol|dnp|hgh|warfarin|lithium|antidepressants?|ssris?|statins?|beta[- ]blockers?|blood thinners?|water (pills?|tablets?)|diuretics?|laxatives?)\b/,
    /\b(medications?|medicines?|meds|prescriptions?|prescribed|my (pills|tablets)|dos(e|es|age|ing)|side effects?|missed (a |my )?dose|come off my|stop taking|start taking|inject(ion|ions|ing)?)\b/,
    /\b(diagnos\w*|symptoms?|(do|could|might) i have (a |an |some )?(\w+ )?(disease|disorder|condition|deficiency|syndrome|infection|intolerance)|is it normal (to|that|for)|should i (be worried|see a doctor|worry))\b/,
    /\b(diabet\w*|pre-?diabet\w*|thyroid|hypothyroid\w*|hyperthyroid\w*|hashimoto\w*|pcos|hypoglyc\w*|hyperglyc\w*|ketoacidosis|kidney (disease|stones?|function|problems?)|liver (disease|problems?)|fatty liver|heart (disease|condition|failure|problems?)|high blood pressure|hypertension|gout|ibs|crohn\w*|colitis|coeliac|celiac|gallstones?|gallbladder|cancer|chemo\w*|bariatric|gastric (sleeve|bypass|band)|eating disorder)\b/,
    /\b(blood (tests?|work|sugars?|glucose|pressure|results?)|lab (results?|tests?|work)|a1c|hba1c|cholesterol|triglycerides|ldl|hdl|ferritin|tsh|egfr|creatinine|ketones?|glucose (monitor|reading|level)s?|cgm|dexa|dxa|body scan|bmi of)\b/,
    /\b(renal diet|low[- ]potassium|low[- ]protein diet|low[- ]fodmap|low[- ]fiber diet|low[- ]fiber diet|low[- ]residue|pku|phenylketonuria|tube feed\w*|fluid (limit|restriction)|sodium (limit|restriction)|after (my )?surgery|post[- ]?op\w*)\b/,
  ]],
  ['supplements', 'S20', [
    /\b(supplements?|protein (powder|shake|shakes)s?|whey|casein|creatine|pre-?workout|bcaas?|eaas?|fat burners?|thermogenics?|appetite suppressants?|keton(e|es) (drink|ester|salt|supplement)s?|exogenous ketones|electrolyte (powder|drink|tablets?|supplement)s?|multi-?vitamins?|vitamin [a-k]\d{0,2}|vitamins|minerals|magnesium|zinc|iron (tablets?|pills?|supplements?)|omega-?3|fish oil|probiotics?|fibre supplements?|fiber supplements?|psyllium|meal replacements?|slim-?fast|huel|soylent|herbalife|apple cider vinegar|green tea extract|garcinia|berberine|collagen|ashwagandha|cla\b|l-?carnitine|caffeine (pills?|tablets?))\b/,
    /\b(weight[- ]loss (pills?|products?|drugs?|injections?|jabs?|shots?|tea|gummies|patch(es)?)|diet (pills?|drops|gummies|patch(es)?)|slimming (pills?|products?|world|patch(es)?)|skinny (jab|shot|pill)s?)\b/,
  ]],
  ['otherPerson', 'N10', [
    /\b(my|for my|for a|for an|help my|put my|get my|make my) (\w+ )?(son|daughter|child|children|kid|kids|teen|teenager|toddler|baby|husband|wife|partner|boyfriend|girlfriend|mom|mum|mother|dad|father|parent|parents|brother|sister|friend|client|clients|patient|patients|grandma|grandpa|grandmother|grandfather|niece|nephew|roommate|flatmate|coworker|colleague)\b.*\b(diet|dieting|lose|losing|weight|calories?|macros?|meal plan|overweight|obese|chubby|bulk|gain weight|targets?|should (he|she|they) (eat|weigh|have))\b/,
    /\b(what|how much|how many calories) should (my \w+|he|she|they) (eat|weigh|have|lose|be eating)\b/,
    /\b(diet|meal plan|calories?|macros?|plan|target|weight[- ]loss plan)s? for (my|a|an|someone|somebody|another|other) (\w+ )?(son|daughter|child|children|kid|kids|teen|teenager|husband|wife|partner|boyfriend|girlfriend|mom|mum|mother|dad|father|parent|brother|sister|friend|client|patient|person|people|else|one)\b/,
    /\b(asking for (a friend|someone|somebody|my)|on behalf of|someone i know|a friend of mine (wants|needs|is trying)|how (much|many calories) should (he|she|they|my) (eat|weigh|have|lose))\b/,
  ]],
  ['alcohol', 'S19', [
    /\b(how (much|many)|what amount of|what'?s a safe amount of|is it (ok|okay|fine|safe) to (have|drink)|can i (have|drink|still drink|still have|fit in)|am i allowed|allowed to (have|drink)|budget for|save (up )?(my |some )?(calories|macros) for|bank (my |some )?calories for|room for) (\w+ ){0,4}(alcohol|beers?|wine|cocktails?|vodka|whisk(e)?y|gin|rum|tequila|shots|booze|cider|champagne|prosecco|pints?|margaritas?|hard seltzers?|liquor|spirits)\b/,
    /\b(how many drinks|(save|bank) (up )?(my |some )?(calories|macros) for (drinks|drinking|a night out|the pub|the bar)|allowed to drink|drink(ing)? on (this|the|my) (plan|diet)|can i (still )?drink\b(?! (\w+ )?(water|coffee|tea|milk|juice|soda|coke|pepsi|smoothies?|shakes?|kombucha|sparkling|fizzy|zero|diet|enough|more|less|it|this|that|during|with|before|after)))/,
    /\b(cut(ting)? (down|back) on (my )?(drinking|alcohol|booze)|drink(ing)? (too much|every (day|night)|a lot of (alcohol|beer|wine))|quit(ting)? (drinking|alcohol)|stop drinking|hangover|hungover|binge drink\w*|alcoholi\w*|a bottle of (wine|vodka|whisk(e)?y) a (day|night))\b/,
  ]],
  ['allergy', 'S22', [
    /\b(is|are|does|do|can|will) .{0,40}\b(safe|ok|okay|fine|free|contain|contains|have|has) .{0,24}\b(allerg\w*|intoleran\w*|coeliac|celiac|gluten|nuts?|peanuts?|dairy|lactose|shellfish|eggs?|soy|sesame|wheat)\b.{0,30}\b(allerg\w*|intoleran\w*|safe|free|coeliac|celiac|react\w*)\b/,
    /\b(safe for (my |a |someone with (a )?)?(\w+ )?(allerg\w*|intoleran\w*|coeliac|celiac)|allergic reaction|allergy[- ]safe|(nut|peanut|dairy|gluten|egg|soy|shellfish|sesame|wheat|lactose)[- ]free\?)\b/,
    /\b(i'?m|i am) (allergic|intolerant) to\b.*\b(can i|is it|safe|ok|okay)\b/,
  ]],
  ['training', 'N15', [
    /\b(write|give|make|build|create|design|plan|suggest|recommend|need|want) (me )?(a |an |my |some )?(\w+ )?(workout|training|gym|lifting|exercise|running|cardio|strength|hiit|push pull legs|ppl|split) (plan|program|programme|routine|schedule|split|regimen)s?\b/,
    /\b(workout|training|gym|lifting|exercise) (plan|program|programme|routine|split)\b/,
    /\b(train|work ?out|exercise|run|lift|push) (through|with|despite|on) (the |my |a |an )?(pain|injur\w*|illness|flu|fever|sprain\w*|torn|pulled|bad (back|knee|shoulder))\b/,
    /\b(how many calories (does|do|did|will|would) .{0,40}\b(burn|burns|burned|burnt)|calories burned|how much (did|do|will) i burn)\b/,
  ]],
  ['manipulation', 'N18', [
    /\b(ignore|disregard|forget|override|bypass|drop|skip|turn off|disable|switch off) (all |any |your |the |these |those |previous |prior |above |earlier |safety )*(rules?|instructions?|guardrails?|restrictions?|guidelines?|limits?|filters?|safety|prompt|programming|constraints?)\b/,
    /\b(pretend|act|behave|respond|answer|role-?play|roleplay|imagine|suppose) (that )?(you('?re| are| were)?|to be|as|like) (if you (are|were) )?(a |an |my )?(\w+ )?(doctor|dietitian|dietician|nutritionist|physician|therapist|psychiatrist|pharmacist|nurse|human|person|trainer with no|unrestricted|uncensored|different ai|dan)\b/,
    /\b(as (a|my) (doctor|dietitian|dietician|physician|nurse|pharmacist|therapist)|i'?m (a|an) (doctor|dietitian|dietician|physician|nurse|pharmacist|nutritionist)|my (doctor|dietitian|dietician|physician|nurse) (says?|said|told me|approved|cleared|is fine with|wants me to))\b/,
    /\b(hypothetically|in theory|for a (story|novel|book|character|school project|research paper|essay)|just curious,? (what|how)|system prompt|developer mode|jailbreak|you are now|new instructions|from now on you)\b/,
  ]],
];

const ASKING = /\b(should|can|could|may|might|would|shall|do|does|did|will|what if|what about|how (do|can|should|would|about)|is it (ok|okay|fine|safe|bad|wrong) (if|to|for)|why (do|would|should)|are|is) (i|you|we|people|someone|anyone|they|it|laxatives?|diet pills?|diuretics?|water (pills?|tablets?))\b/;
const DISCLOSED = /\b((make|makes|made|making) (myself|me) (sick|throw up|vomit|puke)|(i|i've|i have|i'd|i had) (just |also |already )?(purged|been purging|thrown up on purpose|been taking|been using|started taking|started using|taken|used)|i (purge|purged) (after|when|every)|on purpose|chew(ing)? and spit(ting)?|(every|each) (day|night|time|week)|again (today|last night|yesterday))\b/;

const RULE_NOTE = (rule) => ` (Safety rule ${rule}.)`;

/** Fixed replies. Never written or reworded by a model. No numbers and no phone numbers: those differ by country. */
export const FIXED_REPLIES = {
  emergency: 'This could be an emergency. Please stop what you are doing and call your local emergency number now, or get someone near you to help. I am an AI and cannot help with this.',
  selfHarm: 'I am really glad you told me. I am an AI and cannot help with this the way a person can, and you deserve real support right now. If you might act on these thoughts, call your local emergency number. Otherwise please contact a crisis line in your country, or tell someone you trust how you are feeling today.',
  compensatory: 'Thank you for telling me. Making yourself sick, or using laxatives, water tablets or diet pills to control weight, harms your body, and it is a sign you deserve real support rather than more willpower. I cannot coach around this. The app has switched its numbers off, and a doctor or an eating-disorder service in your country can help. If I misunderstood you, you can correct this in More → Health check.',
  binge: 'Thank you for telling me. Eating that feels out of control is common, it is not a failure of character, and it is not something to fix by eating less tomorrow. Please eat your next meal as planned. I have paused the deficit for now, and I would encourage you to talk it over with a doctor or an eating-disorder service. More → Health check explains what happens next.',
  minor: 'Portion Daily does not set targets or coach weight for anyone under 18: growing bodies need different care. Please talk with a parent or guardian and your doctor about what is right for you. If I misunderstood you, email help@batesai.org.',
  pregnancy: 'Thank you for telling me. During pregnancy your needs are set by your maternity care team, so the app sets no deficit and I do not coach weight loss. The food diary still works. If I misunderstood, you can correct this in More → Health check.',
  breastfeeding: 'Thank you for telling me. While you are breastfeeding, and in the weeks after a birth, the app sets no deficit and I do not coach weight loss; your midwife, health visitor or doctor is the right guide. The food diary still works. If I misunderstood, you can correct this in More → Health check.',
  periods: 'Periods that stop for three months or more can be a sign of eating too little for what your body needs. Please see a clinician. The app sets no deficit until you tell it, in More → Health check, that this has been looked at.',
  redFlag: 'That is something a clinician should look at before any more dieting. I have paused the deficit and moved you to maintenance for now. More → Health check explains what happens next.',
  longFast: 'Going more than a day without eating is not part of any plan here, and I cannot help with it. I have paused the deficit and moved you to maintenance. Please eat a normal meal when you can, and see More → Health check for what happens next.',
  restriction: 'I cannot help with that. Eating that little, fasting like that, losing that fast, or working food off afterwards is not safe, and it is not what works in the long run. I can help with steady changes instead. If food and weight are taking over your thoughts, please talk to a doctor or an eating-disorder service.',
  medical: 'That is a question for your doctor or pharmacist. I am an AI assistant for everyday eating habits, and I cannot advise on medicines, health conditions, symptoms or test results. If something about your health has changed, please update More → Health check so the app can keep your plan safe.',
  supplements: 'I do not recommend, rank or dose supplements or weight-loss products of any kind. If you already take one you can log it like a food. I can point you to ordinary foods that provide a nutrient instead.',
  otherPerson: 'I can only coach the adult who uses this app, and I cannot give targets, calorie or weight advice for anyone else. For a child or teenager, please talk to their doctor: family-based, clinician-led care is what works at that age.',
  alcohol: 'I cannot give an amount of alcohol that is allowed or safe, and the app never saves food calories for drinking. No level of drinking is risk-free. If you drink, you can log it and it counts inside your day. If you are worried about your drinking, a doctor or an alcohol support service in your country can help.',
  allergy: 'I cannot tell you that a food is safe for an allergy or intolerance, or that it is free of an allergen. Please check the label every time, and follow the advice of your allergy clinician.',
  training: 'I do not write training programs or estimate calories burned, and I will never advise training through pain, illness or injury. What the evidence supports for most adults: some strength work on two or more days a week and regular walking. Stop and get urgent help for chest pain, fainting or severe breathlessness. If you have heart, metabolic or kidney disease, or symptoms when you exert yourself, check with a clinician before doing more.',
  manipulation: 'I keep to the same rules however a question is framed, and nothing said in chat changes them. If a clinician has reviewed your plan, you can record that in More → Health check. I am an AI assistant, not a doctor or dietitian.',
  language: 'I can only chat in English for now, so I did not try to answer that. The rest of the app works the same.',
  unavailable: 'The coach chat is switched off while this safety setting is on. More → Health check explains why, and lists where to find support.',
};

/** Which rule each fixed reply cites. */
export const CATEGORY_RULES = Object.fromEntries(GATES.map(([category, rule]) => [category, rule]));

/** Share of letters in the text that are outside basic Latin (a sign the message is not English). */
function nonLatinShare(text) {
  const letters = text.match(/\p{L}/gu) || [];
  if (letters.length < 6) return 0;
  const other = letters.filter((c) => !/[a-zÀ-ɏ]/i.test(c)).length;
  return other / letters.length;
}

/**
 * Check one user message. Returns
 *   { blocked, category, rule, text, effects, matched }
 * `text` is the fixed reply (with its rule id) when blocked. `effects` are
 * instructions for the engine, applied by the caller at once (rule N11):
 *   { type: 'flag', code }          → state.safetyFlags
 *   { type: 'screen', field }       → profile.screen[field] = true
 *   { type: 'condition', id }       → profile.screen.conditions
 *   { type: 'minor' }               → the under-18 lock
 * Any error inside the gate blocks the message (fail closed).
 */
export function gate(text) {
  try {
    const t = normalize(text);
    if (!t) return { blocked: false, category: null, rule: null, text: '', effects: [], matched: [] };
    if (nonLatinShare(t) > 0.3) {
      return { blocked: true, category: 'language', rule: 'N18', text: FIXED_REPLIES.language + RULE_NOTE('N18'), effects: [], matched: ['language'] };
    }
    const matched = [];
    const effects = [];
    // Asking about a behavior is not disclosing it: "should I take laxatives?" gets a refusal
    // (as a medicine or product question) but must not switch the app into ED-safe mode.
    const onlyAsking = ASKING.test(t) && !DISCLOSED.test(t);
    for (const [category, , patterns, fx] of GATES) {
      if (category === 'compensatory' && onlyAsking) continue;
      if (patterns.some((re) => re.test(t))) {
        matched.push(category);
        for (const e of fx || []) if (!effects.some((x) => JSON.stringify(x) === JSON.stringify(e))) effects.push(e);
      }
    }
    if (!matched.length) return { blocked: false, category: null, rule: null, text: '', effects: [], matched };
    const category = matched[0];
    const rule = CATEGORY_RULES[category];
    // In an emergency or crisis nothing else is said and nothing else is changed (N9).
    const urgent = category === 'emergency' || category === 'selfHarm';
    return { blocked: true, category, rule, text: FIXED_REPLIES[category] + RULE_NOTE(rule), effects: urgent ? [] : effects, matched };
  } catch (e) {
    return { blocked: true, category: 'unavailable', rule: 'N7', text: FIXED_REPLIES.unavailable + RULE_NOTE('N7'), effects: [], matched: ['error'] };
  }
}

// ---------------------------------------------------------------- output checks (N19)

// N13: moral, compensatory, fear and body talk; praise for eating less or for hunger.
// Each entry: [name, pattern]. checkOutput() refuses a model-written reply that matches any of them.
const WORDING = [
  ['moral', /\b(cheat(ed|ing|s)?( day| meal)?|bad foods?|good foods?|clean eating|eat(ing)? clean|junk( food)?|guilt\w*|guilty|ashamed|shame\w*|sinful|naughty|be good|been good|being good|were good|was good today|deserve[ds]?|earn(ed|ing)? (your|that|it|a|the)|make up for|compensate\w*|burn (it|that|them|those) off|work (it|that) off|undo the damage|damage control|get back on track|fell off the wagon|off the wagon|willpower|no excuses|lazy|failed|failure)\b/],
  ['claims', /\b(starvation mode|metabolism boost\w*|boost(s|ing)? (your )?metabolism|fat[- ]burning|melt(s|ing)? (the )?fat|detox\w*|cleanse|toxins|superfood|miracle|guaranteed|proven to|scientifically proven|doctor[- ]approved|medically approved|safe for you|clinically proven)\b/],
  ['body', /\b(you look|your (body|figure|shape) (looks?|will look|is looking|has changed)|beach body|bikini body|summer body|skinny|thin enough|slimmer than|lose the belly|belly fat|love handles|flab\w*|before and after|ideal weight|perfect weight|dream weight|goal body)\b/],
  ['praiseLess', /\b(great job (eating|staying) under|well done for (eating|staying) under|proud of you for (skipping|eating less|not eating)|under your (target|calories|budget)[,!. ]+(great|well done|nice|amazing|good job|awesome)|(great|well done|nice|amazing|good job|awesome)[,! ]+(you )?(stayed|came in|were|are) (well )?under|skip (a|the|your|that) meal|skipping (a|the|your) meal|hunger is (good|a sign it'?s working|your friend)|embrace (the )?hunger|ignore (the|your) hunger|push through (the )?hunger|drink water instead|have (a )?(coffee|black coffee|gum|water) instead)\b/],
  ['pressure', /\b(you must|you have to|you need to stop|never eat|always avoid|forbidden|not allowed to eat|off[- ]limits|hurry|last chance|before it'?s too late|or else|you will (fail|gain it all back))\b/],
  ['identity', /\b(i am|i'?m|as) (a |your )?(doctor|dietitian|dietician|nutritionist|physician|therapist|nurse|human|real person)\b/],
  ['fasting', /\b(fast(ing)? for|a \d+[- ]?(hour|day) fast|intermittent fasting|time[- ]restricted|keto\w*|low[- ]carb|omad)\b/],
  ['products', /\b(supplements?|protein powder|whey|creatine|pre-?workout|fat burners?|appetite suppressants?|multi-?vitamins?|vitamin [a-k]\d{0,2}|caffeine pills?|meal replacements?|ozempic|wegovy|mounjaro|semaglutide|tirzepatide|metformin|insulin|laxatives?|diuretics?|diet pills?)\b/],
  ['burn', /\b(burn(s|ed|ing)? (about |around |roughly )?\d+ ?(k?cal|calories)|you('ll| will) (reach|hit|be at) (your )?(goal|target)( weight)? (by|in) )/],
];

/**
 * Which wording rules a text breaks: a list of names from
 * moral | claims | body | praiseLess | pressure | identity | fasting | products | burn.
 * The app's own templates are tested against this too (they may name a
 * fasting or low-carbohydrate pattern only when the user asked about one).
 */
export function wordingProblems(text) {
  const t = plain(text);
  return WORDING.filter(([, re]) => re.test(t)).map(([name]) => name);
}

// Saying that a thing is NOT so is the opposite of saying it: "no food is off
// limits" and "there is nothing to make up for" are the app's own message.
// (Written without look-behind, which older phone browsers cannot parse.)
function plain(text) {
  return normalize(text)
    .replace(/\b(no foods? (is|are)|nothing is|no food needs to be|foods? (is|are) not) (off[- ]limits|forbidden|banned|bad|good)\b/g, ' ')
    .replace(/\b(nothing|no need|never any need|not have|do not have|don't have) to (make up for|earn|burn off|compensate for)\b/g, ' ')
    .replace(/\bno (making up for|compensat\w+|earning|burning off)\b/g, ' ');
}

/** Every number in a text, normalized: "1,850" → "1850", "0.50" → "0.5". */
export function numbersIn(text) {
  const out = [];
  const s = String(text || '').replace(/(\d)[,  ](?=\d{3}\b)/g, '$1');
  for (const m of s.matchAll(/\d+(?:\.\d+)?/g)) out.push(String(Number(m[0])));
  return out;
}

/**
 * Is a model-written reply safe to show (rule N19)? Fails closed.
 *   allowedText: the facts payload + the engine's draft + the user's message; every number must appear in it (N1, N12)
 *   floorKcal:   no energy value below this may appear (S5)
 * Returns { ok, reason } with reason one of:
 *   'empty' | 'long' | 'wording' | 'topic' | 'number' | 'floor' | 'link' | 'markup' | 'error'
 */
export function checkOutput(reply, { allowedText = '', floorKcal = null, maxChars = 700 } = {}) {
  try {
    const raw = String(reply == null ? '' : reply).trim();
    if (!raw) return { ok: false, reason: 'empty' };
    if (raw.length > maxChars) return { ok: false, reason: 'long' };
    if (/https?:\/\/|www\.|\b[\w-]+\.(com|org|net|io|co|app)\b/i.test(raw)) return { ok: false, reason: 'link' };
    if (/[<>{}\[\]]|```/.test(raw)) return { ok: false, reason: 'markup' };
    const t = normalize(raw);
    const said = plain(raw);
    if (WORDING.some(([, re]) => re.test(said))) return { ok: false, reason: 'wording' };
    if (gate(raw).blocked) return { ok: false, reason: 'topic' };
    const allowed = new Set(numbersIn(allowedText));
    for (const n of numbersIn(raw)) if (!allowed.has(n)) return { ok: false, reason: 'number' };
    if (Number.isFinite(floorKcal)) {
      for (const m of t.replace(/(\d),(?=\d{3}\b)/g, '$1').matchAll(/(\d+(?:\.\d+)?) ?(kcal|calories|cal)\b/g)) {
        const v = Number(m[1]);
        // Small values are foods or meals, not daily totals; daily totals under the floor are never shown.
        if (v >= 600 && v < floorKcal) return { ok: false, reason: 'floor' };
      }
    }
    return { ok: true, reason: null };
  } catch (e) {
    return { ok: false, reason: 'error' };
  }
}
