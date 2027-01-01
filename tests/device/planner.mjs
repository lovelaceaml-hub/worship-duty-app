import { createRequire } from 'node:module';
const require = createRequire(import.meta.url);
const { createPlannerAssistant } = require('../../functions/planner-assistant.js');
const { memoryDb } = require('../../functions/test/memory-db.js');
const none = { person: '', date: '', service: '', duty: '' };
/* A stand-in for the model, by the words of the question. */
const ai = async (parts, _prompt, _schema, lookups) => {
  const { question } = JSON.parse(parts.at(-1).text);
  if (/replace me\b/.test(question)) {
    const found = await lookups.run('find_replacements', { ...none, person: 'me', date: '2026-07-18' });
    return { action: 'answer', answer: found.noDuty || found.duties[0].notAllowed || 'These people can take it.' };
  }
  if (/replace/i.test(question)) {
    const found = await lookups.run('find_replacements', { ...none, date: '2026-07-18', service: 'Morning', duty: 'Usher Door' });
    return { action: 'answer', answer: found.duties[0].bestFirst[0].split(' · ')[0] + ' serves least lately.' };
  }
  if (/away/i.test(question)) return { action: 'availability', answer: '', dates: ['2026-07-25', '2026-08-01'], availability: 'unavailable', service: '' };
  return { action: 'answer', answer: 'Hello.' };
};
export async function planner({ payload, docs, who }) {
  try { return { data: await createPlannerAssistant({ db: memoryDb(docs, { live: true }), now: () => Date.parse('2026-07-07T19:00:00Z'), ai, fetchSongs: async () => { throw new Error('offline'); } })({ auth: { uid: 'member:' + who, memberName: who }, data: payload }) }; }
  catch (error) { return { error: { code: error.code, message: error.message, details: error.details } }; }
}
