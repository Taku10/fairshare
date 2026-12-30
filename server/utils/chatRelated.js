const Chore = require('../models/Chore');
const Expense = require('../models/Expense');

const OBJECT_ID = /^[a-f\d]{24}$/i;

async function validRelatedItem(householdId, relatedType, relatedId) {
  if (relatedType == null && relatedId == null) return true;
  if (typeof relatedId !== 'string' || !OBJECT_ID.test(relatedId)) return false;
  if (relatedType !== 'chore' && relatedType !== 'expense') return false;

  const Model = relatedType === 'chore' ? Chore : Expense;
  return Boolean(await Model.findOne({ _id: relatedId, householdId }, '_id'));
}

module.exports = { validRelatedItem };
