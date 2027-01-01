'use strict';

const { refusal } = require('./refusals');

const MODEL = 'gpt-6-luna';
const URL = 'https://api.openai.com/v1/responses';
// One question: at most this many calls to the model and this many lookups,
// all inside the time the callable has.
const MAX_CALLS = 5;
const MAX_LOOKUPS = 12;
const QUESTION_MS = 100_000;

/* `lookups` ({ tools, run }) lets the model ask for what a question needs
   before it answers: each call's lookups are run here and sent back. Without
   it there is one call, as for reading a file. `log` gets the token counts
   and lookup names of each request, never a question, an answer or a name. */
function createPlannerOpenAi({ getKey, fetchResponse = globalThis.fetch, log = () => {} }) {
  return async (parts, instructions, schema, lookups = null) => {
    const apiKey = getKey();
    if (!apiKey) throw refusal('failed-precondition', 'assistant-key-missing', 'OpenAI is not connected for this planner yet.');

    // A photo, a PDF or a table to read, rather than a question to answer.
    const reading = parts.some(part => part.inlineData || part.table);
    const content = parts.map(({ inlineData, table, text }) => {
      if (!inlineData) return { type: 'input_text', text: table || text };
      const data = 'data:' + inlineData.mimeType + ';base64,' + inlineData.data;
      return inlineData.mimeType === 'application/pdf'
        ? { type: 'input_file', filename: 'schedule.pdf', file_data: data, detail: 'high' }
        : { type: 'input_image', image_url: data, detail: 'high' };
    });

    const started = Date.now();
    const input = [{ role: 'user', content }];
    const used = { refused: false, status: 0, calls: 0, lookups: [], input: 0, cached: 0, output: 0 };
    /* One call to the model; its whole output. */
    const send = async (mayLookUp, tools = lookups?.tools) => {
      used.calls++;
      const limit = reading ? 100_000 : Math.max(5_000, Math.min(45_000, started + QUESTION_MS - Date.now()));
      const response = await fetchResponse(URL, {
        method: 'POST',
        headers: { Authorization: 'Bearer ' + apiKey, 'Content-Type': 'application/json' },
        signal: AbortSignal.timeout(limit),
        body: JSON.stringify({
          model: MODEL,
          instructions,
          input,
          store: false,
          reasoning: { effort: 'low' },
          max_output_tokens: reading ? 24_000 : tools ? 4096 : 2048,
          ...(tools ? { tools, tool_choice: mayLookUp ? 'auto' : 'none', include: ['reasoning.encrypted_content'] } : {}),
          text: { format: { type: 'json_schema', name: reading ? 'schedule_transcription' : 'schedule_answer', strict: true, schema } }
        })
      });
      used.status = response.status;
      if (response.status === 401 || response.status === 403) {
        throw refusal('failed-precondition', 'assistant-openai-access', 'OpenAI rejected the project key or model access. Check the project key permissions.');
      }
      if (response.status === 429) {
        const body = await response.json().catch(() => null);
        if (['insufficient_quota', 'billing_hard_limit_reached'].includes(body?.error?.code)) {
          throw refusal('resource-exhausted', 'assistant-openai-billing', 'OpenAI reports insufficient credits or a project billing limit. Check API billing.');
        }
        throw refusal('resource-exhausted', 'assistant-openai-rate', 'OpenAI is rate limited. Wait a moment and try again.');
      }
      if (response.status === 400 && reading) {
        throw refusal('failed-precondition', 'assistant-openai-file', 'Little could not open that file. Try a screenshot of the schedule.');
      }
      // Should the lookups themselves be refused, answer from the month given.
      if (response.status === 400 && tools && used.calls === 1) { used.refused = true; return send(false, null); }
      if (!response.ok) throw new Error('OpenAI request failed');
      const output = await response.json();
      used.input += Number(output.usage?.input_tokens) || 0;
      used.cached += Number(output.usage?.input_tokens_details?.cached_tokens) || 0;
      used.output += Number(output.usage?.output_tokens) || 0;
      if (reading && output.status === 'incomplete' && output.incomplete_details?.reason === 'max_output_tokens') {
        throw refusal('invalid-argument', 'assistant-openai-long', 'That is more than Little can read at once. Send one month or one department at a time.');
      }
      if (output.status !== 'completed') throw new Error('OpenAI did not complete the response');
      return output.output || [];
    };

    try {
      let output = await send(true);
      while (lookups) {
        const wanted = output.filter(item => item.type === 'function_call');
        if (!wanted.length || used.calls >= MAX_CALLS) break;
        // Nothing is stored at OpenAI, so its own output goes back with the results.
        input.push(...output);
        input.push(...await Promise.all(wanted.map(async item => {
          let result = { problem: 'No more lookups for this question. Answer from what you have and say what you could not check.' };
          if (used.lookups.length < MAX_LOOKUPS) {
            used.lookups.push(lookups.tools.some(tool => tool.name === item.name) ? item.name : 'unknown');
            let args = null;
            try { args = JSON.parse(item.arguments); } catch (_error) { /* said below */ }
            result = args ? await lookups.run(item.name, args) : { problem: 'The arguments were not valid JSON.' };
          }
          return { type: 'function_call_output', call_id: item.call_id, output: JSON.stringify(result) };
        })));
        output = await send(used.calls < MAX_CALLS - 1 && used.lookups.length < MAX_LOOKUPS && Date.now() - started < QUESTION_MS / 2);
      }
      const messages = output.filter(item => item.type === 'message' && item.role === 'assistant');
      const textOutput = messages.flatMap(item => item.content).filter(part => part?.type === 'output_text').map(part => part.text).join('');
      return JSON.parse(textOutput);
    } catch (error) {
      if (error?.details?.reason?.startsWith('assistant-openai-')) throw error;
      // Upstream errors can contain parts of a question or image.
      throw refusal('unavailable', 'assistant-unavailable', 'AI is temporarily unavailable. Use Fill empty duties or paste a sheet range.');
    } finally {
      log({ model: MODEL, kind: reading ? 'file' : 'question', status: used.status, calls: used.calls, lookups: used.lookups, ...(used.refused ? { lookupsRefused: true } : {}), inputTokens: used.input, cachedTokens: used.cached,
        outputTokens: used.output, ms: Date.now() - started });
    }
  };
}

module.exports = { createPlannerOpenAi, MODEL, MAX_CALLS, MAX_LOOKUPS };
