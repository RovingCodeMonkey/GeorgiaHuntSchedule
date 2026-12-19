import assert from 'node:assert/strict';
import { test } from 'node:test';
import { childStdio, parseArgs, quoteArg } from './with-ports.mjs';

test('on Windows the command gets no console input, so Ctrl+C leaves no batch prompt waiting', () => {
  assert.deepEqual(childStdio('win32'), ['ignore', 'inherit', 'inherit']);
});

test('elsewhere the command shares the terminal', () => {
  assert.equal(childStdio('linux'), 'inherit');
  assert.equal(childStdio('darwin'), 'inherit');
});

test('parseArgs splits port names from the command', () => {
  assert.deepEqual(parseArgs(['--ports', 'api,web', '--', 'npm', 'run', 'dev']), {
    names: ['api', 'web'],
    command: ['npm', 'run', 'dev'],
  });
  assert.throws(() => parseArgs(['--ports', 'nope', '--', 'x']), /Unknown port name nope/);
  assert.throws(() => parseArgs(['--ports', 'api', '--']), /No command given/);
});

test('quoteArg leaves plain words alone and quotes the rest for the shell', () => {
  assert.equal(quoteArg('npm'), 'npm');
  assert.equal(quoteArg('npm run dev -w API', 'win32'), '"npm run dev -w API"');
  assert.equal(quoteArg("it's", 'linux'), `'it'\\''s'`);
});
