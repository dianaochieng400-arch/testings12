// Go AI actions in one function: keyword research and paraphrasing.
const H = { keywords: require('../lib/handlers/keywords'), paraphrase: require('../lib/handlers/paraphrase') };
module.exports = (req, res) => {
  const h = H[String((req.query && req.query.fn) || '')];
  if (!h) return res.status(404).json({ error: 'Not found' });
  return h(req, res);
};
