const express = require('express');
const Chore = require('../models/Chore');
const HouseholdMembership = require('../models/HouseholdMembership');
const { requireHouseholdMembership } = require('../middleware/householdMembership');

// Mounted at /api/households/:householdId/chores
const router = express.Router({ mergeParams: true });

const OBJECT_ID = /^[a-f\d]{24}$/i;

router.use(requireHouseholdMembership);

class BadRequest extends Error {}

// Resolves to an id string, null (unassigned), or throws a 400 message.
async function resolveAssignee(householdId, value) {
  if (value === null || value === '') return null;
  if (typeof value !== 'string' || !OBJECT_ID.test(value)) {
    throw new BadRequest('Invalid assignedTo ID');
  }
  const membership = await HouseholdMembership.findOne({
    householdId,
    userId: value,
    status: 'active',
  });
  if (!membership) {
    throw new BadRequest('assignedTo must be a member of this household');
  }
  return value;
}

function parseTitle(title) {
  if (typeof title !== 'string' || !title.trim()) return null;
  return title.trim().substring(0, 100);
}

function parseDueDate(value) {
  if (value === null || value === '') return null;
  const date = new Date(value);
  return Number.isNaN(date.getTime()) ? undefined : date;
}

function applySchedule(fields, { dueDate, frequency }) {
  if (dueDate !== undefined) {
    fields.dueDate = parseDueDate(dueDate);
    if (fields.dueDate === undefined) return 'Invalid dueDate';
    if (!fields.dueDate) fields.frequency = 'once';
  }
  if (frequency !== undefined) {
    if (!['once', 'daily', 'weekly'].includes(frequency)) return 'Invalid frequency';
    if (frequency !== 'once' && !fields.dueDate) return 'Repeating chores require a due date';
    fields.frequency = frequency;
  }
}

function handleError(res, err, fallback) {
  if (err instanceof BadRequest) return res.status(400).json({ error: err.message });
  if (err.name === 'ValidationError' || err.name === 'CastError') {
    return res.status(400).json({ error: 'Invalid chore data' });
  }
  return res.status(500).json({ error: fallback });
}

function validChoreId(req, res) {
  if (!OBJECT_ID.test(req.params.choreId || '')) {
    res.status(400).json({ error: 'Invalid chore ID' });
    return false;
  }
  return true;
}

router.get('/', async (req, res) => {
  try {
    const chores = await Chore.find({ householdId: req.household._id })
      .sort({ createdAt: -1 })
      .populate('assignedTo', 'displayName');
    res.json(chores);
  } catch (err) {
    handleError(res, err, 'Failed to fetch chores');
  }
});

router.get('/:choreId', async (req, res) => {
  if (!validChoreId(req, res)) return;
  try {
    const chore = await Chore.findOne({
      _id: req.params.choreId,
      householdId: req.household._id,
    }).populate('assignedTo', 'displayName');
    if (!chore) return res.status(404).json({ error: 'Chore not found' });
    res.json(chore);
  } catch (err) {
    handleError(res, err, 'Failed to fetch chore');
  }
});

router.post('/', async (req, res) => {
  try {
    const title = parseTitle(req.body.title);
    if (!title) return res.status(400).json({ error: 'Title is required' });

    const fields = { title };
    if (req.body.description !== undefined) {
      fields.description = String(req.body.description).substring(0, 500);
    }
    const scheduleError = applySchedule(fields, req.body);
    if (scheduleError) return res.status(400).json({ error: scheduleError });
    if (req.body.assignedTo !== undefined) {
      fields.assignedTo = await resolveAssignee(req.household._id, req.body.assignedTo);
    }

    const chore = await Chore.create({ ...fields, householdId: req.household._id });
    const populated = await Chore.findOne({
      _id: chore._id,
      householdId: req.household._id,
    }).populate('assignedTo', 'displayName');
    res.status(201).json(populated);
  } catch (err) {
    handleError(res, err, 'Failed to create chore');
  }
});

router.post('/:choreId/reschedule', async (req, res) => {
  if (!validChoreId(req, res)) return;
  const expected = req.body?.expectedDueDate;
  const dueDate = typeof expected === 'string' && parseDueDate(expected);
  if (!dueDate) return res.status(400).json({ error: 'A valid expectedDueDate is required' });

  try {
    const scope = { _id: req.params.choreId, householdId: req.household._id };
    const chore = await Chore.findOne(scope);
    if (!chore) return res.status(404).json({ error: 'Chore not found' });
    const { frequency } = chore;
    if (!['daily', 'weekly'].includes(frequency)) {
      return res.status(409).json({ error: 'This chore is not recurring' });
    }
    const next = new Date(dueDate);
    next.setUTCDate(next.getUTCDate() + (frequency === 'weekly' ? 7 : 1));

    // Compare the displayed occurrence in the write itself so retries cannot skip a date.
    const updated = await Chore.findOneAndUpdate(
      { ...scope, dueDate, frequency, completed: false },
      { $set: { dueDate: next } },
      { new: true, runValidators: true }
    ).populate('assignedTo', 'displayName');
    if (!updated) return res.status(409).json({ error: 'This chore changed. Refresh before trying again.' });
    res.json(updated);
  } catch (err) {
    handleError(res, err, 'Failed to reschedule chore');
  }
});

router.put('/:choreId', async (req, res) => {
  if (!validChoreId(req, res)) return;
  try {
    const updates = {};

    if (req.body.title !== undefined) {
      const title = parseTitle(req.body.title);
      if (!title) return res.status(400).json({ error: 'Title cannot be empty' });
      updates.title = title;
    }
    if (req.body.description !== undefined) {
      updates.description = String(req.body.description).substring(0, 500);
    }
    const scheduleError = applySchedule(updates, req.body);
    if (scheduleError) return res.status(400).json({ error: scheduleError });
    if (req.body.assignedTo !== undefined) {
      updates.assignedTo = await resolveAssignee(req.household._id, req.body.assignedTo);
    }
    if (req.body.completed !== undefined) {
      updates.completed = Boolean(req.body.completed);
      updates.completedAt = updates.completed ? new Date() : null;
    }

    // householdId and every other field in the body are intentionally ignored.
    const updated = await Chore.findOneAndUpdate(
      { _id: req.params.choreId, householdId: req.household._id },
      { $set: updates },
      { new: true, runValidators: true }
    ).populate('assignedTo', 'displayName');

    if (!updated) return res.status(404).json({ error: 'Chore not found' });
    res.json(updated);
  } catch (err) {
    handleError(res, err, 'Failed to update chore');
  }
});

router.delete('/:choreId', async (req, res) => {
  if (!validChoreId(req, res)) return;
  try {
    const deleted = await Chore.findOneAndDelete({
      _id: req.params.choreId,
      householdId: req.household._id,
    });
    if (!deleted) return res.status(404).json({ error: 'Chore not found' });
    res.json({ message: 'Chore deleted' });
  } catch (err) {
    handleError(res, err, 'Failed to delete chore');
  }
});

module.exports = router;
