'use strict';

const test = require('node:test');
const assert = require('node:assert/strict');
const { createPlannerOpenAi, MODEL } = require('../planner-openai');

const schema = {
  type: 'object', properties: { answer: { type: 'string' } },
  required: ['answer'], additionalProperties: false
};
const completed = {
  status: 'completed',
  output: [
    { type: 'reasoning', summary: [] },
    { type: 'message', role: 'assistant', content: [{ type: 'output_text', text: '{"answer":"Saturday morning."}' }] }
  ]
};

test('sends a bounded, server-authenticated Responses request with strict JSON and no stored response', async () => {
  const adapter = createPlannerOpenAi({
    getKey: () => 'sk-fixture-transport',
    fetchResponse: async (url, request) => {
      assert.equal(url, 'https://api.openai.com/v1/responses');
      assert.equal(request.headers.Authorization, 'Bearer sk-fixture-transport');
      assert.equal(request.method, 'POST');
      assert.ok(request.signal instanceof AbortSignal);
      const body = JSON.parse(request.body);
      assert.equal(body.model, MODEL);
      assert.equal(body.store, false);
      assert.equal(body.max_output_tokens, 2048);
      assert.deepEqual(body.text.format, { type: 'json_schema', name: 'schedule_answer', strict: true, schema });
      assert.deepEqual(body.input, [{ role: 'user', content: [{ type: 'input_text', text: 'Fictional schedule facts.' }] }]);
      return Response.json(completed);
    }
  });
  assert.deepEqual(await adapter([{ text: 'Fictional schedule facts.' }], 'Answer about this schedule.', schema), { answer: 'Saturday morning.' });
});

test('ships inline image input at high detail and handles API failures without leaking provider content', async () => {
  let status = 429;
  const adapter = createPlannerOpenAi({
    getKey: () => 'sk-fixture-transport',
    fetchResponse: async (_url, request) => {
      const body = JSON.parse(request.body);
      assert.equal(body.max_output_tokens, 8192);
      assert.deepEqual(body.input[0].content[0], {
        type: 'input_image', detail: 'high', image_url: 'data:image/png;base64,abcd'
      });
      if (status === 200) return Response.json({ status: 'incomplete' });
      return Response.json({ error: { code: 'insufficient_quota', message: 'sensitive provider details' } }, { status });
    }
  });
  const run = () => adapter([{ inlineData: { mimeType: 'image/png', data: 'abcd' } }], 'Transcribe.', schema);
  await assert.rejects(run(), { details: { reason: 'assistant-openai-billing' } });
  status = 401;
  await assert.rejects(run(), { details: { reason: 'assistant-openai-access' } });
  status = 200;
  await assert.rejects(run(), { details: { reason: 'assistant-unavailable' } });
});

test('missing credential reports setup required before calling OpenAI', async () => {
  const adapter = createPlannerOpenAi({ getKey: () => '', fetchResponse: () => assert.fail('Readiness tests cannot call OpenAI without a key') });
  await assert.rejects(adapter([{ text: 'test' }], 'answer', schema), { details: { reason: 'assistant-key-missing' } });
});
