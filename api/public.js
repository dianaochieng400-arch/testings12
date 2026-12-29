// Public pages and small public answers in one function: country, Firebase settings script, link check, ads.txt, article pages.
const H = { country: require('../lib/handlers/country'), fbconfig: require('../lib/handlers/fbconfig'), linkcheck: require('../lib/handlers/linkcheck'), adstxt: require('../lib/handlers/adstxt'), article: require('../lib/handlers/article') };
module.exports = (req, res) => {
  const h = H[String((req.query && req.query.fn) || '')];
  if (!h) return res.status(404).send('Not found');
  return h(req, res);
};
