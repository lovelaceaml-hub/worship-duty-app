'use strict';

const { refusal } = require('./refusals');

const MODEL = 'gpt-6-luna';
const URL = 'https://api.openai.com/v1/responses';

function createPlannerOpenAi({ getKey, fetchResponse = globalThis.fetch }) {
  return async (parts, instructions, schema) => {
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

    try {
      const response = await fetchResponse(URL, {
        method: 'POST',
        headers: { Authorization: 'Bearer ' + apiKey, 'Content-Type': 'application/json' },
        signal: AbortSignal.timeout(reading ? 100_000 : 45_000),
        body: JSON.stringify({
          model: MODEL,
          instructions,
          input: [{ role: 'user', content }],
          store: false,
          reasoning: { effort: 'low' },
          max_output_tokens: reading ? 24_000 : 2048,
          text: { format: { type: 'json_schema', name: reading ? 'schedule_transcription' : 'schedule_answer', strict: true, schema } }
        })
      });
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
      if (!response.ok) throw new Error('OpenAI request failed');
      const output = await response.json();
      if (reading && output.status === 'incomplete' && output.incomplete_details?.reason === 'max_output_tokens') {
        throw refusal('invalid-argument', 'assistant-openai-long', 'That is more than Little can read at once. Send one month or one department at a time.');
      }
      if (output.status !== 'completed') throw new Error('OpenAI did not complete the response');
      const messages = (output.output || []).filter(item => item.type === 'message' && item.role === 'assistant');
      const textOutput = messages.flatMap(item => item.content).filter(part => part?.type === 'output_text').map(part => part.text).join('');
      return JSON.parse(textOutput);
    } catch (error) {
      if (error?.details?.reason?.startsWith('assistant-openai-')) throw error;
      // Upstream errors can contain parts of a question or image.
      throw refusal('unavailable', 'assistant-unavailable', 'AI is temporarily unavailable. Use Fill empty duties or paste a sheet range.');
    }
  };
}

module.exports = { createPlannerOpenAi, MODEL };
