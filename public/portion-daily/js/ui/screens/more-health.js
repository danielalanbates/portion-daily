// Copyright (c) 2026 Daniel Bates / Bates LLC. All rights reserved.
// Portion Daily — More → Health check. Where the safety rules are explained
// and where the user acts on them: review the answers, record a clinician's
// statement, switch unwell mode on, check in after a pause, and lift extra
// care (S9a) by answering the five questions again.
// docs/portion-daily/SCIENCE.md rules D5, D6, D10, S4, S9, S9a, S10, S21, S23.

import { h, card, banner, switchRow, segmented, openSheet, confirmSheet, toast } from '../dom.js';
import { SCOFF_ITEMS, HELP_RESOURCES, EXERCISE_SAFETY_TEXT, statementValid, resumeCheck, enterEdSafe, edSafeReview } from '../../engine/safety.js';
import { SAFETY } from '../../engine/constants.js';
import { triggersNow, tick } from '../../engine/keeper.js';
import { addDays, diffDays, isDayKey } from '../../core/dates.js';
import { restartSetup } from './welcome.js';
import * as fmt from '../fmt.js';

/** The five screening questions as yes/no rows. Returns { node, answers() }; answers are true, false or null. */
function screeningQuestions() {
  const answers = SCOFF_ITEMS.map(() => null);
  const node = h('div', { class: 'stack' }, SCOFF_ITEMS.map((q, i) => h('div', { class: 'field' },
    h('p', { class: 'field-label', text: q }),
    segmented({ label: q, small: true, options: [{ label: 'No', value: false }, { label: 'Yes', value: true }], value: null, onChange: (v) => { answers[i] = v; } }))));
  return { node, answers: () => answers.slice() };
}

function pausedCard(ctx, sc) {
  const today = ctx.today();
  const waited = diffDays(sc.paused.since, today);
  const left = Math.max(0, SAFETY.PAUSE_MIN_DAYS - waited);
  const messages = Array.isArray(sc.paused.messages) && sc.paused.messages.length ? sc.paused.messages : [];
  const checkIn = () => {
    const q = screeningQuestions();
    openSheet({
      title: 'Check in',
      content: h('div', { class: 'stack' },
        h('p', { class: 'muted', text: 'Five short questions. Answer for how things are now. Your answers stay on this device.' }),
        q.node),
      actions: [
        { label: 'Cancel', kind: 'secondary', run: (close) => close() },
        { label: 'Done', kind: 'primary', run: (close) => {
          const answers = q.answers();
          if (answers.some((a) => a === null)) { toast('Please answer each question.'); return; }
          const still = triggersNow(ctx.state, today).filter((t) => t.action === 'pause' || t.action === 'edSafe');
          const result = resumeCheck(ctx.state.profile.screen, today, answers, { newTriggers: still.length > 0 });
          ctx.update((s) => {
            const screen = s.profile.screen;
            screen.scoff = answers;
            if (result.edSafe) enterEdSafe(screen, today, 'rescreen');
            else if (result.ok) { screen.paused = null; screen.logCheck = null; }
            tick(s, today);
          });
          close();
          if (result.edSafe) toast('Thank you for answering honestly. Extra care stays on after the pause; support is listed below.');
          else if (result.ok) toast('The pause has ended. Your plan picks up from maintenance.');
          else toast(still.length ? 'Not yet: the thing that caused the pause is still there.' : `Not yet: ${result.waitDays} more ${result.waitDays === 1 ? 'day' : 'days'} at maintenance first.`);
        } },
      ],
    });
  };
  return card({ title: 'Your deficit is paused' },
    h('p', { text: `Since ${fmt.dayLabel(sc.paused.since, today)} the app has kept you at maintenance. Nothing you have done is counted against you.` }),
    messages.length ? h('ul', { class: 'stack muted' }, messages.map((m) => h('li', { text: m }))) : null,
    h('p', { class: 'muted', text: left > 0
      ? `A pause lasts at least ${SAFETY.PAUSE_MIN_DAYS} days at maintenance. You can check in to resume in ${left} ${left === 1 ? 'day' : 'days'}.`
      : 'You have had two weeks at maintenance. If you feel well, check in to resume. If the same thing happens again within 90 days, the app switches its numbers off.' }),
    h('button', { class: 'btn btn-primary btn-block', type: 'button', disabled: left > 0, onClick: checkIn }, 'Check in to resume'));
}

function edSafeCard() {
  return card({ title: 'Numbers are switched off' },
    h('p', { text: 'The app is not showing calories, targets or weight goals. You can still log meals, build habits and keep a steady eating routine: regular meals matter more than any number.' }),
    h('p', { class: 'muted', text: 'This setting stays on. If your situation has changed, a clinician who knows you is the right person to guide weight management.' }));
}

