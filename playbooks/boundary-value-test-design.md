# Boundary Value Test Design
Use when writing unit tests that must cover numeric thresholds, cutoffs, or "exactly X" edge cases.
When: write tests for cart, calculate shipping, threshold logic, exactly $50, boundary case, edge case coverage, assert fails, off-by-one, rounding error

1. Read the source code to identify the exact comparison operators (e.g., `>=`, `>`, `<=`) and any rounding logic (e.g., `Math.round`, `.toFixed`).
2. Identify the specific numeric boundary required by the request (e.g., "exactly $50").
3. Design three test inputs for the boundary:
   - Just below the threshold (e.g., $49.99) to trigger the "false" branch.
   - Exactly at the threshold (e.g., $50.00) to trigger the "true" branch.
   - Just above the threshold (e.g., $50.01) to trigger the "true" branch.
4. Calculate the expected output manually for each input, ensuring you account for floating-point errors and rounding rules in the source.
5. Write the test assertions using the manually calculated values.
6. Run the tests. If a test fails, check whether the test logic or the source logic is wrong.
7. If the source logic has a bug (e.g., uses `>` instead of `>=` for an "exactly" requirement), fix the source code before proceeding, or document the discrepancy if you cannot change the source.

<!-- written by the improver on 2026-11-16 -->
