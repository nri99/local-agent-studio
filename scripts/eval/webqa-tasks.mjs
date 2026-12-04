// Web finding: short factual questions with one known answer, from OpenAI's SimpleQA (MIT license,
// https://openaipublic.blob.core.windows.net/simple-evals/simple_qa_test_set.csv): every 108th of its
// 4,326 questions, 40 in all, so anyone can rebuild the sample. They're hard on purpose (obscure facts
// a model won't know), so a right answer means the web search and reading found it.
// For comparison: Local Deep Research reports 91.2% on SimpleQA with the same 9B model (Qwen3.5-9B) and a
// paid search API (Serper), graded by a model; this set is graded by matching the known answer.
// Run: node scripts/eval/run.mjs --set webqa --label webqa-<name>   (the score goes into INTELLIGENCE.md)
const MONTHS = ['january', 'february', 'march', 'april', 'may', 'june', 'july', 'august', 'september', 'october', 'november', 'december'];
const fold = (s) => String(s).normalize('NFD').replace(/[̀-ͯ]/g, '').toLowerCase();
const month = (w) => MONTHS.findIndex((m) => m.startsWith(String(w).toLowerCase().slice(0, 3))) + 1;
const MON = '(jan(?:uary)?|feb(?:ruary)?|mar(?:ch)?|apr(?:il)?|may|june?|july?|aug(?:ust)?|sep(?:t(?:ember)?)?|oct(?:ober)?|nov(?:ember)?|dec(?:ember)?)\\.?';

// Dates written in a text: [{ d, m, y }] (d or m is 0 when not given).
function datesIn(text) {
  const t = fold(text);
  const out = [];
  for (const x of t.matchAll(new RegExp(`\\b(\\d{1,2})(?:st|nd|rd|th)?\\s+(?:of\\s+)?${MON},?\\s+(\\d{4})\\b`, 'g'))) out.push({ d: +x[1], m: month(x[2]), y: +x[3] });
  for (const x of t.matchAll(new RegExp(`\\b${MON}\\s+(\\d{1,2})(?:st|nd|rd|th)?,?\\s+(\\d{4})\\b`, 'g'))) out.push({ d: +x[2], m: month(x[1]), y: +x[3] });
  for (const x of t.matchAll(new RegExp(`\\b${MON},?\\s+(\\d{4})\\b`, 'g'))) out.push({ d: 0, m: month(x[1]), y: +x[2] });
  for (const x of t.matchAll(/\b(\d{4})-(\d\d)-(\d\d)\b/g)) out.push({ d: +x[3], m: +x[2], y: +x[1] });
  for (const x of t.matchAll(/(?<![\d,.$])(1\d{3}|20\d\d)(?![\d,])/g)) out.push({ d: 0, m: 0, y: +x[1] });
  return out;
}

// The known answer's words that carry it ("Liverpool FC" -> liverpool).
const GENERIC = new Set(['the', 'and', 'line', 'system', 'cultivation', 'fc', 'award']);
const core = (s) => fold(s).split(/[^a-z0-9]+/).filter((w) => w.length >= 3 && !GENERIC.has(w));

