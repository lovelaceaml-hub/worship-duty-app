/* Little the sheep in empty states, loading and success moments. */
import test from 'node:test';
import assert from 'node:assert/strict';
import { SHEEP_POSES, sheepArt, sheepEmpty, sheepLoading, sheepNotice, poseFor, useSheepRenderer } from '../../app/ui/sheep-art.js';

test('every pose draws its own sheep, sized and labelled, with no text in the art', () => {
  assert.deepEqual(SHEEP_POSES, ['resting', 'looking', 'cheering', 'sleeping', 'confused']);
  for (const pose of SHEEP_POSES) {
    const markup = String(sheepArt(pose, { size: 48 }));
    assert.match(markup, new RegExp('data-sheep="' + pose + '"'));
    assert.match(markup, /--sheep-size:48px/);
    assert.match(markup, /aria-hidden="true"/);
    assert.doesNotMatch(markup.replace(/<[^>]*>/g, ''), /\S/, pose + ' has no text nodes');
  }
  assert.match(String(sheepArt('looking')), /class="sheep-dots"/);
  assert.equal((String(sheepArt('cheering')).match(/<path/g) || []).length >= 6, true);
  assert.match(String(sheepArt('sleeping')), /class="sheep-z"/);
  assert.match(String(sheepArt('confused')), /class="sheep-question"/);
  assert.match(String(sheepArt('nonsense')), /data-sheep="resting"/);
  const labelled = String(sheepArt('cheering', { label: 'Little <cheers>' }));
  assert.match(labelled, /role="img" aria-label="Little &lt;cheers&gt;"/);
  assert.match(String(sheepArt('resting', { size: 900 })), /--sheep-size:160px/);
});

test('sheepEmpty builds a compact block with an escaped title, body and pill', () => {
  const markup = String(sheepEmpty({ pose: 'sleeping', title: 'All caught up', body: 'Nothing <new>', action: { label: 'Refresh', act: 'feedback-refresh', data: { id: 'a"b' } } }));
  assert.match(markup, /class="empty sheep-empty"/);
  assert.match(markup, /data-sheep="sleeping"/);
  assert.match(markup, /--sheep-size:64px/);
  assert.match(markup, /<p class="sheep-empty-title">All caught up<\/p>/);
  assert.match(markup, /<p class="sheep-empty-body">Nothing &lt;new&gt;<\/p>/);
  assert.match(markup, /<button type="button" class="sheep-pill" data-act="feedback-refresh" data-id="a&quot;b">Refresh<\/button>/);
  assert.doesNotMatch(String(sheepEmpty({ title: 'x' })), /sheep-empty-body|sheep-empty-action/);
});

test('sheepLoading shows a looking sheep at 40px as a status', () => {
  const markup = String(sheepLoading('Loading feedback…'));
  assert.match(markup, /role="status"/);
  assert.match(markup, /data-sheep="looking"/);
  assert.match(markup, /--sheep-size:40px/);
  assert.match(markup, /<p>Loading feedback…<\/p>/);
});

test('an existing message keeps its words and gets a fitting pose', () => {
  assert.equal(poseFor('Loading the schedule…'), 'looking');
  assert.equal(poseFor('No services match your search.'), 'confused');
  assert.equal(poseFor('The song planner did not load. Check your connection and try again.'), 'confused');
  assert.equal(poseFor('Nothing new.'), 'sleeping');
  assert.equal(poseFor('No requests waiting.'), 'sleeping');
  assert.equal(poseFor('No members yet.'), 'resting');
  const split = String(sheepNotice('You have no upcoming duties. They show up here as soon as one is assigned to you.'));
  assert.match(split, /sheep-empty-title">You have no upcoming duties\.</);
  assert.match(split, /sheep-empty-body">They show up here as soon as one is assigned to you\.</);
  assert.match(String(sheepNotice('Loading the roster…')), /sheep-loading/);
});

test('another renderer, such as a Lottie player, can draw the sheep instead', () => {
  useSheepRenderer((pose, { size }) => `<i data-lottie="${pose}" data-size="${size}"></i>`);
  try {
    const markup = String(sheepArt('cheering', { size: 32 }));
    assert.match(markup, /data-sheep="cheering"/);
    assert.match(markup, /data-lottie="cheering" data-size="32"/);
    assert.doesNotMatch(markup, /<svg/);
  } finally {
    useSheepRenderer(null);
  }
  assert.match(String(sheepArt('cheering')), /<svg/);
});
