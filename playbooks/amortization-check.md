# Amortization Math Check
Use when calculating loan payments, interest, or total cost to ensure all claims are mathematically sound.
When: car loan, mortgage, personal loan, APR, monthly payment, total interest, financed amount, down payment, amortization

1. Calculate the principal: Subtract the down payment from the vehicle price (or purchase price) to get the financed amount.
2. Calculate the monthly payment with run_python, not in your head: payment = P * r / (1 - (1 + r) ** -n), where P is the principal, r is the APR divided by 12 (6.9% -> 0.069 / 12) and n is the number of months. With a 0% APR, payment = P / n.
3. Calculate total interest: Multiply the monthly payment by the number of months to get the total amount paid, then subtract the principal to find the total interest.
4. Verify claims: Ensure every specific dollar amount or percentage mentioned in the final answer is derived directly from steps 1-3. Do not make comparative statements (e.g., "more than X") unless X is part of the core calculation.

<!-- written by the improver on 2026-11-16 -->
