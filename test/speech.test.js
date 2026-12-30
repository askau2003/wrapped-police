import assert from 'node:assert/strict';
import { EventEmitter } from 'node:events';
import { test } from 'node:test';
import { config } from '../src/config.js';
import { onSpeech } from '../src/speech.js';

function setup(t) {
  t.mock.timers.enable({ apis: ['setTimeout'] });
  const speaking = new EventEmitter();
  const heard = [];
  onSpeech(speaking, (userId) => heard.push(userId));
  return { speaking, heard, tick: (ms) => t.mock.timers.tick(ms) };
}

test('short noises never count as speech, however many there are', (t) => {
  const { speaking, heard, tick } = setup(t);
  for (let i = 0; i < 20; i++) {
    speaking.emit('start', 'a');
    tick(config.minSpeechMs - 1);
    speaking.emit('end', 'a');
    tick(50);
  }
  assert.deepEqual(heard, []);
});

test('sustained sound counts once, and members do not affect each other', (t) => {
  const { speaking, heard, tick } = setup(t);
  speaking.emit('start', 'a');
  speaking.emit('start', 'b');
  tick(100);
  speaking.emit('end', 'b');
  tick(config.minSpeechMs * 3);
  speaking.emit('end', 'a');
  assert.deepEqual(heard, ['a']);
});