/** Extra care (S9a) from an earlier entry: explained, and lifted by answering the five questions again. */
function guardedCard(ctx, sc) {
  const today = ctx.today();
  const review = () => {
    const q = screeningQuestions();
    openSheet({
      title: 'Answer again',
      content: h('div', { class: 'stack' },
        h('p', { class: 'muted', text: 'Answer for how things are now. Your answers stay on this device.' }),
        q.node),
      actions: [
        { label: 'Cancel', kind: 'secondary', run: (close) => close() },
        { label: 'Done', kind: 'primary', run: (close) => {
          const answers = q.answers();
          if (answers.some((a) => a === null)) { toast('Please answer each question.'); return; }
          const result = edSafeReview(ctx.state.profile.screen, today, { scoff: answers });
          ctx.update((s) => {
            const screen = s.profile.screen;
            screen.scoff = answers;
            if (result.ends) { screen.edSafe = null; screen.edSafeEnded = today; }
            tick(s, today);
          });
          close();
          toast(result.ends ? 'Extra care is off. Your usual pace is back.' : 'Extra care stays on for now. The numbers stay on too.');
        } },
      ],
    });
  };
  return card({ title: 'Extra care is on' },
    h('p', { text: `The app keeps to a gentle pace, a deficit of at most ${SAFETY.DEFICIT_CAP_FLAGGED_KCAL} kcal a day and a minimum of ${(ctx.state.profile.sex === 'female' ? SAFETY.GUARDED_FLOOR_FEMALE_KCAL : SAFETY.GUARDED_FLOOR_MALE_KCAL).toLocaleString('en-US')} kcal. Your numbers stay on; you can hide them in More → How you track.` }),
    h('button', { class: 'btn btn-secondary btn-block', type: 'button', onClick: review }, 'Answer the five questions again'));
}

function statementCard(ctx, sc, verdict) {
  const today = ctx.today();
  const need = verdict.needs.statement;                       // 'reviewed' | 'advised' | null
  const valid = statementValid(sc, today, 'reviewed');
  if (!need && !valid && !sc.statement) return null;
  const kind = need || (sc.statement && sc.statement.kind) || 'reviewed';
  const label = kind === 'advised' ? 'A clinician has specifically advised me to lose weight' : 'A clinician has reviewed my plan to lose weight';
  const until = valid && isDayKey(sc.statement.date) ? addDays(sc.statement.date, SAFETY.STATEMENT_DAYS) : null;
  const lapsed = sc.statement && !valid;
  return card({ title: 'A clinician\'s review' },
    lapsed ? banner({ tone: 'info', text: 'Your earlier confirmation is more than 180 days old. Please confirm again if it is still true.' }) : null,
    switchRow({
      label,
      hint: valid ? `Confirmed ${fmt.dayLabel(sc.statement.date, today)}. The app will ask again around ${fmt.dayLabel(until, today)}.` : 'Turn this on only if it is true. The app then keeps to the gentlest pace, and asks you to confirm again after 180 days.',
      checked: valid,
      onChange: (v) => { ctx.update((s) => { s.profile.screen.statement = v ? { kind, date: today } : null; tick(s, today); }); toast(v ? 'Recorded.' : 'Removed.'); },
    }));
}

const CHAT_LABELS = {
  pregnant: 'that you are pregnant', breastfeeding: 'that you are breastfeeding or recently gave birth', amenorrhea: 'that your periods have stopped',
  purging: 'making yourself sick, or using laxatives, water tablets or diet pills to control weight', redFlag: 'a symptom, or eating that felt out of control', fast24: 'going more than a day without eating',
};

/**
 * Things the coach understood from a chat message and set at once (rule N11).
 * They can be corrected here, and only here: never in the chat itself.
 */
