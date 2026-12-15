// Copyright (c) 2026 Daniel Bates / Bates LLC. All rights reserved.
// Portion Daily — More → Coach: the assistant's name and tone, the day of the
// weekly review, the optional cloud voice, and the chat history.

import { h, card, banner, field, segmented, switchRow, toast, confirmSheet } from '../dom.js';
import { availability } from '../../coach/chat.js';
import { modelInfo, loadModel } from '../../coach/nlu.js';
import { clearChat } from './coach.js';
import { TONES, DAYS } from '../options.js';


function coach(ctx) {
  const state = ctx.state;
  const c = state.prefs.coach;
  const avail = availability(ctx.derived());
  loadModel().then(() => { const el = document.getElementById('coach-model'); const info = modelInfo(); if (el && info) el.textContent = `On-device language model: ${info.intents} kinds of question, trained on ${info.examples.toLocaleString('en-US')} example sentences; ${Math.round(info.accuracy * 100)}% correct on sentences it had never seen.`; });
  const name = h('input', { class: 'input', type: 'text', maxlength: '24', value: c.name || 'Coach', autocomplete: 'off' });
  name.addEventListener('change', () => { const v = name.value.replace(/\s+/g, ' ').trim().slice(0, 24) || 'Coach'; ctx.update((s) => { s.prefs.coach.name = v; }); toast('Saved.'); });
  const day = h('select', { class: 'input' }, DAYS.map((d, i) => h('option', { value: String(i), selected: i === c.checkInWeekday }, d)));
  day.addEventListener('change', () => { ctx.update((s) => { s.prefs.coach.checkInWeekday = Number(day.value); }); toast('Saved.'); });
  return h('div', { class: 'stack' },
    card({ title: 'Your coach' },
      field({ label: 'Name' }, name),
      h('div', { class: 'field' },
        h('p', { class: 'field-label', text: 'Tone' }),
        segmented({ label: 'Tone', options: TONES, value: c.tone, onChange: (v) => ctx.update((s) => { s.prefs.coach.tone = v; }) }),
        h('p', { class: 'field-hint', text: 'The tone changes how things are said, never what is decided. No tone uses shame or pressure.' })),
      field({ label: 'Weekly review day' }, day)),
    card({ title: 'How it works' },
      h('p', { class: 'muted', text: 'The coach is an AI assistant. Written rules, each tied to published research, make every decision in your plan; a small language model on your device works out what you are asking; and the reply is put together from the rules\' own numbers. It explains your plan and helps you stick to it. It is not a doctor or dietitian, and it has not been shown to cause weight loss by itself.' }),
      h('p', { class: 'small muted', id: 'coach-model', text: 'On-device language model: loading.' })),
    card({ title: 'Cloud voice' },
      !avail.cloud ? banner({ tone: 'info', text: 'The cloud voice is off because of your health check answers.' }) : null,
      switchRow({
        label: 'Use the cloud voice', disabled: !avail.cloud, checked: !!c.cloudAI && avail.cloud,
        hint: 'On by default. It makes the coach sound more natural. Your chat message is sent to our server to be reworded, then thrown away. Turn it off to keep the chat on this device.',
        onChange: (v) => { ctx.update((s) => { s.prefs.coach.cloudAI = v; s.prefs.coach.cloudAIChosen = true; }); toast(v ? 'Cloud voice on.' : 'Cloud voice off. The chat stays on this device.'); },
      }),
      h('ul', { class: 'stack small muted' },
        h('li', { text: 'It only changes the wording. Your plan and numbers always come from the app.' }),
        h('li', { text: 'Your health answers are never sent.' }),
        h('li', { text: 'Each reply shows if the cloud voice wrote it.' }),
        h('li', { text: 'It needs internet and is limited to 40 replies a day.' }))),
    card({ title: 'Conversation' },
      h('p', { class: 'muted', text: `${(state.coachLog || []).length} messages are kept on this device (the most recent 120).` }),
      h('button', { class: 'btn btn-secondary btn-block', type: 'button', onClick: async () => {
        if (await confirmSheet({ title: 'Clear the conversation?', message: 'Your diary, weight and plan are not affected.', confirmLabel: 'Clear', danger: true })) { clearChat(ctx); toast('Conversation cleared.'); }
      } }, 'Clear the conversation')));
}

export function coachSections(ctx) {
  const c = ctx.state.prefs.coach;
  return [{ id: 'coach', group: 'You and your plan', title: 'Coach', sub: () => `${c.name || 'Coach'} · ${(TONES.find((t) => t.value === c.tone) || TONES[0]).label.toLowerCase()} tone${c.cloudAI ? ' · cloud voice on' : ''}`, icon: 'coach', render: coach }];
}
