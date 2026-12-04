# Get started
Get to know a new user and set Agent Studio up for their life: memory, records, email, briefing.

1. Call update_plan with: about you, bills and dates, email, money, briefing, summary.
2. Call ask_user once with all of these in one short message (they can skip any):
   - first name, city and state (or country), who they live with
   - work or school, and anything they want help with most (money, bills, travel, health, family, home, work, learning)
   - the home airport they fly from, if they travel
   Then end your turn and wait for the answer.
3. Save each lasting fact from the answer with remember (one fact per call, written about "the user").
4. Call ask_user: "Which regular bills, subscriptions and insurance do you pay (name, about how much, how often, due day), and which birthdays or anniversaries should I remember?" End your turn and wait.
   Bills and dates in the answer are saved to records automatically (a notice says which). Check with records list; add any that are missing with records add. Never ask for or save account numbers, balances or passwords.
5. Email: if email search says email isn't connected, tell the user it lets agents find bills, receipts and renewals in their mail, and that they connect it with the Email button in the sidebar using an app password. Don't wait for it.
6. Money: tell the user that if they download their bank statements (CSV or OFX) into Downloads and say "import my statements", agents can answer where their money goes and find subscriptions without signing in to the bank each time.
7. Briefing: call ask_user: "Want a daily briefing? Say a time (e.g. 7am weekdays), or no." End your turn and wait.
   If they want one, call schedule add with kind "task", title "Daily briefing", when = their words, and text = "Follow the daily-briefing playbook." Say it runs in its own agent and notifies them.
8. Notifications: tell the user to turn on Notifications (sidebar) on their phone and computer so reminders and results reach them when Agent Studio is closed.
9. Finish with a short summary: what you saved (memory, records, schedules) and three example things they can ask, picked for what they said they want help with, e.g. "remind me Friday at 5pm to call the dentist", "what's coming up this month?", "find me a cheaper car insurance quote".