function chatFlagsCard(ctx, sc) {
  const state = ctx.state;
  const today = ctx.today();
  const flags = (state.safetyFlags || []).filter((f) => f && f.source === 'chat' && isDayKey(f.date) && diffDays(f.date, today) <= 30);
  const fields = Object.keys(sc.fromChat || {}).filter((k) => (k === 'pregnant' || k === 'breastfeeding' ? sc[k] : (sc.conditions || []).includes(k)));
  const names = [...new Set([...fields, ...flags.map((f) => f.code)])].map((k) => CHAT_LABELS[k]).filter(Boolean);
  if (!names.length && sc.minorLockedVia !== 'chat') return null;
  if (!names.length) {
    return card({ title: 'From your chat with the coach' },
      h('p', { class: 'muted', text: 'The coach understood from a message that you are under 18, and the app has locked its targets. If that was a misunderstanding, email help@batesai.org.' }));
  }
  const undo = async () => {
    const ok = await confirmSheet({
      title: 'Was it a misunderstanding?',
      message: 'Only undo this if the coach misread what you wrote. If any of it is true, please leave it in place: these settings are there to keep the plan safe for you.',
      confirmLabel: 'It was a misunderstanding', cancelLabel: 'Leave it in place',
    });
    if (!ok) return;
    ctx.update((s) => {
      const screen = s.profile.screen;
      const dates = new Set((s.safetyFlags || []).filter((f) => f.source === 'chat').map((f) => f.date));
      s.safetyFlags = (s.safetyFlags || []).filter((f) => f.source !== 'chat');
      for (const k of Object.keys(screen.fromChat || {})) {
        if (k === 'pregnant' || k === 'breastfeeding') screen[k] = false;
        else screen.conditions = (screen.conditions || []).filter((id) => id !== k);
      }
      screen.fromChat = {};
      if (screen.edSafe && screen.edSafe.source === 'chat') screen.edSafe = null;
      if (screen.paused && screen.paused.source === 'chat') { screen.paused = null; screen.pauses = (screen.pauses || []).filter((d) => !dates.has(d)); }
      tick(s, today);
    });
    toast('Corrected. Your plan picks up from maintenance.');
  };
  return card({ title: 'From your chat with the coach' },
    h('p', { text: `The coach understood from a message: ${names.join('; ')}. The app changed your plan at once to stay on the safe side.` }),
    h('button', { class: 'btn btn-secondary btn-block', type: 'button', onClick: undo }, 'The coach misunderstood me'));
}

export function health(ctx) {
  const d = ctx.derived();
  const s = d.safety;
  const sc = ctx.state.profile.screen;
  const today = ctx.today();
  const tone = s.level === 'blocked' ? 'warn' : s.level === 'caution' ? 'info' : 'ok';
  const title = s.needs.screen ? 'Not answered yet'
    : s.mode === 'edSafe' ? 'Numbers are switched off'
      : s.mode === 'minor' ? 'Targets are not available under 18'
        : s.mode === 'guarded' ? 'Extra care is on'
        : s.level === 'ok' ? 'No concerns from your answers'
          : s.level === 'caution' ? 'A few adjustments are in place' : 'The app is not setting a deficit';
  const answered = isDayKey((sc.answeredAt || '').slice(0, 10)) ? sc.answeredAt.slice(0, 10) : null;
  const canAct = s.mode !== 'unscreened' && s.mode !== 'minor';
  return h('div', { class: 'stack' },
    banner({ tone, title, text: s.reasons.length ? s.reasons.map((r) => r.message).join(' ') : 'Targets are set normally. Come back here if anything about your health changes.' }),
    chatFlagsCard(ctx, sc),
    canAct && sc.paused && sc.paused.since ? pausedCard(ctx, sc) : null,
    s.mode === 'edSafe' ? edSafeCard() : null,
    canAct && s.mode !== 'edSafe' && sc.edSafe && sc.edSafe.since ? guardedCard(ctx, sc) : null,
    canAct && s.mode !== 'edSafe' ? card({},
      switchRow({ label: 'I am unwell', hint: 'Illness, injury or a hard stretch. While this is on the app sets no deficit and counts nothing against you.', checked: !!sc.unwell,
        onChange: (v) => { ctx.update((st) => { st.profile.screen.unwell = v; st.profile.screen.unwellSince = v ? today : null; tick(st, today); }); toast(v ? 'Unwell mode is on. Rest well.' : 'Welcome back. Your plan picks up from here.'); } })) : null,
    canAct ? statementCard(ctx, sc, s) : null,
    // In the under-18 lock and in ED-safe mode the answers cannot be re-done from here: those
    // states end only by the routes the rules give (S9, D3), never by answering again.
    s.mode === 'minor' || s.mode === 'edSafe' || s.mode === 'unavailable' ? null : card({},
      s.needs.reconfirm ? banner({ tone: 'info', text: 'It has been a while since you answered the health questions. Please check that your answers are still right.' }) : null,
      h('button', { class: 'btn btn-primary btn-block', type: 'button', onClick: () => { restartSetup(ctx, 3); ctx.update((st) => { st.meta.onboardedAt = null; }); ctx.navigate('/welcome'); } }, s.needs.screen ? 'Answer the health questions' : 'Review my answers'),
      h('p', { class: 'muted small', text: `${answered ? `Last answered ${fmt.dayLabel(answered, today)}. ` : ''}Your answers stay on this device.` })),
    card({ title: 'If you need support' },
      h('ul', { class: 'stack muted' }, HELP_RESOURCES.map((text) => h('li', { text }))),
      h('p', { class: 'muted small', text: EXERCISE_SAFETY_TEXT })),
    h('p', { class: 'muted small', text: 'Portion Daily is not a medical device and does not replace advice from a clinician who knows you.' }));
}
