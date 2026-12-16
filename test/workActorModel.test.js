const { test } = require('node:test');
const assert = require('node:assert/strict');
const mongoose = require('mongoose');
const User = require('../src/models/User.model').Schema;
const Freelancer = require('../src/models/Freelancer/Freelancer.model').Schema;
const workflow = require('../src/services/workWorkflow.service');

test('freelancer work authorization uses real Mongoose query exports with selection and session', async () => {
  const userId = new mongoose.Types.ObjectId();
  const freelancerId = new mongoose.Types.ObjectId();
  const session = { regressionSession: true };
  const originalUserFind = User.findById;
  const originalProfileFind = Freelancer.findOne;
  let status = 'ACTIVE',tokenVersion=0;
  let accountReads = 0;
  try {
    // Keep actual Mongoose queries; replace only execution to avoid a database write or connection.
    User.findById = function (value) {
      const query = originalUserFind.call(this, value);
      query.exec = async () => {
        accountReads += 1;
        assert.equal(String(query.getQuery()._id), String(userId));
        assert.deepEqual(query.projection(), { status: 1, tokenVersion: 1 });
        assert.equal(query.getOptions().session, session);
        return { _id: userId, status,tokenVersion };
      };
      return query;
    };
    Freelancer.findOne = function (filter) {
      const query = originalProfileFind.call(this, filter);
      query.exec = async () => {
        assert.equal(String(query.getQuery().userId), String(userId));
        assert.equal(query.getOptions().session, session);
        return { _id: freelancerId, userId };
      };
      return query;
    };
    const actor = await workflow.actor({ id: String(userId), role: 'FREELANCER' }, session);
    assert.equal(String(actor.freelancerId), String(freelancerId));
    assert.equal(actor.role, 'FREELANCER');
    tokenVersion=1;
    await assert.rejects(workflow.actor({id:String(userId),role:'FREELANCER',tokenVersion:0},session),error=>error.status===401);
    status = 'SUSPENDED';
    await assert.rejects(workflow.actor({ id: String(userId), role: 'FREELANCER' }, session), error => error.status === 403);
    assert.equal(accountReads, 3);
  } finally {
    User.findById = originalUserFind;
    Freelancer.findOne = originalProfileFind;
  }
});
