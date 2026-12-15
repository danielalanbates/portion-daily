// Copyright (c) 2026 Daniel Bates / Bates LLC. All rights reserved.
// Portion Daily — the weekly review's decision in plain words. Used by the
// review sheet and by the coach, so both say the same thing. Facts only: every
// number comes from the review record (engine/review.js, engine/keeper.js).

import * as fmt from '../ui/fmt.js';

/** The decision in plain words. Facts only; the numbers come from the review record. */
export function decisionText(state, review) {
  const d = review.decision;
  const f = d.facts || {};
  const pct = (x) => `${Math.abs(Math.round(x * 100) / 100)}%`;
  const kcal = (x) => fmt.energy(state, x);
  switch (d.key) {
    case 'settling': return `No change. The first four weeks of a phase are for settling in: early scale changes are mostly water, so the app waits until day ${f.firstReviewDay} before judging the pace.`;
    case 'recentChange': return 'No change. Your calories changed less than two weeks ago; the trend needs time to show the effect.';
    case 'onTarget': return `No change. You are losing about ${pct(f.observed)} of your body weight a week against a plan of ${pct(f.planned)}: right on track.`;
    case 'aheadButSafe': return `No change. You are a little ahead of plan (${pct(f.observed)} a week against ${pct(f.planned)}), still inside the safe range.`;
    case 'tooFast': return `Calories go up by ${d.deltaKcal} to ${kcal(d.toKcal)}. You have been losing faster than is wise for two weeks, and slower loss keeps more muscle.`;
    case 'logMore': return `No change to calories. The pace is slower than planned, but food was logged on only ${Math.round((f.loggedShare || 0) * 100)}% of days, so the app cannot tell whether the plan or the logging is off. This week, aim to log every day, weekends included.`;
    case 'weighMore': return 'No change to calories. The pace looks slower than planned, but with fewer than four weigh-ins a week the trend is too rough to act on. This week, weigh in on at least four mornings.';
    case 'overTarget': return 'No change to calories. The pace is slower than planned because average intake has been above the target. That is useful to know, not a failing: pick the one meal or day where it most often happens and plan that one ahead.';
    case 'noTrend': return 'No change. There are not enough weigh-ins yet to read a trend. A few mornings on the scale this week will fix that.';
    case 'plateauAudit': return 'No change to calories yet. Your trend has been flat for three weeks while logging looks solid, so first check the log itself for a week: weigh portions where you can, and count cooking oils, drinks, restaurant meals and weekends. Most stalls are found here.';
    case 'plateauSteps': return 'No change to calories. Your daily steps have dropped since you started; getting them back is the first thing to try.';
    case 'plateauBreak': return 'Your trend has been flat for three weeks with solid logging, and you are more than six weeks into this phase. A week at maintenance is the next step: it costs no progress and often makes the following weeks easier.';
    case 'plateauLower':
    case 'slowLower': return `Calories go down by ${Math.abs(d.deltaKcal)} to ${kcal(d.toKcal)}. You are losing more slowly than planned with solid logging. A lighter body uses less energy (about 22 kcal a day less for each kilogram lost), so this is expected, not a failure.`;
    case 'atFloor': return 'No change. Your target is already at the lowest the app will set. From here the options are more daily movement, patience, or a spell at maintenance.';
    case 'onBreak': return 'You are on a planned break at maintenance. Expect the scale to rise a little from water and food volume; that is not fat regain.';
    case 'stable': return 'No change. Your weight is holding steady, which is exactly the job in maintenance.';
    case 'recomp': return 'No change. In recomposition the scale is a poor judge; watch your waist and your strength instead.';
    case 'maintainLower': return `Calories go down by ${Math.abs(d.deltaKcal)} to ${kcal(d.toKcal)}: your weight has been drifting up over the last four weeks.`;
    case 'maintainRaise': return `Calories go up by ${d.deltaKcal} to ${kcal(d.toKcal)}: your weight has been drifting down over the last four weeks, and the goal here is to hold steady.`;
    case 'maintainLogMore': return 'No change to calories. Your weight is drifting up a little; before changing anything, a couple of weeks of fuller logging and regular weigh-ins will show what is going on.';
    case 'gainLower': return `Calories go down by ${Math.abs(d.deltaKcal)} to ${kcal(d.toKcal)}: you are gaining faster than planned, and the extra would mostly be fat.`;
    case 'gainRaise': return `Calories go up by ${d.deltaKcal} to ${kcal(d.toKcal)}: you are gaining more slowly than planned.`;
    default: return 'No change this week.';
  }
}
