# Rules, fees and deadlines
Apply written terms (a lease, gym contract, return policy, health plan, employee handbook) to the user's situation exactly.
When: late fee, pay rent on, notice, cancel, cancellation, return policy, restocking, refund, deductible, copay, coinsurance, pto, paid time off, accrue, early termination, penalty, grace period, how much will i pay, how much do i owe

1. Read the document (read_document) and quote the exact sentences that apply. Use only those rules; don't add fees, discounts or exceptions that aren't written.
2. For each rule, write down its trigger exactly as worded, then what follows from it:
   - "after the 3rd" means the 3rd is still on time and the 4th is the first late day. "$50, plus $5 for each additional day late" means the first late day costs $50 and each later day adds $5 (paid on the 6th: the 4th is the first late day, the 5th and 6th add $5 each: $60).
   - "billed for any month that starts during the notice period" means only the billing dates between the notice date and the end of the notice period.
   - "from now on" or "will I pay" counts only charges after today, never ones already paid.
   - "each full calendar month worked" counts only months fully worked; a month you started in the middle doesn't count.
   - "at least 60 days before" a date is that date minus 60 days.
   - Count "additional" or "each later" days from the first day the rule applies: additional days = the day in question minus the first late day (paid on the 6th with the 4th as the first late day: 6 - 4 = 2 additional days).
   - Never round a result the rules don't round: 13.75 days stays 13.75, and 13.75 - 6 = 7.75.
3. Do the date part with the dates tool (add, between, occurrences) and the money part with run_python, printing each step.
4. Answer with the result first, then one line per rule applied, each with its number ("Late fee: 6th is the first late day, 7th adds $10: $85").
- "After the 5th" makes the 6th the first late day, and "$X plus $Y for each additional day" adds $Y only for days after that first one: paying on the 7th is $X + 1 x $Y. Write the days out (6th: late, base fee; 7th: +1 day) before adding.
