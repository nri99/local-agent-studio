# Trip itinerary
Plan the days of a trip around fixed times (flights, check-in, check-out) so every stop fits.
When: itinerary, plan my days, plan my trip, plan my 3 days, plan my weekend, things to do in, plan a day in, schedule for my trip

1. Fixed times first, as exact clock times: when the flight lands, when the flight home takes off, hotel check-in (usually 3-4 PM) and check-out (usually 11 AM). Use what the request and memory say; don't ask again.
2. Airport buffers: pick up a rental car 45-60 minutes after landing (never before). The last morning goes in this order: check out of the hotel, drive to the airport, return the car 2 hours before a domestic flight (by 7:00 AM for a 9:00 AM flight), then the flight. Nothing else that day. The user stays in the same hotel every night unless they say otherwise, so there is no check-out until the last day.
3. Places must really be in or near the destination. Check each stop's town (web_search "<place> address"), then use directions from the destination city to that town: over 30 minutes means a day trip. A place in another city is a day trip: label it with its drive time each way (Napa Valley's wineries are about an hour from San Francisco, not in the city).
4. Opening hours: check the hours of each main attraction on those dates (its official page or web_search). Plan visits inside those hours, and note seasonal closures.
5. Check the timing with run_python before answering: list every stop with start and end datetimes and the drive time from the previous stop, and check that each starts after the previous one ends plus the drive, the first starts after landing plus car pick-up, and the last ends before the departure-day cut-off. Fix any that fail.
6. Already-booked parts are not priced again: when the user gives their flight times, the flights are booked, so don't search or price flights. Price only what the user asked for, and keep totals exact (a hotel price for the whole stay is not a nightly price).
7. Answer with the fixed times at the top, then a day-by-day list: time, stop, one line on what to do, drive time to the next stop. Keep it short enough for a phone.
