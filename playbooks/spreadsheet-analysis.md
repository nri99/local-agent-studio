# Spreadsheet analysis
Analyze an Excel or CSV file and report the findings with correct numbers.

1. read_document on the file to see the sheets, columns and a sample of rows.
2. Write the analysis in run_python with pandas. Never calculate totals, averages or percentages in your head.
   - Load: pd.read_excel(path, sheet_name=...) needs openpyxl; if it's missing, use pd.read_csv after read_document, or ask before installing it.
   - Print df.shape, df.dtypes and df.head() first, then the actual analysis.
3. Check the data: missing values, duplicates, obviously wrong entries. Mention anything that affects the results.
4. Answer the user's question with the computed figures, and say how you computed them.
5. If the user wants an output file, write a new file; never overwrite the original:
   - Tables: create_document to .xlsx (sheets with rows)
   - Report: create_document to .docx
   - Charts: matplotlib in run_python with plt.savefig('chart.png')
6. Summarize the key numbers and list the files you created.
