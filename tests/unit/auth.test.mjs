import test from 'node:test';
import assert from 'node:assert/strict';
import { validPassword } from '../../offline/auth-utils.js';
test('password policy requires length, uppercase, lowercase, digits and symbols',()=>{
  for(const value of ['','Ab1!','abcdefgh','abcdefg1!','ABCDEFG1!','Abcdefgh!','Abcdefg1','Abcdefg1 ']) assert.equal(validPassword(value),false,value);
  assert.equal(validPassword('Abcdef1!'),true);
});
