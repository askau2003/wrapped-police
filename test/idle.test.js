import assert from 'node:assert/strict';
import { test } from 'node:test';
import { ChannelType, Collection } from 'discord.js';
import { pickChannel } from '../src/idle.js';

function guildWith(counts) {
  const guild = { id: 'g', afkChannelId: null, channels: { cache: new Collection() } };
  for (const [id, count] of Object.entries(counts)) {
    const members = new Collection();
    for (let i = 0; i < count; i++) {
      const userId = `${id}${i}`;
      members.set(userId, { id: userId, user: { bot: false }, roles: { cache: new Collection() } });
    }
    guild.channels.cache.set(id, { id, guild, type: ChannelType.GuildVoice, joinable: true, members });
  }
  return guild;
}

test('stays in the current channel on a tie', () => {
  const guild = guildWith({ a: 2, b: 2, c: 2 });
  for (const id of ['a', 'b', 'c']) assert.equal(pickChannel(guild, id).id, id);
});

test('moves when another channel is busier', () => {
  assert.equal(pickChannel(guildWith({ a: 3, b: 2 }), 'b').id, 'a');
  assert.equal(pickChannel(guildWith({ a: 2, b: 3 }), 'a').id, 'b');
});

test('picks the busiest channel when not connected, and none when all are empty', () => {
  assert.equal(pickChannel(guildWith({ a: 1, b: 2 }), undefined).id, 'b');
  assert.equal(pickChannel(guildWith({ a: 0, b: 0 }), 'b'), null);
});
