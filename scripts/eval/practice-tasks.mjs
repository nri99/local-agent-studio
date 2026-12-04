// Practice tasks: everyday requests from many kinds of people and places, run when the PC is idle
// (scripts/eval/autopilot.mjs --practice) to find what Agent Studio still gets wrong. They aren't
// graded lessons: the run's own verdict (clean / fixed itself / problem), its tool errors and the
// mistakes its checks caught go into data/improve-queue.json, and the worst become fixes and lessons.
// Kept general on purpose (the owner, 2026-10-29: tools must work for anyone, not one person's
// questions). Add tasks freely; ids must stay unique. Dates are written relative to today.
export const PRACTICE_TASKS = [
  // Deals and shopping
  { id: 'p-tv-deal', task: 'Find the best price on a 55-inch 4K TV from a well-known brand at big US stores right now, with links.' },
  { id: 'p-diapers', task: 'Where are size 4 diapers cheapest per diaper this week near ZIP 85016? Compare the big stores.' },
  { id: 'p-running-shoes', task: 'Find a pair of Brooks Ghost running shoes in men\'s size 11 wide that is in stock and cheapest.' },
  { id: 'p-grocery-budget', task: 'Plan a week of dinners for two under $60 using this week\'s grocery sales near ZIP 30318.' },
  { id: 'p-phone-plans', task: 'Compare the cheapest phone plans for 2 lines with at least 10 GB of data each, total per year with fees.' },
  { id: 'p-car-insurance', task: 'What are typical ways to lower car insurance for a 30-year-old driver in Texas, and which discounts are most common?' },
  // Travel
  { id: 'p-hotel-denver', task: 'Find a hotel in Denver, Colorado for 2 adults, three nights starting four weeks from Friday, under $150 a night with good reviews.' },
  { id: 'p-flight-chi', task: 'Find the cheapest round-trip flight from Atlanta to Chicago for the second weekend of next month.' },
  { id: 'p-weekend-trip', task: 'Plan a 2-day weekend in Asheville, North Carolina for a couple who likes hiking and food: places, times, drive times.' },
  { id: 'p-car-rental', task: 'Cheapest rental car at Orlando airport (MCO) for 5 days starting three weeks from Monday, for a 22-year-old driver.' },
  { id: 'p-airbnb-lake', task: 'Find a whole-place Airbnb near Lake Tahoe for 4 adults, 2 nights next month, cheapest total with tax.' },
  // Jobs and career
  { id: 'p-nurse-jobs', task: 'Find registered nurse jobs in Phoenix, Arizona that hire new graduates, with links to apply.' },
  { id: 'p-remote-data', task: 'Find remote entry-level data analyst jobs in the US that don\'t require a degree in computer science.' },
  { id: 'p-teacher-salary', task: 'What do first-year public school teachers earn in Ohio, and how does it compare with Indiana?' },
  { id: 'p-resume-tip', task: 'Write three strong resume bullet points for a cashier who trained new hires and handled the store\'s cash counts.' },
  // Money
  { id: 'p-car-loan', task: 'What is the monthly payment on a $28,000 car loan at 7.5% for 5 years, and how much interest in total?' },
  { id: 'p-savings-goal', task: 'How much do I need to save each month to have $10,000 in 3 years if savings earn 4% a year?' },
  { id: 'p-split-bill', task: 'Split a $187.40 dinner bill among 5 people with 8.25% tax and an 18% tip on the pre-tax amount.' },
  { id: 'p-rent-vs-buy', task: 'Explain the main costs to compare when deciding between renting at $1,600 a month or buying a $280,000 home.' },
  { id: 'p-gym-compare', task: 'Compare the true yearly cost of three gym chains near Columbus, Ohio including sign-up and annual fees.' },
  // Dates and planning
  { id: 'p-holidays', task: 'Which US federal holidays fall on a Monday next year? List the dates.' },
  { id: 'p-notice', task: 'My lease says 60 days\' notice. If I want to move out on the last day of the month four months from now, by what date must I give notice?' },
  { id: 'p-meeting-time', task: 'If it is 3 PM in New York, what time is it in Tokyo, London and Los Angeles?' },
  // Local and services
  { id: 'p-dentist', task: 'Find three well-reviewed dentists near downtown Seattle that are open on Saturdays, with phone numbers.' },
  { id: 'p-oil-change', task: 'Where can I get the cheapest full synthetic oil change near ZIP 75201? Include prices and links.' },
  { id: 'p-vet-emergency', task: 'Find 24-hour emergency vet clinics in Minneapolis with their addresses and phone numbers.' },
  { id: 'p-dmv', task: 'What documents do I need to get a REAL ID at the DMV in Georgia?' },
  // Health and home
  { id: 'p-ibuprofen', task: 'What is the maximum daily dose of over-the-counter ibuprofen for an adult, according to the label?' },
  { id: 'p-recall-check', task: 'Are there any recent recalls on baby car seats or strollers? Summarize with sources.' },
  { id: 'p-weather-trip', task: 'What will the weather be like in Boston this weekend, and should I pack a rain jacket?' },
  { id: 'p-energy-bill', task: 'Give five practical ways to lower a winter electric bill in a two-bedroom apartment, with rough savings.' },
  // Research and writing
  { id: 'p-news-summary', task: 'Summarize the most important US news story today in five sentences with sources.' },
  { id: 'p-compare-laptops', task: 'Compare two popular laptops under $800 for a college student: battery life, weight, price, with sources.' },
  { id: 'p-email-draft', task: 'Draft a polite email to a landlord asking for a broken dishwasher to be repaired within a week.' },
  { id: 'p-explain-tax', task: 'Explain in plain language what a W-4 form does and when someone should update it.' },
  { id: 'p-recipe-scale', task: 'Convert a recipe that serves 4 (2 cups flour, 1.5 cups milk, 3 eggs) to serve 10, and give grams for the flour.' },
  // Computer help
  { id: 'p-pc-slow', task: 'My computer feels slow. Check what is using the most memory and CPU right now and suggest safe fixes.' },
  { id: 'p-disk-space', task: 'Which folders are using the most disk space on this computer? Suggest what is safe to clean up.' },
  { id: 'p-wifi', task: 'Explain step by step how to find out why my home Wi-Fi drops every evening.' },
  { id: 'p-backup', task: 'What is a simple, reliable way to back up family photos from a Windows PC, free or cheap?' },
];
