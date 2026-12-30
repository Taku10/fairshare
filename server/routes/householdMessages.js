const express = require('express');
const ChatMessage = require('../models/ChatMessage');
const { validRelatedItem } = require('../utils/chatRelated');
const { requireHouseholdMembership } = require('../middleware/householdMembership');

// Mounted at /api/households/:householdId/messages
const router = express.Router({ mergeParams: true });

const MAX_TEXT = 2000;

router.use(requireHouseholdMembership);

router.get('/', async (req, res) => {
  try {
    // MongoDB matches null and missing values here. An explicit owner takes precedence.
    const messages = await ChatMessage.find({
      $or: [
        { householdId: req.household._id },
        { householdId: null, roomId: req.household._id },
      ],
    })
      .sort({ createdAt: 1, _id: 1 })
      .populate('sender', 'displayName profilePicture')
      .lean();
    res.json(messages);
  } catch {
    res.status(500).json({ error: 'Failed to fetch messages' });
  }
});

router.post('/', async (req, res) => {
  try {
    const { text, relatedType, relatedId } = req.body;
    if (typeof text !== 'string' || !text.trim()) {
      return res.status(400).json({ error: 'Text is required' });
    }

    if (!(await validRelatedItem(req.household._id, relatedType, relatedId))) {
      return res.status(400).json({ error: 'Invalid related item' });
    }

    const message = await ChatMessage.create({
      householdId: req.household._id,
      sender: req.user.roommateId,
      text: text.trim().substring(0, MAX_TEXT),
      relatedType: relatedType ?? null,
      relatedId: relatedId ?? null,
    });
    const populated = await message.populate('sender', 'displayName profilePicture');
    res.status(201).json(populated);
  } catch (err) {
    if (err.name === 'ValidationError' || err.name === 'CastError') {
      return res.status(400).json({ error: 'Invalid message' });
    }
    res.status(500).json({ error: 'Failed to create message' });
  }
});

module.exports = router;
