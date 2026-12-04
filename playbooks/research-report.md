# Research report
Research a topic from several sources and deliver a cited report.

1. Call update_plan with: search, read sources, outline, write, verify.
2. Run 2-3 web_search queries with different wording. Prefer official, primary and recent sources.
3. Read the best 3-5 results with fetch_url (use offset to continue long pages; PDFs work too).
4. For a paginated data table use browser_data action tables with sum_columns and a page cap. Report COMPLETE/PARTIAL coverage as returned. It follows ordinary Next links only; use visible non-submit navigation for other pagination. Never turn a partial-page subtotal into a whole-table total.
5. For offer comparisons pass money compare records with exact product/variant, quantity, period, intro duration, location, rating scale/count and a quote/source per field. Leave unknown fields missing. Never rank incompatible groups or treat the calculation as proof a source was read.
6. Take notes as you go: the claim, the number or date, and the source URL.
7. Where sources disagree, note both and say which looks more reliable and why.
8. Write the report:
   - Summary (3-5 sentences answering the question)
   - Key findings (bullets, each with its source)
   - Details or comparison table if useful
   - Sources (numbered list of URLs with the date you read them)
9. Save it: create_document to a .docx if the user wants a document, otherwise write_file to .md.
10. Re-read the saved file to check it, then give the user a short summary and the file path.
