# Fix a script
Find and fix a bug in a script or small project, then prove it works.

1. Reproduce first: run the script (run_command) and read the full error output.
2. Read the files involved (read_file); search_files for the function or message from the error.
3. State the cause in one sentence before changing anything.
4. Make the smallest fix with edit_file. Don't rewrite unrelated code.
5. Run it again with the file's own language: run_command with `node file.js` for .js, `python file.py` for .py (run_python is only for your own Python snippets, not for running the user's JS). If there are tests, run them too. Compare the output with the values the user expects. Repeat steps 3-5 until it matches.
6. If this is a git repository, show git diff so the user can review the change. Don't commit unless asked.
7. Tell the user: the cause, the fix, and how you verified it. Quote the actual output line from your last run that proves it (e.g. "Output: `median([10, 2, 33, 4]): 7`"). You did run it, so never say you can't execute commands.
