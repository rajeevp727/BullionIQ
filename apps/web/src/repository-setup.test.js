import test from 'node:test';
import assert from 'node:assert/strict';
import { repositorySetup } from './repository-setup.js';

test('initial upload requires matching, freshly generated recovery material',()=>{
  const setup=repositorySetup();
  const create=entered=>setup.take({create:true,required:false,entered});
  assert.throws(()=>create('A'.repeat(43)+'='),/Generate/);
  const key=setup.generate();
  assert.throws(()=>create(key+'x'),/match/);
  assert.equal(create(' '+key+' '),key);
  assert.throws(()=>create(key),/Generate/);
});

test('switching modes or generating again invalidates previous setup keys',()=>{
  const setup=repositorySetup();
  const key=setup.generate();
  setup.generate();
  assert.throws(()=>setup.take({create:true,entered:key}),/match/);
  setup.clear();
  assert.throws(()=>setup.take({create:true,entered:key}),/Generate/);
});

test('reconnect accepts an existing key but cannot initialize a different file',()=>{
  const setup=repositorySetup();
  const key=setup.generate();
  assert.throws(()=>setup.take({required:true,create:true,entered:key}),/Reconnect/);
  assert.equal(setup.take({required:true,create:false,entered:key}),key);
  assert.throws(()=>setup.take({required:true,create:false,entered:' '}),/Enter/);
});
