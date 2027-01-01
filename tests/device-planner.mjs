import { createRequire } from 'node:module';
const require = createRequire(import.meta.url);
const { createPlannerAssistant } = require('../functions/planner-assistant.js');
const { memoryDb } = require('../functions/test/memory-db.js');
const refusal = Object.assign(new Error('That Google file is private, so Little can’t open it.'), { code: 'failed-precondition', details: { reason: 'link-private' } });
const song = (date, service, songNumber, songTitle) => ({ date, service, songNumber, songTitle });
const SONGS = { documentType: 'songs', documentNote: '', sourceMonth: '2026-07', rows: [], items: [song('7/18', 'M', '001', 'Holy and Honorable Day'), song('7/18', 'A', '-', 'A Song Without a Number'), song('7/18', 'E', 'App 39', 'A Made Up Song'), song('7/24', 'A', 'App 7', 'A Made Up Feast Song')] };
const ai = async (parts, _instructions, schema) => !schema.properties.items
  ? { answer: 'The review is below.', action: JSON.parse(parts.at(-1).text).attachedFile ? 'useFile' : 'answer', requestNote: '' }
  : parts.some(p => p.inlineData?.mimeType === 'image/png') ? SONGS : parts.some(p => p.inlineData?.mimeType === 'application/pdf')
  ? { documentType: 'duties', documentNote: 'The bottom row is too blurry to read.', sourceMonth: '2026-08', items: [], rows: [{ date: '8/1', service: 'Morning', duty: 'Usher Front', memberName: 'S. Leah' }] }
  : { documentType: 'duties', documentNote: '', sourceMonth: '2026-07', items: [], rows: [{ date: '7/18', service: 'Afternoon', duty: 'Usher Front', memberName: 'S. Leah' }, { date: '7/18', service: 'Afternoon', duty: 'Usher Back', memberName: '' }] };
const readLink = async url => { if (url.includes('drive.google.com')) throw refusal;
  return { name: 'July.csv', mimeType: 'text/csv', data: Buffer.from('Date,Service,Usher Back\n7/18/2026,Morning,S. Esther\n7/18/2026,Afternoon,S. Leah').toString('base64') }; };
export async function planner({ payload, docs, who = 'S. Grace' }) {
  try { return { data: await createPlannerAssistant({ db: memoryDb(docs, { live: true }), now: () => Date.parse('2026-07-07T19:00:00Z'), ai, readLink, fetchSongs: async () => { throw new Error('offline'); } })({ auth: { uid: 'member:' + who, memberName: who }, data: payload }) }; }
  catch (error) { return { error: { code: error.code, message: error.message, details: error.details } }; }
}