// Whether `answer` gives the known answer `gold` up front (its first 500 characters), and if not, whether
// it declined. A date must match in every part it has; a number as a number; words by their stems.
export function webqaGrade(answer, gold, type) {
  const lead = String(answer || '').replace(/[*_#`]/g, '').slice(0, 500);
  const declined = /\b(could ?n[o']t|unable to|was ?n[o']t able to|cannot|can't|did ?n[o']t) (find|locate|confirm|determine|verify|identify)|\bno (reliable |specific |clear )?(information|record|results?|answer)\b|\bnot (be )?found\b/i.test(lead);
  let correct;
  if (type === 'Date') {
    const found = datesIn(lead);
    correct = String(gold).split(/\s+[–-]\s+/).every((part) => {
      const g = datesIn(part).sort((a, b) => (b.d > 0) + (b.m > 0) - (a.d > 0) - (a.m > 0))[0];
      return !!g && found.some((f) => f.y === g.y && (!g.m || f.m === g.m) && (!g.d || f.d === g.d));
    });
  } else if (type === 'Number' && /^\$?[\d,]+(\.\d+)?$/.test(String(gold).trim())) {
    const n = String(gold).replace(/[$,\s]/g, '');
    // "three children" is 3 (graded wrong in the first run, 2026-10-30).
    const spelled = ['zero', 'one', 'two', 'three', 'four', 'five', 'six', 'seven', 'eight', 'nine', 'ten', 'eleven', 'twelve', 'thirteen', 'fourteen', 'fifteen', 'sixteen', 'seventeen', 'eighteen', 'nineteen', 'twenty'];
    correct = new RegExp(`\\b${spelled[Number(n)] || '\\0'}\\b`, 'i').test(lead) || [...lead.matchAll(/(?<![\d.])\$?(\d{1,3}(?:,\d{3})+|\d+)(\.\d+)?(?![\d])/g)].some((x) => `${x[1].replace(/,/g, '')}${x[2] || ''}` === n);
  } else {
    const have = fold(lead).split(/[^a-z0-9]+/);
    correct = core(gold).every((w) => have.some((h) => h.length >= 3 && h.slice(0, 6) === w.slice(0, 6) && (w.length > 6 || h.slice(0, w.length) === w)));
  }
  return { correct, declined: !correct && declined };
}

const result = (checks) => ({ pass: checks.every((c) => c[1]), checks: checks.map(([name, ok, info]) => `${ok ? 'ok  ' : 'FAIL'} ${name}${info ? ` (${info})` : ''}`) });

// [SimpleQA row, answer type, question, known answer]
const QUESTIONS = [
  [0, 'Person', 'Who received the IEEE Frank Rosenblatt Award in 2010?', 'Michio Sugeno'],
  [108, 'Other', 'Which award did Reza Aslan receive in 2014?', 'The Intersections International Award'],
  [216, 'Date', 'On which day, month, and year was Dolmar-Salzbrücke formed as a Verwaltungsgemeinschaft?', '1 January 2012'],
  [324, 'Number', 'How much money in US dollars did Howard Schultz donate to Barack Obama\'s campaign on October 24, 2008?', '$2,300'],
  [432, 'Number', 'Le Chatelier\'s thermoelectric pyrometer, as discussed in the 1900 report "Clays of New York, Their Properties and Uses," was considered accurate within how many degrees Fahrenheit?', '10'],
  [540, 'Date', 'In which month and year did 175 crews serve rotations at the Mars Desert Research Station over a period of sixteen years?', 'February 2017'],
  [648, 'Person', 'What was the first and last name of Margaret Bourchier, Countess of Bath\'s first child from her second marriage?', 'Jane Long'],
  [756, 'Date', 'In what year was Niels Erik Norlund awarded a Gold Medal for an essay on continued fractions?', '1907'],
  [864, 'Place', 'In which township was Max Vuyisile Sisulu born?', 'Soweto'],
  [972, 'Other', 'What color is the third stripe from the top of the aromantic pride flag created in 2014?', 'White'],
  [1080, 'Number', 'Which release of the software 7-Zip included the patch note, "7-Zip now can unpack DMG archives that use LZFSE compression method." with its release?', '18.01'],
  [1188, 'Other', 'What is the name of Helmut Lang\'s solo exhibition from 2016 in Dallas, Texas?', 'BURRY'],
  [1296, 'Other', 'Which Indian agriculture is known as Golden Zest?', 'Saffron Cultivation'],
  [1404, 'Date', 'On which day, month, and year was the paper "Tissue Engineering: The Challenges Ahead" by Robert Langer published?', 'April 1, 1999'],
  [1512, 'Date', 'Since what year has Jennifer Widom been a Fellow of the Association for Computing Machinery (ACM)?', '2005'],
  [1620, 'Other', 'What was Judy Reyes\' character\'s name in S1 E6 of "New York Undercover"?', 'Helena'],
  [1728, 'Date', 'In what year was the Kingston Symphony Association, a Canadian arts organization, formed?', '1963'],
  [1836, 'Date', 'On what day, month, and year was Anna Krzeptowska-Żebracka, a Polish cross-country skier, born?', '26 July 1938'],
  [1944, 'Date', 'On what day, month, and year was John Bramston appointed as a member of the Queensland Legislative Council?', 'July 3, 1863'],
  [2052, 'Person', 'What\'s the full name of the first female Finance Minister in Zambia?', 'Edith Zewelani Nawakwi'],
  [2160, 'Person', 'What are the name and surname of the man whom Rosa Bloch-Bollag, an activist and member of the Swiss Socialist Party, married?', 'Siegfried Bollag'],
  [2268, 'Date', 'On what day, month, and year was Motonori Matuyama born?', '25 October 1884'],
  [2376, 'Other', 'What one imported species was approved by the USDA and Canada in 2015 to be released in North America in an attempt to suppress invasive emerald ash borer populations?', 'Spathius galinae'],
  [2484, 'Other', 'Three years after joining Comme des Garçons, Junya Watanabe started designing which CdG line?', 'Tricot line'],
  [2592, 'Number', 'How many lamps did the original Cape Hatteras Lighthouse contain?', '18'],
  [2700, 'Other', 'What system did Thomas Edison begin to develop in 1874?', 'Multiplex telegraphic system'],
  [2808, 'Date', 'From which date, month, and year to which date, month, and year did the Indian politician Anant Geete serve as the Minister of Power in the Indian government?', 'August 26, 2002 – May 22, 2004'],
  [2916, 'Number', 'How many children did Admiral Charles Philip Snyder and Cornelia Lee Wolcott have?', '3'],
  [3024, 'Person', 'Who won the International Photography Awards\' "International Photographer of the Year" award in 2003?', 'Chris Frazer Smith'],
  [3132, 'Date', 'In which month and year was Sayyid Ghulam Muhiyuddin Ahmed bin Khairuddin Al Hussaini, a famous Indian politician, born?', 'November 1888'],
  [3240, 'Person', 'What was the surname of the recipient of the Nyholm Prize for Education in 1986-87?', 'Gardner'],
  [3348, 'Date', 'On which day, month, and year did Anna Catharina Bischoff die?', 'August 30, 1787'],
  [3456, 'Number', 'At the 2006 census, what was the population of Darrud, Iran?', '4,979'],
  [3564, 'Person', 'Which U.S. president was the last one to be born in the 18th century?', 'James Buchanan'],
  [3672, 'Other', 'What team came second in Group C in the 2018–19 UEFA Champions League?', 'Liverpool FC'],
  [3780, 'Person', 'Who was awarded the International Prize in Statistics in the year 2019?', 'Bradley Efron'],
  [3888, 'Place', 'In the 2020 case of Arthur J. Lomax v. Christina Ortiz-Marquez, in which state was Arthur Lomax a prison inmate at the time of the case?', 'Colorado'],
  [3996, 'Date', 'What year did Louise Bourgeois create "J\'y suis, j\'y reste"?', '1990'],
  [4104, 'Date', 'What were the year and month the US Food and Drug Administration (FDA) approved the first RSV vaccines?', 'May 2023'],
  [4212, 'Other', 'What watch company made the world\'s first computerized diver\'s watch?', 'Seiko'],
];

// Held out: every second question. The improvement loop (scripts/eval/guide.mjs) never sees how these went,
// so a rising score on them means Agent Studio got better at finding things, not at these 40 questions.
// The other 20 are the study set its fixes may come from. INTELLIGENCE.md shows both.
export const WEBQA_HELDOUT = new Set(QUESTIONS.filter((_, i) => i % 2 === 1).map(([n]) => `w-${n}`));

export const WEBQA_TASKS = QUESTIONS.map(([n, type, q, gold]) => ({
  id: `w-${n}`, role: 'general', timeoutMin: 10, setup() {}, heldOut: WEBQA_HELDOUT.has(`w-${n}`),
  task: `${q} Look it up on the web. Give the answer first, then the source.`,
  grade(ws, run) {
    const g = webqaGrade(run.answer, gold, type);
    return result([[`answer: ${gold}`, g.correct, g.declined ? 'not attempted' : '']]);
  },
}));
